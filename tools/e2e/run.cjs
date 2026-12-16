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
// 회전(고정 반경 원) 궤적 위의 점. 시험 쪽에서 명세 값으로 따로 계산한다(게임 코드의 함수를 부르지 않는다):
// 겨눈 방향에서 시작해 화면에서 시계 방향으로 한 바퀴, 반경 1.2칸 고정(p2-a3). f = 0(시작) ~ 1(끝). dir = -1이면 반시계, rr은 다른 반경
const ORBIT_R = 1.2, ORBIT_TICKS = 21, SPIN_R = 0.60;
function circlePt(P, aim, f, dir, rr) {
  const a0 = Math.atan2(aim[1] - P.y, aim[0] - P.x), a = a0 + (dir || 1) * Math.PI * 2 * f, r = rr || ORBIT_R;
  return [P.x + Math.cos(a) * r, P.y + Math.sin(a) * r];
}
// 월드 좌표의 가로 한 줄(wx0~wx1, 높이 wy)을 화면 픽셀 단위로 읽는다
function rowColors(page, wy, wx0, wx1) {
  return page.evaluate(([y, x0, x1]) => {
    const ap = window.__LF.app, c = ap.cam, cv = document.getElementById('cv'), ctx = cv.getContext('2d');
    const sx0 = Math.round((x0 * c.scale + c.ox) * ap.dpr), sx1 = Math.round((x1 * c.scale + c.ox) * ap.dpr), sy = Math.round((y * c.scale + c.oy) * ap.dpr);
    const d = ctx.getImageData(sx0, sy, Math.max(1, sx1 - sx0), 1).data, out = [];
    for (let i = 0; i < d.length; i += 4) out.push([d[i], d[i + 1], d[i + 2]]);
    return out;
  }, [wy, wx0, wx1]);
}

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
  // 채취 전에는 커서가 가리킨 그 칸이 채취 후보라 붉게 칠해져 있다(p2-a2)
  C.ok(isRed(before) && isDark(after), '화면에서도 붉게 표시된 채취 후보 칸이 구멍으로 바뀜', before + ' → ' + after);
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
  await L.moveTo(page, pcx + 0.5, pcy - 1.5); await L.waitTicks(page, 3);     // 방금 놓은 칸이 채취 후보(붉은색)로 칠해지지 않게 커서를 옮긴다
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
  await L.moveTo(page, qx + 0.5, qy - 1.5); await L.waitTicks(page, 3);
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
  // 트랙패드처럼 작은 휠 값이 잇달아 올 때: 한 번 쓸면 한 번만 바뀐다(실제 기기가 아니라 같은 모양의 이벤트로 확인)
  const wheelBurst = (n, dy) => page.evaluate(([cnt, v]) => { const cv = document.getElementById('cv'); for (let i = 0; i < cnt; i++) cv.dispatchEvent(new WheelEvent('wheel', { deltaY: v, deltaMode: 0, bubbles: true, cancelable: true })); }, [n, dy]);
  const wh0 = (await L.snap(page)).stats.modeSwitches;
  await wheelBurst(40, 4); await L.waitTicks(page, 6);
  const wh1 = (await L.snap(page)).stats.modeSwitches;
  await sleep(400);
  await wheelBurst(5, 4); await L.waitTicks(page, 6);
  const wh2 = (await L.snap(page)).stats.modeSwitches;
  await sleep(400);
  await page.evaluate(() => document.getElementById('cv').dispatchEvent(new WheelEvent('wheel', { deltaY: 3, deltaMode: 1, bubbles: true, cancelable: true }))); await L.waitTicks(page, 6);
  const wh3 = (await L.snap(page)).stats.modeSwitches;
  C.ok(wh1 - wh0 === 1 && wh2 === wh1 && wh3 - wh2 === 1, '작은 휠 값 40개(합 160) = 전환 1번, 작은 값 5개(합 20) = 전환 없음, 줄 단위 3줄 = 전환 1번', [wh0, wh1, wh2, wh3].join(' → '));
  await press(page, 'Numpad1'); await L.waitTicks(page, 3);
  C.ok((await L.snap(page)).mode === 'normal', '숫자 패드 1 → 일반');
  // 길게 눌러도 반복되지 않는다(전환음 요청 수로 확인)
  const sw0 = (await L.snap(page)).audio.calls.switch;
  await page.keyboard.down('Digit2'); await sleep(700); await page.keyboard.up('Digit2'); await L.waitTicks(page, 3);
  z = await L.snap(page);
  C.ok(z.mode === 'spin' && z.audio.calls.switch === sw0 + 1 && z.stats.modeSwitches >= 5, '키를 길게 눌러도 한 번만 처리', 'switch ' + z.audio.calls.switch);
  // 들고 있는 동안 전환: 든 발판은 그대로, 조준선과 든 발판 색이 바뀐다
  await page.mouse.down(); await page.mouse.up(); await L.waitTicks(page, 16);
  await shot(page, 'combat_06_held_spin_preview');
  await press(page, 'Digit1'); await L.waitTicks(page, 3);
  z = await L.snap(page);
  C.ok(z.hand === 'held' && z.mode === 'normal', '들고 있는 동안 전환해도 발판은 그대로');
  await shot(page, 'combat_07_held_normal_band');
  // 회전(고정 원) 한 발: 내 둘레 1.2칸의 궤적 위에 고속 셋과 중장갑 하나. 닿는 띠 밖(2.5칸)에 일반 하나, 궤적 위지만 네 번째 명중 뒤에 올 자리에 일반 하나
  const P0 = z.player, aimPt = [P0.x + 3, P0.y];
  await L.moveTo(page, aimPt[0], aimPt[1]); await L.waitTicks(page, 3);
  const off = circlePt(P0, aimPt, 0.30, 1, 2.5), late = circlePt(P0, aimPt, 0.85);      // late: 시작 자리의 발판과는 겹치지 않고(1.09칸 떨어짐), 중장갑보다 나중에 닿는 자리
  await stage(page, [['fast', ...circlePt(P0, aimPt, 0.15)], ['fast', ...circlePt(P0, aimPt, 0.35)], ['fast', ...circlePt(P0, aimPt, 0.55)], ['heavy', ...circlePt(P0, aimPt, 0.75)], ['normal', off[0], off[1]], ['normal', late[0], late[1]]]);
  await press(page, 'Digit2'); await L.waitTicks(page, 2);
  await shot(page, 'combat_07b_spin_staged_preview');
  await page.mouse.down(); await page.mouse.up();
  await sleep(110); await shot(page, 'combat_07c_spin_in_flight');
  await page.waitForFunction(() => window.__LF.app.state.projectiles.length === 0 && window.__LF.app.state.stats.shots >= 1, null, { timeout: 5000 });
  z = await L.snap(page);
  C.ok(z.stats.byMode.spin.shots === 1 && z.stats.byMode.spin.hits === 4 && z.stats.kills === 3 && z.stats.multiKillShots === 1 && z.stats.bestMultiKill === 3 && z.floor === 399,
    '회전 한 발(발판 1장): 내 둘레의 4마리를 맞히고 고속 3마리 처치, 다중 처치 기록', JSON.stringify(z.stats.byMode.spin) + ' kills ' + z.stats.kills);
  const hv = z.enemies.find((x) => x.type === 'heavy'), byst = z.enemies.filter((x) => x.type === 'normal');
  C.ok(hv && hv.hp === 185 && z.audio.calls.hitHeavy === 1 && z.audio.calls.kill === 3, '중장갑은 65만 받고 살아남음(둔탁한 타격음 1), 처치음 3', hv ? hv.hp : 'none');
  C.ok(byst.length === 2 && byst.every((x) => x.hp === 100) && z.stats.spinEnds.hits === 1 && z.stats.spinEnds.time === 0 && z.player.x === P0.x && z.player.y === P0.y, '닿는 띠 밖의 적과 네 번째 명중 뒤 자리의 적은 맞지 않음(범위 동시 피해가 아님), 네 번째 명중에서 끝남, 플레이어는 밀리지 않음', byst.map((x) => x.hp).join(',') + ' ' + JSON.stringify(z.stats.spinEnds));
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
// 3b. 화면 표시(T-A05): 조준선(빈손 없음·채취 중 서서히·방식별 폭과 사거리), 채취 후보 강조, 첫 보유 안내,
//     맵 구석·가장자리 8곳 × 해상도 2종의 화면 배치. 브라우저 시계를 시험이 직접 넘긴다(프레임 단위).
async function sampleWorld(page, pts) {
  return page.evaluate((arr) => {
    const a = window.__LF.app, c = a.cam, cv = document.getElementById('cv'), ctx = cv.getContext('2d');
    return arr.map(([wx, wy]) => { const d = ctx.getImageData(Math.round((wx * c.scale + c.ox) * a.dpr), Math.round((wy * c.scale + c.oy) * a.dpr), 1, 1).data; return [d[0], d[1], d[2]]; });
  }, pts);
}
const cdiff = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
async function scHud() {
  const C = L.makeChecker('hud');
  const adv = L.adv;
  // 조준 방향은 +x. 플레이어는 (2.5, 9.5). 화면에는 x -1~15가 보여 사거리 10칸까지 확인할 수 있다.
  const DIST = [3.3, 5.3, 6.7, 7.3, 8.7, 9.3, 9.7, 10.3];
  // 일반·관통은 직선 띠(a1과 같음). 회전은 원 안내라 따로 확인한다.
  const SPEC = { normal: { r: 0.25, R: 9 }, pierce: { r: 0.20, R: 10 } };
  const P = { x: 2.5, y: 9.5 };
  const yellowish = (c) => c[0] > c[2] + 20 && c[0] > 110;           // 회전 색(노랑)에 가까운 점. 바닥(푸른색)·틈(검정)·구멍은 아니다
  // 플레이어 둘레 반경 rr의 원 위(시작 원과 화살촉 둘레는 빼고)에서 노란 점의 비율. 가운데 길은 점선이라 전부는 아니다
  const ringShare = async (page, aim, rr) => {
    const S = circlePt(P, aim, 0), A = circlePt(P, aim, 0.25), pts = [];
    for (let i = 0; i < 360; i++) { const q = circlePt(P, aim, i / 360, 1, rr); if (Math.hypot(q[0] - S[0], q[1] - S[1]) < 0.75 || Math.hypot(q[0] - A[0], q[1] - A[1]) < 0.40) continue; pts.push(q); }
    const cs = await sampleWorld(page, pts);
    return cs.filter(yellowish).length / cs.length;
  };
  // 시작 자리 원(중심 c, 반경 0.60)의 테두리 위에서 노란 점의 비율
  const outlineShare = async (page, c) => {
    const pts = []; for (let i = 0; i < 16; i++) { const a = (i + 0.5) / 16 * Math.PI * 2; pts.push([c[0] + Math.cos(a) * SPIN_R, c[1] + Math.sin(a) * SPIN_R]); }
    const cs = await sampleWorld(page, pts);
    return cs.filter(yellowish).length / cs.length;
  };
  // 도는 방향 화살촉: 궤적의 1/4 지점(dir 1 시계, -1 반시계)에서 길을 따라 0.1칸 뒤, 길 양옆 0.07칸 자리가 둘 다 노란가
  const arrowAt = async (page, aim, dir) => {
    const q = circlePt(P, aim, 0.25 - 0.1 / (2 * Math.PI * ORBIT_R), dir), u = [(q[0] - P.x) / ORBIT_R, (q[1] - P.y) / ORBIT_R];
    const cs = await sampleWorld(page, [[q[0] + u[0] * 0.07, q[1] + u[1] * 0.07], [q[0] - u[0] * 0.07, q[1] - u[1] * 0.07]]);
    return cs.every(yellowish);
  };
  // 띠의 위쪽 가장자리 선, 띠 안쪽(옅은 채움), 띠 바깥
  const edgePts = (r) => DIST.map((d) => [P.x + d, P.y - r]);
  const checkBand = async (page, base, mode, label) => {
    const sp = SPEC[mode];
    const now = { edge: await sampleWorld(page, edgePts(sp.r)), inside: await sampleWorld(page, [[P.x + 5.3, P.y - sp.r + 0.08]]), outside: await sampleWorld(page, [[P.x + 5.3, P.y - sp.r - 0.12]]) };
    const b = { edge: base[mode].edge, inside: base[mode].inside, outside: base[mode].outside };
    let ok = true; const det = [];
    DIST.forEach((d, i) => {
      const df = cdiff(now.edge[i], b.edge[i]);
      det.push(d + ':' + df);
      if (d < sp.R - 0.2 && df < 12) ok = false;
      if (d > sp.R + 0.2 && df > 2) ok = false;
    });
    const dIn = cdiff(now.inside[0], b.inside[0]), dOut = cdiff(now.outside[0], b.outside[0]);
    C.ok(ok && dIn >= 6 && dOut <= 2, label + ': 조준 띠가 폭 ±' + sp.r + '칸, 사거리 ' + sp.R + '칸으로 그려짐', det.join(' ') + ' / 안 ' + dIn + ' 밖 ' + dOut);
    return now;
  };
  const baseline = async (page) => {
    const o = {};
    for (const m of Object.keys(SPEC)) o[m] = { edge: await sampleWorld(page, edgePts(SPEC[m].r)), inside: await sampleWorld(page, [[P.x + 5.3, P.y - SPEC[m].r + 0.08]]), outside: await sampleWorld(page, [[P.x + 5.3, P.y - SPEC[m].r - 0.12]]) };
    return o;
  };
  const sameAsBase = async (page, base) => {
    let worst = 0;
    for (const m of Object.keys(SPEC)) { const e = await sampleWorld(page, edgePts(SPEC[m].r)); e.forEach((c, i) => { worst = Math.max(worst, cdiff(c, base[m].edge[i])); }); }
    return worst;
  };

  for (const skill of ['spin', 'pierce']) {
    const s = await L.open({ clock: true, query: Q({ auto: 1, mode: 'practice', mute: 1, skill, sx: 2, sy: 9 }) });
    const page = s.page;
    await adv(page, 6);
    await L.moveTo(page, 14.3, 9.5); await adv(page, 4);
    let a = await L.snap(page);
    C.ok(a.player.x === P.x && a.player.y === P.y && a.hand === 'empty' && a.candidate, skill + ' 시작: 빈손, 채취 후보 있음', JSON.stringify(a.candidate));
    const base = await baseline(page);
    // 빈손: 조준 띠 자리의 색이 모두 같은 바닥색이다(조준선 없음)
    const flat = base.normal.edge.concat(base.pierce.edge);
    // 바닥은 칸마다 두 가지 색이 번갈아 나온다
    const kinds = flat.map((c) => c.join(',')).filter((v, i, arr) => arr.indexOf(v) === i);
    C.ok(kinds.length <= 2 && flat.every((c) => isFloorColor(c)), skill + ' 빈손: 조준선 없음(띠 자리가 모두 바닥색)', flat.map((c) => c.join(',')).filter((v, i, arr) => arr.indexOf(v) === i).join(' | '));
    if (skill === 'spin') {
      // 채취 후보(V5-18): 칸의 발판 표면이 붉은 불투명 색. 흰 테두리·꺾쇠 없음, 칸 사이 틈은 그대로
      const cd = a.candidate;
      const row = await rowColors(page, cd.cy + 0.5, cd.cx - 0.02, cd.cx + 1.02), col9 = await sampleWorld(page, [[cd.cx + 0.2, cd.cy + 0.2], [cd.cx + 0.8, cd.cy + 0.2], [cd.cx + 0.5, cd.cy + 0.5], [cd.cx + 0.2, cd.cy + 0.8], [cd.cx + 0.8, cd.cy + 0.8]]);
      const redN = row.filter(isRed).length, whiteN = row.filter((c) => c[0] > 200 && c[1] > 200 && c[2] > 200).length;
      C.ok(col9.every(isRed) && redN >= row.length * 0.85, '채취 후보: 칸 표면이 붉은 불투명 채움(가로줄의 ' + Math.round(redN / row.length * 100) + '%)', col9.map((c) => c.join(',')).join(' | '));
      C.ok(whiteN === 0, '채취 후보: 흰 테두리·꺾쇠 없음(가로줄에 흰 점 0)', whiteN);
      C.ok(isDark(row[0]) || isDark(row[1]) || isDark(row[2]), '채취 후보: 칸 사이 틈은 그대로 어두움', row.slice(0, 3).map((c) => c.join(',')).join(' | '));
      // 후보가 아닌 칸에는 붉은 채움이 없다(둘레 칸의 가운데)
      const others = []; for (let dy = -2; dy <= 2; dy++) for (let dx = -1; dx <= 3; dx++) if (!(Math.floor(P.x) + dx === cd.cx && Math.floor(P.y) + dy === cd.cy) && !(dx === 0 && dy === 0)) others.push([Math.floor(P.x) + dx + 0.5, Math.floor(P.y) + dy + 0.82]);
      const oc = await sampleWorld(page, others);
      C.ok(oc.every((c) => !isRed(c)), '채취 후보가 아닌 칸에는 붉은 채움 없음(둘레 ' + oc.length + '칸)');
      await shot(page, 'hud_01_candidate_empty_hand');

    }
    // 좌클릭 → 채취 중(서서히 나타남) → 보유(완전히 나타남)
    await page.mouse.down(); await page.mouse.up(); await adv(page, 7);
    a = await L.snap(page);
    const mid = await sampleWorld(page, edgePts(SPEC.normal.r));
    const dMid = cdiff(mid[1], base.normal.edge[1]);
    await adv(page, 12);
    a = await L.snap(page);
    C.ok(a.hand === 'held' && a.mode === 'normal', skill + ': 좌클릭 한 번으로 채취 완료, 방식은 일반', a.hand + ' ' + a.mode);
    const heldNormal = await checkBand(page, base, 'normal', skill + ' 보유·일반');
    const dHeld = cdiff(heldNormal.edge[1], base.normal.edge[1]);
    C.ok(dMid > 3 && dMid < dHeld - 3, skill + ': 채취하는 동안 조준선이 서서히 나타남(중간 밝기 < 보유 밝기)', dMid + ' < ' + dHeld);
    const hint = await page.evaluate(() => window.__LF.app.fx.holdHint);
    C.ok(hint > 2.5, skill + ': 발판을 처음 들면 안내(좌클릭 발사 / 우클릭 설치)가 뜸', hint.toFixed(2));
    await shot(page, 'hud_02_' + skill + '_held_normal_band');
    // 가진 방식으로 전환 → 띠의 폭·사거리·색이 바뀐다
    await page.keyboard.press(skill === 'spin' ? 'Digit2' : 'Digit4'); await adv(page, 3);
    a = await L.snap(page);
    C.ok(a.mode === skill && a.hand === 'held', skill + ': 들고 있는 채로 방식 전환', a.mode);
    if (skill === 'pierce') {
      const heldSkill = await checkBand(page, base, skill, skill + ' 보유·' + skill);
      const colN = heldNormal.edge[1], colS = heldSkill.edge[1];
      C.ok(colS[2] > colS[0] + 25, skill + ': 띠 색이 방식 색(관통 하늘색)', colS.join(',') + ' (일반 ' + colN.join(',') + ')');
    } else {
      // 회전(고정 원) 안내: 직선 띠가 없고, 플레이어 둘레 1.2칸의 원(점선)과 실제로 닿는 띠의 안팎 가장자리, 시작 자리 원, 도는 방향 화살촉이 보인다
      const aim = [14.3, 9.5];
      const w0 = await sameAsBase(page, base);
      const far = await sampleWorld(page, [3.6, 4.5, 5.3, 6.7].map((d) => [P.x + d, P.y - 0.60]));
      C.ok(w0 <= 2 && far.every((c) => !yellowish(c)), '회전: 직선 조준 띠 없음(일반·관통 띠 자리가 바닥 그대로)', '최대 색 차이 ' + w0);
      const on = await ringShare(page, aim, ORBIT_R), in1 = await ringShare(page, aim, 1.0), in2 = await ringShare(page, aim, 1.45), beyond = await ringShare(page, aim, 2.3);
      C.ok(on > 0.40 && on < 0.85, '회전: 안내 점선이 명세의 원(플레이어 둘레 반경 1.2칸) 위에 있음', '길 위 ' + on.toFixed(2));
      C.ok(in1 === 0 && in2 === 0 && beyond === 0, '회전: 띠 안쪽 면은 칠하지 않음(한꺼번에 때리는 범위처럼 보이지 않게), 닿는 범위 밖에도 표시 없음', [in1, in2, beyond].join(' / '));
      // 닿는 띠의 가장자리(반경 0.6, 1.8)에 옅은 선: 바로 옆(반경 0.1칸 차이)보다 노란 기가 더 돈다
      const warm = (c) => c[0] - c[2];
      const edgeSeen = async (rr, side) => {
        const A = [], B = []; for (let i = 20; i < 340; i += 8) { A.push(circlePt(P, aim, i / 360, 1, rr)); B.push(circlePt(P, aim, i / 360, 1, rr + side)); }
        const ca = await sampleWorld(page, A), cb = await sampleWorld(page, B);
        return ca.filter((c, k) => warm(c) > warm(cb[k]) + 12).length / ca.length;
      };
      const eOut = await edgeSeen(ORBIT_R + SPIN_R, 0.1), eIn = await edgeSeen(ORBIT_R - SPIN_R, -0.1);
      C.ok(eOut > 0.7 && eIn > 0.5, '회전: 실제로 닿는 띠의 바깥·안쪽 가장자리(반경 1.8칸, 0.6칸)가 옅은 선으로 보임', '바깥 ' + eOut.toFixed(2) + ' / 안쪽 ' + eIn.toFixed(2));
      const sOn = await outlineShare(page, circlePt(P, aim, 0)), sOpp = await outlineShare(page, circlePt(P, aim, 0.5));
      C.ok(sOn > 0.6 && sOpp < 0.2, '회전: 시작 자리 원이 겨눈 방향 1.2칸 자리에 있음(반대쪽에는 없음)', '겨눈 쪽 ' + sOn.toFixed(2) + ' / 반대쪽 ' + sOpp.toFixed(2));
      C.ok((await arrowAt(page, aim, 1)) && !(await arrowAt(page, aim, -1)), '회전: 화살촉이 시계 방향 1/4 지점에 있음(반시계 쪽에는 없음)');
      // 겨누는 방향을 바꾸면 시작 자리와 화살촉도 따라 돈다(쏘기 전)
      await L.moveTo(page, 5.5, 12.5); await adv(page, 3);
      const aim2 = [5.5, 12.5], sNew = await outlineShare(page, circlePt(P, aim2, 0)), sOld = await outlineShare(page, circlePt(P, aim, 0));
      C.ok(sNew > 0.6 && sOld < 0.2 && (await arrowAt(page, aim2, 1)), '회전: 쏘기 전에는 겨누는 방향을 따라 시작 자리와 화살촉이 돈다', '새 방향 ' + sNew.toFixed(2) + ' / 예전 방향 ' + sOld.toFixed(2));
      await L.moveTo(page, 14.3, 9.5); await adv(page, 3);
    }
    await shot(page, 'hud_03_' + skill + '_held_skill_' + (skill === 'spin' ? 'circle' : 'band'));
    // 휠로 일반으로 되돌린 뒤 발사 → 조준선 사라짐
    await page.mouse.wheel(0, 100); await adv(page, 3);
    a = await L.snap(page);
    C.ok(a.mode === 'normal', skill + ': 휠 한 칸으로 다음 방식(일반)으로', a.mode);
    await page.mouse.down(); await page.mouse.up(); await adv(page, 70);
    a = await L.snap(page);
    let w = await sameAsBase(page, base);
    C.ok(a.hand === 'empty' && a.stats.shots === 1 && w <= 2, skill + ': 발사 후 조준선 없음', '최대 색 차이 ' + w);
    // 다시 채취 → 안내는 다시 뜨지 않음 → 원래 자리에 설치 → 조준선 사라짐
    await adv(page, 200);
    await page.mouse.down(); await page.mouse.up(); await adv(page, 20);
    a = await L.snap(page);
    const hint2 = await page.evaluate(() => window.__LF.app.fx.holdHint);
    C.ok(a.hand === 'held' && hint2 === 0, skill + ': 두 번째로 들 때는 안내가 다시 뜨지 않음', hint2);
    const hc = a.handCell;
    await L.moveTo(page, hc[0] + 0.5, hc[1] + 0.5); await adv(page, 3);
    await page.mouse.down({ button: 'right' }); await page.mouse.up({ button: 'right' }); await adv(page, 30);
    await L.moveTo(page, 14.3, 9.5); await adv(page, 4);
    a = await L.snap(page);
    w = await sameAsBase(page, base);
    C.ok(a.hand === 'empty' && a.stats.places === 1 && w <= 2, skill + ': 설치 후 조준선 없음', '최대 색 차이 ' + w);
    await s.browser.close(); C.ok(s.errors.length === 0 && s.blocked.length === 0, skill + ' 조준선 시험: 콘솔 오류 0', s.errors.join('|'));
  }

  // 설치 미리보기(V5-18)와 후보 칸 위의 적. 해상도 2종
  for (const [vw, vh] of [[1280, 720], [1920, 1080]]) {
    const tg = vw + '×' + vh + ' ';
    const s = await L.open({ clock: true, width: vw, height: vh, query: Q({ auto: 1, mode: 'practice', mute: 1 }) });
    const page = s.page;
    await adv(page, 6);
    // 구멍 A(8,9)를 만든다: E로 들어서 멀리 던진다
    await L.moveTo(page, 8.5, 9.5); await adv(page, 3);
    await page.keyboard.press('KeyE'); await adv(page, 16);
    await L.moveTo(page, 14.5, 7.5); await adv(page, 3);
    await page.mouse.down(); await page.mouse.up(); await adv(page, 60);
    // 후보 칸 위에 적을 세운다 → 적이 붉은 채움 위에 그려진다
    await L.moveTo(page, 11.5, 9.5); await adv(page, 4);
    let a = await L.snap(page);
    const cd = a.candidate;
    await stage(page, [['normal', cd.cx + 0.5, cd.cy + 0.6]]); await adv(page, 2);
    a = await L.snap(page);
    const onTop = await sampleWorld(page, [[cd.cx + 0.5, cd.cy + 0.5], [cd.cx + 0.12, cd.cy + 0.12], [cd.cx + 0.88, cd.cy + 0.88]]);
    C.ok(a.candidate && a.candidate.cx === cd.cx && a.candidate.cy === cd.cy && !isRed(onTop[0]) && isRed(onTop[1]) && isRed(onTop[2]), tg + '후보 칸 위의 적은 붉은 채움 위에 그려짐(적 가운데는 적 색, 칸 구석은 붉은색)', onTop.map((c) => c.join(',')).join(' | '));
    await shot(page, 'hud_05_' + vh + 'p_candidate_enemy_on_top');
    // 다른 칸(9,10)을 E로 든다. 커서가 구멍이 아닌 곳에 있을 때 구멍 A의 모습을 기준으로 삼는다
    await L.moveTo(page, 9.5, 10.5); await adv(page, 3);
    await page.keyboard.press('KeyE'); await adv(page, 16);
    await L.moveTo(page, 12.5, 12.5); await adv(page, 30);
    a = await L.snap(page);
    const holePts = []; for (const fy of [0.08, 0.28, 0.5, 0.72, 0.92]) for (const fx of [0.08, 0.28, 0.5, 0.72, 0.92]) holePts.push([8 + fx, 9 + fy]);
    const plain = await sampleWorld(page, holePts);
    // (1) 설치할 수 있는 구멍에 커서: 옅은 녹색 표시
    await L.moveTo(page, 8.5, 9.5); await adv(page, 3);
    const rowOk = await rowColors(page, 9.5, 8.0, 9.0), mid = (await sampleWorld(page, [[8.12, 9.12]]))[0];
    const greenN = rowOk.filter(isGreen).length;
    C.ok(a.hand === 'held' && greenN >= 2 && mid[1] > mid[0] + 20 && mid[1] > mid[2] + 10 && !rowOk.some(isRed), tg + '설치할 수 있는 구멍: 녹색 테두리와 옅은 녹색 채움', '녹색 점 ' + greenN + ', 채움 ' + mid.join(','));
    await shot(page, 'hud_06_' + vh + 'p_place_preview_ok');
    // (2) 멀어져서 설치할 수 없게 된 같은 구멍에 커서: 아무 표시 없음(평범한 구멍)
    // 조준 띠가 구멍 위를 지나가므로, 같은 조준 방향에서 커서만 구멍 너머 바닥에 둔 화면과 비교한다(차이가 있다면 설치 표시뿐이다)
    await page.keyboard.down('KeyW'); await adv(page, 35); await page.keyboard.up('KeyW'); await adv(page, 4);
    const pf = (await L.snap(page)).player;
    await L.moveTo(page, pf.x + (8.5 - pf.x) * 1.25, pf.y + (9.5 - pf.y) * 1.25); await adv(page, 30);
    const plainFar = await sampleWorld(page, holePts);
    await L.moveTo(page, 8.5, 9.5); await adv(page, 4);
    const pv = await page.evaluate(() => { const v = window.__LF.app.state.placePreview; return v ? { ok: v.ok, cx: v.cx, cy: v.cy } : null; });
    const farCols = await sampleWorld(page, holePts);
    // 조준 띠 가장자리의 계단 현상으로 한두 점은 조금 다를 수 있다. 예전 표시(옅은 붉은 채움·테두리·X)는 25점 중 9점 이상을 바꾼다
    let worst = 0, changed = 0; farCols.forEach((c, i) => { const d = cdiff(c, plainFar[i]); worst = Math.max(worst, d); if (d > 2) changed++; });
    C.ok(pv && pv.ok === false && pv.cx === 8 && pv.cy === 9, tg + '멀어진 구멍은 설치 불가로 판정(규칙은 그대로)', JSON.stringify(pv));
    C.ok(changed <= 2 && worst <= 40 && !farCols.some(isRed) && !farCols.some(isGreen), tg + '설치할 수 없는 구멍: 빨간 X·테두리·채움 없이 평범한 구멍과 똑같이 보임', '커서를 구멍 밖에 둔 화면과 다른 점 ' + changed + ' / 25, 최대 색 차이 ' + worst);
    await shot(page, 'hud_07_' + vh + 'p_place_preview_none_when_unplaceable');
    // 우클릭 실패 안내는 그대로
    await page.mouse.down({ button: 'right' }); await page.mouse.up({ button: 'right' }); await adv(page, 4);
    a = await L.snap(page);
    C.ok(a.hand === 'held' && a.stats.placeFails.range === 1 && a.hints.length >= 1, tg + '설치할 수 없는 구멍에 우클릭: 실패 안내가 뜨고 발판은 그대로 보유', a.hints.join('/'));
    await shot(page, 'hud_08_' + vh + 'p_place_fail_hint');
    // (3) 다시 다가가면 녹색 표시가 나오고, 우클릭하면 표시한 그 칸에 놓인다
    await page.keyboard.down('KeyS'); await adv(page, 35); await page.keyboard.up('KeyS'); await adv(page, 4);
    await L.moveTo(page, 8.5, 9.5); await adv(page, 4);
    const pv2 = await page.evaluate(() => { const v = window.__LF.app.state.placePreview; return v ? { ok: v.ok, cx: v.cx, cy: v.cy } : null; });
    const rowOk2 = await rowColors(page, 9.5, 8.0, 9.0);
    await page.mouse.down({ button: 'right' }); await page.mouse.up({ button: 'right' }); await adv(page, 30);
    a = await L.snap(page);
    await L.moveTo(page, 12.5, 12.5); await adv(page, 4);
    const placed = (await sampleWorld(page, [[8.5, 9.8]]))[0];
    C.ok(pv2 && pv2.ok && rowOk2.filter(isGreen).length >= 2 && a.hand === 'empty' && a.stats.places === 1 && isFloorColor(placed), tg + '녹색 표시가 나온 칸에 실제로 설치됨(표시 = 실제)', JSON.stringify(pv2) + ' places ' + a.stats.places);
    void plain;
    C.ok(a.violations.length === 0, tg + '자체 검사 위반 0', a.violations.join('|'));
    await s.browser.close(); C.ok(s.errors.length === 0 && s.blocked.length === 0, tg + '설치 미리보기: 콘솔 오류 0', s.errors.join('|'));
  }

  // 화면 흔들림 끔(주소 인자)과 정지 화면의 체크박스
  {
    const s = await L.open({ query: Q({ auto: 1, mode: 'practice', mute: 1, shake: 0 }) });
    const page = s.page;
    await L.waitUi(page, 'playing');
    let a = await L.snap(page);
    C.ok(a.shakeOn === false, '주소 인자 shake=0: 흔들림 끔');
    await press(page, 'Escape'); await L.waitUi(page, 'paused');
    const chk = await page.evaluate(() => document.getElementById('chkShake').checked);
    await shot(page, 'hud_04_pause_shake_toggle');
    await page.click('#chkShake');
    a = await L.snap(page);
    C.ok(chk === false && a.shakeOn === true, '정지 화면의 "화면 흔들림" 체크박스가 현재 값을 보여 주고 바꿈', chk + ' → ' + a.shakeOn);
    await press(page, 'Escape'); await L.waitUi(page, 'playing');
    await press(page, 'KeyR'); await L.waitTicks(page, 5);
    a = await L.snap(page);
    C.ok(a.shakeOn === true, '다시 시작해도 흔들림 설정 유지');
    // 피해 숫자 끄기: 정지 화면의 체크박스(새 설정 화면을 만들지 않음). 기본은 켬
    const dn = async () => page.evaluate(() => [window.__LF.app.dmgNumOn, document.getElementById('chkDmg').checked]);
    const d0 = await dn();
    await press(page, 'Escape'); await L.waitUi(page, 'paused');
    await page.click('#chkDmg');
    const d1 = await dn();
    await shot(page, 'hud_04b_pause_dmg_toggle');
    await press(page, 'Escape'); await L.waitUi(page, 'playing');
    await press(page, 'KeyR'); await L.waitTicks(page, 5);
    const d2 = await dn();
    C.ok(d0[0] === true && d0[1] === true && d1[0] === false && d1[1] === false && d2[0] === false, '정지 화면의 "피해 숫자" 체크박스: 기본 켬, 끄면 바로 적용되고 다시 시작해도 유지', JSON.stringify([d0, d1, d2]));
    await s.browser.close(); C.ok(s.errors.length === 0, '흔들림 설정: 콘솔 오류 0', s.errors.join('|'));
  }

  // 맵 구석 4곳 + 가장자리 가운데 4곳 × 해상도 2종: 플레이어·안내가 HUD 패널에 가리지 않는가. 화면은 사람이(Claude가) 직접 본다.
  const SPOTS = [[0, 0, 'NW'], [19, 0, 'NE'], [0, 19, 'SW'], [19, 19, 'SE'], [10, 0, 'N'], [10, 19, 'S'], [0, 10, 'W'], [19, 10, 'E']];
  for (const [vw, vh] of [[1280, 720], [1920, 1080]]) {
    for (const [cx, cy, nm] of SPOTS) {
      const s = await L.open({ clock: true, width: vw, height: vh, query: Q({ auto: 1, mode: 'slice', mute: 1, sx: cx, sy: cy, cfg: 'playerMaxHp:100000000' }) });
      const page = s.page;
      await adv(page, 6);
      // 맵 가운데 쪽으로 3칸 떨어진 곳을 겨눈다
      const aim = [cx + 0.5 + Math.sign(9.5 - cx) * (cx === 10 ? 0 : 3), cy + 0.5 + Math.sign(9.5 - cy) * (cy === 10 ? 0 : 3)];
      await L.moveTo(page, aim[0], aim[1]); await adv(page, 3);
      await page.keyboard.press('Digit2');
      await page.mouse.down(); await page.mouse.up(); await adv(page, 20);
      // 적이 다가올 때까지 진행(약 9초), 방식 전환 안내와 불가 안내를 띄운다
      await adv(page, 520);
      await page.keyboard.press('Digit4'); await adv(page, 6);
      const g = await page.evaluate(() => {
        const ap = window.__LF.app, c = ap.cam, p = ap.state.player, r = ap.state.cfg.playerRadius * c.scale;
        const x = p.x * c.scale + c.ox, y = p.y * c.scale + c.oy;
        const under = ap.layout.blockRects.some((q) => x + r > q.x && x - r < q.x + q.w && y + r > q.y && y - r < q.y + q.h);
        return { x: Math.round(x), y: Math.round(y), under, hand: ap.state.hand.state, mode: ap.state.mode, hints: ap.fx.hints.map((h) => h.text), enemies: ap.state.enemies.length, inside: x - r >= 0 && y - r >= 0 && x + r <= ap.vw && y + r <= ap.vh };
      });
      C.ok(!g.under && g.inside && g.hand === 'held' && g.mode === 'spin' && g.hints.length >= 1, vw + '×' + vh + ' ' + nm + '(' + cx + ',' + cy + '): 플레이어가 HUD 패널에 가리지 않고 화면 안에 있음', JSON.stringify(g));
      await shot(page, 'hud_spot_' + vh + 'p_' + nm);
      await s.browser.close(); C.ok(s.errors.length === 0, vw + '×' + vh + ' ' + nm + ': 콘솔 오류 0', s.errors.join('|'));
    }
  }
  fs.writeFileSync(path.join(RESULTS, C.name + '.json'), JSON.stringify(C, null, 1));
  return C;
}

// ------------------------------------------------------------------
// 3c. 타격 연출(T-A01): 맞은 순간부터 한 프레임씩 진행하며 상태와 화면을 확인한다. 프레임 묶음 그림은 Claude가 직접 본다.
async function scFx() {
  const C = L.makeChecker('fx');
  const adv = L.adv;
  const FR = L.ensureDir(path.join(SHOTS, 'fx_frames'));
  const fxState = (page) => page.evaluate(() => {
    const ap = window.__LF.app, st = ap.state, fx = ap.fx;
    return { tick: st.tick, enemies: st.enemies.map((e) => ({ id: e.id, hp: e.hp, type: e.type })), proj: st.projectiles.length, ghosts: fx.ghosts.map((g) => ({ mode: g.mode, age: g.age, life: g.life })), rings: fx.rings.length, sparks: fx.sparks.length, sparkLife: fx.sparks.map((q) => q.life), chunks: fx.chunks.length, chunkWait: fx.chunks.filter((q) => q.age < 0).length, chunkMinAge: fx.chunks.reduce((m, q) => Math.min(m, q.age), 0), chunkTypes: Array.from(new Set(fx.chunks.map((q) => q.type))).join(','), dmg: fx.texts.filter((x) => x.dmg).map((x) => ({ t: x.text, kill: !!x.kill })), squash: Array.from(fx.recoil.values()).map((q) => q.amp), trail: Array.from(fx.trails.values()).reduce((n, t) => n + t.pts.length, 0), py: st.player.y, pj: st.projectiles.map((q) => [q.x, q.y, q.k == null ? -1 : q.k]), calls: Object.assign({}, ap.audio.calls),
      recoil: fx.recoil.size, particles: fx.particles.length, waiting: fx.particles.filter((q) => q.delay > 0).length, texts: fx.texts.map((x) => x.text), shake: fx.shake, kills: st.stats.kills, hits: st.stats.hits, best: st.stats.bestMultiKill, px: st.player.x };
  });
  // 한 번 던지고, 맞는 프레임을 찾아 그 앞 2프레임부터 뒤 13프레임까지 같은 영역을 찍는다
  const throwAndCapture = async (page, name, aim, region, count) => {
    const before = await fxState(page);
    await L.moveTo(page, aim[0], aim[1]); await adv(page, 3);
    await page.mouse.down(); await page.mouse.up();
    const c0 = await L.toClient(page, region[0], region[1]), c1 = await L.toClient(page, region[2], region[3]);
    const clip = { x: Math.round(c0.x), y: Math.round(c0.y), width: Math.round(c1.x - c0.x), height: Math.round(c1.y - c0.y) };
    const frames = []; let hitAt = -1, prev = null;
    for (let i = 0; i < 90; i++) {
      await adv(page, 1);
      const f = await fxState(page);
      if (hitAt < 0 && f.hits > before.hits) hitAt = i;
      const img = await page.screenshot({ clip, type: 'png' });
      frames.push({ i, f, img });
      if (hitAt >= 0 && i >= hitAt + (count || 13)) break;
      prev = f;
    }
    const keep = frames.filter((x) => hitAt >= 0 && x.i >= hitAt - 2);
    keep.forEach((x, k) => fs.writeFileSync(path.join(FR, name + '_' + String(k).padStart(2, '0') + '.png'), x.img));
    return { before, frames, hitAt, at: (k) => frames[hitAt + k] ? frames[hitAt + k].f : null, img: (k) => frames[hitAt + k].img, pre: hitAt > 0 ? frames[hitAt - 1] : null };
  };
  const harvest = async (page) => {      // 플레이어 왼쪽 칸을 E로 채취(장면에 영향이 없는 쪽)
    const c = await page.evaluate(() => {
      const st = window.__LF.app.state, g = st.grid, px = Math.floor(st.player.x), py = Math.floor(st.player.y);
      for (const [dx, dy] of [[-1, 0], [-1, -1], [-1, 1], [0, -1], [0, 1], [-2, 0], [-1, -2], [-1, 2]]) if (g.tile[(py + dy) * g.w + px + dx] !== -1) return [px + dx + 0.5, py + dy + 0.5];
      return null;
    });
    await L.moveTo(page, c[0], c[1]); await adv(page, 3);
    await page.keyboard.press('KeyE'); await adv(page, 16);
    const a = await L.snap(page);
    if (a.hand !== 'held') throw new Error('채취 실패: ' + a.hand);
  };

  for (const shakeOn of [true, false]) {
    const s = await L.open({ clock: true, query: Q(Object.assign({ auto: 1, mode: 'practice', mute: 1, skill: 'spin' }, shakeOn ? {} : { shake: 0, dmgnum: 0 })) });
    const page = s.page;
    await adv(page, 6);
    const tagS = shakeOn ? '' : '(흔들림 끔) ';
    // (가) 일반 공격이 중장갑을 맞힘: 처치가 아닌 타격
    await stage(page, [['heavy', 13.5, 9.5]]);
    await harvest(page);
    // 흔들림 비교용 영역: 아무것도 움직이지 않는 바닥(플레이어 아래쪽)
    const q0 = await L.toClient(page, 4, 11.6), q1 = await L.toClient(page, 8, 13.4);
    const quiet = { x: Math.round(q0.x), y: Math.round(q0.y), width: Math.round(q1.x - q0.x), height: Math.round(q1.y - q0.y) };
    const quietBefore = await page.screenshot({ clip: quiet, type: 'png' });
    let r = await throwAndCapture(page, (shakeOn ? '' : 'noshake_') + 'a_normal_hits_heavy', [13.5, 9.5], [11, 8, 16, 11]);
    let h0 = r.at(0), h3 = r.at(3), h12 = r.at(12);
    C.ok(r.hitAt >= 0 && h0.enemies[0].hp === 140 && h0.kills === 0, tagS + '타격: 일반(110)이 중장갑(250)을 맞혀 HP 140, 처치 아님', JSON.stringify(h0.enemies));
    // 닿은 바로 그 프레임에: 충격 모양 1(0.16초), 박힌 발판(55ms), 찌그러짐 1(중장갑 0.14), 고리 1, 나아가던 방향으로 튀는 조각(기다림 없음), 둔탁한 타격음 요청. 부서지는 조각은 없다(처치가 아님)
    C.ok(h0.recoil === 1 && Math.abs(h0.squash[0] - 0.14) < 1e-9 && h0.sparks === 1 && Math.abs(h0.sparkLife[0] - 0.16) < 1e-9 && h0.ghosts.length === 1 && h0.ghosts[0].mode === 'normal' && Math.abs(h0.ghosts[0].life - 0.055) < 1e-9 && h0.rings === 1 && h0.waiting === 0 && h0.particles >= 5 && h0.chunks === 0 && h0.calls.hitHeavy === 1 && !h0.calls.hit,
      tagS + '타격 프레임(닿은 그 프레임): 충격 모양, 박힌 발판 55ms, 찌그러짐, 고리, 조각 즉시 출발, 부서지는 조각 없음, 중장갑 타격음', JSON.stringify({ g: h0.ghosts, sparks: h0.sparkLife, rings: h0.rings, waiting: h0.waiting, p: h0.particles, chunks: h0.chunks, calls: h0.calls }));
    C.ok(r.at(2).ghosts.length === 1 && r.at(4).ghosts.length === 0, tagS + '박힌 발판 표시는 3~4프레임(55ms) 보이고 사라짐', JSON.stringify([r.at(2).ghosts.length, r.at(3).ghosts.length, r.at(4).ghosts.length]));
    // 피해 숫자: 켜져 있으면 닿은 프레임에 실제 피해 "110"(명중 표시)이 뜨고 0.45초 뒤에는 없다. 끄면(dmgnum=0) 뜨지 않는다
    if (shakeOn) C.ok(h0.dmg.length === 1 && h0.dmg[0].t === '110' && !h0.dmg[0].kill && r.at(13).dmg.length === 1, '피해 숫자: 닿은 프레임에 "110"(명중)이 뜸', JSON.stringify(h0.dmg));
    else C.ok(r.frames.every((x) => x.f.dmg.length === 0), tagS + '피해 숫자를 끄면(dmgnum=0) 숫자가 뜨지 않음. 다른 타격 표현은 그대로');
    // 맞은 적은 제 색을 유지한다(온몸이 하얗게 덮이지 않는다): 발판이 온 쪽의 반대편 몸통 색이 닿은 프레임에도 붉다
    { const pc = await L.toClient(page, 13.5 + 0.33, 9.5), b = r.img(0), cl = await L.toClient(page, 11, 8);
      const px = await page.evaluate(async ([buf, x, y]) => { const im = new Image(); im.src = 'data:image/png;base64,' + buf; await im.decode(); const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d'); g.drawImage(im, 0, 0); return Array.from(g.getImageData(x, y, 1, 1).data); }, [b.toString('base64'), Math.round(pc.x - Math.round(cl.x)), Math.round(pc.y - Math.round(cl.y))]);
      C.ok(px[0] > 150 && px[1] < 130 && px[2] < 110, tagS + '맞은 프레임에도 중장갑이 제 색(붉은 몸통)을 유지', px.slice(0, 3).join(',')); }
    C.ok(!r.img(0).equals(r.pre.img) && h3.particles >= 1, tagS + '타격 화면: 닿기 전 프레임과 닿은 프레임이 다름', '');
    C.ok(h12.recoil === 0 && h12.rings === 0 && h12.sparks === 0, tagS + '타격 12프레임(약 0.19초) 뒤: 밀림·고리·섬광 끝', JSON.stringify({ rc: h12.recoil, rings: h12.rings }));
    // 정지 표현은 화면에만 있다: 프레임마다 시뮬레이션 시간은 계속 흐른다
    const ticks = r.frames.slice(r.hitAt, r.hitAt + 6).map((x) => x.f.tick);
    C.ok(ticks.every((v, i) => i === 0 || v > ticks[i - 1] - 1e-9 && v - ticks[i - 1] <= 2) && ticks[5] - ticks[0] >= 4, tagS + '정지 표현 중에도 시뮬레이션 진행(화면 전용)', ticks.join(','));
    const quietHit = await page.screenshot({ clip: quiet, type: 'png' });
    // (나) 흔들림: 맞은 직후 프레임에서 조용한 바닥 영역이 움직였는가
    await adv(page, 30);
    await harvest(page);
    const qb2 = await page.screenshot({ clip: quiet, type: 'png' });
    await L.moveTo(page, 13.5, 9.5); await adv(page, 3);
    await page.mouse.down(); await page.mouse.up();
    let moved = false, hitSeen = false;
    for (let i = 0; i < 40; i++) {
      await adv(page, 1);
      const f = await fxState(page);
      if (f.hits >= 2) hitSeen = true;
      if (hitSeen) { const im = await page.screenshot({ clip: quiet, type: 'png' }); if (!im.equals(qb2)) moved = true; if (f.shake === 0) break; }
    }
    C.ok(hitSeen && moved === shakeOn, tagS + (shakeOn ? '맞는 순간 화면이 흔들림(조용한 바닥 영역이 움직임)' : '흔들림을 끄면 맞아도 화면이 움직이지 않음'), 'moved ' + moved);
    void quietBefore; void quietHit;
    if (!shakeOn) { await s.browser.close(); C.ok(s.errors.length === 0, tagS + '콘솔 오류 0', s.errors.join('|')); continue; }

    // (다) 일반 공격으로 일반 적 처치: 닿은 프레임에 섬광, 죽은 적의 흰 잔상이 75ms 멈춰 보이고 그 뒤에 조각이 터진다
    await adv(page, 30);
    await stage(page, [['normal', 13.5, 7.5]]);
    await harvest(page);
    r = await throwAndCapture(page, 'b_normal_kills_normal', [13.5, 7.5], [11, 6, 16, 9]);
    h0 = r.at(0); h3 = r.at(3); const h6 = r.at(6);
    C.ok(h0.kills === 1 && !h0.enemies.some((e) => e.type === 'normal'), '처치: 맞은 틱에 적이 규칙 상태에서 사라짐', JSON.stringify(h0.enemies));
    C.ok(h0.ghosts.length === 1 && h0.ghosts[0].mode === 'normal' && Math.abs(h0.ghosts[0].life - 0.075) < 1e-9 && h0.sparks === 1 && Math.abs(h0.sparkLife[0] - 0.20) < 1e-9 && h0.chunks === 5 && h0.chunkWait === 5 && h0.chunkTypes === 'normal' && h0.waiting === 5 && h0.particles - h0.waiting >= 6 && h0.shake > 0.8 && h0.calls.kill === 1 && h0.recoil === 0,
      '처치 프레임(닿은 그 프레임): 충격 모양(0.20초), 박힌 발판 75ms, 적 색의 큰 조각 5개가 금 간 채 제자리에, 앞으로 튀는 조각 즉시, 흔들림 최대, 처치음', JSON.stringify({ g: h0.ghosts, sparks: h0.sparkLife, chunks: h0.chunks, wait: h0.chunkWait, type: h0.chunkTypes, waiting: h0.waiting, p: h0.particles, shake: h0.shake }));
    C.ok(h0.dmg.length === 1 && h0.dmg[0].t === '110' && h0.dmg[0].kill === true, '처치 피해 숫자: "110"이 처치 표시(주황)로 뜸(명중의 흰 숫자와 구분)', JSON.stringify(h0.dmg));
    C.ok(h3.ghosts.length === 1 && h3.chunkWait === 5 && h3.waiting === 5, '처치 3프레임 뒤(48ms): 아직 멈춰 보임(조각이 제자리)', JSON.stringify({ g: h3.ghosts.length, w: h3.chunkWait }));
    C.ok(h6.ghosts.length === 0 && h6.chunkWait === 0 && h6.chunks === 5 && h6.waiting === 0, '처치 6프레임 뒤: 박힌 발판이 사라지고 조각이 맞은 방향으로 흩어짐', JSON.stringify({ g: h6.ghosts.length, c: h6.chunks, w: h6.chunkWait }));
    C.ok(!r.img(0).equals(r.pre.img) && !r.img(6).equals(r.img(0)), '처치 화면: 맞기 전·맞은 프레임·터지는 프레임이 서로 다름');

    // (라) 회전(고정 원)으로 내 둘레의 일반 적 넷을 두 번 던져 한꺼번에 처치: ×4 표시, 80ms 정지 표현, 지나온 길의 짧은 호
    await adv(page, 40);
    C.ok((await fxState(page)).chunks === 0, '처치 조각은 0.5초 안에 모두 사라짐(화면에 남지 않음)');
    const fp = r.at(0), PP = { x: fp.px, y: fp.py }, aimS = [PP.x + 3, PP.y - 1.2];
    await stage(page, [0.2, 0.4, 0.6, 0.8].map((f) => ['normal', ...circlePt(PP, aimS, f)]));
    await page.keyboard.press('Digit2'); await adv(page, 2);
    await harvest(page);
    const regS = [PP.x - 2.6, PP.y - 2.6, PP.x + 2.6, PP.y + 2.6];
    r = await throwAndCapture(page, 'c_spin_hits_four', aimS, regS, 30);
    const last = r.frames[r.frames.length - 1].f;
    C.ok(last.enemies.filter((e) => e.type === 'normal' && e.hp === 35).length === 4 && last.kills === 1 && last.proj === 0, '회전 1타: 내 둘레의 일반 적 넷이 각각 65 피해(HP 35), 네 번째에서 끝남', JSON.stringify(last.enemies));
    // 날아가는 발판의 실제 위치가 명세의 원(시험 쪽에서 따로 계산) 위에 있는가. 커서 좌표가 화면 픽셀로 반올림되므로 0.05칸까지 허용한다
    let offPath = 0, onPath = 0;
    for (const x of r.frames) for (const q of x.f.pj) { if (q[2] < 0) continue; const w = circlePt(PP, aimS, q[2] / ORBIT_TICKS); if (Math.hypot(q[0] - w[0], q[1] - w[1]) > 0.05) offPath++; else onPath++; }
    C.ok(onPath >= 8 && offPath === 0, '회전: 날아가는 발판의 위치가 프레임마다 명세의 원(반경 1.2칸) 위에 있음(안내 점선과 같은 길)', '일치 ' + onPath + ' / 벗어남 ' + offPath);
    const allDmg = [].concat(...r.frames.map((x) => x.f.dmg.map((d) => d.t + (d.kill ? 'K' : ''))));
    C.ok(allDmg.length > 0 && allDmg.every((t) => t === '65') && Math.max(...r.frames.map((x) => x.f.dmg.length)) === 4 && r.frames.every((x) => x.f.ghosts.length === 0), '회전 1타: 피해 숫자 "65"가 맞은 적마다 하나씩(최대 4개), 박힌 발판 표시는 없음(회전은 계속 나아간다)', Array.from(new Set(allDmg)).join(' '));
    const maxTrail = Math.max(...r.frames.map((x) => x.f.trail));
    await adv(page, 12);
    const trailEnd = (await fxState(page)).trail;
    C.ok(maxTrail >= 4 && maxTrail <= 12 && trailEnd === 0, '회전: 날아가는 동안 지나온 길의 짧은 호가 따라오고(최대 ' + maxTrail + '점) 끝난 뒤 곧 사라짐', 'end ' + trailEnd);
    await adv(page, 20);
    await harvest(page);
    r = await throwAndCapture(page, 'd_spin_kills_four', aimS, regS, 34);
    const fin = r.frames[r.frames.length - 1].f, anyMulti = r.frames.find((x) => x.f.chunkMinAge < -0.0605);
    const txt = [].concat(...r.frames.map((x) => x.f.texts));
    C.ok(fin.kills === 5 && fin.best === 4 && !!anyMulti, '회전 2타: 넷을 한 장으로 처치(다중 처치 4), 두 번째 처치부터 정지 표현 80ms', 'kills ' + fin.kills + ' best ' + fin.best);
    C.ok(txt.indexOf('×2') >= 0 && txt.indexOf('×3') >= 0 && txt.indexOf('×4') >= 0, '다중 처치 표시 ×2, ×3, ×4', Array.from(new Set(txt)).join(' '));
    C.ok(r.frames.every((x) => x.f.chunkMinAge >= -0.08 - 1e-9 && x.f.ghosts.every((g) => g.life <= 0.08 + 1e-9)) && r.frames.some((x) => x.f.chunks >= 15), '정지 표현은 어느 프레임에서도 80ms를 넘지 않음. 넷이 잇달아 부서져도 조각이 함께 보임', '조각 최대 ' + Math.max(...r.frames.map((x) => x.f.chunks)));
    await s.browser.close(); C.ok(s.errors.length === 0 && s.blocked.length === 0, '타격 연출(회전 시작): 콘솔 오류 0', s.errors.join('|'));
  }

  // (바) 회전이 도는 중의 정지·재개, 다시 시작, 추락
  {
    const s2 = await L.open({ clock: true, query: Q({ auto: 1, mode: 'practice', mute: 1, skill: 'spin' }) });
    const pg = s2.page;
    await adv(pg, 6);
    const st = () => pg.evaluate(() => { const ap = window.__LF.app, t = ap.state; return { ui: ap.ui, tick: t.tick, pj: t.projectiles.map((q) => q.k), ends: Object.assign({}, t.stats.spinEnds), trails: ap.fx.trails.size, sparks: ap.fx.sparks.length, ghosts: ap.fx.ghosts.length, floor: t.tiles.filter((z) => z.state === 'FLOOR').length, spent: t.tiles.filter((z) => z.state === 'SPENT').length, hand: t.hand.state, status: t.player.status, hp: t.player.hp, falls: t.stats.falls.length, hits: t.stats.hits, viol: ap.invariantViolations.slice() }; });
    const eHarvest = async (wx, wy) => { await L.moveTo(pg, wx, wy); await adv(pg, 3); await pg.keyboard.press('KeyE'); await adv(pg, 16); };
    await pg.keyboard.press('Digit2'); await adv(pg, 2);
    await eHarvest(9.5, 8.5);
    await L.moveTo(pg, 12.5, 9.5); await adv(pg, 3);
    await pg.mouse.down(); await pg.mouse.up(); await adv(pg, 12);
    let a = await st();
    await pg.keyboard.press('Escape'); await adv(pg, 2);
    const p1 = await st();
    await adv(pg, 40);
    const p2 = await st();
    C.ok(a.pj.length === 1 && p1.ui === 'paused' && p2.tick === p1.tick && p2.pj[0] === p1.pj[0], '회전 중 정지: 멈춘 동안 발판이 나아가지 않음', JSON.stringify([p1.pj, p2.pj]));
    await shot(pg, 'fx_g_spin_paused');
    await pg.keyboard.press('Escape'); await adv(pg, 70);
    a = await st();
    C.ok(a.ui === 'playing' && a.pj.length === 0 && a.ends.time === 1 && a.trails === 0 && a.spent === 1, '재개하면 이어서 한 바퀴를 돌고 끝남(발판 1장 소모, 잔상 정리)', JSON.stringify(a.ends));
    // 도는 중에 다시 시작(R): 새 런에는 발판·잔상·섬광이 남지 않는다
    await eHarvest(10.5, 8.5);
    await L.moveTo(pg, 12.5, 9.5); await adv(pg, 3);
    await pg.mouse.down(); await pg.mouse.up(); await adv(pg, 12);
    await pg.keyboard.press('Escape'); await adv(pg, 2);
    await pg.keyboard.press('KeyR'); await adv(pg, 4);
    a = await st();
    C.ok(a.ui === 'playing' && a.pj.length === 0 && a.trails === 0 && a.sparks === 0 && a.ghosts === 0 && a.floor === 400 && a.spent === 0, '회전 중 정지 → 다시 시작(R): 새 런에 발판·잔상·섬광이 남지 않음', JSON.stringify(a));
    // 도는 중에 구멍으로 걸어 들어가 추락: 회전만 끝나고 발판은 평소대로 소모, 복귀한 뒤 남은 발판이 없다
    await pg.keyboard.press('Digit2'); await adv(pg, 2);
    await eHarvest(8.5, 9.5);                                  // 왼쪽 칸을 들어 구멍을 만든다
    await L.moveTo(pg, 2.5, 9.5); await adv(pg, 3);
    await pg.mouse.down(); await pg.mouse.up(); await adv(pg, 60);       // 그 발판은 일반 방식이 아니라 회전으로 왼쪽에 쏜다(적 없음)
    const base = await st();
    await eHarvest(9.5, 8.5);
    await stage(pg, [['heavy', 12.6, 9.5]]);
    await L.moveTo(pg, 12.5, 9.5); await adv(pg, 3);
    await pg.mouse.down(); await pg.mouse.up(); await adv(pg, 2);
    await pg.keyboard.down('KeyA');
    let fell = null;
    for (let i = 0; i < 60 && !fell; i++) { await adv(pg, 1); const z = await st(); if (z.falls > base.falls) fell = z; }
    await pg.keyboard.up('KeyA');
    C.ok(!!fell && fell.pj.length === 0 && fell.ends.fall === 1 && fell.spent === base.spent + 1, '회전 중 추락이 확정되면 회전이 끝남(끝난 이유: 추락, 발판 1장 소모)', fell ? JSON.stringify(fell.ends) : '추락 없음');
    await adv(pg, 120);
    a = await st();
    C.ok(a.status === 'alive' && a.pj.length === 0 && a.hits === (fell ? fell.hits : -1) && a.viol.length === 0, '복귀한 뒤: 남은 회전 발판 없음, 추가 피해 없음, 자체 검사 위반 0', JSON.stringify({ status: a.status, hits: a.hits }));
    await s2.browser.close(); C.ok(s2.errors.length === 0 && s2.blocked.length === 0, '회전 중 정지·다시 시작·추락: 콘솔 오류 0', s2.errors.join('|'));
  }

  // (사) 벽 근처의 회전(p2-a3): 맵 밖으로 나가도 끊기지 않고 한 바퀴를 돈다. 맵 밖 구간은 그리지도 맞히지도 않고, 다시 들어온 뒤에는 맞힌다
  for (const [tag, sx, sy, aimD, foes, expectHits] of [['벽', 0, 10, [3, 0], [[0.5, 11.7], [0.5, 9.3]], 2], ['구석', 0, 0, [2, 2], [[1.9, 0.3]], 1]]) {
    const sw = await L.open({ clock: true, query: Q({ auto: 1, mode: 'practice', mute: 1, skill: 'spin', sx, sy }) });
    const pw = sw.page;
    await adv(pw, 6);
    const PW = { x: sx + 0.5, y: sy + 0.5 }, aimW = [PW.x + aimD[0], PW.y + aimD[1]];
    await pw.keyboard.press('Digit2'); await adv(pw, 2);
    await L.moveTo(pw, PW.x + 1, PW.y + 1); await adv(pw, 3); await pw.keyboard.press('KeyE'); await adv(pw, 16);
    await stage(pw, foes.map((q) => ['normal', q[0], q[1]]));
    await L.moveTo(pw, aimW[0], aimW[1]); await adv(pw, 30);
    await shot(pw, 'fx_h_spin_preview_' + (tag === '벽' ? 'wall' : 'corner'));
    // 조준 안내는 맵 안쪽만: 원이 맵 밖으로 나가는 자리에는 노란 점이 없다. 맵 안쪽 길에는 있다
    const yel = (c) => c[0] > c[2] + 20 && c[0] > 110;
    const outPts = [], inPts = [];
    for (let i = 0; i < 360; i += 2) { const q = circlePt(PW, aimW, i / 360); if (q[0] < -0.06 || q[1] < -0.06) outPts.push(q); else if (q[0] > 0.06 && q[1] > 0.06 && i > 30 && i < 330 && Math.abs(i - 90) > 20) inPts.push(q); }
    const oc = await sampleWorld(pw, outPts), ic = await sampleWorld(pw, inPts);
    C.ok(outPts.length > 20 && oc.filter(yel).length === 0 && ic.filter(yel).length / ic.length > 0.35, tag + ' 근처 회전: 조준 안내가 벽에서 잘려 맵 안쪽만 보임', '맵 밖 ' + oc.filter(yel).length + '/' + oc.length + ' · 맵 안 ' + ic.filter(yel).length + '/' + ic.length);
    const c0 = await L.toClient(pw, -1.6, PW.y - 2.4 < -1.6 ? -1.6 : PW.y - 2.4), c1 = await L.toClient(pw, PW.x + 2.6, PW.y + 2.6);
    const clip = { x: Math.max(0, Math.round(c0.x)), y: Math.max(0, Math.round(c0.y)), width: Math.round(c1.x - Math.max(0, c0.x)), height: Math.round(c1.y - Math.max(0, c0.y)) };
    await pw.mouse.down(); await pw.mouse.up();
    const fr = []; let outTicks = 0, outDrawn = 0, life = 0, hitWhileOut = 0, prevHits = 0;
    for (let i = 0; i < 30; i++) {
      await adv(pw, 1);
      const f = await pw.evaluate(() => { const ap = window.__LF.app, t = ap.state; return { pj: t.projectiles.map((q) => [q.x, q.y, q.k]), hits: t.stats.hits, ends: Object.assign({}, t.stats.spinEnds), spent: t.tiles.filter((z) => z.state === 'SPENT').length, viol: ap.invariantViolations.length }; });
      if (f.pj.length) {
        life++;
        const q = f.pj[0], out = q[0] < 0 || q[1] < 0;
        if (out) { outTicks++; if (f.hits > prevHits) hitWhileOut++; if (q[0] < -0.45 || q[1] < -0.45) { const c = await sampleWorld(pw, [[q[0], q[1]]]); if (yel(c[0])) outDrawn++; } }
      }
      prevHits = f.hits;
      const img = await pw.screenshot({ clip, type: 'png' }); fs.writeFileSync(path.join(FR, 'h_spin_' + (tag === '벽' ? 'wall' : 'corner') + '_' + String(i).padStart(2, '0') + '.png'), img);
      fr.push(f);
    }
    const end = fr[fr.length - 1];
    C.ok(end.pj.length === 0 && end.ends.time === 1 && end.ends.hits === 0 && end.ends.fall === 0 && life >= 20 && life <= 22 && end.spent === 1, tag + ' 근처 회전: 맵 밖으로 나가도 끊기지 않고 한 바퀴(0.35초)를 다 돈 뒤 끝남, 발판 1장 소모', '도는 프레임 ' + life + ' ' + JSON.stringify(end.ends));
    C.ok(outTicks >= 5 && outDrawn === 0 && hitWhileOut === 0, tag + ' 근처 회전: 맵 밖을 지나는 동안(' + outTicks + '프레임) 발판을 그리지 않고 맞히지도 않음', '그려짐 ' + outDrawn + ' · 밖에서 명중 ' + hitWhileOut);
    C.ok(end.hits === expectHits && end.viol === 0, tag + ' 근처 회전: 맵 안의 적은 맞음(맵 밖을 지난 뒤 다시 들어와서도 맞힘), 자체 검사 위반 0', 'hits ' + end.hits);
    await sw.browser.close(); C.ok(sw.errors.length === 0, tag + ' 근처 회전: 콘솔 오류 0', sw.errors.join('|'));
  }

  // (아) 전체 화면 크기 두 가지(1280×720, 1920×1080)에서 움직이는 적 여럿을 걸으면서 맞히는 장면: 피해 숫자 크기, 숫자·조각 수 상한, 화면 확인용 그림
  for (const [w, h] of [[1280, 720], [1920, 1080]]) {
    const sm = await L.open({ clock: true, width: w, height: h, query: Q({ auto: 1, mode: 'practice', mute: 1, skill: 'spin' }) });
    const pm = sm.page;
    await adv(pm, 6);
    const mv = (list) => pm.evaluate((arr) => { for (const [t, x, y] of arr) window.__LF.spawn(t, x, y); }, list);      // 움직이는 적(기본 속도로 플레이어를 쫓는다)
    const fire = async (wx, wy) => { await L.moveTo(pm, wx, wy); await adv(pm, 2); await pm.mouse.down(); await pm.mouse.up(); await adv(pm, 20); await pm.mouse.down(); await pm.mouse.up(); };
    await mv([['normal', 13.5, 9.0], ['fast', 13.0, 11.5], ['heavy', 7.0, 10.0], ['normal', 9.5, 6.5], ['fast', 6.5, 12.5], ['normal', 12.5, 13.0], ['normal', 14.5, 10.5], ['heavy', 10.5, 14.0]]);
    await pm.keyboard.down('KeyD');
    let maxDmg = 0, maxChunks = 0, maxTexts = 0, shotsDone = 0, seen = { hit: false, kill: false, multi: false }, snapAt = -1, overlap = 0;
    for (let k = 0; k < 9; k++) {
      await pm.keyboard.press(k % 3 === 0 ? 'Digit1' : 'Digit2'); await adv(pm, 2);
      const tgt = await pm.evaluate(() => { const t = window.__LF.app.state, p = t.player; let b = null, bd = 1e9; for (const e of t.enemies) { const d = Math.hypot(e.x - p.x, e.y - p.y); if (d < bd) { bd = d; b = e; } } return b ? [b.x, b.y] : [p.x + 3, p.y]; });
      await fire(tgt[0], tgt[1]); shotsDone++;
      for (let i = 0; i < 26; i++) {
        await adv(pm, 1);
        const f = await pm.evaluate(() => { const fx = window.__LF.app.fx; const dd = fx.texts.filter((x) => x.dmg && x.age < 0.3); let ov = 0; for (let i = 0; i < dd.length; i++) for (let j = i + 1; j < dd.length; j++) if (Math.abs(dd[i].x - dd[j].x) < 0.5 && Math.abs(dd[i].y - dd[j].y) < 0.25 && Math.abs(dd[i].age - dd[j].age) < 0.05) ov++; return { ov, dmg: fx.texts.filter((x) => x.dmg).length, kill: fx.texts.some((x) => x.dmg && x.kill), hit: fx.texts.some((x) => x.dmg && !x.kill), multi: fx.texts.some((x) => !x.dmg), texts: fx.texts.length, chunks: fx.chunks.length }; });
        overlap += f.ov; maxDmg = Math.max(maxDmg, f.dmg); maxChunks = Math.max(maxChunks, f.chunks); maxTexts = Math.max(maxTexts, f.texts);
        seen.hit = seen.hit || f.hit; seen.kill = seen.kill || f.kill; seen.multi = seen.multi || f.multi;
        if (f.dmg >= 2 && f.chunks >= 5 && snapAt < 0) { snapAt = k; await shot(pm, 'fx_i_moving_fight_' + w + 'x' + h + '_auto_input'); }
      }
      await pm.keyboard.up(k % 2 === 0 ? 'KeyD' : 'KeyA'); await pm.keyboard.down(k % 2 === 0 ? 'KeyA' : 'KeyD');      // 좌우로 오가며 걷는다(맵 가운데에 머문다)
    }
    await pm.keyboard.up('KeyA'); await pm.keyboard.up('KeyD');
    const fin = await pm.evaluate(() => { const ap = window.__LF.app, t = ap.state; return { scale: ap.cam.scale, hits: t.stats.hits, kills: t.stats.kills, viol: ap.invariantViolations.length, px: Math.round(ap.cam.scale * 0.34) }; });
    if (snapAt < 0) await shot(pm, 'fx_i_moving_fight_' + w + 'x' + h + '_auto_input');
    C.ok(fin.hits >= 6 && seen.hit && seen.kill && fin.viol === 0, w + '×' + h + ' 걸으면서 움직이는 적 여럿을 맞힘: 명중 숫자와 처치 숫자가 모두 뜸, 자체 검사 위반 0', 'hits ' + fin.hits + ' kills ' + fin.kills);
    C.ok(fin.px >= 24 && maxTexts <= 24 && maxChunks <= 90, w + '×' + h + ': 피해 숫자 글자 크기 ' + fin.px + 'px(24px 이상), 동시에 뜨는 글자 ' + maxTexts + '개(상한 24), 조각 ' + maxChunks + '개(상한 90)');
    C.ok(overlap === 0, w + '×' + h + ': 같은 때 뜬 피해 숫자끼리 같은 자리에 겹치지 않음', '겹친 쌍·프레임 ' + overlap);
    await sm.browser.close(); C.ok(sm.errors.length === 0, w + '×' + h + ' 움직이는 장면: 콘솔 오류 0', sm.errors.join('|'));
  }

  // (마) 관통: 한 줄로 선 고속 적 넷을 한 장으로 처치, 일반 적은 75 → 70 → 65 → 60
  const s = await L.open({ clock: true, query: Q({ auto: 1, mode: 'practice', mute: 1, skill: 'pierce' }) });
  const page = s.page;
  await adv(page, 6);
  await stage(page, [['fast', 12.5, 9.5], ['fast', 13.5, 9.5], ['fast', 14.5, 9.5], ['fast', 15.5, 9.5]]);
  await page.keyboard.press('Digit4'); await adv(page, 2);
  await harvest(page);
  let r = await throwAndCapture(page, 'e_pierce_kills_four_fast', [15.5, 9.5], [11, 8.5, 17, 10.5], 20);
  let fin = r.frames[r.frames.length - 1].f;
  C.ok(fin.kills === 4 && fin.best === 4 && fin.enemies.length === 0, '관통: 한 줄의 고속 적 넷(HP 60)을 한 장으로 처치', 'kills ' + fin.kills);
  await adv(page, 30);
  await stage(page, [['normal', 12.5, 9.5], ['normal', 13.5, 9.5], ['normal', 14.5, 9.5], ['normal', 15.5, 9.5], ['normal', 16.5, 9.5]]);
  await harvest(page);
  r = await throwAndCapture(page, 'f_pierce_through_normals', [16.5, 9.5], [11, 8.5, 17.5, 10.5], 20);
  fin = r.frames[r.frames.length - 1].f;
  C.ok(fin.enemies.map((e) => e.hp).join(',') === '25,30,35,40,100' && fin.proj === 0, '관통: 일반 적 다섯 줄에 75 → 70 → 65 → 60, 네 번째에서 끝나 다섯째는 맞지 않음', fin.enemies.map((e) => e.hp).join(','));
  { const seenD = Array.from(new Set([].concat(...r.frames.map((x) => x.f.dmg.map((d) => d.t))))).sort().join(',');
    C.ok(seenD === '60,65,70,75' && r.frames.every((x) => x.f.ghosts.length === 0), '관통: 피해 숫자가 실제로 준 피해(75·70·65·60)로 뜸, 박힌 발판 표시는 없음', seenD); }
  await s.browser.close(); C.ok(s.errors.length === 0 && s.blocked.length === 0, '타격 연출(관통 시작): 콘솔 오류 0', s.errors.join('|'));

  // 프레임 묶음 그림(가로로 이어 붙임). 도구(montage)가 없으면 낱장만 남긴다.
  try {
    const cp = require('child_process');
    const names = Array.from(new Set(fs.readdirSync(FR).filter((x) => /_\d\d\.png$/.test(x)).map((x) => x.replace(/_\d\d\.png$/, ''))));
    for (const n of names) {
      const files = fs.readdirSync(FR).filter((x) => x.indexOf(n + '_') === 0 && /_\d\d\.png$/.test(x) && x.replace(/_\d\d\.png$/, '') === n).sort().map((x) => path.join(FR, x));
      cp.execFileSync('montage', files.concat(['-tile', '8x', '-geometry', '+2+2', '-background', '#202020', path.join(SHOTS, 'fx_strip_' + n + '.png')]));
    }
    fs.rmSync(FR, { recursive: true, force: true });
  } catch (err) { console.log('  (프레임 묶음 그림을 만들지 못함: ' + err.message.split('\n')[0] + ')'); }
  fs.writeFileSync(path.join(RESULTS, C.name + '.json'), JSON.stringify(C, null, 1));
  return C;
}

// ------------------------------------------------------------------
// 4. 카메라와 조준(T17), 미니맵(T18)
async function scCamera() {
  const C = L.makeChecker('camera_minimap');
  let s = await L.open({ query: Q({ auto: 1, mode: 'practice', mute: 1 }) });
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

  // 스폰 예고가 HUD 패널에 가려지는 위치: 플레이어가 오른쪽 벽의 13.6번째 줄 근처에 있으면 동쪽 문이 미니맵 패널 아래에 놓인다.
  // 이때 패널 바로 아래에 예고 화살표가 보여야 한다(p1-b1의 결함 D-03 회귀 시험).
  s = await L.open({ query: Q({ auto: 1, mode: 'slice', mute: 1, cfg: 'playerMaxHp:100000000' }) });
  page = s.page;
  await L.waitUi(page, 'playing');
  await page.keyboard.down('KeyD');
  await page.waitForFunction(() => window.__LF.app.state.player.x > 19.6, null, { timeout: 20000 });
  await page.keyboard.up('KeyD'); await page.keyboard.down('KeyS');
  await page.waitForFunction(() => window.__LF.app.state.player.y > 13.5, null, { timeout: 20000 });
  await page.keyboard.up('KeyS');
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
    const x0 = Math.round((m.x - 10) * ap.dpr), y0 = Math.round((m.y + m.h + 2) * ap.dpr), w = Math.round((m.w + 20) * ap.dpr), h = Math.round(70 * ap.vh / 1080 * ap.dpr);
    const img = ctx.getImageData(x0, y0, Math.min(w, cv.width - x0), h).data;
    let amber = 0;
    for (let i = 0; i < img.length; i += 4) if (img[i] > 150 && img[i + 1] > 90 && img[i + 1] < 200 && img[i + 2] < 110) amber++;
    return { doorInPanel: sx >= m.x && sx <= m.x + m.w && sy >= m.y && sy <= m.y + m.h, sx, sy, panel: m, amber };
  });
  C.ok(g.doorInPanel && g.amber > 150, '미니맵 패널에 가려진 동쪽 문의 스폰 예고 화살표가 패널 아래에 보임', JSON.stringify(g));
  await shot(page, 'camera_03_warn_covered_door');
  await s.browser.close(); C.ok(s.errors.length === 0, '가려진 문 예고: 콘솔 오류 0', s.errors.join('|'));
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
    if (size[1] === 720) {
      const keys = await page.evaluate(() => Array.from(document.querySelectorAll('#menu [data-key]')).map((e) => e.getAttribute('data-key')));
      C.ok(keys.join(',') === 'mode,startSkill,start,holeSlow', '설정 화면: 비교용 선택지(입력·카메라·추락·지형) 없음, 시작 공격 선택 있음', keys.join(','));
      const def = await page.evaluate(() => { const s = window.__LF.app.sel; return s.mode + '/' + s.startSkill + '/' + s.start + '/' + s.holeSlow; });
      C.ok(def === 'slice/spin/fixed/', '설정 화면 기본값: 90초 런 / 일반+회전 / 중앙 고정 / 구멍 감속 끔', def);
      const hs = await page.evaluate(() => { const seg = document.querySelector('#menu [data-key=holeSlow]'); return { labels: Array.from(seg.querySelectorAll('button')).map((b) => b.textContent + (b.classList.contains('on') ? '*' : '')), help: document.querySelector('[data-help=holeSlow]').textContent }; });
      C.ok(hs.labels.join('|') === '끔*|켬 (×0.70)' && hs.help.indexOf('끔') === 0, '설정 화면: 구멍 위 적 감속이 끔/켬 두 단추로 보이고 지금 값(끔)이 표시됨, 설명 글 있음', hs.labels.join('|') + ' / ' + hs.help);
      await page.click('[data-key=holeSlow] [data-val="1"]');
      const hs2 = await page.evaluate(() => ({ on: document.querySelector('#menu [data-key=holeSlow] button.on').textContent, help: document.querySelector('[data-help=holeSlow]').textContent, sel: window.__LF.app.sel.holeSlow }));
      C.ok(hs2.on.indexOf('켬') === 0 && hs2.help.indexOf('켬') === 0 && hs2.sel === '1', '설정 화면: 켬을 누르면 표시와 설명이 켬으로 바뀜', hs2.on + ' / ' + hs2.help);
      await shot(page, 'screen_menu_holeslow_on');
      await page.click('[data-key=holeSlow] [data-val=""]');
    }
    await page.click('[data-key=mode] [data-val=slice]');
    await page.click('#btnStart');
    await L.waitUi(page, 'playing');
    await L.moveTo(page, 12.5, 8.5);
    const cv = await page.evaluate(() => { const r = document.getElementById('cv').getBoundingClientRect(); return { w: r.width, h: r.height, l: r.left, t: r.top }; });
    C.ok(Math.abs(cv.w / cv.h - 16 / 9) < 0.01 && cv.w <= size[0] && cv.h <= size[1], tag + ': 화면 비율 16:9 유지', Math.round(cv.w) + 'x' + Math.round(cv.h) + ' @' + Math.round(cv.l) + ',' + Math.round(cv.t));
    await harvestE(page, 10, 8);
    let a = await L.snap(page);
    C.ok(a.hand === 'held' && await holeShown(page, 10, 8), tag + ': 클릭 좌표 일치(칸 (10,8) 채취)');
    await page.waitForFunction(() => window.__LF.app.state.time > 6.2, null, { timeout: 20000 });
    await shot(page, 'screen_' + tag + '_play');
    await s.browser.close();
    C.ok(s.errors.length === 0 && s.blocked.length === 0, tag + ': 콘솔 오류 0, 외부 요청 0', s.errors.join('|'));
  }
  // 실행 중 창 크기 변경
  let s = await L.open({ width: 1280, height: 720, query: Q({ auto: 1, mode: 'practice', mute: 1 }) });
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

  // 시작 위치 선택 + 지형 시나리오(지형은 자체 QA 전용 주소 인자)
  s = await L.open({ width: 1280, height: 720, query: 'mute=1&terrain=1' });
  page = s.page;
  await page.click('[data-key=mode] [data-val=slice]');
  await page.click('[data-key=start] [data-val=pick]');
  await page.click('[data-key=holeSlow] [data-val="1"]');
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
  await shot(page, 'screen_terrain_start');
  await press(page, 'Escape'); await L.waitUi(page, 'paused');
  await page.click('#btnPauseMenu'); await L.waitUi(page, 'menu');
  await page.click('[data-key=startSkill] [data-val=pierce]');
  await page.click('[data-key=start] [data-val=fixed]');
  await page.click('#btnStart'); await L.waitUi(page, 'playing');
  await page.waitForFunction(() => window.__LF.app.state.time > 8, null, { timeout: 20000 });
  await shot(page, 'screen_terrain_pierce');
  a = await L.snap(page);
  C.ok(a.owned.pierce && !a.owned.spin && a.preset.startSkill === 'pierce' && a.preset.holeSlow === true && a.initial === 330 && Math.abs(a.cam.scale - 80) < 1e-6, '설정 화면에서 바꾼 시작 공격(관통)과 구멍 감속이 다음 런에 적용, 카메라는 추적 고정', JSON.stringify(a.owned) + ' ' + a.cam.scale);
  await s.browser.close(); C.ok(s.errors.length === 0, '시작 위치 선택: 콘솔 오류 0', s.errors.join('|'));
  fs.writeFileSync(path.join(RESULTS, C.name + '.json'), JSON.stringify(C, null, 1));
  return C;
}

// ------------------------------------------------------------------
// 6. 연타·동시 입력, 재시작 반복
async function scStress() {
  const C = L.makeChecker('stress');
  const s = await L.open({ query: Q({ auto: 1, mode: 'slice', mute: 1 }) });
  const page = s.page;
  await L.waitUi(page, 'playing');
  let seed = 12345; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const keys = ['KeyW', 'KeyA', 'KeyS', 'KeyD'];
  for (let i = 0; i < 500; i++) {
    const r = rnd();
    if (r < 0.26) { await page.mouse.down(); await page.mouse.up(); }
    else if (r < 0.30) await page.keyboard.press('Digit' + (1 + Math.floor(rnd() * 5)));
    else if (r < 0.34) await page.mouse.wheel(0, rnd() < 0.5 ? 100 : -100);
    else if (r < 0.45) { await page.mouse.down({ button: 'right' }); await page.mouse.up({ button: 'right' }); }
    else if (r < 0.60) await page.keyboard.press('KeyE');
    else if (r < 0.80) await page.mouse.move(200 + rnd() * 880, 100 + rnd() * 520);
    else if (r < 0.90) await page.keyboard.down(keys[Math.floor(rnd() * 4)]);
    else await page.keyboard.up(keys[Math.floor(rnd() * 4)]);
    if (i % 50 === 0) { await page.mouse.down(); await page.mouse.down({ button: 'right' }); await page.keyboard.press('KeyE'); await page.keyboard.press('Digit2'); await page.mouse.wheel(0, 100); await page.mouse.up(); await page.mouse.up({ button: 'right' }); }
    const ui = await page.evaluate(() => window.__LF.app.ui);
    if (ui === 'result') { await press(page, 'KeyR'); await L.waitUi(page, 'playing'); }
  }
  for (const k of keys) await page.keyboard.up(k);
  let a = await L.snap(page);
  C.ok(a.violations.length === 0, '무작위 연타·동시 입력 500회(방식 키·휠 포함): 자체 검사 위반 0', a.violations.join('|'));
  C.ok(a.owned[a.mode] === true && a.stats.modeSwitches > 0, '연타 뒤에도 현재 방식은 가진 방식, 방식 전환이 실제로 일어남', a.mode + ' / 전환 ' + a.stats.modeSwitches);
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
  C.ok(a.floor === 400 && a.time < 1 && a.enemies.length === 0 && a.hand === 'empty' && a.player.hp === 100 && a.player.x === 9.5 && a.mode === 'normal' && a.stats.modeSwitches === 0, '재시작 20회: 매번 초기 상태(공격 방식은 일반으로)', 't=' + a.time.toFixed(2));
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
function decideInPage(arg) {
  const firedId = arg.fired, sty = arg.style;
  const a = window.__LF.app, st = a.state, p = st.player, g = st.grid, cfg = st.cfg, h = st.hand;
  const B = window.__bot || (window.__bot = { claims: {}, last: 0, tgt: -1 });
  const SPIN_NEAR = 2.0;       // 회전을 쓰는 거리. 일반 적이 닿는 띠의 바깥 끝(2.15칸) 바로 안쪽(tests/helpers/bots.js와 같은 값)
  const specOf = (m) => m === 'spin' ? { dmg: cfg.spinDamage, radius: cfg.spinRadius, orbit: true }
    : m === 'pierce' ? { dmg: cfg.pierceDmg1, radius: cfg.pierceRadius, speed: cfg.pierceSpeed, range: cfg.pierceRange }
      : { dmg: cfg.projDamage, radius: cfg.projRadius, speed: cfg.projSpeed, range: cfg.projRange };
  const fl = (x, y) => { const cx = Math.floor(x), cy = Math.floor(y); return cx >= 0 && cy >= 0 && cx < g.w && cy < g.h && g.tile[cy * g.w + cx] !== -1; };
  if (firedId != null) {
    const e = st.enemies.find((x) => x.id === firedId), d = e ? Math.hypot(e.x - p.x, e.y - p.y) : 4;
    const fs0 = specOf(st.mode);
    B.claims[firedId] = st.time + (fs0.orbit ? 0.3 : d / fs0.speed) + 0.2;
  }
  const out = { ui: a.ui, t: st.time, alive: p.status === 'alive', lock: p.moveLock, dir: [0, 0], hand: h.state, ready: st.time >= st.fireReadyAt, target: null, cand: !!st.candidate, slot: 0 };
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
  // 공격 방식 고르기(tests/helpers/bots.js의 이동 사격 봇과 같은 기준)
  const skill = st.owned.spin ? 'spin' : 'pierce';
  let want = 'normal';
  if (sty === 'skill') want = skill;
  else if (sty === 'smart') {
    const sp = specOf(skill), ux = (target.x - p.x) / td, uy = (target.y - p.y) / td;
    let n = 0;
    for (const e of st.enemies) {
      if (skill === 'spin') { if (e.entered && Math.hypot(e.x - p.x, e.y - p.y) < SPIN_NEAR) n++; continue; }      // 회전: 내 둘레 가까이에 붙은 적
      const ox = e.x - p.x, oy = e.y - p.y, along = ox * ux + oy * uy;
      if (along > 0 && along < sp.range && Math.abs(ox * uy - oy * ux) < sp.radius + e.r + 0.4) n++;
    }
    if (skill === 'spin') { if (n >= 2) want = skill; }
    else if (td <= sp.range - 0.5 && (n >= 2 || target.type === 'fast')) want = skill;
  }
  if (want !== st.mode && (sty !== 'smart' || (h.state === 'held' && out.ready))) out.slot = [0, 'normal', 'spin', 0, 'pierce'].indexOf(want);
  const spec = specOf(want);
  // 회전은 직선으로 날지 않는다: 표적이 내 둘레(SPIN_NEAR) 안에 들어왔을 때 표적 쪽에서 시작하게 쏜다
  const reach = spec.orbit ? SPIN_NEAR : spec.range - 0.5;
  const lead = spec.orbit ? 0 : td / spec.speed + 0.03, dt = 1 / cfg.tickHz;
  const c = window.__LF.toClient(target.x + (target.x - target.px) / dt * lead, target.y + (target.y - target.py) / dt * lead);
  out.target = { id: target.id, x: c.x, y: c.y, d: td, inRange: td <= reach, oneShot: target.hp <= spec.dmg };
  return out;
}
async function autoRun(opts) {
  const tag = opts.tag;
  const C = L.makeChecker('run_' + tag);
  const vdir = opts.video ? L.ensureDir(path.join(VIDEOS, '_tmp_' + tag)) : null;
  const s = await L.open({ width: opts.width || 1280, height: opts.height || 720, video: vdir, query: Q(Object.assign({ auto: 1, mode: 'slice', mute: 1 }, opts.query || {})) });
  const page = s.page;
  await L.waitUi(page, 'playing');
  const down = {}; const KEY = { '1,0': 'KeyD', '-1,0': 'KeyA', '0,1': 'KeyS', '0,-1': 'KeyW' };
  const setDir = async (d) => {
    const want = {}; if (d[0]) want[KEY[d[0] + ',0']] = 1; if (d[1]) want[KEY['0,' + d[1]]] = 1;
    for (const k of Object.keys(down)) if (!want[k]) { await page.keyboard.up(k); delete down[k]; }
    for (const k of Object.keys(want)) if (!down[k]) { await page.keyboard.down(k); down[k] = 1; }
  };
  const style = opts.style || 'normal';
  const shotsAt = (opts.shots || []).slice();
  let lastAct = 0, fired = null;
  for (;;) {
    const d = await page.evaluate(decideInPage, { fired, style }); fired = null;
    if (d.ui !== 'playing') break;
    if (shotsAt.length && d.t >= shotsAt[0]) { await shot(page, 'run_' + tag + '_t' + String(shotsAt.shift()).padStart(2, '0')); }
    if (!d.alive) { await setDir([0, 0]); await sleep(40); continue; }
    if (d.lock) await setDir([0, 0]); else await setDir(d.dir);
    const now = Date.now();
    if (d.target) {
      await page.mouse.move(d.target.x, d.target.y);
      if (d.slot) await page.keyboard.press('Digit' + d.slot);
      if (d.hand === 'held') {
        if (d.ready && d.target.inRange && now - lastAct > 60) { await page.mouse.down(); await page.mouse.up(); lastAct = now; if (d.target.oneShot) fired = d.target.id; }
      } else if (d.hand === 'empty' && d.cand && now - lastAct > 90) { await sleep(20); await page.mouse.down(); await page.mouse.up(); lastAct = now; }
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
  C.ok(a.stats.maxEnemySpeed < 4.5 - 1e-9, tag + ': 적 최고 속도 < 플레이어(4.5)', a.stats.maxEnemySpeed.toFixed(3));
  if (!opts.maxTime) {
    // p2-a3 기록 보완: 구멍 감속 설정, 비행 중이던 발판, 회전이 끝난 이유의 합, 마지막 안전 칸과 작은 최종 맵, 프레임 건수와 비율
    const slowOn = !!(opts.query && opts.query.holeSlow);
    const mapRows = summary.split('\n').filter((l) => /^[#.PS]{20}$/.test(l.trim()));
    const fl = a.stats.byMode, inAir = /종료 시 비행 중 (\d+)/.exec(summary), ends = a.stats.spinEnds;
    const wide = await page.evaluate(() => { const t = document.getElementById('summary'); return [t.scrollWidth, t.clientWidth]; });
    C.ok(wide[0] <= wide[1], tag + ': 결과 요약의 모든 줄이 상자 너비 안에 들어옴(가로로 잘리지 않음)', wide.join(' / '));
    C.ok(summary.indexOf('구멍 감속 ' + (slowOn ? '켬' : '끔')) > 0, tag + ': 결과 요약에 구멍 감속 설정(' + (slowOn ? '켬' : '끔') + ') 표시');
    C.ok(!!inAir && summary.indexOf('마지막 안전 칸') > 0 && mapRows.length === 20 && /프레임 \d+개 \/ 프레임 시간 평균 [\d.]+ms, 최대 \d+ms\n  20ms 초과 \d+건\([\d.]+%\), 34ms 초과 \d+건\([\d.]+%\)/.test(summary), tag + ': 결과 요약에 종료 시 비행 중 발판, 마지막 안전 칸, 20줄 최종 맵, 프레임 건수와 비율 표시', '맵 ' + mapRows.length + '줄');
    C.ok(!!inAir && fl.spin.shots === ends.hits + ends.time + ends.fall + (await page.evaluate(() => window.__LF.app.state.projectiles.filter((q) => q.orbit).length)), tag + ': 회전 투척 수 = 끝난 이유 합계 + 종료 시 비행 중이던 회전', fl.spin.shots + ' = ' + JSON.stringify(ends));
  }
  if (!opts.maxTime) C.ok(summary.indexOf('방식별:') > 0 && summary.indexOf('LAST FLOOR ' + (await page.evaluate(() => window.__LF.buildId)) + ' 측정 요약') === 0, tag + ': 결과 요약에 방식별 기록 표시');
  if (style === 'skill') C.ok(a.stats.byMode[a.owned.spin ? 'spin' : 'pierce'].shots >= 3 && a.stats.byMode.normal.shots === 0, tag + ': 고른 방식으로만 던짐', JSON.stringify(a.stats.byMode));
  C.ok(a.stats.kills >= 3, tag + ': 자동 입력으로 처치가 일어남', 'kills ' + a.stats.kills + ' / t ' + a.time.toFixed(1));
  C.summary = summary; C.over = a.overReason; C.time = a.time; C.stats = { kills: a.stats.kills, shots: a.stats.shots, byMode: a.stats.byMode, multiKillShots: a.stats.multiKillShots, bestMultiKill: a.stats.bestMultiKill, killsByType: a.stats.killsByType, spawnedByType: a.stats.spawnedByType, modeSwitches: a.stats.modeSwitches };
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
const RUNS = {
  run_spin_smart: { tag: 'spin_smart', query: { skill: 'spin' }, style: 'smart', shots: [12, 40, 70, 88] },
  run_pierce_smart: { tag: 'pierce_smart', query: { skill: 'pierce' }, style: 'smart', shots: [40, 70, 88] },
  run_normal_only: { tag: 'spin_normal_only', query: { skill: 'spin' }, style: 'normal', shots: [75] },
  run_spin_only: { tag: 'spin_only', query: { skill: 'spin' }, style: 'skill', shots: [35, 50] },
  run_pierce_only: { tag: 'pierce_only', query: { skill: 'pierce' }, style: 'skill', shots: [35, 50] },
  // 구멍 위 적 감속 켬(p2-a3 사용자 평가 권장 설정): 상황 판단, 회전 강제, 관통
  run_slow: { tag: 'spin_smart_holeSlow', query: { skill: 'spin', holeSlow: 1 }, style: 'smart', shots: [65] },
  run_slow_spin_only: { tag: 'spin_only_holeSlow', query: { skill: 'spin', holeSlow: 1 }, style: 'skill', shots: [35, 60] },
  run_slow_pierce: { tag: 'pierce_smart_holeSlow', query: { skill: 'pierce', holeSlow: 1 }, style: 'smart', shots: [65] },
  run_terrain: { tag: 'pierce_smart_terrain', query: { skill: 'pierce', terrain: 1 }, style: 'smart', shots: [20, 45] },
  run_1080: { tag: 'spin_smart_1080p', query: { skill: 'spin' }, style: 'smart', shots: [40, 80], width: 1920, height: 1080 },
  // 영상용 런. 회전은 상황 판단 봇이 거의 쓰지 않아(적이 뭉치기 전에 하나씩 잡는다) 회전만 쓰는 봇으로 찍는다.
  video_spin: { tag: 'video_spin_only_holeSlow', query: { skill: 'spin', holeSlow: 1 }, style: 'skill', video: true, videoName: 'run_spin_only_holeslow_on_auto_input' },
  video_pierce: { tag: 'video_pierce_smart', query: { skill: 'pierce' }, style: 'smart', video: true, videoName: 'run_pierce_start_auto_input' },
};

// ------------------------------------------------------------------
// 8. 조작 시연 영상(연습 모드): 채취 → 운반 → 원위치 설치 → 투척 → 추락·복귀
async function scDemoVideo() {
  const C = L.makeChecker('demo_video');
  const vdir = L.ensureDir(path.join(VIDEOS, '_tmp_demo'));
  const s = await L.open({ video: vdir, query: Q({ auto: 1, mode: 'practice', mute: 1 }) });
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
// 8b. 공격 3종과 적 3종 시연 영상(연습 모드). 적은 자체 QA용 배치 기능으로 세워 둔 것이고 입력은 모두 자동이다.
async function scDemoModes() {
  const C = L.makeChecker('demo_modes');
  const record = async (skill, videoName, script) => {
    const vdir = L.ensureDir(path.join(VIDEOS, '_tmp_' + videoName));
    const s = await L.open({ video: vdir, query: Q({ auto: 1, mode: 'practice', mute: 1, skill }) });
    const page = s.page;
    await L.waitUi(page, 'playing');
    const glide = async (wx, wy) => { const c = await L.toClient(page, wx, wy); await page.mouse.move(c.x, c.y, { steps: 10 }); await sleep(120); };
    const click = async () => { await page.mouse.down(); await page.mouse.up(); };
    // 빈손이면 좌클릭으로 채취하고, 든 뒤 다시 좌클릭으로 던진다
    const throwAt = async (wx, wy) => {
      await glide(wx, wy);
      await click();
      await page.waitForFunction(() => window.__LF.app.state.hand.state === 'held', null, { timeout: 5000 });
      await page.waitForFunction(() => window.__LF.app.state.time >= window.__LF.app.state.fireReadyAt, null, { timeout: 5000 });
      await sleep(260);
      await click();
      await page.waitForFunction(() => window.__LF.app.state.projectiles.length === 0, null, { timeout: 5000 });
      await sleep(420);
    };
    await script({ page, glide, click, throwAt });
    const a = await L.snap(page);
    await sleep(500);
    await s.context.close();
    const f = fs.readdirSync(vdir).filter((x) => x.endsWith('.webm'))[0];
    if (f) fs.renameSync(path.join(vdir, f), path.join(VIDEOS, videoName + '.webm'));
    fs.rmSync(vdir, { recursive: true, force: true });
    await s.browser.close();
    C.ok(s.errors.length === 0 && s.blocked.length === 0 && a.violations.length === 0, videoName + ': 콘솔 오류 0, 자체 검사 위반 0', s.errors.join('|'));
    return a;
  };

  // (1) 일반 + 회전: 적 3종의 모양과 HP, 일반 공격, 회전(고정 원)으로 내 둘레의 적 넷 처리, 걸으면서 회전, 움직이는 적 3종
  let a = await record('spin', 'demo_attack_normal_spin_enemy_types_auto_input_staged', async ({ page, glide, throwAt }) => {
    await glide(12.5, 9.5); await sleep(500);
    await stage(page, [['normal', 13.5, 7.6], ['fast', 14.5, 9.5], ['heavy', 13.5, 11.4]]);
    await sleep(1500);
    await throwAt(13.5, 7.6);                                  // 일반 → 일반 적: 한 장
    await throwAt(14.5, 9.5);                                  // 일반 → 고속 적: 한 장
    for (let i = 0; i < 3; i++) await throwAt(13.5, 11.4);     // 일반 → 중장갑: 세 장
    await sleep(500);
    const PD = { x: 9.5, y: 9.5 }, aimD = [12.5, 8.3];           // 플레이어는 여기까지 움직이지 않았다
    await stage(page, [0.2, 0.4, 0.6, 0.8].map((f) => ['normal', ...circlePt(PD, aimD, f)]));
    await sleep(900);
    await page.keyboard.press('Digit2'); await sleep(700);
    await throwAt(aimD[0], aimD[1]);                           // 회전 1타: 내 둘레의 넷 모두 65
    await throwAt(aimD[0], aimD[1]);                           // 회전 2타: 넷 한꺼번에 처치
    await sleep(600);
    // 걸으면서 회전: 궤적의 중심이 플레이어를 따라온다(적 없음, 발판 1장 소모)
    // 지금까지 오른쪽 칸들을 들어 구멍이 생겼으므로 구멍이 없는 왼쪽으로 걷는다(왼쪽 위 대각선 칸을 든다)
    await glide(7.6, 7.6);
    await page.mouse.down(); await page.mouse.up();
    await page.waitForFunction(() => window.__LF.app.state.hand.state === 'held' && window.__LF.app.state.time >= window.__LF.app.state.fireReadyAt, null, { timeout: 5000 });
    await page.keyboard.down('KeyA'); await sleep(200);
    await page.mouse.down(); await page.mouse.up();
    await sleep(900); await page.keyboard.up('KeyA'); await sleep(300);
    await page.keyboard.down('KeyD'); await sleep(1050); await page.keyboard.up('KeyD'); await sleep(400);
    await page.mouse.wheel(0, 100); await sleep(500);          // 휠: 일반으로
    await page.keyboard.press('Digit4'); await sleep(900);     // 아직 없는 방식 안내
    // 움직이는 적 3종(같은 거리에서 출발): 속도 차이
    await page.evaluate(() => { window.__LF.spawn('heavy', 17.5, 6.5); window.__LF.spawn('normal', 17.5, 9.5); window.__LF.spawn('fast', 17.5, 12.5); });
    await glide(16.5, 9.5); await sleep(1300);
    const down = {}; const KEY = { '1,0': 'KeyD', '-1,0': 'KeyA', '0,1': 'KeyS', '0,-1': 'KeyW' };
    const setDir = async (d) => {
      const want = {}; if (d[0]) want[KEY[d[0] + ',0']] = 1; if (d[1]) want[KEY['0,' + d[1]]] = 1;
      for (const k of Object.keys(down)) if (!want[k]) { await page.keyboard.up(k); delete down[k]; }
      for (const k of Object.keys(want)) if (!down[k]) { await page.keyboard.down(k); down[k] = 1; }
    };
    let fired = null, lastAct = 0; const t0 = Date.now();
    while (Date.now() - t0 < 14000) {
      const d = await page.evaluate(decideInPage, { fired, style: 'normal' }); fired = null;
      if (!d.alive || (await page.evaluate(() => window.__LF.app.state.enemies.length)) === 0) break;
      await setDir(d.lock ? [0, 0] : d.dir);
      const now = Date.now();
      if (d.target) {
        await page.mouse.move(d.target.x, d.target.y);
        if (d.hand === 'held') { if (d.ready && d.target.inRange && now - lastAct > 60) { await page.mouse.down(); await page.mouse.up(); lastAct = now; if (d.target.oneShot) fired = d.target.id; } }
        else if (d.hand === 'empty' && d.cand && now - lastAct > 90) { await sleep(20); await page.mouse.down(); await page.mouse.up(); lastAct = now; }
      }
      await sleep(12);
    }
    await setDir([0, 0]); await sleep(900);
  });
  C.ok(a.stats.byMode.normal.shots >= 5 && a.stats.byMode.spin.shots === 3 && a.stats.bestMultiKill === 4 && a.stats.kills >= 9 && a.stats.spinEnds.hits === 2 && a.stats.spinEnds.time === 1, '시연(일반+회전): 일반으로 3종 처치, 회전 두 장으로 내 둘레의 넷 처치, 걸으면서 회전 한 장(한 바퀴), 움직이는 3종 처치', 'kills ' + a.stats.kills + ' ' + JSON.stringify(a.stats.byMode));

  // (2) 일반 + 관통: 한 줄의 고속 적 넷, 일반 적 다섯 줄(피해가 줄어듦), 잠긴 칸
  a = await record('pierce', 'demo_attack_pierce_auto_input_staged', async ({ page, glide, throwAt }) => {
    await glide(12.5, 9.5); await sleep(500);
    await stage(page, [['fast', 12.5, 9.5], ['fast', 13.5, 9.5], ['fast', 14.5, 9.5], ['fast', 15.5, 9.5]]);
    await sleep(1200);
    await page.keyboard.press('Digit4'); await sleep(700);
    await throwAt(15.5, 9.5);                                  // 관통: 고속 넷을 한 장으로
    await sleep(500);
    await stage(page, [['normal', 12.5, 9.5], ['normal', 13.5, 9.5], ['normal', 14.5, 9.5], ['normal', 15.5, 9.5], ['normal', 16.5, 9.5]]);
    await sleep(1200);
    await throwAt(16.5, 9.5);                                  // 75 → 70 → 65 → 60, 다섯째는 맞지 않음
    await sleep(500);
    await throwAt(16.5, 9.5);                                  // 앞의 넷 처치
    await page.keyboard.press('Digit1'); await sleep(600);
    await throwAt(16.5, 9.5);                                  // 일반으로 남은 하나
    await page.keyboard.press('Digit2'); await sleep(900);     // 아직 없는 방식(회전)
    await page.keyboard.press('Digit3'); await sleep(900);     // 비어 있는 칸
  });
  C.ok(a.stats.byMode.pierce.shots === 3 && a.stats.bestMultiKill === 4 && a.stats.kills === 9 && a.stats.multiKillShots === 2, '시연(일반+관통): 관통 한 장으로 고속 넷, 두 장으로 일반 넷, 일반으로 마지막 하나', 'kills ' + a.stats.kills + ' ' + JSON.stringify(a.stats.byMode));
  fs.writeFileSync(path.join(RESULTS, C.name + '.json'), JSON.stringify(C, null, 1));
  return C;
}

// ------------------------------------------------------------------
// 9. 성능: 적 상한(40) 상태 프레임 시간. 헤드리스·소프트웨어 렌더링이므로 사용자 PC를 대표하지 않는다.
async function scPerf(width, height, seconds) {
  const C = L.makeChecker('perf_' + width + 'x' + height);
  const s = await L.open({ width, height, query: Q({ auto: 1, mode: 'slice', mute: 1, cfg: 'playerMaxHp:100000000,sliceLength:' + (70 + seconds) }) });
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
  const s = await L.open({ query: Q({ auto: 1, mode: 'slice', mute: 1, cfg: 'sliceLength:5' }) });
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
  // 한 번 채취해 던지는 묶음(빈손 좌클릭 = 자동 채취, 다시 좌클릭 = 발사)
  const throwAt = async (page) => {
    const e = await firstEnemy(page);
    await L.moveTo(page, e.x, e.y); await L.waitTicks(page, 3);
    await page.mouse.down(); await page.mouse.up();
    await page.waitForFunction(() => window.__LF.app.state.hand.state === 'held', null, { timeout: 5000 });
    const e2 = await firstEnemy(page);
    await L.moveTo(page, e2.x, e2.y); await L.waitTicks(page, 2);
    await page.mouse.down(); await page.mouse.up(); await L.waitTicks(page, 40);
  };
  let s = await L.open({ query: Q({ auto: 1, mode: 'slice' }), init: countAudio });
  let page = s.page;
  await L.waitUi(page, 'playing');
  await L.moveTo(page, 12.5, 9.5);
  await throwAt(page);
  await page.waitForFunction(() => window.__LF.app.state.stats.kills >= 1, null, { timeout: 5000 });
  await L.waitTicks(page, 5);
  let au = await page.evaluate(() => { const A = window.__LF.app.audio; return { osc: window.__osc, noise: window.__noise, state: A.ctx ? A.ctx.state : 'none', muted: A.muted, calls: Object.assign({}, A.calls), played: A.played }; });
  C.ok(au.state === 'running' && au.muted === false, '소리: 첫 입력 후 오디오 컨텍스트 동작', au.state);
  C.ok(au.osc >= 3 && au.noise >= 2 && au.played === au.osc + au.noise, '소리: 합성 코드 실행(발진기 ' + au.osc + ', 잡음 ' + au.noise + '), 실제 재생 횟수와 일치', 'played ' + au.played);
  C.ok(au.calls.harvest >= 1 && au.calls.throw >= 1 && au.calls.kill >= 1, '소리: 채취 완료음·투척음·처치음 요청', JSON.stringify(au.calls));
  await page.keyboard.press('KeyM');
  const before = au;
  await throwAt(page);
  au = await page.evaluate(() => { const A = window.__LF.app.audio; return { osc: window.__osc, noise: window.__noise, shots: window.__LF.app.state.stats.shots, calls: Object.assign({}, A.calls), played: A.played }; });
  C.ok(au.osc === before.osc && au.noise === before.noise && au.played === before.played && au.shots >= 2 && au.calls.throw > before.calls.throw, '음소거(M) 중에는 소리를 만들지 않음(요청은 들어오되 재생 0)', 'osc ' + au.osc + ' played ' + au.played + ' shots ' + au.shots);
  await page.keyboard.press('KeyM');
  await page.keyboard.press('Digit2'); await L.waitTicks(page, 4);
  const au2 = await page.evaluate(() => { const A = window.__LF.app.audio; return { calls: Object.assign({}, A.calls), played: A.played }; });
  C.ok(au2.calls.switch >= 1 && au2.played > au.played, '음소거 해제 후 방식 전환음이 난다', JSON.stringify(au2.calls));
  // 효과음 크기(V5-18): 소리를 내지 않고 같은 합성 코드를 계산해서 잰다. 귀로 듣는 확인을 대신하지 않는다
  const lv = await page.evaluate(async () => {
    const m = window.__LF.measureSfx, o = {};
    for (const [k, n, a2, t] of [['throwNormal', 'throw', 'normal'], ['throwSpin', 'throw', 'spin'], ['throwPierce', 'throw', 'pierce'], ['hit', 'hit'], ['hitHeavy', 'hitHeavy'], ['kill', 'kill', 1], ['kill2', 'kill', 2], ['kill4x4', 'kill', 4, 4], ['hit4', 'hit', undefined, 4], ['harvest', 'harvest'], ['place', 'place'], ['hurt', 'hurt'], ['fall', 'fall'], ['switch', 'switch']]) o[k] = await m(n, a2, t);
    return o;
  });
  const lvTxt = Object.keys(lv).map((k) => k + ' ' + lv[k].peak + '/' + lv[k].rms).join(', ');
  const thrMax = Math.max(lv.throwNormal.peak, lv.throwSpin.peak, lv.throwPierce.peak), thrRms = Math.max(lv.throwNormal.rms, lv.throwSpin.rms, lv.throwPierce.rms);
  C.ok(Object.keys(lv).every((k) => lv[k].peak < 0.98), '효과음 크기: 어느 소리도, 같은 소리 넷이 겹쳐도 최댓값 1 미만(깨지지 않음)', lvTxt);
  C.ok(lv.hit.peak > thrMax * 1.8 && lv.kill.peak > lv.hit.peak && lv.hit.rms > thrRms * 1.5 && lv.kill.rms > lv.hit.rms * 1.5, '효과음 크기: 투척 < 타격 < 처치(최댓값과 평균 크기 모두)', 'throw ' + thrMax + ' hit ' + lv.hit.peak + ' kill ' + lv.kill.peak);
  C.ok(lv.hitHeavy.rms > lv.hit.rms * 1.5, '효과음 크기: 중장갑 타격은 일반 타격보다 묵직함(평균 크기 1.5배 이상)', lv.hitHeavy.rms + ' vs ' + lv.hit.rms);
  C.levels = lv;
  await s.browser.close(); C.ok(s.errors.length === 0, '소리 켠 상태: 콘솔 오류 0', s.errors.join('|'));

  // 추락음 + 한글 입력 상태(키 값이 Process로 오는 경우)에서도 물리 키로 동작
  s = await L.open({ query: Q({ auto: 1, mode: 'practice' }), init: countAudio });
  page = s.page;
  await L.waitUi(page, 'playing');
  await page.keyboard.press('KeyM'); await page.keyboard.press('KeyM'); await L.waitTicks(page, 3);     // 첫 입력(소리 허용). 음소거를 켰다 끈다
  await L.moveTo(page, 10.5, 9.5); await L.waitTicks(page, 3);
  await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE', key: 'Process', keyCode: 229, bubbles: true })));
  await L.waitTicks(page, 14);
  let a = await L.snap(page);
  C.ok(a.hand === 'held' && a.handCell[0] === 10, '한글 입력 상태를 흉내 낸 키 이벤트(key=Process, code=KeyE)로 채취', a.hand);
  await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyD', key: 'Process', keyCode: 229, bubbles: true })));
  await page.waitForFunction(() => window.__LF.app.state.stats.falls.length >= 1, null, { timeout: 5000 });
  await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyD', key: 'Process', keyCode: 229, bubbles: true })));
  await L.waitTicks(page, 10);
  au = await page.evaluate(() => ({ osc: window.__osc, calls: Object.assign({}, window.__LF.app.audio.calls) }));
  C.ok(au.osc >= 1 && au.calls.fall >= 1 && au.calls.harvest >= 1, '소리: 채취 완료음·추락음 합성 코드 실행', JSON.stringify(au.calls));
  await s.browser.close(); C.ok(s.errors.length === 0, '한글 입력 흉내: 콘솔 오류 0', s.errors.join('|'));

  // 화면 배율(윈도우 125~200% 배율, 고해상도 모니터)
  for (const scale of [1.5, 2]) {
    s = await L.open({ scale, query: Q({ auto: 1, mode: 'practice', mute: 1 }) });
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
  await page.click('[data-key=startSkill] [data-val=pierce]');
  await page.click('#btnStart');
  await L.waitUi(page, 'playing'); await L.waitTicks(page, 30);
  await page.keyboard.press('Enter'); await page.keyboard.press('Space'); await L.waitTicks(page, 30);
  a = await L.snap(page);
  const sel = await page.evaluate(() => window.__LF.app.sel.startSkill + '/' + window.__LF.app.ui);
  C.ok(a.tick >= 60 && sel === 'pierce/playing', '플레이 중 Enter·Space가 숨은 버튼을 누르지 않음', 'tick ' + a.tick + ' ' + sel);
  await s.browser.close(); C.ok(s.errors.length === 0, '포커스: 콘솔 오류 0', s.errors.join('|'));
  fs.writeFileSync(path.join(RESULTS, C.name + '.json'), JSON.stringify(C, null, 1));
  return C;
}

const SCENARIOS = {
  timeup: scTimeup, misc: scMisc,
  basics: scBasics, fall: scFall, combat: scCombat, hud: scHud, fx: scFx, camera: scCamera, screens: scScreens, stress: scStress, demo: scDemoVideo, demo_modes: scDemoModes,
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
