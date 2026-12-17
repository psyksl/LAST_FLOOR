// T-A03 공격 방식(일반·회전·관통): 전환, 휠, 발사 후 대기, 소급 없음, 종료 조건, 피해 순서, 전이 계약. docs/P2_PLAN.md 4.2, 8.1
// p2-a2(V5-18)에서 회전이 직선에서 나선으로, p2-a3(V5-19)에서 고정 반경의 원으로 바뀌었다. 회전의 궤적 시험은 tests/spin.test.js(T-A03c)에 있고, 여기서는 직선 공격(일반·관통)을 본다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mk, run, place, addEnemy, give, shoot, still, types } from './helpers/util.js';
import { modeSpec, SLOT_MODES } from '../src/sim/rules.js';
import { makeConfig } from '../src/config.js';
import { floorCount } from '../src/sim/metrics.js';

const spent = (s) => s.tiles.filter((t) => t.state === 'SPENT').length;

test('승인 수치표(P2_PLAN 4.2, 변경 V5-19)가 설정과 같다: 일반 110·1마리, 회전 65×4(반경 1.2칸 고정, 21틱, 360도), 관통 75/70/65/60', () => {
  const cfg = makeConfig();
  assert.deepEqual(modeSpec(cfg, 'normal'), { dmg: [110], radius: 0.25, speed: 18, range: 9, interval: 0.30 });
  assert.deepEqual(modeSpec(cfg, 'spin'), { dmg: [65, 65, 65, 65], radius: 0.60, interval: 0.45, orbit: { ticks: 21, sweep: 2 * Math.PI, r: 1.2 } });
  assert.deepEqual(modeSpec(cfg, 'pierce'), { dmg: [75, 70, 65, 60], radius: 0.20, speed: 22, range: 10, interval: 0.45 });
  assert.deepEqual(SLOT_MODES, [null, 'normal', 'spin', null, 'pierce', null], '슬롯 1 일반, 2 회전, 4 관통. 3·5는 없는 칸');
});

test('시작(V5-21): 일반 1번과 관통 4번을 처음부터 가진다. 2·3·5번은 빈 칸이라 알림만 뜨고 바뀌지 않는다', () => {
  const s = mk({});
  assert.equal(s.mode, 'normal'); assert.deepEqual(s.owned, { normal: true, spin: false, pierce: true });
  let ev = run(s, 1, { slot: 4 });
  assert.equal(s.mode, 'pierce'); assert.deepEqual(types(ev), ['modeSwitch']);
  ev = run(s, 1, { slot: 4 });
  assert.deepEqual(types(ev), [], '같은 방식을 다시 누르면 아무 일도 없다');
  for (const slot of [2, 3, 5]) {
    ev = run(s, 1, { slot });
    assert.equal(s.mode, 'pierce'); assert.ok(ev.length === 1 && ev[0].type === 'hint' && ev[0].reason === 'slotNone', slot + '번은 빈 칸');
  }
  run(s, 1, { slot: 1 });
  assert.equal(s.mode, 'normal'); assert.equal(s.stats.modeSwitches, 2);
  // 회전은 숫자 키·휠·기본 설정 어느 쪽으로도 고를 수 없다. 아무리 눌러도 회전 발판은 나가지 않는다
  const u = mk({}); place(u, 5.5, 5.5);
  for (let i = 0; i < 40; i++) { run(u, 1, { slot: 2 }); run(u, 1, { wheel: i % 2 ? 1 : -1 }); assert.notEqual(u.mode, 'spin'); }
  give(u); run(u, 1, { slot: 2 }); run(u, 1, { cx: 9.5, cy: 5.5, lmb: true });
  assert.equal(u.projectiles[0].mode, 'normal'); assert.equal(u.stats.byMode.spin.shots, 0);
  // 보존된 회전(시험 전용 설정)은 그대로 동작한다
  const t = mk({ spin: true });
  assert.deepEqual(t.owned, { normal: true, spin: true, pierce: true });
  run(t, 1, { slot: 2 }); assert.equal(t.mode, 'spin');
});

test('휠은 가진 방식만 돈다(잠긴 번호는 건너뛴다)', () => {
  const s = mk({});
  const seq = [];
  for (const w of [1, 1, 1, -1, -1]) { run(s, 1, { wheel: w }); seq.push(s.mode); }
  assert.deepEqual(seq, ['pierce', 'normal', 'pierce', 'normal', 'pierce']);
  const t = mk({ spin: true });   // 시험 전용: 회전까지 가지면 일반 → 회전 → 관통 순서
  run(t, 1, { wheel: 1 }); assert.equal(t.mode, 'spin');
  run(t, 1, { wheel: 1 }); assert.equal(t.mode, 'pierce');
  run(t, 1, { wheel: 1 }); assert.equal(t.mode, 'normal');
});

test('전환은 채취 중에도 보유 중에도 즉시 되고, 전환한 틱의 발사부터 새 방식이다', () => {
  const s = mk({ spin: true }); place(s, 5.5, 5.5);
  run(s, 1, { cx: 12.5, cy: 5.5 });
  run(s, 1, { cx: 12.5, cy: 5.5, lmb: true });
  assert.equal(s.hand.state, 'harvesting');
  run(s, 1, { slot: 2 }); assert.equal(s.mode, 'spin');
  run(s, 13, {}); assert.equal(s.hand.state, 'held');
  run(s, 1, { slot: 1 }); assert.equal(s.mode, 'normal');
  const ev = run(s, 1, { cx: 12.5, cy: 5.5, lmb: true, slot: 2 });   // 같은 틱에 전환과 발사
  assert.equal(ev.find((e) => e.type === 'fire').mode, 'spin');
  assert.equal(s.projectiles[0].mode, 'spin');
});

test('날아가는 발판은 나중의 방식 전환에 영향받지 않는다(발사 순간의 값이 기록된다)', () => {
  const s = mk({ spin: true }); place(s, 3.5, 5.5);
  const heavy = addEnemy(s, 9.5, 5.5, 'heavy'); still(s);
  give(s); run(s, 1, { cx: 9.5, cy: 5.5, lmb: true });
  run(s, 1, { slot: 2 });
  const q = s.projectiles[0];
  assert.equal(s.mode, 'spin');
  assert.deepEqual([q.mode, q.radius, q.speed, q.range, q.maxHits, q.dmg], ['normal', 0.25, 18, 9, 1, [110]]);
  run(s, 40, {});
  assert.equal(heavy.hp, 140, '일반 피해 110이 그대로 들어간다');
  assert.equal(s.stats.byMode.normal.hits, 1); assert.equal(s.stats.byMode.spin.shots, 0);
});

test('발사 후 대기는 타이머 하나: 방금 쏜 방식의 대기가 적용되고 방식을 바꿔도 줄지 않는다', () => {
  for (const [first, slotFirst, wait] of [['spin', 2, 27], ['normal', 1, 18]]) {
    const s = mk({ spin: true }); place(s, 5.5, 5.5);
    give(s); run(s, 1, { cx: 9.5, cy: 5.5, lmb: true, slot: slotFirst });
    assert.equal(s.stats.byMode[first].shots, 1);
    const t0 = s.tick;
    give(s);
    // 다른 방식으로 바꾸고 매 틱 클릭한다
    let fireTick = -1;
    for (let i = 0; i < 40 && fireTick < 0; i++) {
      const ev = run(s, 1, { cx: 9.5, cy: 5.5, lmb: true, slot: first === 'spin' ? 1 : 2 });
      if (ev.some((e) => e.type === 'fire')) fireTick = s.tick;
    }
    assert.equal(fireTick - t0, wait, first + ' 뒤의 다음 발사는 ' + wait + '틱 뒤(대기 ' + (wait / 60).toFixed(2) + '초)');
  }
});

test('관통: 맞은 순서대로 75 → 70 → 65 → 60, 다섯 번째는 맞지 않는다', () => {
  const s = mk({}); place(s, 3.5, 5.5);
  const es = [9.5, 6.5, 8.5, 5.5, 7.5].map((x) => addEnemy(s, x, 5.5, 'heavy')); still(s);   // 목록 순서와 거리 순서를 다르게
  shoot(s, 14, 5.5, 4);
  const byX = es.slice().sort((a, b) => a.x - b.x).map((e) => e.hp);
  assert.deepEqual(byX, [175, 180, 185, 190, 250]);
  assert.equal(spent(s), 1);
});

test('일반은 첫 적에 맞는 즉시 끝난다(뒤의 적은 맞지 않는다)', () => {
  const s = mk({ spin: true }); place(s, 3.5, 5.5);
  const a = addEnemy(s, 6.5, 5.5, 'heavy'), b = addEnemy(s, 6.9, 5.5, 'heavy'); still(s);
  shoot(s, 12, 5.5, 1);
  assert.equal(a.hp, 140); assert.equal(b.hp, 250); assert.equal(spent(s), 1);
});

test('한 틱에 같은 거리로 닿은 적은 ID가 작은 쪽이 먼저다', () => {
  const s = mk({}); place(s, 3.5, 5.5);
  const a = addEnemy(s, 6.5, 5.5, 'heavy'), b = addEnemy(s, 6.5, 5.5, 'heavy'); still(s);
  assert.ok(a.id < b.id);
  shoot(s, 12, 5.5, 4);
  assert.equal(a.hp, 175); assert.equal(b.hp, 180);
});

test('전이 계약: 관통이 한 틱에 여러 적을 맞혀도 발판은 비행 상태로 남고, 끝날 때 한 번만 소모된다', () => {
  const s = mk({}); place(s, 3.5, 5.5);
  addEnemy(s, 6.0, 5.5, 'heavy'); addEnemy(s, 6.05, 5.6, 'heavy'); addEnemy(s, 6.1, 5.4, 'heavy'); still(s);
  give(s); run(s, 1, { cx: 12, cy: 5.5, lmb: true, slot: 4 });
  const id = s.projectiles[0].tileId;
  assert.equal(s.projectiles[0].dist, 0, '발사한 틱에는 움직이지 않는다');
  let multi = 0;
  for (let i = 0; i < 60 && s.projectiles.length; i++) {
    const ev = run(s, 1, {});
    const hits = ev.filter((e) => e.type === 'hit').length;
    if (hits >= 2) { multi++; assert.equal(s.tiles[id].state, 'IN_FLIGHT'); }
  }
  assert.ok(multi >= 1, '한 틱에 둘 이상 맞힌 경우가 있어야 한다');
  assert.equal(s.tiles[id].state, 'SPENT'); assert.equal(s.stats.hits, 3);
});

test('사거리: 일반 9칸, 관통 10칸에서 끝나고 맞힌 적이 없으면 빗나감 1회', () => {
  for (const [slot, range, skill] of [[1, 9, 'spin'], [4, 10, 'pierce']]) {
    const s = mk({ spin: skill === 'spin' }); place(s, 2.5, 10.5);
    const ev = shoot(s, 18, 10.5, slot);
    const m = ev.find((e) => e.type === 'miss');
    assert.ok(m && Math.abs(m.x - (2.5 + range)) < 1e-6, slot + ': ' + JSON.stringify(m));
    assert.equal(s.stats.misses, 1); assert.equal(spent(s), 1);
  }
});

test('한 발로 여러 마리를 잡으면 처치는 적마다 한 번, 다중 처치로 기록된다', () => {
  const s = mk({}); place(s, 3.5, 5.5);
  [5.5, 6.5, 7.5].forEach((x) => addEnemy(s, x, 5.5, 'fast')); still(s);
  const ev = shoot(s, 12, 5.5, 4);
  const kills = ev.filter((e) => e.type === 'kill');
  assert.deepEqual(kills.map((k) => k.chain), [1, 2, 3]);
  assert.equal(s.stats.kills, 3); assert.equal(s.stats.multiKillShots, 1); assert.equal(s.stats.bestMultiKill, 3);
  assert.equal(s.stats.killsByType.fast, 3); assert.equal(s.enemies.length, 0);
});

test('Q-A1 채취가 끝난 틱의 우클릭은 무소모로 거절되고 알림이 뜬다. 다음 틱의 우클릭은 설치된다', () => {
  const s = mk(); place(s, 5.5, 5.5);
  run(s, 1, { cx: 6.5, cy: 5.5, e: true });
  let done = null;
  for (let i = 0; i < 20 && !done; i++) {
    const ev = run(s, 1, { cx: 6.5, cy: 5.5, rmb: true });   // 매 틱 우클릭
    if (ev.some((e) => e.type === 'harvestDone')) done = ev;
  }
  assert.ok(done.some((e) => e.type === 'hint' && e.reason === 'justPicked'), '알림');
  assert.equal(done.filter((e) => e.type === 'place' || e.type === 'placeFail').length, 0);
  assert.equal(s.hand.state, 'held'); assert.equal(s.stats.places, 0); assert.deepEqual(s.stats.placeFails, {});
  assert.equal(s.placePreview.ok, true, '이제 설치 가능으로 표시된다');
  const ev2 = run(s, 1, { cx: 6.5, cy: 5.5, rmb: true });
  assert.ok(ev2.some((e) => e.type === 'place')); assert.equal(s.stats.places, 1); assert.equal(floorCount(s), 400);
});
