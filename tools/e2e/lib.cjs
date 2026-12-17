// 헤드리스 브라우저 실행 도우미. 여기서 보내는 입력은 모두 자동 입력이다(사람 플레이 아님).
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const ROOT = path.join(__dirname, '..', '..');
const DIST = 'file://' + path.join(ROOT, 'dist', 'index.html');
const OUT = process.env.LF_EVIDENCE || path.join(ROOT, 'evidence');

async function open(opts) {
  const o = Object.assign({ width: 1280, height: 720, query: '', video: null, scale: 1, init: null, clock: false, html: null }, opts || {});
  const browser = await chromium.launch();
  const ctxOpts = { viewport: { width: o.width, height: o.height }, deviceScaleFactor: o.scale };
  if (o.video) ctxOpts.recordVideo = { dir: o.video, size: { width: o.width, height: o.height } };
  const context = await browser.newContext(ctxOpts);
  const blocked = [];
  // 인터넷 차단: 로컬 파일 외의 모든 요청을 막고 기록한다.
  await context.route('**/*', (route) => {
    const url = route.request().url();
    if (url.startsWith('file:')) return route.continue();
    blocked.push(url); return route.abort();
  });
  if (o.init) await context.addInitScript(o.init);
  const page = await context.newPage();
  const errors = [];
  page.on('console', (m) => {
    if (m.type() !== 'error' && m.type() !== 'warning') return;
    // 시험 도구가 화면 색을 읽을 때(getImageData) 브라우저가 내는 안내는 게임 코드와 무관하므로 제외한다.
    if (m.text().indexOf('willReadFrequently') >= 0) return;
    errors.push(m.type() + ': ' + m.text());
  });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  // clock: 브라우저 시계를 시험이 직접 넘긴다(한 프레임씩 화면을 확인하는 용도). adv()로만 시간이 흐른다.
  if (o.clock) await page.clock.install({ time: 0 });
  // html: 다른 빌드 파일(비교용으로 보존한 이전 빌드)을 열 때만 준다
  await page.goto((o.html ? 'file://' + path.resolve(o.html) : DIST) + (o.query ? '?' + o.query : ''));
  await page.waitForFunction(() => !!window.__LF);
  if (o.clock) await page.clock.pauseAt(5000);      // 여기서부터 시간은 adv()로만 흐른다
  return { browser, context, page, errors, blocked };
}
const S = (page, fn, arg) => page.evaluate(fn, arg);
// 게임 상태 읽기(읽기 전용)
function snap(page) {
  return page.evaluate(() => {
    const a = window.__LF.app, st = a.state;
    if (!st) return { ui: a.ui };
    let floor = 0; for (const t of st.tiles) if (t.state === 'FLOOR') floor++;
    return {
      ui: a.ui, tick: st.tick, time: st.time, over: st.over, overReason: st.overReason,
      player: { x: st.player.x, y: st.player.y, hp: st.player.hp, status: st.player.status, danger: st.player.danger, moveLock: st.player.moveLock },
      hand: st.hand.state, handCell: [st.hand.cx, st.hand.cy], floor, initial: st.initialTiles,
      enemies: st.enemies.map((e) => ({ id: e.id, x: e.x, y: e.y, entered: e.entered, type: e.type, hp: e.hp })),
      mode: st.mode, owned: Object.assign({}, st.owned), hints: a.fx.hints.map((h) => h.text), shakeOn: a.shakeOn,
      audio: { calls: Object.assign({}, a.audio.calls), played: a.audio.played },
      proj: st.projectiles.length, stats: JSON.parse(JSON.stringify(st.stats)),
      preset: { mode: st.preset.mode, holeSlow: st.preset.holeSlow, terrain: st.preset.terrain }, reserve: st.reserve.length, wallet: st.wallet, cursor: [st.cursorX, st.cursorY], candidate: st.candidate, violations: a.invariantViolations.slice(),
      cam: a.cam ? { scale: a.cam.scale, ox: a.cam.ox, oy: a.cam.oy } : null, muted: a.audio.muted, debug: a.debug,
    };
  });
}
async function toClient(page, wx, wy) { return page.evaluate(([x, y]) => window.__LF.toClient(x, y), [wx, wy]); }
async function moveTo(page, wx, wy) { const c = await toClient(page, wx, wy); await page.mouse.move(c.x, c.y); return c; }
async function waitTicks(page, n) {
  const t0 = await page.evaluate(() => window.__LF.app.state.tick);
  await page.waitForFunction(([a, b]) => window.__LF.app.state.tick >= a + b || window.__LF.app.state.over, [t0, n], { timeout: 60000 });
}
// 시계를 직접 넘기는 페이지에서 프레임 n개(프레임당 16ms)를 진행한다.
async function adv(page, n) { for (let i = 0; i < n; i++) await page.clock.runFor(16); }
async function waitUi(page, ui, timeout) { await page.waitForFunction((u) => window.__LF.app.ui === u, ui, { timeout: timeout || 30000 }); }
function ensureDir(d) { fs.mkdirSync(d, { recursive: true }); return d; }
function makeChecker(name) {
  const res = { name, checks: [], failed: 0 };
  res.ok = (cond, label, detail) => {
    res.checks.push({ pass: !!cond, label, detail: detail === undefined ? '' : String(detail) });
    if (!cond) res.failed++;
    console.log((cond ? '  PASS ' : '  FAIL ') + label + (detail === undefined ? '' : '  [' + detail + ']'));
  };
  return res;
}
module.exports = { open, snap, toClient, moveTo, waitTicks, waitUi, adv, ensureDir, makeChecker, OUT, ROOT, S };
