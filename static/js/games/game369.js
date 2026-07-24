// 3·6·9 — 돌아가며 숫자를 센다. 3/6/9가 든 숫자는 말 대신 박수! (33은 박수 두 번)
export default {
  id: "g369", name: "3·6·9", emoji: "👏", min: 3,
  desc: "3, 6, 9가 들어가면 말 대신 박수!",
  rules: `반시계로 돌아가며 1, 2, 3... 숫자를 센다.
· 숫자에 3·6·9가 들어가면 말하지 말고 박수를 쳐야 한다.
· 3·6·9가 두 개 들어가면(33, 36, 39, 63...) 박수 두 번!
· 숫자를 말해야 하는데 박수 치거나, 박수 대신 숫자를 말하거나, 늦으면 벌칙.
· 숫자가 커질수록, 판이 거듭될수록 템포가 빨라진다.`,
  create(E) {
    let stopped = false, order = [], turnIdx = 0, n = 1, turnTimer = null, curPid = null;

    const clapsOf = num => [...String(num)].filter(d => "369".includes(d)).length;
    const limit = () => Math.max(2100, (4300 - n * 25) / E.tempo());

    const finish = (pid, reason) => {
      if (stopped) return;
      stopped = true;
      E.penalty(pid, { reason });
      E.endGame();
    };

    const explain = num => {
      const c = clapsOf(num);
      return c === 0 ? `${num}은(는) 그냥 "${num}!"` : `${num}은(는) 박수 ${c}번!`;
    };

    const nextTurn = () => {
      if (stopped) return;
      if (n > 60) {
        stopped = true;
        E.emit("banner", { text: "👏 60까지 완주?! 오늘 다들 미쳤다... 무승부!", ms: 3200 });
        E.endGame();
        return;
      }
      curPid = order[turnIdx % order.length];
      const p = E.playerOf(curPid);
      if (!p || p.out) { turnIdx++; return nextTurn(); }
      E.emit("turn", { pid: curPid });
      E.emit("g369_turn", { pid: curPid, n });

      const need = clapsOf(n);
      if (p.isBot) {
        // 박수 구간·큰 숫자에서 실수 급증
        const errBase = 0.025 + (need > 0 ? 0.035 : 0) + n * 0.0035;
        const react = E.botReaction(p, 1100);
        E.schedule(() => {
          if (stopped || curPid !== p.pid) return;
          if (react > limit()) return failTurn(p.pid, "박자 놓침");
          if (Math.random() < E.botErr(p, errBase)) {
            // 그럴싸하게 틀린다: 박수여야 하는데 숫자를 말하거나, 그 반대
            const wrong = need > 0 ? `${n}!` : "👏";
            E.emit("g369_call", { pid: p.pid, text: wrong, claps: need > 0 ? 0 : 1 });
            return failTurn(p.pid, `${explain(n)} (${wrong} 이 아니라!)`);
          }
          accept(p.pid, need);
        }, Math.min(react, limit() - 80));
      } else {
        E.emit("prompt", { pid: curPid, kind: "g369", n });
        E.emit("timer", { pid: curPid, ms: limit() });
        turnTimer = E.schedule(() => {
          if (stopped || curPid !== p.pid) return;
          failTurn(p.pid, "박자 놓침 (시간 초과)");
        }, limit() + (curPid === E.myPid ? 0 : 300));
      }
    };

    const failTurn = (pid, why) => {
      E.emit("banner", { text: `💥 ${E.playerOf(pid).name} — ${why}`, ms: 2200 });
      finish(pid, `3·6·9 (${n}) — ${why}`);
    };

    const accept = (pid, claps) => {
      E.cancel(turnTimer);
      curPid = null;   // 다음 턴 시작 전 이중 입력 차단
      E.emit("g369_call", { pid, text: claps ? "👏".repeat(claps) : `${n}!`, claps });
      E.emit("jump", { pid });
      n++;
      turnIdx++;
      E.schedule(nextTurn, Math.max(450, 750 / E.tempo()));
    };

    return {
      start() {
        order = E.alive().map(p => p.pid);
        turnIdx = E.startIdx(order);   // 제안자의 오른쪽부터
        E.emit("banner", { text: "👏 3! 6! 9! 3! 6! 9!", ms: 2200 });
        E.emit("chant", { text: "삼! 육! 구!" });
        E.schedule(nextTurn, 2400);
      },
      onInput(pid, data) {
        if (stopped || data.type !== "g369" || pid !== curPid) return;
        const need = clapsOf(n);
        const got = data.action === "say" ? 0 : (data.action === "clap2" ? 2 : 1);
        if (data.action === "say" && need === 0) return accept(pid, 0);
        if (data.action !== "say" && got === need) return accept(pid, need);
        failTurn(pid, explain(n));
      },
      stop() { stopped = true; },
    };
  },
};
