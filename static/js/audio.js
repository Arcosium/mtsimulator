// WebAudio 효과음 + 한국어 TTS 챈트.
// 소리는 사용자가 직접 끌 수 있어야 하고(설정 유지), 앱이 백그라운드로 가면 즉시 멈춰야 한다.
let ctx = null;
const MUTE_KEY = "mtsim.muted";
let muted = localStorage.getItem(MUTE_KEY) === "1";

export const isMuted = () => muted;

export function setMuted(v) {
  muted = !!v;
  localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
  if (muted) silence(); else ctx?.resume();
  return muted;
}

function silence() {
  try { speechSynthesis.cancel(); } catch { /* 미지원 */ }
  ctx?.suspend();
}

// 백그라운드 전환 = 즉시 무음, 복귀 = 원래대로 (음소거 상태면 그대로 둔다)
document.addEventListener("visibilitychange", () => {
  if (document.hidden) silence();
  else if (!muted) ctx?.resume();
});

export function ensureAudio() {
  if (muted || document.hidden) return ctx;
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === "suspended") ctx.resume();
  return ctx;
}

function osc(freq, dur, { type = "square", gain = 0.12, when = 0 } = {}) {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime + when;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(gain, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g); g.connect(ctx.destination);
  o.start(t0); o.stop(t0 + dur + 0.02);
}

export const sfx = {
  beat(strong = false) { osc(strong ? 1200 : 800, 0.06, { type: "square", gain: strong ? 0.16 : 0.09 }); },
  tapOk() { osc(1560, 0.07, { type: "triangle", gain: 0.14 }); },
  fail() { osc(160, 0.4, { type: "sawtooth", gain: 0.16 }); osc(110, 0.5, { type: "sawtooth", gain: 0.12, when: 0.1 }); },
  drink() { [520, 660, 780].forEach((f, i) => osc(f, 0.12, { type: "sine", gain: 0.13, when: i * 0.1 })); },
  ding() { osc(1320, 0.25, { type: "sine", gain: 0.14 }); osc(1980, 0.3, { type: "sine", gain: 0.08, when: 0.05 }); },
  point() { osc(980, 0.08, { type: "triangle", gain: 0.1 }); },
  alarm() { [0, 0.15, 0.3].forEach(w => osc(1450, 0.1, { type: "square", gain: 0.15, when: w })); },
  jingle() { [392, 494, 587, 784].forEach((f, i) => osc(f, 0.16, { type: "triangle", gain: 0.13, when: i * 0.12 })); },
  item() { [660, 880, 1320].forEach((f, i) => osc(f, 0.1, { type: "sine", gain: 0.12, when: i * 0.07 })); },
};

let voiceKo = null;
function pickVoice() {
  const vs = speechSynthesis.getVoices();
  voiceKo = vs.find(v => v.lang?.startsWith("ko")) || null;
}
if ("speechSynthesis" in window) {
  pickVoice();
  speechSynthesis.onvoiceschanged = pickVoice;
}

export function say(text, { rate = 1.15, pitch = 1.05 } = {}) {
  try {
    if (muted || document.hidden || !("speechSynthesis" in window)) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "ko-KR"; u.rate = rate; u.pitch = pitch;
    if (voiceKo) u.voice = voiceKo;
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  } catch { /* TTS 미지원 무시 */ }
}
