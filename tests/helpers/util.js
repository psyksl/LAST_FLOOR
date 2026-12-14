import { makeConfig, makePreset } from '../../src/config.js';
import { createState } from '../../src/sim/state.js';
import { step } from '../../src/sim/step.js';
import { checkInvariants } from '../../src/sim/metrics.js';
import { HOLE } from '../../src/sim/grid.js';
import assert from 'node:assert/strict';

export function mk(preset, cfg) {
  return createState(makeConfig(cfg), makePreset(Object.assign({ mode: 'practice' }, preset || {})));
}
export function inp(o) {
  return Object.assign({ mx: 0, my: 0, cx: NaN, cy: NaN, e: false, lmb: false, rmb: false, uiBlock: false }, o || {});
}
// n틱 진행. 매 틱 불변식을 검사한다.
export function run(state, n, input) {
  const all = [];
  for (let i = 0; i < n; i++) {
    const ev = step(state, typeof input === 'function' ? input(state, i) : inp(input));
    for (const e of ev) all.push(Object.assign({ tick: state.tick }, e));
    const v = checkInvariants(state);
    assert.deepEqual(v, [], 'invariant violated at tick ' + state.tick + ': ' + v.join('; '));
  }
  return all;
}
// 시험용: 특정 칸을 처음부터 구멍이었던 것처럼 만든다(발판은 SPENT로 집계해 보존식 유지).
export function carve(state, cx, cy) {
  const g = state.grid, i = cy * g.w + cx, id = g.tile[i];
  if (id === HOLE) return;
  g.tile[i] = HOLE; g.holeSince[i] = -1;
  state.tiles[id].state = 'SPENT';
}
export function place(state, x, y) {
  const p = state.player;
  p.x = x; p.y = y; p.px = x; p.py = y; p.vx = 0; p.vy = 0;
  p.lastSafeCx = Math.floor(x); p.lastSafeCy = Math.floor(y);
}
export function addEnemy(state, x, y) {
  const e = { id: state.nextEnemyId++, x, y, px: x, py: y, hp: state.cfg.enemyHp, entered: true, dead: false, hitAt: -99, bornAt: state.time, door: 0 };
  state.enemies.push(e);
  return e;
}
export function types(events) { return events.map((e) => e.type); }
export const TICK = 1 / 60;
