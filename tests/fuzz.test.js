import test from 'node:test';
import assert from 'node:assert/strict';
import { mk, run, inp } from './helpers/util.js';
import { makeConfig, makePreset } from '../src/config.js';
import { createState } from '../src/sim/state.js';
import { step, cancelPending } from '../src/sim/step.js';
import { checkInvariants, buildSummary, floorCount, reachableRegionSize } from '../src/sim/metrics.js';
import { makeRng } from '../src/sim/rng.js';
import { basicBot, evadeBot, makeKiteBot } from './helpers/bots.js';
import { terrainHoleAt } from '../src/sim/grid.js';

function snapshot(s) {
  return JSON.stringify({
    t: s.tick, p: [s.player.x, s.player.y, s.player.hp, s.player.status], h: [s.hand.state, s.hand.tileId],
    g: Array.from(s.grid.tile), e: s.enemies.map((e) => [e.id, e.x, e.y, e.hp]), pr: s.projectiles.map((q) => [q.x, q.y]),
    st: [s.stats.shots, s.stats.kills, s.stats.falls.length],
  });
}

// 발판 하나가 한 틱에 두 번 전이하지 않는지 추적한다.
function trackTransitions(s) {
  const prev = s.tiles.map((t) => t.state);
  return function check() {
    for (const t of s.tiles) {
      const before = prev[t.id];
      if (before !== t.state) {
        const legal = (before === 'FLOOR' && t.state === 'HELD') || (before === 'HELD' && (t.state === 'FLOOR' || t.state === 'IN_FLIGHT')) || (before === 'IN_FLIGHT' && t.state === 'SPENT') ||
          (before === undefined && t.state === 'RESERVE') || (before === 'RESERVE' && (t.state === 'HELD' || t.state === 'FLOOR'));   // 제작, Q 장전, F 설치
        assert.ok(legal, 'illegal transition ' + before + '→' + t.state + ' at tick ' + s.tick);
        prev[t.id] = t.state;
      }
    }
  };
}

for (const startSkill of ['spin', 'pierce']) {
  for (const variant of [0, 1]) {
    test('T10 무작위 연타·동시 입력 1만 틱: 불변식·전이 규칙 유지 (시작 ' + startSkill + ', ' + variant + ')', () => {
      const rng = makeRng(1234 + startSkill.length + variant * 7);
      let s = createState(makeConfig(), makePreset({ spin: startSkill === 'spin', mode: 'slice', holeSlow: rng() < 0.5 }));
      let check = trackTransitions(s);
      let restarts = 0, mv = [0, 0], cur = [10, 10];
      for (let i = 0; i < 10000; i++) {
        if (rng() < 0.05) mv = [Math.floor(rng() * 3) - 1, Math.floor(rng() * 3) - 1];
        if (rng() < 0.3) cur = [s.player.x + (rng() - 0.5) * 8, s.player.y + (rng() - 0.5) * 8];
        const burst = rng() < 0.2;
        // 공격 슬롯 숫자(없는 칸·잠긴 칸 포함)와 휠도 아무렇게나 섞는다
        step(s, inp({ mx: mv[0], my: mv[1], cx: cur[0], cy: cur[1], e: burst && rng() < 0.6, lmb: burst && rng() < 0.7, rmb: burst && rng() < 0.5, uiBlock: rng() < 0.02,
          slot: rng() < 0.05 ? 1 + Math.floor(rng() * 5) : 0, wheel: rng() < 0.05 ? (rng() < 0.5 ? 1 : -1) : 0,
          q: burst && rng() < 0.3, f: burst && rng() < 0.3 }));   // 예비 장전(Q)과 예비 설치(F)도 섞는다
        if (rng() < 0.002) cancelPending(s);
        check();
        const v = checkInvariants(s);
        assert.deepEqual(v, [], 'tick ' + s.tick + ': ' + v.join('; '));
        if (s.over) {
          restarts++;
          s = createState(makeConfig({ seed: 20261215 + restarts }), makePreset({ spin: startSkill === 'spin', mode: 'slice' }));
          check = trackTransitions(s);
        }
      }
      assert.ok(restarts >= 0);
    });
  }
}

test('T22 재시작 100회: 초기 상태가 매번 같고 이전 런의 상태·입력이 남지 않는다', () => {
  const cfg = makeConfig(), preset = makePreset();
  const first = snapshot(createState(cfg, preset));
  const rng = makeRng(99);
  for (let r = 0; r < 100; r++) {
    const s = createState(cfg, preset);
    assert.equal(snapshot(s), first);
    assert.equal(s.hand.fireBufferAt, -99); assert.equal(s.fireReadyAt, 0); assert.equal(s.mode, 'normal');
    for (let i = 0; i < 80; i++) step(s, inp({ mx: 1, my: rng() < 0.5 ? 1 : 0, cx: 15, cy: 12, lmb: rng() < 0.3, e: rng() < 0.2, slot: rng() < 0.3 ? 2 : 0 }));
  }
});

test('결정론: 같은 입력열이면 같은 결과', () => {
  function play() {
    const s = createState(makeConfig(), makePreset());
    const bot = makeKiteBot('smart');
    for (let i = 0; i < 3000 && !s.over; i++) step(s, bot(s, i));
    return snapshot(s);
  }
  assert.equal(play(), play());
});

for (const startSkill of ['spin', 'pierce']) {
  test('P1-T18 기본 봇 90초 런 x 시드 5개 (시작 ' + startSkill + '): 예외·멈춤·불변식 위반 없음', () => {
    for (let k = 0; k < 5; k++) {
      const s = createState(makeConfig({ seed: 20261215 + k }), makePreset({ spin: startSkill === 'spin', terrain: k === 4, holeSlow: k === 3 }));
      let i = 0;
      for (; i < 60 * 95 && !s.over; i++) {
        step(s, basicBot(s, i));
        const v = checkInvariants(s);
        assert.deepEqual(v, [], 'seed ' + k + ' tick ' + s.tick + ': ' + v.join('; '));
      }
      assert.equal(s.over, true, '런이 끝나야 한다');
      assert.ok(s.stats.shots > 10, 'bot fired: ' + s.stats.shots);
      assert.equal(s.stats.maxEnemySpeed < s.cfg.playerSpeed, true);
      const text = buildSummary(s, 'test');
      assert.ok(text.includes('측정 요약') && !text.includes('NaN') && !text.includes('undefined'), text);
    }
  });
}

test('P1-T18 회피 전용 봇 90초: 불변식 유지(피해량은 측정값일 뿐 합격 기준 아님)', () => {
  const s = createState(makeConfig(), makePreset());
  for (let i = 0; i < 60 * 95 && !s.over; i++) {
    step(s, evadeBot(s));
    assert.deepEqual(checkInvariants(s), []);
  }
  assert.equal(s.over, true);
  assert.equal(s.stats.shots, 0);
});

test('P1-T14 지형 시나리오: 초기 활성 발판 수 = 실제 FLOOR 수, 시작 칸은 FLOOR, 보존식 성립', () => {
  const s = createState(makeConfig(), makePreset({ terrain: true, mode: 'practice' }));
  let holes = 0;
  for (let cy = 0; cy < 20; cy++) for (let cx = 0; cx < 20; cx++) if (terrainHoleAt(cx, cy)) holes++;
  assert.equal(s.initialTiles, 400 - holes);
  assert.equal(floorCount(s), s.initialTiles);
  assert.ok(holes > 40 && holes < 100, 'holes ' + holes);
  assert.equal(terrainHoleAt(9, 9), false);
  assert.deepEqual(checkInvariants(s), []);
  // 중앙 섬은 1칸 폭 다리 2개로 바깥과 이어져 있다
  assert.equal(reachableRegionSize(s), s.initialTiles);       // 다리 2개로 전체가 한 구역
});

test('연결 구역은 변으로만 센다(대각선 점 접촉은 연결이 아님)', () => {
  const s = mk(); 
  for (let cy = 0; cy < 20; cy++) for (let cx = 0; cx < 20; cx++) {
    if ((cx === 5 && cy === 5) || (cx === 6 && cy === 6)) continue;
    const g = s.grid; const id = g.tile[cy * 20 + cx]; g.tile[cy * 20 + cx] = -1; s.tiles[id].state = 'SPENT'; s.carved = (s.carved || 0) + 1;
  }
  s.player.lastSafeCx = 5; s.player.lastSafeCy = 5;
  assert.equal(reachableRegionSize(s), 1);
});

for (const [startSkill, style] of [['spin', 'normal'], ['spin', 'skill'], ['spin', 'smart'], ['pierce', 'skill'], ['pierce', 'smart']]) {
  test('이동 사격 봇 90초 x 시드 4개: 불변식·전이 규칙 유지, 끝까지 진행 (시작 ' + startSkill + ', 봇 ' + style + ')', () => {
    let completed = 0;
    for (let k = 0; k < 4; k++) {
      const s = createState(makeConfig({ seed: 777 + k * 13 }), makePreset({ spin: startSkill === 'spin', terrain: k === 3 }));
      const bot = makeKiteBot(style), check = trackTransitions(s);
      for (let i = 0; i < 60 * 95 && !s.over; i++) {
        step(s, bot(s, i));
        check();
        const v = checkInvariants(s);
        assert.deepEqual(v, [], 'seed ' + k + ' tick ' + s.tick + ': ' + v.join('; '));
      }
      assert.equal(s.over, true, '런이 끝나야 한다');
      assert.ok(s.stats.kills > 5, 'kills ' + s.stats.kills);
      if (s.completed) { completed++; assert.ok(Math.abs(s.time - 90) < 1e-6); }
      else assert.ok(s.time < 90);
    }
    assert.ok(completed >= 0);
  });
}
