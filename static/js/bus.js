// 초경량 이벤트 버스 — 엔진(호스트) 이벤트를 씬/UI 가 구독한다.
const handlers = new Map();

export const bus = {
  on(type, fn) {
    if (!handlers.has(type)) handlers.set(type, new Set());
    handlers.get(type).add(fn);
    return () => handlers.get(type)?.delete(fn);
  },
  emit(type, payload) {
    handlers.get(type)?.forEach(fn => { try { fn(payload); } catch (e) { console.error(type, e); } });
    handlers.get("*")?.forEach(fn => { try { fn(type, payload); } catch (e) { console.error(e); } });
  },
  clear(type) { handlers.delete(type); },
};
