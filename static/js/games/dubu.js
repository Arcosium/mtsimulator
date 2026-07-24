// 두부 게임 — 나는 항상 3모. 기준이 옮겨갈 때마다 내 모수가 실시간으로 바뀐다.
import { charOf } from "../characters.js?v=15";

export default {
  id: "dubu", name: "두부 게임", emoji: "🧊", min: 4,
  desc: "기준 3모가 이동한다, 내가 지금 몇 모지?",
  rules: `기준인 사람이 항상 "두부 3모". 왼쪽이 2모, 오른쪽이 4모, 그 옆이 1모/5모.
· 기준이 "두부 X모!"를 부르면 그 위치의 사람이 새 기준(3모)이 되어 즉시 다음 공격.
· "두부 3모"는 자기 자신 — 외치면 "두부는 네모~ 두부는 네모~" 하며 본인이 한 잔!
· 시간 안에 반응 못 하면 벌칙, 자기 차례가 아닌데 버튼을 누르면 오버로 벌칙.
· 기준이 바뀔 때마다 내 모수를 머릿속으로 갱신해라 — 취하면 힌트도 사라진다.`,
  create(E) {
    let stopped = false, order = [], baseIdx = 0, timer = null;
    let timeLimit = Math.max(2400, 4200 / E.tempo());
    let awaiting = null;   // 공격 선택을 기다리는 pid

    const finish = (pid, reason) => {
      if (stopped) return;
      stopped = true;
      E.penalty(pid, { reason });
      E.endGame();
    };

    const targetOf = m => {
      const offset = { 1: -2, 2: -1, 3: 0, 4: 1, 5: 2 }[m];
      const len = order.length;
      return order[(baseIdx + offset + len * 2) % len];
    };

    // 3모 = 자기 자신: "두부는 네모~" 셀프샷
    const selfShot = pid => {
      if (stopped) return;
      E.cancel(timer);
      awaiting = null;
      E.emit("chant", { text: "두부는 네모~ 두부는 네모~ 🎵" });
      E.emit("banner", { text: `🧊 ${E.playerOf(pid).name}, 3모는 너 자신이다...`, ms: 2200 });
      E.schedule(() => finish(pid, "두부 게임 — 3모 셀프 (두부는 네모)"), 1600);
    };

    const startAttack = () => {
      if (stopped) return;
      const basePid = order[baseIdx];
      const p = E.playerOf(basePid);
      awaiting = basePid;
      // 복학생(칼박 군기): 반응 시간 +30%
      const myLimit = timeLimit * (charOf(p.charId).skill.id === "rhythm" ? 1.3 : 1);
      E.emit("turn", { pid: basePid });
      E.emit("dubu_base", { pid: basePid, order, timeLimit: myLimit });

      if (p.isBot) {
        const react = E.botReaction(p, 1300);
        E.schedule(() => {
          if (stopped || awaiting !== basePid) return;
          if (react > myLimit || Math.random() < E.botErr(p, 0.05)) {
            E.emit("banner", { text: `🧊 ${p.name} 뇌 정지...`, ms: 1600 });
            return finish(basePid, "두부 게임 — 뇌 정지");
          }
          // 만취 봇은 가끔 3모를 외쳐버린다 (셀프샷)
          if (Math.random() < E.botErr(p, 0.012)) return selfShot(basePid);
          // 고인물 봇은 취한 사람을 노린다
          let ms = [1, 2, 4, 5];
          let m = ms[Math.floor(Math.random() * 4)];
          if (E.difficulty !== "easy") {
            m = ms.reduce((best, cand) =>
              (E.playerOf(targetOf(cand))?.alcohol || 0) >
              (E.playerOf(targetOf(best))?.alcohol || 0) ? cand : best, m);
          }
          doAttack(basePid, m);
        }, Math.min(react, myLimit - 100));
      } else {
        E.emit("timer", { pid: basePid, ms: myLimit });
        timer = E.schedule(() => {
          if (stopped || awaiting !== basePid) return;
          finish(basePid, "두부 게임 — 반응 실패");
        }, myLimit + (basePid === E.myPid ? 0 : 300));
      }
    };

    const doAttack = (fromPid, m) => {
      if (stopped) return;
      E.cancel(timer);
      const toPid = targetOf(m);
      awaiting = null;
      E.emit("dubu_call", { from: fromPid, m, to: toPid });
      E.emit("speak", { pid: fromPid, text: `두부 ${m}모!` });
      E.emit("chant", { text: `두부 ${m}모!` });
      // 화살표 없음 (사장 지시) — 누가 지목됐는지는 스스로 계산해야 한다
      baseIdx = order.indexOf(toPid);
      timeLimit = Math.max(2300, timeLimit - 140);
      E.schedule(startAttack, 1300);
    };

    return {
      start() {
        order = E.alive().map(p => p.pid);
        baseIdx = E.startIdx(order);   // 제안자의 오른쪽부터
        E.emit("banner", { text: "🧊 두~부 두부 두부! 으쌰 으쌰!", ms: 2300 });
        E.emit("chant", { text: "두부 두부 두부!" });
        E.alive().filter(p => !p.isBot).forEach(p =>
          E.emit("prompt", { pid: p.pid, kind: "dubu_standby" }));
        E.schedule(startAttack, 2500);
      },
      onInput(pid, data) {
        if (stopped || data.type !== "dubu") return;
        const m = parseInt(data.m);
        if (![1, 2, 3, 4, 5].includes(m)) return;
        if (pid !== awaiting) {
          E.emit("banner", { text: `🙋 ${E.playerOf(pid).name} 오버! 네 차례 아님`, ms: 1700 });
          return finish(pid, "두부 게임 — 오버 (차례 아님)");
        }
        if (m === 3) return selfShot(pid);
        doAttack(pid, m);
      },
      stop() { stopped = true; },
    };
  },
};
