// 바니바니 — 토끼는 [바니바니]로 지목, 토끼의 양옆은 [당근당근]으로 서포트.
// 어떤 버튼을 눌러야 하는지는 스스로 판단해야 한다 (3D 링 색·패널 안내 참고).
export default {
  id: "bunny", name: "바니바니", emoji: "🐰", min: 4,
  desc: "바니바니 당근당근! 양옆이 더 바쁘다",
  rules: `"바니바니 바니바니 당근 당근!" — 화살표로 지목당한 사람이 토끼(분홍 링)가 된다.
· 화살표가 나를 가리키면 내가 토끼! [🐰 바니바니!]를 눌러 다음 토끼를 지목한다.
· 토끼의 양옆(청록 링) 두 사람은 [🥕 당근당근!]으로 서포트해야 한다.
· 비트 4칸(🐰🐰🥕🥕)이 다 지나가기 전에! 어느 버튼인지는 스스로 판단 — 잘못 누르면 오버 벌칙.
· 토끼가 늦거나, 양옆이 당근당근을 안 하면 벌칙 — **걸린 사람은 전부 마신다**. 턴이 갈수록 빨라진다.`,
  create(E) {
    let stopped = false, order = [], holderIdx = 0, passes = 0;
    // 좀 더 느긋하게 (사장 피드백)
    let limit = Math.max(3400, 5400 / E.tempo());
    let holderTimer = null, supTimer = null;
    let awaitingPick = null;
    let supporters = [], supDone = new Set();
    let beatSeq = 0;

    const finish = (pid, reason, by = null) => {
      if (stopped) return;
      stopped = true;
      E.penalty(pid, { reason, by });
      E.endGame();
    };

    const neighborsOf = idx => {
      const len = order.length;
      return [order[(idx - 1 + len) % len], order[(idx + 1) % len]];
    };

    // 펄스마다 4비트(바니·바니·당근·당근) 방송 — 딸기게임식 타이밍 가이드용
    const startBeats = ms => {
      const my = ++beatSeq;
      for (let k = 0; k < 4; k++) {
        E.schedule(() => {
          if (stopped || beatSeq !== my) return;
          E.emit("beat", { i: k });
        }, (ms / 4) * k + 20);
      }
    };

    const pulse = () => {
      if (stopped) return;
      passes++;
      if (passes > 14) {
        stopped = true;
        E.emit("banner", { text: "🐰 토끼 마을 평화 유지... 무승부!", ms: 3000 });
        E.endGame();
        return;
      }
      const holderPid = order[holderIdx];
      const holder = E.playerOf(holderPid);
      supporters = neighborsOf(holderIdx);
      supDone = new Set();
      awaitingPick = holderPid;

      E.emit("turn", { pid: holderPid });
      E.emit("bunny_holder", { pid: holderPid, sup: supporters, ms: limit });
      E.emit("speak", { pid: holderPid, text: "바니바니 바니바니!" });
      E.emit("chant", { text: "바니바니 바니바니!" });

      // 한 박자 준비 시간(800ms) 후에 실제 윈도우/비트 시작
      const others = E.alive().filter(p => p.pid !== holderPid);
      E.schedule(() => {
        if (stopped || awaitingPick !== holderPid) return;
        startWindow(holderPid, holder, others);
      }, 800);
    };

    const startWindow = (holderPid, holder, others) => {
      startBeats(limit);

      // ── 토끼: 다음 토끼 지목 ──
      if (holder.isBot) {
        const react = E.botReaction(holder, 900);
        E.schedule(() => {
          if (stopped || awaitingPick !== holderPid) return;
          if (react > limit || Math.random() < E.botErr(holder, 0.05)) {
            E.emit("banner", { text: `🐰 ${holder.name} 토끼가 얼어붙었다...`, ms: 1700 });
            return finish(holderPid, "바니바니 — 토끼 얼음");
          }
          const t = others[Math.floor(Math.random() * others.length)];
          doPass(holderPid, t.pid);
        }, Math.min(react, limit - 100));
      } else {
        E.emit("timer", { pid: holderPid, ms: limit });
        holderTimer = E.schedule(() => {
          if (stopped || awaitingPick !== holderPid) return;
          finish(holderPid, "바니바니 — 토끼 얼음 (지목 실패)");
        }, limit + (holderPid === E.myPid ? 0 : 300));
      }

      // ── 양옆: 당근당근 서포트 ──
      const supWin = limit * 0.85;
      for (const spid of supporters) {
        const sp = E.playerOf(spid);
        if (sp.isBot) {
          E.schedule(() => {
            if (stopped || !supporters.includes(spid) || supDone.has(spid)) return;
            if (Math.random() < E.botErr(sp, 0.04)) return;   // 깜빡함 → 아래 판정에 걸림
            supDone.add(spid);
            E.emit("bunny_sup", { pid: spid });
          }, E.botReaction(sp, 480));
        } else {
          E.emit("timer", { pid: spid, ms: supWin });
        }
      }
      supTimer = E.schedule(() => {
        if (stopped) return;
        // 걸린 사람은 전부 마신다 (사장 지시) — 놓친 서포터 전원 벌칙
        const missed = supporters.filter(spid => !supDone.has(spid));
        if (missed.length) {
          stopped = true;
          const names = missed.map(m => E.playerOf(m).name).join(", ");
          E.emit("banner", { text: `🥕 ${names}, 당근당근을 안 해줬다! 전원 원샷!`, ms: 2200 });
          missed.forEach((m, i) =>
            E.schedule(() => E.penalty(m, { reason: "바니바니 — 당근당근 서포트 실패" }), i * 1300));
          E.schedule(() => E.endGame(), missed.length * 1300);
        }
      }, supWin + 350);
    };

    const doPass = (fromPid, toPid) => {
      if (stopped) return;
      E.cancel(holderTimer);
      awaitingPick = null;
      E.emit("speak", { pid: fromPid, text: "당근 당근! 🥕" });
      E.emit("chant", { text: "당근 당근! 🥕" });
      // 화살표는 다음 토끼의 펄스 내내 유지 — 누가 지목당했는지 확실히 보이게
      E.emit("clearPoints", {});
      E.emit("point", { from: fromPid, to: toPid });
      E.emit("banner", { text: `🐰 ${E.playerOf(toPid).name}이(가) 다음 토끼!`, ms: 1500 });
      holderIdx = order.indexOf(toPid);
      limit = Math.max(2800, limit - 120);
      E.schedule(pulse, 1500);
    };

    return {
      start() {
        order = E.alive().map(p => p.pid);
        holderIdx = E.startIdx(order);   // 제안자의 오른쪽부터
        E.emit("banner", { text: "🐰 바니바니 바니바니 당근 당근!", ms: 2300 });
        E.emit("chant", { text: "바니바니 바니바니 당근 당근!" });
        E.emit("show_beats", { on: true });
        E.alive().filter(p => !p.isBot).forEach(p =>
          E.emit("prompt", { pid: p.pid, kind: "bunny_standby" }));
        E.schedule(pulse, 2600);
      },
      onInput(pid, data) {
        if (stopped) return;
        if (data.type === "pick" && pid === awaitingPick) {
          const t = (data.targets || [])[0];
          if (t && t !== pid && E.playerOf(t) && !E.playerOf(t).out) doPass(pid, t);
        } else if (data.type === "bunny_wrong") {
          E.emit("banner", { text: `🙋 ${E.playerOf(pid).name} 오버! 너는 토끼가 아니다`, ms: 1700 });
          finish(pid, "바니바니 — 오버 (토끼 아님)");
        } else if (data.type === "danggeun") {
          if (supporters.includes(pid)) {
            if (awaitingPick !== null && !supDone.has(pid)) {
              supDone.add(pid);
              E.emit("bunny_sup", { pid });
            }
          } else if (pid !== awaitingPick) {
            E.emit("banner", { text: `🙋 ${E.playerOf(pid).name} 오버! 네 옆 토끼 아니다`, ms: 1700 });
            finish(pid, "바니바니 — 오버 당근 (옆이 아님)");
          }
        }
      },
      stop() {
        stopped = true;
        E.emit("show_beats", { on: false });
      },
    };
  },
};
