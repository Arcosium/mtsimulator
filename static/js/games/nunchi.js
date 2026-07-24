// 눈치게임 — 순서 없이 1부터 외치며 일어난다. 겹치면 둘 다 사망, 끝까지 남으면 사망.

export default {
  id: "nunchi", name: "눈치게임", emoji: "👀", min: 3,
  desc: "겹치면 죽고, 마지막까지 남아도 죽는다",
  rules: `"눈치게임 스타트!" 후 순서 없이 아무나 [외치기]를 눌러 다음 숫자를 선점한다.
· 거의 동시에(0.3초 내) 두 명 이상 외치면 그 전원이 벌칙.
· 아무도 안 겹치고 끝까지 가면, 숫자를 못 외치고 남은 마지막 한 명이 벌칙.
· 팁: 1을 선점하는 게 가장 안전하다. 어중간한 눈치가 제일 위험하다.`,
  create(E) {
    let stopped = false, n = 0, claimed = new Set(), armed = false;
    let windowClaims = null, windowTimer = null;
    const COLLIDE_MS = 300;

    const finishMulti = (pids, reason) => {
      if (stopped) return;
      stopped = true;
      pids.forEach((pid, i) => E.schedule(() => E.penalty(pid, { reason }), i * 1200));
      E.schedule(() => E.endGame(), pids.length * 1200);
    };

    const tryClaim = pid => {
      if (stopped || claimed.has(pid)) return;
      // "스타트!" 전 선점 시도는 무효 — 1 즉시 선점 무적 버그 방지 1/2
      if (!armed) {
        if (!E.playerOf(pid)?.isBot)
          E.emit("toast", { text: "🤫 아직! '스타트' 후에 외쳐라", kind: "warn" });
        return;
      }
      const p = E.playerOf(pid);
      if (!p || p.out) return;
      if (!windowClaims) {
        // 충돌 판정 윈도우 오픈
        windowClaims = [pid];
        windowTimer = E.schedule(resolveWindow, COLLIDE_MS);
      } else if (!windowClaims.includes(pid)) {
        windowClaims.push(pid);
      }
    };

    const resolveWindow = () => {
      if (stopped) return;
      const claimants = windowClaims;
      windowClaims = null;
      if (claimants.length >= 2) {
        const names = claimants.map(pid => E.playerOf(pid).name).join(", ");
        E.emit("banner", { text: `💥 "${n + 1}!" 동시에 외침 — ${names}`, ms: 2500 });
        claimants.forEach(pid => E.emit("shake", { pid }));
        return finishMulti(claimants, `눈치게임 — ${n + 1} 동시 외침`);
      }
      const pid = claimants[0];
      n++;
      claimed.add(pid);
      E.emit("nunchi_claim", { pid, n });
      E.emit("chant", { text: `${n}!` });
      E.emit("jump", { pid });

      const alive = E.alive();
      if (n >= alive.length - 1) {
        const last = alive.find(p => !claimed.has(p.pid));
        if (last) {
          E.emit("banner", { text: `👀 ${last.name}, 끝까지 눈치만 봤다...`, ms: 2300 });
          return finishMulti([last.pid], "눈치게임 — 마지막까지 침묵");
        }
        stopped = true;
        return E.endGame();
      }
      scheduleBots();   // 다음 숫자를 향한 봇 눈치 재예약
    };

    const botUrges = new Map();
    const scheduleBots = () => {
      for (const [, t] of botUrges) E.cancel(t);
      botUrges.clear();
      for (const p of E.alive()) {
        if (!p.isBot || claimed.has(p.pid)) continue;
        // 1 즉시 선점 무적 버그 방지 2/2: 봇의 40%는 시작하자마자 "1!"을 노리는 돌격형.
        // 사람이 무지성으로 1을 선점하면 돌격 봇과 0.3초 안에 겹칠 수 있다.
        const rush = n === 0 && Math.random() < 0.4;
        const base = rush
          ? 60 + Math.random() * 650
          : E.botReaction(p, (900 + Math.random() * 5200) / E.tempo() * 0.55);
        const t = E.schedule(() => {
          if (stopped || claimed.has(p.pid)) return;
          E.schedule(() => tryClaim(p.pid), rush ? 150 : 450);
        }, base);
        botUrges.set(p.pid, t);
      }
      // 인간들만 남아 아무도 안 외치면 8초 후 압박
      E.schedule(() => {
        if (stopped || windowClaims) return;
        E.emit("toast", { text: "⏰ 정적이 흐른다... 눈치 싸움 중", kind: "" });
      }, 8000);
    };

    return {
      start() {
        E.emit("banner", { text: "👀 아~ 눈치게임...", ms: 1800 });
        E.alive().filter(p => !p.isBot).forEach(p =>
          E.emit("prompt", { pid: p.pid, kind: "nunchi" }));
        E.schedule(() => {
          armed = true;
          E.emit("chant", { text: "스타트!" });
          scheduleBots();
        }, 1900);
      },
      onInput(pid, data) {
        if (data.type === "claim") tryClaim(pid);
      },
      stop() { stopped = true; },
    };
  },
};
