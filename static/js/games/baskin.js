// 베스킨로빈스 21 — 돌아가며 숫자를 1~3개씩 이어 부른다. "21"을 부르는 사람이 마신다.
export default {
  id: "baskin", name: "베스킨로빈스 21", emoji: "🍦", min: 3,
  desc: "1~3개씩 이어 세다 21을 부르면 사망",
  rules: `제안자의 오른쪽부터 돌아가며 숫자를 1개, 2개, 또는 3개씩 이어 부른다.
· "21"을 부르게 되는 사람이 벌칙!
· 20까지 나온 상태에서 내 차례면... 명복을 빈다.
· 핵심은 수싸움 — 4, 8, 12, 16, 20에서 끊어주면 상대를 몰아넣을 수 있다.
· 고인물(보드카) 봇은 이 패턴을 알고 있다. 취하면 봇도 계산이 무너진다.`,
  create(E) {
    let stopped = false, order = [], turnIdx = 0, cur = 0, turnTimer = null, curPid = null;
    let prevPid = null;

    const limit = () => Math.max(2400, (4500 - cur * 30) / E.tempo());

    const finish = (pid, reason, by = null) => {
      if (stopped) return;
      stopped = true;
      E.penalty(pid, { reason, by });
      E.endGame();
    };

    const nextTurn = () => {
      if (stopped) return;
      curPid = order[turnIdx % order.length];
      const p = E.playerOf(curPid);
      if (!p || p.out) { turnIdx++; return nextTurn(); }
      E.emit("turn", { pid: curPid });
      const maxK = Math.min(3, 21 - cur);

      if (cur >= 18) E.emit("banner", { text: `😨 현재 ${cur}... 21이 코앞이다`, ms: 1500 });

      if (p.isBot) {
        const react = E.botReaction(p, 1200);
        E.schedule(() => {
          if (stopped || curPid !== p.pid) return;
          if (react > limit()) return finish(p.pid, "베스킨로빈스 21 — 박자 놓침", prevPid);
          // 필승 전략: 4의 배수(4,8,...,20)에서 끊기. 난이도·취기에 따라 아는 척.
          const smartP = ({ easy: 0.25, normal: 0.55, hard: 0.9 }[E.difficulty] || 0.55)
            * (1 - p.alcohol / 160);
          let k = 1 + Math.floor(Math.random() * maxK);
          if (Math.random() < smartP) {
            for (let c = 1; c <= maxK; c++) {
              if ((cur + c) % 4 === 0) { k = c; break; }
            }
          }
          // 강제 상황(cur=20)이 아니면 21을 자진해서 부르지 않는다 — 멍청한 봇도 마찬가지
          if (cur + k >= 21 && cur + 1 < 21) k = Math.max(1, Math.min(maxK, 21 - cur - 1));
          call(p.pid, Math.min(k, maxK));
        }, Math.min(react, limit() - 100));
      } else {
        const opts = [];
        for (let k = 1; k <= maxK; k++) {
          const nums = Array.from({ length: k }, (_, i) => cur + 1 + i);
          opts.push({ k, label: nums.join("·") + (nums.includes(21) ? " 💀" : "") });
        }
        E.emit("prompt", { pid: curPid, kind: "baskin", cur, options: opts });
        E.emit("timer", { pid: curPid, ms: limit() });
        turnTimer = E.schedule(() => {
          if (stopped || curPid !== p.pid) return;
          finish(p.pid, "베스킨로빈스 21 — 박자 놓침", prevPid);
        }, limit() + (curPid === E.myPid ? 0 : 300));
      }
    };

    const call = (pid, k) => {
      if (stopped) return;
      E.cancel(turnTimer);
      const nums = Array.from({ length: k }, (_, i) => cur + 1 + i);
      cur += k;
      const caller = pid;
      curPid = null;
      E.emit("baskin_call", { pid: caller, nums, cur });
      E.emit("jump", { pid: caller });
      if (cur >= 21) {
        E.emit("converge", { pid: caller });
        E.schedule(() => finish(caller, "베스킨로빈스 21 — 21 당첨 🍦",
          prevPid !== caller ? prevPid : null), 1000);
        return;
      }
      prevPid = caller;
      turnIdx++;
      E.schedule(nextTurn, Math.max(500, 800 / E.tempo()));
    };

    return {
      start() {
        order = E.alive().map(p => p.pid);
        turnIdx = E.startIdx(order);   // 제안자의 오른쪽부터
        E.emit("banner", { text: "🍦 베스킨로빈스 트웬티원!", ms: 2200 });
        E.emit("chant", { text: "베스킨로빈스 트웬티원!" });
        E.schedule(nextTurn, 2400);
      },
      onInput(pid, data) {
        if (stopped || data.type !== "baskin" || pid !== curPid) return;
        const k = parseInt(data.k);
        const maxK = Math.min(3, 21 - cur);
        if (k >= 1 && k <= maxK) call(pid, k);
      },
      stop() { stopped = true; },
    };
  },
};
