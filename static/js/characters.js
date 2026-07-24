// 캐릭터 6종 — 체력(hp)·주량(tol: 벌칙 1잔당 취기 상승량, 낮을수록 술이 셈)·고유 스킬.
// 밸런스 원칙: 스탯이 좋으면 스킬이 수수하고, 스킬이 강하면 스탯이 아쉽다.
// 2026-07-18 사장 지시: 전체적으로 취하는 속도 상향(tol +3~4), 막내 스킬 = 능동 흑기사.
export const CHARACTERS = [
  {
    id: 0, name: "신입생 막내", emoji: "🐣", color: 0xffd166,
    hp: 95, tol: 26,
    desc: "주량은 최약체. 그러나 선배를 부리는 법을 안다.",
    skill: { id: "knight", name: "흑기사 지목", desc: "술자리당 2번, 한 명을 지목해 내 벌칙을 대신 마시게 한다. 걸린 순간에도, 미리(스킬 배지)도 발동 가능." },
  },
  {
    id: 1, name: "복학생 형", emoji: "🎖️", color: 0x8ecae6,
    hp: 100, tol: 22,
    desc: "군대에서 갈고닦은 박자감.",
    skill: { id: "rhythm", name: "칼박 군기", desc: "딸기 박자 판정 +40%, 아파트 손빼기·두부 반응 시간 +30% (상시)." },
  },
  {
    id: 2, name: "술고래 선배", emoji: "🐋", color: 0x5e60ce,
    hp: 105, tol: 17,
    desc: "간이 철로 만들어졌다는 소문이 있다.",
    skill: { id: "ironLiver", name: "강철 간", desc: "취기가 2배 속도로 자연 해소된다 (상시)." },
  },
  {
    id: 3, name: "동아리 회장", emoji: "👑", color: 0xff5c8a,
    hp: 100, tol: 20,
    desc: "분위기를 지배하는 자. 술자리의 주인공.",
    skill: { id: "leader", name: "분위기 메이커", desc: "얻는 점수가 전부 1.5배 (생존 +15, 어시 +8, KO +45) (상시)." },
  },
  {
    id: 4, name: "고시생", emoji: "📚", color: 0x80ed99,
    hp: 90, tol: 19,
    desc: "지식은 곧 생존이다.",
    skill: { id: "brain", name: "암기의 신", desc: "훈민정음·지하철에서 정답 힌트 📚, 두부에서 내 모수 항상 표시 (상시)." },
  },
  {
    id: 5, name: "헬스 트레이너", emoji: "💪", color: 0xf3722c,
    hp: 115, tol: 23,
    desc: "닭가슴살과 소주는 한 세트다.",
    skill: { id: "body", name: "피지컬 몬스터", desc: "벌칙 체력 손실 절반 + 아이템 효과 1.5배 (상시)." },
  },
];

export const charOf = id => CHARACTERS[id] || CHARACTERS[0];

export const BOT_NAMES = [
  "취권마스터", "소맥연금술사", "안주도둑", "눈치9단", "알쓰민지",
  "김부장", "막내지훈", "혼술장인", "폭탄주박사", "카스처럼",
];
