// 통합 자체 QA 시나리오. 빌드된 dist/index.html을 헤드리스 Chromium으로 열고
// 실제 키보드·마우스 이벤트를 보낸다. 모든 입력은 자동 입력이며 사람 플레이가 아니다.
// 사용: node tools/e2e/run.cjs <시나리오|all>   결과: evidence/
const L = require('./lib.cjs');
const path = require('path');
const fs = require('fs');

const SHOTS = L.ensureDir(path.join(L.OUT, 'screenshots'));
const VIDEOS = L.ensureDir(path.join(L.OUT, 'videos'));
const RESULTS = L.ensureDir(path.join(L.OUT, 'results'));
const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, name + '.png') });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function press(page, code) { await page.keyboard.press(code); }
async function hold(page, codes, ticks) {
  for (const c of codes) await page.keyboard.down(c);
  await L.waitTicks(page, ticks);
  for (const c of codes) await page.keyboard.up(c);
}
async function clickWorld(page, wx, wy, button) {
  const c = await L.moveTo(page, wx, wy);
  await L.waitTicks(page, 2);
  await page.mouse.down({ button: button || 'left' }); await page.mouse.up({ button: button || 'left' });
  return c;
}
async function harvestE(page, cx, cy) {
  await L.moveTo(page, cx + 0.5, cy + 0.5);
  await L.waitTicks(page, 2);
  await press(page, 'KeyE');
  await L.waitTicks(page, 14);
}
// 캔버스의 한 점 색(CSS px 기준)
function pixel(page, x, y) {
  return page.evaluate(([px, py]) => {
    const a = window.__LF.app, c = document.getElementById('cv');
    const d = c.getContext('2d').getImageData(Math.round(px * a.dpr), Math.round(py * a.dpr), 1, 1).data;
    return [d[0], d[1], d[2]];
  }, [x, y]);
}
async function pixelWorld(page, wx, wy) {
  const s = await page.evaluate(([x, y]) => { const c = window.__LF.app.cam; return { x: x * c.scale + c.ox, y: y * c.scale + c.oy }; }, [wx, wy]);
  return pixel(page, s.x, s.y);
}
const isDark = (c) => c[0] + c[1] + c[2] < 90;
// 칸이 화면에서 구멍으로 보이는가. 설치 미리보기가 색을 덮지 않도록 커서를 옆 칸으로 옮긴 뒤 읽는다.
async function holeShown(page, cx, cy) {
  await L.moveTo(page, cx + 1.5, cy + 1.5); await L.waitTicks(page, 20);   // 구멍이 생길 때의 짧은 번쩍임(0.25초)이 끝난 뒤
  return isDark(await pixelWorld(page, cx + 0.5, cy + 0.8));
}
const isFloorColor = (c) => c[2] > 70 && c[2] > c[0] && c[0] + c[1] + c[2] > 140 && c[0] + c[1] + c[2] < 420;
const isGreen = (c) => c[1] > 150 && c[0] < 130 && c[2] < 170;
const isRed = (c) => c[0] > 150 && c[1] < 130 && c[2] < 130;
function finish(s, C) {
  C.ok(s.errors.length === 0, '콘솔 오류·경고 0', s.errors.slice(0, 3).join(' | '));
  C.ok(s.blocked.length === 0, '외부 네트워크 요청 0', s.blocked.slice(0, 3).join(' | '));
  fs.writeFileSync(path.join(RESULTS, C.name + '.json'), JSON.stringify(C, null, 1));
  return C;
}
const Q = (o) => Object.keys(o).map((k) => k + '=' + o[k]).join('&');

// ------------------------------------------------------------------
// 1. 기본 조작: 이동, 채취, 운반, 설치, 실패 사유, HUD 클릭, 정지, 포커스 이탈
async function scBasics() {
  const C = L.makeChecker('basics');
  const s = await L.open({ query: Q({ auto: 1, mode: 'practice', mute: 1 }) });
  const page = s.page;
  await L.waitUi(page, 'playing');
  await L.moveTo(page, 12.5, 9.5); await L.waitTicks(page, 5);
  let a = await L.snap(page);
  C.ok(a.player.x === 9.5 && a.player.y === 9.5 && a.floor === 400, '시작 칸 (9,9), 발판 400');

  await hold(page, ['KeyD'], 60); await L.waitTicks(page, 8);
  let b = await L.snap(page);
  C.ok(b.player.x - a.player.x > 4.0 && b.player.x - a.player.x < 5.4 && b.player.y === a.player.y, '오른쪽 이동(약 1초에 4.5칸)', (b.player.x - a.player.x).toFixed(2));
  await L.waitTicks(page, 10);
  let c = await L.snap(page);
  C.ok(c.player.x === b.player.x, '키를 떼면 즉시 정지');
  await hold(page, ['KeyA', 'KeyW'], 40); await L.waitTicks(page, 6);
  c = await L.snap(page);
  C.ok(c.stats.maxPlayerSpeed <= 4.5 + 1e-6 && c.stats.maxPlayerSpeed > 4.4, '대각선 포함 최고 속도 4.5 이하', c.stats.maxPlayerSpeed.toFixed(3));
  await hold(page, ['KeyD', 'KeyA'], 20);
  let d = await L.snap(page);
  C.ok(Math.abs(d.player.x - c.player.x) < 1e-6, '반대 방향 동시 입력 = 정지');
  await hold(page, ['ArrowLeft', 'ArrowDown'], 30); await L.waitTicks(page, 6);
  let d2 = await L.snap(page);
  C.ok(d2.player.x < d.player.x && d2.player.y > d.player.y, '방향키 이동');

  // 채취(E) → 보유
  let p = (await L.snap(page)).player;
  const pcx = Math.floor(p.x), pcy = Math.floor(p.y);
  const before = await pixelWorld(page, pcx + 1.5, pcy + 0.5);
  await L.moveTo(page, pcx + 1.5, pcy + 0.5); await L.waitTicks(page, 2);
  await press(page, 'KeyE'); await sleep(90);
  await shot(page, 'basics_01_harvesting');
  await L.waitTicks(page, 14);
  let h = await L.snap(page);
  await L.moveTo(page, pcx + 0.5, pcy - 1.5); await L.waitTicks(page, 3);   // 설치 미리보기가 색을 가리지 않게 커서를 옮긴다
  const after = await pixelWorld(page, pcx + 1.5, pcy + 0.8);
  C.ok(h.hand === 'held' && h.floor === 399 && h.stats.harvestManual === 1, 'E 채취 → 보유 1, 발판 399');
  C.ok(isFloorColor(before) && isDark(after), '화면에서도 그 칸이 구멍으로 바뀜', before + ' → ' + after);
  await shot(page, 'basics_02_held');

  // 보유 중 E, 바닥 위 설치 시도 = 실패·보유 유지
  await press(page, 'KeyE'); await L.waitTicks(page, 3);
  await clickWorld(page, pcx + 0.5, pcy - 0.5, 'right'); await L.waitTicks(page, 3);
  h = await L.snap(page);
  C.ok(h.hand === 'held' && h.floor === 399 && h.stats.placeFails.notHole === 1, '바닥 위 설치 실패, 보유 유지');
  await shot(page, 'basics_03_fail_hint');

  // 운반: 멀리 갔다가 돌아와 원위치 설치
  await hold(page, ['KeyW'], 70); await L.waitTicks(page, 6);
  h = await L.snap(page);
  C.ok(h.hand === 'held' && h.player.y < p.y - 4, '운반 중 보유 유지(이동 5칸 이상)');
  await hold(page, ['KeyS'], 20); await L.waitTicks(page, 6);
  await clickWorld(page, pcx + 1.5, pcy + 0.5, 'right'); await L.waitTicks(page, 3);
  h = await L.snap(page);
  C.ok(h.hand === 'held' && h.stats.placeFails.range === 1, '사거리 밖 설치 실패, 보유 유지', JSON.stringify(h.stats.placeFails));
  await hold(page, ['KeyS'], 50); await L.waitTicks(page, 6);
  await clickWorld(page, pcx + 1.5, pcy + 0.5, 'right'); await L.waitTicks(page, 3);
  h = await L.snap(page);
  C.ok(h.hand === 'empty' && h.floor === 400 && h.stats.places === 1, '원위치 설치 성공, 발판 400');
  const restored = await pixelWorld(page, pcx + 1.5, pcy + 0.8);
  C.ok(isFloorColor(restored), '화면에서도 발판이 복구됨', restored);

  // 다른 칸 설치: 동쪽 칸을 던져 없애고, 서쪽 칸을 들어 동쪽 구멍에 놓는다
  p = (await L.snap(page)).player;
  const qx = Math.floor(p.x), qy = Math.floor(p.y);
  await harvestE(page, qx + 1, qy);
  await clickWorld(page, qx + 6.5, qy + 0.5, 'left'); await L.waitTicks(page, 40);
  h = await L.snap(page);
  C.ok(h.hand === 'empty' && h.stats.shots === 1 && h.stats.misses === 1 && h.floor === 399, '투척 빗나감 = 발판 소모(399)');
  await harvestE(page, qx - 1, qy);
  await shot(page, 'basics_04_place_preview_before');
  await L.moveTo(page, qx + 1.5, qy + 0.5); await L.waitTicks(page, 3);
  await shot(page, 'basics_05_place_preview');
  await clickWorld(page, qx + 1.5, qy + 0.5, 'right'); await L.waitTicks(page, 3);
  h = await L.snap(page);
  const east = await pixelWorld(page, qx + 1.5, qy + 0.8), west = await pixelWorld(page, qx - 0.5, qy + 0.8);
  C.ok(h.hand === 'empty' && h.floor === 399 && h.stats.places === 2 && isFloorColor(east) && isDark(west), '다른 칸에 설치(동쪽 복구, 서쪽이 구멍)');

  // 실패 사유
  await L.moveTo(page, p.x, p.y); await L.waitTicks(page, 2); await press(page, 'KeyE'); await L.waitTicks(page, 3);
  await L.moveTo(page, qx + 4.5, qy + 0.5); await L.waitTicks(page, 2); await press(page, 'KeyE'); await L.waitTicks(page, 3);
  await L.moveTo(page, qx - 0.5, qy + 0.5); await L.waitTicks(page, 2); await press(page, 'KeyE'); await L.waitTicks(page, 3);
  h = await L.snap(page);
  C.ok(h.stats.harvestFails.support === 1 && h.stats.harvestFails.range === 1 && h.stats.harvestFails.notFloor === 1 && h.hand === 'empty' && h.floor === 399,
    '채취 실패 사유(자기 칸, 사거리 밖, 구멍) 기록, 자원 변화 없음', JSON.stringify(h.stats.harvestFails));
  // 빈손 좌클릭 = 강조된 칸을 채취하기 시작한다(발사는 다음 클릭)
  await clickWorld(page, qx + 0.5, qy - 0.5, 'left'); await L.waitTicks(page, 14);
  h = await L.snap(page);
  C.ok(h.hand === 'held' && h.handCell[0] === qx && h.handCell[1] === qy - 1 && h.floor === 398 && h.stats.shots === 1 && h.stats.harvestAuto === 1, '빈손 좌클릭: 강조된 칸 채취만 하고 발사하지 않음', JSON.stringify(h.handCell));

  // HUD·미니맵·공격 슬롯 클릭은 발사가 아니다
  const lay = await page.evaluate(() => { const l = window.__LF.app.layout; return { mm: l.minimap.panel, st: l.status, top: l.top, sl: l.slots }; });
  for (const r of [lay.mm, lay.st, lay.top, lay.sl]) { await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2); await L.waitTicks(page, 4); }
  h = await L.snap(page);
  C.ok(h.hand === 'held' && h.stats.shots === 1, 'HUD·미니맵·공격 슬롯 클릭으로 발사되지 않음');

  // 정지: 정지 중 입력은 전달되지 않고, 재개 직후 오발사가 없다
  await press(page, 'Escape'); await L.waitUi(page, 'paused');
  const t0 = (await L.snap(page)).tick;
  await shot(page, 'basics_06_paused');
  await page.mouse.click(60, 60); await page.mouse.click(700, 500); await press(page, 'KeyE');
  await page.keyboard.down('KeyD'); await sleep(250); await page.keyboard.up('KeyD');
  let pz = await L.snap(page);
  C.ok(pz.tick === t0, '정지 중 시뮬레이션 시간 멈춤');
  await press(page, 'Escape'); await L.waitUi(page, 'playing'); await L.waitTicks(page, 20);
  let rz = await L.snap(page);
  C.ok(rz.hand === 'held' && rz.stats.shots === 1 && rz.player.x === pz.player.x, '재개 후 발사·이동 없음(정지 중 입력 무시)');
  // 이동 키를 누른 채 정지 → 재개: 키를 다시 눌러야 움직인다
  await page.keyboard.down('KeyD'); await L.waitTicks(page, 5);
  await press(page, 'Escape'); await L.waitUi(page, 'paused');
  await press(page, 'Escape'); await L.waitUi(page, 'playing');
  await L.waitTicks(page, 6);     // 감속(0.04초)이 끝난 뒤부터 본다
  const m0 = (await L.snap(page)).player.x; await L.waitTicks(page, 15);
  const m1 = (await L.snap(page)).player.x;
  await page.keyboard.up('KeyD');
  C.ok(m0 === m1, '재개 후 눌린 키 상태 초기화');
  // 창 포커스 이탈 → 자동 정지
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await L.waitUi(page, 'paused');
  C.ok(true, '포커스 이탈 시 자동 정지');
  await page.click('#btnResume'); await L.waitUi(page, 'playing'); await L.waitTicks(page, 12);
  rz = await L.snap(page);
  C.ok(rz.hand === 'held' && rz.stats.shots === 1, '계속 버튼 클릭이 발사로 이어지지 않음');
  // 음소거, 측정 표시
  await press(page, 'KeyM'); let f1 = await L.snap(page);
  await press(page, 'Tab'); await L.waitTicks(page, 3); let f2 = await L.snap(page);
  C.ok(f1.muted === false && f2.debug === false && f2.ui === 'playing', 'M 음소거 전환, Tab은 아무 기능 없음(비워 둔 키)');
  await press(page, 'F1'); await L.waitTicks(page, 3);
  C.ok((await L.snap(page)).debug === true, 'F1로 측정 표시 켬');
  await shot(page, 'basics_07_debug');
  await press(page, 'F1'); await L.waitTicks(page, 2);
  C.ok((await L.snap(page)).debug === false, 'F1로 측정 표시 끔');
  C.ok((await L.snap(page)).violations.length === 0, '자체 검사 위반 0');
  await s.browser.close();
  return finish(s, C);
}

// ------------------------------------------------------------------
// 2. 추락(피해 후 복귀): 피해·복귀·재입력, 3회째 사망
async function scFall() {
  const C = L.makeChecker('fall');
  let s = await L.open({ query: Q({ auto: 1, mode: 'practice', mute: 1 }) });
  let page = s.page;
  await L.waitUi(page, 'playing');
  await harvestE(page, 10, 9);
  await clickWorld(page, 9.5, 4.5, 'left'); await L.waitTicks(page, 40);   // 위로 던져 버린다
  await L.moveTo(page, 13.5, 9.5);
  await page.keyboard.down('KeyD');
  await page.waitForFunction(() => window.__LF.app.state.player.danger || window.__LF.app.state.player.status !== 'alive', null, { timeout: 5000 });
  await shot(page, 'fall_01_danger');
  await page.waitForFunction(() => window.__LF.app.state.player.status === 'falling', null, { timeout: 5000 });
  await sleep(200);
  await shot(page, 'fall_02_falling');
  await page.waitForFunction(() => window.__LF.app.state.player.status === 'alive', null, { timeout: 5000 });
  let a = await L.snap(page);
  C.ok(a.player.hp === 65 && a.stats.falls.length === 1, '1회 추락에 35 피해 1회', a.player.hp);
  C.ok(a.player.x === 9.5 && a.player.y === 9.5, '직전 안전 칸 중앙으로 복귀');
  await L.waitTicks(page, 30);
  let b = await L.snap(page);
  await shot(page, 'fall_03_respawn_movelock');
  C.ok(b.player.x === 9.5 && b.stats.falls.length === 1 && b.player.moveLock === true, '방향키를 누른 채 복귀해도 연쇄 추락 없음(재입력 필요)');
  await page.keyboard.up('KeyD'); await L.waitTicks(page, 4);
  C.ok((await L.snap(page)).player.moveLock === false, '키를 떼면 이동 잠금 해제');
  for (let i = 0; i < 2; i++) {
    await page.keyboard.down('KeyD');
    await page.waitForFunction((n) => window.__LF.app.state.stats.falls.length >= n, 2 + i, { timeout: 5000 });
    await page.keyboard.up('KeyD');
    await sleep(700);
  }
  await L.waitUi(page, 'result', 8000);
  b = await L.snap(page);
  C.ok(b.player.hp === 0 && b.overReason === 'fall' && b.stats.falls.length === 3, '세 번째 추락에서 HP 0 → 패배(추락)');
  await shot(page, 'fall_04_result');
  const title = await page.textContent('#resultTitle');
  C.ok(title.indexOf('추락') >= 0, '결과 화면 제목', title);
  C.ok(b.violations.length === 0, '자체 검사 위반 0');
  // 결과 화면에서 R → 새 런
  await press(page, 'KeyR'); await L.waitUi(page, 'playing'); await L.waitTicks(page, 5);
  const r = await L.snap(page);
  C.ok(r.floor === 400 && r.player.x === 9.5 && r.hand === 'empty' && r.stats.falls.length === 0, '결과 화면 R = 같은 설정으로 새 런');
  await s.browser.close();
  return finish(s, C);
}

// ------------------------------------------------------------------
// 3. 전투: 첫 적을 실제 입력으로 처치, 공격 방식 전환(숫자·휠·잠긴 칸), 회전·관통의 동작과 적 3종
async function firstEnemy(page) {
  await page.waitForFunction(() => { const e = window.__LF.app.state.enemies[0]; return e && e.entered && Math.abs(e.x - 9.5) < 7 && Math.abs(e.y - 9.5) < 3.8; }, null, { timeout: 20000 });
  return (await L.snap(page)).enemies[0];
}
// 자체 QA용 장면: 적을 지정한 자리에 세워 둔다(자동 배치. 사람 플레이가 아니다)
async function stage(page, list) {
  await page.evaluate((arr) => { const st = window.__LF.app.state; for (const [t, x, y] of arr) { const id = window.__LF.spawn(t, x, y); st.enemies.find((e) => e.id === id).speed = 0; } }, list);
}
async function scCombat() {
  const C = L.makeChecker('combat');
  // (가) 90초 런의 첫 적: 좌클릭 채취 → 좌클릭 발사
  let s = await L.open({ query: Q({ auto: 1, mode: 'slice', mute: 1 }) });
  let page = s.page;
  await L.waitUi(page, 'playing');
  await L.moveTo(page, 11.5, 9.5);
  await sleep(900);
  await shot(page, 'combat_01_warning');
  let e = await firstEnemy(page);
  const st0 = await L.snap(page);
  C.ok(st0.mode === 'normal' && st0.owned.spin === true && st0.owned.pierce === false, '기본 시작: 일반 + 회전', JSON.stringify(st0.owned));
  await L.moveTo(page, e.x, e.y); await L.waitTicks(page, 3);
  await shot(page, 'combat_02_candidate');
  const cand = (await L.snap(page)).candidate;
  C.ok(cand && !(cand.cx === 9 && cand.cy === 9), '채취 후보가 강조됨(자기 칸 아님)', JSON.stringify(cand));
  await page.mouse.down(); await page.mouse.up();
  await L.waitTicks(page, 16);
  let z = await L.snap(page);
  C.ok(z.hand === 'held' && z.stats.shots === 0 && z.stats.harvestAuto === 1, '첫 클릭은 채취만(발사 없음)');
  await shot(page, 'combat_03_held_aimline');
  e = z.enemies[0];
  await L.moveTo(page, e.x, e.y); await L.waitTicks(page, 2);
  await page.mouse.down(); await page.mouse.up();
  await sleep(60); await shot(page, 'combat_04_shot');
  await page.waitForFunction(() => window.__LF.app.state.stats.shots >= 1 && window.__LF.app.state.projectiles.length === 0, null, { timeout: 5000 });
  await L.waitTicks(page, 3);
  z = await L.snap(page);
  C.ok(z.stats.shots === 1 && z.stats.hits === 1 && z.stats.kills === 1 && z.floor === 399 && z.stats.byMode.normal.kills === 1, '일반 한 발로 첫 적 처치, 발판 1장 소모', 'shots ' + z.stats.shots + ' hits ' + z.stats.hits + ' kills ' + z.stats.kills);
  C.ok(z.player.hp === st0.player.hp && z.violations.length === 0, '피해 없음, 자체 검사 위반 0');
  C.ok(z.audio.calls.harvest === 1 && z.audio.calls.throw === 1 && z.audio.calls.kill === 1 && !z.audio.calls.hit, '효과음 요청: 채취 완료 1, 투척 1, 처치 1(처치는 타격음과 다른 소리)', JSON.stringify(z.audio.calls));
  await s.browser.close(); C.ok(s.errors.length === 0 && s.blocked.length === 0, '(가) 콘솔 오류 0, 외부 요청 0', s.errors.join('|'));

  // (나) 방식 전환: 숫자 1·2, 잠긴 4번, 없는 3·5번, 휠. 연습 모드
  s = await L.open({ query: Q({ auto: 1, mode: 'practice', mute: 1 }) });
  page = s.page;
  await L.waitUi(page, 'playing');
  await L.moveTo(page, 13.5, 9.5); await L.waitTicks(page, 3);
  await press(page, 'Digit2'); await L.waitTicks(page, 3);
  z = await L.snap(page);
  C.ok(z.mode === 'spin' && z.hints.indexOf('공격 방식: 회전') >= 0 && z.audio.calls.switch === 1, '숫자 2 → 회전, 알림과 전환음', z.mode + ' ' + z.hints.join('/'));
  await press(page, 'Digit4'); await L.waitTicks(page, 3);
  z = await L.snap(page);
  C.ok(z.mode === 'spin' && z.hints.indexOf('아직 없는 공격 방식') >= 0 && z.audio.calls.switch === 1, '잠긴 4번(관통): 바뀌지 않고 알림만', z.hints.join('/'));
  await press(page, 'Digit3'); await press(page, 'Digit5'); await L.waitTicks(page, 3);
  z = await L.snap(page);
  C.ok(z.mode === 'spin' && z.hints.indexOf('비어 있는 칸') >= 0, 'P2에 없는 3·5번: 바뀌지 않고 알림만', z.hints.join('/'));
  await shot(page, 'combat_05_slot_hints');
  await page.mouse.wheel(0, 100); await L.waitTicks(page, 4);
  const w1 = (await L.snap(page)).mode;
  await page.mouse.wheel(0, -100); await L.waitTicks(page, 4);
  const w2 = (await L.snap(page)).mode;
  await page.mouse.wheel(0, 100); await page.mouse.wheel(0, 100); await L.waitTicks(page, 6);
  const w3 = (await L.snap(page)).mode;
  C.ok(w1 === 'normal' && w2 === 'spin' && w3 === 'spin', '휠: 가진 방식(일반·회전)만 돈다. 두 칸 굴리면 두 번 바뀐다', [w1, w2, w3].join(' → '));
  await press(page, 'Numpad1'); await L.waitTicks(page, 3);
  C.ok((await L.snap(page)).mode === 'normal', '숫자 패드 1 → 일반');
  // 길게 눌러도 반복되지 않는다(전환음 요청 수로 확인)
  const sw0 = (await L.snap(page)).audio.calls.switch;
  await page.keyboard.down('Digit2'); await sleep(700); await page.keyboard.up('Digit2'); await L.waitTicks(page, 3);
  z = await L.snap(page);
  C.ok(z.mode === 'spin' && z.audio.calls.switch === sw0 + 1 && z.stats.modeSwitches >= 5, '키를 길게 눌러도 한 번만 처리', 'switch ' + z.audio.calls.switch);
  // 들고 있는 동안 전환: 든 발판은 그대로, 조준선과 든 발판 색이 바뀐다
  await page.mouse.down(); await page.mouse.up(); await L.waitTicks(page, 16);
  await shot(page, 'combat_06_held_spin_band');
  await press(page, 'Digit1'); await L.waitTicks(page, 3);
  z = await L.snap(page);
  C.ok(z.hand === 'held' && z.mode === 'normal', '들고 있는 동안 전환해도 발판은 그대로');
  await shot(page, 'combat_07_held_normal_band');
  // 적 3마리(고속)를 한 줄로 세우고 회전 한 발 → 3마리, 다중 처치
  await stage(page, [['fast', 12.5, 9.5], ['fast', 13.5, 9.5], ['fast', 14.5, 9.5], ['heavy', 15.6, 9.5]]);
  await press(page, 'Digit2'); await L.waitTicks(page, 2);
  await page.mouse.down(); await page.mouse.up();
  await page.waitForFunction(() => window.__LF.app.state.projectiles.length === 0 && window.__LF.app.state.stats.shots >= 1, null, { timeout: 5000 });
  z = await L.snap(page);
  C.ok(z.stats.byMode.spin.shots === 1 && z.stats.byMode.spin.hits === 4 && z.stats.kills === 3 && z.stats.multiKillShots === 1 && z.stats.bestMultiKill === 3 && z.floor === 399,
    '회전 한 발(발판 1장): 4마리 맞히고 고속 3마리 처치, 다중 처치 기록', JSON.stringify(z.stats.byMode.spin) + ' kills ' + z.stats.kills);
  const hv = z.enemies.find((x) => x.type === 'heavy');
  C.ok(hv && hv.hp === 185 && z.audio.calls.hitHeavy === 1 && z.audio.calls.kill === 3, '중장갑은 65만 받고 살아남음(둔탁한 타격음 1), 처치음 3', hv ? hv.hp : 'none');
  await L.waitTicks(page, 4); await shot(page, 'combat_08_after_spin_multikill');
  C.ok(z.violations.length === 0, '(나) 자체 검사 위반 0', z.violations.join('|'));
  await s.browser.close(); C.ok(s.errors.length === 0, '(나) 콘솔 오류 0', s.errors.join('|'));

  // (다) 관통으로 시작: 줄지어 선 중장갑 4 + 1 → 75/70/65/60, 다섯 번째는 맞지 않음. 2번(회전)은 잠김
  s = await L.open({ query: Q({ auto: 1, mode: 'practice', skill: 'pierce', mute: 1 }) });
  page = s.page;
  await L.waitUi(page, 'playing');
  await L.moveTo(page, 16.5, 9.5); await L.waitTicks(page, 3);
  await press(page, 'Digit2'); await L.waitTicks(page, 3);
  z = await L.snap(page);
  C.ok(z.mode === 'normal' && z.owned.pierce && !z.owned.spin && z.hints.indexOf('아직 없는 공격 방식') >= 0, '관통 시작: 2번(회전)은 잠김');
  await press(page, 'Digit4'); await L.waitTicks(page, 2);
  await stage(page, [['heavy', 12.0, 9.5], ['heavy', 13.2, 9.5], ['heavy', 14.4, 9.5], ['heavy', 15.6, 9.5], ['heavy', 16.8, 9.5]]);
  await page.mouse.down(); await page.mouse.up(); await L.waitTicks(page, 16);
  await shot(page, 'combat_09_held_pierce_band');
  await page.mouse.down(); await page.mouse.up();
  await page.waitForFunction(() => window.__LF.app.state.projectiles.length === 0 && window.__LF.app.state.stats.shots >= 1, null, { timeout: 5000 });
  z = await L.snap(page);
  const hps = z.enemies.slice().sort((a, b) => a.x - b.x).map((x) => x.hp);
  C.ok(JSON.stringify(hps) === '[175,180,185,190,250]' && z.stats.byMode.pierce.hits === 4 && z.floor === 399, '관통 한 발: 앞에서부터 75/70/65/60, 다섯 번째는 맞지 않음', JSON.stringify(hps));
  await L.waitTicks(page, 4); await shot(page, 'combat_10_after_pierce_hp_marks');
  await s.browser.close(); C.ok(s.errors.length === 0, '(다) 콘솔 오류 0', s.errors.join('|'));

  // (라) 적 종류가 섞인 런(시험용 비율: 처음부터 고속 50%·중장갑 50%): 종류별 접촉 피해와 속도
  s = await L.open({ query: Q({ auto: 1, mode: 'slice', mute: 1, cfg: 'mixT1:0,mixT2:0,mixFast3:50,mixHeavy3:50,playerMaxHp:1000' }) });
  page = s.page;
  await L.waitUi(page, 'playing');
  await page.waitForFunction(() => window.__LF.app.state.stats.contactHits >= 2, null, { timeout: 40000 });
  z = await L.snap(page);
  const types = Array.from(new Set(z.enemies.map((x) => x.type))).sort().join(',');
  C.ok(z.stats.spawnedByType.normal === 0 && z.stats.spawnedByType.fast + z.stats.spawnedByType.heavy === z.stats.spawned, '시험용 비율대로 고속·중장갑만 등장', JSON.stringify(z.stats.spawnedByType));
  C.ok(z.stats.maxEnemySpeed <= 4.0 + 1e-6 && z.stats.maxEnemySpeed < 4.5, '적 최고 속도 4.0 이하(플레이어 4.5보다 느림)', z.stats.maxEnemySpeed.toFixed(3) + ' ' + types);
  C.ok(z.audio.calls.hurt >= 2 && [5, 25].indexOf((1000 - z.player.hp) / z.stats.contactHits) >= 0 || (1000 - z.player.hp) % 5 === 0, '접촉 피해는 종류별 값(고속 5, 중장갑 25)의 합, 피격음 요청', 'hp ' + z.player.hp + ' hits ' + z.stats.contactHits);
  await shot(page, 'combat_11_fast_heavy_contact');
  await s.browser.close(); C.ok(s.errors.length === 0, '(라) 콘솔 오류 0', s.errors.join('|'));
  fs.writeFileSync(path.join(RESULTS, C.name + '.json'), JSON.stringify(C, null, 1));
  return C;
}

// ------------------------------------------------------------------
// 4. 카메라와 조준(T17), 미니맵(T18)
async function scCamera() {
  const C = L.makeChecker('camera_minimap');
  let s = await L.open({ query: Q({ auto: 1, mode: 'practice', input: 'A', camera: 'K1', fall: 'F2', mute: 1 }) });
  let page = s.page;
  await L.waitUi(page, 'playing');
  // 정지 상태: 명세에서 직접 계산한 화면 좌표(1280x720, 16x9칸, 배율 80)로 클릭
  // 화면 (800,360) = 월드 (9.5+2, 9.5) → 칸 (11,9)
  await page.mouse.move(800, 360); await L.waitTicks(page, 3);
  await press(page, 'KeyE'); await L.waitTicks(page, 14);
  let a = await L.snap(page);
  C.ok(a.hand === 'held' && a.handCell[0] === 11 && a.handCell[1] === 9 && await holeShown(page, 11, 9), 'K1 정지: 화면 (800,360) → 칸 (11,9) 채취', JSON.stringify(a.handCell));
  await page.mouse.click(800, 360, { button: 'right' }); await L.waitTicks(page, 4);
  // 미니맵: 녹색 = 바닥, 빨강 = 구멍, 회색 테두리 = 실제 화면
  await harvestE(page, 10, 8); await clickWorld(page, 5.5, 6.5, 'left'); await L.waitTicks(page, 40);
  await harvestE(page, 8, 10); await clickWorld(page, 5.5, 6.5, 'left'); await L.waitTicks(page, 40);
  const mm = await page.evaluate(() => { const m = window.__LF.app.layout.minimap; return { x: m.x, y: m.y, pitch: m.pitch }; });
  const dotAt = (cx, cy) => pixel(page, mm.x + cx * mm.pitch + 1, mm.y + cy * mm.pitch + 1);
  const h1 = await dotAt(10, 8), h2 = await dotAt(8, 10), f1 = await dotAt(12, 8), f2 = await dotAt(3, 3);
  C.ok(isRed(h1) && isRed(h2) && isGreen(f1) && isGreen(f2), '미니맵: 제거된 칸 빨강, 정상 칸 녹색', [h1, h2, f1, f2].join(' / '));
  a = await L.snap(page);
  C.ok(a.floor === 398, '남은 바닥 수치 398', a.floor);
  // 회색 테두리: 플레이어 (9.5,9.5) → 가시 범위 x 1.5~17.5, y 5~14 (명세에서 계산)
  // 테두리 선(두께 1.5px)이 픽셀 경계에 걸칠 수 있으므로 위아래·좌우 반 픽셀도 함께 본다
  const edge = async (wx, wy) => {
    for (const [dx, dy] of [[0, 0], [-0.5, -0.5], [0.5, 0.5]]) {
      const c = await pixel(page, mm.x + wx * mm.pitch + dx, mm.y + wy * mm.pitch + dy);
      if (c[0] > 150 && c[1] > 150 && c[2] > 150) return true;
    }
    return false;
  };
  C.ok(await edge(6, 5) && await edge(6, 14) && await edge(1.5, 7) && await edge(17.5, 7), 'K1 미니맵 회색 테두리 = 가시 범위(1.5~17.5, 5~14)');
  await shot(page, 'camera_01_k1_minimap');
  // 이동 중 조준: 누르는 순간의 화면 변환을 기록해 두고, 실제로 채취된 칸과 비교한다
  await page.evaluate(() => {
    window.__clicks = [];
    window.addEventListener('keydown', (ev) => {
      if (ev.code !== 'KeyE') return;
      const a = window.__LF.app, c = a.cam;
      window.__clicks.push({ mx: a.input.mx, my: a.input.my, scale: c.scale, ox: c.ox, oy: c.oy, px: a.state.player.x });
    }, true);
  });
  await page.mouse.move(728, 360);
  await page.keyboard.down('KeyA'); await page.keyboard.down('KeyW');
  await L.waitTicks(page, 25);
  await press(page, 'KeyE');
  await L.waitTicks(page, 2);
  let mid = await L.snap(page);
  await L.waitTicks(page, 14);
  await page.keyboard.up('KeyA'); await page.keyboard.up('KeyW');
  const ck = (await page.evaluate(() => window.__clicks))[0];
  const exp = [Math.floor((ck.mx - ck.ox) / ck.scale), Math.floor((ck.my - ck.oy) / ck.scale)];
  a = await L.snap(page);
  C.ok(mid.handCell[0] === exp[0] && mid.handCell[1] === exp[1] && ck.px < 9.3, 'K1 이동 중: 커서 아래 칸이 채취 대상(화면 변환으로 계산)', 'expected ' + exp + ' got ' + mid.handCell);
  C.ok(a.hand === 'held' && a.stats.harvestManual === 4 && a.stats.shots === 2, '이동 중 채취 완료', 'manual ' + a.stats.harvestManual);
  // 구석에서는 카메라가 멈춘다: 화면 왼쪽 위 = 월드 (-1,-1)
  await clickWorld(page, a.player.x + 5, a.player.y, 'left'); await L.waitTicks(page, 40);
  await hold(page, ['KeyA', 'KeyW'], 320); await L.waitTicks(page, 6);
  a = await L.snap(page);
  C.ok(Math.abs(a.player.x - 0.3) < 1e-6 && Math.abs(a.player.y - 0.3) < 1e-6, '경기장 구석에서 벽에 막힘(0.3, 0.3)', a.player.x + ',' + a.player.y);
  // 위쪽은 HUD 띠(130px = 1.625칸)만큼 올라가 멈춘다(I-07): 화면 (200,250) = 월드 (200/80 - 1, 250/80 - 1.625) = (1.5,1.5) → 칸 (1,1)
  await page.mouse.move(200, 250); await L.waitTicks(page, 3);
  await press(page, 'KeyE'); await L.waitTicks(page, 14);
  a = await L.snap(page);
  C.ok(a.hand === 'held' && a.handCell[0] === 1 && a.handCell[1] === 1 && await holeShown(page, 1, 1), 'K1 구석(카메라 고정 구간): 화면 (200,250) → 칸 (1,1)', JSON.stringify(a.handCell));
  await shot(page, 'camera_02_k1_corner');
  const inside = await pixel(page, mm.x + 8 * mm.pitch + 1, mm.y + 6 * mm.pitch + 1), below = await pixel(page, mm.x + 8 * mm.pitch + 1, mm.y + 9 * mm.pitch + 1);
  C.ok(await edge(0, 4) && await edge(8, 7.375) && await edge(15, 5) && isGreen(inside) && isGreen(below), 'K1 구석 미니맵 테두리 = (0~15, 0~7.375)로 잘림');
  const k1c = await page.evaluate(() => { const ap = window.__LF.app, c = ap.cam, l = ap.layout, p = ap.state.player; return { mapTop: c.oy, band: Math.max(l.status.y + l.status.h, l.top.y + l.top.h, l.minimap.panel.y + l.minimap.panel.h), py: p.y * c.scale + c.oy }; });
  C.ok(Math.abs(k1c.mapTop - 130) < 1e-6 && k1c.band === 130 && k1c.py > 130, 'K1 맨 위: HUD 띠 아래 끝(130px) = 맵 첫 줄 위 끝, 플레이어가 패널 아래로 들어가지 않음', JSON.stringify(k1c));
  // 오른쪽 위 구석: 미니맵 패널이 플레이어를 가리지 않는다(p1-b1에서는 반쯤 가려졌다)
  await clickWorld(page, 6.5, 6.5, 'left'); await L.waitTicks(page, 40);
  await hold(page, ['KeyD'], 330); await L.waitTicks(page, 6);
  const tr = await page.evaluate(() => { const ap = window.__LF.app, c = ap.cam, p = ap.state.player; const x = p.x * c.scale + c.ox, y = p.y * c.scale + c.oy; return { wx: p.x, wy: p.y, x, y, under: ap.layout.blockRects.some((r) => x > r.x - 24 && x < r.x + r.w + 24 && y > r.y - 24 && y < r.y + r.h + 24) }; });
  C.ok(Math.abs(tr.wx - 19.7) < 1e-6 && Math.abs(tr.wy - 0.3) < 1e-6 && !tr.under, 'K1 오른쪽 위 구석(19.7, 0.3): 플레이어(반경 포함)가 미니맵 패널과 겹치지 않음', JSON.stringify(tr));
  await shot(page, 'camera_02b_k1_corner_top_right');
  await s.browser.close(); C.ok(s.errors.length === 0, 'K1 콘솔 오류 0', s.errors.join('|'));

  // K3: 전체 고정. 배율 = 720/22, 맵 중앙 = 화면 중앙
  s = await L.open({ query: Q({ auto: 1, mode: 'practice', input: 'A', camera: 'K3', fall: 'F2', mute: 1 }) });
  page = s.page;
  await L.waitUi(page, 'playing');
  const sc = 720 / 22, X = (wx) => 640 + (wx - 10) * sc, Y = (wy) => 360 + (wy - 10) * sc;
  await page.mouse.move(X(10.5), Y(8.5)); await L.waitTicks(page, 3);
  await press(page, 'KeyE'); await L.waitTicks(page, 14);
  a = await L.snap(page);
  C.ok(a.hand === 'held' && a.handCell[0] === 10 && a.handCell[1] === 8 && await holeShown(page, 10, 8), 'K3: 명세 좌표로 칸 (10,8) 채취', JSON.stringify(a.handCell));
  await hold(page, ['KeyD', 'KeyS'], 50);
  await page.mouse.move(X(10.5), Y(8.5)); await L.waitTicks(page, 3);
  const mm3 = await page.evaluate(() => { const m = window.__LF.app.layout.minimap; return { x: m.x, y: m.y, pitch: m.pitch }; });
  const e3 = async (wx, wy) => { const c = await pixel(page, mm3.x + wx * mm3.pitch, mm3.y + wy * mm3.pitch); return c[0] > 150 && c[1] > 150 && c[2] > 150; };
  C.ok(await e3(5, 0) && await e3(5, 20) && await e3(0, 5) && await e3(20, 5), 'K3 미니맵 테두리 = 맵 전체');
  await shot(page, 'camera_03_k3');
  await s.browser.close(); C.ok(s.errors.length === 0, 'K3 콘솔 오류 0', s.errors.join('|'));
  fs.writeFileSync(path.join(RESULTS, C.name + '.json'), JSON.stringify(C, null, 1));
  return C;
}

// ------------------------------------------------------------------
// 5. 해상도, 창 크기 변경, 시작 위치 선택, 설정 화면
async function scScreens() {
  const C = L.makeChecker('screens');
  for (const size of [[1280, 720], [1920, 1080], [1366, 768], [1024, 768], [2560, 1080]]) {
    const tag = size[0] + 'x' + size[1];
    const s = await L.open({ width: size[0], height: size[1], query: 'mute=1' });
    const page = s.page;
    if (size[1] === 720 || size[0] === 1920) await shot(page, 'screen_' + tag + '_menu');
    await page.click('[data-key=mode] [data-val=slice]');
    await page.click('[data-key=input] [data-val=C2]');
    await page.click('#btnStart');
    await L.waitUi(page, 'playing');
    await L.moveTo(page, 12.5, 8.5);
    const cv = await page.evaluate(() => { const r = document.getElementById('cv').getBoundingClientRect(); return { w: r.width, h: r.height, l: r.left, t: r.top }; });
    C.ok(Math.abs(cv.w / cv.h - 16 / 9) < 0.01 && cv.w <= size[0] && cv.h <= size[1], tag + ': 화면 비율 16:9 유지', Math.round(cv.w) + 'x' + Math.round(cv.h) + ' @' + Math.round(cv.l) + ',' + Math.round(cv.t));
    await harvestE(page, 10, 8);
    let a = await L.snap(page);
    C.ok(a.hand === 'held' && await holeShown(page, 10, 8), tag + ': 클릭 좌표 일치(칸 (10,8) 채취)');
    await page.waitForFunction(() => window.__LF.app.state.time > 6.2, null, { timeout: 20000 });
    await shot(page, 'screen_' + tag + '_play_k1');
    await s.browser.close();
    C.ok(s.errors.length === 0 && s.blocked.length === 0, tag + ': 콘솔 오류 0, 외부 요청 0', s.errors.join('|'));
  }
  // 실행 중 창 크기 변경
  let s = await L.open({ width: 1280, height: 720, query: Q({ auto: 1, mode: 'practice', input: 'A', camera: 'K1', mute: 1 }) });
  let page = s.page;
  await L.waitUi(page, 'playing');
  await page.setViewportSize({ width: 1700, height: 900 }); await sleep(300);
  const st = await page.evaluate(() => window.__LF.app.ui);
  if (st === 'paused') { await press(page, 'Escape'); await L.waitUi(page, 'playing'); }
  await harvestE(page, 9, 8);
  let a = await L.snap(page);
  C.ok(a.hand === 'held' && await holeShown(page, 9, 8), '실행 중 창 크기 변경 후에도 클릭 좌표 일치');
  await shot(page, 'screen_resized_1700x900');
  await s.browser.close(); C.ok(s.errors.length === 0, '창 크기 변경: 콘솔 오류 0', s.errors.join('|'));

  // 시작 위치 선택 + 지형 시나리오
  s = await L.open({ width: 1280, height: 720, query: 'mute=1' });
  page = s.page;
  await page.click('[data-key=mode] [data-val=slice]');
  await page.click('[data-key=start] [data-val=pick]');
  await page.click('input[data-key=terrain]');
  await shot(page, 'screen_menu_options');
  await page.keyboard.press('Enter');
  await L.waitUi(page, 'pick');
  const sc = 720 / 22, X = (wx) => 640 + (wx - 10) * sc, Y = (wy) => 360 + (wy - 10) * sc;
  await page.mouse.move(X(4.5), Y(4.5)); await sleep(200);
  await shot(page, 'screen_pick_hole_hover');
  await page.mouse.click(X(4.5), Y(4.5)); await sleep(150);       // (4,4)는 미리 뚫린 구멍 → 선택 불가
  C.ok((await page.evaluate(() => window.__LF.app.ui)) === 'pick', '시작 위치 선택: 구멍은 선택할 수 없음');
  await page.mouse.move(X(2.5), Y(6.5)); await sleep(200);
  await shot(page, 'screen_pick_hover');
  await page.mouse.click(X(2.5), Y(6.5));
  await L.waitUi(page, 'playing'); await L.waitTicks(page, 5);
  a = await L.snap(page);
  C.ok(a.player.x === 2.5 && a.player.y === 6.5 && a.initial === 330 && a.floor === 330 && a.hand === 'empty' && a.stats.shots === 0,
    '선택한 칸 (2,6)에서 시작, 지형 시나리오 발판 330, 선택 클릭이 전투 입력이 되지 않음', a.player.x + ',' + a.player.y + ' / ' + a.initial);
  await shot(page, 'screen_terrain_start_k1');
  await press(page, 'Escape'); await L.waitUi(page, 'paused');
  await page.click('#btnPauseMenu'); await L.waitUi(page, 'menu');
  await page.click('[data-key=camera] [data-val=K3]');
  await page.click('[data-key=start] [data-val=fixed]');
  await page.click('#btnStart'); await L.waitUi(page, 'playing');
  await page.waitForFunction(() => window.__LF.app.state.time > 8, null, { timeout: 20000 });
  await shot(page, 'screen_terrain_k3');
  a = await L.snap(page);
  C.ok(a.cam.scale < 40 && a.initial === 330, '설정 화면에서 바꾼 카메라가 다음 런에 적용');
  await s.browser.close(); C.ok(s.errors.length === 0, '시작 위치 선택: 콘솔 오류 0', s.errors.join('|'));
  fs.writeFileSync(path.join(RESULTS, C.name + '.json'), JSON.stringify(C, null, 1));
  return C;
}

// ------------------------------------------------------------------
// 6. 연타·동시 입력, 재시작 반복
async function scStress() {
  const C = L.makeChecker('stress');
  const s = await L.open({ query: Q({ auto: 1, mode: 'slice', input: 'C2', camera: 'K1', fall: 'F2', mute: 1 }) });
  const page = s.page;
  await L.waitUi(page, 'playing');
  let seed = 12345; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const keys = ['KeyW', 'KeyA', 'KeyS', 'KeyD'];
  for (let i = 0; i < 500; i++) {
    const r = rnd();
    if (r < 0.30) { await page.mouse.down(); await page.mouse.up(); }
    else if (r < 0.45) { await page.mouse.down({ button: 'right' }); await page.mouse.up({ button: 'right' }); }
    else if (r < 0.60) await page.keyboard.press('KeyE');
    else if (r < 0.80) await page.mouse.move(200 + rnd() * 880, 100 + rnd() * 520);
    else if (r < 0.90) await page.keyboard.down(keys[Math.floor(rnd() * 4)]);
    else await page.keyboard.up(keys[Math.floor(rnd() * 4)]);
    if (i % 50 === 0) { await page.mouse.down(); await page.mouse.down({ button: 'right' }); await page.keyboard.press('KeyE'); await page.mouse.up(); await page.mouse.up({ button: 'right' }); }
    const ui = await page.evaluate(() => window.__LF.app.ui);
    if (ui === 'result') { await press(page, 'KeyR'); await L.waitUi(page, 'playing'); }
  }
  for (const k of keys) await page.keyboard.up(k);
  let a = await L.snap(page);
  C.ok(a.violations.length === 0, '무작위 연타·동시 입력 500회: 자체 검사 위반 0', a.violations.join('|'));
  const cons = await page.evaluate(() => { const st = window.__LF.app.state; const c = { FLOOR: 0, HELD: 0, IN_FLIGHT: 0, SPENT: 0 }; for (const t of st.tiles) c[t.state]++; return c; });
  C.ok(cons.FLOOR + cons.HELD + cons.IN_FLIGHT + cons.SPENT === 400, '발판 보존식 성립', JSON.stringify(cons));
  await shot(page, 'stress_01_after_mash');

  // 재시작 20회 후에도 입력 1회 = 동작 1회(이벤트 중복 등록 없음), 상태가 깨끗하다
  for (let i = 0; i < 20; i++) {
    const ui = await page.evaluate(() => window.__LF.app.ui);
    if (ui === 'result') { await press(page, 'KeyR'); }
    else { if (ui === 'playing') { await press(page, 'Escape'); await L.waitUi(page, 'paused'); } await press(page, 'KeyR'); }
    await L.waitUi(page, 'playing');
  }
  await L.waitTicks(page, 3);
  a = await L.snap(page);
  C.ok(a.floor === 400 && a.time < 1 && a.enemies.length === 0 && a.hand === 'empty' && a.player.hp === 100 && a.player.x === 9.5, '재시작 20회: 매번 초기 상태', 't=' + a.time.toFixed(2));
  await L.moveTo(page, 10.5, 9.5); await L.waitTicks(page, 2);
  await press(page, 'KeyE'); await L.waitTicks(page, 14);
  a = await L.snap(page);
  C.ok(a.stats.harvestManual === 1 && a.floor === 399 && a.hand === 'held', '재시작 20회 후: E 1회 = 채취 1회');
  // 정지 화면에서 끝내기 → 결과(중단) → 요약 복사 버튼
  await press(page, 'Escape'); await L.waitUi(page, 'paused');
  await page.click('#btnPauseEnd'); await L.waitUi(page, 'result');
  const txt = await page.inputValue('#summary');
  const bid = await page.evaluate(() => window.__LF.buildId);
  C.ok(txt.indexOf('LAST FLOOR ' + bid + ' 측정 요약') === 0 && txt.indexOf('진행 중(중단)') > 0 && txt.indexOf('90초 완주 아님') > 0, '중단한 런은 완주로 기록하지 않음');
  await page.click('#btnCopy'); await sleep(200);
  const msg = await page.textContent('#copyMsg');
  C.ok(msg.length > 0, '요약 복사 버튼 응답', msg);
  await shot(page, 'stress_02_result_aborted');
  await page.keyboard.press('Escape'); await L.waitUi(page, 'menu');
  C.ok(true, '결과 화면 ESC → 설정 화면');
  await s.browser.close();
  return finish(s, C);
}

// ------------------------------------------------------------------
// 7. 90초 런 자동 진행(실제 이벤트). 결과는 사람 플레이 기록이 아니다.
// 페이지 안에서 다음 조작을 정한다(tests/helpers/bots.js의 이동 사격 봇과 같은 방식). 상태는 읽기만 한다.
function decideInPage(firedId) {
  const a = window.__LF.app, st = a.state, p = st.player, g = st.grid, cfg = st.cfg, h = st.hand;
  const B = window.__bot || (window.__bot = { claims: {}, last: 0, tgt: -1 });
  const fl = (x, y) => { const cx = Math.floor(x), cy = Math.floor(y); return cx >= 0 && cy >= 0 && cx < g.w && cy < g.h && g.tile[cy * g.w + cx] !== -1; };
  if (firedId != null) {
    const e = st.enemies.find((x) => x.id === firedId), d = e ? Math.hypot(e.x - p.x, e.y - p.y) : 4;
    B.claims[firedId] = st.time + (h.state === 'held' ? 0 : cfg.harvestTime + 0.05) + d / cfg.projSpeed + 0.2;
  }
  const out = { ui: a.ui, t: st.time, alive: p.status === 'alive', lock: p.moveLock, dir: [0, 0], hand: h.state, ready: st.time >= st.fireReadyAt, target: null, hcell: null, cand: !!st.candidate };
  if (!out.alive) return out;
  const DIRS = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  if (!p.moveLock && st.enemies.length > 0) {
    let best = 0, bs = -1e9;
    for (let k = 0; k < DIRS.length; k++) {
      const d = DIRS[k], len = Math.hypot(d[0], d[1]) || 1, ux = d[0] / len, uy = d[1] / len;
      let ok = true;
      if (k > 0) for (const s of [0.35, 0.7, 1.1, 1.6, 2.0]) {
        const x = p.x + ux * s, y = p.y + uy * s;
        if (!fl(x, y) || (d[0] && d[1] && (!fl(x, p.y) || !fl(p.x, y)))) { ok = false; break; }
      }
      if (!ok) continue;
      const nx = p.x + ux * 1.5, ny = p.y + uy * 1.5;
      let minD = 7; for (const e of st.enemies) minD = Math.min(minD, Math.hypot(e.x - nx, e.y - ny));
      let open = 0;
      for (let cy = Math.floor(ny) - 2; cy <= Math.floor(ny) + 2; cy++) for (let cx = Math.floor(nx) - 2; cx <= Math.floor(nx) + 2; cx++) if (fl(cx, cy)) open++;
      const wall = Math.min(3, nx, ny, cfg.mapW - nx, cfg.mapH - ny);
      const sc = minD * 1.5 + open * 0.12 + wall * 0.5 + (k === B.last ? 0.6 : 0) - (k === 0 ? 2 : 0);
      if (sc > bs) { bs = sc; best = k; }
    }
    B.last = best; out.dir = DIRS[best];
  }
  for (const id of Object.keys(B.claims)) if (B.claims[id] < st.time) delete B.claims[id];
  let target = null, td = 1e9;
  if (h.state !== 'empty' && B.tgt >= 0) { const e = st.enemies.find((x) => x.id === B.tgt); if (e) { target = e; td = Math.hypot(e.x - p.x, e.y - p.y); } }
  if (!target) for (const e of st.enemies) {
    if (!e.entered || B.claims[e.id]) continue;
    const d = Math.hypot(e.x - p.x, e.y - p.y);
    if (d < td) { td = d; target = e; }
  }
  if (!target || td > 8.5) { B.tgt = -1; return out; }
  B.tgt = target.id;
  const lead = td / cfg.projSpeed + 0.03, dt = 1 / cfg.tickHz;
  const c = window.__LF.toClient(target.x + (target.x - target.px) / dt * lead, target.y + (target.y - target.py) / dt * lead);
  out.target = { id: target.id, x: c.x, y: c.y, d: td };
  if (h.state === 'empty') {
    const len = Math.hypot(out.dir[0], out.dir[1]) || 1, ux = out.dir[0] / len, uy = out.dir[1] / len;
    let bd = 1e9, hc = null;
    for (let cy = Math.floor(p.y) - 2; cy <= Math.floor(p.y) + 2; cy++) for (let cx = Math.floor(p.x) - 2; cx <= Math.floor(p.x) + 2; cx++) {
      if (!fl(cx, cy) || (cx === Math.floor(p.x) && cy === Math.floor(p.y)) || (cx === p.lastSafeCx && cy === p.lastSafeCy)) continue;
      if (Math.hypot(cx + 0.5 - p.x, cy + 0.5 - p.y) > 1.7) continue;
      if ((out.dir[0] || out.dir[1]) && (cx + 0.5 - p.x) * ux + (cy + 0.5 - p.y) * uy > 0.2) continue;
      const d = Math.hypot(cx + 0.5 - target.x, cy + 0.5 - target.y);
      if (d < bd) { bd = d; hc = [cx, cy]; }
    }
    if (hc) out.hcell = window.__LF.toClient(hc[0] + 0.5, hc[1] + 0.5);
  }
  return out;
}
async function autoRun(opts) {
  const tag = opts.tag;
  const C = L.makeChecker('run_' + tag);
  const vdir = opts.video ? L.ensureDir(path.join(VIDEOS, '_tmp_' + tag)) : null;
  const s = await L.open({ width: opts.width || 1280, height: opts.height || 720, video: vdir, query: Q(Object.assign({ auto: 1, mode: 'slice', mute: 1 }, opts.preset)) });
  const page = s.page;
  await L.waitUi(page, 'playing');
  const down = {}; const KEY = { '1,0': 'KeyD', '-1,0': 'KeyA', '0,1': 'KeyS', '0,-1': 'KeyW' };
  const setDir = async (d) => {
    const want = {}; if (d[0]) want[KEY[d[0] + ',0']] = 1; if (d[1]) want[KEY['0,' + d[1]]] = 1;
    for (const k of Object.keys(down)) if (!want[k]) { await page.keyboard.up(k); delete down[k]; }
    for (const k of Object.keys(want)) if (!down[k]) { await page.keyboard.down(k); down[k] = 1; }
  };
  const mode = opts.preset.input;
  const shotsAt = (opts.shots || []).slice();
  let lastAct = 0, fired = null;
  for (;;) {
    const d = await page.evaluate(decideInPage, fired); fired = null;
    if (d.ui !== 'playing') break;
    if (shotsAt.length && d.t >= shotsAt[0]) { await shot(page, 'run_' + tag + '_t' + String(shotsAt.shift()).padStart(2, '0')); }
    if (!d.alive) { await setDir([0, 0]); await sleep(40); continue; }
    if (d.lock) await setDir([0, 0]); else await setDir(d.dir);
    const now = Date.now();
    if (d.target) {
      if (d.hand === 'held') {
        await page.mouse.move(d.target.x, d.target.y);
        if (d.ready && now - lastAct > 60) { await page.mouse.down(); await page.mouse.up(); lastAct = now; fired = d.target.id; }
      } else if (d.hand === 'empty' && now - lastAct > 90) {
        if (mode === 'A' || mode === 'B') {
          if (d.hcell) { await page.mouse.move(d.hcell.x, d.hcell.y); await sleep(20); if (mode === 'A') await page.keyboard.press('KeyE'); else { await page.mouse.down(); await page.mouse.up(); } lastAct = now; }
        } else if (d.cand) {
          await page.mouse.move(d.target.x, d.target.y); await sleep(20); await page.mouse.down(); await page.mouse.up(); lastAct = now;
          if (mode === 'C2') fired = d.target.id;
        }
      } else await page.mouse.move(d.target.x, d.target.y);
    }
    await sleep(12);
    if (opts.maxTime && d.t > opts.maxTime) break;
  }
  await setDir([0, 0]);
  if (!opts.maxTime) {
    await L.waitUi(page, 'result', 10000);
    await sleep(200);
    await shot(page, 'run_' + tag + '_result');
  }
  const a = await L.snap(page);
  const summary = opts.maxTime ? '' : await page.inputValue('#summary');
  C.ok(a.violations.length === 0, tag + ': 자체 검사 위반 0', a.violations.join('|'));
  C.ok(a.stats.maxEnemySpeed < 4.5 * 0.7 + 1e-6, tag + ': 적 최고 속도 < 플레이어', a.stats.maxEnemySpeed.toFixed(3));
  C.ok(a.stats.kills >= 3, tag + ': 자동 입력으로 처치가 일어남', 'kills ' + a.stats.kills + ' / t ' + a.time.toFixed(1));
  C.summary = summary; C.over = a.overReason; C.time = a.time;
  console.log(summary);
  await s.context.close();
  if (vdir) {
    const f = fs.readdirSync(vdir).filter((x) => x.endsWith('.webm'))[0];
    if (f) fs.renameSync(path.join(vdir, f), path.join(VIDEOS, opts.videoName + '.webm'));
    fs.rmSync(vdir, { recursive: true, force: true });
  }
  await s.browser.close();
  return finish(s, C);
}
// ------------------------------------------------------------------
// 4b. 넓은 추적 카메라 K2(조정 1라운드): 설정 화면에서 선택, 조준, 미니맵, HUD와 북쪽 문
async function scCameraK2() {
  const C = L.makeChecker('camera_k2');
  // 설정 화면의 버튼으로 고른다(주소 인자 아님)
  let s = await L.open({ query: Q({ mode: 'practice', input: 'A', fall: 'F2', mute: 1 }) });
  let page = s.page;
  await L.waitUi(page, 'menu');
  await page.click('[data-key=camera] [data-val=K2]'); await sleep(150);
  const help = await page.evaluate(() => document.querySelector('[data-help=camera]').textContent);
  C.ok(/12칸/.test(help), '설정 화면: 추적(넓게) 선택 시 설명 표시', help);
  await shot(page, 'k2_00_menu');
  await page.click('#btnStart'); await L.waitUi(page, 'playing'); await L.waitTicks(page, 5);
  let a = await L.snap(page);
  C.ok(a.preset.camera === 'K2' && Math.abs(a.cam.scale - 60) < 1e-6, '설정 화면에서 고른 K2 적용, 배율 60px/칸(1280×720, 세로 12칸)', a.preset.camera + ' ' + a.cam.scale);
  // 명세에서 직접 계산: 가로 21.33칸 → 카메라 중심 x는 9.667~10.333로 제한. 플레이어 (9.5,9.5) → 중심 (9.667, 9.5)
  // 가로 21.33칸 ≥ 경기장 22칸에 가까워 카메라 중심 x는 9.667~10.333로 제한된다. 플레이어 x 9.5 → 화면 왼쪽 끝 = 월드 -1
  const X2 = (wx) => (wx + 1) * 60, Y = (wy) => 360 + (wy - 9.5) * 60;
  await page.mouse.move(X2(11.5), Y(9.5)); await L.waitTicks(page, 3);
  await press(page, 'KeyE'); await L.waitTicks(page, 14);
  a = await L.snap(page);
  C.ok(a.hand === 'held' && a.handCell[0] === 11 && a.handCell[1] === 9 && await holeShown(page, 11, 9), 'K2 정지: 명세 좌표 (750,360) → 칸 (11,9) 채취', JSON.stringify(a.handCell));
  await page.mouse.click(X2(11.5), Y(9.5), { button: 'right' }); await L.waitTicks(page, 4);
  a = await L.snap(page);
  C.ok(a.hand === 'empty' && a.floor === 400, 'K2: 원위치 설치', a.hand + ' ' + a.floor);
  const mm = await page.evaluate(() => { const m = window.__LF.app.layout.minimap; return { x: m.x, y: m.y, pitch: m.pitch }; });
  const edge = async (wx, wy) => { const c = await pixel(page, mm.x + wx * mm.pitch, mm.y + wy * mm.pitch); return c[0] > 150 && c[1] > 150 && c[2] > 150; };
  C.ok(await edge(5, 3.5) && await edge(5, 15.5) && await edge(0, 8) && await edge(20, 8), 'K2 미니맵 회색 테두리 = 가시 범위(0~20, 3.5~15.5)');
  const inner = await pixel(page, mm.x + 5 * mm.pitch + 1, mm.y + 5 * mm.pitch + 1);
  C.ok(isGreen(inner), 'K2 미니맵 도트 녹색 유지', inner.join(','));
  await shot(page, 'k2_01_center');
  // 이동 중 조준: 누르는 순간의 화면 변환으로 기대 칸을 계산
  await page.evaluate(() => {
    window.__clicks = [];
    window.addEventListener('keydown', (ev) => {
      if (ev.code !== 'KeyE') return;
      const ap = window.__LF.app, c = ap.cam;
      window.__clicks.push({ mx: ap.input.mx, my: ap.input.my, scale: c.scale, ox: c.ox, oy: c.oy });
    }, true);
  });
  await page.mouse.move(700, 300);
  await page.keyboard.down('KeyW'); await L.waitTicks(page, 25);
  await press(page, 'KeyE'); await L.waitTicks(page, 2);
  const mid = await L.snap(page);
  await L.waitTicks(page, 14); await page.keyboard.up('KeyW');
  const ck = (await page.evaluate(() => window.__clicks))[0];
  const exp = [Math.floor((ck.mx - ck.ox) / ck.scale), Math.floor((ck.my - ck.oy) / ck.scale)];
  C.ok(mid.handCell && mid.handCell[0] === exp[0] && mid.handCell[1] === exp[1], 'K2 이동 중: 커서 아래 칸이 채취 대상', 'expected ' + exp + ' got ' + JSON.stringify(mid.handCell));
  // 맨 위로: 카메라가 멈추고 북쪽 문 표시가 시간 패널에 가리지 않는다
  await clickWorld(page, 15.5, (await L.snap(page)).player.y, 'left'); await L.waitTicks(page, 40);
  await hold(page, ['KeyW'], 200); await L.waitTicks(page, 6);
  a = await L.snap(page);
  C.ok(Math.abs(a.player.y - 0.3) < 1e-6, 'K2: 북쪽 벽에 막힘', a.player.y);
  const lay = await page.evaluate(() => { const l = window.__LF.app.layout, c = window.__LF.app.cam; return { top: l.top, mapTop: c.oy, doorTop: -0.9 * c.scale + c.oy, band: Math.max(l.status.y + l.status.h, l.top.y + l.top.h, l.minimap.panel.y + l.minimap.panel.h) }; });
  C.ok(Math.abs(lay.mapTop - 130) < 1e-6 && lay.band === 130 && lay.doorTop > lay.top.y + lay.top.h, 'K2 맨 위: HUD 띠 아래 끝(130px) = 맵 첫 줄 위 끝, 북쪽 문 표시가 시간 패널 아래쪽에 보임', JSON.stringify(lay));
  C.ok(await edge(5, 0) && await edge(5, 12 - 130 / 60) && await edge(0, 5) && await edge(20, 5), 'K2 맨 위 미니맵 테두리 = (0~20, 0~9.83)');
  await page.mouse.move(X2(3.5), 130 + 60 * 3.5); await L.waitTicks(page, 3);
  await shot(page, 'k2_02_top');
  // 왼쪽 위 구석
  await hold(page, ['KeyA'], 200); await L.waitTicks(page, 6);
  await page.mouse.move(X2(1.5), 130 + 1.5 * 60); await L.waitTicks(page, 3);   // 월드 (1.5,1.5): 맵 첫 줄 위 끝이 화면 y 130
  await press(page, 'KeyE'); await L.waitTicks(page, 14);
  a = await L.snap(page);
  const pc = await page.evaluate(() => { const ap = window.__LF.app, c = ap.cam, p = ap.state.player; const x = p.x * c.scale + c.ox, y = p.y * c.scale + c.oy; return { x, y, under: ap.layout.blockRects.some((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) }; });
  C.ok(a.hand === 'held' && a.handCell[0] === 1 && a.handCell[1] === 1, 'K2 구석: 명세 좌표 → 칸 (1,1) 채취', JSON.stringify(a.handCell));
  C.ok(!pc.under && pc.y > 130, 'K2 왼쪽 위 구석: 플레이어가 HUD 패널 아래로 들어가지 않음', JSON.stringify(pc));
  await shot(page, 'k2_03_corner');
  await s.browser.close(); C.ok(s.errors.length === 0 && s.blocked.length === 0, 'K2 콘솔 오류 0, 외부 요청 0', s.errors.join('|'));

  // 다른 해상도: 1920×1080과 사용자 창 크기(1619×910)에서 배치 확인
  for (const [w, h] of [[1920, 1080], [1619, 910]]) {
    s = await L.open({ width: w, height: h, query: Q({ auto: 1, mode: 'slice', input: 'C1', camera: 'K2', fall: 'F2', holeSlow: 1, mute: 1 }) });
    page = s.page;
    await L.waitUi(page, 'playing');
    await hold(page, ['KeyW'], 150);
    await page.waitForFunction(() => window.__LF.app.state.time > 5, null, { timeout: 20000 });
    const l2 = await page.evaluate(() => { const l = window.__LF.app.layout, c = window.__LF.app.cam, a2 = window.__LF.app; const p = a2.state.player; return { vw: a2.vw, vh: a2.vh, top: l.top, status: l.status, mini: l.minimap.panel, mapTop: c.oy, band: Math.max(l.status.y + l.status.h, l.top.y + l.top.h, l.minimap.panel.y + l.minimap.panel.h), py: p.y * c.scale + c.oy, pyWorld: p.y, rows: a2.vh / c.scale }; });
    C.ok(Math.abs(l2.rows - 12) < 1e-6 && l2.pyWorld < 1 && Math.abs(l2.mapTop - l2.band) < 1e-6 && l2.py > l2.band && l2.status.x + l2.status.w < l2.top.x && l2.top.x + l2.top.w < l2.mini.x,
      'K2 ' + w + '×' + h + ': 세로 12칸, 맨 위에서 HUD 띠가 맵을 덮지 않고 패널끼리 겹침 없음', JSON.stringify(l2));
    await shot(page, 'k2_04_' + w + 'x' + h + '_top');
    await s.browser.close(); C.ok(s.errors.length === 0, 'K2 ' + w + '×' + h + ' 콘솔 오류 0', s.errors.join('|'));
  }
  // 스폰 예고가 HUD 패널에 가려지는 위치: 플레이어가 오른쪽 아래에 있으면 동쪽 문이 미니맵 패널 아래에 놓인다.
  // 이때 패널 바로 아래에 예고 화살표가 보여야 한다(p1-b1에서는 화면 밖 문에만 화살표가 있었다).
  for (const camMode of ['K2', 'K1']) {
    s = await L.open({ query: Q({ auto: 1, mode: 'slice', input: 'C1', camera: camMode, fall: 'F2', mute: 1, cfg: 'playerMaxHp:100000000' }) });
    page = s.page;
    await L.waitUi(page, 'playing');
    // K2는 오른쪽 아래 구석(화면 위 끝 = 9번째 줄), K1은 오른쪽 벽의 13.6번째 줄 근처(화면 위 끝 = 9.1번째 줄)
    await page.keyboard.down('KeyD');
    await page.waitForFunction(() => window.__LF.app.state.player.x > 19.6, null, { timeout: 20000 });
    await page.keyboard.up('KeyD'); await page.keyboard.down('KeyS');
    await page.waitForFunction((yMin) => window.__LF.app.state.player.y > yMin, camMode === 'K2' ? 19.6 : 13.5, { timeout: 20000 });
    await page.keyboard.up('KeyS');
    // 동쪽 문(id 1)의 예고가 켜져 있고 끝나기까지 0.5초 넘게 남은 순간을 기다린다
    await page.waitForFunction(() => {
      const st = window.__LF.app.state;
      for (let i = st.spawnIdx; i < st.schedule.length; i++) {
        const sp = st.schedule[i];
        if (sp.t - st.cfg.spawnWarn > st.time) break;
        if (sp.door === 1 && sp.t - st.time > 0.5) return true;
      }
      return false;
    }, null, { timeout: 60000 });
    const g = await page.evaluate(() => {
      const ap = window.__LF.app, c = ap.cam, l = ap.layout, d = ap.state.doors[1];
      const sx = d.x * c.scale + c.ox, sy = d.y * c.scale + c.oy, m = l.minimap.panel;
      const cv = document.getElementById('cv'), ctx = cv.getContext('2d');
      // 패널 아래 60px 띠에서 주황색(예고 화살표) 픽셀 수를 센다
      const x0 = Math.round((m.x - 10) * ap.dpr), y0 = Math.round((m.y + m.h + 2) * ap.dpr), w = Math.round((m.w + 20) * ap.dpr), h = Math.round(70 * ap.vh / 1080 * ap.dpr);
      const img = ctx.getImageData(x0, y0, Math.min(w, cv.width - x0), h).data;
      let amber = 0;
      for (let i = 0; i < img.length; i += 4) if (img[i] > 150 && img[i + 1] > 90 && img[i + 1] < 200 && img[i + 2] < 110) amber++;
      return { doorInPanel: sx >= m.x && sx <= m.x + m.w && sy >= m.y && sy <= m.y + m.h, sx, sy, panel: m, amber };
    });
    C.ok(g.doorInPanel && g.amber > 150, camMode + ': 미니맵 패널에 가려진 동쪽 문의 스폰 예고 화살표가 패널 아래에 보임', JSON.stringify(g));
    await shot(page, 'warn_covered_door_' + camMode);
    await s.browser.close(); C.ok(s.errors.length === 0, camMode + ' 가려진 문 예고: 콘솔 오류 0', s.errors.join('|'));
  }
  fs.writeFileSync(path.join(RESULTS, C.name + '.json'), JSON.stringify(C, null, 1));
  return C;
}

const RUNS = {
  run_A: { tag: 'A_K1_F2', preset: { input: 'A', camera: 'K1', fall: 'F2' }, shots: [30, 75] },
  run_C1: { tag: 'C1_K1_F2', preset: { input: 'C1', camera: 'K1', fall: 'F2' }, shots: [30, 75] },
  run_C2: { tag: 'C2_K1_F2', preset: { input: 'C2', camera: 'K1', fall: 'F2' }, shots: [12, 30, 55, 75, 88] },
  run_B: { tag: 'B_K1_F2', preset: { input: 'B', camera: 'K1', fall: 'F2' }, shots: [45] },
  run_K3: { tag: 'C2_K3_F2', preset: { input: 'C2', camera: 'K3', fall: 'F2' }, shots: [30, 60, 85] },
  run_K2: { tag: 'C1_K2_F2_holeSlow', preset: { input: 'C1', camera: 'K2', fall: 'F2', holeSlow: 1 }, shots: [15, 30, 60, 85] },
  run_K2_1080: { tag: 'C2_K2_F2_1080p', preset: { input: 'C2', camera: 'K2', fall: 'F2' }, shots: [30, 70], width: 1920, height: 1080 },
  run_F1: { tag: 'C2_K1_F1', preset: { input: 'C2', camera: 'K1', fall: 'F1' }, shots: [45] },
  run_slow: { tag: 'C2_K1_F2_holeSlow', preset: { input: 'C2', camera: 'K1', fall: 'F2', holeSlow: 1 }, shots: [60] },
  run_terrain: { tag: 'C2_K1_F2_terrain', preset: { input: 'C2', camera: 'K1', fall: 'F2', terrain: 1 }, shots: [20, 60] },
  run_1080: { tag: 'C2_K1_F2_1080p', preset: { input: 'C2', camera: 'K1', fall: 'F2' }, shots: [40, 80], width: 1920, height: 1080 },
  video_C2: { tag: 'video_C2_K1', preset: { input: 'C2', camera: 'K1', fall: 'F2' }, video: true, videoName: 'run_C2_K1_F2_first35s_auto_input', maxTime: 35 },
  video_K3: { tag: 'video_C2_K3', preset: { input: 'C2', camera: 'K3', fall: 'F2' }, video: true, videoName: 'run_C2_K3_F2_first30s_auto_input', maxTime: 30 },
  video_K2: { tag: 'video_C1_K2', preset: { input: 'C1', camera: 'K2', fall: 'F2', holeSlow: 1 }, video: true, videoName: 'run_C1_K2_F2_holeSlow_first30s_auto_input', maxTime: 30 },
  video_A: { tag: 'video_A_K1', preset: { input: 'A', camera: 'K1', fall: 'F2' }, video: true, videoName: 'run_A_K1_F2_first25s_auto_input', maxTime: 25 },
};

// ------------------------------------------------------------------
// 8. 조작 시연 영상(연습 모드): 채취 → 운반 → 원위치 설치 → 투척 → 추락·복귀
async function scDemoVideo() {
  const C = L.makeChecker('demo_video');
  const vdir = L.ensureDir(path.join(VIDEOS, '_tmp_demo'));
  const s = await L.open({ video: vdir, query: Q({ auto: 1, mode: 'practice', input: 'A', camera: 'K1', fall: 'F2', mute: 1 }) });
  const page = s.page;
  await L.waitUi(page, 'playing');
  const glide = async (wx, wy) => { const c = await L.toClient(page, wx, wy); await page.mouse.move(c.x, c.y, { steps: 12 }); await sleep(150); };
  await glide(12.5, 9.5); await sleep(400);
  await hold(page, ['KeyD'], 40); await hold(page, ['KeyS'], 30); await hold(page, ['KeyA', 'KeyW'], 45); await sleep(300);
  let p = (await L.snap(page)).player; let cx = Math.floor(p.x), cy = Math.floor(p.y);
  await glide(cx + 1.5, cy + 0.5); await press(page, 'KeyE'); await sleep(600);
  await hold(page, ['KeyW'], 50); await sleep(300); await hold(page, ['KeyS'], 50); await sleep(200);
  await glide(cx + 1.5, cy + 0.5); await page.mouse.click((await L.toClient(page, cx + 1.5, cy + 0.5)).x, (await L.toClient(page, cx + 1.5, cy + 0.5)).y, { button: 'right' }); await sleep(600);
  await glide(cx + 0.5, cy + 1.5); await press(page, 'KeyE'); await sleep(500);
  await glide(cx + 5.5, cy - 2.5); await sleep(200); await page.mouse.down(); await page.mouse.up(); await sleep(800);
  await glide(cx + 0.5, cy + 3.5);
  await page.keyboard.down('KeyS'); await sleep(1500); await page.keyboard.up('KeyS'); await sleep(800);
  const a = await L.snap(page);
  C.ok(a.stats.places === 1 && a.stats.shots === 1 && a.stats.falls.length === 1 && a.player.hp === 65, '시연 순서대로 동작(설치 1, 투척 1, 추락 1)');
  await s.context.close();
  const f = fs.readdirSync(vdir).filter((x) => x.endsWith('.webm'))[0];
  if (f) fs.renameSync(path.join(vdir, f), path.join(VIDEOS, 'demo_practice_harvest_carry_place_throw_fall_auto_input.webm'));
  fs.rmSync(vdir, { recursive: true, force: true });
  await s.browser.close();
  return finish(s, C);
}

// ------------------------------------------------------------------
// 9. 성능: 적 상한(40) 상태 프레임 시간. 헤드리스·소프트웨어 렌더링이므로 사용자 PC를 대표하지 않는다.
async function scPerf(width, height, seconds) {
  const C = L.makeChecker('perf_' + width + 'x' + height);
  const s = await L.open({ width, height, query: Q({ auto: 1, mode: 'slice', input: 'C2', camera: 'K1', fall: 'F2', mute: 1, cfg: 'playerMaxHp:100000000,sliceLength:' + (70 + seconds) }) });
  const page = s.page;
  await L.waitUi(page, 'playing');
  await page.mouse.move(width * 0.6, height * 0.4);
  await page.waitForFunction(() => window.__LF.app.state.enemies.length >= 40, null, { timeout: 120000 });
  await page.evaluate(() => {
    window.__ft = []; let last = null;
    const f = (ts) => { if (last != null) window.__ft.push(ts - last); last = ts; window.__raf = requestAnimationFrame(f); };
    window.__raf = requestAnimationFrame(f);
  });
  const t0 = (await L.snap(page)).time;
  await sleep(1500); await shot(page, 'perf_' + width + 'x' + height + '_40_enemies');
  await sleep(seconds * 1000 - 1500);
  const r = await page.evaluate(() => { cancelAnimationFrame(window.__raf); const a = window.__ft.slice().sort((x, y) => x - y); const n = a.length; const sum = a.reduce((x, y) => x + y, 0);
    return { n, avg: sum / n, p50: a[n >> 1], p95: a[Math.floor(n * 0.95)], p99: a[Math.floor(n * 0.99)], max: a[n - 1], over20: a.filter((x) => x > 20).length / n, over34: a.filter((x) => x > 34).length / n,
      enemies: window.__LF.app.state.enemies.length, simTime: window.__LF.app.state.time, mem: performance.memory ? performance.memory.usedJSHeapSize : null }; });
  r.simElapsed = r.simTime - t0; r.wall = seconds;
  C.perf = r;
  C.ok(r.enemies === 40, '적 40 유지', r.enemies);
  C.ok(Math.abs(r.simElapsed - seconds) < seconds * 0.03 + 0.5, '시뮬레이션 시간이 실제 시간과 일치(느려지지 않음)', r.simElapsed.toFixed(1) + 's / ' + seconds + 's');
  console.log(JSON.stringify(r));
  const a = await L.snap(page);
  C.ok(a.violations.length === 0, '자체 검사 위반 0');
  await s.browser.close();
  return finish(s, C);
}

// 10. 시간 종료 흐름(짧게 줄인 런)과 결과 화면
async function scTimeup() {
  const C = L.makeChecker('timeup');
  const s = await L.open({ query: Q({ auto: 1, mode: 'slice', input: 'C2', camera: 'K1', fall: 'F2', mute: 1, cfg: 'sliceLength:5' }) });
  const page = s.page;
  await L.waitUi(page, 'result', 15000);
  const a = await L.snap(page);
  const title = await page.textContent('#resultTitle'), txt = await page.inputValue('#summary');
  C.ok(a.overReason === 'time' && Math.abs(a.time - 5) < 1e-6, '정해진 시간에 런 종료(시험용으로 5초로 줄임)', a.time);
  C.ok(title.indexOf('완주') >= 0 && txt.indexOf('시험용 수치 변경 적용됨') > 0, '완주 결과 화면, 수치 변경 사실이 요약에 표시됨', title);
  await shot(page, 'timeup_result');
  await s.browser.close();
  return finish(s, C);
}

// 11. 소리 코드 실행, 한글 입력 상태의 키, 고해상도 배율, 버튼 포커스
async function scMisc() {
  const C = L.makeChecker('misc');
  const countAudio = () => {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    window.__osc = 0; window.__noise = 0;
    const o = AC.prototype.createOscillator, b = AC.prototype.createBufferSource;
    AC.prototype.createOscillator = function () { window.__osc++; return o.apply(this, arguments); };
    AC.prototype.createBufferSource = function () { window.__noise++; return b.apply(this, arguments); };
  };
  let s = await L.open({ query: Q({ auto: 1, mode: 'slice', input: 'C2', camera: 'K1', fall: 'F2' }), init: countAudio });
  let page = s.page;
  await L.waitUi(page, 'playing');
  await L.moveTo(page, 12.5, 9.5);
  let e = await firstEnemy(page);
  await L.moveTo(page, e.x, e.y); await L.waitTicks(page, 3);
  await page.mouse.down(); await page.mouse.up();
  await page.waitForFunction(() => window.__LF.app.state.stats.kills >= 1, null, { timeout: 5000 });
  await L.waitTicks(page, 5);
  let au = await page.evaluate(() => ({ osc: window.__osc, noise: window.__noise, state: window.__LF.app.audio.ctx ? window.__LF.app.audio.ctx.state : 'none', muted: window.__LF.app.audio.muted }));
  C.ok(au.state === 'running' && au.muted === false, '소리: 첫 입력 후 오디오 컨텍스트 동작', au.state);
  C.ok(au.osc >= 2 && au.noise >= 2, '소리: 투척음·타격음 합성 코드 실행(발진기 ' + au.osc + ', 잡음 ' + au.noise + ')');
  await page.keyboard.press('KeyM');
  const before = au.osc;
  e = await firstEnemy(page);
  await L.moveTo(page, e.x, e.y); await L.waitTicks(page, 3); await page.mouse.down(); await page.mouse.up(); await L.waitTicks(page, 40);
  au = await page.evaluate(() => ({ osc: window.__osc, shots: window.__LF.app.state.stats.shots }));
  C.ok(au.osc === before && au.shots >= 2, '음소거(M) 중에는 소리를 만들지 않음', 'osc ' + au.osc + ' shots ' + au.shots);
  await s.browser.close(); C.ok(s.errors.length === 0, '소리 켠 상태: 콘솔 오류 0', s.errors.join('|'));

  // 추락음 + 한글 입력 상태(키 값이 Process로 오는 경우)에서도 물리 키로 동작
  s = await L.open({ query: Q({ auto: 1, mode: 'practice', input: 'A', camera: 'K1', fall: 'F2' }), init: countAudio });
  page = s.page;
  await L.waitUi(page, 'playing');
  await page.mouse.click(640, 200); await L.waitTicks(page, 3);     // 첫 입력(소리 허용)
  await L.moveTo(page, 10.5, 9.5); await L.waitTicks(page, 3);
  await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE', key: 'Process', keyCode: 229, bubbles: true })));
  await L.waitTicks(page, 14);
  let a = await L.snap(page);
  C.ok(a.hand === 'held' && a.handCell[0] === 10, '한글 입력 상태를 흉내 낸 키 이벤트(key=Process, code=KeyE)로 채취', a.hand);
  await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyD', key: 'Process', keyCode: 229, bubbles: true })));
  await page.waitForFunction(() => window.__LF.app.state.stats.falls.length >= 1, null, { timeout: 5000 });
  await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyD', key: 'Process', keyCode: 229, bubbles: true })));
  await L.waitTicks(page, 10);
  au = await page.evaluate(() => ({ osc: window.__osc }));
  C.ok(au.osc >= 1, '소리: 추락음 합성 코드 실행', 'osc ' + au.osc);
  await s.browser.close(); C.ok(s.errors.length === 0, '한글 입력 흉내: 콘솔 오류 0', s.errors.join('|'));

  // 화면 배율(윈도우 125~200% 배율, 고해상도 모니터)
  for (const scale of [1.5, 2]) {
    s = await L.open({ scale, query: Q({ auto: 1, mode: 'practice', input: 'A', camera: 'K1', mute: 1 }) });
    page = s.page;
    await L.waitUi(page, 'playing');
    const cw = await page.evaluate(() => document.getElementById('cv').width);
    await harvestE(page, 10, 8);
    a = await L.snap(page);
    C.ok(cw === Math.round(1280 * scale) && a.hand === 'held' && await holeShown(page, 10, 8), '화면 배율 ' + scale + ': 선명도용 내부 해상도 ' + cw + 'px, 클릭 좌표 일치');
    if (scale === 2) await shot(page, 'misc_dpr2_1280x720');
    await s.browser.close(); C.ok(s.errors.length === 0, '배율 ' + scale + ': 콘솔 오류 0', s.errors.join('|'));
  }

  // 버튼 포커스: 시작 버튼을 누른 뒤 플레이 중 Enter·Space가 런을 다시 시작시키지 않는다
  s = await L.open({ query: 'mute=1' });
  page = s.page;
  await page.click('[data-key=input] [data-val=C1]');
  await page.click('#btnStart');
  await L.waitUi(page, 'playing'); await L.waitTicks(page, 30);
  await page.keyboard.press('Enter'); await page.keyboard.press('Space'); await L.waitTicks(page, 30);
  a = await L.snap(page);
  const sel = await page.evaluate(() => window.__LF.app.sel.input + '/' + window.__LF.app.ui);
  C.ok(a.tick >= 60 && sel === 'C1/playing', '플레이 중 Enter·Space가 숨은 버튼을 누르지 않음', 'tick ' + a.tick + ' ' + sel);
  await s.browser.close(); C.ok(s.errors.length === 0, '포커스: 콘솔 오류 0', s.errors.join('|'));
  fs.writeFileSync(path.join(RESULTS, C.name + '.json'), JSON.stringify(C, null, 1));
  return C;
}

const SCENARIOS = {
  timeup: scTimeup, misc: scMisc,
  basics: scBasics, fall: scFall, combat: scCombat, camera: scCamera, camera_k2: scCameraK2, screens: scScreens, stress: scStress, demo: scDemoVideo,
  perf720: () => scPerf(1280, 720, 60), perf1080: () => scPerf(1920, 1080, 300),
};
for (const k of Object.keys(RUNS)) SCENARIOS[k] = () => autoRun(RUNS[k]);

(async () => {
  const names = process.argv.slice(2);
  const list = names.length === 0 || names[0] === 'all' ? Object.keys(SCENARIOS) : names;
  let failed = 0;
  for (const n of list) {
    if (!SCENARIOS[n]) { console.log('unknown scenario ' + n); failed++; continue; }
    console.log('== ' + n);
    try { const r = await SCENARIOS[n](); failed += r.failed; console.log('== ' + n + ': ' + (r.checks.length - r.failed) + ' pass, ' + r.failed + ' fail'); }
    catch (err) { failed++; console.log('== ' + n + ': ERROR ' + (err && err.stack || err)); fs.writeFileSync(path.join(RESULTS, n + '.error.txt'), String(err && err.stack || err)); }
  }
  process.exit(failed ? 1 : 0);
})();
