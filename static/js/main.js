// 메인 배선 — 로비/대기실/게임 화면, 엔진 이벤트 ↔ 3D 씬/UI 연결.
import { bus } from "./bus.js?v=15";
import { Engine } from "./engine.js?v=15";
import { Scene3D } from "./scene3d.js?v=15";
import { ui } from "./ui.js?v=20";
import { Net } from "./net.js?v=15";
import { CHARACTERS, charOf, BOT_NAMES } from "./characters.js?v=15";
import { ITEMS } from "./items.js?v=15";
import { ensureAudio, sfx, say, isMuted, setMuted } from "./audio.js?v=19";
import { GAMES } from "./games/index.js?v=15";

const $ = id => document.getElementById(id);
const show = id => {
  document.querySelectorAll(".screen").forEach(s => s.classList.remove("active"));
  $(id).classList.add("active");
};

const engine = new Engine();
engine.registry = GAMES;
window._engine = engine;   // 디버그/테스트 훅
const scene = new Scene3D($("c3d"));
let net = null;
let selectedChar = 0;
let players = [];            // 최신 공개 스탯 미러
let currentGameId = null;
let standbyPrompt = null;    // 홍삼/두부의 상시 버튼 패널
let pickState = null;        // 다중 지목 진행 상태

document.addEventListener("pointerdown", () => ensureAudio(), { once: true });

// ── 자동 가로 전환 ──────────────────────────────────────────────
// 앱(APK)은 manifest 로 가로 고정이지만, 브라우저는 강제할 수 없다. 그나마 전체화면일 때만
// orientation lock 이 허용되므로 게임 진입(사용자 탭) 순간 전체화면 요청 + 가로 잠금을 시도한다.
// iOS Safari 등 미지원 환경에선 조용히 실패하고 #rotate-hint 안내로 폴백한다. 데스크톱은 건드리지 않는다.
async function goLandscape() {
  if (!window.matchMedia?.("(pointer: coarse)").matches) return;   // 마우스=데스크톱은 제외
  const el = document.documentElement;
  try {
    if (!document.fullscreenElement && el.requestFullscreen) {
      await el.requestFullscreen({ navigationUI: "hide" });
    }
  } catch { /* 사용자 거부/미지원 */ }
  try {
    if (screen.orientation?.lock) await screen.orientation.lock("landscape");
  } catch { /* iOS 등 미지원 — 회전 안내로 폴백 */ }
}
// 세로 회전 안내를 탭하면 전환을 시도한다
$("rotate-hint").addEventListener("click", goLandscape);

const NICK_KEY = "mtsim.nick";
const CID_KEY = "mtsim.cid";      // 기기 식별자 — 방문자 지표 + 기기별 플레이 기록 복구용
function clientId() {
  let v = localStorage.getItem(CID_KEY);
  if (!v) { v = crypto.randomUUID(); localStorage.setItem(CID_KEY, v); }
  return v;
}

// ── 소리 켜기/끄기 (설정은 기기에 저장, 백그라운드 전환은 audio.js 가 처리) ──
const SOUND_BTNS = ["btn-sound", "btn-sound-lobby"];
function paintSound() {
  const icon = isMuted() ? "🔇" : "🔊";
  SOUND_BTNS.forEach(id => { $(id).textContent = icon; });
}
SOUND_BTNS.forEach(id => $(id).onclick = () => {
  setMuted(!isMuted());
  paintSound();
  if (!isMuted()) { ensureAudio(); sfx.tapOk(); }
});
paintSound();

// ── 첫 진입 고지 (15세 이용가 · 실제 음주 조장 아님 · 수집 정보) ──
const NOTICE_KEY = "mtsim.notice.v2";   // 등급이 19세→15세로 바뀌어 고지를 다시 띄운다
const GAME_RATING = "IARC 15세 이용가";  // 등급 표기 — 바뀌면 여기만 고치면 된다
function showEntryNotice(force = false) {
  if (!force && localStorage.getItem(NOTICE_KEY)) return;
  ui.notice({
    title: "⚠️ 이용 전 확인해주세요",
    okText: "확인했습니다",
    html: `
      <p class="rank-sub"><b>15세 이용가</b> — 술자리 소재를 다루는 게임입니다.</p>
      <ul class="notice-list">
        <li>이 게임은 <b>실제 음주를 권하거나 미화하지 않습니다.</b> 화면 속 캐릭터의 연출일 뿐입니다.</li>
        <li>실제 술자리에서의 과음은 건강을 해칩니다. 무리한 음주는 삼가주세요.</li>
        <li>수집 정보: <b>닉네임, 기기 식별자, 게임 점수</b> (랭킹 등록·중복 집계 방지 용도).
            개인을 알아볼 수 있는 정보는 수집하지 않으며, 앱 데이터를 지우면 함께 삭제됩니다.</li>
        ${GAME_RATING ? `<li>등급분류: <b>${GAME_RATING}</b></li>` : ""}
      </ul>`,
    onOk: () => localStorage.setItem(NOTICE_KEY, "1"),
  });
}
showEntryNotice();

// ═══════════════ 로비 ═══════════════
function renderCharGrid() {
  const grid = $("char-grid");
  grid.innerHTML = "";
  CHARACTERS.forEach(ch => {
    const card = document.createElement("div");
    card.className = "char-card" + (ch.id === selectedChar ? " sel" : "");
    const tolStars = "★".repeat(Math.max(1, Math.min(5, Math.round((28 - ch.tol) / 3))));
    card.innerHTML = `<div class="ce">${ch.emoji}</div><div class="cn">${ch.name}</div>
      <div class="cs">체력 ${ch.hp} · 주량 ${tolStars}</div>`;
    card.onclick = () => {
      selectedChar = ch.id;
      renderCharGrid();
      $("char-skill-hint").textContent = `— ${ch.skill.name}: ${ch.skill.desc}`;
    };
    grid.appendChild(card);
  });
}
renderCharGrid();
$("char-skill-hint").textContent = `— ${CHARACTERS[0].skill.name}: ${CHARACTERS[0].skill.desc}`;

document.querySelectorAll(".seg").forEach(seg => {
  seg.querySelectorAll("button").forEach(b => b.onclick = () => {
    seg.querySelectorAll("button").forEach(x => x.classList.remove("on"));
    b.classList.add("on");
  });
});
const segVal = id => $(id).querySelector("button.on").dataset.v;
const myName = () => $("inp-name").value.trim() || "나";

// ── 솔로 시작 ──
function startSolo(botCount, difficulty) {
  engine.role = "solo";
  engine.myPid = "me";
  engine.difficulty = difficulty;
  const list = [engine.makePlayer({ pid: "me", name: myName(), charId: selectedChar })];
  const names = [...BOT_NAMES].sort(() => Math.random() - 0.5);
  const chars = [...CHARACTERS.map(c => c.id)].sort(() => Math.random() - 0.5);
  for (let i = 0; i < botCount; i++) {
    list.push(engine.makePlayer({
      pid: "bot" + i, name: names[i % names.length],
      charId: chars[i % chars.length], isBot: true,
    }));
  }
  engine.setPlayers(list);
  enterGame();
}

$("btn-solo").onclick = async () => {
  ensureAudio();
  goLandscape();
  await startSession("free", "solo");
  startSolo(parseInt(segVal("seg-bots")), segVal("seg-diff"));
};

// ── 오늘의 술자리: 서버가 KST 날짜로 뽑은 조건(AI 수·난이도)으로 모두가 같이 겨룬다 ──
$("btn-daily").onclick = async () => {
  ensureAudio();
  goLandscape();
  const s = await startSession("daily", "solo");
  if (!s.daily) { $("lobby-err").textContent = "서버 연결 실패 — 잠시 후 다시 시도해주세요."; return; }
  startSolo(s.daily.bots, s.daily.difficulty);
  ui.toast(`🌙 오늘의 술자리 — ${s.daily.label}`);
};

// 로비에 오늘 조건을 미리 보여준다 (실패해도 버튼은 그대로 동작)
fetch("/api/daily", { cache: "no-store" }).then(r => r.json())
  .then(d => $("daily-label").textContent = d.label)
  .catch(() => {});

// 이 기기의 지난 기록 — 껐다 켜도 이어진다
function showMyRecord() {
  fetch(`/api/me?cid=${encodeURIComponent(clientId())}`, { cache: "no-store" })
    .then(r => r.json())
    .then(m => {
      if (!m.plays) return;
      $("my-record").textContent =
        `🍻 ${m.name} — 최고 ${m.best}점${m.rank ? ` (${m.rank}위)` : ""} · ${m.plays}판째`;
    })
    .catch(() => {});
}
showMyRecord();

// ── 멀티: 방 만들기 (비밀번호 입력 시 비밀방) ──
$("btn-create").onclick = async () => {
  ensureAudio();
  goLandscape();
  try {
    net = new Net();
    await net.connect();
    wireNetHost();
    net.create(myName(), selectedChar, $("inp-roompw").value.trim());
  } catch { $("lobby-err").textContent = "서버 연결 실패 — 잠시 후 다시 시도해주세요."; }
};

// ── 멀티: 입장 — 코드 없이 누르면 방 목록 ──
async function joinRoom(code, pw = "") {
  try {
    net = new Net();
    await net.connect();
    wireNetClient();
    net.join(code, myName(), selectedChar, pw);
  } catch { $("lobby-err").textContent = "서버 연결 실패 — 잠시 후 다시 시도해주세요."; }
}
async function openRoomList() {
  let rooms = [];
  try {
    rooms = (await (await fetch("/api/rooms", { cache: "no-store" })).json()).rooms || [];
  } catch { /* 목록 실패 시 빈 목록 */ }
  ui.roomList(rooms, (code, locked) => {
    $("modal-help").classList.add("hidden");
    let pw = "";
    if (locked) {
      pw = prompt("🔒 비밀방 비밀번호:") || "";
      if (!pw) return;
    }
    joinRoom(code, pw);
  });
}
$("btn-join").onclick = () => {
  ensureAudio();
  goLandscape();
  const code = $("inp-code").value.trim().toUpperCase();
  if (code.length !== 4) { openRoomList(); return; }
  joinRoom(code);
};

function renderRoomRoster(roster) {
  const ul = $("room-roster");
  ul.innerHTML = "";
  roster.forEach(r => {
    const li = document.createElement("li");
    const ch = charOf(r.char);
    li.innerHTML = `${ch.emoji} <b>${r.name}</b> <span class="cs">${ch.name}</span>
      ${r.host ? '<span class="tag">👑 호스트</span>' : ""}`;
    ul.appendChild(li);
  });
}

function wireNetHost() {
  net.on("created", msg => {
    $("room-code").textContent = msg.code;
    renderRoomRoster(msg.roster);
    $("btn-start").style.display = "";
    $("bot-row").style.display = "";
    refreshBotRow();
    $("room-hint").textContent = "친구들에게 방 코드를 알려줘라. AI는 ＋버튼으로 추가 (멀티는 랭킹 미기록).";
    show("screen-room");
    latestRoster = msg.roster;
  });
  net.on("roster", msg => { latestRoster = msg.roster; renderRoomRoster(msg.roster); });
  net.on("input", msg => engine.handleInput(msg.pid, msg.data));
  net.on("error", msg => $("lobby-err").textContent = msg.msg);
}

let latestRoster = [];
let extraBots = 0;   // 호스트가 명시적으로 추가한 AI 수

function refreshBotRow() {
  $("bot-count").textContent = extraBots;
}
$("btn-bot-plus").onclick = () => {
  if (latestRoster.length + extraBots < 8) { extraBots++; refreshBotRow(); }
};
$("btn-bot-minus").onclick = () => {
  if (extraBots > 0) { extraBots--; refreshBotRow(); }
};

$("btn-start").onclick = async () => {
  if (!net) return;
  goLandscape();
  await startSession("free", "host");   // 멀티는 랭킹 미기록이지만 지표에는 잡는다
  net.started();   // 서버에 시작 통보 → 방 목록에서 제외 + 난입 차단
  engine.role = "host";
  engine.net = net;
  engine.myPid = net.pid;
  engine.difficulty = segVal("seg-diff");
  const list = latestRoster.map(r =>
    engine.makePlayer({ pid: r.pid, name: r.name, charId: r.char }));
  const names = [...BOT_NAMES].sort(() => Math.random() - 0.5);
  const chars = [...CHARACTERS.map(c => c.id)].sort(() => Math.random() - 0.5);
  // 호스트가 추가한 AI + 그래도 4명 미만이면 자동으로 채운다
  const botTotal = Math.max(extraBots, 4 - list.length);
  for (let bi = 0; bi < botTotal && list.length < 8; bi++) {
    list.push(engine.makePlayer({
      pid: "bot" + bi, name: names[bi % names.length],
      charId: chars[bi % chars.length], isBot: true }));
  }
  engine.setPlayers(list);
  enterGame();
};

function wireNetClient() {
  net.on("joined", msg => {
    engine.role = "client";
    engine.net = net;
    engine.myPid = net.pid;
    startSession("free", "client");   // 지표용 (게스트는 점수 등록 안 함)
    $("room-code").textContent = msg.code;
    renderRoomRoster(msg.roster);
    $("btn-start").style.display = "none";
    $("bot-row").style.display = "none";
    $("room-hint").textContent = "호스트가 시작하길 기다리는 중…";
    show("screen-room");
  });
  net.on("roster", msg => renderRoomRoster(msg.roster));
  net.on("state", msg => engine.onRemoteState(msg.data));
  net.on("error", msg => {
    // 비밀방 비밀번호 오류면 다시 물어보고 재시도
    if (msg.locked) {
      const pw = prompt("🔒 비밀번호가 틀렸다. 다시 입력:") || "";
      if (pw) { net.join(msg.locked, myName(), selectedChar, pw); return; }
    }
    $("lobby-err").textContent = msg.msg;
  });
  net.on("room_closed", () => { alert("호스트가 나가서 방이 닫혔다."); location.reload(); });
  net.on("closed", () => { ui.toast("서버 연결 끊김", "warn"); });
}

$("btn-leave").onclick = () => location.reload();

// ═══════════════ 세션 · 리더보드 ═══════════════
$("inp-name").value = localStorage.getItem(NICK_KEY) || "";

// 술자리 시작을 서버에 알리고 세션 토큰을 받는다 (점수 등록 시 필요 + 지표 기록)
let sessionId = null;
async function startSession(mode, role) {
  sessionId = null;
  try {
    const r = await fetch("/api/session", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode, role, cid: clientId() }),
    });
    const j = await r.json();
    sessionId = j.sid;
    return j;
  } catch { return {}; }
}

async function submitScore(nick, me) {
  try {
    const r = await fetch("/api/leaderboard", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sid: sessionId, name: nick,
                             score: me ? me.score || 0 : 0, char: me ? me.charId : 0 }),
      keepalive: true,
    });
    const res = await r.json();
    if (res.ok) localStorage.setItem(NICK_KEY, nick);
    return res;
  } catch { return { ok: false, msg: "서버에 연결하지 못했다" }; }
}

// 랭킹 모달: 전체/오늘/이번 주/오늘의 술자리 탭을 서버에서 받아 그린다
async function openRank(board = "all", subtitle = "") {
  let j = { top: [], boards: [], board };
  try {
    j = await (await fetch(`/api/leaderboard?board=${board}`, { cache: "no-store" })).json();
  } catch { /* 오프라인이면 빈 랭킹 */ }
  ui.rank(j.top || [], subtitle, localStorage.getItem(NICK_KEY) || "",
    { board: j.board, boards: j.boards || [], onTab: b => openRank(b) });
}
$("btn-rank").onclick = () => openRank();
$("btn-rules").onclick = () => ui.rulesAll(GAMES);

// 랭킹 등록 모달 — 닉네임을 받아 서버에 올리고 순위와 함께 랭킹을 보여준다.
// 멀티는 호스트 권위라 점수 신뢰가 안 되므로 솔로만 등록한다.
function askRankSubmit(me, { then }) {
  if (engine.role !== "solo") return then(false);
  ui.rankForm({
    score: me ? me.score || 0 : 0,
    name: localStorage.getItem(NICK_KEY) || (me ? me.name : ""),
    cancel: () => then(false),
    submit: async nick => {
      const res = await submitScore(nick, me);
      if (res.ok) {
        await openRank(res.board,
          `${nick} — ${res.best}점 · ${res.total}명 중 ${res.rank}위 🎉`);
        then(true);
      }
      return res;
    },
  });
}

// 나갈 때: 랭킹 등록 모달 → 등록하든 취소하든 로비로
$("btn-exit").onclick = () => {
  if (!confirm("술자리를 나갈까?")) return;
  const me = players.find(p => p.pid === engine.myPid);
  askRankSubmit(me, { then: ok => (ok ? ui.onClose(() => location.reload()) : location.reload()) });
};

bus.on("session_over", async ({ players: ps }) => {
  players = ps;
  ui.hidePanel(); ui.timerStop(); ui.hideGameSelect(); ui.showBeats(false);
  standbyPrompt = null;
  const me = ps.find(p => p.pid === engine.myPid);
  setTimeout(async () => {
    if (engine.role === "solo") { askRankSubmit(me, { then: () => {} }); return; }
    openRank("all", `이번 술자리 내 점수: ${me ? me.score : 0}점 (멀티는 랭킹 미기록) — 나가려면 🚪`);
  }, 1800);
});

const uiCallbacks = {
  useItem: idx => engine.input({ type: "use_item", idx }),
  useSkill: () => openKnightPanel(),
  buy: id => engine.input({ type: "buy", item: id }),   // 매점 독에서 바로 구매
};

// 막내 흑기사: 대신 마실 사람 지목 패널
function openKnightPanel() {
  const others = players.filter(p => p.pid !== engine.myPid && !p.out);
  if (!others.length) return;
  ui.panel({
    title: "🖤 흑기사 지목 — 내 다음 벌칙을 누가 대신 마실까?",
    buttons: [
      ...others.map(o => ({ label: `🍶 ${o.name}`, fn: () => {
        engine.input({ type: "use_skill", target: o.pid });
        restoreStandby();
      } })),
      { label: "취소", cls: "", fn: () => restoreStandby() },
    ],
    note: "술자리당 1번뿐이다. 신중하게.",
  });
}

function enterGame() {
  ui.init(engine.myPid, uiCallbacks);
  show("screen-game");
  if (engine.isAuthority()) {
    engine.startSoberLoop();
    engine.broadcastRoster();
    engine.enterSelect(null);
  }
}

// ═══════════════ 엔진 이벤트 → 씬/UI ═══════════════
bus.on("roster", ({ players: ps }) => {
  players = ps;
  ui.setMyPid(engine.myPid);
  scene.setPlayers(ps, engine.myPid);
  ui.stats(ps);
  if (!$("screen-game").classList.contains("active")) {
    ui.init(engine.myPid, uiCallbacks);
    show("screen-game");
  }
});

bus.on("stats", ({ players: ps }) => {
  players = ps;
  ui.stats(ps);
  const me = ps.find(p => p.pid === engine.myPid);
  if (me) {
    // 뻗은 관전자는 취기 효과 면제 — 유산 선물 버튼까지 흔들리면 억울하다
    const alc = me.out ? 0 : me.alcohol;
    const eff = me.cheongsim ? 0 : alc;
    scene.setDrunk(eff / 100 * 0.9);
    ui.setDrunk(alc, me.cheongsim);
  }
});

bus.on("shop_result", ({ pid, ok, msg }) => {
  if (pid !== engine.myPid) return;
  ui.toast(msg, ok ? "good" : "warn");
  if (ok) sfx.item(); else sfx.fail();
});

bus.on("phase", ({ phase, gameId, picker }) => {
  if (phase === "select") {
    currentGameId = null;
    if (!["death_gift", "knight_offer"].includes(standbyPrompt?.kind)) standbyPrompt = null;
    ui.hidePanel(); ui.timerStop(); ui.showBeats(false);
    scene.clearPoints(); scene.clearHighlights(); scene.clearStack();
    // 걸린 사람이 다음 게임을 고른다 (없으면 호스트)
    const canPick = picker ? picker === engine.myPid : engine.isAuthority();
    const pk = picker ? players.find(p => p.pid === picker) : null;
    const sub = pk
      ? (canPick ? "🍶 방금 걸린 건 너다 — ⏰ 15초 안에 골라라! (같은 게임 연속 제안 = 노잼샷)"
                 : `${pk.name}이(가) 다음 게임을 고르는 중…`)
      : (canPick ? "⏰ 15초 안에 카드를 눌러라 — 못 고르면 결정 장애 원샷!" : "호스트가 게임을 고르는 중…");
    if (pk) scene.highlight(picker, 0x3ee6c8);
    ui.gameSelect(GAMES, canPick, id => engine.input({ type: "select_game", value: id }), sub);
    if (["death_gift", "knight_offer"].includes(standbyPrompt?.kind)) renderPrompt(standbyPrompt);
  } else if (phase === "game") {
    currentGameId = gameId;
    ui.hideGameSelect();
    sfx.jingle();
  }
});

bus.on("banner", ({ text, ms }) => ui.banner(text, ms));
bus.on("chant", ({ text, speak }) => { ui.chant(text, speak !== false); });
bus.on("toast", ({ text, kind }) => ui.toast(text, kind));
bus.on("beat", ({ i }) => {
  ui.beat(i); scene.beatPulse(i === 0);
  if (ddalgiGuide && !ddalgiGuide.preview) { ddalgiGuide.cursor++; renderDdalgiStrip(); }
});
bus.on("show_beats", ({ on }) => ui.showBeats(on));

bus.on("turn", ({ pid }) => {
  ui.setTurn(pid);
  ui.timerStop();
  scene.clearHighlights();
  scene.highlight(pid, 0xffb347);
  // 내 차례가 아니면 턴 전용 패널은 접는다 (상시 패널은 복원)
  if (pid !== engine.myPid) {
    if (standbyPrompt) renderPrompt(standbyPrompt);
    else ui.hidePanel();
  }
});

bus.on("timer", ({ pid, ms }) => {
  if (pid === engine.myPid || pid == null) ui.timerRun(ms);
});

bus.on("speak", ({ pid, text }) => scene.say(pid, text));
bus.on("point", ({ from, to }) => {
  scene.pointAt(from, to);
  scene.lookAtAll(to);   // 지목당한 사람을 전원이 쳐다본다
  sfx.point();
});
bus.on("clearPoints", () => { scene.clearPoints(); scene.resetLook(); });
bus.on("converge", ({ pid }) => { scene.converge(pid); scene.lookAtAll(pid); sfx.alarm(); });
bus.on("jump", ({ pid }) => scene.jump(pid));
bus.on("shake", ({ pid }) => scene.shake(pid));

bus.on("god_hop", ({ pid, count }) => {
  scene.clearHighlights();
  scene.highlight(pid, 0xff4d5e);
  scene.jump(pid);
  ui.chant(`${count}`, false);
  sfx.beat(false);
});

bus.on("apart_stack", ({ order }) => scene.buildStack(order));
bus.on("apart_pop", ({ pid, count }) => { scene.popBottom(); ui.chant(`${count}`, false); sfx.tapOk(); });

// ── 딸기 게임 비트 가이드: 내 차례에 눌러야 할 박자를 실시간 표시 ──
let ddalgiGuide = null;   // {req:Set, total, cursor, hits:Set}

function renderDdalgiStrip() {
  const panel = $("action-panel");
  if (!ddalgiGuide || panel.classList.contains("hidden")) return;
  let strip = panel.querySelector(".ddalgi-strip");
  if (!strip) {
    strip = document.createElement("div");
    strip.className = "ddalgi-strip";
    panel.appendChild(strip);
  }
  const { req, total, cursor, hits, icons } = ddalgiGuide;
  strip.innerHTML = "";
  for (let i = 0; i < total; i++) {
    const s = document.createElement("div");
    s.className = "slot" + (req.has(i) ? " req" : "")
      + (i === cursor ? " cur" : "") + (hits.has(i) ? " hitok" : "");
    s.textContent = hits.has(i) ? "✓" : (icons ? icons[i] : (req.has(i) ? "🍓" : "·"));
    strip.appendChild(s);
  }
}

bus.on("ddalgi_turn", ({ pid, n }) => {
  const p = players.find(x => x.pid === pid);
  ui.banner(`🍓 ${p?.name} — 딸기 ${n}개!`, 1400);
  if (pid === engine.myPid) {
    // 게임 로직(patternOf)과 동일한 공식: 뒷박자 정렬
    const req = new Set();
    if (n <= 4) { for (let i = 4 - n; i < 4; i++) req.add(i); }
    else { for (let i = 0; i < 4; i++) req.add(i); for (let i = 12 - n; i < 8; i++) req.add(i); }
    ddalgiGuide = { req, total: n <= 4 ? 4 : 8, cursor: -1, hits: new Set() };
  } else {
    ddalgiGuide = null;
  }
});
bus.on("ddalgi_tap", ({ pid, idx }) => {
  sfx.tapOk(); scene.jump(pid);
  if (ddalgiGuide && pid === engine.myPid) { ddalgiGuide.hits.add(idx); renderDdalgiStrip(); }
});

// 내 차례 직전 예고 — 첫 박자 전에 마음의 준비를 하도록 미리 창을 띄운다
bus.on("ddalgi_next", ({ pid, n }) => {
  if (pid !== engine.myPid || currentGameId !== "ddalgi") return;
  const req = new Set();
  if (n <= 4) { for (let i = 4 - n; i < 4; i++) req.add(i); }
  else { for (let i = 0; i < 4; i++) req.add(i); for (let i = 12 - n; i < 8; i++) req.add(i); }
  ddalgiGuide = { req, total: n <= 4 ? 4 : 8, cursor: -1, hits: new Set(), preview: true };
  ui.panel({
    title: `🍓 다음은 나! 딸기 ${n}개 — 준비...`,
    buttons: [{ label: "🍓 (내 차례가 되면 눌러라)", fn: () => {} }],
    note: "곧 시작한다. 아래 🍓 칸을 눈에 익혀둬라!",
  });
  renderDdalgiStrip();
});

bus.on("hunmin_word", ({ pid, word }) => {
  const p = players.find(x => x.pid === pid);
  ui.toast(`${p?.name}: "${word}"`, "good");
});
bus.on("subway_word", ({ pid, station }) => {
  const p = players.find(x => x.pid === pid);
  ui.toast(`${p?.name}: "${station}"`, "good");
});
bus.on("nunchi_claim", () => {});

bus.on("dubu_base", ({ pid, order }) => {
  scene.clearHighlights();
  scene.highlight(pid, 0x3ee6c8);
  updateDubuNote(pid, order);
});

let bunnyHolder = null;
bus.on("bunny_holder", ({ pid, sup }) => {
  bunnyHolder = pid;
  scene.clearHighlights();
  scene.highlight(pid, 0xff5c8a);
  scene.lookAtAll(pid);   // 새 토끼를 전원이 쳐다본다
  sup.forEach(s => scene.highlight(s, 0x3ee6c8));
  // 비트 가이드: 🐰🐰🥕🥕 4칸 — 커서가 지나가기 전에 자기 역할 버튼을 눌러야 한다
  ddalgiGuide = { req: new Set([0, 1, 2, 3]), total: 4, cursor: -1,
    hits: new Set(), icons: ["🐰", "🐰", "🥕", "🥕"] };
  if (standbyPrompt?.kind === "bunny_standby") {
    const noteEl = document.querySelector("#action-panel .ap-note");
    if (noteEl) {
      if (pid === engine.myPid) {
        noteEl.textContent = "🐰 내가 토끼(분홍 링)! [바니바니]를 눌러 지목해라!";
        sfx.alarm();
      } else if (sup.includes(engine.myPid)) {
        noteEl.textContent = "🥕 내 옆이 토끼! [당근당근] 눌러!";
        sfx.alarm();
      } else {
        noteEl.textContent = "이번 펄스엔 내 일 없음 — 잘못 누르면 오버 벌칙!";
      }
    }
  }
});
bus.on("bunny_sup", ({ pid }) => { scene.jump(pid); sfx.point(); });

bus.on("baskin_call", ({ pid, nums }) => {
  ui.chant(nums.join(", ") + "!", nums.length <= 2);
  sfx.tapOk();
});

bus.on("g369_call", ({ pid, text, claps }) => {
  ui.chant(text, claps === 0);
  for (let i = 0; i < claps; i++) setTimeout(() => sfx.tapOk(), i * 180);
});

bus.on("penalty", ({ pid, reason, gain }) => {
  const p = players.find(x => x.pid === pid);
  ui.timerStop();
  ui.hidePanel();
  // 유산 선물·흑기사 오퍼 패널은 남의 벌칙 연출에 휩쓸리지 않게 유지
  if (!["death_gift", "knight_offer"].includes(standbyPrompt?.kind)) standbyPrompt = null;
  else renderPrompt(standbyPrompt);
  ui.penaltyFx(p?.name || "?", reason);
  scene.drink(pid);
});

bus.on("knight_offer_end", ({ pid }) => {
  if (pid === engine.myPid && standbyPrompt?.kind === "knight_offer") {
    standbyPrompt = null;
    ui.hidePanel();
  }
});

bus.on("proxy", ({ from, to }) => {
  const f = players.find(x => x.pid === from), t = players.find(x => x.pid === to);
  ui.banner(`🖤 흑기사 발동! ${t?.name}이(가) ${f?.name} 대신 마신다!`, 2600);
});

bus.on("skill_save", ({ pid, name }) => {
  const p = players.find(x => x.pid === pid);
  ui.banner(`🐣 ${p?.name}의 ${name}! 벌칙 무마~`, 2400);
  say("아잉~ 봐주세요~");
});

bus.on("item_gain", ({ pid, item, bought }) => {
  // 구매는 shop_result/봇 토스트가 알리므로 여기선 조용히
  if (!bought && pid === engine.myPid) {
    ui.toast(`🎁 아이템 획득: ${ITEMS[item].emoji} ${ITEMS[item].name}`, "good");
    sfx.item();
  }
});
bus.on("item_use", ({ pid, item }) => {
  const p = players.find(x => x.pid === pid);
  ui.toast(`${p?.name}: ${ITEMS[item].emoji} ${ITEMS[item].name} 사용`, "");
  if (pid === engine.myPid) sfx.item();
});

bus.on("death_gift", ({ from, to, item }) => {
  const f = players.find(x => x.pid === from), t = players.find(x => x.pid === to);
  const it = ITEMS[item];
  ui.banner(`🎁 뻗은 ${f?.name}의 유산: ${t?.name}에게 ${it.emoji} ${it.name}!`, 3000);
  if (to === engine.myPid) sfx.item();
  scene.jump(to);
});

bus.on("insight_warn", ({ pid, text }) => {
  if (pid === engine.myPid) { ui.toast(text, "warn"); sfx.point(); }
});

bus.on("ko", ({ pid }) => {
  const p = players.find(x => x.pid === pid);
  scene.ko(pid);
  ui.banner(`🥴 ${p?.name} 완전히 뻗었다... (관전 모드)`, 3000);
  sfx.fail();
});

bus.on("game_end", () => {
  scene.resetLook();
  ui.hidePanel(); ui.timerStop(); ui.showBeats(false);
  // 유산 선물·흑기사 오퍼 패널은 게임이 끝나도 유지한다
  if (!["death_gift", "knight_offer"].includes(standbyPrompt?.kind)) standbyPrompt = null;
  else renderPrompt(standbyPrompt);
  ddalgiGuide = null;
  bunnyHolder = null;
  scene.clearPoints();
  scene.clearStack();
  scene.clearHighlights();
  scene.onAvatarClick = null;
});

// ═══════════════ 프롬프트 → 액션 패널 ═══════════════
bus.on("prompt", p => {
  if (p.pid !== engine.myPid) return;
  renderPrompt(p);
});

function restoreStandby() {
  if (standbyPrompt) renderPrompt(standbyPrompt);
  else ui.hidePanel();
}

function renderPrompt(p) {
  scene.onAvatarClick = null;
  switch (p.kind) {
    case "ddalgi_tap":
      ui.panel({
        title: `🍓 딸기 ${p.n}개! 박자에 맞춰 눌러라!`,
        buttons: [{ label: "🍓 딸기!", cls: "hot", fn: () => engine.input({ type: "tap" }) }],
        note: "아래 🍓 칸이 커지는 순간에 눌러라!",
      });
      renderDdalgiStrip();
      break;

    case "pick_players":
    case "god_pick": {
      const count = p.count || 1;
      pickState = { chosen: [], count };
      const doPick = pid => {
        if (!pickState || pickState.chosen.includes(pid)) return;
        pickState.chosen.push(pid);
        sfx.point();
        if (pickState.chosen.length >= count) {
          // 정리를 먼저 — 솔로에선 input 이 동기라, 입력 처리 중 뜬 새 프롬프트를
          // restoreStandby 가 덮어 숨겨버리는 재진입 버그가 있다
          const chosen = pickState.chosen;
          pickState = null;
          restoreStandby();
          engine.input({ type: "pick", targets: chosen });
        }
      };
      ui.panel({
        title: p.label || "지목해라!",
        buttons: p.options.map(o => ({ label: `🫵 ${o.name}`, fn: () => doPick(o.pid) })),
        note: count === 2 ? "두 명을 골라라 (아바타를 직접 눌러도 된다)" : "아바타를 직접 눌러도 된다",
      });
      scene.onAvatarClick = pid => {
        if (pid !== engine.myPid && p.options.some(o => o.pid === pid)) doPick(pid);
      };
      break;
    }

    case "number":
      ui.panel({
        title: p.label,
        buttons: (p.options || []).map(v => ({
          label: `${v}`, cls: "calm",
          fn: () => { restoreStandby(); engine.input({ type: "number", value: v }); },
        })),
      });
      break;

    case "nunchi":
      ui.panel({
        title: "👀 눈치게임 — 타이밍이 전부다",
        buttons: [{ label: "🙋 외치기!", cls: "hot", fn: () => {
          engine.input({ type: "claim" });
          ui.panel({ title: "외쳤다! 이제 남들 눈치나 보자", note: "겹쳤다면... 명복을 빈다." });
        } }],
        note: "0.3초 안에 겹치면 같이 죽는다. 마지막까지 남아도 죽는다.",
      });
      break;


    case "word":
      ui.panel({
        title: `📜 "${p.cho}" — 진짜를 골라라!`,
        buttons: (p.options || []).map(w => ({
          label: p.hint === w ? `${w} 📚` : w,
          fn: () => { engine.input({ type: "word", value: w }); ui.hidePanel(); },
        })),
        note: "이미 나온 단어·초성 틀린 단어가 섞여 있다!",
      });
      break;

    case "station":
      ui.panel({
        title: `🚇 ${p.line} — 진짜 역을 골라라!`,
        buttons: (p.options || []).map(s => ({
          label: p.hint === s ? `${s} 📚` : s,
          fn: () => { engine.input({ type: "station", value: s }); ui.hidePanel(); },
        })),
        note: "다른 호선·이미 나온 역이 섞여 있다!",
      });
      break;

    case "line_pick":
      ui.panel({
        title: "🚇 몇 호선?",
        buttons: p.lines.map(l => ({ label: l, fn: () => { restoreStandby(); engine.input({ type: "line", value: l }); } })),
      });
      break;

    case "apart_pull":
      ui.panel({
        title: `🏢 내 손이 맨 아래! (지금 ${p.count}층)`,
        buttons: [{ label: "🖐️ 손 빼기!", cls: "hot", fn: () => { restoreStandby(); engine.input({ type: "pull" }); } }],
      });
      break;

    case "bunny_standby":
      standbyPrompt = p;
      ui.panel({
        title: "🐰 바니바니 — 내 역할은 내가 판단한다!",
        buttons: [
          { label: "🐰 바니바니!", cls: "hot", fn: () => {
            if (bunnyHolder === engine.myPid) {
              // 내가 토끼 — 다음 토끼 지목 서브패널
              const others = players.filter(o => o.pid !== engine.myPid && !o.out);
              ui.panel({
                title: "🐰 바니바니 바니바니! 다음 토끼는?",
                buttons: others.map(o => ({ label: `🫵 ${o.name}`, fn: () => {
                  restoreStandby();
                  engine.input({ type: "pick", targets: [o.pid] });
                } })),
              });
            } else {
              engine.input({ type: "bunny_wrong" });
            }
          } },
          { label: "🥕 당근당근!", cls: "calm", fn: () => engine.input({ type: "danggeun" }) },
        ],
        note: "분홍 링=토끼는 🐰, 그 양옆(청록 링)은 🥕. 잘못 누르면 오버 벌칙!",
      });
      break;

    case "g369":
      ui.panel({
        title: `👏 지금 숫자는 「${p.n}」 — 뭘 해야 하지?`,
        buttons: [
          { label: `🗣 ${p.n}!`, fn: () => { engine.input({ type: "g369", action: "say" }); ui.hidePanel(); } },
          { label: "👏 박수", cls: "calm", fn: () => { engine.input({ type: "g369", action: "clap1" }); ui.hidePanel(); } },
          { label: "👏👏 박수 두 번", cls: "hot", fn: () => { engine.input({ type: "g369", action: "clap2" }); ui.hidePanel(); } },
        ],
        note: "3·6·9가 들어가면 박수, 두 개 들어가면 박수 두 번!",
      });
      break;

    case "death_gift": {
      standbyPrompt = p;
      const meP = players.find(x => x.pid === engine.myPid);
      const myItems = meP?.items || [];
      const pickTarget = itemIdx => {
        const what = itemIdx == null ? "💧 생수 한 컵(빈손 서비스)" :
          `${ITEMS[myItems[itemIdx]].emoji} ${ITEMS[myItems[itemIdx]].name}`;
        ui.panel({
          title: `🎁 ${what} — 누구에게 보낼까?`,
          buttons: p.options.map(o => ({ label: `🎁 ${o.name}`, cls: "calm",
            fn: () => {
              engine.input({ type: "gift", target: o.pid, itemIdx: itemIdx ?? 0 });
              standbyPrompt = null;
              ui.hidePanel();
            } })),
          note: "딱 한 번뿐인 마지막 인심이다.",
        });
      };
      if (!myItems.length) pickTarget(null);
      else ui.panel({
        title: "🎁 유산 남기기 — 내 가방에서 뭘 보낼까?",
        buttons: myItems.map((id, idx) => ({
          label: `${ITEMS[id].emoji} ${ITEMS[id].name}`, fn: () => pickTarget(idx),
        })),
        note: "내가 가진 아이템 중 하나를 남긴다. 빈손이면 생수라도.",
      });
      break;
    }

    case "knight_offer":
      standbyPrompt = p;
      sfx.alarm();
      ui.panel({
        title: `🍶 걸렸다! 흑기사를 지금 쓸까? (5초)`,
        buttons: [
          ...p.options.map(o => ({ label: `🖤 ${o.name}`, fn: () => {
            engine.input({ type: "knight_now", target: o.pid });
            standbyPrompt = null;
          } })),
          { label: "그냥 마신다 🍶", cls: "hot", fn: () => {
            engine.input({ type: "knight_now", target: null });
            standbyPrompt = null;
            ui.hidePanel();
          } },
        ],
        note: `사유: ${p.reason || "벌칙"} — 술자리당 1번뿐인 기회다.`,
      });
      break;

    case "baskin":
      ui.panel({
        title: `🍦 현재 「${p.cur}」 — 몇 개를 부를까?`,
        buttons: p.options.map(o => ({
          label: o.label, cls: o.label.includes("💀") ? "hot" : "calm",
          fn: () => { engine.input({ type: "baskin", k: o.k }); ui.hidePanel(); },
        })),
        note: "21을 부르면 사망. 4·8·12·16·20에서 끊으면 상대를 몰 수 있다.",
      });
      break;

    case "dubu_standby":
      standbyPrompt = p;
      ui.panel({
        title: "🧊 두부 게임 — 초록 링이 나에게 오면 즉시 공격!",
        buttons: [1, 2, 3, 4, 5].map(m => ({
          label: `두부 ${m}모`,   // 모든 보기 같은 색 (사장 지시 — 3모 티 안 나게)
          fn: () => engine.input({ type: "dubu", m }),
        })),
        note: "3모는 나 자신 — 외치면 '두부는 네모~' 셀프 원샷! 차례 아닐 때 누르면 오버 벌칙!",
      });
      break;
  }
}

function updateDubuNote(basePid, order) {
  if (!standbyPrompt || standbyPrompt.kind !== "dubu_standby") return;
  const me = players.find(p => p.pid === engine.myPid);
  if (!me || me.out) return;
  const myIdx = order.indexOf(engine.myPid);
  const baseIdx = order.indexOf(basePid);
  if (myIdx < 0) return;
  const len = order.length;
  let d = myIdx - baseIdx;
  if (d > len / 2) d -= len;
  if (d < -len / 2) d += len;
  const showHint = me.alcohol < 40 || charOf(me.charId).skill.id === "brain";
  let note;
  if (!showHint) note = "😵 취해서 내 모수가 가물가물하다...";
  else if (basePid === engine.myPid) note = "🎯 내가 기준(3모)! 공격 버튼을 눌러라!";
  else if (Math.abs(d) <= 2) note = `지금 나는 두부 ${3 + d}모 (기준의 ${d < 0 ? "왼쪽" : "오른쪽"})`;
  else note = "나는 사정거리 밖이다. 한숨 돌려라.";
  const noteEl = document.querySelector("#action-panel .ap-note");
  if (noteEl) noteEl.textContent = note;
}

// ═══════════════ 도움말 ═══════════════
$("btn-help").onclick = () => {
  if (currentGameId && GAMES[currentGameId]) {
    const g = GAMES[currentGameId];
    ui.help(`${g.emoji} ${g.name}`, g.rules);
  } else {
    ui.help("🍻 MT 시뮬레이터", `8대 술게임을 3D 술자리에서 즐긴다.

· 걸리면 소주 원샷 — 취기가 오르고 체력이 깎인다.
· 취할수록 화면이 흔들리고 버튼이 도망다닌다.
· 취기 100% 또는 체력 0 = 뻗음(관전).
· 게임에서 살아남으면 아이템(숙취해소제 등)을 얻는다. 왼쪽 위 슬롯을 눌러 사용.
· 캐릭터마다 고유 스킬이 있다 (왼쪽 위 배지에 마우스를 올려보라).

게임 중 ❓를 누르면 현재 게임의 규칙이 나온다.`);
  }
};
