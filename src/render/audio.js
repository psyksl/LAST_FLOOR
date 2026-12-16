// 코드 합성 효과음 9종(투척, 타격, 중장갑 타격, 처치, 추락, 채취 완료, 설치, 피격, 방식 전환). 외부 음원 파일 없음.
// calls = 효과음 요청 횟수, played = 실제로 소리를 낸 횟수(음소거면 늘지 않는다). 자체 QA에서 확인하는 용도다.
// p2-a2(V5-18): 충돌·처치음이 투척음보다 분명하게 들리도록 투척음을 줄이고, 타격·처치음 앞머리에 짧고 날카로운 소리를 붙였다.
// 여러 소리가 겹쳐도 깨지지 않게 모든 소리를 한 곳(bus)에 모아, 크기 0.5를 넘는 부분만 부드럽게 눌러서 내보낸다.
export function makeAudio() {
  return { ctx: null, muted: false, last: {}, calls: {}, played: 0, bus: null };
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
function ready(A) {
  const c = ensure(A);
  return c && !A.muted && (A.offline || c.state === 'running') ? c : null;
}
// 모든 효과음은 이 한 곳을 거쳐 나간다. 크기 0.5까지는 그대로 통과하고, 여러 소리가 겹쳐 그보다 커지면 부드럽게 눌러 0.95를 넘지 않게 한다(소리 깨짐 방지).
function bus(A, c) {
  if (!A.bus) {
    const sh = c.createWaveShaper(), N = 2049, curve = new Float32Array(N), LIM = 4;      // 입력 -4 ~ +4를 곡선에 대응
    for (let i = 0; i < N; i++) {
      const x = (i / (N - 1) * 2 - 1) * LIM, a = Math.abs(x);
      curve[i] = Math.sign(x) * (a <= 0.5 ? a : 0.5 + 0.45 * Math.tanh((a - 0.5) / 0.45));
    }
    const pre = c.createGain(); pre.gain.value = 1 / LIM;
    sh.curve = curve; sh.oversample = '2x';
    pre.connect(sh); sh.connect(c.destination);
    A.bus = pre;
  }
  return A.bus;
}
// at = 지금부터 몇 초 뒤에 낼지(기본 0)
function tone(A, type, f0, f1, dur, vol, at) {
  const c = ready(A);
  if (!c) return;
  const t = c.currentTime + (at || 0), o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(bus(A, c)); o.start(t); o.stop(t + dur + 0.02);
  A.played++;
}
function noise(A, dur, vol, freq, at) {
  const c = ready(A);
  if (!c) return;
  const n = Math.floor(c.sampleRate * dur), buf = c.createBuffer(1, n, c.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const src = c.createBufferSource(), g = c.createGain(), f = c.createBiquadFilter();
  f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 0.8;
  src.buffer = buf; g.gain.value = vol;
  src.connect(f); f.connect(g); g.connect(bus(A, c)); src.start(c.currentTime + (at || 0));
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
// 투척음은 방식마다 다르다: 일반 중간, 회전 낮고 길게 도는 소리, 관통 높고 짧게. 충돌음보다 작다.
export function sfxThrow(A, mode) {
  if (!begin(A, 'throw', 0)) return;
  if (mode === 'spin') { tone(A, 'sawtooth', 250, 150, 0.34, 0.07); noise(A, 0.40, 0.055, 950); }
  else if (mode === 'pierce') { tone(A, 'square', 980, 420, 0.08, 0.06); noise(A, 0.06, 0.07, 4200); }
  else { tone(A, 'triangle', 520, 180, 0.11, 0.10); noise(A, 0.08, 0.06, 2400); }
}
// 타격: 날카로운 앞머리(딱) + 짧은 몸통
export function sfxHit(A) {
  if (!begin(A, 'hit', 0.03)) return;
  noise(A, 0.025, 0.30, 3200); tone(A, 'square', 230, 60, 0.10, 0.16); noise(A, 0.07, 0.16, 900);
}
// 중장갑 타격: 높은 앞머리 없이 낮고 둔탁하게(쿵)
export function sfxHitHeavy(A) {
  if (!begin(A, 'hitHeavy', 0.03)) return;
  tone(A, 'sine', 115, 38, 0.20, 0.42); tone(A, 'triangle', 190, 85, 0.05, 0.14); noise(A, 0.12, 0.22, 220);
}
// 처치: 타격보다 크고 낮게 터지고 끝에 높은 음이 붙는다. 한 장으로 여러 마리면 높은 음이 한 번 더 올라간다.
export function sfxKill(A, chain) {
  if (!begin(A, 'kill', 0.02)) return;
  const k = Math.min(3, chain || 1);
  noise(A, 0.03, 0.30, 2600); tone(A, 'sine', 175, 40, 0.22, 0.34); noise(A, 0.16, 0.20, 650);
  tone(A, 'triangle', 620 + 260 * k, 1240 + 380 * k, 0.11, 0.11 + 0.03 * k, 0.015);
  if (k >= 2) tone(A, 'triangle', 1100 + 300 * k, 1900 + 420 * k, 0.10, 0.13, 0.075);
}
export function sfxFall(A) { if (begin(A, 'fall', 0)) tone(A, 'sawtooth', 420, 50, 0.42, 0.15); }
export function sfxHarvest(A) { if (begin(A, 'harvest', 0)) { tone(A, 'triangle', 330, 660, 0.06, 0.10); noise(A, 0.04, 0.05, 3000); } }
export function sfxPlace(A) { if (begin(A, 'place', 0)) { tone(A, 'sine', 240, 110, 0.09, 0.20); noise(A, 0.05, 0.10, 600); } }
export function sfxHurt(A) { if (begin(A, 'hurt', 0.05)) { tone(A, 'sawtooth', 190, 80, 0.18, 0.17); noise(A, 0.12, 0.12, 400); } }
export function sfxSwitch(A) { if (begin(A, 'switch', 0)) tone(A, 'square', 1250, 900, 0.035, 0.05); }

// 자체 QA 전용: 효과음 하나를 소리 없이 계산해 크기를 잰다(peak = 최댓값, rms = 처음 0.25초의 평균 크기). 귀로 듣는 확인을 대신하지 않는다.
const SFX = { throw: sfxThrow, hit: sfxHit, hitHeavy: sfxHitHeavy, kill: sfxKill, fall: sfxFall, harvest: sfxHarvest, place: sfxPlace, hurt: sfxHurt, switch: sfxSwitch };
export function measureSfx(name, arg, times) {
  const sr = 44100, A = makeAudio();
  A.ctx = new OfflineAudioContext(1, sr * 0.7, sr); A.offline = true;
  for (let i = 0; i < (times || 1); i++) { A.last = {}; SFX[name](A, arg); }      // times > 1: 같은 순간에 여러 번 겹쳐 본다
  return A.ctx.startRendering().then((buf) => {
    const d = buf.getChannelData(0), n = Math.floor(sr * 0.25);
    let peak = 0, sq = 0;
    for (let i = 0; i < d.length; i++) { const v = Math.abs(d[i]); if (v > peak) peak = v; if (i < n) sq += d[i] * d[i]; }
    return { peak: +peak.toFixed(3), rms: +Math.sqrt(sq / n).toFixed(4) };
  });
}
