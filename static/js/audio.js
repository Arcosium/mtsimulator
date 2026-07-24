// WebAudio 효과음 + 한국어 TTS 챈트.
let ctx = null;

export function ensureAudio() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === "suspended") ctx.resume();
  return ctx;
}

function osc(freq, dur, { type = "square", gain = 0.12, when = 0 } = {}) {
  if (!ctx) return;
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
    if (!("speechSynthesis" in window)) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "ko-KR"; u.rate = rate; u.pitch = pitch;
    if (voiceKo) u.voice = voiceKo;
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  } catch { /* TTS 미지원 무시 */ }
}
