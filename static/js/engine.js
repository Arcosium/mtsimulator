// 게임 엔진 — 호스트(또는 솔로) 브라우저에서 권위적으로 돌아가고,
// 모든 상태 변화는 bus 이벤트로 방송된다(멀티에선 net 으로 릴레이).
import { bus } from "./bus.js?v=15";
import { charOf } from "./characters.js?v=15";
import { ITEMS } from "./items.js?v=15";

export class Engine {
  constructor() {
    this.role = "solo";        // solo | host | client
    this.net = null;
    this.myPid = "me";
    this.players = [];         // {pid,name,charId,isBot,hp,maxHp,alcohol,items,buffs,skillUsed,out,bot}
    this.game = null;          // 현재 게임 모듈 인스턴스
    this.gameId = null;
    this.timers = new Set();
    this.soberTimer = null;
    this.difficulty = "normal";
    this.registry = null;      // 게임 레지스트리 (main 에서 주입)
    this.gamesPlayed = 0;      // 판이 거듭될수록 템포 가속
    this.lastLoser = null;     // 마지막으로 걸린 사람 = 다음 게임 선택권자
    this.pickerPid = null;
    this.lastGameId = null;    // 노잼샷 판정용
    this.sameGameStreak = 0;
    this.proposerPid = null;   // 이번 게임 제안자 — 진행은 그 오른쪽부터
    this.penalized = new Set();// 이번 게임에서 벌칙 받은 pid (생존 점수용)
  }

  // 판이 거듭될수록 빨라지는 전역 템포 배율 (기본 1.1배 → 최대 ~1.76배)
  tempo() { return 1.1 * (1 + Math.min(0.6, this.gamesPlayed * 0.07)); }

  // 게임 진행 시작 인덱스 = 제안자의 오른쪽(다음 자리)
  startIdx(order) {
    const i = order.indexOf(this.proposerPid);
    return i >= 0 ? (i + 1) % order.length : 0;
  }

  // 점수 획득 (회장 '분위기 메이커'는 1.5배)
  gainScore(p, amt) {
    const mult = charOf(p.charId).skill.id === "leader" ? 1.5 : 1;
    p.score = (p.score || 0) + Math.round(amt * mult);
  }

  // ── 방송: 로컬 bus + (호스트면) 네트워크 릴레이 ──────────────────
  emit(type, payload) {
    bus.emit(type, payload);
    if (this.role === "host" && this.net) this.net.sendState({ type, payload });
  }

  // 클라이언트: 서버에서 온 호스트 이벤트를 로컬 bus 로 재방송
  onRemoteState({ type, payload }) { bus.emit(type, payload); }

  isAuthority() { return this.role !== "client"; }

  // ── 플레이어 셋업 ────────────────────────────────────────────────
  makePlayer({ pid, name, charId, isBot = false, bot = null }) {
    const ch = charOf(charId);
    return {
      pid, name, charId, isBot, bot,
      hp: ch.hp, maxHp: ch.hp, alcohol: 0, score: 0,
      items: isBot ? [] : ["water"],
      buffs: {}, skillUsed: {}, out: false,
    };
  }

  setPlayers(players) { this.players = players; }

  playerOf(pid) { return this.players.find(p => p.pid === pid); }
  alive() { return this.players.filter(p => !p.out); }
  seatOf(pid) { return this.players.findIndex(p => p.pid === pid); }

  publicPlayers() {
    return this.players.map(p => ({
      pid: p.pid, name: p.name, charId: p.charId, isBot: p.isBot,
      hp: p.hp, maxHp: p.maxHp, alcohol: Math.round(p.alcohol),
      items: p.items, out: p.out, score: p.score || 0,
      skillUsed: p.skillUsed, knightUses: p.knightUses || 0,
      cheongsim: !!(p.buffs.cheongsimUntil && p.buffs.cheongsimUntil > Date.now()),
    }));
  }

  broadcastRoster() { this.emit("roster", { players: this.publicPlayers(), difficulty: this.difficulty }); }
  broadcastStats() { this.emit("stats", { players: this.publicPlayers() }); }

  // ── 타이머 (게임 종료 시 일괄 해제) ──────────────────────────────
  schedule(fn, ms) {
    const id = setTimeout(() => { this.timers.delete(id); fn(); }, ms);
    this.timers.add(id);
    return id;
  }
  every(fn, ms) {
    const id = setInterval(fn, ms);
    this.timers.add(id);
    return id;
  }
  cancel(id) { clearTimeout(id); clearInterval(id); this.timers.delete(id); }
  clearTimers() { this.timers.forEach(id => { clearTimeout(id); clearInterval(id); }); this.timers.clear(); }

  // 난이도별 체감 배율: 어려울수록 더 빨리 취하고 체력도 빨리 닳는다
  diffTough() { return { easy: 0.85, normal: 1.0, hard: 1.25 }[this.difficulty] || 1.0; }

  // ── 술 깨기 + 체력 자연 소모 루프 ────────────────────────────────
  startSoberLoop() {
    if (!this.isAuthority() || this.soberTimer) return;
    this.soberTimer = setInterval(() => {
      let changed = false;
      const tough = this.diffTough();
      for (const p of this.players) {
        if (p.out) continue;
        if (p.alcohol > 0) {
          const rate = charOf(p.charId).skill.id === "ironLiver" ? 0.4 : 0.2;
          p.alcohol = Math.max(0, p.alcohol - rate);
          changed = true;
        }
        // 밤은 깊어간다: 체력은 서서히, 취할수록 더 빨리 고갈된다
        const drain = (0.2 + (p.alcohol / 100) * 0.3) * tough;
        p.hp = Math.max(0, p.hp - drain);
        changed = true;
        if (p.hp <= 0) {
          p.out = true;
          this.emit("banner", { text: `😴 ${p.name}, 조용히 잠들었다...`, ms: 2600 });
          this.emit("ko", { pid: p.pid });
          this.setupDeathGift(p);
        }
      }
      if (changed) this.broadcastStats();
      this.botAutoItems();
    }, 1000);
  }
  stopSoberLoop() { clearInterval(this.soberTimer); this.soberTimer = null; }

  // ── 게임 수명주기 ────────────────────────────────────────────────
  startGame(gameId, pickedBy = null) {
    if (!this.isAuthority() || this.game || this.gameId) return;
    const def = this.registry?.[gameId];
    if (!def) return;
    if (this.alive().length < (def.min || 3)) {
      this.emit("toast", { text: `이 게임은 최소 ${def.min}명 필요!`, kind: "warn" });
      return;
    }
    // 노잼샷: 같은 게임 3연속 제안이면 제안자가 마시고 시작한다
    if (gameId === this.lastGameId) this.sameGameStreak++;
    else { this.sameGameStreak = 1; this.lastGameId = gameId; }
    this.lastLoser = null;
    this.proposerPid = pickedBy || this.myPid;   // 진행은 제안자의 오른쪽부터
    this.penalized = new Set();
    this.gameId = gameId;
    this.emit("phase", { phase: "game", gameId });
    let delay = 0;
    if (this.sameGameStreak >= 2) {
      const p = this.playerOf(pickedBy) || this.playerOf(this.myPid);
      this.emit("banner", { text: `😑 「${def.name}」 또 하자고? (${this.sameGameStreak}연속)`, ms: 2400 });
      this.emit("chant", { text: "노잼! 노잼! 노잼샷~ 🍶" });
      this.schedule(() => this.penalty(p.pid, { mult: 0.7, reason: "노잼샷 — 같은 게임 연속 제안" }), 1300);
      delay = 3000;
    }
    this.schedule(() => {
      if (!this.gameId) return;   // 노잼샷 KO 등으로 세션이 끝났으면 중단
      this.game = def.create(this);
      this.game.start();
    }, delay);
  }

  endGame({ delayMs = 2600 } = {}) {
    if (!this.game) return;
    const g = this.game;
    this.game = null;
    this.gameId = null;
    try { g.stop?.(); } catch (e) { console.error(e); }
    this.clearTimers();
    // 생존 점수: 이번 게임에서 벌칙 없이 살아남은 사람 +10
    for (const p of this.alive()) {
      if (!this.penalized.has(p.pid)) this.gainScore(p, 10);
    }
    this.broadcastStats();
    this.gamesPlayed++;
    this.emit("game_end", {});

    // 걸린 사람이 다음 게임을 제안한다 (뻗었으면 호스트에게)
    const lp = this.lastLoser ? this.playerOf(this.lastLoser) : null;
    const picker = lp && !lp.out ? lp.pid : null;
    this.schedule(() => this.enterSelect(picker), delayMs);
  }

  // 세션 종료: 2명만 남으면 끝 — 최종 랭킹 정산
  sessionOver() {
    this.stopSoberLoop();
    this.clearTimers();
    this.emit("banner", { text: "🏁 2명 남았다! 오늘 술자리는 여기까지 — 최종 랭킹 정산 🏆", ms: 6000 });
    this.emit("session_over", { players: this.publicPlayers() });
  }

  // 게임 선택 화면 진입 — 선택권자에게 15초 제한, 못 고르면 원샷 후 랜덤 시작
  enterSelect(picker) {
    if (this.alive().length <= 2) {
      this.sessionOver();
      return;
    }
    // 선택권자는 반드시 살아있는 사람이어야 한다 (죽은 호스트가 고르던 버그 수정)
    let chooser = picker && !this.playerOf(picker)?.out ? picker : null;
    if (!chooser) {
      const host = this.playerOf(this.myPid);
      if (host && !host.out) chooser = this.myPid;
      else {
        const alive = this.alive();
        chooser = alive[Math.floor(Math.random() * alive.length)].pid;
      }
    }
    this.pickerPid = chooser;
    this.emit("phase", { phase: "select", picker: chooser });

    const randomStart = byPid => {
      if (this.game || this.gameId || !this.registry) return;
      const ids = Object.keys(this.registry)
        .filter(id => this.alive().length >= (this.registry[id].min || 3));
      if (ids.length) this.startGame(ids[Math.floor(Math.random() * ids.length)], byPid);
    };

    const pk = this.playerOf(chooser);
    if (pk?.isBot) {
      // 봇 선택: 노잼샷 위기(2연속)면 대개 다른 게임으로 회피, 가끔은 자폭
      this.schedule(() => {
        if (this.game || this.gameId || !this.registry) return;
        const ids = Object.keys(this.registry)
          .filter(id => this.alive().length >= (this.registry[id].min || 3));
        let pool = ids;
        if (this.sameGameStreak >= 1 && Math.random() < 0.85)
          pool = ids.filter(id => id !== this.lastGameId);
        const id = pool[Math.floor(Math.random() * pool.length)];
        this.emit("toast", { text: `${pk.name}: "다음은 「${this.registry[id].name}」 간다!"` });
        this.startGame(id, pk.pid);
      }, 2800);
      return;
    }

    // 사람 선택권자: 15초 안에 못 고르면 결정장애 원샷
    this.emit("timer", { pid: chooser, ms: 15000 });
    this.schedule(() => {
      if (this.game || this.gameId) return;
      const cp = this.playerOf(chooser);
      this.emit("banner", { text: `⏰ ${cp?.name} 결정 장애... 원샷!`, ms: 2400 });
      this.penalty(chooser, { mult: 0.7, reason: "게임 선택 15초 초과 — 결정 장애" });
      this.schedule(() => randomStart(chooser), 2300);
    }, 15000);
  }

  // ── 입력 라우팅 ─────────────────────────────────────────────────
  input(data) {                       // 내 로컬 입력
    if (this.role === "client") this.net?.sendInput(data);
    else this.handleInput(this.myPid, data);
  }
  handleInput(pid, data) {            // 호스트에서 실제 처리
    if (!data) return;
    if (data.type === "use_item") return this.useItem(pid, data.idx);
    if (data.type === "buy") return this.buyItem(pid, data.item);
    if (data.type === "gift") {
      // 뻗은 사람의 유산 선물 (1회): 내 가방에서 하나 골라 보낸다. 빈손이면 생수.
      const p = this.playerOf(pid);
      const t = this.playerOf(data.target);
      if (!p || !p.out || !p.pendingGift || !t || t.out) return;
      if (t.items.length >= 3) {
        this.emit("shop_result", { pid, ok: false, msg: `${t.name}의 가방이 꽉 찼다 — 다른 사람에게` });
        setTimeout(() => {
          if (!p.pendingGift) return;
          this.emit("prompt", { pid, kind: "death_gift",
            options: this.alive().map(o => ({ pid: o.pid, name: o.name })) });
        }, 1200);
        return;
      }
      let item;
      if (!p.items.length) item = "water";
      else {
        const idx = Math.max(0, Math.min(p.items.length - 1, parseInt(data.itemIdx) || 0));
        item = p.items.splice(idx, 1)[0];
      }
      p.pendingGift = false;
      t.items.push(item);
      this.emit("death_gift", { from: pid, to: t.pid, item });
      this.broadcastStats();
      return;
    }
    if (data.type === "knight_now") {
      // 걸린 순간의 흑기사 오퍼 응답
      const pp = this.pendingKnight?.get(pid);
      if (!pp) return;
      this.pendingKnight.delete(pid);
      this.emit("knight_offer_end", { pid });
      const p = this.playerOf(pid);
      const t = data.target ? this.playerOf(data.target) : null;
      if (p && t && !t.out && t.pid !== pid
          && charOf(p.charId).skill.id === "knight" && (p.knightUses || 0) < 2) {
        p.knightUses = (p.knightUses || 0) + 1;
        p.buffs.knightTarget = t.pid;
        this.emit("banner", { text: `🖤 ${p.name}: "${t.name} 선배가 대신 마셔주세요!" (${2 - p.knightUses}회 남음)`, ms: 2400 });
      }
      this.penalty(pid, { ...pp, _resumed: true });
      return;
    }
    if (data.type === "select_game") {
      // 선택권자(걸린 사람)만, 없으면 호스트만 게임을 고를 수 있다
      const allowed = this.pickerPid ? pid === this.pickerPid : pid === this.myPid;
      if (allowed) this.startGame(data.value, pid);
      return;
    }
    if (data.type === "use_skill") {
      // 막내 흑기사 지목: 술자리당 2번, 능동 발동
      const p = this.playerOf(pid);
      const t = this.playerOf(data.target);
      if (p && !p.out && charOf(p.charId).skill.id === "knight"
          && (p.knightUses || 0) < 2 && !p.buffs.knightTarget
          && t && !t.out && t.pid !== pid) {
        p.knightUses = (p.knightUses || 0) + 1;
        p.buffs.knightTarget = t.pid;
        this.emit("banner", { text: `🖤 ${p.name}: "${t.name} 선배가 제 흑기사예요~" (${2 - p.knightUses}회 남음)`, ms: 2800 });
        this.broadcastStats();
      }
      return;
    }
    this.game?.onInput?.(pid, data);
  }

  // ── 스탯 조작 ────────────────────────────────────────────────────
  addAlcohol(p, delta) { p.alcohol = Math.min(100, Math.max(0, p.alcohol + delta)); }
  addHp(p, delta) { p.hp = Math.min(p.maxHp, Math.max(0, p.hp + delta)); }

  // ── 벌칙 (핵심): 스킬/버프 반영 후 취기·체력 적용 ─────────────────
  penalty(pid, { mult = 1, reason = "벌칙", by = null, _resumed = false } = {}) {
    let p = this.playerOf(pid);
    if (!p || p.out) return;
    if (!_resumed) {
      this.lastLoser = p.pid;   // 걸린 사람(전가 전 기준)이 다음 게임 선택권을 갖는다
      this.penalized.add(p.pid);
      p.score = (p.score || 0) - 5;

      // 막내(흑기사) 인간이 횟수가 남은 채 걸리면: 5초간 "지금 흑기사 쓸까?" 오퍼
      if (!p.isBot && charOf(p.charId).skill.id === "knight"
          && (p.knightUses || 0) < 2 && !p.buffs.knightTarget
          && this.alive().filter(o => o.pid !== p.pid).length > 0) {
        if (!this.pendingKnight) this.pendingKnight = new Map();
        if (!this.pendingKnight.has(p.pid)) {
          this.pendingKnight.set(p.pid, { mult, reason, by });
          this.emit("prompt", { pid: p.pid, kind: "knight_offer", reason,
            options: this.alive().filter(o => o.pid !== p.pid)
              .map(o => ({ pid: o.pid, name: o.name })) });
          this.emit("timer", { pid: p.pid, ms: 5000 });
          setTimeout(() => {   // 게임 타이머 정리와 무관하게 살아야 하므로 raw
            const pp = this.pendingKnight.get(p.pid);
            if (!pp) return;
            this.pendingKnight.delete(p.pid);
            this.emit("knight_offer_end", { pid: p.pid });
            this.penalty(p.pid, { ...pp, _resumed: true });
          }, 5200);
          return;
        }
      }
    }

    // 막내 스킬 흑기사: 미리 지목해 둔 사람이 대신 마신다
    if (p.buffs.knightTarget) {
      const kt = this.playerOf(p.buffs.knightTarget);
      delete p.buffs.knightTarget;
      if (kt && !kt.out) {
        this.emit("proxy", { from: p.pid, to: kt.pid, skill: true });
        p = kt;
      }
    }
    const ch = charOf(p.charId);

    // 난이도가 어려울수록 더 독한 술 (취기·체력 타격 증가)
    let gain = ch.tol * mult * this.diffTough();
    if (p.buffs.snack) { gain *= 0.7; delete p.buffs.snack; this.emit("toast", { text: `🍗 ${p.name} 안주 찬스 발동!`, kind: "good" }); }
    // 걸릴 때의 체력 타격은 소폭 (체력은 주로 시간이 깎는다)
    const hpLoss = 4 * mult * this.diffTough() * (ch.skill.id === "body" ? 0.5 : 1);

    this.addAlcohol(p, gain);
    this.addHp(p, -hpLoss);
    this.emit("penalty", { pid: p.pid, reason, gain: Math.round(gain) });

    const ko = p.hp <= 0 || p.alcohol >= 100;
    // 공격 점수: 남을 마시게 한 사람 +5, KO까지 시키면 +30
    if (by && by !== p.pid) {
      const bp = this.playerOf(by);
      if (bp) {
        this.gainScore(bp, ko ? 30 : 5);
        if (ko) this.emit("toast", { text: `🏆 ${bp.name}, KO 보너스!`, kind: "good" });
      }
    }
    this.broadcastStats();

    if (ko) {
      p.out = true;
      this.emit("ko", { pid: p.pid });
      this.broadcastStats();
      this.setupDeathGift(p);
    }
  }

  // ── 유산 선물: 뻗은 사람이 딱 1번 랜덤 아이템을 남긴다 ──────────
  // (게임 타이머와 무관하게 살아야 하므로 raw setTimeout 사용)
  setupDeathGift(p) {
    if (p.isBot) {
      // 봇은 즉시 무작위 생존자에게 자기 아이템(없으면 생수)을 선물
      setTimeout(() => {
        const cands = this.alive().filter(o => o.items.length < 3);
        if (!cands.length) return;
        const to = cands[Math.floor(Math.random() * cands.length)];
        const item = p.items.length
          ? p.items.splice(Math.floor(Math.random() * p.items.length), 1)[0]
          : "water";
        to.items.push(item);
        this.emit("death_gift", { from: p.pid, to: to.pid, item });
        this.broadcastStats();
      }, 2200);
    } else {
      // 사람은 지목 프롬프트 (게임 정리 연출이 끝난 뒤에 띄운다)
      p.pendingGift = true;
      setTimeout(() => {
        if (!p.pendingGift) return;
        this.emit("prompt", { pid: p.pid, kind: "death_gift",
          options: this.alive().map(o => ({ pid: o.pid, name: o.name })) });
      }, 3400);
    }
  }

  // ── 아이템 ───────────────────────────────────────────────────────
  useItem(pid, idx) {
    const p = this.playerOf(pid);
    if (!p || p.out) return;
    const itemId = p.items[idx];
    const item = ITEMS[itemId];
    if (!item) return;
    p.items.splice(idx, 1);
    const mult = charOf(p.charId).skill.id === "body" ? 1.5 : 1;
    item.apply(this, p, mult);
    this.emit("item_use", { pid, item: itemId });
    this.broadcastStats();
  }

  // ── 상점: 포인트로 아이템 구매 (자동 드랍 없음) ──────────────────
  buyItem(pid, itemId) {
    const p = this.playerOf(pid);
    const it = ITEMS[itemId];
    if (!p || p.out || !it) return;
    if (p.items.length >= 3)
      return this.emit("shop_result", { pid, ok: false, msg: "가방이 꽉 찼다 (최대 3개)" });
    if ((p.score || 0) < it.price)
      return this.emit("shop_result", { pid, ok: false, msg: `포인트 부족 — ${it.price}점 필요` });
    p.score -= it.price;
    p.items.push(itemId);
    this.emit("shop_result", { pid, ok: true, msg: `${it.emoji} ${it.name} 구매! (-${it.price}점)` });
    this.emit("item_gain", { pid, item: itemId, bought: true });
    this.broadcastStats();
  }

  botBuy(p, prefs) {
    for (const id of prefs) {
      const it = ITEMS[id];
      if (p.items.length < 3 && (p.score || 0) >= it.price) {
        p.score -= it.price;
        p.items.push(id);
        this.emit("toast", { text: `🛒 ${p.name}: ${it.emoji} ${it.name} 구매`, kind: "" });
        return p.items.length - 1;
      }
    }
    return -1;
  }

  botAutoItems() {
    for (const p of this.players) {
      if (!p.isBot || p.out) continue;
      // 필요하면 포인트로 사서 바로 마신다
      if (p.alcohol > 62) {
        let idx = p.items.findIndex(i => i === "hangover_cure" || i === "water" || i === "bacchus");
        if (idx < 0) idx = this.botBuy(p, ["hangover_cure", "water"]);
        if (idx >= 0) this.useItem(p.pid, idx);
      } else if (p.hp < p.maxHp * 0.35) {
        let idx = p.items.findIndex(i => i === "honey" || i === "haejang" || i === "bacchus");
        if (idx < 0) idx = this.botBuy(p, ["haejang", "honey", "bacchus"]);
        if (idx >= 0) this.useItem(p.pid, idx);
      }
    }
  }

  // ── 봇 반응 모델: 난이도·취기에 따른 지연/실수율 ─────────────────
  // 봇이 너무 잘하지 않게 전역 실수율을 높게 잡는다 (사장 지시 2026-07-18):
  // 상수 바닥(+0.02) + 난이도 배율 상향. 게임별 base 는 그대로 두고 여기서만 조절.
  botReaction(p, baseMs = 700) {
    // AI 템포 소폭 상향 (사장 피드백 — 개인전 봇들이 굼뜸)
    const diffMult = { easy: 1.4, normal: 1.0, hard: 0.55 }[this.difficulty] || 1.0;
    const drunkMult = 1 + (p.alcohol / 100) * 1.8;
    return baseMs * diffMult * drunkMult * (0.65 + Math.random() * 0.85);
  }
  botErr(p, base = 0.06) {
    // 양주(hard) 봇은 확실히 고인물 (실수율 대폭 하락)
    const diffMult = { easy: 3.0, normal: 1.8, hard: 0.55 }[this.difficulty] || 1.8;
    const floor = this.difficulty === "hard" ? 0.008 : 0.02;
    return Math.min(0.9, (floor + base * diffMult) * (1 + (p.alcohol / 100) * 2.5));
  }
}
