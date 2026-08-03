// HUD·액션패널·배너·토스트·벌칙 연출·취기 입력 방해.
import { charOf } from "./characters.js?v=15";
import { ITEMS } from "./items.js?v=15";
import { sfx, say } from "./audio.js?v=19";

const $ = id => document.getElementById(id);

let myPid = null;
let onUseItem = null;
let onUseSkill = null;
let onBuy = null;
let jitterTimer = null;
let timerAnim = null;
let hudMode = "alc";      // 우측 명단 토글: 취기(alc) / 점수(score)
let lastPlayers = [];
let hudPlayersFolded = false;   // 우측 상대 상태바 접힘 여부

// 모달 닫기는 로비에서도 필요하므로 로드 시점에 바인딩
const closeHelp = () => $("modal-help").classList.add("hidden");
$("help-close").onclick = closeHelp;

// 매점 독 접기/펼치기: ^ 로 닫고 v 로 연다
$("sd-toggle").onclick = () => {
  const closed = $("sd-body").classList.toggle("closed");
  $("sd-toggle").textContent = closed ? "v" : "^";
};

// 좌측 '내 상태바' 접기/펼치기 (‹ 접기 · › 펼치기) — 상세를 숨겨 3D 씬을 넓게 본다
$("fold-me").onclick = () => {
  const folded = $("hud-me").classList.toggle("folded");
  $("fold-me").textContent = folded ? "›" : "‹";
  $("fold-me").title = folded ? "내 상태바 펼치기" : "내 상태바 접기";
};

const esc = s => String(s).replace(/[&<>"']/g,
  c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export const ui = {
  init(pid, { useItem, useSkill, buy }) {
    myPid = pid;
    onUseItem = useItem;
    onUseSkill = useSkill;
    onBuy = buy;
  },
  setMyPid(pid) { myPid = pid; },

  // ── 스탯/명단 ──────────────────────────────────────────────────
  stats(players) {
    lastPlayers = players;
    const me = players.find(p => p.pid === myPid);
    if (me) {
      const dead = !!me.out;
      const ch = charOf(me.charId);
      $("me-emoji").textContent = dead ? "🥴" : ch.emoji;
      $("me-name").textContent = me.name + (dead ? " (뻗음)" : "");
      const sk = $("me-skill");
      const knightLeft = ch.skill.id === "knight" ? 2 - (me.knightUses || 0) : 0;
      sk.textContent = ch.skill.name + (ch.skill.id === "knight" ? ` ×${knightLeft}` : "");
      sk.title = dead ? "뻗어서 스킬 사용 불가" : ch.skill.desc;
      // 막내 흑기사: 횟수 남으면 배지가 빛나고, 누르면 발동. 뻗으면 비활성.
      const knightReady = !dead && knightLeft > 0;
      sk.classList.toggle("ready", knightReady);
      sk.onclick = knightReady ? () => onUseSkill?.() : null;
      $("me-hp").style.width = (me.hp / me.maxHp * 100) + "%";
      $("me-alc").style.width = me.alcohol + "%";
      const slots = $("me-items");
      slots.innerHTML = "";
      me.items.forEach((id, idx) => {
        const it = ITEMS[id];
        const el = document.createElement("div");
        el.className = "item-slot";
        el.textContent = it.emoji;
        if (dead) {
          el.style.opacity = 0.35;
          el.title = `${it.name} — 뻗어서 사용 불가 (유산으로 남길 수 있다)`;
        } else {
          el.title = `${it.name} — ${it.desc}`;
          el.onclick = () => onUseItem?.(idx);
        }
        slots.appendChild(el);
      });
      for (let i = me.items.length; i < 3; i++) {
        const el = document.createElement("div");
        el.className = "item-slot"; el.style.opacity = 0.3;
        slots.appendChild(el);
      }
      // 매점 독: HUD 하단 상시 표시, 설명·효과 포함 (뻗으면 폐점)
      $("sd-pts").textContent = `${me.score || 0}점`;
      const sd = $("sd-body");
      sd.innerHTML = "";
      for (const it of Object.values(ITEMS)) {
        const btn = document.createElement("button");
        btn.className = "sd-item";
        btn.innerHTML = `<span class="sd-e">${it.emoji}</span>
          <span class="sd-t"><b></b><small></small></span>
          <span class="sd-p">${it.price}점</span>`;
        btn.querySelector("b").textContent = it.name;
        btn.querySelector("small").textContent = it.desc;
        if (dead) btn.title = "뻗어서 매점 이용 불가";
        const can = !dead && (me.score || 0) >= it.price && me.items.length < 3;
        btn.disabled = !can;
        if (can) btn.onclick = () => onBuy?.(it.id);
        sd.appendChild(btn);
      }
    }
    this._renderHudList(players);
  },

  // 우측 명단: 취기 보기 / 점수 보기 토글 (+ 접기/펼치기)
  _renderHudList(players) {
    const list = $("hud-players");
    list.classList.toggle("folded", hudPlayersFolded);
    list.innerHTML = "";
    const tg = document.createElement("div");
    tg.className = "hud-toggle";
    // 접기/펼치기 버튼 (› 접기 · ‹ 펼치기) — 접히면 상대 명단을 숨겨 씬을 넓게 본다
    const fb = document.createElement("button");
    fb.className = "hud-fold";
    fb.textContent = hudPlayersFolded ? "‹" : "›";
    fb.title = hudPlayersFolded ? "상대 상태바 펼치기" : "상대 상태바 접기";
    fb.onclick = () => { hudPlayersFolded = !hudPlayersFolded; ui._renderHudList(lastPlayers); };
    tg.appendChild(fb);
    if (!hudPlayersFolded) {
      for (const [mode, label] of [["alc", "🍶 취기"], ["score", "🏆 점수"]]) {
        const b = document.createElement("button");
        b.textContent = label;
        b.className = hudMode === mode ? "on" : "";
        b.onclick = () => { hudMode = mode; ui._renderHudList(lastPlayers); };
        tg.appendChild(b);
      }
    }
    list.appendChild(tg);
    if (hudPlayersFolded) return;   // 접힘: 폴드 버튼만 남기고 종료

    const rows = hudMode === "score"
      ? [...players].sort((a, b) => (b.score || 0) - (a.score || 0))
      : players;
    const medal = i => ["🥇", "🥈", "🥉"][i] || "";
    rows.forEach((p, i) => {
      const ch = charOf(p.charId);
      const el = document.createElement("div");
      el.className = "pp" + (p.out ? " ko" : "");
      el.dataset.pid = p.pid;
      if (hudMode === "score") {
        el.innerHTML = `<span>${ch.emoji}</span><b>${medal(i)}${p.name}</b>
          <span class="pts">${p.score || 0}점</span>`;
      } else {
        el.innerHTML = `<span>${ch.emoji}</span><b>${p.name}</b>
          <span class="mini-alc"><i style="width:${p.alcohol}%"></i></span>`;
      }
      list.appendChild(el);
    });
  },

  setTurn(pid) {
    document.querySelectorAll(".pp").forEach(el =>
      el.classList.toggle("turn", el.dataset.pid === pid));
  },

  // ── 배너/챈트/토스트 ───────────────────────────────────────────
  banner(text, ms = 2600) {
    const b = $("banner");
    b.textContent = text;
    b.classList.remove("hidden");
    clearTimeout(b._t);
    if (ms) b._t = setTimeout(() => b.classList.add("hidden"), ms);
  },
  hideBanner() { $("banner").classList.add("hidden"); },
  chant(text, speak = true) {
    const c = $("chant");
    c.textContent = text;
    c.classList.remove("hidden");
    c.style.animation = "none"; void c.offsetWidth; c.style.animation = "";
    clearTimeout(c._t);
    c._t = setTimeout(() => c.classList.add("hidden"), 1900);
    if (speak) say(text.replace(/[~!♪🍶🍻]/g, ""));
  },
  toast(text, kind = "") {
    const t = document.createElement("div");
    t.className = "toast " + kind;
    t.textContent = text;
    $("toasts").appendChild(t);
    setTimeout(() => t.remove(), 2800);
  },

  // ── 비트 바 ────────────────────────────────────────────────────
  showBeats(show) { $("beat-bar").classList.toggle("hidden", !show); },
  beat(i) {
    document.querySelectorAll("#beat-bar i").forEach((el, idx) =>
      el.classList.toggle("on", idx === i));
    sfx.beat(i === 0);
  },

  // ── 액션 패널 ──────────────────────────────────────────────────
  panel({ title, buttons = [], input = null, note = "" }) {
    const p = $("action-panel");
    p.innerHTML = "";
    if (title) {
      const t = document.createElement("div");
      t.className = "ap-title"; t.textContent = title;
      p.appendChild(t);
    }
    if (buttons.length) {
      const wrap = document.createElement("div");
      wrap.className = "ap-btns";
      for (const b of buttons) {
        const el = document.createElement("button");
        el.textContent = b.label;
        if (b.cls) el.className = b.cls;
        el.onclick = () => b.fn?.();
        if (b.id) el.id = b.id;
        wrap.appendChild(el);
      }
      p.appendChild(wrap);
    }
    if (input) {
      const row = document.createElement("div");
      row.className = "ap-input-row";
      const inp = document.createElement("input");
      inp.placeholder = input.placeholder || "";
      if (input.numeric) inp.inputMode = "numeric";
      const btn = document.createElement("button");
      btn.textContent = input.btn || "입력";
      const submit = () => { const v = inp.value.trim(); if (v) { input.onSubmit(v); inp.value = ""; } };
      btn.onclick = submit;
      inp.onkeydown = e => { if (e.key === "Enter") submit(); };
      row.append(inp, btn);
      p.appendChild(row);
      setTimeout(() => inp.focus(), 60);
    }
    if (note) {
      const n = document.createElement("div");
      n.className = "ap-note"; n.textContent = note;
      p.appendChild(n);
    }
    p.classList.remove("hidden");
  },
  hidePanel() { $("action-panel").classList.add("hidden"); },

  // ── 타이머 바 ──────────────────────────────────────────────────
  timerRun(ms) {
    this.timerStop();
    const wrap = $("timer-wrap"), fill = $("timer-fill");
    wrap.classList.remove("hidden");
    const t0 = performance.now();
    timerAnim = setInterval(() => {
      const k = Math.min(1, (performance.now() - t0) / ms);
      fill.style.width = (100 - k * 100) + "%";
      if (k >= 1) this.timerStop();
    }, 60);
  },
  timerStop() {
    clearInterval(timerAnim); timerAnim = null;
    $("timer-wrap").classList.add("hidden");
    $("timer-fill").style.width = "100%";
  },

  // ── 게임 선택 ──────────────────────────────────────────────────
  gameSelect(registry, canPick, onPick, sub) {
    const gs = $("game-select");
    $("gs-sub").textContent = sub || (canPick ? "카드를 눌러 시작" : "호스트가 게임을 고르는 중…");
    const grid = $("game-grid");
    grid.innerHTML = "";
    for (const g of Object.values(registry)) {
      const card = document.createElement("div");
      card.className = "game-card";
      card.innerHTML = `<div class="ge">${g.emoji}</div><div class="gn">${g.name}</div>
        <div class="gd">${g.desc}</div>`;
      if (canPick) card.onclick = () => onPick(g.id);
      else card.style.opacity = 0.55;
      grid.appendChild(card);
    }
    gs.classList.remove("hidden");
  },
  hideGameSelect() { $("game-select").classList.add("hidden"); },

  help(title, body) {
    $("help-title").textContent = title;
    $("help-body").textContent = body;
    $("modal-help").classList.remove("hidden");
  },

  // ── 입장 가능한 방 목록 모달 ───────────────────────────────────
  roomList(rooms, onPick) {
    $("help-title").textContent = "🚪 입장 가능한 방";
    const body = $("help-body");
    body.innerHTML = "";
    if (!rooms.length) {
      body.innerHTML = "<p>지금 열려 있는 방이 없다. 직접 만들어서 코드를 뿌려라!</p>";
    } else {
      const list = document.createElement("div");
      list.className = "room-list";
      for (const r of rooms) {
        const btn = document.createElement("button");
        btn.className = "room-row";
        btn.innerHTML = `<b>${r.locked ? "🔒" : "🍻"} ${esc(r.host)}의 방</b>
          <span>${esc(r.code)} · ${r.count}명</span>`;
        btn.onclick = () => onPick(r.code, r.locked);
        list.appendChild(btn);
      }
      body.appendChild(list);
    }
    $("modal-help").classList.remove("hidden");
  },

  // ── 전체 게임 규칙 모달 (로비에서도 접근) ──────────────────────
  rulesAll(registry) {
    $("help-title").textContent = "📖 게임 규칙 (10종)";
    const body = $("help-body");
    // 언제든 다시 볼 수 있게 고지를 규칙 맨 위에 고정한다 (만 19세 이용가 · 음주 조장 아님)
    body.innerHTML = `<p class="rank-sub">🔞 만 19세 이상 이용가 — 이 게임은 실제 음주를 권하거나
      미화하지 않습니다. 무리한 음주는 건강을 해칩니다.</p>`;
    for (const g of Object.values(registry)) {
      const h = document.createElement("h4");
      h.className = "rule-h";
      h.textContent = `${g.emoji} ${g.name}`;
      const t = document.createElement("p");
      t.className = "rule-t";
      t.textContent = g.rules;
      body.append(h, t);
    }
    $("modal-help").classList.remove("hidden");
  },

  // ── 실시간 랭킹 모달 (mine = 내 닉네임이면 그 줄을 강조) ───────
  //    tabs = {board, boards:[{key,label}], onTab} 이면 기간/모드 탭을 그린다
  rank(list, subtitle = "", mine = "", tabs = null) {
    $("help-title").textContent = "🏆 실시간 랭킹";
    const medal = i => ["🥇", "🥈", "🥉"][i] || `${i + 1}위`;
    $("help-body").innerHTML =
      (tabs ? `<div class="rank-tabs">` + tabs.boards.map(b =>
        `<button data-b="${b.key}"${b.key === tabs.board ? ' class="on"' : ""}>${esc(b.label)}</button>`
      ).join("") + `</div>` : "") +
      (subtitle ? `<p class="rank-sub">${esc(subtitle)}</p>` : "") +
      (list.length
        ? `<ol class="rank-list">` + list.map((r, i) =>
            `<li${r.name === mine ? ' class="me"' : ""}><b>${medal(i)}</b> ${charOf(r.char).emoji} ${esc(r.name)}
             <span>${r.score}점 · ${r.plays || 1}판</span></li>`).join("") + `</ol>`
        : `<p>아직 기록이 없다. 첫 술자리의 전설이 되어라!</p>`);
    if (tabs) {
      $("help-body").querySelectorAll(".rank-tabs button").forEach(b =>
        b.onclick = () => tabs.onTab(b.dataset.b));
    }
    $("modal-help").classList.remove("hidden");
  },

  // ── 랭킹 등록 모달: 닉네임을 받아 submit(nick) 을 호출한다 ─────
  //    submit 은 {ok, msg} 를 반환(실패 시 모달에 사유 표시, 성공 시 호출측이 화면 전환)
  rankForm({ score, name = "", submit, cancel }) {
    $("help-title").textContent = "🏆 랭킹 등록";
    $("help-body").innerHTML = `
      <p class="rank-sub">이번 술자리 점수 <b>${score}점</b> — 닉네임을 남기면 실시간 랭킹에 오른다.</p>
      <div class="rank-form">
        <input id="rank-nick" maxlength="12" placeholder="랭킹에 올릴 닉네임" autocomplete="off" value="${esc(name)}">
        <button id="rank-go" class="big amber">등록</button>
      </div>
      <p id="rank-msg" class="err"></p>`;
    const go = async () => {
      const nick = $("rank-nick").value.trim();
      if (!nick) { $("rank-msg").textContent = "닉네임을 입력해주세요"; return; }
      $("rank-go").disabled = true;
      $("help-close").onclick = closeHelp;   // 등록을 누른 뒤엔 '취소'가 아니다
      const res = await submit(nick);
      if (!res || !res.ok) {
        $("rank-msg").textContent = (res && res.msg) || "등록 실패 — 잠시 후 다시 시도해라";
        $("rank-go").disabled = false;
      }
    };
    $("rank-go").onclick = go;
    $("rank-nick").onkeydown = e => { if (e.key === "Enter") go(); };
    $("help-close").onclick = () => { $("help-close").onclick = closeHelp; closeHelp(); cancel && cancel(); };
    $("modal-help").classList.remove("hidden");
    $("rank-nick").focus();
  },

  // ── 안내 모달 (19세 이용가 고지 등) ─────────────────────────────
  notice({ title, html, okText = "확인", onOk }) {
    $("help-title").textContent = title;
    $("help-body").innerHTML = html;
    const close = $("help-close");
    const prev = close.textContent;
    close.textContent = okText;
    close.onclick = () => {
      closeHelp();
      close.textContent = prev;
      close.onclick = closeHelp;
      onOk && onOk();
    };
    $("modal-help").classList.remove("hidden");
  },

  // 다음 모달 닫기 1회에 후처리를 건다 (예: 랭킹 확인 후 로비로 나가기)
  onClose(fn) {
    $("help-close").onclick = () => { closeHelp(); $("help-close").onclick = closeHelp; fn(); };
  },

  // ── 벌칙 연출 ──────────────────────────────────────────────────
  penaltyFx(name, reason) {
    const fx = $("penalty-fx");
    fx.querySelector(".ptext").textContent = `${name} 원샷!\n(${reason})`;
    fx.classList.remove("hidden");
    sfx.drink();
    say(`${name} 마셔라 마셔라 마셔라!`);
    setTimeout(() => fx.classList.add("hidden"), 1900);
  },

  // ── 취기 시각효과 + 입력 방해 ──────────────────────────────────
  setDrunk(alc, cheongsim) {
    const root = document.getElementById("ui-root");
    root.classList.remove("drunk1", "drunk2", "drunk3");
    const eff = cheongsim ? 0 : alc;
    if (eff > 75) root.classList.add("drunk3");
    else if (eff > 55) root.classList.add("drunk2");
    else if (eff > 35) root.classList.add("drunk1");
    document.getElementById("double-vision").classList.toggle("on", eff > 85);

    // 버튼 지터: 취할수록 액션 버튼이 돌아다녀 정답 입력을 방해한다
    clearInterval(jitterTimer);
    if (eff > 50) {
      const amp = (eff - 50) / 50 * 26;   // 최대 ±26px
      jitterTimer = setInterval(() => {
        document.documentElement.style.setProperty("--jx", (Math.random() - 0.5) * amp * 2 + "px");
        document.documentElement.style.setProperty("--jy", (Math.random() - 0.5) * amp + "px");
      }, 650);
    } else {
      document.documentElement.style.setProperty("--jx", "0px");
      document.documentElement.style.setProperty("--jy", "0px");
    }
  },
};
