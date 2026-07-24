// 지하철 게임 — 지정 호선의 실제 역 이름을 돌아가며 댄다.
import { SUBWAY, normalizeStation } from "../data/stations.js?v=15";
import { charOf } from "../characters.js?v=15";

export default {
  id: "subway", name: "지하철 게임", emoji: "🚇", min: 3,
  desc: "X호선 역 이름 릴레이, 아는 만큼 산다",
  rules: `시작자가 호선을 정하면(1~9호선) 그 호선의 역 이름을 차례대로 말한다.
· 내 차례에 보기 9개가 뜬다 — 다른 호선 역, 이미 나온 역이 잔뜩 섞여 있다.
· 함정을 고르거나 시간 안에 못 고르면 벌칙. 템포가 빠르니 정신 바짝!
· 환승역을 외워두면 어느 호선이 나와도 살아남는다.`,
  create(E) {
    let stopped = false, line = null, stations = [], used = new Set();
    let order = [], turnIdx = 0, cycle = 0, turnTimer = null, curPid = null;
    const botKnowledge = new Map();   // pid -> Set(아는 역)

    // 템포 2배 상향 (사장 지시)
    const timeLimit = () => Math.max(1700, (4000 - cycle * 250) / E.tempo());

    const finish = (pid, reason) => {
      if (stopped) return;
      stopped = true;
      E.penalty(pid, { reason });
      E.endGame();
    };

    const setupBots = () => {
      const cover = { easy: 0.3, normal: 0.55, hard: 0.85 }[E.difficulty] || 0.55;
      for (const p of E.alive()) {
        if (!p.isBot) continue;
        const known = new Set();
        for (const s of stations) if (Math.random() < cover) known.add(s);
        botKnowledge.set(p.pid, known);
      }
    };

    const nextTurn = () => {
      if (stopped) return;
      curPid = order[turnIdx % order.length];
      const p = E.playerOf(curPid);
      if (!p || p.out) { turnIdx++; return nextTurn(); }
      if (turnIdx > 0 && turnIdx % order.length === 0) cycle++;
      E.emit("turn", { pid: curPid });

      if (p.isBot) {
        const known = [...(botKnowledge.get(p.pid) || [])].filter(s => !used.has(s));
        const react = E.botReaction(p, 900);
        if (!known.length || Math.random() < E.botErr(p, 0.05) || react > timeLimit()) {
          E.schedule(() => {
            if (stopped || curPid !== p.pid) return;
            // 가끔은 틀린 역을 자신있게 말한다
            if (known.length === 0 && Math.random() < 0.5) {
              const wrongPool = Object.entries(SUBWAY).filter(([l]) => l !== line)
                .flatMap(([, sts]) => sts);
              const wrong = wrongPool[Math.floor(Math.random() * wrongPool.length)];
              E.emit("subway_word", { pid: p.pid, station: wrong });
              E.emit("banner", { text: `🚫 "${wrong}"은 ${line}에 없다!`, ms: 1900 });
            } else {
              E.emit("banner", { text: `😵 ${p.name}: "어... 다음 역이..."`, ms: 1600 });
            }
            finish(p.pid, `지하철(${line}) — 역 못 댐`);
          }, Math.min(react, timeLimit() + 200));
          return;
        }
        E.schedule(() => {
          if (stopped || curPid !== p.pid) return;
          accept(p.pid, known[Math.floor(Math.random() * known.length)]);
        }, react);
      } else {
        // 객관식 보기: 정답 3 + 함정(다른 호선·중복) 3
        const remain = stations.filter(s => !used.has(s));
        if (!remain.length) {
          stopped = true;
          E.emit("banner", { text: `🚇 ${line} 역이 고갈됐다! 무승부~`, ms: 2800 });
          E.endGame();
          return;
        }
        // 보기 9개: 정답 3 + 함정(중복 2 + 다른 호선) 6
        const shuffle = a => [...a].sort(() => Math.random() - 0.5);
        const valid = shuffle(remain).slice(0, 3);
        const traps = shuffle([...used]).slice(0, 2);
        const wrongPool = shuffle(Object.entries(SUBWAY).filter(([l]) => l !== line)
          .flatMap(([, sts]) => sts).filter(s => !stations.includes(s)));
        while (valid.length + traps.length < 9 && wrongPool.length) traps.push(wrongPool.pop());
        const opts = { pid: curPid, kind: "station", line,
          label: `${line} 역을 골라라!`, options: shuffle([...valid, ...traps]) };
        if (charOf(p.charId).skill.id === "brain") opts.hint = valid[0];
        E.emit("prompt", opts);
        E.emit("timer", { pid: curPid, ms: timeLimit() });
        turnTimer = E.schedule(() => {
          if (stopped || curPid !== p.pid) return;
          finish(p.pid, `지하철(${line}) — 시간 초과`);
        }, timeLimit() + (curPid === E.myPid ? 0 : 300));
      }
    };

    const accept = (pid, station) => {
      used.add(station);
      E.cancel(turnTimer);
      curPid = null;   // 다음 턴 시작 전 이중 입력 차단
      E.emit("subway_word", { pid, station });
      E.emit("chant", { text: `${station}!` });
      E.emit("jump", { pid });
      turnIdx++;
      E.schedule(nextTurn, 500);
    };

    const beginLine = chosen => {
      line = chosen;
      stations = SUBWAY[line];
      setupBots();
      E.emit("chant", { text: `${line}!` });
      E.emit("subway_line", { line });
      E.schedule(nextTurn, 1500);
    };

    return {
      start() {
        order = E.alive().map(p => p.pid);
        turnIdx = E.startIdx(order);   // 진행은 제안자의 오른쪽부터
        // 노선은 제안자 본인이 고른다 (엉뚱한 사람에게 노선 선택이 가던 버그 수정)
        const sp0 = E.playerOf(E.proposerPid);
        const sp = sp0 && !sp0.out ? sp0
          : E.alive()[Math.floor(Math.random() * E.alive().length)];
        const starter = sp.pid;
        E.emit("banner", { text: "🚇 지~하철 지하철! 몇 호선~?", ms: 2200 });
        E.emit("chant", { text: "지하철 지하철!" });
        E.schedule(() => {
          if (sp.isBot) {
            const lines = Object.keys(SUBWAY);
            beginLine(lines[Math.floor(Math.random() * lines.length)]);
          } else {
            E.emit("prompt", { pid: starter, kind: "line_pick",
              lines: Object.keys(SUBWAY), label: "몇 호선?" });
            E.emit("timer", { pid: starter, ms: 6000 });
            E.schedule(() => {
              if (stopped || line) return;
              const lines = Object.keys(SUBWAY);
              beginLine(lines[Math.floor(Math.random() * lines.length)]);
            }, 6100);
          }
        }, 2300);
      },
      onInput(pid, data) {
        if (stopped) return;
        if (data.type === "line" && !line && SUBWAY[data.value]) {
          beginLine(data.value);
        } else if (data.type === "station" && pid === curPid && line) {
          const s = normalizeStation(data.value || "");
          if (!s) return;
          if (used.has(s)) {
            E.emit("banner", { text: `🔁 "${s}"은 이미 나왔다!`, ms: 1800 });
            return finish(pid, `지하철 — 중복 역 (${s})`);
          }
          if (!stations.includes(s)) {
            E.emit("banner", { text: `🚫 "${s}"은 ${line}에 없는 역!`, ms: 1800 });
            return finish(pid, `지하철 — 없는 역 (${s})`);
          }
          accept(pid, s);
        }
      },
      stop() { stopped = true; },
    };
  },
};
