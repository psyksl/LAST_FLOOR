// T-A03b 나선 회전(p2-a2, 결정 V5-18): 궤적, 끝나는 조건, 최대 4마리, 같은 적 한 번, 경로 밖은 맞지 않음, 추락, 표시와 궤적의 일치, 결정론.
// docs/P2_PLAN.md 4.2의 [변경 V5-18]과 16절. p2-a1의 직선 회전 시험(최대 4마리, 같은 적 한 번, 사거리 7칸, 다중 처치)을 이 파일이 대신한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mk, run, place, addEnemy, give, shoot, still, carve, inp } from './helpers/util.js';
import { modeSpec, spinOffset, spinPreviewPath, ORBIT_SUB } from '../src/sim/rules.js';
import { makeConfig, makePreset } from '../src/config.js';
import { createState } from '../src/sim/state.js';
import { step } from '../src/sim/step.js';
import { checkInvariants, floorCount } from '../src/sim/metrics.js';
import { makeRng } from '../src/sim/rng.js';

const CFG = makeConfig(), ORB = modeSpec(CFG, 'spin').orbit;
const spent = (s) => s.tiles.filter((t) => t.state === 'SPENT').length;
const near = (a, b, eps) => Math.abs(a - b) <= (eps || 1e-9);
// 발판을 쥐여 주고 (tx, ty) 쪽으로 회전을 쏜다(발사 틱까지만 진행).
function fireSpin(s, tx, ty) { give(s); s.fireReadyAt = 0; return run(s, 1, { cx: tx, cy: ty, lmb: true, slot: 2 }); }
// 서 있는 플레이어 (px, py)에서 a0 방향으로 쏜 회전의 k틱째 발판 중심
function at(px, py, a0, k) { const o = spinOffset(ORB, a0, k); return { x: px + o.x, y: py + o.y }; }

test('궤적 값: 45틱(0.75초)에 360도, 반경 0.7 → 2.7칸으로 일정하게 넓어지고, 화면에서 시계 방향으로 돈다', () => {
  assert.deepEqual(ORB, { ticks: 45, sweep: 2 * Math.PI, r0: 0.7, r1: 2.7 });
  let o = spinOffset(ORB, 0, 0); assert.ok(near(o.x, 0.7) && near(o.y, 0));
  o = spinOffset(ORB, 0, 11.25); assert.ok(near(o.x, 0, 1e-9) && near(o.y, 1.2), '4분의 1바퀴: 오른쪽에서 아래로(시계 방향), 반경 1.2');
  o = spinOffset(ORB, 0, 22.5); assert.ok(near(o.x, -1.7) && near(o.y, 0, 1e-9), '반 바퀴: 왼쪽, 반경 1.7');
  o = spinOffset(ORB, 0, 45); assert.ok(near(o.x, 2.7) && near(o.y, 0, 1e-9), '한 바퀴: 처음 방향, 반경 2.7');
  for (let k = 1; k <= 45; k++) assert.ok(near(Math.hypot(spinOffset(ORB, 1.3, k).x, spinOffset(ORB, 1.3, k).y) - Math.hypot(spinOffset(ORB, 1.3, k - 1).x, spinOffset(ORB, 1.3, k - 1).y), 2 / 45, 1e-9), '틱마다 같은 폭으로 넓어진다');
});

test('서 있을 때: 발사한 틱에는 시작 자리(커서 방향 0.7칸)에 있고, 다음 틱부터 틱마다 나선을 따라간다. 45틱 뒤 한 바퀴를 돌고 끝난다(빗나감 1, 발판 1장)', () => {
  const s = mk({ startSkill: 'spin' }); place(s, 10.5, 10.5);
  const before = floorCount(s);
  const ev0 = fireSpin(s, 14, 10.5);
  assert.equal(ev0.find((e) => e.type === 'fire').mode, 'spin');
  const q = s.projectiles[0], id = q.tileId;
  assert.ok(near(q.x, 11.2) && near(q.y, 10.5) && q.k === 0, '발사한 틱에는 움직이지 않는다');
  assert.equal(s.tiles[id].state, 'IN_FLIGHT');
  for (let k = 1; k <= 44; k++) {
    run(s, 1, {});
    const w = at(10.5, 10.5, 0, k);
    assert.ok(s.projectiles.length === 1 && near(q.x, w.x) && near(q.y, w.y), k + '틱째 위치');
    assert.equal(s.tiles[id].state, 'IN_FLIGHT');
  }
  const ev = run(s, 1, {});
  const m = ev.find((e) => e.type === 'miss');
  assert.ok(m && m.why === 'time' && near(m.x, 13.2) && near(m.y, 10.5, 1e-9), JSON.stringify(m));
  assert.equal(s.projectiles.length, 0); assert.equal(s.tiles[id].state, 'SPENT');
  assert.equal(spent(s), 1); assert.equal(floorCount(s), before - 1);
  assert.equal(s.stats.misses, 1); assert.deepEqual(s.stats.spinEnds, { hits: 0, time: 1, out: 0, fall: 0 });
  assert.deepEqual(s.stats.byMode.spin, { shots: 1, shotsHit: 0, hits: 0, kills: 0 });
});

test('움직일 때: 회전의 중심이 플레이어를 따라온다(직선 이동, 도중 방향 전환, 멈춤)', () => {
  const s = mk({ startSkill: 'spin' }); place(s, 8.5, 12.5);
  fireSpin(s, 8.5, 9);                       // 위쪽으로 시작
  const q = s.projectiles[0], a0 = -Math.PI / 2;
  for (let k = 1; k <= 44; k++) {
    run(s, 1, k <= 15 ? { mx: 1 } : (k <= 30 ? { my: -1 } : {}));
    const o = spinOffset(ORB, a0, k);
    assert.ok(near(q.x, s.player.x + o.x) && near(q.y, s.player.y + o.y), k + '틱째: 플레이어 위치 + 나선');
  }
  assert.ok(s.player.x > 9.4 && s.player.y < 11.6, '실제로 움직였다');
});

test('발사 뒤에는 조준을 옮기거나 방식을 바꿔도 궤적과 값이 바뀌지 않는다', () => {
  const s = mk({ startSkill: 'spin' }); place(s, 10.5, 10.5);
  const e = addEnemy(s, 10.5, 12.0, 'heavy'); still(s);       // 아래쪽 1.5칸(4분의 1바퀴 근처에서 닿는다)
  fireSpin(s, 14, 10.5);
  const q = s.projectiles[0];
  run(s, 1, { cx: 3, cy: 3, slot: 1 });
  assert.equal(s.mode, 'normal');
  assert.deepEqual([q.mode, q.radius, q.maxHits, q.dmg, q.a0], ['spin', 0.60, 4, [65, 65, 65, 65], 0]);
  for (let k = 2; k <= 44; k++) {
    run(s, 1, { cx: 3 + k * 0.3, cy: 17 - k * 0.2 });
    const w = at(10.5, 10.5, 0, k);
    assert.ok(near(q.x, w.x) && near(q.y, w.y), k + '틱째');
  }
  assert.equal(e.hp, 185, '회전 피해 65'); assert.equal(s.stats.byMode.spin.hits, 1); assert.equal(s.stats.byMode.normal.shots, 0);
});

test('한 장으로 최대 4마리, 모두 65. 맞는 순서는 경로에서 닿는 순서이고 다섯 번째 적은 맞지 않는다. 네 번째에서 끝나고 발판은 한 번만 소모된다', () => {
  const s = mk({ startSkill: 'spin' }); place(s, 10.5, 10.5);
  const ks = [28, 5, 36, 12, 20];             // 목록 순서와 경로 순서를 다르게
  const es = ks.map((k) => { const w = at(10.5, 10.5, 0, k); return addEnemy(s, w.x, w.y, 'heavy'); }); still(s);
  const before = floorCount(s);
  const ev = shoot(s, 14, 10.5, 2);
  const hits = ev.filter((e) => e.type === 'hit');
  const byPath = es.slice().sort((a, b) => ks[es.indexOf(a)] - ks[es.indexOf(b)]);
  assert.deepEqual(hits.map((h) => h.id), byPath.slice(0, 4).map((e) => e.id), '경로 순서');
  assert.deepEqual(byPath.map((e) => e.hp), [185, 185, 185, 185, 250]);
  assert.ok(hits.every((h) => h.dmg === 65));
  assert.equal(ev.filter((e) => e.type === 'miss' || e.type === 'projEnd').length, 0, '네 번째 명중에서 끝난다');
  assert.equal(s.stats.shots, 1); assert.equal(s.stats.hits, 4); assert.equal(s.stats.misses, 0);
  assert.equal(spent(s), 1); assert.equal(floorCount(s), before - 1);
  assert.deepEqual(s.stats.byMode.spin, { shots: 1, shotsHit: 1, hits: 4, kills: 0 });
  assert.deepEqual(s.stats.spinEnds, { hits: 1, time: 0, out: 0, fall: 0 });
  assert.ok(hits[3].tick < hits[0].tick + 45, '한 바퀴가 끝나기 전에 끝났다');
});

test('같은 적은 한 발에 한 번만 맞는다(발판이 여러 틱 동안 겹쳐 지나가도). 맞히고 한 바퀴를 마친 것은 빗나감이 아니다', () => {
  const s = mk({ startSkill: 'spin' }); place(s, 10.5, 10.5);
  const e = addEnemy(s, 10.5, 10.5, 'heavy'); still(s);       // 플레이어와 같은 자리: 처음 여러 틱 동안 계속 닿아 있다
  const ev = shoot(s, 14, 10.5, 2);
  assert.equal(e.hp, 185); assert.equal(s.stats.hits, 1);
  const end = ev.filter((x) => x.type === 'projEnd');
  assert.ok(end.length === 1 && end[0].why === 'time'); assert.equal(s.stats.misses, 0);
});

test('경로에서 같은 순간에 닿는 적은 ID가 작은 쪽이 먼저다', () => {
  const s = mk({ startSkill: 'spin' }); place(s, 10.5, 10.5);
  const w = at(10.5, 10.5, 0, 20);
  const a = addEnemy(s, w.x, w.y, 'heavy'), b = addEnemy(s, w.x, w.y, 'heavy'); still(s);
  const ev = shoot(s, 14, 10.5, 2);
  assert.ok(a.id < b.id);
  assert.deepEqual(ev.filter((e) => e.type === 'hit').map((h) => h.id), [a.id, b.id]);
});

test('전이 계약: 시작 자리에 겹친 적도 발사한 틱에는 맞지 않고 다음 틱에 맞는다. 한 틱에 여럿을 맞혀도 비행 상태로 남는다', () => {
  const s = mk({ startSkill: 'spin' }); place(s, 10.5, 10.5);
  const es = [addEnemy(s, 11.2, 10.5, 'heavy'), addEnemy(s, 11.25, 10.6, 'heavy'), addEnemy(s, 11.3, 10.4, 'heavy')]; still(s);
  const ev0 = fireSpin(s, 14, 10.5);
  assert.equal(ev0.filter((e) => e.type === 'hit').length, 0, '발사한 틱');
  const id = s.projectiles[0].tileId;
  const ev1 = run(s, 1, {});
  assert.equal(ev1.filter((e) => e.type === 'hit').length, 3, '다음 틱에 셋 다');
  assert.equal(s.tiles[id].state, 'IN_FLIGHT'); assert.equal(s.projectiles.length, 1);
  run(s, 60, {});
  assert.equal(s.tiles[id].state, 'SPENT'); assert.deepEqual(es.map((e) => e.hp), [185, 185, 185]);
});

test('실제로 발판이 지나간 자리만 맞는다: 적 400개 위치를 하나씩 두고, 촘촘히 잰 나선과의 거리로 맞았는지 여부를 대조한다', () => {
  const rng = makeRng(4242), hitR = 0.60 + CFG.enemyRadius;
  let hit = 0, noHit = 0, skipped = 0;
  for (let n = 0; n < 400; n++) {
    const ex = 10.5 + (rng() - 0.5) * 9, ey = 10.5 + (rng() - 0.5) * 9, a0 = rng() * Math.PI * 2;
    let minD = Infinity;
    for (let k = 0; k <= 45; k += 0.005) { const w = at(10.5, 10.5, a0, k); minD = Math.min(minD, Math.hypot(w.x - ex, w.y - ey)); }
    if (Math.abs(minD - hitR) < 0.004) { skipped++; continue; }           // 경계에 거의 걸친 위치는 대조에서 뺀다
    const s = mk({ startSkill: 'spin' }); place(s, 10.5, 10.5);
    const e = addEnemy(s, ex, ey, 'normal'); still(s);
    shoot(s, 10.5 + Math.cos(a0) * 3, 10.5 + Math.sin(a0) * 3, 2);
    const got = e.hp < 100;
    assert.equal(got, minD < hitR, '적 (' + ex.toFixed(2) + ', ' + ey.toFixed(2) + '), 시작 각 ' + a0.toFixed(2) + ', 나선까지 ' + minD.toFixed(3));
    if (got) hit++; else noHit++;
  }
  assert.ok(hit > 60 && noHit > 60 && skipped < 20, 'hit ' + hit + ' / noHit ' + noHit + ' / skipped ' + skipped);
});

test('나선 안쪽이라도 발판이 지나가지 않는 자리의 적은 맞지 않는다(전체 범위 동시 피해가 아니다). 바깥의 적도 맞지 않는다', () => {
  // 시작 방향의 반대쪽(반 바퀴 지점의 궤적 반경은 1.7칸): 거리 3.2칸은 궤적에서 1.5칸 떨어져 있다
  let s = mk({ startSkill: 'spin' }); place(s, 10.5, 10.5);
  let e = addEnemy(s, 7.3, 10.5, 'normal'); still(s);
  shoot(s, 14, 10.5, 2); assert.equal(e.hp, 100, '반대쪽 3.2칸');
  // 시작 방향 4.5칸: 궤적의 끝(2.7칸)에서 1.8칸 떨어져 있다
  s = mk({ startSkill: 'spin' }); place(s, 10.5, 10.5);
  e = addEnemy(s, 15.0, 10.5, 'normal'); still(s);
  shoot(s, 14, 10.5, 2); assert.equal(e.hp, 100, '시작 방향 4.5칸');
  // 가까운 적도 방향에 따라 다르다. 도는 쪽(시계 방향, 여기서는 아래) 0.9칸은 초반에 지나가며 맞고,
  // 반대쪽(위) 0.9칸은 시작 자리에서 1.14칸, 4분의 3바퀴 지점(궤적 반경 2.2칸)에서 1.3칸 떨어져 있어 맞지 않는다
  s = mk({ startSkill: 'spin' }); place(s, 10.5, 10.5);
  e = addEnemy(s, 10.5, 11.4, 'normal'); still(s);
  shoot(s, 14, 10.5, 2); assert.equal(e.hp, 35, '아래쪽 0.9칸');
  s = mk({ startSkill: 'spin' }); place(s, 10.5, 10.5);
  e = addEnemy(s, 10.5, 9.6, 'normal'); still(s);
  shoot(s, 14, 10.5, 2); assert.equal(e.hp, 100, '위쪽 0.9칸');
});

test('종류별 발수와 다중 처치: 고속(HP 60)은 한 번에, 일반(HP 100)은 두 번에 처치. 한 장으로 고속 셋을 잡으면 다중 처치로 기록된다', () => {
  const s = mk({ startSkill: 'spin' }); place(s, 10.5, 10.5);
  [8, 18, 30].forEach((k) => { const w = at(10.5, 10.5, 0, k); addEnemy(s, w.x, w.y, 'fast'); });
  const nm = addEnemy(s, at(10.5, 10.5, 0, 40).x, at(10.5, 10.5, 0, 40).y, 'normal'); still(s);
  const ev = shoot(s, 14, 10.5, 2);
  assert.deepEqual(ev.filter((e) => e.type === 'kill').map((k) => k.chain), [1, 2, 3]);
  assert.equal(nm.hp, 35); assert.equal(s.stats.kills, 3); assert.equal(s.stats.multiKillShots, 1); assert.equal(s.stats.bestMultiKill, 3);
  assert.equal(s.stats.killsByType.fast, 3);
  shoot(s, 14, 10.5, 2);
  assert.equal(s.enemies.length, 0, '일반 적은 두 번째 회전에 처치'); assert.equal(s.stats.kills, 4);
});

test('맵 밖으로 나가면 끝난다: 벽 가까이에서는 한 바퀴를 다 돌지 못한다. 시작 자리가 맵 밖이면 다음 틱에 바로 끝난다. 발판은 소모된다', () => {
  let s = mk({ startSkill: 'spin' }); place(s, 1.0, 10.5);
  fireSpin(s, 5, 10.5);                        // 오른쪽에서 시작해 아래 → 왼쪽으로 돌다가 서쪽 벽을 넘는다
  let end = null, ticks = 0;
  for (; ticks < 60 && !end; ) { ticks++; end = run(s, 1, {}).find((e) => e.type === 'miss'); }
  assert.ok(end && end.why === 'out' && end.x < 0, JSON.stringify(end));
  const pv = spinPreviewPath(CFG, 1.0, 10.5, 1, 0);
  assert.equal(ticks, Math.ceil((pv.length - 1) / ORBIT_SUB), '조준 표시가 끊기는 점과 실제로 끝나는 틱이 같다');
  assert.ok(ticks < 45 && pv[pv.length - 1].x < 0 && near(pv[pv.length - 1].x, end.x) && near(pv[pv.length - 1].y, end.y), '끊기는 점 = 실제로 끝난 자리');
  assert.equal(spent(s), 1); assert.deepEqual(s.stats.spinEnds, { hits: 0, time: 0, out: 1, fall: 0 });
  s = mk({ startSkill: 'spin' }); place(s, 0.3, 10.5);
  fireSpin(s, -3, 10.5);                       // 벽 쪽으로 쏘면 시작 자리(0.7칸 앞)가 이미 맵 밖이다
  assert.ok(s.projectiles[0].x < 0);
  const ev = run(s, 1, {});
  assert.ok(ev.some((e) => e.type === 'miss' && e.why === 'out')); assert.equal(spent(s), 1); assert.equal(s.projectiles.length, 0);
  // 벽에서 2.7칸 넘게 떨어져 있으면 한 바퀴를 다 돈다
  s = mk({ startSkill: 'spin' }); place(s, 2.8, 2.8);
  const ev2 = shoot(s, 6, 2.8, 2);
  assert.ok(ev2.some((e) => e.type === 'miss' && e.why === 'time'));
});

test('조준 표시와 실제 궤적이 같다: 서서 쏘면 미리보기의 점들이 틱마다의 발판 위치와 일치하고, 끝나는 자리도 같다(맵 한가운데와 구석)', () => {
  for (const [px, py, tx, ty] of [[10.5, 10.5, 13, 12], [2.2, 17.4, 2.2, 12], [18.3, 1.6, 15, 1.6]]) {
    const s = mk({ startSkill: 'spin' }); place(s, px, py);
    const d = Math.hypot(tx - px, ty - py), pv = spinPreviewPath(CFG, px, py, (tx - px) / d, (ty - py) / d);
    fireSpin(s, tx, ty);
    const q = s.projectiles[0];
    assert.ok(near(q.x, pv[0].x) && near(q.y, pv[0].y), '시작 자리');
    let k = 0, end = null;
    while (!end && k < 60) {
      k++; end = run(s, 1, {}).find((e) => e.type === 'miss');
      if (!end) assert.ok(near(q.x, pv[k * ORBIT_SUB].x) && near(q.y, pv[k * ORBIT_SUB].y), k + '틱째 (' + px + ', ' + py + ')');
    }
    const last = pv[pv.length - 1];
    assert.ok(end && near(end.x, last.x) && near(end.y, last.y), '끝나는 자리 (' + px + ', ' + py + '): ' + JSON.stringify(end) + ' / ' + JSON.stringify(last));
    assert.equal(k, Math.ceil((pv.length - 1) / ORBIT_SUB), '끝나는 틱');
  }
});

test('구멍은 회전에 영향을 주지 않는다: 구멍 위를 지나도 궤적이 같고, 구멍 위의 적도 맞는다', () => {
  const s = mk({ startSkill: 'spin' }); place(s, 10.5, 10.5);
  for (const [cx, cy] of [[11, 10], [11, 11], [10, 12], [8, 10], [9, 8], [12, 9]]) carve(s, cx, cy);
  const e = addEnemy(s, 10.5, 12.5, 'normal'); still(s);       // (10,12)는 구멍
  fireSpin(s, 14, 10.5);
  const q = s.projectiles[0];
  for (let k = 1; k <= 44; k++) { run(s, 1, {}); const w = at(10.5, 10.5, 0, k); assert.ok(near(q.x, w.x) && near(q.y, w.y)); }
  assert.equal(e.hp, 35);
});

test('회전 중에 추락이 확정되면 회전만 끝나고 발판은 소모된다. 복귀한 뒤에 이어서 맞히지 않는다. 직선으로 날던 발판은 그대로 날아가 맞는다', () => {
  const s = mk({ startSkill: 'spin' }, { fallDamagePct: 1 }); place(s, 10.5, 10.5);
  carve(s, 11, 10);
  // 회전의 뒤쪽 궤적(반 바퀴 뒤)에 있는 적: 추락이 없으면 맞는다
  const late = addEnemy(s, at(10.5, 10.5, 0, 30).x, at(10.5, 10.5, 0, 30).y, 'heavy');
  const far = addEnemy(s, 10.5, 2.5, 'heavy'); still(s);
  fireSpin(s, 14, 10.5);
  const spinId = s.projectiles[0].tileId;
  // 일반 발판을 위쪽으로 쏜다(8칸 날아가는 데 약 27틱)
  give(s); s.fireReadyAt = 0; run(s, 1, { cx: 10.5, cy: 2.5, lmb: true, slot: 1 });
  const normalId = s.projectiles.find((q) => q.mode === 'normal').tileId;
  let fallTick = -1, endEv = null;
  for (let i = 0; i < 30 && fallTick < 0; i++) {
    const ev = run(s, 1, { mx: 1 });
    if (ev.some((e) => e.type === 'fall')) { fallTick = s.tick; endEv = ev.find((e) => (e.type === 'miss' || e.type === 'projEnd') && e.mode === 'spin'); }
  }
  assert.ok(fallTick > 0, '추락이 확정됐다');
  assert.ok(endEv && endEv.why === 'fall', '추락이 확정된 바로 그 틱에 회전이 끝난다: ' + JSON.stringify(endEv));
  assert.equal(s.tiles[spinId].state, 'SPENT'); assert.equal(s.tiles[normalId].state, 'IN_FLIGHT', '직선 발판은 계속 난다');
  assert.deepEqual(s.stats.spinEnds, { hits: 0, time: 0, out: 0, fall: 1 });
  run(s, 90, {});
  assert.equal(s.player.status, 'alive', '복귀했다');
  assert.equal(late.hp, 250, '복귀한 뒤에 회전이 이어서 맞히지 않는다');
  assert.equal(far.hp, 140, '직선 발판은 추락과 상관없이 맞는다'); assert.equal(s.tiles[normalId].state, 'SPENT');
  assert.equal(spent(s), 2 + 1, '던진 두 장과 시험용 구멍 한 칸');
});

test('추락 유예 중에 바닥으로 돌아오면 회전은 끊기지 않는다', () => {
  const s = mk({ startSkill: 'spin' }, { fallGrace: 0.30 }); place(s, 10.5, 10.5);   // 유예를 길게 잡은 시험용 수치(돌아올 틈을 넉넉히)
  carve(s, 11, 10);
  fireSpin(s, 14, 10.5);
  let danger = false;
  for (let i = 0; i < 15 && !danger; i++) { run(s, 1, { mx: 1 }); danger = s.player.danger; }
  run(s, 8, { mx: -1 });
  assert.ok(danger && s.player.status === 'alive' && !s.player.danger, '위험 상태였다가 돌아왔다');
  assert.equal(s.projectiles.length, 1); assert.equal(s.stats.spinEnds.fall, 0);
});

test('결정론: 같은 시드와 같은 입력이면 회전을 섞어 쓴 90초 런의 결과가 완전히 같다. 매 틱 불변식을 지킨다', () => {
  const play = () => {
    const rng = makeRng(777);
    const s = createState(makeConfig({ seed: 5150, playerMaxHp: 100000, fallDamagePct: 0.02 }), makePreset({ mode: 'slice', startSkill: 'spin' }));
    let mv = [0, 0];
    for (let i = 0; i < 5400 && !s.over; i++) {
      if (rng() < 0.04) mv = [Math.floor(rng() * 3) - 1, Math.floor(rng() * 3) - 1];
      const a = rng() * Math.PI * 2;
      step(s, inp({ mx: mv[0], my: mv[1], cx: s.player.x + Math.cos(a) * 2, cy: s.player.y + Math.sin(a) * 2, lmb: rng() < 0.15, rmb: rng() < 0.01, slot: rng() < 0.02 ? (rng() < 0.9 ? 2 : 1) : 0 }));
      const v = checkInvariants(s);
      assert.deepEqual(v, [], 'tick ' + s.tick + ': ' + v.join('; '));
    }
    return s;
  };
  const a = play(), b = play();
  const snap = (s) => JSON.stringify([s.tick, s.player.x, s.player.y, s.player.hp, s.enemies.map((e) => [e.id, e.x, e.y, e.hp]), s.projectiles.map((q) => [q.x, q.y, q.k]), s.stats.byMode, s.stats.spinEnds, s.stats.kills, s.tiles.map((t) => t.state).join('')]);
  assert.equal(snap(a), snap(b));
  assert.ok(a.stats.byMode.spin.shots >= 10 && a.stats.byMode.spin.hits >= 5, '회전을 실제로 썼다: ' + JSON.stringify(a.stats.byMode.spin) + ' ' + JSON.stringify(a.stats.spinEnds));
});

test('넉백·무적·자동 발사가 없다: 회전에 맞고 살아남은 적은 맞지 않았을 때와 똑같이 움직이고, 플레이어가 받는 접촉 피해도 같다. 클릭하지 않으면 조준만으로는 나가지 않는다', () => {
  const setup = () => { const s = mk({ startSkill: 'spin' }); place(s, 10.5, 10.5); const e = addEnemy(s, 12.0, 10.5, 'heavy'); return { s, e }; };
  const A = setup(), B = setup();
  fireSpin(A.s, 14, 10.5);                                             // A: 회전을 쏜다(다음 틱에 중장갑이 맞는다)
  give(B.s); B.s.fireReadyAt = 0; run(B.s, 1, { cx: 14, cy: 10.5, slot: 2 });   // B: 같은 조준, 클릭 없음
  assert.equal(B.s.projectiles.length, 0, '클릭이 없으면 발사되지 않는다');
  for (let k = 1; k <= 60; k++) {
    const aim = { cx: 10.5 + 3 * Math.cos(k / 5), cy: 10.5 + 3 * Math.sin(k / 5) };   // 조준을 빙 돌려 본다
    run(A.s, 1, aim); run(B.s, 1, aim);
    assert.ok(A.e.x === B.e.x && A.e.y === B.e.y, k + '틱째: 맞은 적의 위치가 맞지 않은 적과 같다');
    assert.equal(A.s.player.hp, B.s.player.hp, k + '틱째: 접촉 피해가 같다(회전이 무적을 주지 않는다)');
  }
  assert.equal(A.e.hp, 250 - 65); assert.equal(B.e.hp, 250);
  assert.ok(A.s.player.hp < A.s.cfg.playerMaxHp, '그 사이 중장갑이 닿아 접촉 피해를 줬다');
  assert.equal(B.s.projectiles.length, 0); assert.equal(B.s.stats.shots, 0, '조준을 돌리기만 해서는 한 장도 나가지 않는다');
});
