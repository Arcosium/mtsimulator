// 딸기 게임 — 4박자 리듬. 자기 차례에 숫자만큼 "딸기"를 박자에 맞춰 탭.
import { charOf } from "../characters.js?v=15";

// 템포 하향 (사장 피드백: 너무 빠름)
const BPM = { easy: 76, normal: 86, hard: 98 };

export default {
  id: "ddalgi", name: "딸기 게임", emoji: "🍓", min: 3,
  desc: "박자 맞춰 딸기 외치기. 1개→8개→역주행!",
  rules: `4박자(무릎-손뼉-왼엄지-오른엄지)에 맞춰 자기 차례에 숫자만큼 "딸기!"를 탭한다.
· 1개면 4번째 박자에만, 4개면 네 박자 전부, 5개 이상이면 다음 마디로 넘어가며 누적.
· 숫자는 1→8까지 오른 뒤 다시 1로 역주행한다.
· 박자를 놓치거나(늦음/빠름), 엉뚱한 박자에 탭하면 벌칙!`,
  create(E) {
    const beatMs = 60000 / (BPM[E.difficulty] || 96) / E.tempo();
    let order = [], turnIdx = 0, n = 1, dir = 1, successCount = 0;
    let beatTimer = null, beatAbs = -1, turnBeats = [], required = new Set(), tapped = new Set();
    let inTurn = false, curPid = null, stopped = false;

    // n에 필요한 (턴 내) 박자 인덱스: 항상 마디의 "뒤쪽"에 몰린다.
    // n<=4 → 마지막 n개. n>4 → 첫마디 4개 전부 + 둘째마디의 마지막 (n-4)개.
    // 예) 5개 = 딸기×4, (3박 쉬고) 딸기 / 6개 = 딸기×4, (2박 쉬고) 딸기×2
    const patternOf = num => {
      const set = new Set();
      if (num <= 4) for (let i = 4 - num; i < 4; i++) set.add(i);
      else { for (let i = 0; i < 4; i++) set.add(i); for (let i = 12 - num; i < 8; i++) set.add(i); }
      return set;
    };
    const barsOf = num => (num <= 4 ? 1 : 2);

    const fail = (pid, reason) => {
      if (stopped) return;
      stopped = true;
      E.cancel(beatTimer);
      E.emit("toast", { text: `❌ ${E.playerOf(pid).name}: ${reason}`, kind: "warn" });
      E.penalty(pid, { reason: `딸기 게임 — ${reason}` });
      E.endGame();
    };

    const startTurn = () => {
      if (stopped) return;
      curPid = order[turnIdx % order.length];
      const p = E.playerOf(curPid);
      if (!p || p.out) { turnIdx++; return startTurn(); }
      required = patternOf(n);
      tapped = new Set();
      turnBeats = [];
      inTurn = true;
      E.emit("turn", { pid: curPid });
      E.emit("ddalgi_turn", { pid: curPid, n });
      // 다음 차례 예고 — 사람이 첫 박자 전에 마음의 준비를 하도록
      let ni = turnIdx + 1, guard = 0, nextPid;
      do { nextPid = order[ni % order.length]; ni++; guard++; }
      while (E.playerOf(nextPid)?.out && guard <= order.length);
      let nn = n + dir;
      if (nn >= 8) nn = 8; else if (nn <= 1) nn = 1;
      if (nextPid !== curPid) E.emit("ddalgi_next", { pid: nextPid, n: nn });

      if (!p.isBot) {
        E.emit("prompt", { pid: curPid, kind: "ddalgi_tap", n });
      } else {
        // 봇: 필요한 박자마다 탭 예약 (실수 확률 = 개수·취기·난이도)
        // 박자마다 굴리므로 기본치를 낮게 — 안 그러면 사람 차례가 오기 전에 봇이 다 걸린다
        const errP = E.botErr(p, 0.012 + n * 0.006);
        for (const bi of required) {
          const when = bi * beatMs + 40 + (Math.random() - 0.5) * 110;
          E.schedule(() => {
            if (stopped || curPid !== p.pid) return;
            if (Math.random() < errP) return;   // 박자 놓침 → 아래 검사에서 걸림
            handleTap(p.pid, true);
          }, when);
        }
      }
    };

    const handleTap = (pid, isBot = false) => {
      if (stopped || !inTurn || pid !== curPid) {
        if (!stopped && pid !== curPid) fail(pid, "남의 차례에 난입");
        return;
      }
      const now = performance.now();
      // 가장 가까운 박자 찾기
      let best = -1, bestD = 1e9;
      for (const b of turnBeats) {
        const d = Math.abs(now - b.at);
        if (d < bestD) { bestD = d; best = b.idx; }
      }
      // 다음 박자가 아직 안 울렸는데 미리 친 경우 예측 보정
      const nextIdx = turnBeats.length ? turnBeats[turnBeats.length - 1].idx + 1 : 0;
      const nextAt = turnBeats.length ? turnBeats[turnBeats.length - 1].at + beatMs : now + 1e9;
      if (Math.abs(now - nextAt) < bestD) { best = nextIdx; bestD = Math.abs(now - nextAt); }

      const p = E.playerOf(pid);
      const rhythmSkill = charOf(p.charId).skill.id === "rhythm";
      // 판정 관대화 (사장 피드백: 너무 어려움) — 기본 ±55%, 복학생 ±72%
      let win = beatMs * (rhythmSkill ? 0.72 : 0.55);
      if (!isBot && pid !== E.myPid) win += 130;   // 원격 클라이언트 지연 보정

      if (bestD > win) return fail(pid, "박자 이탈");
      if (!required.has(best)) return fail(pid, "엉뚱한 박자에 딸기");
      if (tapped.has(best)) return fail(pid, "같은 박자에 두 번");
      tapped.add(best);
      E.emit("ddalgi_tap", { pid, idx: best, n: tapped.size });
    };

    const endTurnCheck = () => {
      // 턴의 모든 박자가 지나고 반박자 유예 후 판정
      if (stopped || !inTurn) return;
      inTurn = false;
      if (tapped.size < required.size) {
        const p = E.playerOf(curPid);
        if (p.isBot) return fail(curPid, "박자 놓침");
        return fail(curPid, `딸기 ${required.size - tapped.size}개 놓침`);
      }
      successCount++;
      E.emit("toast", { text: `✅ ${E.playerOf(curPid).name} — 딸기 ${n}개 성공!`, kind: "good" });
      if (successCount >= 18) {
        stopped = true;
        E.cancel(beatTimer);
        E.emit("banner", { text: "🍓 18연속 클리어! 오늘은 다들 칼박이다", ms: 3000 });
        E.endGame();
        return;
      }
      // 다음 숫자 (1↔8 왕복) + 다음 사람
      n += dir;
      if (n >= 8) { n = 8; dir = -1; } else if (n <= 1) { n = 1; dir = 1; }
      turnIdx++;
    };

    return {
      start() {
        order = E.alive().map(p => p.pid);
        turnIdx = E.startIdx(order);   // 제안자의 오른쪽부터
        E.emit("banner", { text: "🍓 아이~ 에스 유에스 딸기가 좋아!", ms: 2400 });
        E.emit("chant", { text: "딸기가 좋아! 좋아 좋아 좋아!" });
        E.emit("show_beats", { on: true });
        E.schedule(() => {
          let beatInTurn = -1, barsNeeded = 1;
          const tick = () => {
            if (stopped) return;
            beatAbs++;
            beatInTurn++;
            if (beatInTurn >= barsNeeded * 4) {
              // 한 박자 유예가 지난 시점 — 턴 판정 후 다음 턴 시작
              endTurnCheck();
              if (stopped) return;
              beatInTurn = 0;
              startTurn();
              barsNeeded = barsOf(n);
            }
            turnBeats.push({ idx: beatInTurn, at: performance.now() });
            E.emit("beat", { i: beatAbs % 4 });
          };
          startTurn();
          barsNeeded = barsOf(n);
          tick();                          // 턴 시작과 동시에 첫 박자
          beatTimer = E.every(tick, beatMs);
        }, 2600);
      },
      onInput(pid, data) {
        if (data.type === "tap") handleTap(pid, false);
      },
      stop() {
        stopped = true;
        E.emit("show_beats", { on: false });
      },
    };
  },
};
