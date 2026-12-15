// 화면 상태(설정 → 시작 위치 선택 → 플레이 → 정지 → 결과)와 프레임 루프.
// 게임 규칙은 sim/에만 있고, 여기서는 입력을 틱에 전달하고 결과를 그린다.
import { BUILD_ID, DEFAULT_CONFIG, makeConfig, makePreset } from './config.js';
import { createState } from './sim/state.js';
import { step, cancelPending } from './sim/step.js';
import { checkInvariants, floorCount, buildSummary } from './sim/metrics.js';
import { isFloor } from './sim/grid.js';
import { makeLoop, consumeFrame, loopAlpha } from './loop.js';
import { makeCamera, screenToWorld, worldToScreen, hudLayout, pointInRects } from './render/camera.js';
import { drawWorld, drawHud, drawStartPick, HINT_TEXT } from './render/draw.js';
import { makeAudio, audioUnlock, sfxThrow, sfxHit, sfxFall } from './render/audio.js';
import { createInput, inputClear, inputPoll } from './input/input.js';

const RESULT_TITLE = { time: '90초 완주', hp: '패배 · HP 0', fall: '패배 · 추락', '': '중단' };
const OPTION_HELP = {
  mode: { practice: '적이 없습니다. 이동, 채취, 운반, 설치, 추락을 익히는 용도입니다.', slice: '문 4곳에서 적이 정해진 일정으로 나옵니다. 90초를 버티면 완주입니다.' },
  input: {
    A: 'E로 커서 칸을 채취하고 좌클릭으로 던집니다. (기획 원안)',
    C1: '좌클릭하면 흰 테두리로 강조된 칸을 자동으로 채취합니다. 한 번 더 좌클릭하면 던집니다.',
    C2: '좌클릭 한 번으로 강조된 칸을 채취해서 바로 던집니다. 들고 다니려면 E로 채취합니다.',
    B: '좌클릭으로 커서 칸을 채취하고 한 번 더 좌클릭해서 던집니다. (선택 비교)',
  },
  camera: { K1: '플레이어를 따라가며 16×9칸을 보여 줍니다.', K2: '플레이어를 따라가되 더 넓게 봅니다. 가로는 경기장 전체, 세로는 12칸입니다. (조정 1라운드에서 추가)', K3: '경기장 전체를 한 화면에 고정해서 보여 줍니다.' },
  fall: { F2: '떨어지면 최대 체력의 35%를 잃고 직전 위치로 돌아옵니다.', F1: '떨어지면 그 자리에서 런이 끝납니다. (기획 원안)' },
  start: { fixed: '맵 중앙 (9,9)에서 시작합니다. 비교 런은 이쪽을 권장합니다.', pick: '전체 맵을 보고 시작할 칸을 클릭합니다.' },
};

const app = {
  ui: 'menu',             // 'menu' | 'pick' | 'playing' | 'ending' | 'paused' | 'result'
  sel: { mode: 'practice', input: 'A', camera: 'K1', fall: 'F2', holeSlow: false, terrain: false, start: 'fixed' },
  cfgOverrides: {}, cfg: makeConfig(),
  state: null, cam: null, layout: null,
  loop: null, input: null, audio: makeAudio(),
  fx: { particles: [], hints: [], ghosts: [], hurtFlash: 0, deathFade: 0, shake: 0 },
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
  app.layout = hudLayout(app.vw, app.vh, app.cfg, app.state ? app.state.preset.camera : app.sel.camera);
}

// ---------- 런 시작·종료 ----------
function currentPresetObj(startCx, startCy) {
  const s = app.sel;
  return makePreset({
    mode: s.mode, input: s.input, camera: s.camera, fall: s.fall,
    holeSlow: !!s.holeSlow, terrain: !!s.terrain,
    startCx: startCx == null ? null : startCx, startCy: startCy == null ? null : startCy,
  });
}
function resetFx() {
  const fx = app.fx;
  fx.particles.length = 0; fx.hints.length = 0; fx.ghosts.length = 0;
  fx.hurtFlash = 0; fx.deathFade = 0; fx.shake = 0;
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
  return '화면 ' + app.vw + 'x' + app.vh + ' / 프레임 시간 평균 ' + (1000 * f.sum / f.n).toFixed(1) + 'ms, 최대 ' + (1000 * f.max).toFixed(0) +
    'ms, 20ms 초과 ' + (100 * f.over20 / f.n).toFixed(1) + '%, 34ms 초과 ' + (100 * f.over34 / f.n).toFixed(1) + '%';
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
  for (const c of dom.menu.querySelectorAll('input[type=checkbox]')) c.checked = !!app.sel[c.getAttribute('data-key')];
  const slice = app.sel.mode === 'slice';
  dom.holeSlowRow.classList.toggle('off', !slice);
}
function wireMenu() {
  dom.menu.addEventListener('click', (ev) => {
    const b = ev.target.closest ? ev.target.closest('button[data-val]') : null;
    if (!b) return;
    const key = b.parentNode.getAttribute('data-key');
    app.sel[key] = b.getAttribute('data-val');
    refreshMenu();
  });
  for (const c of dom.menu.querySelectorAll('input[type=checkbox]')) {
    c.addEventListener('change', () => { app.sel[c.getAttribute('data-key')] = c.checked; refreshMenu(); });
  }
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
function onKeyGlobal(code) {
  audioUnlock(app.audio);
  if (code === 'KeyM') { app.audio.muted = !app.audio.muted; return true; }
  if (code === 'Tab' || code === 'F1') { app.debug = !app.debug; return true; }
  const ui = app.ui;
  if (ui === 'menu') {
    if (code === 'Enter' || code === 'NumpadEnter') { startFromMenu(); return true; }
  } else if (ui === 'pick') {
    if (code === 'Escape') { setUi('menu'); return true; }
  } else if (ui === 'playing') {
    if (code === 'Escape' || code === 'KeyP') { pauseRun(); return true; }
  } else if (ui === 'paused') {
    if (code === 'Escape' || code === 'KeyP') { resumeRun(); return true; }
    if (code === 'KeyR') { restartSame(); return true; }
  } else if (ui === 'result') {
    if (code === 'KeyR' || code === 'Enter' || code === 'NumpadEnter') { restartSame(); return true; }
    if (code === 'Escape') { setUi('menu'); return true; }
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
  const text = HINT_TEXT[reason];
  if (!text) return;
  const hints = app.fx.hints;
  for (const h of hints) if (h.text === text) { h.age = 0; return; }
  hints.push({ text, age: 0, life: 1.1, warn: true });
  if (hints.length > 3) hints.shift();
}
function burst(x, y, n, color, speed, size, life, delay) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, s = speed * (0.35 + 0.65 * Math.random());
    app.fx.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, age: 0, life: life * (0.6 + 0.4 * Math.random()), size, color, delay: delay || 0 });
  }
  if (app.fx.particles.length > 400) app.fx.particles.splice(0, app.fx.particles.length - 400);
}
function onSimEvents(events) {
  const fx = app.fx, A = app.audio, stop = app.cfg.hitStopMs / 1000;
  for (const ev of events) {
    switch (ev.type) {
      case 'fire': sfxThrow(A); break;
      case 'hit': sfxHit(A, false); fx.shake = Math.max(fx.shake, 0.6); burst(ev.x, ev.y, 5, '#ffd9c9', 3.2, 0.10, 0.22, 0); break;
      case 'kill':
        sfxHit(A, true); fx.shake = 1;
        fx.ghosts.push({ x: ev.x, y: ev.y, age: 0, life: stop });          // 시각 전용 정지(히트 스톱)
        burst(ev.x, ev.y, 12, '#ff8a66', 4.6, 0.13, 0.36, stop);
        burst(ev.x, ev.y, 5, '#ffffff', 2.6, 0.08, 0.24, stop);
        break;
      case 'miss': burst(ev.x, ev.y, 4, '#a9c0d8', 2.0, 0.09, 0.22, 0); break;
      case 'place': burst(ev.cx + 0.5, ev.cy + 0.5, 6, '#42C77A', 2.2, 0.08, 0.25, 0); break;
      case 'hurt': fx.hurtFlash = 1; fx.shake = Math.max(fx.shake, 0.8); break;
      case 'fall': sfxFall(A); fx.shake = 1; break;
      case 'harvestFail': case 'harvestCancel': case 'placeFail': case 'hint': addHint(ev.reason); break;
      case 'over': if (ev.reason !== 'time') fx.deathFade = 1; break;
      default: break;
    }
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
  for (let i = fx.hints.length - 1; i >= 0; i--) { fx.hints[i].age += dt; if (fx.hints[i].age >= fx.hints[i].life) fx.hints.splice(i, 1); }
  for (let i = fx.ghosts.length - 1; i >= 0; i--) { fx.ghosts[i].age += dt; if (fx.ghosts[i].age >= fx.ghosts[i].life) fx.ghosts.splice(i, 1); }
  fx.hurtFlash = Math.max(0, fx.hurtFlash - dt / 0.35);
  fx.shake = Math.max(0, fx.shake - dt / 0.12);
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
    const events = step(st, { mx: raw.mx, my: raw.my, cx: w.x, cy: w.y, e: raw.e, lmb: raw.lmb, rmb: raw.rmb, uiBlock: false });
    onSimEvents(events);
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
  const cnt = { FLOOR: 0, HELD: 0, IN_FLIGHT: 0, SPENT: 0 };
  for (const t of st.tiles) cnt[t.state]++;
  const inv = checkInvariants(st);
  return [
    BUILD_ID + ' · tick ' + st.tick + ' · t ' + st.time.toFixed(2) + 's · ' + app.ui,
    'frame avg ' + (f.n ? (1000 * f.sum / f.n).toFixed(1) : '-') + 'ms · max ' + (1000 * f.max).toFixed(0) + 'ms · >20ms ' + (f.n ? (100 * f.over20 / f.n).toFixed(1) : '0') + '%',
    'player (' + p.x.toFixed(2) + ', ' + p.y.toFixed(2) + ') v ' + Math.hypot(p.vx, p.vy).toFixed(2) + ' · safe (' + p.lastSafeCx + ',' + p.lastSafeCy + ') · ' + p.status + (p.danger ? ' · DANGER' : ''),
    'hand ' + h.state + (h.tileId >= 0 ? ' #' + h.tileId : '') + ' · fire ready ' + Math.max(0, st.fireReadyAt - st.time).toFixed(2) + 's',
    'cursor (' + st.cursorX.toFixed(2) + ', ' + st.cursorY.toFixed(2) + ') cell (' + Math.floor(st.cursorX) + ',' + Math.floor(st.cursorY) + ')',
    'enemies ' + st.enemies.length + '/' + c.enemyCap + ' · proj ' + st.projectiles.length + ' · spawn ' + st.spawnIdx + '/' + st.schedule.length,
    'tiles FLOOR ' + cnt.FLOOR + ' + HELD ' + cnt.HELD + ' + FLIGHT ' + cnt.IN_FLIGHT + ' + SPENT ' + cnt.SPENT + ' = ' + st.initialTiles + ' · ' + (inv.length ? 'VIOLATION ' + inv[0] : 'invariants OK'),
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
  const u = app.vh / 1080, amp = app.cfg.shakePx * u * app.fx.shake;
  const sx = amp > 0 ? (Math.random() * 2 - 1) * amp : 0, sy = amp > 0 ? (Math.random() * 2 - 1) * amp : 0;
  const mode = app.ui === 'pick' ? 'K3' : st.preset.camera;
  const cam = makeCamera(mode, app.vw, app.vh, ix, iy, app.cfg, sx, sy);
  app.cam = cam;
  drawWorld(c, st, cam, alpha, app.fx, app.animT);
  if (app.ui === 'pick') drawStartPick(c, st, cam, app.hover, app.animT);
  else drawHud(c, st, cam, app.layout, app.fx, app.animT, { floor: floorCount(st), muted: app.audio.muted, debugLines: app.debug ? debugLines() : null });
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
  if (['A', 'B', 'C1', 'C2'].indexOf(pm.input) >= 0) s.input = pm.input;
  if (pm.camera === 'K1' || pm.camera === 'K2' || pm.camera === 'K3') s.camera = pm.camera;
  if (pm.fall === 'F1' || pm.fall === 'F2') s.fall = pm.fall;
  if (pm.holeSlow === '1') s.holeSlow = true;
  if (pm.terrain === '1') s.terrain = true;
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
    'btnCopy', 'btnAgain', 'btnMenu', 'resultTitle', 'resultSub', 'summary', 'copyMsg', 'holeSlowRow', 'buildTag']) dom[id] = document.getElementById(id);
  dom.buildTag.textContent = 'P1 프로토타입 · ' + BUILD_ID;
  app.input = createInput(canvasEl, { onKey: onKeyGlobal, onMouseDown: onMouseDownGlobal, onBlur: pauseRun });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pauseRun(); });
  window.addEventListener('resize', resizeStage);
  const pm = readParams();
  applyParams(pm);
  resizeStage();
  wireMenu();
  refreshMenu();
  setUi('menu');
  if (pm.auto === '1') beginRun(null, null);
  window.__LF = {
    buildId: BUILD_ID, app,
    toClient(wx, wy) {            // 월드 좌표 → 창 좌표(자동 시험에서 실제 마우스 이벤트를 보낼 위치)
      const r = canvasEl.getBoundingClientRect(), s = worldToScreen(app.cam, wx, wy);
      return { x: r.left + s.x, y: r.top + s.y };
    },
  };
  window.requestAnimationFrame(appFrame);
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
