"""랭킹·오늘의술자리·세션토큰·지표 자체 점검 — 실 data/ 는 건드리지 않는다(tmp_path 격리)."""
import time

import pytest
from fastapi.testclient import TestClient

from server import app as srv


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(srv, "DATA_DIR", tmp_path)
    monkeypatch.setattr(srv, "SCORES", tmp_path / "scores.jsonl")
    monkeypatch.setattr(srv, "METRICS", tmp_path / "metrics.jsonl")
    monkeypatch.setattr(srv, "MIN_PLAY_SEC", 0)      # 테스트는 20초를 기다릴 수 없다
    srv.SESSIONS.clear()
    return TestClient(srv.app)


def play(client, name, score=100, mode="free", **kw):
    """한 판 = 세션 발급 → 점수 등록."""
    sid = client.post("/api/session", json={"mode": mode, "role": "solo", "cid": name}).json()["sid"]
    return client.post("/api/leaderboard", json={"sid": sid, "name": name, "score": score, **kw})


def top(client, board="all"):
    return client.get(f"/api/leaderboard?board={board}").json()["top"]


# ── 랭킹 ────────────────────────────────────────────────────────────────
def test_register_returns_rank(client):
    assert play(client, "현호", 120).json()["rank"] == 1
    r = play(client, "지민", 200).json()
    assert (r["rank"], r["total"], r["board"]) == (1, 2, "all")
    assert [x["name"] for x in top(client)] == ["지민", "현호"]


def test_keeps_best_score_and_counts_plays(client):
    play(client, "현호", 120)
    r = play(client, "현호", 50).json()
    assert r["best"] == 120 and r["total"] == 1      # 최고점 유지, 사람 수는 1
    assert top(client)[0]["plays"] == 2


def test_negative_score_allowed(client):
    # 벌칙 -5 로 음수가 나올 수 있다 — 0 으로 올려버리면 안 된다
    assert play(client, "망한사람", -30).json()["best"] == -30


def test_rejects_blank_or_garbage_nickname(client):
    assert play(client, "   ").status_code == 400
    assert play(client, "현호", "쩔어").status_code == 400
    assert play(client, "a" * 40).json()["ok"]
    assert len(top(client)[0]["name"]) == 12          # 12자 컷


# ── 기간/모드 보드 ──────────────────────────────────────────────────────
def test_boards_split_by_period_and_mode(client, monkeypatch):
    play(client, "지난주사람", 900)
    old = srv._read(srv.SCORES)[0] | {"date": "2020-01-01", "week": "2020-W01"}
    srv.SCORES.write_text(__import__("json").dumps(old, ensure_ascii=False) + "\n", encoding="utf-8")
    play(client, "오늘사람", 100)
    play(client, "도전자", 50, mode="daily")

    assert [r["name"] for r in top(client, "all")] == ["지난주사람", "오늘사람", "도전자"]
    assert [r["name"] for r in top(client, "daily")] == ["오늘사람", "도전자"]     # 지난주 제외
    assert [r["name"] for r in top(client, "weekly")] == ["오늘사람", "도전자"]
    assert [r["name"] for r in top(client, "challenge")] == ["도전자"]            # 오늘의 술자리만
    assert play(client, "도전자", 70, mode="daily").json()["board"] == "challenge"


def test_unknown_board_falls_back_to_all(client):
    assert client.get("/api/leaderboard?board=해킹").json()["board"] == "all"


# ── 오늘의 술자리 ───────────────────────────────────────────────────────
def test_daily_setup_is_stable_per_day_and_varies(client):
    a, b = srv._daily("2026-08-03"), srv._daily("2026-08-03")
    assert a == b                                     # 같은 날 = 같은 조건
    days = {(srv._daily(f"2026-08-{d:02d}")["bots"], srv._daily(f"2026-08-{d:02d}")["difficulty"])
            for d in range(1, 29)}
    assert len(days) > 1                              # 날마다 바뀐다
    live = client.get("/api/daily").json()
    assert live["bots"] in (3, 4, 5, 6, 7) and live["difficulty"] in srv.DIFFS


# ── 점수 위조 방지 ──────────────────────────────────────────────────────
def test_session_is_single_use(client):
    sid = client.post("/api/session", json={}).json()["sid"]
    body = {"sid": sid, "name": "재탕", "score": 10}
    assert client.post("/api/leaderboard", json=body).json()["ok"]
    assert client.post("/api/leaderboard", json=body).status_code == 400   # 두 번은 안 된다


def test_rejects_missing_session_and_absurd_score(client):
    assert client.post("/api/leaderboard", json={"name": "무단", "score": 10}).status_code == 400
    assert play(client, "치터", 999_999).status_code == 400


def test_rejects_too_short_session(client, monkeypatch):
    monkeypatch.setattr(srv, "MIN_PLAY_SEC", 30)
    assert play(client, "속성", 10).status_code == 400


def test_expired_sessions_are_swept(client, monkeypatch):
    sid = client.post("/api/session", json={}).json()["sid"]
    srv.SESSIONS[sid]["t"] = time.time() - srv.SESSION_TTL - 1
    client.post("/api/session", json={})              # 다음 세션 발급 때 청소된다
    assert sid not in srv.SESSIONS


# ── 지표 ────────────────────────────────────────────────────────────────
def test_metrics_counts_sessions_visitors_and_registers(client):
    play(client, "현호", 10)
    play(client, "현호", 20)                          # 같은 cid = 방문자 1명, 세션 2
    client.post("/api/session", json={"role": "host", "cid": "친구"})   # 등록 없이 이탈
    day = client.get("/api/metrics").json()["days"][0]
    assert (day["sessions"], day["visitors"], day["registers"]) == (3, 2, 2)
    assert (day["solo"], day["multi"]) == (2, 1)


# ── 기기별 플레이 기록 복구 (/api/me) ───────────────────────────────────
def test_me_returns_this_device_record(client):
    sid = client.post("/api/session", json={"cid": "기기A"}).json()["sid"]
    client.post("/api/leaderboard", json={"sid": sid, "name": "현호", "score": 80})
    sid = client.post("/api/session", json={"cid": "기기A"}).json()["sid"]
    client.post("/api/leaderboard", json={"sid": sid, "name": "현호", "score": 150})
    sid = client.post("/api/session", json={"cid": "기기B"}).json()["sid"]
    client.post("/api/leaderboard", json={"sid": sid, "name": "남", "score": 900})

    me = client.get("/api/me?cid=기기A").json()
    assert (me["plays"], me["best"], me["name"]) == (2, 150, "현호")
    assert me["rank"] == 2                                  # 남(900) 다음
    assert client.get("/api/me?cid=모르는기기").json()["plays"] == 0
    assert client.get("/api/me").json()["plays"] == 0       # cid 없으면 빈 기록
