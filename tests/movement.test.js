import test from 'node:test';
import assert from 'node:assert/strict';
import { mk, run, place, TICK } from './helpers/util.js';
import { makeLoop, consumeFrame } from '../src/loop.js';
import { step } from '../src/sim/step.js';

test('P1-02 대각선 이동은 정규화되어 직선과 같은 속력이다', () => {
  const a = mk(), b = mk();
  place(a, 5.5, 5.5); place(b, 5.5, 5.5);
  run(a, 60, { mx: 1, my: 0 });
  run(b, 60, { mx: 1, my: 1 });
  const da = Math.hypot(a.player.x - 5.5, a.player.y - 5.5);
  const db = Math.hypot(b.player.x - 5.5, b.player.y - 5.5);
  assert.ok(Math.abs(da - db) < 1e-6, da + ' vs ' + db);
  assert.ok(a.stats.maxPlayerSpeed <= 4.5 + 1e-9);
  assert.ok(b.stats.maxPlayerSpeed <= 4.5 + 1e-9);
  assert.ok(da > 4.5 * (1 - 0.04) - 0.2 && da <= 4.5);
});

test('N-11 가속·감속은 0.04초 안에 끝난다', () => {
  const s = mk(); place(s, 5.5, 5.5);
  run(s, 3, { mx: 1 });
  assert.ok(Math.abs(s.player.vx - 4.5) < 1e-9, 'vx ' + s.player.vx);
  run(s, 3, {});
  assert.equal(s.player.vx, 0);
});

test('방향 전환 중에도 속력이 상한을 넘지 않는다', () => {
  const s = mk(); place(s, 10.5, 10.5);
  const dirs = [[1, 0], [-1, 1], [0, -1], [1, 1], [-1, -1], [0, 1]];
  run(s, 600, (st, i) => ({ mx: dirs[(i >> 2) % dirs.length][0], my: dirs[(i >> 2) % dirs.length][1], cx: 12, cy: 12, e: false, lmb: false, rmb: false }));
  assert.ok(s.stats.maxPlayerSpeed <= 4.5 + 1e-9, String(s.stats.maxPlayerSpeed));
});

test('외곽 벽에서 멈추고 벽을 따라 미끄러진다', () => {
  const s = mk(); place(s, 18.5, 10.5);
  run(s, 120, { mx: 1, my: 1 });
  assert.ok(Math.abs(s.player.x - (20 - 0.3)) < 1e-9);
  assert.ok(s.player.y > 12, 'y ' + s.player.y);
});

test('P1-T12 렌더 주기 30/60/144Hz에서 같은 시간에 같은 틱 수(±1)와 같은 이동 거리', () => {
  const results = [];
  for (const hz of [30, 60, 144]) {
    const s = mk(); place(s, 3.5, 3.5);
    const loop = makeLoop(60);
    let ticks = 0;
    const frames = Math.round(2 * hz);
    for (let f = 0; f < frames; f++) {
      const n = consumeFrame(loop, 1 / hz);
      for (let k = 0; k < n; k++) { step(s, { mx: 1, my: 0, cx: 10, cy: 3.5 }); ticks++; }
    }
    results.push({ hz, ticks, x: s.player.x });
  }
  for (const r of results) {
    assert.ok(Math.abs(r.ticks - 120) <= 1, JSON.stringify(results));
    assert.ok(Math.abs(r.x - results[1].x) <= 4.5 * TICK + 1e-9, JSON.stringify(results));
  }
});
