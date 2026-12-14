// 코드 합성 효과음 3종(투척·타격·추락). 외부 음원 파일 없음.
export function makeAudio() {
  const A = { ctx: null, muted: false, lastHit: 0 };
  return A;
}
function ensure(A) {
  if (A.ctx) return A.ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  try { A.ctx = new AC(); } catch (err) { A.ctx = null; }
  return A.ctx;
}
export function audioUnlock(A) {
  const c = ensure(A);
  if (c && c.state === 'suspended') c.resume();
}
function tone(A, type, f0, f1, dur, vol) {
  const c = ensure(A);
  if (!c || A.muted || c.state !== 'running') return;
  const t = c.currentTime, o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(c.destination); o.start(t); o.stop(t + dur + 0.02);
}
function noise(A, dur, vol, freq) {
  const c = ensure(A);
  if (!c || A.muted || c.state !== 'running') return;
  const n = Math.floor(c.sampleRate * dur), buf = c.createBuffer(1, n, c.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const src = c.createBufferSource(), g = c.createGain(), f = c.createBiquadFilter();
  f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 0.8;
  src.buffer = buf; g.gain.value = vol;
  src.connect(f); f.connect(g); g.connect(c.destination); src.start();
}
export function sfxThrow(A) { tone(A, 'triangle', 520, 180, 0.11, 0.16); noise(A, 0.08, 0.10, 2400); }
export function sfxHit(A, kill) {
  const c = A.ctx; if (c && c.currentTime - A.lastHit < 0.03) return;   // 겹침 상한
  if (c) A.lastHit = c.currentTime;
  tone(A, 'square', kill ? 190 : 240, 55, kill ? 0.16 : 0.09, 0.14); noise(A, kill ? 0.12 : 0.06, 0.16, 900);
}
export function sfxFall(A) { tone(A, 'sawtooth', 420, 50, 0.42, 0.15); }
