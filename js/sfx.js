// Všetky zvuky sa syntetizujú, nič sa nesťahuje. Prehliadač povolí zvuk až po prvom kliknutí.
let ac = null, out = null, on = true;
export function unlock() { if (!ac) { const C = window.AudioContext || window.webkitAudioContext; if (!C) return; ac = new C(); out = ac.createDynamicsCompressor(); const g = ac.createGain(); g.gain.value = 0.9; out.connect(g).connect(ac.destination); } if (ac.state !== 'running') ac.resume(); }
export const ready = () => !!ac && ac.state === 'running';
export const setOn = v => { on = v; };
const go = f => { if (on && ready()) f(ac.currentTime + 0.01); };
function tone(t, f0, f1, dur, vol = 0.3, type = 'sine') { const o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); o.connect(g).connect(out); o.start(t); o.stop(t + dur + 0.05); }
function noise(t, dur, freq, vol = 0.4, q = 1, type = 'bandpass') { const n = Math.ceil(ac.sampleRate * dur), b = ac.createBuffer(1, n, ac.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n); const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = b; f.type = type; f.frequency.value = freq; f.Q.value = q; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); s.connect(f).connect(g).connect(out); s.start(t); }
export const knock = (p = 1) => go(t => { noise(t, 0.09, 1700 * p, 1.1, 1.2); tone(t, 220 * p, 55, 0.26, 0.55, 'square'); noise(t + 0.01, 0.3, 420, 0.5, 2); });
export const pop = (i = 0) => go(t => { const f = 494 * 2 ** ((i % 8) / 12); tone(t, f, f, 0.07, 0.16, 'square'); tone(t + 0.07, f * 1.335, f * 1.335, 0.22, 0.16, 'square'); });
export const tick = () => go(t => tone(t, 880, 880, 0.06, 0.16, 'square'));
export const slap = () => go(t => { noise(t, 0.13, 900, 0.8, 0.7); tone(t, 140, 60, 0.12, 0.5); });
export const flip = i => go(t => { tone(t, 180 + i * 38, 90 + i * 20, 0.1, 0.24, 'square'); noise(t, 0.05, 1200 + i * 90, 0.3, 2); });
export const drum = (sec = 1) => go(t => { for (let k = 0; k < sec * 22; k++) noise(t + k / 22, 0.05, 260, 0.12 + 0.3 * k / (sec * 22), 1.5); });
export const strike = () => go(t => { tone(t, 220, 880, 0.22, 0.2, 'square'); tone(t + 0.22, 880, 880, 0.18, 0.18, 'square'); });
export const clink = () => go(t => { for (const [d, f] of [[0, 2093], [0.012, 2794], [0.02, 4186]]) tone(t + d, f, f * 0.995, 0.9, 0.16); });
export const fanfare = () => go(t => { [[0, 392], [0.13, 523], [0.26, 659], [0.39, 784], [0.62, 659], [0.75, 1047]].forEach(([d, f]) => { tone(t + d, f, f, d > 0.7 ? 0.7 : 0.16, 0.15, 'square'); tone(t + d, f / 2, f / 2, 0.18, 0.2, 'triangle'); }); });
export const womp = () => go(t => [[0, 233], [0.28, 220], [0.56, 208], [0.84, 175]].forEach(([d, f]) => tone(t + d, f, f * 0.96, d > 0.8 ? 0.7 : 0.26, 0.17, 'square')));
export const mystery = () => go(t => { [440, 466, 440, 415].forEach((f, i) => tone(t + i * 0.16, f, f, 0.16, 0.15, 'square')); tone(t + 0.66, 900, 1500, 0.35, 0.12); });
export const boom = () => go(t => { tone(t, 90, 30, 0.7, 0.9); noise(t + 0.02, 0.8, 700, 0.5, 0.4); for (let i = 0; i < 9; i++) noise(t + 0.25 + Math.random() * 0.6, 0.05, 4000 + Math.random() * 3000, 0.2, 3); });
// Hlásateľ: iba hlasy uložené v počítači, aby mená hráčov neodišli na cudzí server.
export function say(text, lang) {
  if (!on || !ready() || !window.speechSynthesis) return; const want = lang === 'en' ? 'en' : 'sk', vs = speechSynthesis.getVoices().filter(v => v.localService);
  const v = vs.find(v => v.lang.toLowerCase().startsWith(want)) || (want === 'sk' && vs.find(v => v.lang.toLowerCase().startsWith('cs'))); if (!v) return;
  speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.voice = v; u.lang = v.lang; u.rate = 1.12; u.pitch = 0.85; speechSynthesis.speak(u);
}
