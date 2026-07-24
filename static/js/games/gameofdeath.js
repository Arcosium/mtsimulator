// 더 게임 오브 데스 — 전원이 한 명을 지목, 숫자만큼 손가락 궤적을 따라가 걸린 사람이 마신다.
export default {
  id: "god", name: "게임 오브 데스", emoji: "☠️", min: 3,
  desc: "신난다~ 재미난다~ 숫자 세다 걸리면 사망",
  rules: `"신난다~ 재미난다~ 더 게임 오브 데스!" 와 동시에 전원이 아무나 한 명을 지목한다.
· 시작자가 숫자를 외치면(5~20), 시작자부터 1을 세고 화살표를 따라 순서대로 센다.
· 그 숫자에 걸린 사람이 마신다. 손가락 궤적을 보고 빠르게 계산해라!`,
  create(E) {
    let stopped = false;
    let targets = new Map();   // pid -> 지목 대상
    let starterPid = null;

    const finish = (pid, reason) => {
      if (stopped) return;
      stopped = true;
      E.penalty(pid, { reason });
      E.endGame();
    };

    const collectTargets = () => {
      targets = new Map();
      for (const p of E.alive()) {
        if (p.isBot) {
          const pool = E.alive().filter(o => o.pid !== p.pid);
          const t = pool[Math.floor(Math.random() * pool.length)];
          E.schedule(() => {
            if (stopped) return;
            targets.set(p.pid, t.pid);
            E.emit("point", { from: p.pid, to: t.pid });
            checkAllPicked();
          }, E.botReaction(p, 500));
        } else {
          const pickMs = Math.max(2400, 4000 / E.tempo());
          E.emit("prompt", { pid: p.pid, kind: "god_pick",
            options: E.alive().filter(o => o.pid !== p.pid).map(o => ({ pid: o.pid, name: o.name })),
            label: "데스! — 한 명을 지목해라" });
          E.emit("timer", { pid: p.pid, ms: pickMs });
          E.schedule(() => {   // 타임아웃 → 랜덤
            if (stopped || targets.has(p.pid)) return;
            const pool = E.alive().filter(o => o.pid !== p.pid);
            const t = pool[Math.floor(Math.random() * pool.length)];
            targets.set(p.pid, t.pid);
            E.emit("point", { from: p.pid, to: t.pid });
            checkAllPicked();
          }, pickMs + 100);
        }
      }
    };

    const checkAllPicked = () => {
      if (stopped) return;
      if (E.alive().every(p => targets.has(p.pid))) askNumber();
    };

    const askNumber = () => {
      const sp = E.playerOf(starterPid);
      E.emit("turn", { pid: starterPid });
      E.emit("banner", { text: `${sp.name}이(가) 숫자를 부른다...`, ms: 1800 });
      if (sp.isBot) {
        // 고인물 봇은 자기가 안 걸리는 숫자를 고른다
        let k = 5 + Math.floor(Math.random() * 16);
        if (E.difficulty === "hard") {
          for (let tries = 0; tries < 12; tries++) {
            if (simulate(k) !== sp.pid) break;
            k = 5 + Math.floor(Math.random() * 16);
          }
        }
        E.schedule(() => runCount(k), E.botReaction(sp, 900));
      } else {
        const nums = new Set();
        while (nums.size < 6) nums.add(5 + Math.floor(Math.random() * 16));
        // 숫자는 직접 고르게 넉넉히 기다린다 (5초 자동 설정이 성급하다는 피드백 반영)
        E.emit("prompt", { pid: starterPid, kind: "number", min: 5, max: 20,
          options: [...nums].sort((a, b) => a - b), label: "숫자를 불러라! (12초)" });
        E.emit("timer", { pid: starterPid, ms: 12000 });
        E.schedule(() => {
          if (stopped || counting) return;
          E.emit("banner", { text: "⏰ 장고 끝에 악수... 숫자는 랜덤!", ms: 1800 });
          runCount(5 + Math.floor(Math.random() * 16));
        }, 12100);
      }
    };

    const simulate = k => {
      let cur = starterPid;
      for (let c = 1; c < k; c++) cur = targets.get(cur) || cur;
      return cur;
    };

    let counting = false;
    const runCount = k => {
      if (stopped || counting) return;
      counting = true;
      E.emit("chant", { text: `${k}!` });
      let cur = starterPid, c = 0;
      const hop = () => {
        if (stopped) return;
        c++;
        E.emit("god_hop", { pid: cur, count: c });
        if (c >= k) {
          const caught = cur;
          E.schedule(() => {
            if (stopped) return;
            stopped = true;
            E.penalty(caught, { reason: `게임 오브 데스 — ${k}에 당첨`,
              by: caught !== starterPid ? starterPid : null });
            E.endGame();
          }, 800);
          return;
        }
        cur = targets.get(cur) || cur;
        const delay = Math.max(170, (620 - c * 30) / E.tempo());
        E.schedule(hop, delay);
      };
      E.schedule(hop, 900);
    };

    return {
      start() {
        // 숫자는 제안자가 부른다 (제안자가 뻗었으면 랜덤)
        starterPid = E.playerOf(E.proposerPid) && !E.playerOf(E.proposerPid).out
          ? E.proposerPid
          : E.alive()[Math.floor(Math.random() * E.alive().length)].pid;
        E.emit("banner", { text: "☠️ 신 난다~ 재미난다~", ms: 2200 });
        E.emit("chant", { text: "더 게임 오브 데스!" });
        E.schedule(collectTargets, 2300);
      },
      onInput(pid, data) {
        if (stopped) return;
        if (data.type === "pick" && !targets.has(pid)) {
          const t = (data.targets || [])[0];
          if (!t || t === pid) return;
          targets.set(pid, t);
          E.emit("point", { from: pid, to: t });
          checkAllPicked();
        } else if (data.type === "number" && pid === starterPid && !counting) {
          const k = Math.max(5, Math.min(20, parseInt(data.value) || 5));
          runCount(k);
        }
      },
      stop() { stopped = true; },
    };
  },
};
