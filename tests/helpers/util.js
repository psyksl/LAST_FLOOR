import { makeConfig, makePreset } from '../../src/config.js';
import { createState } from '../../src/sim/state.js';
import { step, makeEnemy } from '../../src/sim/step.js';
import { checkInvariants } from '../../src/sim/metrics.js';
import { HOLE } from '../../src/sim/grid.js';
import assert from 'node:assert/strict';

export function mk(preset, cfg) {
  return createState(makeConfig(cfg), makePreset(Object.assign({ mode: 'practice' }, preset || {})));
}
export function inp(o) {
  return Object.assign({ mx: 0, my: 0, cx: NaN, cy: NaN, e: false, lmb: false, rmb: false, uiBlock: false, slot: 0, wheel: 0 }, o || {});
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
  state.carved = (state.carved || 0) + 1;   // 던져서 끝난 발판이 아니다(파편 장부 검사에서 구분)
}
export function place(state, x, y) {
  const p = state.player;
  p.x = x; p.y = y; p.px = x; p.py = y; p.vx = 0; p.vy = 0;
  p.lastSafeCx = Math.floor(x); p.lastSafeCy = Math.floor(y);
}
export function addEnemy(state, x, y, type) {
  const e = makeEnemy(state, type || 'normal', x, y, 0, true);
  state.enemies.push(e);
  return e;
}
export function types(events) { return events.map((e) => e.type); }
export const TICK = 1 / 60;
// 시험용: 먼 구석의 발판 하나를 바로 손에 쥐여 준다(보존식 유지). 채취 절차를 거치지 않는다.
export function give(state) {
  const g = state.grid;
  for (let i = g.tile.length - 1; i >= 0; i--) {
    const id = g.tile[i];
    if (id === HOLE) continue;
    g.tile[i] = HOLE; g.holeSince[i] = -1;
    const t = state.tiles[id];
    t.state = 'HELD'; t.lastTick = state.tick - 1;
    Object.assign(state.hand, { state: 'held', tileId: id, cx: t.cx, cy: t.cy, auto: false, fireBufferAt: -99 });
    return id;
  }
  throw new Error('no floor tile left');
}
// 시험용: 발판을 쥐여 주고, 대기 시간을 무시하고 (tx, ty) 방향으로 한 발 쏜 뒤 끝날 때까지 진행한다. 사건 목록을 돌려준다.
export function shoot(state, tx, ty, slot) {
  give(state);
  state.fireReadyAt = 0;
  let ev = run(state, 1, { cx: tx, cy: ty, lmb: true, slot: slot || 0 });
  for (let i = 0; i < 90 && state.projectiles.length > 0; i++) ev = ev.concat(run(state, 1, { cx: tx, cy: ty }));
  return ev;
}
export function still(state) { for (const e of state.enemies) e.speed = 0; }
