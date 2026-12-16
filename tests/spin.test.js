// T-A03c 고정 반경 회전(p2-a3, 결정 V5-19): 궤적, 끝나는 조건, 최대 4마리, 같은 적 한 번, 닿는 범위와 접촉 거리, 맵 경계, 추락, 표시와 궤적의 일치, 결정론.
// docs/P2_PLAN.md 4.2의 [변경 V5-19]와 16절 변경 2. p2-a2의 나선 회전 시험(T-A03b)을 이 파일이 대신한다. 바꾼 목록과 이유는 docs/P2_REPORT_a3.md 4.2절.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mk, run, place, addEnemy, give, shoot, still, carve, inp } from './helpers/util.js';
import { modeSpec, spinOffset, spinPreviewPath, ORBIT_SUB, inMap } from '../src/sim/rules.js';
import { makeConfig, makePreset } from '../src/config.js';
import { createState } from '../src/sim/state.js';
import { step } from '../src/sim/step.js';
import { checkInvariants, floorCount } from '../src/sim/metrics.js';
import { makeRng } from '../src/sim/rng.js';

const CFG = makeConfig(), ORB = modeSpec(CFG, 'spin').orbit, T = ORB.ticks, R = ORB.r;
const spent = (s) => s.tiles.filter((t) => t.state === 'SPENT').length;
const near = (a, b, eps) => Math.abs(a - b) <= (eps || 1e-9);
const DIR8 = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => i * Math.PI / 4);
// 발판을 쥐여 주고 (tx, ty) 쪽으로 회전을 쏜다(발사 틱까지만 진행).
function fireSpin(s, tx, ty) { give(s); s.fireReadyAt = 0; return run(s, 1, { cx: tx, cy: ty, lmb: true, slot: 2 }); }
// 서 있는 플레이어 (px, py)에서 a0 방향으로 쏜 회전의 k틱째 발판 중심
function at(px, py, a0, k) { const o = spinOffset(ORB, a0, k); return { x: px + o.x, y: py + o.y }; }
// (10.5, 10.5)에 서서 오른쪽으로 회전 한 장을 쏘고 끝날 때까지 진행. 적 하나를 (dist, ang) 자리에 세워 둔다.
function oneTarget(type, dist, ang) {
  const s = mk({ startSkill: 'spin' }); place(s, 10.5, 10.5);
  const e = addEnemy(s, 10.5 + Math.cos(ang) * dist, 10.5 + Math.sin(ang) * dist, type); still(s);
  shoot(s, 14, 10.5, 2);
  return e.hp < e.maxHp;
}

test('궤적 값: 21틱(0.35초)에 360도, 반경 1.2칸 고정, 화면에서 시계 방향으로 돈다', () => {
  assert.deepEqual(ORB, { ticks: 21, sweep: 2 * Math.PI, r: 1.2 });
  let o = spinOffset(ORB, 0, 0); assert.ok(near(o.x, 1.2) && near(o.y, 0));
  o = spinOffset(ORB, 0, T / 4); assert.ok(near(o.x, 0, 1e-9) && near(o.y, 1.2), '4분의 1바퀴: 오른쪽에서 아래로(시계 방향)');
  o = spinOffset(ORB, 0, T / 2); assert.ok(near(o.x, -1.2) && near(o.y, 0, 1e-9), '반 바퀴: 왼쪽');
  o = spinOffset(ORB, 0, T); assert.ok(near(o.x, 1.2) && near(o.y, 0, 1e-9), '한 바퀴: 처음 자리');
  for (let k = 0; k <= T; k += 0.25) assert.ok(near(Math.hypot(spinOffset(ORB, 1.3, k).x, spinOffset(ORB, 1.3, k).y), 1.2, 1e-12), '반경은 늘 1.2칸');
  // 한 틱을 ORBIT_SUB 구간의 직선으로 나눴을 때 원호와의 차이(구간 가운데에서 가장 크다)
  const sag = R * (1 - Math.cos(ORB.sweep / (T * ORBIT_SUB) / 2));
  assert.ok(sag < 0.001, '구간 오차 ' + sag.toFixed(5) + '칸');
});

test('서 있을 때: 발사한 틱에는 시작 자리(커서 방향 1.2칸)에 있고, 다음 틱부터 틱마다 원을 따라간다. 21틱 뒤 한 바퀴를 돌고 끝난다(빗나감 1, 발판 1장)', () => {
  const s = mk({ startSkill: 'spin' }); place(s, 10.5, 10.5);
  const before = floorCount(s);
  const ev0 = fireSpin(s, 14, 10.5);
  assert.equal(ev0.find((e) => e.type === 'fire').mode, 'spin');
  const q = s.projectiles[0], id = q.tileId;
  assert.ok(near(q.x, 11.7) && near(q.y, 10.5) && q.k === 0, '발사한 틱에는 움직이지 않는다');
  assert.equal(s.tiles[id].state, 'IN_FLIGHT');
  for (let k = 1; k <= T - 1; k++) {
    run(s, 1, {});
    const w = at(10.5, 10.5, 0, k);
    assert.ok(s.projectiles.length === 1 && near(q.x, w.x) && near(q.y, w.y), k + '틱째 위치');
    assert.equal(s.tiles[id].state, 'IN_FLIGHT');
  }
  const ev = run(s, 1, {});
  const m = ev.find((e) => e.type === 'miss');
  assert.ok(m && m.why === 'time' && near(m.x, 11.7) && near(m.y, 10.5, 1e-9), JSON.stringify(m));
  assert.equal(s.projectiles.length, 0); assert.equal(s.tiles[id].state, 'SPENT');
  assert.equal(spent(s), 1); assert.equal(floorCount(s), before - 1);
  assert.equal(s.stats.misses, 1); assert.deepEqual(s.stats.spinEnds, { hits: 0, time: 1, fall: 0 });
  assert.deepEqual(s.stats.byMode.spin, { shots: 1, shotsHit: 0, hits: 0, kills: 0 });
});

test('움직일 때: 회전의 중심이 플레이어를 따라온다(직선 이동, 도중 방향 전환, 멈춤)', () => {
  const s = mk({ startSkill: 'spin' }); place(s, 8.5, 12.5);
  fireSpin(s, 8.5, 9);                       // 위쪽으로 시작
  const q = s.projectiles[0], a0 = -Math.PI / 2;
  for (let k = 1; k <= T - 1; k++) {
    run(s, 1, k <= 7 ? { mx: 1 } : (k <= 14 ? { my: -1 } : {}));
    const o = spinOffset(ORB, a0, k);
    assert.ok(near(q.x, s.player.x + o.x) && near(q.y, s.player.y + o.y), k + '틱째: 플레이어 위치 + 원 위의 점');
  }
  assert.ok(s.player.x > 8.9 && s.player.y < 12.1, '실제로 움직였다');
});

test('발사 뒤에는 조준을 옮기거나 방식을 바꿔도 궤적과 값이 바뀌지 않는다', () => {
  const s = mk({ startSkill: 'spin' }); place(s, 10.5, 10.5);
  const e = addEnemy(s, 10.5, 11.7, 'heavy'); still(s);       // 아래쪽 1.2칸(4분의 1바퀴 자리)
  fireSpin(s, 14, 10.5);
  const q = s.projectiles[0];
  run(s, 1, { cx: 3, cy: 3, slot: 1 });
  assert.equal(s.mode, 'normal');
  assert.deepEqual([q.mode, q.radius, q.maxHits, q.dmg, q.a0], ['spin', 0.60, 4, [65, 65, 65, 65], 0]);
  for (let k = 2; k <= T - 1; k++) {
    run(s, 1, { cx: 3 + k * 0.3, cy: 17 - k * 0.2 });
    const w = at(10.5, 10.5, 0, k);
    assert.ok(near(q.x, w.x) && near(q.y, w.y), k + '틱째');
  }
  assert.equal(e.hp, 185, '회전 피해 65'); assert.equal(s.stats.byMode.spin.hits, 1); assert.equal(s.stats.byMode.normal.shots, 0);
});

test('한 장으로 최대 4마리, 모두 65. 맞는 순서는 경로에서 닿는 순서이고 다섯 번째 적은 맞지 않는다. 네 번째에서 끝나고 발판은 한 번만 소모된다', () => {
  const s = mk({ startSkill: 'spin' }); place(s, 10.5, 10.5);
  const ks = [14, 3, 18, 6, 10];             // 목록 순서와 경로 순서를 다르게
  const es = ks.map((k) => { const w = at(10.5, 10.5, 0, k); return addEnemy(s, w.x, w.y, 'normal'); }); still(s);
  const before = floorCount(s);
  const ev = shoot(s, 14, 10.5, 2);
  const hits = ev.filter((e) => e.type === 'hit');
  const byPath = es.slice().sort((a, b) => ks[es.indexOf(a)] - ks[es.indexOf(b)]);
  assert.deepEqual(hits.map((h) => h.id), byPath.slice(0, 4).map((e) => e.id), '경로 순서');
  assert.deepEqual(byPath.map((e) => e.hp), [35, 35, 35, 35, 100]);
  assert.ok(hits.every((h) => h.dmg === 65));
  assert.equal(ev.filter((e) => e.type === 'miss' || e.type === 'projEnd').length, 0, '네 번째 명중에서 끝난다');
  assert.equal(s.stats.shots, 1); assert.equal(s.stats.hits, 4); assert.equal(s.stats.misses, 0);
  assert.equal(spent(s), 1); assert.equal(floorCount(s), before - 1);
  assert.deepEqual(s.stats.byMode.spin, { shots: 1, shotsHit: 1, hits: 4, kills: 0 });
  assert.deepEqual(s.stats.spinEnds, { hits: 1, time: 0, fall: 0 });
  assert.ok(hits[3].tick < hits[0].tick + T, '한 바퀴가 끝나기 전에 끝났다');
});

test('같은 적은 한 발에 한 번만 맞는다(발판이 여러 틱 동안 겹쳐 지나가도). 맞히고 한 바퀴를 마친 것은 빗나감이 아니다', () => {
  const s = mk({ startSkill: 'spin' }); place(s, 10.5, 10.5);
  const e = addEnemy(s, 11.0, 10.5, 'heavy'); still(s);       // 시작 자리에서 0.7칸: 처음과 끝의 여러 틱 동안 닿아 있다
  const ev = shoot(s, 14, 10.5, 2);
  assert.equal(e.hp, 185); assert.equal(s.stats.hits, 1);
  const end = ev.filter((x) => x.type === 'projEnd');
  assert.ok(end.length === 1 && end[0].why === 'time'); assert.equal(s.stats.misses, 0);
});

test('경로에서 같은 순간에 닿는 적은 ID가 작은 쪽이 먼저다', () => {
  const s = mk({ startSkill: 'spin' }); place(s, 10.5, 10.5);
  const w = at(10.5, 10.5, 0, 10);
  const a = addEnemy(s, w.x, w.y, 'heavy'), b = addEnemy(s, w.x, w.y, 'heavy'); still(s);
  const ev = shoot(s, 14, 10.5, 2);
  assert.ok(a.id < b.id);
  assert.deepEqual(ev.filter((e) => e.type === 'hit').map((h) => h.id), [a.id, b.id]);
});

test('전이 계약: 시작 자리에 겹친 적도 발사한 틱에는 맞지 않고 다음 틱에 맞는다. 한 틱에 여럿을 맞혀도 비행 상태로 남는다', () => {
  const s = mk({ startSkill: 'spin' }); place(s, 10.5, 10.5);
  const es = [addEnemy(s, 11.7, 10.5, 'heavy'), addEnemy(s, 11.75, 10.6, 'heavy'), addEnemy(s, 11.8, 10.4, 'heavy')]; still(s);
  const ev0 = fireSpin(s, 14, 10.5);
  assert.equal(ev0.filter((e) => e.type === 'hit').length, 0, '발사한 틱');
  const id = s.projectiles[0].tileId;
  const ev1 = run(s, 1, {});
  assert.equal(ev1.filter((e) => e.type === 'hit').length, 3, '다음 틱에 셋 다');
  assert.equal(s.tiles[id].state, 'IN_FLIGHT'); assert.equal(s.projectiles.length, 1);
  run(s, 30, {});
  assert.equal(s.tiles[id].state, 'SPENT'); assert.deepEqual(es.map((e) => e.hp), [185, 185, 185]);
});

test('실제로 발판이 지나간 자리만 맞는다: 적 400개 위치를 하나씩 두고, 촘촘히 잰 원과의 거리로 맞았는지 여부를 대조한다', () => {
  const rng = makeRng(4242), hitR = 0.60 + CFG.enemyRadius;
  let hit = 0, noHit = 0, skipped = 0;
  for (let n = 0; n < 400; n++) {
    const ex = 10.5 + (rng() - 0.5) * 6, ey = 10.5 + (rng() - 0.5) * 6, a0 = rng() * Math.PI * 2;
    let minD = Infinity;
    for (let k = 0; k <= T; k += 0.005) { const w = at(10.5, 10.5, a0, k); minD = Math.min(minD, Math.hypot(w.x - ex, w.y - ey)); }
    if (Math.abs(minD - hitR) < 0.004) { skipped++; continue; }           // 경계에 거의 걸친 위치는 대조에서 뺀다
    const s = mk({ startSkill: 'spin' }); place(s, 10.5, 10.5);
    const e = addEnemy(s, ex, ey, 'normal'); still(s);
    shoot(s, 10.5 + Math.cos(a0) * 3, 10.5 + Math.sin(a0) * 3, 2);
    const got = e.hp < 100;
    assert.equal(got, minD < hitR, '적 (' + ex.toFixed(2) + ', ' + ey.toFixed(2) + '), 시작 각 ' + a0.toFixed(2) + ', 원까지 ' + minD.toFixed(3));
    if (got) hit++; else noHit++;
  }
  assert.ok(hit > 60 && noHit > 60 && skipped < 20, 'hit ' + hit + ' / noHit ' + noHit + ' / skipped ' + skipped);
});

test('범위 전체 동시 피해가 아니다: 발판이 지나가야 맞는다. 반대쪽 적은 반 바퀴 뒤에야 맞고, 닿는 띠의 바깥과 안쪽의 적은 맞지 않는다', () => {
  const s = mk({ startSkill: 'spin' }); place(s, 10.5, 10.5);
  const opp = addEnemy(s, 9.3, 10.5, 'heavy'); still(s);       // 시작 방향의 반대쪽 1.2칸
  fireSpin(s, 14, 10.5);
  run(s, 4, {}); assert.equal(opp.hp, 250, '4틱 뒤(발판은 아직 오른쪽 아래)');
  run(s, 8, {}); assert.equal(opp.hp, 185, '12틱 뒤(발판이 왼쪽을 지나갔다)');
  // 닿는 띠: 플레이어에게서 (1.2 − 0.60 − 적 반경) ~ (1.2 + 0.60 + 적 반경). 일반 적은 0.25 ~ 2.15칸
  assert.equal(oneTarget('normal', 2.10, 2.0), true); assert.equal(oneTarget('normal', 2.20, 2.0), false, '바깥 2.2칸');
  assert.equal(oneTarget('normal', 0.30, 2.0), true); assert.equal(oneTarget('normal', 0.20, 2.0), false, '안쪽 0.2칸');
  assert.equal(oneTarget('normal', 0, 0), false, '플레이어와 완전히 겹친 적은 맞지 않는다');
  assert.equal(oneTarget('fast', 0.36, 4.0), true); assert.equal(oneTarget('fast', 0.28, 4.0), false, '고속 안쪽 0.28칸(띠는 0.32 ~ 2.08)');
  assert.equal(oneTarget('heavy', 0.20, 1.0), true); assert.equal(oneTarget('heavy', 0.10, 1.0), false, '중장갑 안쪽 0.1칸(띠는 0.15 ~ 2.25)');
});

test('접촉 거리의 적은 8방향 모두 맞는다: 서 있는 표적(일반 0.65, 고속 0.58, 중장갑 0.75칸), 다가오는 표적, 달아나는 플레이어를 뒤쫓는 표적', () => {
  for (const ang of DIR8) {
    assert.ok(oneTarget('normal', 0.65, ang), '일반 접촉 거리 ' + ang.toFixed(2));
    assert.ok(oneTarget('fast', 0.58, ang), '고속 접촉 거리 ' + ang.toFixed(2));
    assert.ok(oneTarget('heavy', 0.75, ang), '중장갑 접촉 거리 ' + ang.toFixed(2));
    for (const d of [1.0, 1.5, 2.0]) assert.ok(oneTarget('normal', d, ang), '일반 ' + d + '칸 ' + ang.toFixed(2));
    // 2칸 밖에서 제 속도로 다가오는 적(플레이어는 서 있다)
    for (const type of ['normal', 'fast', 'heavy']) {
      const s = mk({ startSkill: 'spin' }); place(s, 10.5, 10.5);
      const e = addEnemy(s, 10.5 + Math.cos(ang) * 2.0, 10.5 + Math.sin(ang) * 2.0, type);
      shoot(s, 14, 10.5, 2);
      assert.ok(e.hp < e.maxHp, '다가오는 ' + type + ' ' + ang.toFixed(2));
    }
    // ang 방향으로 달리는 플레이어를 1.0칸 뒤에서 고속 적이 쫓는다. 커서는 달리는 방향
    const s = mk({ startSkill: 'spin' }); place(s, 10.5, 10.5);
    const mv = { mx: Math.round(Math.cos(ang)), my: Math.round(Math.sin(ang)) };
    const e = addEnemy(s, 10.5 - Math.cos(ang) * 1.0, 10.5 - Math.sin(ang) * 1.0, 'fast');
    run(s, 6, mv);
    give(s); s.fireReadyAt = 0;
    run(s, 1, Object.assign({ cx: s.player.x + Math.cos(ang) * 3, cy: s.player.y + Math.sin(ang) * 3, lmb: true, slot: 2 }, mv));
    run(s, T + 1, mv);
    assert.ok(e.dead, '달리며 쏜 회전이 뒤쫓는 고속 적을 잡는다 ' + ang.toFixed(2));
  }
});

test('종류별 발수와 다중 처치: 고속(HP 60)은 한 번에, 일반(HP 100)은 두 번에 처치. 한 장으로 고속 셋을 잡으면 다중 처치로 기록된다', () => {
  const s = mk({ startSkill: 'spin' }); place(s, 10.5, 10.5);
  [4, 9, 14].forEach((k) => { const w = at(10.5, 10.5, 0, k); addEnemy(s, w.x, w.y, 'fast'); });
  const nm = addEnemy(s, at(10.5, 10.5, 0, 18).x, at(10.5, 10.5, 0, 18).y, 'normal'); still(s);
  const ev = shoot(s, 14, 10.5, 2);
  assert.deepEqual(ev.filter((e) => e.type === 'kill').map((k) => k.chain), [1, 2, 3]);
  assert.equal(nm.hp, 35); assert.equal(s.stats.kills, 3); assert.equal(s.stats.multiKillShots, 1); assert.equal(s.stats.bestMultiKill, 3);
  assert.equal(s.stats.killsByType.fast, 3);
  shoot(s, 14, 10.5, 2);
  assert.equal(s.enemies.length, 0, '일반 적은 두 번째 회전에 처치'); assert.equal(s.stats.kills, 4);
});

test('맵 경계: 맵 밖으로 나가도 끝나지 않고 한 바퀴를 돈다. 밖에 있는 동안은 맞히지 않고, 다시 들어오는 자리에서 맞힌다. 맵 밖의 적은 회전에 맞지 않는다', () => {
  const s = mk({ startSkill: 'spin' }); place(s, 1.0, 10.0);
  // 오른쪽에서 시작해 아래 → 왼쪽(서쪽 벽 밖) → 위로 돈다. 발판 중심은 9~12틱째에 맵 밖(x < 0)에 있다.
  const back = addEnemy(s, 0.4, 8.96, 'heavy');     // 다시 들어온 뒤의 궤적(14틱째 자리). 밖에 있는 동안에도 발판과 겹치는 거리다
  const outside = addEnemy(s, -0.5, 10.0, 'heavy'); // 서쪽 문(-0.5, 10)에서 들어오는 중인 적(맵 밖). 발판이 바로 위를 지나간다
  outside.entered = false; outside.door = 3; still(s);
  fireSpin(s, 5, 10.0);
  const q = s.projectiles[0];
  let outTicks = 0, hitEv = null, hitK = 0, end = null, k = 0;
  while (!end && k < 40) {
    k++;
    const ev = run(s, 1, {});
    if (s.projectiles.length && !inMap(CFG, q.x, q.y)) { outTicks++; assert.equal(back.hp, 250, k + '틱째: 발판이 맵 밖에 있는 동안은 맞히지 않는다'); }
    const h = ev.find((e) => e.type === 'hit'); if (h) { hitEv = h; hitK = k; }
    end = ev.find((e) => e.type === 'projEnd' || e.type === 'miss');
  }
  assert.equal(outTicks, 4, '9~12틱째는 맵 밖');
  assert.ok(hitEv && hitEv.id === back.id && hitK === 13 && near(hitEv.hx, 0, 1e-9) && hitEv.hy > 9.3 && hitEv.hy < 9.4, '다시 들어오는 경계에서 맞힌다: ' + JSON.stringify(hitEv) + ' k ' + hitK);
  assert.equal(outside.hp, 250, '맵 밖의 적은 회전에 맞지 않는다');
  assert.ok(end && end.type === 'projEnd' && end.why === 'time' && k === T, '한 바퀴를 다 돌고 끝난다: ' + JSON.stringify(end) + ' k ' + k);
  assert.equal(spent(s), 1); assert.deepEqual(s.stats.spinEnds, { hits: 0, time: 1, fall: 0 });
  // 일반·관통의 기존 규칙은 그대로다: 직선 발판은 문으로 들어오는 중인 적을 맞힌다
  shoot(s, -3, 10.0, 1); assert.equal(outside.hp, 250 - 110, '일반 공격은 기존대로 맞힌다');
  // 구석에서 벽 쪽으로 쏴도(시작 자리가 맵 밖) 바로 끝나지 않고, 맵 안쪽을 지나갈 때 맞힌다
  const c = mk({ startSkill: 'spin' }); place(c, 0.3, 0.3);
  const inner = addEnemy(c, 1.15, 1.15, 'normal'); still(c);
  fireSpin(c, -3, -3);
  assert.ok(!inMap(CFG, c.projectiles[0].x, c.projectiles[0].y), '시작 자리가 맵 밖');
  run(c, 1, {}); assert.equal(c.projectiles.length, 1, '다음 틱에 끝나지 않는다');
  const evc = run(c, T, {});
  assert.equal(inner.hp, 35); assert.ok(evc.some((e) => e.type === 'projEnd' && e.why === 'time')); assert.equal(spent(c), 1);
});

test('조준 표시와 실제 궤적이 같다: 서서 쏘면 미리보기의 점들이 틱마다의 발판 위치와 일치하고, 맵 밖 표시도 같다(맵 한가운데, 벽 옆, 구석)', () => {
  for (const [px, py, tx, ty] of [[10.5, 10.5, 13, 12], [0.8, 17.4, 0.8, 12], [19.5, 0.6, 15, 0.6]]) {
    const s = mk({ startSkill: 'spin' }); place(s, px, py);
    const d = Math.hypot(tx - px, ty - py), pv = spinPreviewPath(CFG, px, py, (tx - px) / d, (ty - py) / d);
    assert.equal(pv.length, T * ORBIT_SUB + 1);
    fireSpin(s, tx, ty);
    const q = s.projectiles[0];
    assert.ok(near(q.x, pv[0].x) && near(q.y, pv[0].y), '시작 자리');
    let k = 0, end = null, outs = 0;
    while (!end && k < 40) {
      k++; end = run(s, 1, {}).find((e) => e.type === 'miss');
      const w = pv[k * ORBIT_SUB];
      if (!end) { assert.ok(near(q.x, w.x) && near(q.y, w.y) && w.out === !inMap(CFG, q.x, q.y), k + '틱째 (' + px + ', ' + py + ')'); if (w.out) outs++; }
    }
    const last = pv[pv.length - 1];
    assert.ok(end && k === T && near(end.x, last.x) && near(end.y, last.y), '끝나는 자리 (' + px + ', ' + py + '): ' + JSON.stringify(end));
    assert.equal(outs > 0, px !== 10.5, '벽 옆과 구석에서는 일부가 맵 밖');
  }
});

test('구멍은 회전에 영향을 주지 않는다: 구멍 위를 지나도 궤적이 같고, 구멍 위의 적도 맞는다', () => {
  const s = mk({ startSkill: 'spin' }); place(s, 10.5, 10.5);
  for (const [cx, cy] of [[11, 10], [11, 11], [10, 11], [9, 10], [9, 9], [11, 9]]) carve(s, cx, cy);
  const e = addEnemy(s, 10.5, 11.7, 'normal'); still(s);       // (10,11)은 구멍
  fireSpin(s, 14, 10.5);
  const q = s.projectiles[0];
  for (let k = 1; k <= T - 1; k++) { run(s, 1, {}); const w = at(10.5, 10.5, 0, k); assert.ok(near(q.x, w.x) && near(q.y, w.y)); }
  assert.equal(e.hp, 35);
});

test('회전 중에 추락이 확정되면 회전만 끝나고 발판은 소모된다. 복귀한 뒤에 이어서 맞히지 않는다. 직선으로 날던 발판은 그대로 날아가 맞는다', () => {
  // hole = false는 대조용: 같은 입력에서 구멍이 없으면 회전이 뒤쪽 궤적의 적을 맞힌다
  const play = (hole) => {
    const s = mk({ startSkill: 'spin' }, { fallDamagePct: 1 }); place(s, 10.5, 10.5);
    if (hole) carve(s, 11, 10);
    const late = addEnemy(s, 12.8, 9.8, 'heavy');        // 오른쪽으로 걸어간 뒤 회전의 마지막 구간이 지나가는 자리
    const far = addEnemy(s, 10.5, 2.5, 'heavy'); still(s);
    fireSpin(s, 14, 10.5);
    const spinId = s.projectiles[0].tileId;
    give(s); s.fireReadyAt = 0; run(s, 1, { cx: 10.5, cy: 2.5, lmb: true, slot: 1 });   // 일반 발판을 위쪽으로(8칸, 약 27틱)
    const normalId = s.projectiles.find((q) => q.mode === 'normal').tileId;
    let fallTick = -1, endEv = null;
    for (let i = 0; i < 24 && fallTick < 0; i++) {
      const ev = run(s, 1, { mx: 1 });
      if (ev.some((e) => e.type === 'fall')) { fallTick = s.tick; endEv = ev.find((e) => (e.type === 'miss' || e.type === 'projEnd') && e.mode === 'spin'); }
    }
    return { s, late, far, spinId, normalId, fallTick, endEv };
  };
  const ctl = play(false);
  assert.ok(ctl.fallTick < 0 && ctl.late.hp === 185, '대조: 구멍이 없으면 떨어지지 않고 뒤쪽 궤적의 적이 맞는다');
  const { s, late, far, spinId, normalId, fallTick, endEv } = play(true);
  assert.ok(fallTick > 0, '추락이 확정됐다');
  assert.ok(endEv && endEv.why === 'fall', '추락이 확정된 바로 그 틱에 회전이 끝난다: ' + JSON.stringify(endEv));
  assert.equal(s.tiles[spinId].state, 'SPENT'); assert.equal(s.tiles[normalId].state, 'IN_FLIGHT', '직선 발판은 계속 난다');
  assert.deepEqual(s.stats.spinEnds, { hits: 0, time: 0, fall: 1 });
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
