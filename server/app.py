"""술게임 시뮬레이터 서버.

- 정적 파일 서빙 (static/)
- WebSocket 룸 릴레이 (호스트 권위: 게임 로직은 호스트 브라우저에서 돌고,
  서버는 방 관리 + 메시지 중계만 한다)

실행:  python3.12 -m uvicorn server.app:app --host 0.0.0.0 --port 8640
"""
from __future__ import annotations

import json
import random
import string
import time
from pathlib import Path

from fastapi import FastAPI, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

ROOT = Path(__file__).resolve().parent.parent
STATIC = ROOT / "static"
DATA_DIR = ROOT / "data"
LEADERBOARD = DATA_DIR / "leaderboard.json"

app = FastAPI(title="술게임 시뮬레이터")


# ──────────────────────────────── 리더보드 ────────────────────────────────
def _load_lb() -> dict:
    try:
        return json.loads(LEADERBOARD.read_text(encoding="utf-8"))
    except Exception:
        return {}


def _save_lb(lb: dict):
    DATA_DIR.mkdir(exist_ok=True)
    LEADERBOARD.write_text(json.dumps(lb, ensure_ascii=False, indent=1), encoding="utf-8")


@app.get("/api/leaderboard")
async def get_leaderboard():
    lb = _load_lb()
    top = sorted(lb.values(), key=lambda r: r.get("score", 0), reverse=True)[:20]
    return JSONResponse({"top": top})


@app.post("/api/leaderboard")
async def post_leaderboard(req: Request):
    try:
        body = await req.json()
    except Exception:
        return JSONResponse({"ok": False}, status_code=400)
    name = str(body.get("name", "")).strip()[:12]
    score = int(body.get("score", 0))
    char = int(body.get("char", 0))
    if not name:
        return JSONResponse({"ok": False}, status_code=400)
    lb = _load_lb()
    rec = lb.get(name) or {"name": name, "score": score, "char": char, "plays": 0}
    rec["plays"] = rec.get("plays", 0) + 1
    if score >= rec.get("score", -(10 ** 9)):
        rec["score"] = score
        rec["char"] = char
    rec["last"] = time.strftime("%Y-%m-%d %H:%M")
    lb[name] = rec
    _save_lb(lb)
    return JSONResponse({"ok": True})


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
