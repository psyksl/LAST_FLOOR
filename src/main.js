// 화면 상태(설정 → 시작 위치 선택 → 플레이 → 정지 → 결과)와 프레임 루프.
// 게임 규칙은 sim/에만 있고, 여기서는 입력을 틱에 전달하고 결과를 그린다.
import { BUILD_ID, DEFAULT_CONFIG, makeConfig, makePreset } from './config.js';
import { createState } from './sim/state.js';
import { step, cancelPending, makeEnemy } from './sim/step.js';
import { checkInvariants, floorCount, buildSummary, groundShards } from './sim/metrics.js';
import { isFloor } from './sim/grid.js';
import { makeLoop, consumeFrame, loopAlpha } from './loop.js';
import { makeCamera, screenToWorld, worldToScreen, hudLayout, pointInRects } from './render/camera.js';
import { drawWorld, drawHud, drawStartPick, HINT_TEXT, MODE_NAME, ENEMY_COLOR, pileSlot } from './render/draw.js';
import { makeAudio, audioUnlock, sfxThrow, sfxHit, sfxHitHeavy, sfxKill, sfxFall, sfxHarvest, sfxPlace, sfxHurt, sfxSwitch, measureSfx } from './render/audio.js';
import { createInput, inputClear, inputPoll } from './input/input.js';

const RESULT_TITLE = { time: '90초 완주', hp: '패배 · HP 0', fall: '패배 · 추락', '': '중단' };
const OPTION_HELP = {
  mode: { practice: '적이 없습니다. 이동, 채취, 운반, 설치, 추락, 공격 방식을 익히는 용도입니다.', slice: '문 4곳에서 적이 정해진 일정으로 나옵니다. 30초부터 고속 적, 60초부터 중장갑 적이 섞입니다. 90초를 버티면 완주입니다.' },
  start: { fixed: '맵 중앙 (9,9)에서 시작합니다.', pick: '전체 맵을 보고 시작할 칸을 클릭합니다.' },
  holeSlow: { '': '끔: 구멍 위의 적이 느려지지 않습니다.', 1: '켬: 구멍 위에 있는 적의 속도가 0.70배가 됩니다(p2-a1을 해 보셨을 때의 설정).' },
};

const app = {
  ui: 'menu',             // 'menu' | 'pick' | 'playing' | 'ending' | 'paused' | 'result'
  sel: { mode: 'slice', holeSlow: '', terrain: false, start: 'fixed' },   // holeSlow: '' 끔 | '1' 켬
  cfgOverrides: {}, cfg: makeConfig(),
  state: null, cam: null, layout: null,
  loop: null, input: null, audio: makeAudio(),
  fx: { particles: [], hints: [], ghosts: [], rings: [], texts: [], sparks: [], chunks: [], recoil: new Map(), trails: new Map(), hurtFlash: 0, deathFade: 0, shake: 0, holdHint: 0, holdHintShown: false,
    chips: [], landing: [], reserveHint: 0, reserveHintShown: false, craftFlash: 0 },   // chips = 날아가는 파편 조각, landing = 아직 내려앉지 않은 더미(표시 전용)
  shakeOn: true, dmgNumOn: true,
  vw: 1280, vh: 720, dpr: 1,
  lastT: null, animT: 0, endAt: 0, debug: false, hover: null,
  frames: { n: 0, sum: 0, max: 0, over20: 0, over34: 0 },
  invariantViolations: [], summaryText: '',
};
let canvasEl = null, ctx2d = null;
const dom = {};

// ---------- 화면 크기 ----------
function resizeStage() {
  const W = Math.max(320, window.innerWidth), H = Math.max(180, window.innerHeight);
  let vw = Math.min(W, Math.floor(H * 16 / 9)), vh = Math.floor(vw * 9 / 16);
  app.vw = vw; app.vh = vh;
  app.dpr = Math.min(2, window.devicePixelRatio || 1);
  canvasEl.style.width = vw + 'px'; canvasEl.style.height = vh + 'px';
  canvasEl.width = Math.round(vw * app.dpr); canvasEl.height = Math.round(vh * app.dpr);
  relayout();
}
function relayout() {
  app.layout = hudLayout(app.vw, app.vh, app.cfg);
}

// ---------- 런 시작·종료 ----------
function currentPresetObj(startCx, startCy) {
  const s = app.sel;
  return makePreset({
    mode: s.mode, holeSlow: !!s.holeSlow, terrain: !!s.terrain,
    startCx: startCx == null ? null : startCx, startCy: startCy == null ? null : startCy,
  });
}
function resetFx() {
  const fx = app.fx;
  fx.particles.length = 0; fx.hints.length = 0; fx.ghosts.length = 0; fx.rings.length = 0; fx.texts.length = 0; fx.sparks.length = 0; fx.chunks.length = 0; fx.recoil.clear(); fx.trails.clear();
  fx.hurtFlash = 0; fx.deathFade = 0; fx.shake = 0; fx.holdHint = 0; fx.holdHintShown = false;
  fx.chips.length = 0; fx.landing.length = 0; fx.reserveHint = 0; fx.reserveHintShown = false; fx.craftFlash = 0;
}
function beginRun(startCx, startCy) {
  app.cfg = makeConfig(app.cfgOverrides);
  app.state = createState(app.cfg, currentPresetObj(startCx, startCy));
  relayout();
  app.lastStart = { cx: startCx, cy: startCy };
  app.loop = makeLoop(app.cfg.tickHz);
  app.frames = { n: 0, sum: 0, max: 0, over20: 0, over34: 0 };
  app.invariantViolations = [];
  app.cam = null;
  resetFx();
  inputClear(app.input); app.input.travel = 0;
  setUi('playing');
}
function beginPick() {
  app.cfg = makeConfig(app.cfgOverrides);
  app.state = createState(app.cfg, currentPresetObj(null, null));
  relayout();
  app.hover = null; app.cam = null;
  resetFx();
  setUi('pick');
}
function startFromMenu() {
  audioUnlock(app.audio);
  if (app.sel.start === 'pick') beginPick(); else beginRun(null, null);
}
function restartSame() {
  const ls = app.lastStart || { cx: null, cy: null };
  beginRun(ls.cx, ls.cy);
}
function pauseRun() {
  if (app.ui !== 'playing') return;
  inputClear(app.input);
  cancelPending(app.state);      // 예약 발사와 선입력을 버린다(재개 직후 오발사 방지)
  setUi('paused');
}
function resumeRun() {
  if (app.ui !== 'paused') return;
  inputClear(app.input);
  cancelPending(app.state);
  app.loop.acc = 0; app.lastT = null;
  setUi('playing');
}
function frameSummaryLine() {
  const f = app.frames;
  if (f.n === 0) return '화면 ' + app.vw + 'x' + app.vh + ' / 프레임 시간 측정 없음';
  return '화면 ' + app.vw + 'x' + app.vh + ' / 프레임 ' + f.n + '개 / 프레임 시간 평균 ' + (1000 * f.sum / f.n).toFixed(1) + 'ms, 최대 ' + (1000 * f.max).toFixed(0) +
    'ms\n  20ms 초과 ' + f.over20 + '건(' + (100 * f.over20 / f.n).toFixed(2) + '%), 34ms 초과 ' + f.over34 + '건(' + (100 * f.over34 / f.n).toFixed(2) + '%)';
}
function showResult() {
  const st = app.state;
  const lines = [buildSummary(st, BUILD_ID), frameSummaryLine(),
    '자체 검사(보존식 등) 위반 ' + app.invariantViolations.length + '건' + (app.invariantViolations.length ? ': ' + app.invariantViolations.slice(0, 3).join(' | ') : '')];
  const ov = Object.keys(app.cfgOverrides);
  if (ov.length) lines.push('주의: 시험용 수치 변경 적용됨 (' + ov.map((k) => k + '=' + app.cfgOverrides[k]).join(', ') + ')');
  app.summaryText = lines.join('\n');
  dom.resultTitle.textContent = RESULT_TITLE[st.overReason] || st.overReason;
  dom.resultTitle.className = st.overReason === 'time' ? 'good' : (st.overReason === '' ? '' : 'bad');
  dom.resultSub.textContent = st.preset.mode === 'slice'
    ? '생존 ' + st.time.toFixed(1) + '초 · 처치 ' + st.stats.kills + ' · 남은 바닥 ' + floorCount(st) + ' / ' + st.initialTiles
    : '연습 ' + st.time.toFixed(1) + '초 · 남은 바닥 ' + floorCount(st) + ' / ' + st.initialTiles;
  dom.summary.value = app.summaryText;
  dom.copyMsg.textContent = '';
  setUi('result');
}
function endRunEarly() {          // 정지 화면에서 요약 보고 끝내기
  if (app.ui !== 'paused') return;
  showResult();
}
function copySummary() {
  const done = (ok) => { dom.copyMsg.textContent = ok ? '복사했습니다.' : '자동 복사가 막혀 있습니다. 아래 글을 직접 선택해 복사해 주세요.'; };
  const fallback = () => {
    dom.summary.focus(); dom.summary.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (err) { ok = false; }
    done(ok);
  };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(app.summaryText).then(() => done(true), fallback);
  else fallback();
}

// ---------- 화면 상태 ----------
function setUi(ui) {
  app.ui = ui;
  dom.menu.style.display = ui === 'menu' ? 'flex' : 'none';
  dom.pause.style.display = ui === 'paused' ? 'flex' : 'none';
  dom.result.style.display = ui === 'result' ? 'flex' : 'none';
  app.input.enabled = ui === 'playing';
  // 숨겨진 버튼에 포커스가 남아 Enter·Space로 다시 눌리는 일을 막는다.
  if (ui === 'playing' || ui === 'pick') { const ae = document.activeElement; if (ae && ae !== document.body && ae.blur) ae.blur(); }
  canvasEl.style.cursor = (ui === 'playing' || ui === 'pick') ? 'crosshair' : 'default';
  app.lastT = null;
}
function refreshMenu() {
  const segs = dom.menu.querySelectorAll('.seg');
  for (const seg of segs) {
    const key = seg.getAttribute('data-key');
    for (const b of seg.querySelectorAll('button')) b.classList.toggle('on', b.getAttribute('data-val') === String(app.sel[key]));
    const help = dom.menu.querySelector('[data-help="' + key + '"]');
    if (help && OPTION_HELP[key]) help.textContent = OPTION_HELP[key][app.sel[key]] || '';
  }
  const slice = app.sel.mode === 'slice';
  dom.holeSlowRow.classList.toggle('off', !slice);
  dom.chkShake.checked = app.shakeOn; dom.chkDmg.checked = app.dmgNumOn;
}
function wireMenu() {
  dom.menu.addEventListener('click', (ev) => {
    const b = ev.target.closest ? ev.target.closest('button[data-val]') : null;
    if (!b) return;
    const key = b.parentNode.getAttribute('data-key');
    app.sel[key] = b.getAttribute('data-val');
    refreshMenu();
  });
  dom.chkShake.addEventListener('change', () => { app.shakeOn = dom.chkShake.checked; });
  dom.chkDmg.addEventListener('change', () => { app.dmgNumOn = dom.chkDmg.checked; });
  dom.btnStart.addEventListener('click', startFromMenu);
  dom.btnResume.addEventListener('click', resumeRun);
  dom.btnPauseRestart.addEventListener('click', restartSame);
  dom.btnPauseEnd.addEventListener('click', endRunEarly);
  dom.btnPauseMenu.addEventListener('click', () => setUi('menu'));
  dom.btnCopy.addEventListener('click', copySummary);
  dom.btnAgain.addEventListener('click', restartSame);
  dom.btnMenu.addEventListener('click', () => setUi('menu'));
}

// ---------- 입력 처리 ----------
function onKeyGlobal(fn) {          // fn = 기능 이름(input.js의 KEYMAP)
  audioUnlock(app.audio);
  if (fn === 'mute') { app.audio.muted = !app.audio.muted; return true; }
  if (fn === 'debug') { app.debug = !app.debug; return true; }
  const ui = app.ui;
  if (ui === 'menu') {
    if (fn === 'confirm') { startFromMenu(); return true; }
  } else if (ui === 'pick') {
    if (fn === 'pause') { setUi('menu'); return true; }
  } else if (ui === 'playing') {
    if (fn === 'pause') { pauseRun(); return true; }
  } else if (ui === 'paused') {
    if (fn === 'pause') { resumeRun(); return true; }
    if (fn === 'restart') { restartSame(); return true; }
  } else if (ui === 'result') {
    if (fn === 'restart' || fn === 'confirm') { restartSame(); return true; }
    if (fn === 'pause') { setUi('menu'); return true; }
  }
  return false;
}
function pickCellAt(x, y) {
  if (!app.cam) return null;
  const w = screenToWorld(app.cam, x, y);
  return { cx: Math.floor(w.x), cy: Math.floor(w.y) };
}
function onMouseDownGlobal(button, x, y) {
  audioUnlock(app.audio);
  if (app.ui === 'pick') {
    if (button === 0) {
      const c = pickCellAt(x, y);
      if (c && isFloor(app.state.grid, c.cx, c.cy)) beginRun(c.cx, c.cy);
    }
    return true;
  }
  if (app.ui !== 'playing') return true;
  // HUD·미니맵 위 클릭은 전투 입력이 아니다.
  if (app.layout && pointInRects(app.layout.blockRects, x, y)) return true;
  return false;
}

// ---------- 연출(판정과 무관) ----------
function addHint(reason) {
  const isMode = reason.slice(0, 5) === 'mode:';          // 방식 전환 알림은 한 줄만 유지한다
  const text = isMode ? '공격 방식: ' + MODE_NAME[reason.slice(5)] : HINT_TEXT[reason];
  if (!text) return;
  const hints = app.fx.hints;
  if (isMode) for (let i = hints.length - 1; i >= 0; i--) if (hints[i].mode) hints.splice(i, 1);
  for (const h of hints) if (h.text === text) { h.age = 0; return; }
  hints.push({ text, age: 0, life: isMode ? 0.8 : 1.1, warn: !isMode, mode: isMode });
  if (hints.length > 3) hints.shift();
}
// 장식 조각. tri = 세모(처치 조각), dir = 날아가는 쪽으로 치우침
function burst(x, y, n, color, speed, size, life, delay, tri, dx, dy) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, s = speed * (0.35 + 0.65 * Math.random());
    app.fx.particles.push({ x, y, vx: Math.cos(a) * s + (dx || 0) * speed * 0.6, vy: Math.sin(a) * s + (dy || 0) * speed * 0.6, age: 0, life: life * (0.6 + 0.4 * Math.random()), size, color, delay: delay || 0,
      tri: !!tri, rot: a, vr: (Math.random() - 0.5) * 20 });
  }
  if (app.fx.particles.length > 400) app.fx.particles.splice(0, app.fx.particles.length - 400);
}
// 방향성 조각: 발판이 나아가던 쪽으로 좁게 튄다(닿은 순간 바로 나온다)
function spray(x, y, n, color, speed, size, life, dx, dy, spread) {
  const base = Math.atan2(dy, dx);
  for (let i = 0; i < n; i++) {
    const a = base + (Math.random() - 0.5) * spread, s = speed * (0.55 + 0.45 * Math.random());
    app.fx.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, age: 0, life: life * (0.6 + 0.4 * Math.random()), size, color, delay: 0, tri: false, rot: a, vr: 0 });
  }
}
// 처치 조각(p2-a3): 적의 모양을 부채꼴 n조각으로 나눈다. 정지 표현 동안(age < 0)은 제자리에서 금이 간 채 보이고, 그 뒤 맞은 방향으로 치우쳐 흩어진다.
function shatter(ev, r, n, stop) {
  const a0 = Math.random() * 6.283, list = app.fx.chunks;
  for (let i = 0; i < n; i++) {
    const a = a0 + i * 6.283 / n, am = a + 3.1416 / n, sp = 1.5 + Math.random() * 1.5;
    list.push({ x: ev.x, y: ev.y, a, da: 6.283 / n, r, type: ev.enemy, vx: Math.cos(am) * sp + ev.dx * 3.4, vy: Math.sin(am) * sp + ev.dy * 3.4, rot: 0, vr: (Math.random() - 0.5) * 10, age: -stop, life: 0.42 });
  }
  if (list.length > 90) list.splice(0, list.length - 90);
}
// 타격 연출(p2-a3, V5-19): 효과의 양보다 알아보기 쉬움. 닿은 프레임에 바로: 나아가던 쪽으로 퍼지는 굵은 충격 모양, 충격음, 튀는 조각, 박힌 발판의 잔상, 피해 숫자.
// 살아남은 적은 제 색과 윤곽을 유지한 채 맞은 쪽이 밝게 빛나고 찌그러졌다 돌아온다. 처치된 적은 제 색의 큰 조각으로 금이 갔다가 맞은 방향으로 부서진다.
// 모두 표시 전용이며 판정 위치·크기·시뮬레이션 시계는 그대로다.
function onSimEvents(events) {
  const fx = app.fx, A = app.audio, c = app.cfg;
  const stopOf = (ms) => Math.min(80, Math.max(0, ms)) / 1000;      // 정지 표현은 0~80ms 범위
  let lastStop = 0;                 // 방금 처리한 명중의 정지 표현 길이(일반 발판은 그만큼 박혀 있다가 깨진다)
  for (const ev of events) {
    switch (ev.type) {
      case 'fire': sfxThrow(A, ev.mode); break;
      case 'hit': case 'kill': {
        const kill = ev.type === 'kill', multi = kill && ev.chain >= 2, heavy = ev.enemy === 'heavy', col = ENEMY_COLOR[ev.enemy];
        const stop = stopOf(kill ? (multi ? c.hitStopMultiMs : c.hitStopMs) : c.hitStopHitMs);
        lastStop = stop;
        const r = heavy ? c.heavyRadius : (ev.enemy === 'fast' ? c.fastRadius : c.enemyRadius);
        // 닿은 자리: 발판 위치에서 적 쪽으로 발판 반경만큼(발판과 적의 겉이 만나는 곳). 적 중심보다 멀어지지 않게 한다
        const ox = ev.x - ev.hx, oy = ev.y - ev.hy, od = Math.hypot(ox, oy), reach = Math.max(0, od - r);
        const ix = od > 1e-6 ? ev.hx + ox / od * reach : ev.x, iy = od > 1e-6 ? ev.hy + oy / od * reach : ev.y;
        if (kill) sfxKill(A, ev.chain); else if (heavy) sfxHitHeavy(A); else sfxHit(A);
        fx.shake = Math.max(fx.shake, kill ? 1 : (heavy ? 0.85 : 0.7));
        fx.sparks.push({ x: ix, y: iy, dx: ev.dx, dy: ev.dy, age: 0, life: kill ? 0.20 : 0.16, size: kill ? (multi ? 0.95 : 0.78) : (heavy ? 0.62 : 0.52), rgb: heavy && !kill ? '255,190,120' : '255,240,170' });
        if (ev.mode === 'normal') fx.ghosts.push({ x: ev.hx, y: ev.hy, age: 0, life: stop, mode: ev.mode, rot: 0.5 });   // 일반 발판은 닿은 자리에 박혀 멈춘다(회전·관통은 계속 나아가므로 잔상을 남기지 않는다)
        spray(ix, iy, kill ? 6 : 5, heavy && !kill ? '#d9c2a8' : '#fff3c4', kill ? 9 : 7.5, 0.085, 0.20, ev.dx, ev.dy, heavy && !kill ? 2.4 : 1.1);
        if (app.dmgNumOn) {          // 피해 숫자: 이 공격이 준 피해(남은 HP를 넘는 부분도 포함한 값). 같은 자리에 잇달아 뜨면 위로 쌓는다
          let ty = ev.y - r;       // 가까이 뜬 다른 숫자(다른 적의 것 포함)와 겹치면 한 줄씩 위로 올린다
          for (let n = 0; n < 4 && fx.texts.some((t) => t.dmg && t.age < 0.3 && Math.abs(t.x - ev.x) < 0.62 && Math.abs(t.y - ty) < 0.30); n++) ty -= 0.32;
          fx.texts.push({ x: ev.x, y: ty, text: String(ev.dmg), age: 0, life: 0.45, dmg: true, kill });
          if (fx.texts.length > 24) fx.texts.shift();
        }
        if (!kill) {
          fx.recoil.set(ev.id, { dx: ev.dx, dy: ev.dy, age: 0, life: 0.18, amp: heavy ? 0.14 : 0.30, side: Math.atan2(-oy, -ox) });   // side = 적에게서 본 발판 쪽
          fx.rings.push({ x: ix, y: iy, age: 0, life: 0.16, r0: 0.10, r1: heavy ? 0.75 : 0.55, rgb: heavy ? '255,200,150' : '255,235,215' });
          break;
        }
        fx.recoil.delete(ev.id);
        shatter(ev, r, heavy ? 6 : 5, stop);                                                   // 죽은 적은 제 색의 큰 조각으로 멈췄다가 부서진다
        fx.rings.push({ x: ev.x, y: ev.y, age: -stop, life: 0.22, r0: r, r1: r + (multi ? 1.0 : 0.7), rgb: '255,200,170' });
        burst(ev.x, ev.y, 5, col[1], 4.0, r * 0.26, 0.34, stop, true, ev.dx, ev.dy);
        if (multi) {                // 한 장으로 둘 이상: 금색 고리와 "×N"
          fx.rings.push({ x: ev.x, y: ev.y, age: -stop, life: 0.30, r0: r, r1: r + 1.5, rgb: '255,227,107' });
          fx.texts.push({ x: ev.x, y: ev.y, text: '×' + ev.chain, age: 0, life: 0.8 });
        }
        break;
      }
      case 'break': {                   // 발판은 비행이 끝난 자리에서 한 번 깨지고, 그 조각이 파편 더미가 놓일 자리로 흩어진다(표시 전용. 더미는 이미 그 칸에 있다)
        const delay = ev.mode === 'normal' && ev.hit ? lastStop : 0, fly = 0.20, g = app.state.grid, used = new Map();
        for (const sp of ev.spots) {
          const i = sp.cy * g.w + sp.cx;
          let base = 0;
          if (sp.fate === 'pile') {
            const later = ev.spots.filter((q) => q.fate === 'pile' && q.cx === sp.cx && q.cy === sp.cy).reduce((a, q) => a + q.n, 0);
            base = Math.max(0, app.state.piles[i] - later) + (used.get(i) || 0);   // 이번에 생기기 전의 더미 크기 + 이번에 먼저 놓인 수
            used.set(i, (used.get(i) || 0) + sp.n);
            fx.landing.push({ i, n: sp.n, left: delay + fly });
          }
          for (let j = 0; j < sp.n; j++) {
            const to = sp.fate === 'pile' ? pileSlot(sp.cx, sp.cy, base + j) : { x: sp.x + (j - 1) * 0.10, y: sp.y + (j % 2) * 0.08 };
            fx.chips.push({ x0: ev.x, y0: ev.y, x1: to.x, y1: to.y, age: -delay, life: fly, fate: sp.fate, rot: j * 1.3 });
          }
        }
        lastStop = 0;
        break;
      }
      case 'absorb': {                  // 주운 파편이 플레이어에게 빨려 온다(표시 전용. 지갑에는 이미 들어왔다)
        const g = app.state.grid, i = ev.cy * g.w + ev.cx;
        let wait = 0;
        for (const ld of fx.landing) if (ld.i === i) wait = Math.max(wait, ld.left);
        for (let j = 0; j < Math.min(9, ev.n); j++) {
          const from = pileSlot(ev.cx, ev.cy, j);
          fx.chips.push({ x0: from.x, y0: from.y, toPlayer: true, age: -wait - j * 0.012, life: 0.16, fate: 'take', rot: j * 1.3 });
        }
        break;
      }
      case 'craft':                     // 예비 발판 1장 완성
        sfxSwitch(A); fx.craftFlash = 1; addHint('crafted');
        if (!fx.reserveHintShown) { fx.reserveHintShown = true; fx.reserveHint = 4.0; }   // 처음 만들었을 때 한 번: Q와 F 안내
        break;
      case 'reserveLoad': sfxHarvest(A); break;
      case 'pileLost': addHint('pileLost'); break;
      case 'capBlocked': addHint('capBlocked'); break;
      case 'harvestDone':
        sfxHarvest(A);
        if (!fx.holdHintShown) { fx.holdHintShown = true; fx.holdHint = 3.2; }        // 발판을 처음 들었을 때 한 번
        break;
      case 'place': sfxPlace(A); burst(ev.cx + 0.5, ev.cy + 0.5, 6, '#42C77A', 2.2, 0.08, 0.25, 0); break;
      case 'hurt': sfxHurt(A); fx.hurtFlash = 1; fx.shake = Math.max(fx.shake, 0.8); break;
      case 'fall': sfxFall(A); fx.shake = 1; break;
      case 'modeSwitch': sfxSwitch(A); addHint('mode:' + ev.mode); break;
      case 'harvestFail': case 'harvestCancel': case 'placeFail': case 'hint': addHint(ev.reason); break;
      case 'over': if (ev.reason !== 'time') fx.deathFade = 1; break;
      default: break;
    }
  }
}
// 회전 발판이 지나온 길을 기억한다(표시 전용). 발판이 끝난 뒤에도 꼬리가 잠깐 남았다 사라진다.
function trackTrails(st) {
  const fx = app.fx;
  for (const tr of fx.trails.values()) tr.live = false;
  for (const q of st.projectiles) {
    if (!q.orbit) continue;
    let tr = fx.trails.get(q.tileId);
    if (!tr) { tr = { pts: [], life: 0.11, live: true }; fx.trails.set(q.tileId, tr); }     // 짧은 호(한 바퀴 0.35초의 3분의 1쯤)
    tr.live = true; tr.pts.push({ x: q.x, y: q.y, age: 0 });
  }
}
function updateFx(dt) {
  const fx = app.fx;
  for (let i = fx.particles.length - 1; i >= 0; i--) {
    const q = fx.particles[i];
    if (q.delay > 0) { q.delay -= dt; continue; }
    q.age += dt; q.x += q.vx * dt; q.y += q.vy * dt; q.vx *= 0.92; q.vy *= 0.92;
    if (q.age >= q.life) fx.particles.splice(i, 1);
  }
  for (const list of [fx.hints, fx.ghosts, fx.rings, fx.texts, fx.sparks, fx.chips]) {
    for (let i = list.length - 1; i >= 0; i--) { list[i].age += dt; if (list[i].age >= list[i].life) list.splice(i, 1); }
  }
  for (const [id, rc] of fx.recoil) { rc.age += dt; if (rc.age >= rc.life) fx.recoil.delete(id); }
  for (let i = fx.chunks.length - 1; i >= 0; i--) {
    const ch = fx.chunks[i];
    ch.age += dt;
    if (ch.age > 0) { ch.x += ch.vx * dt; ch.y += ch.vy * dt; ch.rot += ch.vr * dt; ch.vx *= 0.93; ch.vy *= 0.93; }
    if (ch.age >= ch.life) fx.chunks.splice(i, 1);
  }
  for (const [id, tr] of fx.trails) {
    for (const q of tr.pts) q.age += dt;
    while (tr.pts.length && tr.pts[0].age >= tr.life) tr.pts.shift();
    if (!tr.live && tr.pts.length === 0) fx.trails.delete(id);
  }
  fx.hurtFlash = Math.max(0, fx.hurtFlash - dt / 0.35);
  fx.shake = Math.max(0, fx.shake - dt / 0.12);
  fx.holdHint = Math.max(0, fx.holdHint - dt); fx.reserveHint = Math.max(0, fx.reserveHint - dt); fx.craftFlash = Math.max(0, fx.craftFlash - dt / 0.6);
  for (let i = fx.landing.length - 1; i >= 0; i--) { fx.landing[i].left -= dt; if (fx.landing[i].left <= 0) fx.landing.splice(i, 1); }
  if (fx.deathFade > 0) fx.deathFade = Math.max(0, fx.deathFade - dt / 0.5);
}

// ---------- 틱 진행 ----------
function cursorWorld() {
  const I = app.input;
  if (!I.hasMouse || !app.cam) return { x: NaN, y: NaN };
  return screenToWorld(app.cam, I.mx, I.my);   // 마지막으로 그린 화면 기준(보이는 것과 클릭 지점 일치)
}
function advance(frameDt) {
  const st = app.state, I = app.input;
  if (app.cam) { st.stats.cursorTravelCells += I.travel / app.cam.scale; }
  I.travel = 0;
  const n = consumeFrame(app.loop, frameDt);
  for (let i = 0; i < n; i++) {
    const raw = inputPoll(I), w = cursorWorld();
    const events = step(st, { mx: raw.mx, my: raw.my, cx: w.x, cy: w.y, e: raw.e, q: raw.q, f: raw.f, lmb: raw.lmb, rmb: raw.rmb, uiBlock: false, slot: raw.slot, wheel: raw.wheel });
    onSimEvents(events);
    trackTrails(st);
    if (st.tick % 30 === 0 || st.over) {
      const v = checkInvariants(st);
      if (v.length) {
        for (const s of v) if (app.invariantViolations.length < 20) app.invariantViolations.push('t' + st.tick + ' ' + s);
        if (window.console) console.error('[LAST FLOOR] invariant violated', v);
      }
    }
    if (st.over) {
      inputClear(I);
      app.endAt = app.animT + (st.overReason === 'time' ? 0.5 : 1.0);
      app.ui = 'ending'; I.enabled = false;
      break;
    }
  }
}

// ---------- 그리기 ----------
function debugLines() {
  const st = app.state, p = st.player, h = st.hand, c = app.cfg, f = app.frames;
  const cnt = { FLOOR: 0, HELD: 0, IN_FLIGHT: 0, RESERVE: 0, SPENT: 0 }, sh = st.stats.shards;
  for (const t of st.tiles) cnt[t.state]++;
  const inv = checkInvariants(st);
  return [
    BUILD_ID + ' · tick ' + st.tick + ' · t ' + st.time.toFixed(2) + 's · ' + app.ui,
    'frame avg ' + (f.n ? (1000 * f.sum / f.n).toFixed(1) : '-') + 'ms · max ' + (1000 * f.max).toFixed(0) + 'ms · >20ms ' + (f.n ? (100 * f.over20 / f.n).toFixed(1) : '0') + '%',
    'player (' + p.x.toFixed(2) + ', ' + p.y.toFixed(2) + ') v ' + Math.hypot(p.vx, p.vy).toFixed(2) + ' · safe (' + p.lastSafeCx + ',' + p.lastSafeCy + ') · ' + p.status + (p.danger ? ' · DANGER' : ''),
    'mode ' + st.mode + ' · hand ' + h.state + (h.tileId >= 0 ? ' #' + h.tileId : '') + ' · fire ready ' + Math.max(0, st.fireReadyAt - st.time).toFixed(2) + 's',
    'cursor (' + st.cursorX.toFixed(2) + ', ' + st.cursorY.toFixed(2) + ') cell (' + Math.floor(st.cursorX) + ',' + Math.floor(st.cursorY) + ')',
    'enemies ' + st.enemies.length + '/' + c.enemyCap + ' · proj ' + st.projectiles.length + ' · spawn ' + st.spawnIdx + '/' + st.schedule.length,
    'tiles FLOOR ' + cnt.FLOOR + ' + HELD ' + cnt.HELD + ' + FLIGHT ' + cnt.IN_FLIGHT + ' + RESERVE ' + cnt.RESERVE + ' + SPENT ' + cnt.SPENT + ' = ' + st.initialTiles + ' + crafted ' + sh.crafted + ' · ' + (inv.length ? 'VIOLATION ' + inv[0] : 'invariants OK'),
    'shards made ' + sh.made + ' = lost ' + (sh.lostHole + sh.lostOut + sh.lostHarvest) + ' + crafted ' + sh.craftSpent + ' + wallet ' + st.wallet + ' + ground ' + groundShards(st) + ' · cap blocks ' + sh.capBlocks,
    'speed ' + c.playerSpeed + ' · enemy ' + c.enemySpeedPct + '% · reach ' + c.harvestRange + ' · harvest ' + c.harvestTime + 's · fire ' + c.fireInterval + 's · proj ' + c.projSpeed + ' · grace ' + c.fallGrace + 's',
  ];
}
function renderFrame() {
  const st = app.state, c = ctx2d;
  c.setTransform(app.dpr, 0, 0, app.dpr, 0, 0);
  if (!st) { c.fillStyle = '#05070b'; c.fillRect(0, 0, app.vw, app.vh); return; }
  const p = st.player;
  const alpha = app.ui === 'playing' ? loopAlpha(app.loop) : 1;
  const ix = p.px + (p.x - p.px) * alpha, iy = p.py + (p.y - p.py) * alpha;
  const u = app.vh / 1080, amp = app.shakeOn ? app.cfg.shakePx * u * app.fx.shake : 0;
  const sx = amp > 0 ? (Math.random() * 2 - 1) * amp : 0, sy = amp > 0 ? (Math.random() * 2 - 1) * amp : 0;
  const cam = makeCamera(app.ui === 'pick' ? 'overview' : 'follow', app.vw, app.vh, ix, iy, app.cfg, sx, sy);
  app.cam = cam;
  drawWorld(c, st, cam, alpha, app.fx, app.animT);
  if (app.ui === 'pick') drawStartPick(c, st, cam, app.hover, app.animT);
  else drawHud(c, st, cam, app.layout, app.fx, app.animT, { floor: floorCount(st), muted: app.audio.muted, shakeOn: app.shakeOn, holdHint: app.fx.holdHint, reserveHint: app.fx.reserveHint, craftFlash: app.fx.craftFlash, debugLines: app.debug ? debugLines() : null });
}
function appFrame(ts) {
  window.requestAnimationFrame(appFrame);
  const now = ts / 1000;
  const dt = app.lastT == null ? 0 : Math.min(0.25, Math.max(0, now - app.lastT));
  app.lastT = now;
  if (app.ui === 'playing') {
    if (dt > 0) { const f = app.frames; f.n++; f.sum += dt; if (dt > f.max) f.max = dt; if (dt > 0.020) f.over20++; if (dt > 0.034) f.over34++; }
    advance(dt);
  }
  if (app.ui === 'pick' && app.input.hasMouse) {
    const cell = pickCellAt(app.input.mx, app.input.my);
    app.hover = cell;
    if (cell && isFloor(app.state.grid, cell.cx, cell.cy)) {
      const pl = app.state.player;
      pl.x = pl.px = cell.cx + 0.5; pl.y = pl.py = cell.cy + 0.5;
    }
  }
  if (app.ui !== 'paused' && app.ui !== 'menu' && app.ui !== 'result') { app.animT += dt; updateFx(dt); }
  if (app.ui === 'ending' && app.animT >= app.endAt) showResult();
  renderFrame();
}

// ---------- 시작 ----------
function readParams() {
  const out = {};
  const q = window.location.search.replace(/^\?/, '');
  if (!q) return out;
  for (const part of q.split('&')) {
    const k = part.split('=')[0], v = decodeURIComponent(part.split('=').slice(1).join('='));
    if (k) out[k] = v;
  }
  return out;
}
function applyParams(pm) {
  const s = app.sel;
  if (pm.mode === 'slice' || pm.mode === 'practice') s.mode = pm.mode;
  if (pm.holeSlow === '1') s.holeSlow = '1';
  if (pm.terrain === '1') s.terrain = true;          // 자체 QA 전용(메뉴에 없음)
  if (pm.shake === '0') app.shakeOn = false;
  if (pm.dmgnum === '0') app.dmgNumOn = false;
  if (pm.start === 'pick') s.start = 'pick';
  if (pm.debug === '1') app.debug = true;
  if (pm.mute === '1') app.audio.muted = true;
  // 시험용 수치 변경(자체 QA 전용). 적용되면 결과 요약에 표시된다.
  if (pm.cfg) {
    for (const item of pm.cfg.split(',')) {
      const k = item.split(':')[0], v = Number(item.split(':')[1]);
      if (k in DEFAULT_CONFIG && typeof DEFAULT_CONFIG[k] === 'number' && isFinite(v)) app.cfgOverrides[k] = v;
    }
  }
}
function boot() {
  canvasEl = document.getElementById('cv');
  ctx2d = canvasEl.getContext('2d');
  for (const id of ['menu', 'pause', 'result', 'btnStart', 'btnResume', 'btnPauseRestart', 'btnPauseEnd', 'btnPauseMenu',
    'btnCopy', 'btnAgain', 'btnMenu', 'resultTitle', 'resultSub', 'summary', 'copyMsg', 'holeSlowRow', 'buildTag', 'chkShake', 'chkDmg']) dom[id] = document.getElementById(id);
  dom.buildTag.textContent = 'P2-B 빌드 · ' + BUILD_ID;
  app.input = createInput(canvasEl, { onKey: onKeyGlobal, onMouseDown: onMouseDownGlobal, onBlur: pauseRun });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pauseRun(); });
  window.addEventListener('resize', resizeStage);
  const pm = readParams();
  applyParams(pm);
  resizeStage();
  wireMenu();
  refreshMenu();
  setUi('menu');
  // 자체 QA 전용: 메뉴를 건너뛰고 바로 시작한다. sx, sy로 시작 칸을 줄 수 있다(맵 구석 화면 확인용).
  if (pm.auto === '1') beginRun(pm.sx == null ? null : Number(pm.sx), pm.sy == null ? null : Number(pm.sy));
  window.__LF = {
    buildId: BUILD_ID, app,
    toClient(wx, wy) {            // 월드 좌표 → 창 좌표(자동 시험에서 실제 마우스 이벤트를 보낼 위치)
      const r = canvasEl.getBoundingClientRect(), s = worldToScreen(app.cam, wx, wy);
      return { x: r.left + s.x, y: r.top + s.y };
    },
    // 자체 QA 전용: 화면 확인용 장면을 만들 때 적 하나를 지정한 자리에 둔다. 게임 화면에서는 쓸 수 없다.
    spawn(type, x, y) { const e = makeEnemy(app.state, type, x, y, 0, true); app.state.enemies.push(e); return e.id; },
    // 자체 QA 전용: 효과음 하나를 소리 없이 계산해 크기(최댓값, 처음 0.25초의 평균 크기)를 잰다. 귀로 듣는 확인을 대신하지 않는다.
    measureSfx,
    // 자체 QA 전용(시연 장면의 시작 상태): 칸을 처음부터 구멍이었던 것처럼 만든다. 서 있는 칸에는 쓰지 않는다.
    carve(cx, cy) {
      const st = app.state, g = st.grid, i = cy * g.w + cx, id = g.tile[i];
      if (id < 0 || st.piles[i] > 0) return false;
      g.tile[i] = -1; g.holeSince[i] = -1; st.tiles[id].state = 'SPENT'; st.carved = (st.carved || 0) + 1;
      return true;
    },
    // 자체 QA 전용: 맵 구석의 발판 하나를 예비 발판으로 옮긴다(새로 만들지 않으므로 두 장부가 그대로 맞는다). 탈출 시연의 시작 상태용.
    stock(cx, cy) {
      const st = app.state, g = st.grid, i = cy * g.w + cx, id = g.tile[i];
      if (id < 0 || st.piles[i] > 0 || st.reserve.length >= st.cfg.reserveCap) return false;
      g.tile[i] = -1; g.holeSince[i] = -1; st.tiles[id].state = 'RESERVE'; st.tiles[id].cx = -1; st.tiles[id].cy = -1; st.reserve.push(id);
      return true;
    },
  };
  window.requestAnimationFrame(appFrame);
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
