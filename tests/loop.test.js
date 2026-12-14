import test from 'node:test';
import assert from 'node:assert/strict';
import { makeLoop, consumeFrame, loopAlpha } from '../src/loop.js';

test('고정 간격 루프: 주사율이 달라도 같은 시간 동안 같은 틱 수가 진행된다', () => {
  for (const fps of [30, 50, 60, 75, 120, 144, 165, 240]) {
    const loop = makeLoop(60);
    let ticks = 0;
    const frames = fps * 10;
    for (let i = 0; i < frames; i++) ticks += consumeFrame(loop, 1 / fps);
    assert.ok(Math.abs(ticks - 600) <= 1, fps + 'fps: ' + ticks + ' ticks in 10s');
    const a = loopAlpha(loop);
    assert.ok(a >= 0 && a <= 1);
  }
});

test('고정 간격 루프: 긴 멈춤 뒤에도 한 프레임에 8틱을 넘지 않고, 밀린 시간은 버린다', () => {
  const loop = makeLoop(60);
  assert.equal(consumeFrame(loop, 5), 8);          // 5초 멈춤 → 최대 8틱
  assert.ok(loop.acc <= loop.dt + 1e-9);
  assert.ok(consumeFrame(loop, 1 / 60) <= 2);
  assert.equal(consumeFrame(loop, -1), 0);          // 음수 시간은 무시
  assert.equal(consumeFrame(loop, 0), 0);
});
