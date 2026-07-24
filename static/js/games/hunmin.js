// 훈민정음 — 초성 두 개로 시작하는 두 글자 단어를 순발력으로 뱉는다.
import { WORD_SETS, matchesChosung } from "../data/wordbank.js?v=15";
import { charOf } from "../characters.js?v=15";

export default {
  id: "hunmin", name: "훈민정음", emoji: "📜", min: 3,
  desc: "초성 두 개, 뇌 필터 끄고 단어를 뱉어라",
  rules: `제시된 초성 두 개(예: ㄱㅂ)로 시작하는 두 글자 단어를 차례대로 말한다.
· 내 차례에 보기 6개가 뜬다 — 정답도 있지만 이미 나온 단어, 초성이 틀린 단어가 섞여 있다.
· 시간 안에 못 고르거나 함정을 고르면 벌칙.
· 라운드가 돌수록 제한시간이 짧아진다. 고민하는 순간 진다!`,
  create(E) {
    let stopped = false, set = null, used = new Set();
    let order = [], turnIdx = 0, cycle = 0, turnTimer = null, curPid = null;

    const timeLimit = () => Math.max(3000, (7000 - cycle * 450) / E.tempo());

    const finish = (pid, reason) => {
      if (stopped) return;
      stopped = true;
      E.penalty(pid, { reason });
      E.endGame();
    };

    const nextTurn = () => {
      if (stopped) return;
      curPid = order[turnIdx % order.length];
      const p = E.playerOf(curPid);
      if (!p || p.out) { turnIdx++; return nextTurn(); }
      if (turnIdx > 0 && turnIdx % order.length === 0) cycle++;
      E.emit("turn", { pid: curPid });

      if (p.isBot) {
        const remain = set.words.filter(w => !used.has(w));
        const failP = E.botErr(p, remain.length ? 0.07 : 0.85);
        const react = E.botReaction(p, 1600);
        if (!remain.length || Math.random() < failP || react > timeLimit()) {
          E.schedule(() => {
            if (stopped || curPid !== p.pid) return;
            E.emit("banner", { text: `😵 ${p.name}: "어... 어..."`, ms: 1500 });
            finish(p.pid, `훈민정음(${set.cho}) — 단어 못 댐`);
          }, Math.min(react, timeLimit() + 200));
          return;
        }
        E.schedule(() => {
          if (stopped || curPid !== p.pid) return;
          const w = remain[Math.floor(Math.random() * remain.length)];
          accept(p.pid, w);
        }, react);
      } else {
        // 객관식 보기: 정답 3 + 함정(중복·초성 불일치) 3
        const remain = set.words.filter(w => !used.has(w));
        if (!remain.length) {
          stopped = true;
          E.emit("banner", { text: "📜 단어가 고갈됐다! 오늘은 무승부~", ms: 2800 });
          E.endGame();
          return;
        }
        // 보기 9개: 정답 3 + 함정(중복 3 + 초성 불일치) 6
        const shuffle = a => [...a].sort(() => Math.random() - 0.5);
        const valid = shuffle(remain).slice(0, 3);
        const traps = shuffle([...used]).slice(0, 3);
        const wrongPool = shuffle(WORD_SETS.filter(s => s !== set).flatMap(s => s.words)
          .filter(w => !matchesChosung(w, set.cho)));
        while (valid.length + traps.length < 9 && wrongPool.length) traps.push(wrongPool.pop());
        const opts = { pid: curPid, kind: "word", cho: set.cho,
          label: `"${set.cho}" 단어를 골라라!`, options: shuffle([...valid, ...traps]) };
        if (charOf(p.charId).skill.id === "brain") opts.hint = valid[0];
        E.emit("prompt", opts);
        E.emit("timer", { pid: curPid, ms: timeLimit() });
        turnTimer = E.schedule(() => {
          if (stopped || curPid !== p.pid) return;
          finish(p.pid, `훈민정음(${set.cho}) — 시간 초과`);
        }, timeLimit() + (curPid === E.myPid ? 0 : 300));
      }
    };

    const accept = (pid, word) => {
      used.add(word);
      E.cancel(turnTimer);
      curPid = null;   // 다음 턴 시작 전 이중 입력 차단
      E.emit("hunmin_word", { pid, word });
      E.emit("chant", { text: `${word}!` });
      E.emit("jump", { pid });
      turnIdx++;
      E.schedule(nextTurn, 900);
    };

    return {
      start() {
        set = WORD_SETS[Math.floor(Math.random() * WORD_SETS.length)];
        order = E.alive().map(p => p.pid);
        turnIdx = E.startIdx(order);   // 제안자의 오른쪽부터
        E.emit("banner", { text: "📜 대~한민국 만세! 훈민정음~", ms: 2200 });
        E.emit("chant", { text: `초성은... "${set.cho}"!` });
        E.emit("hunmin_cho", { cho: set.cho });
        E.schedule(nextTurn, 2400);
      },
      onInput(pid, data) {
        if (stopped || data.type !== "word" || pid !== curPid) return;
        const word = (data.value || "").trim();
        if (word.length !== 2) {
          E.emit("toast", { text: "두 글자 단어만!", kind: "warn" });
          return;
        }
        if (!matchesChosung(word, set.cho)) {
          E.emit("banner", { text: `🙅 "${word}"?! 초성이 ${set.cho}가 아니다!`, ms: 1800 });
          return finish(pid, `훈민정음 — 초성 불일치 (${word})`);
        }
        if (used.has(word)) {
          E.emit("banner", { text: `🔁 "${word}"는 이미 나왔다!`, ms: 1800 });
          return finish(pid, `훈민정음 — 중복 단어 (${word})`);
        }
        accept(pid, word);
      },
      stop() { stopped = true; },
    };
  },
};
