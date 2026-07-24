// WebSocket 룸 클라이언트 — 서버는 방 관리 + 릴레이만 한다.
export class Net {
  constructor() {
    this.ws = null;
    this.handlers = {};
    this.pid = null;
    this.code = null;
  }

  on(t, fn) { this.handlers[t] = fn; return this; }

  connect() {
    return new Promise((resolve, reject) => {
      const proto = location.protocol === "https:" ? "wss" : "ws";
      this.ws = new WebSocket(`${proto}://${location.host}/ws`);
      this.ws.onopen = () => resolve();
      this.ws.onerror = e => reject(e);
      this.ws.onmessage = ev => {
        let msg; try { msg = JSON.parse(ev.data); } catch { return; }
        if (msg.t === "created" || msg.t === "joined") { this.pid = msg.pid; this.code = msg.code; }
        this.handlers[msg.t]?.(msg);
      };
      this.ws.onclose = () => this.handlers.closed?.();
      setInterval(() => this.send({ t: "ping" }), 25000);
    });
  }

  send(obj) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(obj)); }
  create(name, char, pw = "") { this.send({ t: "create", name, char, pw }); }
  join(code, name, char, pw = "") { this.send({ t: "join", code, name, char, pw }); }
  started() { this.send({ t: "started" }); }
  sendState(data) { this.send({ t: "state", data }); }
  sendInput(data) { this.send({ t: "input", data }); }
}
