import test from 'node:test';
import assert from 'node:assert/strict';
import { mk, run, place, carve, types, addEnemy, inp } from './helpers/util.js';
import { makeConfig, makePreset } from '../src/config.js';
import { createState, buildSpawnSchedule } from '../src/sim/state.js';
import { step, activeWarnings } from '../src/sim/step.js';
import { floorCount } from '../src/sim/metrics.js';

function hold(s, cx, cy) { run(s, 1, { cx: cx + 0.5, cy: cy + 0.5, e: true }); run(s, 12, {}); }

test('T08 직선 투척: 한 장만 소모, 첫 적에서 종료, 처치 1회', () => {
  const s = mk(); place(s, 5.5, 5.5);
  const e1 = addEnemy(s, 9.5, 5.5); addEnemy(s, 11.5, 5.5);
  for (const e of s.enemies) e.speed = 0;   // 적을 세워 둔다
  hold(s, 5, 6);
  const ev = run(s, 1, { cx: 12, cy: 5.5, lmb: true }).concat(run(s, 40, { cx: 12, cy: 5.5 }));
  assert.equal(s.stats.shots, 1); assert.equal(s.stats.hits, 1); assert.equal(s.stats.kills, 1);
  assert.equal(s.enemies.length, 1);
  assert.ok(!s.enemies.includes(e1));
  assert.equal(types(ev).filter((t) => t === 'kill').length, 1);
  assert.equal(s.tiles.filter((t) => t.state === 'SPENT').length, 1);
  assert.equal(floorCount(s), 399);
});

test('T08 빗나가면 최대 사거리 9칸에서 소모된다', () => {
  const s = mk(); place(s, 3.5, 5.5);
  hold(s, 3, 6);
  const ev = run(s, 1, { cx: 15, cy: 5.5, lmb: true }).concat(run(s, 60, { cx: 15, cy: 5.5 }));
  const miss = ev.find((e) => e.type === 'miss');
  assert.ok(miss);
  assert.ok(Math.abs(miss.x - 12.5) < 1e-6, 'x ' + miss.x);
  assert.equal(s.projectiles.length, 0);
  assert.equal(s.tiles.filter((t) => t.state === 'SPENT').length, 1);
});

test('고속 투사체가 적을 뚫고 지나가지 않는다(스윕 판정, 조정 범위 최댓값)', () => {
  for (const speed of [18, 25]) {
    for (let off = 0; off < 10; off++) {
      const s = mk({}, { projSpeed: speed, enemySpeedPct: 0.0001 }); place(s, 3.5 + off * 0.031, 5.5);
      addEnemy(s, 8.5, 5.5);
      hold(s, 3, 6);
      run(s, 1, { cx: 15, cy: 5.5, lmb: true }); run(s, 40, { cx: 15, cy: 5.5 });
      assert.equal(s.stats.kills, 1, 'speed ' + speed + ' off ' + off);
    }
  }
});

test('T15 한 적에 두 발이 겹쳐도 처치 보상은 한 번', () => {
  const s = mk({}, { enemySpeedPct: 0.0001, fireInterval: 0.2 }); place(s, 5.5, 5.5);
  addEnemy(s, 9.5, 5.5);
  hold(s, 5, 6);
  run(s, 1, { cx: 12, cy: 5.5, lmb: true });
  hold(s, 5, 4);
  run(s, 1, { cx: 12, cy: 5.5, lmb: true });
  run(s, 60, { cx: 12, cy: 5.5 });
  assert.equal(s.stats.kills, 1);
  assert.equal(s.stats.shots, 2);
});

test('T11 구멍으로 고립되어도 적은 접근한다(안전섬 없음)', () => {
  const s = mk(); place(s, 10.5, 10.5);
  for (let cy = 8; cy <= 12; cy++) for (let cx = 8; cx <= 12; cx++) if (!(cx === 10 && cy === 10)) carve(s, cx, cy);
  addEnemy(s, 2.5, 10.5);
  run(s, 600, {});
  assert.ok(s.stats.contactHits >= 1, '적이 섬에 도달해 접촉');
  assert.ok(s.stats.enemyHoleTicks > 0);
});

test('T13 접촉은 HP 피해만 주고 플레이어를 밀지 않는다', () => {
  const s = mk(); place(s, 10.5, 10.5);
  for (let i = 0; i < 6; i++) addEnemy(s, 10.5 + Math.cos(i) * 0.3, 10.5 + Math.sin(i) * 0.3);
  run(s, 120, {});
  assert.equal(s.player.x, 10.5); assert.equal(s.player.y, 10.5);
  assert.equal(s.stats.falls.length, 0);
});

test('P1-T15 여러 적이 겹쳐도 접촉 피해는 무적 시간당 1회', () => {
  const s = mk(); place(s, 10.5, 10.5);
  for (let i = 0; i < 8; i++) addEnemy(s, 10.5, 10.5);
  run(s, 60, {});                                 // 1초: 0.0초, 0.6초에 각 1회
  assert.equal(s.stats.contactHits, 2);
  assert.equal(s.player.hp, 80);
});

test('1칸 폭 다리 위에서 적 3마리가 막아도 통과할 수 있다(겹침 허용)', () => {
  const s = mk(); place(s, 5.5, 10.5);
  for (let cx = 6; cx <= 12; cx++) { carve(s, cx, 9); carve(s, cx, 11); }
  addEnemy(s, 8.5, 10.5); addEnemy(s, 9.0, 10.5); addEnemy(s, 9.5, 10.5);
  for (const e of s.enemies) e.speed = 0;   // 적을 세워 둔다
  run(s, 200, { mx: 1 });
  assert.ok(s.player.x > 13, 'x ' + s.player.x);
  assert.equal(s.stats.falls.length, 0);
});

test('T23 지속 이동에서 플레이어가 항상 더 빠르다(직선·대각선·채취·운반·발사 중)', () => {
  for (const dir of [[1, 0], [1, 1], [0, 1], [-1, 1]]) {
    const s = mk(); place(s, 10.5, 3.5);
    const len = Math.hypot(dir[0], dir[1]);
    addEnemy(s, 10.5 - dir[0] / len * 2, 3.5 - dir[1] / len * 2);
    let last = 2, minGain = Infinity;
    for (let i = 0; i < 120; i++) {
      // 달리면서 채취·발사·설치를 계속 시도한다
      step(s, inp({ mx: dir[0], my: dir[1], cx: s.player.x - dir[0], cy: s.player.y - dir[1] + 0.01, e: i % 5 === 0, lmb: i % 7 === 0, rmb: i % 11 === 0 }));
      const e = s.enemies[0]; if (!e) break;
      const d = Math.hypot(e.x - s.player.x, e.y - s.player.y);
      if (i > 5 && s.player.x < 19.6 && s.player.y < 19.6 && s.player.x > 0.4) minGain = Math.min(minGain, d - last);
      last = d;
    }
    assert.ok(minGain > 0, 'dir ' + dir + ' gain ' + minGain);
    assert.ok(s.stats.maxEnemySpeed < s.cfg.playerSpeed);
    assert.ok(Math.abs(s.stats.maxEnemySpeed - 3.15) < 1e-6, String(s.stats.maxEnemySpeed));
  }
});

test('적 분리로 뭉쳐 있어도 한 틱 이동량이 속도 상한을 넘지 않는다', () => {
  const s = mk(); place(s, 15.5, 10.5);
  for (let i = 0; i < 40; i++) addEnemy(s, 5.5 + (i % 5) * 0.05, 10.5 + (i % 7) * 0.05);
  run(s, 300, { mx: 0, my: 1 });
  assert.ok(s.stats.maxEnemySpeed <= 3.15 + 1e-9, String(s.stats.maxEnemySpeed));
});

test('P1-T17 구멍 감속: 끄면 1.0배, 켜면 구멍 위에서만 0.70배, 항상 통과', () => {
  function crossTime(holeSlow) {
    const s = mk({ holeSlow }); place(s, 18.5, 10.5);
    for (let cx = 6; cx <= 10; cx++) carve(s, cx, 10);
    const e = addEnemy(s, 4.5, 10.5);
    let t = 0;
    while (e.x < 12 && t < 2000) { step(s, inp({})); t++; }
    return { t, s };
  }
  const off = crossTime(false), on = crossTime(true);
  assert.ok(on.t > off.t, on.t + ' vs ' + off.t);
  assert.ok(on.t < 2000, '감속해도 통과한다');
  // 구멍 5칸: 끔 5/3.15초, 켬 5/(3.15*0.7)초 → 차이 약 0.68초 = 41틱
  assert.ok(Math.abs((on.t - off.t) - 41) <= 3, 'diff ' + (on.t - off.t));
  assert.ok(off.s.stats.maxEnemySpeed <= 3.15 + 1e-9);
});

test('P1-T13 스폰 일정: 같은 시드면 같고, 플레이 내용과 무관하며, 첫 스폰부터 예고 2초', () => {
  const cfg = makeConfig();
  const a = buildSpawnSchedule(cfg), b = buildSpawnSchedule(cfg);
  assert.deepEqual(a, b);
  assert.equal(a[0].t, 2.0);
  assert.ok(a.length >= 68 && a.length <= 74, 'count ' + a.length);
  const per = [0, 0, 0, 0]; for (const s of a) per[s.door]++;
  assert.ok(Math.max(...per) - Math.min(...per) <= 1, per.join(','));
  for (let i = 1; i < a.length; i++) {
    const gap = a[i].t - a[i - 1].t;
    assert.ok(gap <= 2.0 + 1e-9 && gap >= 1.0 - 1e-9);
  }
  assert.notDeepEqual(buildSpawnSchedule(makeConfig({ seed: 7 })).map((s) => s.door), a.map((s) => s.door));
  // 서로 다르게 플레이해도 스폰 시각과 문이 같다
  const s1 = createState(cfg, makePreset({ startSkill: 'spin' })), s2 = createState(cfg, makePreset({ startSkill: 'pierce' }));
  const log1 = [], log2 = [];
  for (let i = 0; i < 1200; i++) {
    for (const e of step(s1, inp({ mx: 1, cx: 3, cy: 3, lmb: i % 9 === 0, slot: i % 50 === 0 ? 2 : 0 }))) if (e.type === 'spawn') log1.push([s1.tick, e.door, e.enemy]);
    for (const e of step(s2, inp({ my: -1 }))) if (e.type === 'spawn') log2.push([s2.tick, e.door, e.enemy]);
    if (s1.over || s2.over) break;
  }
  const n = Math.min(log1.length, log2.length);
  assert.ok(n >= 3);
  assert.deepEqual(log1.slice(0, n), log2.slice(0, n));
  // 시작 직후부터 첫 문 예고가 떠 있다
  const s3 = createState(cfg, makePreset());
  step(s3, inp({}));
  assert.deepEqual(activeWarnings(s3), [a[0].door]);
});

test('동시 적 상한 40을 넘지 않고, 상한이면 대기했다가 순서대로 등장', () => {
  const s = createState(makeConfig({ enemyCap: 3, contactDamage: 0, fastContact: 0, heavyContact: 0 }), makePreset());
  run(s, 60 * 30, { mx: 0 });
  assert.equal(s.enemies.length, 3);
  assert.equal(s.stats.spawned, 3);
});

test('90초가 되면 완주로 끝난다. 사망한 런은 완주로 기록하지 않는다', () => {
  const s = createState(makeConfig({ contactDamage: 0, fastContact: 0, heavyContact: 0 }), makePreset());
  run(s, 60 * 90 + 5, {});
  assert.equal(s.over, true); assert.equal(s.overReason, 'time'); assert.equal(s.completed, true);
  assert.ok(Math.abs(s.time - 90) < 0.02);
  const d = createState(makeConfig(), makePreset());
  run(d, 60 * 90, {});
  assert.equal(d.overReason, 'hp'); assert.equal(d.completed, false); assert.ok(d.time < 90);
});

test('적은 문 안쪽으로 곧게 들어온 뒤 추적한다(벽을 가로지르지 않음)', () => {
  const s = createState(makeConfig({ contactDamage: 0, fastContact: 0, heavyContact: 0 }), makePreset({ startCx: 1, startCy: 18 }));
  for (let i = 0; i < 400; i++) {
    step(s, inp({}));
    for (const e of s.enemies) {
      const outside = e.x < 0.35 - 1e-6 || e.y < 0.35 - 1e-6 || e.x > 19.65 + 1e-6 || e.y > 19.65 + 1e-6;
      if (outside) {
        const d = s.doors[e.door];
        assert.ok(Math.abs(e.x - d.x) < 0.3 || Math.abs(e.y - d.y) < 0.3, 'enemy outside arena away from door: ' + e.x + ',' + e.y);
      }
    }
  }
  assert.ok(s.enemies.length > 0);
});

test('회귀: 발사한 틱에 바로 맞아도 발판은 한 틱에 한 번만 전이한다(HELD→IN_FLIGHT, 다음 틱에 SPENT)', () => {
  const s = mk({ input: 'A' });
  place(s, 9.5, 9.5);
  run(s, 1, { cx: 10.5, cy: 9.5, e: true });
  run(s, 13, { cx: 10.5, cy: 9.5 });
  assert.equal(s.hand.state, 'held');
  const id = s.hand.tileId;
  addEnemy(s, 9.9, 9.5);                       // 플레이어와 겹친 적
  const ev1 = run(s, 1, { cx: 12.5, cy: 9.5, lmb: true });
  assert.ok(types(ev1).includes('fire'));
  assert.equal(s.tiles[id].state, 'IN_FLIGHT', '발사한 틱에는 비행 상태');
  assert.equal(s.stats.kills, 0);
  const ev2 = run(s, 1, { cx: 12.5, cy: 9.5 });
  assert.ok(types(ev2).includes('kill'));
  assert.equal(s.tiles[id].state, 'SPENT');
  assert.equal(s.stats.kills, 1); assert.equal(s.stats.hits, 1);
});

test('회귀: 구석에서 벽 밖을 겨눠 쏴도(발사 틱에 경기장을 벗어나는 방향) 한 틱 한 번 전이', () => {
  const s = mk({ input: 'A' });
  place(s, 0.3, 0.3);
  run(s, 1, { cx: 1.5, cy: 0.5, e: true });
  run(s, 13, { cx: 1.5, cy: 0.5 });
  const id = s.hand.tileId;
  run(s, 1, { cx: -3, cy: -3, lmb: true });
  assert.equal(s.tiles[id].state, 'IN_FLIGHT');
  run(s, 2, { cx: -3, cy: -3 });
  assert.equal(s.tiles[id].state, 'SPENT');
  assert.equal(s.stats.misses, 1);
});
