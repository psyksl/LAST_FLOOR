// 코드 합성 효과음 9종(투척, 타격, 중장갑 타격, 처치, 추락, 채취 완료, 설치, 피격, 방식 전환). 외부 음원 파일 없음.
// calls = 효과음 요청 횟수, played = 실제로 소리를 낸 횟수(음소거면 늘지 않는다). 자체 QA에서 확인하는 용도다.
export function makeAudio() {
  return { ctx: null, muted: false, last: {}, calls: {}, played: 0 };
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
  A.played++;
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
  A.played++;
}
// 같은 효과음이 gap초 안에 겹치면 건너뛴다(겹침 상한). 요청 횟수는 센다.
function begin(A, name, gap) {
  A.calls[name] = (A.calls[name] || 0) + 1;
  const c = A.ctx, now = c ? c.currentTime : 0;
  if (gap && c && now - (A.last[name] || -9) < gap) return false;
  A.last[name] = now;
  return true;
}
// 투척음은 방식마다 높이가 다르다: 일반 중간, 회전 낮고 길게, 관통 높고 짧게
export function sfxThrow(A, mode) {
  if (!begin(A, 'throw', 0)) return;
  if (mode === 'spin') { tone(A, 'sawtooth', 300, 120, 0.20, 0.13); noise(A, 0.16, 0.09, 1300); }
  else if (mode === 'pierce') { tone(A, 'square', 980, 420, 0.08, 0.09); noise(A, 0.06, 0.10, 4200); }
  else { tone(A, 'triangle', 520, 180, 0.11, 0.16); noise(A, 0.08, 0.10, 2400); }
}
export function sfxHit(A) { if (begin(A, 'hit', 0.03)) { tone(A, 'square', 240, 55, 0.09, 0.14); noise(A, 0.06, 0.16, 900); } }
export function sfxHitHeavy(A) { if (begin(A, 'hitHeavy', 0.03)) { tone(A, 'sine', 130, 42, 0.16, 0.30); noise(A, 0.10, 0.20, 260); } }
// 처치: 타격보다 길고, 끝에 높은 음이 붙는다. 한 발로 여러 마리면 더 크고 높다.
export function sfxKill(A, chain) {
  if (!begin(A, 'kill', 0.02)) return;
  const k = Math.min(3, chain || 1);
  tone(A, 'square', 200, 48, 0.18, 0.13 + 0.03 * k); noise(A, 0.14, 0.15 + 0.03 * k, 700);
  tone(A, 'triangle', 620 + 260 * k, 1240 + 380 * k, 0.10 + 0.03 * k, 0.07 + 0.035 * k);
}
export function sfxFall(A) { if (begin(A, 'fall', 0)) tone(A, 'sawtooth', 420, 50, 0.42, 0.15); }
export function sfxHarvest(A) { if (begin(A, 'harvest', 0)) { tone(A, 'triangle', 330, 660, 0.06, 0.10); noise(A, 0.04, 0.05, 3000); } }
export function sfxPlace(A) { if (begin(A, 'place', 0)) { tone(A, 'sine', 240, 110, 0.09, 0.20); noise(A, 0.05, 0.10, 600); } }
export function sfxHurt(A) { if (begin(A, 'hurt', 0.05)) { tone(A, 'sawtooth', 190, 80, 0.18, 0.17); noise(A, 0.12, 0.12, 400); } }
export function sfxSwitch(A) { if (begin(A, 'switch', 0)) tone(A, 'square', 1250, 900, 0.035, 0.05); }
