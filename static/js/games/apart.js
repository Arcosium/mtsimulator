// 아파트 게임 — 손탑을 쌓고 X층을 부른다. 아래 손부터 빼서 올리고, X를 외치는 손이 걸린다.
import { charOf } from "../characters.js?v=15";

export default {
  id: "apart", name: "아파트", emoji: "🏢", min: 3,
  desc: "손탑 쌓고 X층! 걸리는 손은 누구?",
  rules: `"아~파트 아파트!" 전원의 두 손이 무작위로 겹쳐 손탑이 된다.
· 시작자가 층수를 부르면(예: 12층) 맨 아래 손부터 빼서 맨 위로 올리며 1, 2, 3... 센다.
· 부른 층수를 외치며 손을 얹는 사람이 벌칙!
· 내 손 차례가 오면 제한시간 안에 [손 빼기]를 눌러야 한다. 버벅이면 그것도 벌칙.`,
  create(E) {
    let stopped = false, hands = [], count = 0, target = 0, tempo = 1000 / E.tempo();
    let pullTimer = null, waitingPid = null, starterPid = null;

    const finish = (pid, reason, by = null) => {
      if (stopped) return;
      stopped = true;
      E.penalty(pid, { reason, by });
      E.endGame();
    };

    const buildStack = () => {
      hands = [];
      for (const p of E.alive()) {
        hands.push({ pid: p.pid, charId: p.charId });
        hands.push({ pid: p.pid, charId: p.charId });
      }
      for (let i = hands.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [hands[i], hands[j]] = [hands[j], hands[i]];
      }
      E.emit("apart_stack", { order: hands });
    };

    const askFloor = starter => {
      const sp = E.playerOf(starter);
      E.emit("turn", { pid: starter });
      const maxF = hands.length * 2;
      if (sp.isBot) {
        const k = 5 + Math.floor(Math.random() * (maxF - 4));
        E.schedule(() => beginCount(k), E.botReaction(sp, 900));
      } else {
        const nums = new Set();
        while (nums.size < 5) nums.add(3 + Math.floor(Math.random() * (maxF - 2)));
        E.emit("prompt", { pid: starter, kind: "number", min: 3, max: maxF,
          options: [...nums].sort((a, b) => a - b), label: "몇 층?" });
        E.emit("timer", { pid: starter, ms: 5000 });
        E.schedule(() => {
          if (stopped || count > 0 || target > 0) return;
          beginCount(5 + Math.floor(Math.random() * (maxF - 4)));
        }, 5100);
      }
    };

    const beginCount = k => {
      if (stopped || target > 0) return;
      target = k;
      E.emit("chant", { text: `${k}층!` });
      E.schedule(stepCount, 1000);
    };

    const stepCount = () => {
      if (stopped) return;
      const hand = hands[0];
      const p = E.playerOf(hand.pid);
      count++;
      waitingPid = hand.pid;

      if (count === target) {
        // 이 손이 X층 — 도망 못 간다
        E.emit("apart_pop", { pid: hand.pid, count });
        E.emit("chant", { text: `${count}!!!` });
        E.emit("converge", { pid: hand.pid });
        E.schedule(() => finish(hand.pid, `아파트 — ${target}층 당첨`,
          hand.pid !== starterPid ? starterPid : null), 1100);
        return;
      }

      // 복학생(칼박 군기): 손빼기 반응 시간 +30%. 전체적으로 살짝 느긋하게 (사장 피드백)
      const rhythm = charOf(p.charId).skill.id === "rhythm" ? 1.3 : 1;
      const window = Math.max(820, tempo * 1.55) * rhythm;
      if (p.isBot) {
        const react = E.botReaction(p, tempo * 0.45);
        E.schedule(() => {
          if (stopped || waitingPid !== hand.pid) return;
          if (Math.random() < E.botErr(p, 0.02)) {
            E.emit("banner", { text: `🫠 ${p.name} 손이 꼬였다!`, ms: 1600 });
            return finish(p.pid, "아파트 — 손이 꼬임");
          }
          doPull();
        }, Math.min(react, window - 60));
      } else {
        E.emit("prompt", { pid: hand.pid, kind: "apart_pull", count: count });
        E.emit("timer", { pid: hand.pid, ms: window });
        pullTimer = E.schedule(() => {
          if (stopped || waitingPid !== hand.pid) return;
          E.emit("banner", { text: `🫠 ${p.name} 손 빼기 실패!`, ms: 1600 });
          finish(hand.pid, "아파트 — 버벅임");
        }, window + (hand.pid === E.myPid ? 0 : 250));
      }
    };

    const doPull = () => {
      if (stopped) return;
      E.cancel(pullTimer);
      const hand = hands.shift();
      hands.push(hand);
      waitingPid = null;
      E.emit("apart_pop", { pid: hand.pid, count });
      tempo = Math.max(380, tempo * 0.94);
      E.schedule(stepCount, tempo);
    };

    return {
      start() {
        E.emit("banner", { text: "🏢 아~파트 아파트!", ms: 2200 });
        E.emit("chant", { text: "아파트 아파트!" });
        E.schedule(() => {
          buildStack();
          // 층수는 제안자가 부른다 (뻗었으면 랜덤)
          const sp = E.playerOf(E.proposerPid);
          const starter = sp && !sp.out ? sp : E.alive()[Math.floor(Math.random() * E.alive().length)];
          starterPid = starter.pid;
          E.schedule(() => askFloor(starter.pid), 1200);
        }, 2300);
      },
      onInput(pid, data) {
        if (stopped) return;
        if (data.type === "number" && target === 0) {
          const maxF = hands.length * 2;
          beginCount(Math.max(3, Math.min(maxF, parseInt(data.value) || 5)));
        } else if (data.type === "pull") {
          if (pid === waitingPid) doPull();
          else E.emit("toast", { text: "네 손 차례가 아니다!", kind: "warn" });
        }
      },
      stop() { stopped = true; },
    };
  },
};
