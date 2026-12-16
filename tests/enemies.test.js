// T-A04 적 3종(일반·고속·중장갑): 발수 경계, 반경이 다른 적의 충돌·접촉, 가장 큰 접촉 피해 1회, 속도 상한, 시험 런의 종류 비율. docs/P2_PLAN.md 4.3, 4.5
import test from 'node:test';
import assert from 'node:assert/strict';
import { mk, run, place, addEnemy, shoot, still, inp } from './helpers/util.js';
import { enemySpec, enemyTypeAt } from '../src/sim/rules.js';
import { makeConfig, makePreset } from '../src/config.js';
import { createState, buildSpawnSchedule } from '../src/sim/state.js';
import { step } from '../src/sim/step.js';

const SLOT = { normal: 1, spin: 2, pierce: 4 };

test('승인 수치표(P2_PLAN 4.3)가 설정과 같다', () => {
  const cfg = makeConfig();
  const n = enemySpec(cfg, 'normal'), f = enemySpec(cfg, 'fast'), h = enemySpec(cfg, 'heavy');
  assert.deepEqual([n.hp, n.contact, n.r], [100, 10, 0.35]); assert.ok(Math.abs(n.speed - 3.15) < 1e-12);
  assert.deepEqual(f, { hp: 60, contact: 5, r: 0.28, speed: 4.0 });
  assert.deepEqual(h, { hp: 250, contact: 25, r: 0.45, speed: 2.2 });
});

test('몇 발에 죽는가(카드 없음): 일반 1/1/3, 회전 1/2/4, 관통 1/2/4 (고속/일반/중장갑)', () => {
  const want = { normal: [1, 1, 3], spin: [1, 2, 4], pierce: [1, 2, 4] };
  for (const mode of ['normal', 'spin', 'pierce']) {
    ['fast', 'normal', 'heavy'].forEach((type, k) => {
      const s = mk({ startSkill: mode === 'pierce' ? 'pierce' : 'spin' }); place(s, 3.5, 5.5);
      // 회전(나선, p2-a2)은 플레이어 둘레를 돌므로 적을 1칸 앞에 둔다. 일반·관통은 4칸 앞
      const e = addEnemy(s, mode === 'spin' ? 4.5 : 7.5, 5.5, type); still(s);
      let shots = 0;
      while (!e.dead && shots < 10) { shoot(s, 7.5, 5.5, SLOT[mode]); shots++; }
      assert.equal(shots, want[mode][k], mode + ' vs ' + type);
      assert.equal(s.stats.kills, 1); assert.equal(s.stats.killsByType[type], 1);
    });
  }
});

test('경계: 관통의 네 번째 피해 60은 고속 적(HP 60)을 한 발에 잡는다. 세 번째(65)로는 일반 적(HP 100)이 죽지 않는다', () => {
  const s = mk({ startSkill: 'pierce' }); place(s, 3.5, 5.5);
  const h1 = addEnemy(s, 5.5, 5.5, 'heavy'), h2 = addEnemy(s, 6.5, 5.5, 'heavy'), n3 = addEnemy(s, 7.5, 5.5, 'normal'), f4 = addEnemy(s, 8.5, 5.5, 'fast');
  still(s);
  shoot(s, 14, 5.5, 4);
  assert.deepEqual([h1.hp, h2.hp, n3.hp], [175, 180, 35]);
  assert.equal(f4.dead, true); assert.equal(f4.hp, 0); assert.equal(s.stats.kills, 1);
});

test('반경이 다른 적의 충돌: 발판 반경 + 적 반경 안이면 맞고 밖이면 지나간다', () => {
  // [방식, 적 종류, 좌우 한계] 일반 0.25, 회전 0.60, 관통 0.20 + 적 0.35 / 0.28 / 0.45
  // 회전(나선, p2-a2)은 궤적의 끝점(시작 방향 2.7칸)에서 바깥쪽으로 떨어진 거리로 잰다. 일반·관통은 직선에서 좌우로 떨어진 거리
  const cases = [['normal', 'fast', 0.53], ['normal', 'heavy', 0.70], ['spin', 'normal', 0.95], ['spin', 'fast', 0.88], ['spin', 'heavy', 1.05], ['pierce', 'normal', 0.55], ['pierce', 'heavy', 0.65]];
  for (const [mode, type, limit] of cases) {
    for (const [off, hit] of [[limit - 0.01, true], [limit + 0.01, false]]) {
      const s = mk({ startSkill: mode === 'pierce' ? 'pierce' : 'spin' }); place(s, 3.5, 5.5);
      const e = mode === 'spin' ? addEnemy(s, 3.5 + 2.7 + off, 5.5, type) : addEnemy(s, 7.5, 5.5 + off, type); still(s);
      shoot(s, 12, 5.5, SLOT[mode]);
      assert.equal(e.hp < e.maxHp, hit, mode + ' vs ' + type + ' 좌우 ' + off.toFixed(2));
    }
  }
});

test('접촉: 플레이어 반경 0.30 + 적 반경 안에서만 맞고, 종류별 접촉 피해(10 / 5 / 25)를 받는다', () => {
  for (const [type, r, dmg] of [['normal', 0.35, 10], ['fast', 0.28, 5], ['heavy', 0.45, 25]]) {
    for (const [d, hit] of [[0.30 + r - 0.01, true], [0.30 + r + 0.01, false]]) {
      const s = mk(); place(s, 10.5, 10.5);
      addEnemy(s, 10.5 + d, 10.5, type); still(s);
      run(s, 1, {});
      assert.equal(s.player.hp, hit ? 100 - dmg : 100, type + ' 거리 ' + d.toFixed(2));
    }
  }
});

test('여러 종류와 겹치면 무적 시간당 한 번, 접촉 피해가 가장 큰 적의 피해를 받는다(목록 순서와 무관)', () => {
  for (const order of [['heavy', 'fast', 'normal'], ['fast', 'normal', 'heavy'], ['normal', 'heavy', 'fast']]) {
    const s = mk(); place(s, 10.5, 10.5);
    for (const t of order) addEnemy(s, 10.5, 10.5, t);
    still(s);
    const ev = run(s, 1, {});
    assert.equal(s.player.hp, 75, order.join(','));
    assert.deepEqual(ev.filter((e) => e.type === 'hurt').map((e) => [e.dmg, e.enemy]), [[25, 'heavy']]);
    run(s, 59, {});                                  // 1초 동안 0.0초, 0.6초에 각 1회
    assert.equal(s.stats.contactHits, 2); assert.equal(s.player.hp, 50);
  }
  const s = mk(); place(s, 10.5, 10.5);
  addEnemy(s, 10.5, 10.5, 'fast'); addEnemy(s, 10.6, 10.5, 'normal'); still(s);
  run(s, 1, {});
  assert.equal(s.player.hp, 90, '고속(5)과 일반(10)이 겹치면 10');
});

test('모든 적은 플레이어보다 느리다: 실측 속도 일반 3.15, 고속 4.0, 중장갑 2.2, 달아나면 고속 적과도 거리가 벌어진다', () => {
  for (const [type, speed] of [['normal', 3.15], ['fast', 4.0], ['heavy', 2.2]]) {
    const s = mk(); place(s, 3.5, 10.5);
    const e = addEnemy(s, 1.5, 10.5, type);
    let last = 2, minGain = Infinity;
    for (let i = 0; i < 150; i++) {
      step(s, inp({ mx: 1 }));
      const d = Math.hypot(e.x - s.player.x, e.y - s.player.y);
      if (i > 5 && s.player.x < 19.6) minGain = Math.min(minGain, d - last);
      last = d;
    }
    assert.ok(minGain > 0, type + ' gain ' + minGain);
    assert.ok(Math.abs(s.stats.maxEnemySpeed - speed) < 1e-6, type + ' ' + s.stats.maxEnemySpeed);
    assert.ok(s.stats.maxEnemySpeed < s.cfg.playerSpeed);
  }
});

test('속도 안전 상한: 설정을 어떻게 바꿔도 적은 플레이어 속도의 95%를 넘지 못한다', () => {
  for (const cfgO of [{ fastSpeed: 9 }, { enemySpeedPct: 150 }, { playerSpeed: 3.0 }, { heavySpeed: 99, fastSpeed: 99, enemySpeedPct: 999 }]) {
    const cfg = makeConfig(cfgO);
    for (const t of ['normal', 'fast', 'heavy']) assert.ok(enemySpec(cfg, t).speed <= cfg.playerSpeed * 0.95 + 1e-12, JSON.stringify(cfgO) + ' ' + t);
    const s = mk({}, cfgO); place(s, 3.5, 10.5);
    addEnemy(s, 1.5, 10.5, 'fast'); addEnemy(s, 1.5, 11.5, 'heavy'); addEnemy(s, 1.5, 9.5, 'normal');
    run(s, 60, { mx: 1 });
    assert.ok(s.stats.maxEnemySpeed < s.cfg.playerSpeed);
  }
});

test('구멍 감속 스위치는 세 종류 모두에 0.70배로 적용된다', () => {
  for (const [type, speed] of [['normal', 3.15], ['fast', 4.0], ['heavy', 2.2]]) {
    const s = mk({ holeSlow: true }); place(s, 18.5, 10.5);
    for (let cx = 2; cx <= 12; cx++) { const g = s.grid, i = 10 * 20 + cx, id = g.tile[i]; g.tile[i] = -1; s.tiles[id].state = 'SPENT'; }
    const e = addEnemy(s, 4.5, 10.5, type);
    const x0 = e.x; run(s, 30, {});
    assert.ok(Math.abs((e.x - x0) / 0.5 - speed * 0.7) < 1e-6, type + ' ' + (e.x - x0) / 0.5);
  }
});

test('시험 런의 적 종류: 30초까지 일반만, 30~60초 고속 30%, 60초부터 고속 30%·중장갑 15%', () => {
  const cfg = makeConfig();
  for (let k = 0; k < 100; k++) {
    const u = k / 100;
    assert.equal(enemyTypeAt(cfg, 29.9, u), 'normal');
    assert.equal(enemyTypeAt(cfg, 30, u), u < 0.30 ? 'fast' : 'normal');
    assert.equal(enemyTypeAt(cfg, 60, u), u < 0.15 ? 'heavy' : (u < 0.45 ? 'fast' : 'normal'));
  }
  // 실제 일정(시드 20개 합계): 비율이 표의 값 근처이고 30초 전에는 일반뿐이다
  const n = { a: [0, 0, 0], b: [0, 0, 0], c: [0, 0, 0] }, idx = { normal: 0, fast: 1, heavy: 2 };
  for (let k = 0; k < 20; k++) {
    for (const s of buildSpawnSchedule(makeConfig({ seed: 1000 + k * 17 }))) n[s.t < 30 ? 'a' : (s.t < 60 ? 'b' : 'c')][idx[s.type]]++;
  }
  assert.deepEqual(n.a.slice(1), [0, 0]);
  const fb = n.b[1] / (n.b[0] + n.b[1] + n.b[2]), fc = n.c[1] / (n.c[0] + n.c[1] + n.c[2]), hc = n.c[2] / (n.c[0] + n.c[1] + n.c[2]);
  assert.equal(n.b[2], 0);
  assert.ok(Math.abs(fb - 0.30) < 0.06, 'fast 30~60 ' + fb); assert.ok(Math.abs(fc - 0.30) < 0.06, 'fast 60~ ' + fc); assert.ok(Math.abs(hc - 0.15) < 0.05, 'heavy ' + hc);
});

test('적 종류는 별도 난수열: 종류 비율을 바꿔도 문과 시각의 일정은 P1과 같고, 같은 시드면 종류도 같다', () => {
  const a = buildSpawnSchedule(makeConfig()), b = buildSpawnSchedule(makeConfig({ mixFast2: 0, mixFast3: 0, mixHeavy3: 0 }));
  assert.deepEqual(a.map((s) => [s.t, s.door]), b.map((s) => [s.t, s.door]));
  assert.ok(b.every((s) => s.type === 'normal'));
  assert.deepEqual(a, buildSpawnSchedule(makeConfig()));
  assert.ok(a.some((s) => s.type === 'fast') && a.some((s) => s.type === 'heavy'), '기본 시드의 런에 세 종류가 모두 나온다');
  // 실제 런에서 등장한 적이 일정의 종류와 수치를 갖는다
  const s = createState(makeConfig({ contactDamage: 0, fastContact: 0, heavyContact: 0 }), makePreset());
  const seen = [];
  for (let i = 0; i < 60 * 89; i++) for (const e of step(s, inp({}))) if (e.type === 'spawn') seen.push(e.enemy);
  assert.deepEqual(seen, a.slice(0, seen.length).map((x) => x.type));
  for (const e of s.enemies) { const sp = enemySpec(s.cfg, e.type); assert.deepEqual([e.maxHp, e.r, e.speed], [sp.hp, sp.r, sp.speed]); }
  assert.equal(s.stats.spawnedByType.normal + s.stats.spawnedByType.fast + s.stats.spawnedByType.heavy, s.stats.spawned);
});
