"""술게임 시뮬레이터 서버.

- 정적 파일 서빙 (static/)
- WebSocket 룸 릴레이 (호스트 권위: 게임 로직은 호스트 브라우저에서 돌고,
  서버는 방 관리 + 메시지 중계만 한다)

실행:  python3.12 -m uvicorn server.app:app --host 0.0.0.0 --port 8640
"""
from __future__ import annotations

import json
import random
import secrets
import string
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi import FastAPI, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

ROOT = Path(__file__).resolve().parent.parent
STATIC = ROOT / "static"
DATA_DIR = ROOT / "data"
SCORES = DATA_DIR / "scores.jsonl"      # 등록 기록 (append-only) — 랭킹은 여기서 집계
METRICS = DATA_DIR / "metrics.jsonl"    # 세션 시작/등록 이벤트 — 운영 지표용

KST = timezone(timedelta(hours=9))
DIFFS = {"easy": "맥주", "normal": "소주", "hard": "양주"}
BOARDS = [("all", "🏆 전체"), ("daily", "☀️ 오늘"),
          ("weekly", "📅 이번 주"), ("challenge", "🌙 오늘의 술자리")]

app = FastAPI(title="술게임 시뮬레이터")


def _now() -> datetime:
    return datetime.now(KST)


def _day(dt: datetime | None = None) -> str:
    return (dt or _now()).strftime("%Y-%m-%d")      # KST 00시에 바뀐다


def _week(dt: datetime | None = None) -> str:
    y, w, _ = (dt or _now()).isocalendar()
    return f"{y}-W{w:02d}"


def _append(path: Path, rec: dict):
    DATA_DIR.mkdir(exist_ok=True)
    with path.open("a", encoding="utf-8") as f:
        f.write(json.dumps(rec, ensure_ascii=False) + "\n")


def _read(path: Path) -> list[dict]:
    # ponytail: 요청마다 전량 읽기. 판당 1줄이라 수만 줄까지는 무해 — 넘어가면 sqlite 로.
    try:
        return [json.loads(l) for l in path.read_text(encoding="utf-8").splitlines() if l.strip()]
    except OSError:
        return []


# ──────────────────────────────── 리더보드 ────────────────────────────────
def _board(kind: str) -> list[dict]:
    """기간/모드별 랭킹. 같은 닉네임은 최고점 1줄로 합치고 판수를 센다."""
    rows = _read(SCORES)
    if kind == "daily":
        rows = [r for r in rows if r.get("date") == _day()]
    elif kind == "weekly":
        rows = [r for r in rows if r.get("week") == _week()]
    elif kind == "challenge":
        rows = [r for r in rows if r.get("mode") == "daily" and r.get("date") == _day()]
    best: dict[str, dict] = {}
    for r in rows:
        cur = best.get(r["name"])
        if cur is None:
            best[r["name"]] = {"name": r["name"], "score": r["score"],
                               "char": r.get("char", 0), "plays": 1, "last": r.get("ts", "")}
        else:
            cur["plays"] += 1
            cur["last"] = r.get("ts", cur["last"])
            if r["score"] >= cur["score"]:
                cur["score"], cur["char"] = r["score"], r.get("char", 0)
    return sorted(best.values(), key=lambda x: x["score"], reverse=True)


@app.get("/api/leaderboard")
async def get_leaderboard(board: str = "all"):
    kind = board if board in dict(BOARDS) else "all"
    return JSONResponse({"board": kind, "boards": [{"key": k, "label": l} for k, l in BOARDS],
                         "top": _board(kind)[:20]})


@app.post("/api/leaderboard")
async def post_leaderboard(req: Request):
    try:
        body = await req.json()
        name = " ".join(str(body.get("name", "")).split())[:12]
        score = max(-9999, min(999999, int(body.get("score", 0))))
        char = int(body.get("char", 0))
        sid = str(body.get("sid", ""))
    except Exception:
        return JSONResponse({"ok": False, "msg": "잘못된 요청"}, status_code=400)
    if not name:
        return JSONResponse({"ok": False, "msg": "닉네임을 입력해주세요"}, status_code=400)
    if abs(score) > MAX_ABS_SCORE:
        return JSONResponse({"ok": False, "msg": "점수가 정상 범위를 벗어났다"}, status_code=400)

    ok, why, sess = _consume_session(sid)
    if not ok:
        return JSONResponse({"ok": False, "msg": why}, status_code=400)

    now = _now()
    played = int(time.time() - sess["t"])
    _append(SCORES, {"ts": now.strftime("%Y-%m-%d %H:%M"), "date": _day(now), "week": _week(now),
                     "name": name, "score": score, "char": char,
                     "mode": sess["mode"], "sec": played, "cid": sess["cid"]})
    _append(METRICS, {"ts": now.isoformat(timespec="seconds"), "date": _day(now), "ev": "score",
                      "mode": sess["mode"], "role": sess["role"], "cid": sess["cid"],
                      "sec": played, "score": score})

    kind = "challenge" if sess["mode"] == "daily" else "all"
    ranked = _board(kind)
    rank = next((i + 1 for i, r in enumerate(ranked) if r["name"] == name), len(ranked))
    return JSONResponse({"ok": True, "board": kind, "rank": rank, "total": len(ranked),
                         "best": next(r["score"] for r in ranked if r["name"] == name)})


@app.get("/api/me")
async def get_me(cid: str = ""):
    """이 기기의 지난 기록 — 미니앱을 껐다 켜도 플레이 기록이 이어져 보이도록."""
    if not cid:
        return JSONResponse({"plays": 0})
    mine = [r for r in _read(SCORES) if r.get("cid") == cid]
    if not mine:
        return JSONResponse({"plays": 0})
    best = max(mine, key=lambda r: r["score"])
    ranked = _board("all")
    return JSONResponse({"plays": len(mine), "best": best["score"], "name": best["name"],
                         "last": mine[-1]["ts"],
                         "rank": next((i + 1 for i, r in enumerate(ranked)
                                       if r["name"] == best["name"]), None)})


# ─────────────────────── 오늘의 술자리 (KST 00시 초기화) ───────────────────────
def _daily(day: str | None = None) -> dict:
    """날짜를 시드로 조건을 뽑는다 — 같은 날 접속자는 모두 같은 조건에서 겨룬다."""
    day = day or _day()
    rnd = random.Random("mtsim-" + day)
    bots = rnd.choice([3, 4, 5, 6, 7])
    diff = rnd.choice(["easy", "normal", "hard"])
    return {"date": day, "bots": bots, "difficulty": diff,
            "label": f"AI {bots}명 · {DIFFS[diff]}"}


@app.get("/api/daily")
async def get_daily():
    return JSONResponse(_daily())


# ─────────────────── 세션 토큰 (점수 위조 방지: 1세션 1등록) ───────────────────
# ponytail: 메모리 보관 — 서버 재시작 시 진행 중 세션은 무효(등록 실패 후 재도전).
#           로직이 클라에 있는 구조라 위조를 완전히 막을 순 없고, 스팸/말도 안 되는
#           점수만 걸러낸다. 더 엄격히 하려면 게임 이벤트를 서버가 검증해야 한다.
SESSIONS: dict[str, dict] = {}
MIN_PLAY_SEC = 20          # 이보다 짧은 술자리는 기록으로 인정하지 않는다
MAX_ABS_SCORE = 3000       # 정상 플레이로 나올 수 없는 점수
SESSION_TTL = 6 * 3600


def _consume_session(sid: str) -> tuple[bool, str, dict]:
    sess = SESSIONS.get(sid)
    if not sess or sess["used"]:
        return False, "세션이 만료됐다 — 새로 한 판 하고 등록해라", {}
    if time.time() - sess["t"] < MIN_PLAY_SEC:
        return False, "술자리가 너무 짧다 — 한 판은 제대로 놀아라", {}
    sess["used"] = True
    return True, "", sess


@app.post("/api/session")
async def start_session(req: Request):
    try:
        body = await req.json()
    except Exception:
        body = {}
    mode = "daily" if body.get("mode") == "daily" else "free"
    role = str(body.get("role", "solo"))[:8]
    cid = str(body.get("cid", ""))[:64]
    now = time.time()
    for old in [k for k, v in SESSIONS.items() if now - v["t"] > SESSION_TTL]:
        SESSIONS.pop(old, None)
    sid = secrets.token_urlsafe(12)
    SESSIONS[sid] = {"t": now, "mode": mode, "role": role, "cid": cid, "used": False}
    _append(METRICS, {"ts": _now().isoformat(timespec="seconds"), "date": _day(), "ev": "start",
                      "mode": mode, "role": role, "cid": cid})
    return JSONResponse({"sid": sid, "daily": _daily() if mode == "daily" else None})


# ──────────────────────────────── 운영 지표 ────────────────────────────────
@app.get("/api/metrics")
async def get_metrics(days: int = 14):
    rows = _read(METRICS)
    since = _day(_now() - timedelta(days=max(1, min(days, 90)) - 1))
    out: dict[str, dict] = {}
    for r in rows:
        d = r.get("date", "")
        if d < since:
            continue
        s = out.setdefault(d, {"date": d, "sessions": 0, "visitors": set(),
                               "registers": 0, "play_sec": 0, "solo": 0, "multi": 0,
                               "daily_challenge": 0})
        if r.get("ev") == "start":
            s["sessions"] += 1
            s["visitors"].add(r.get("cid") or "?")
            s["solo" if r.get("role") == "solo" else "multi"] += 1
            if r.get("mode") == "daily":
                s["daily_challenge"] += 1
        else:
            s["registers"] += 1
            s["play_sec"] += r.get("sec", 0)
    daily = []
    for d in sorted(out, reverse=True):
        s = out[d]
        reg = s["registers"]
        daily.append({**s, "visitors": len(s["visitors"]),
                      "avg_play_sec": round(s["play_sec"] / reg) if reg else 0})
    return JSONResponse({"days": daily,
                         "total_sessions": sum(d["sessions"] for d in daily),
                         "total_registers": sum(d["registers"] for d in daily)})


# ──────────────────────────────── 룸 관리 ────────────────────────────────
class Room:
    def __init__(self, code: str, host_pid: str, pw: str = ""):
        self.code = code
        self.host_pid = host_pid
        self.pw = pw or ""                        # 비밀방 비밀번호 (빈값 = 공개방)
        self.started = False                      # 호스트가 술자리를 시작했는가
        self.clients: dict[str, WebSocket] = {}   # pid -> ws
        self.names: dict[str, dict] = {}          # pid -> {name, char}
        self.created = time.time()

    def roster(self) -> list[dict]:
        return [
            {"pid": pid, "name": meta.get("name", "?"), "char": meta.get("char", 0),
             "host": pid == self.host_pid}
            for pid, meta in self.names.items()
        ]


ROOMS: dict[str, Room] = {}


def _new_code() -> str:
    while True:
        code = "".join(random.choices(string.ascii_uppercase, k=4))
        if code not in ROOMS:
            return code


def _new_pid() -> str:
    return "".join(random.choices(string.ascii_lowercase + string.digits, k=10))


async def _send(ws: WebSocket, obj: dict):
    try:
        await ws.send_text(json.dumps(obj, ensure_ascii=False))
    except Exception:
        pass


async def _broadcast(room: Room, obj: dict, exclude: str | None = None):
    for pid, ws in list(room.clients.items()):
        if pid != exclude:
            await _send(ws, obj)


@app.websocket("/ws")
async def ws_endpoint(ws: WebSocket):
    await ws.accept()
    pid = _new_pid()
    room: Room | None = None
    try:
        while True:
            raw = await ws.receive_text()
            try:
                msg = json.loads(raw)
            except json.JSONDecodeError:
                continue
            t = msg.get("t")

            if t == "create":
                code = _new_code()
                room = Room(code, pid, pw=str(msg.get("pw") or "")[:12])
                room.clients[pid] = ws
                room.names[pid] = {"name": msg.get("name", "호스트"), "char": msg.get("char", 0)}
                ROOMS[code] = room
                await _send(ws, {"t": "created", "code": code, "pid": pid,
                                 "roster": room.roster()})

            elif t == "started" and room:
                if pid == room.host_pid:
                    room.started = True

            elif t == "join":
                code = (msg.get("code") or "").upper().strip()
                target = ROOMS.get(code)
                if not target:
                    await _send(ws, {"t": "error", "msg": "방을 찾을 수 없습니다: " + code})
                    continue
                if target.started:
                    await _send(ws, {"t": "error", "msg": "이미 시작된 술자리입니다"})
                    continue
                if len(target.clients) >= 8:
                    await _send(ws, {"t": "error", "msg": "방이 가득 찼습니다 (최대 8명)"})
                    continue
                if target.pw and str(msg.get("pw") or "") != target.pw:
                    await _send(ws, {"t": "error", "msg": "비밀번호가 틀렸습니다", "locked": code})
                    continue
                room = target
                room.clients[pid] = ws
                room.names[pid] = {"name": msg.get("name", "익명"), "char": msg.get("char", 0)}
                await _send(ws, {"t": "joined", "code": code, "pid": pid,
                                 "host": room.host_pid, "roster": room.roster()})
                await _broadcast(room, {"t": "roster", "roster": room.roster()}, exclude=pid)

            elif t == "state" and room:
                # 호스트 → 모든 게스트 (게임 이벤트 스트림)
                if pid == room.host_pid:
                    await _broadcast(room, {"t": "state", "data": msg.get("data")}, exclude=pid)

            elif t == "input" and room:
                # 게스트 → 호스트 (입력)
                host_ws = room.clients.get(room.host_pid)
                if host_ws:
                    await _send(host_ws, {"t": "input", "pid": pid, "data": msg.get("data")})

            elif t == "ping":
                await _send(ws, {"t": "pong"})

    except WebSocketDisconnect:
        pass
    finally:
        if room and pid in room.clients:
            del room.clients[pid]
            room.names.pop(pid, None)
            if pid == room.host_pid or not room.clients:
                # 호스트가 나가면 방 해산
                await _broadcast(room, {"t": "room_closed"})
                ROOMS.pop(room.code, None)
            else:
                await _broadcast(room, {"t": "roster", "roster": room.roster()})
                host_ws = room.clients.get(room.host_pid)
                if host_ws:
                    await _send(host_ws, {"t": "left", "pid": pid})
        # 오래된 빈 방 청소
        for code in [c for c, r in ROOMS.items()
                     if not r.clients and time.time() - r.created > 600]:
            ROOMS.pop(code, None)


# ──────────────────────────────── 정적 서빙 ────────────────────────────────
@app.get("/health")
async def health():
    return JSONResponse({"ok": True, "rooms": len(ROOMS)})


@app.get("/api/rooms")
async def list_rooms():
    """입장 가능한(시작 전, 자리 있는) 방 목록."""
    out = []
    for r in ROOMS.values():
        if r.started or not r.clients or len(r.clients) >= 8:
            continue
        host = r.names.get(r.host_pid, {})
        out.append({"code": r.code, "host": host.get("name", "?"),
                    "count": len(r.clients), "locked": bool(r.pw)})
    out.sort(key=lambda x: x["code"])
    return JSONResponse({"rooms": out})


@app.get("/")
async def index():
    resp = FileResponse(STATIC / "index.html")
    resp.headers["Cache-Control"] = "no-cache"
    return resp


app.mount("/static", StaticFiles(directory=STATIC), name="static")
