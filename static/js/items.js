// 아이템 7종 — 자동 드랍 없음, 매점에서 포인트로 구매한다.
// 2026-07-18 전체 너프 (사장 지시): 효과량 하향, 가격 유지.
export const ITEMS = {
  water: {
    id: "water", name: "생수 한 컵", emoji: "💧", price: 5,
    desc: "취기 -8. 기본 중의 기본.",
    apply(engine, p, mult) { engine.addAlcohol(p, -8 * mult); },
  },
  bacchus: {
    id: "bacchus", name: "박카스", emoji: "⚡", price: 8,
    desc: "체력 +10, 취기 -3. 국민 피로회복제.",
    apply(engine, p, mult) { engine.addHp(p, 10 * mult); engine.addAlcohol(p, -3 * mult); },
  },
  honey: {
    id: "honey", name: "꿀물", emoji: "🍯", price: 10,
    desc: "체력 +18. 어머니의 마음.",
    apply(engine, p, mult) { engine.addHp(p, 18 * mult); },
  },
  snack: {
    id: "snack", name: "안주 찬스", emoji: "🍗", price: 12,
    desc: "다음 벌칙의 취기 상승 30% 감소.",
    apply(engine, p) { p.buffs.snack = true; },
  },
  hangover_cure: {
    id: "hangover_cure", name: "숙취해소제", emoji: "🧪", price: 15,
    desc: "취기 -25. 편의점의 기적.",
    apply(engine, p, mult) { engine.addAlcohol(p, -25 * mult); },
  },
  cheongsim: {
    id: "cheongsim", name: "우황청심원", emoji: "💊", price: 15,
    desc: "15초간 화면 흔들림·입력 방해 무효.",
    apply(engine, p) { p.buffs.cheongsimUntil = Date.now() + 15000; },
  },
  haejang: {
    id: "haejang", name: "해장국", emoji: "🍲", price: 20,
    desc: "체력 +30, 취기 -5. 뜨끈한 국물의 기적.",
    apply(engine, p, mult) { engine.addHp(p, 30 * mult); engine.addAlcohol(p, -5 * mult); },
  },
};
// 흑기사는 아이템에서 삭제 — 신입생 막내 고유 스킬(2회)로만 존재한다.
