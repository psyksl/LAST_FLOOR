// P2-B 파편과 예비 발판 (P2_PLAN 5장, 시험 T-B01~T-B04, 점검 항목 Q-A1·Q-B1~Q-B6).
// run()은 매 틱 불변식(발판 장부, 파편 장부 포함)을 검사한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mk, run, place, carve, types, addEnemy, give, shoot, still } from './helpers/util.js';
import { HOLE, isFloor } from '../src/sim/grid.js';
import { step } from '../src/sim/step.js';
import { buildSummary, reachableRegionSize, groundShards, floorCount, checkInvariants } from '../src/sim/metrics.js';
import { makeRng } from '../src/sim/rng.js';

const pile = (s, cx, cy) => s.piles[cy * s.grid.w + cx];
const piles = (s) => { const out = []; for (let i = 0; i < s.piles.length; i++) if (s.piles[i]) out.push([i % s.grid.w, Math.floor(i / s.grid.w), s.piles[i]]); return out; };
function hold(s, cx, cy) { run(s, 1, { cx: cx + 0.5, cy: cy + 0.5, e: true }); run(s, 12, {}); }
// 시험용: 먼 구석의 발판 하나가 던져져 끝난 것으로 치고, 그 파편 9개를 지정한 칸들에 놓는다(나머지는 맵 밖 손실). 두 장부가 그대로 맞는다.
function dropTile(s, list) {
  const g = s.grid, sh = s.stats.shards;
  let id = -1;
  for (let i = g.tile.length - 1; i >= 0 && id < 0; i--) if (g.tile[i] !== HOLE) { id = g.tile[i]; g.tile[i] = HOLE; g.holeSince[i] = -1; }
  s.tiles[id].state = 'SPENT'; sh.broken++; sh.made += 9;
  let used = 0;
  for (const [cx, cy, n] of list) { assert.ok(isFloor(g, cx, cy)); s.piles[cy * g.w + cx] += n; used += n; }
  assert.ok(used <= 9); sh.lostOut += 9 - used;
}
// 시험용: 먼 구석의 발판 n장을 예비 발판으로 옮긴다(새로 만들지 않는다).
function stock(s, n) {
  const g = s.grid;
  for (let i = g.tile.length - 1; i >= 0 && n > 0; i--) {
    const id = g.tile[i];
    if (id === HOLE) continue;
    g.tile[i] = HOLE; g.holeSince[i] = -1; s.tiles[id].state = 'RESERVE'; s.tiles[id].cx = -1; s.tiles[id].cy = -1; s.reserve.push(id); n--;
  }
}

// ---------- T-B01 파편 생성 ----------
test('T-B01 일반 명중: 발판은 맞은 자리에서 한 번 깨져 파편 9개(3개씩 세 묶음: 끝난 지점과 수직 ±0.45칸)를 남긴다', () => {
  const s = mk(); place(s, 5.5, 5.9);
  addEnemy(s, 9.5, 5.9, 'heavy'); still(s);
  const ev = shoot(s, 12, 5.9), br = ev.filter((e) => e.type === 'break');
  assert.equal(br.length, 1); assert.equal(br[0].hit, true); assert.equal(br[0].mode, 'normal');
  const hit = ev.find((e) => e.type === 'hit');
  assert.equal(br[0].tick, hit.tick, '맞은 틱에 깨진다');
  assert.deepEqual(br[0].spots.map((q) => q.n), [3, 3, 3]);
  assert.ok(Math.abs(br[0].spots[0].x - br[0].x) < 1e-9 && Math.abs(br[0].spots[0].y - 5.9) < 1e-9);
  assert.ok(Math.abs(br[0].spots[1].y - 5.45) < 1e-9 && Math.abs(br[0].spots[2].y - 6.35) < 1e-9, '진행 방향의 수직으로 ±0.45');
  const cx = Math.floor(br[0].x);
  assert.deepEqual(piles(s), [[cx, 5, 6], [cx, 6, 3]]);
  assert.equal(s.stats.shards.made, 9); assert.equal(s.stats.shards.broken, 1); assert.equal(groundShards(s), 9);
  assert.equal(s.tiles.filter((t) => t.state === 'SPENT').length, 1);
});

test('T-B01 빗나간 일반 발판: 사거리 끝(9칸)에서 한 번 깨진다. 더미는 시간이 지나도 사라지지 않는다', () => {
  const s = mk(); place(s, 3.5, 5.5);
  const ev = shoot(s, 15, 5.5), br = ev.filter((e) => e.type === 'break');
  assert.equal(br.length, 1); assert.equal(br[0].hit, false);
  assert.ok(Math.abs(br[0].x - 12.5) < 1e-6);
  assert.deepEqual(piles(s), [[12, 5, 9]]);
  run(s, 1200, {});
  assert.deepEqual(piles(s), [[12, 5, 9]]);
});

test('T-B01 일반 투척이 맵 밖에서 끝나면 파편 9개가 모두 "맵 밖" 손실로 기록된다(V5-21). 비스듬히 나가면 맵 안쪽에 걸친 묶음만 남는다', () => {
  const s = mk(); place(s, 16.5, 5.5);
  const br = shoot(s, 25, 5.5).filter((e) => e.type === 'break');
  assert.equal(br.length, 1); assert.ok(br[0].x > 20);
  assert.deepEqual(br[0].spots.map((q) => q.fate), ['out', 'out', 'out']);
  assert.equal(s.stats.shards.lostOut, 9); assert.equal(groundShards(s), 0); assert.deepEqual(piles(s), []);
  // 45도로 벽을 넘는 경우: 끝난 지점과 한쪽 묶음은 밖, 안쪽으로 치우친 묶음은 바닥에 남는다
  const t = mk(); place(t, 17.5, 5.5);
  const b2 = shoot(t, 27.5, 15.5).filter((e) => e.type === 'break')[0];
  assert.deepEqual(b2.spots.map((q) => q.fate).sort(), ['out', 'out', 'pile']);
  assert.equal(t.stats.shards.lostOut, 6); assert.equal(groundShards(t), 3);
});

test('T-B01 구멍 위에 떨어진 묶음은 "구멍" 손실이고, 같은 칸에 떨어진 파편은 한 더미로 합쳐진다', () => {
  const s = mk(); place(s, 3.5, 5.9);
  carve(s, 12, 6);
  shoot(s, 15, 5.9);
  assert.equal(s.stats.shards.lostHole, 3); assert.deepEqual(piles(s), [[12, 5, 6]]);
  shoot(s, 15, 5.9);
  assert.equal(s.stats.shards.lostHole, 6); assert.deepEqual(piles(s), [[12, 5, 12]]);
  assert.equal(s.stats.shards.made, 18); assert.equal(s.stats.shards.broken, 2);
});

test('T-B01 관통: 적을 지나갈 때는 깨지지 않고(명중 사건만), 비행이 끝난 자리에서 한 번만 깨진다', () => {
  const s = mk(); place(s, 3.5, 5.5);
  addEnemy(s, 6.5, 5.5, 'heavy'); addEnemy(s, 8.5, 5.5, 'heavy'); still(s);
  const ev = shoot(s, 15, 5.5, 4);
  const hits = ev.filter((e) => e.type === 'hit'), br = ev.filter((e) => e.type === 'break');
  assert.equal(hits.length, 2); assert.equal(br.length, 1);
  assert.ok(br[0].tick > hits[1].tick, '두 번째 적을 지난 뒤에 깨진다');
  assert.ok(Math.abs(br[0].x - 13.5) < 1e-6, '사거리 10칸 끝 ' + br[0].x);
  assert.equal(br[0].mode, 'pierce'); assert.equal(br[0].hit, true);
  assert.equal(s.stats.shards.made, 9); assert.deepEqual(piles(s), [[13, 5, 9]]);
});

test('T-B01 관통이 네 번째 적에서 끝나면 그 자리에서 깨진다', () => {
  const s = mk(); place(s, 3.5, 5.5);
  for (const x of [5.5, 7, 8.5, 10]) addEnemy(s, x, 5.5, 'heavy');
  still(s);
  const ev = shoot(s, 15, 5.5, 4), br = ev.filter((e) => e.type === 'break');
  assert.equal(ev.filter((e) => e.type === 'hit').length, 4); assert.equal(br.length, 1);
  assert.ok(br[0].x < 10 && br[0].x > 9, '네 번째 적 앞 ' + br[0].x);
  assert.equal(groundShards(s), 9);
});

test('T-B01 더미가 있는 칸을 채취하면 그 더미는 사라지고(채취 손실) 위치가 기록된다. 장부는 그대로 맞는다', () => {
  const s = mk(); place(s, 5.5, 5.5);
  dropTile(s, [[7, 5, 9]]);
  run(s, 1, { cx: 7.5, cy: 5.5 });
  assert.equal(pile(s, 7, 5), 9, '사거리 2.0칸의 더미는 흡수 반경(1.25) 밖이라 그대로');
  const ev = run(s, 1, { cx: 7.5, cy: 5.5, e: true }).concat(run(s, 12, {}));
  assert.ok(types(ev).includes('pileLost'));
  assert.equal(pile(s, 7, 5), 0); assert.equal(s.stats.shards.lostHarvest, 9);
  assert.deepEqual(s.stats.shards.harvestLossCells, [{ cx: 7, cy: 5, n: 9 }]);
  assert.equal(s.hand.state, 'held');
  assert.ok(buildSummary(s, 'x').includes('채취 손실 9 위치 (7,5)'));
});

test('T-B01 결과 요약: 생성·착지 손실·수집·미회수와 두 가지 회수율이 실제 값과 같다', () => {
  const s = mk(); place(s, 3.5, 5.9);
  carve(s, 12, 6);
  shoot(s, 15, 5.9);                 // 6개는 (12,5), 3개는 구멍
  place(s, 12.5, 4.5); run(s, 2, {}); // 가까이 가서 6개를 줍는다
  assert.equal(s.wallet, 6);
  const txt = buildSummary(s, 'x');
  assert.ok(txt.includes('파편: 생성 9 (끝난 발판 1장) / 착지 손실 3 (구멍 3, 맵 밖 0)'), txt);
  assert.ok(txt.includes('수집 6 / 미회수(바닥) 0'), txt);
  assert.ok(txt.includes('회수율: 전체 67% · 바닥에 떨어진 것 중 100% / 지갑 6/27'), txt);
  assert.ok(txt.includes('공격 일반(1) + 관통(4)') && !txt.includes('회전'), '요약에 회전이 나오지 않는다');
});

// ---------- T-B02 흡수와 제작 ----------
test('T-B02 흡수 반경: 플레이어 중심에서 더미 칸 중심까지 1.25칸 이하면 그 틱에 줍는다. 1.26칸이면 줍지 않는다', () => {
  const s = mk(); place(s, 5.24, 5.5);
  dropTile(s, [[6, 5, 9]]);
  run(s, 3, {});
  assert.equal(s.wallet, 0); assert.equal(pile(s, 6, 5), 9);
  place(s, 5.25, 5.5);
  const ev = run(s, 1, {});
  assert.equal(s.wallet, 9); assert.equal(pile(s, 6, 5), 0);
  assert.deepEqual(ev.filter((e) => e.type === 'absorb').map((e) => [e.cx, e.cy, e.n]), [[6, 5, 9]]);
});

test('T-B02 지갑 26개에서는 만들어지지 않고, 27개가 되는 틱에 예비 발판 1장이 생긴다. 손에는 자동으로 들리지 않는다', () => {
  const s = mk(); place(s, 5.5, 5.5);
  dropTile(s, [[5, 5, 9]]); dropTile(s, [[5, 5, 9]]); dropTile(s, [[5, 5, 8], [9, 5, 1]]);
  let ev = run(s, 2, {});
  assert.equal(s.wallet, 26); assert.equal(s.reserve.length, 0); assert.ok(!types(ev).includes('craft'));
  place(s, 8.5, 5.5);
  ev = run(s, 1, {});
  assert.ok(types(ev).includes('craft'));
  assert.equal(s.wallet, 0); assert.equal(s.reserve.length, 1); assert.equal(s.stats.shards.crafted, 1); assert.equal(s.stats.shards.craftSpent, 27);
  assert.equal(s.hand.state, 'empty');
  assert.equal(s.tiles.length, 401); assert.equal(s.tiles[400].state, 'RESERVE');
  assert.ok(s.stats.shards.firstCraftAt > 0);
});

test('T-B02 한 틱에 한 장만 만든다: 54개를 한꺼번에 주워도 두 틱에 걸쳐 2장', () => {
  const s = mk(); place(s, 5.5, 5.5);
  for (let k = 0; k < 6; k++) dropTile(s, [[5 + (k % 2), 5, 9]]);
  run(s, 1, {});
  assert.equal(s.wallet, 27); assert.equal(s.reserve.length, 1);
  run(s, 1, {});
  assert.equal(s.wallet, 0); assert.equal(s.reserve.length, 2);
});

test('T-B02 예비 3장이면 지갑은 26개에서 멈춘다: 더미는 일부만 줍고 버리는 것은 없다. 막힌 더미는 한 번씩만 센다(횟수와 파편 수 따로). 자리가 나면 다시 줍는다', () => {
  const s = mk(); place(s, 5.5, 5.5);
  stock(s, 3);
  for (const c of [[5, 5], [6, 5], [5, 6], [4, 5]]) dropTile(s, [[c[0], c[1], 9]]);
  let ev = run(s, 1, {});
  assert.equal(s.wallet, 26); assert.equal(s.reserve.length, 3);
  assert.equal(groundShards(s), 10, '36개 중 26개만 줍는다');
  // 가까운 순서(같으면 행·열): (5,5) 9, (4,5) 9, (6,5) 8개 → (6,5)에 1개, (5,6)에 9개가 남는다
  assert.deepEqual(piles(s), [[6, 5, 1], [5, 6, 9]]);
  assert.equal(s.stats.shards.capBlocks, 2); assert.equal(s.stats.shards.capBlockedShards, 10);
  assert.equal(ev.filter((e) => e.type === 'capBlocked').length, 2);
  ev = run(s, 120, {});
  assert.equal(s.stats.shards.capBlocks, 2, '같은 더미를 매 틱 다시 세지 않는다');
  assert.ok(!types(ev).includes('craft') && !types(ev).includes('absorb'));
  assert.ok(buildSummary(s, 'x').includes('상한 막힘: 2회 · 막힌 파편 10개'));
  // Q로 한 장을 손에 들면 자리가 나서 남은 것을 줍고, 27개가 되어 다시 3장이 된다
  ev = run(s, 1, { q: true });
  assert.equal(s.hand.state, 'held');
  assert.equal(groundShards(s), 0); assert.equal(s.reserve.length, 3); assert.equal(s.wallet, 9);
  assert.equal(s.stats.shards.crafted, 1);
});

test('T-B02 추락 유예 중(발밑이 구멍)과 추락 중에는 줍지 않는다. 구멍 건너편 더미는 반경 안이면 줍는다', () => {
  const s = mk(); place(s, 5.9, 5.9);
  carve(s, 6, 5); carve(s, 5, 6);
  dropTile(s, [[6, 6, 9]]);
  run(s, 1, {});
  assert.equal(s.wallet, 9, '변으로 이어지지 않은 대각선 칸의 더미도 반경 안이면 줍는다');
  // 발밑이 구멍: 유예 시간 동안에도, 떨어지는 동안에도 줍지 않는다
  const t = mk(); place(t, 5.5, 5.5);
  dropTile(t, [[6, 5, 9]]);
  place(t, 4.5, 5.5); carve(t, 5, 5);
  place(t, 5.5, 5.5);
  let fell = false;
  for (let i = 0; i < 40 && !fell; i++) { const ev = run(t, 1, {}); if (types(ev).includes('fall')) fell = true; assert.equal(t.wallet, 0, 'tick ' + i); }
  assert.ok(fell);
  assert.equal(pile(t, 6, 5), 9);
});

// ---------- T-B03 Q와 F ----------
test('T-B03 Q: 예비가 없으면 안내만 뜨고 아무것도 바뀌지 않는다. 들고 있거나 채취 중이어도 마찬가지다', () => {
  const s = mk(); place(s, 5.5, 5.5);
  let ev = run(s, 1, { q: true });
  assert.deepEqual(ev.filter((e) => e.type === 'hint').map((e) => e.reason), ['load_noReserve']);
  assert.deepEqual(s.stats.shards.loadFails, { noReserve: 1 });
  stock(s, 2);
  ev = run(s, 1, { cx: 6.5, cy: 5.5, e: true }).concat(run(s, 1, { q: true }));
  assert.equal(s.hand.state, 'harvesting');
  assert.ok(ev.some((e) => e.type === 'hint' && e.reason === 'load_harvesting'));
  run(s, 12, {});
  ev = run(s, 1, { q: true });
  assert.ok(ev.some((e) => e.type === 'hint' && e.reason === 'alreadyHeld'));
  assert.equal(s.reserve.length, 2); assert.equal(s.stats.shards.loads, 0);
  assert.deepEqual(s.stats.shards.loadFails, { noReserve: 1, harvesting: 1, alreadyHeld: 1 });
});

test('T-B03 Q로 든 틱에는 쏘지 못하고, 같은 틱의 좌클릭은 선입력으로 남아 다음 틱에 나간다. 그 발판도 깨져 파편 9개를 남긴다', () => {
  const s = mk(); place(s, 5.5, 5.5);
  stock(s, 1);
  const id = s.reserve[0];
  let ev = run(s, 1, { cx: 12, cy: 5.5, q: true, lmb: true });
  assert.ok(types(ev).includes('reserveLoad') && !types(ev).includes('fire'));
  assert.equal(s.hand.state, 'held'); assert.equal(s.hand.tileId, id); assert.equal(s.reserve.length, 0);
  ev = run(s, 1, { cx: 12, cy: 5.5 });
  assert.ok(types(ev).includes('fire'));
  ev = run(s, 60, { cx: 12, cy: 5.5 });
  assert.equal(ev.filter((e) => e.type === 'break').length, 1);
  assert.equal(s.stats.shards.usedFire, 1); assert.equal(s.stats.shards.loads, 1); assert.equal(s.stats.shards.made, 9);
  assert.equal(s.tiles[id].state, 'SPENT');
});

test('T-B03 Q로 들어도 발사 대기 시간은 그대로다', () => {
  const s = mk(); place(s, 5.5, 5.5);
  stock(s, 1); give(s); s.fireReadyAt = 0;
  run(s, 1, { cx: 12, cy: 5.5, lmb: true });
  const ready = s.fireReadyAt;
  assert.ok(ready > s.time + 0.1);
  run(s, 1, { cx: 12, cy: 5.5, q: true });
  let fired = -1;
  for (let i = 0; i < 60 && fired < 0; i++) { const ev = run(s, 1, { cx: 12, cy: 5.5, lmb: true }); if (types(ev).includes('fire')) fired = s.time; }
  assert.ok(fired >= ready - 1e-9, fired + ' >= ' + ready);
});

test('T-B03 Q와 같은 틱의 우클릭·E(Q-A1): 우클릭은 Q보다 먼저 처리되어 "들고 있는 발판 없음", E는 "이미 들고 있음". 어느 쪽도 자원을 바꾸지 않는다', () => {
  const s = mk(); place(s, 5.5, 5.5);
  carve(s, 6, 5); stock(s, 1);
  const floor0 = floorCount(s);
  const ev = run(s, 1, { cx: 6.5, cy: 5.5, q: true, rmb: true, e: true });
  const hints = ev.filter((e) => e.type === 'hint').map((e) => e.reason);
  assert.deepEqual(hints, ['nothingHeld', 'alreadyHeld']);
  assert.equal(s.hand.state, 'held'); assert.equal(floorCount(s), floor0); assert.equal(s.reserve.length, 0);
  // 다음 틱의 우클릭은 평소처럼 설치된다
  run(s, 1, { cx: 6.5, cy: 5.5, rmb: true });
  assert.equal(floorCount(s), floor0 + 1); assert.equal(s.hand.state, 'empty'); assert.equal(s.stats.shards.usedPlace, 1);
});

test('T-B03 F: 사거리 안의, 바닥과 변이 닿은 구멍에 예비 1장을 바로 놓는다. 손에 든 발판은 그대로다', () => {
  const s = mk(); place(s, 5.5, 5.5);
  carve(s, 6, 5); carve(s, 7, 5); stock(s, 2);
  const [a, b] = s.reserve;
  let ev = run(s, 1, { cx: 6.5, cy: 5.5, f: true });
  assert.deepEqual(ev.filter((e) => e.type === 'place').map((e) => [e.cx, e.cy, e.reserve]), [[6, 5, true]]);
  assert.equal(s.tiles[a].state, 'FLOOR'); assert.equal(s.grid.tile[5 * 20 + 6], a); assert.equal(s.hand.state, 'empty');
  give(s);
  const heldId = s.hand.tileId;
  ev = run(s, 1, { cx: 7.5, cy: 5.5, f: true });
  assert.equal(s.tiles[b].state, 'FLOOR'); assert.equal(s.hand.state, 'held'); assert.equal(s.hand.tileId, heldId);
  assert.equal(s.stats.shards.fPlaces, 2); assert.equal(s.stats.shards.usedPlace, 2); assert.equal(s.reserve.length, 0);
});

test('T-B03 F 실패는 예비를 쓰지 않는다: 바닥 칸, 사거리 밖, 바닥과 닿지 않은 구멍, 맵 밖, 예비 없음', () => {
  const s = mk(); place(s, 5.5, 5.5);
  carve(s, 9, 5);
  for (const c of [[10, 10], [11, 10], [12, 10], [10, 11], [11, 11], [12, 11], [10, 12], [11, 12], [12, 12]]) carve(s, c[0], c[1]);
  stock(s, 1);
  const tryF = (x, y) => run(s, 1, { cx: x, cy: y, f: true }).filter((e) => e.type === 'placeFail').map((e) => e.reason + (e.reserve ? '' : '?'));
  assert.deepEqual(tryF(6.5, 5.5), ['notHole']);
  assert.deepEqual(tryF(9.5, 5.5), ['range']);
  assert.deepEqual(tryF(-1, 5.5), ['bounds']);
  place(s, 9.9, 11.5);
  assert.deepEqual(tryF(11.5, 11.5), ['noAdjacent']);
  assert.equal(s.reserve.length, 1); assert.equal(s.stats.shards.fPlaces, 0);
  assert.deepEqual(s.stats.shards.fPlaceFails, { notHole: 1, range: 1, bounds: 1, noAdjacent: 1 });
  run(s, 1, { q: true });
  assert.deepEqual(tryF(10.5, 10.5), ['noReserve']);
});

test('T-B03 F와 우클릭을 같은 틱에 누르면 우클릭(손의 발판) 설치만 처리한다', () => {
  const s = mk(); place(s, 5.5, 5.5);
  carve(s, 6, 5); stock(s, 1); give(s);
  const held = s.hand.tileId;
  run(s, 1, { cx: 6.5, cy: 5.5, f: true, rmb: true });
  assert.equal(s.grid.tile[5 * 20 + 6], held); assert.equal(s.hand.state, 'empty');
  assert.equal(s.reserve.length, 1); assert.equal(s.stats.shards.fPlaces, 0); assert.equal(s.stats.shards.usedPlace, 0);
});

test('T-B03 설치 미리보기와 F의 실제 결과가 같다: 예비가 있으면 빈손이어도 미리보기가 뜨고, 뜬 칸(가능)에서만 F가 성공한다', () => {
  const rng = makeRng(77);
  let okN = 0, failN = 0;
  for (let k = 0; k < 120; k++) {
    const s = mk(); place(s, 8.5, 8.5);
    const holes = [];
    for (let j = 0; j < 14; j++) { const cx = 6 + Math.floor(rng() * 6), cy = 6 + Math.floor(rng() * 6); if (cx !== 8 || cy !== 8) { carve(s, cx, cy); holes.push([cx, cy]); } }
    stock(s, 1);
    const h = holes[Math.floor(rng() * holes.length)], onHole = rng() < 0.75;   // 넷 중 셋은 구멍을, 나머지는 아무 곳이나 가리킨다
    const x = onHole ? h[0] + 0.1 + rng() * 0.8 : 5.5 + rng() * 7, y = onHole ? h[1] + 0.1 + rng() * 0.8 : 5.5 + rng() * 7;
    run(s, 1, { cx: x, cy: y });
    const pv = s.placePreview, isHole = s.grid.tile[Math.floor(y) * 20 + Math.floor(x)] === HOLE;
    assert.equal(!!pv, isHole, '구멍을 가리킬 때만 미리보기 계산');
    const ev = run(s, 1, { cx: x, cy: y, f: true });
    const placed = types(ev).includes('place');
    assert.equal(placed, !!(pv && pv.ok), 'case ' + k);
    if (placed) okN++; else failN++;
  }
  assert.ok(okN > 15 && failN > 15, okN + ' / ' + failN);
  const e = mk(); place(e, 8.5, 8.5); carve(e, 9, 8);
  run(e, 1, { cx: 9.5, cy: 8.5 });
  assert.equal(e.placePreview, null, '빈손이고 예비도 없으면 미리보기가 없다');
});

test('T-B03 F로 놓은 발판은 보통 발판이다: 그 위에 설 수 있고, 다시 채취해 던질 수 있다', () => {
  const s = mk(); place(s, 5.5, 5.5);
  carve(s, 6, 5); stock(s, 1);
  const id = s.reserve[0];
  run(s, 1, { cx: 6.5, cy: 5.5, f: true });
  run(s, 12, { mx: 1 });
  assert.equal(s.player.status, 'alive'); assert.ok(s.player.x > 6.0);
  place(s, 5.5, 5.5); run(s, 1, {});
  hold(s, 6, 5);
  assert.equal(s.hand.tileId, id);
  const ev = run(s, 1, { cx: 12, cy: 5.5, lmb: true }).concat(run(s, 60, { cx: 12, cy: 5.5 }));
  assert.equal(ev.filter((e) => e.type === 'break').length, 1);
  assert.equal(s.stats.shards.usedFire, 0, '설치했다가 다시 뜯은 발판은 예비 사용(공격)으로 세지 않는다');
});

// ---------- T-B04 통합 ----------
test('T-B04 제작 연쇄(입력만으로): 세 장을 실제로 뜯어 던지고 파편 27개를 걸어가 주우면 예비 발판 1장이 생긴다. 발판 수는 400 + 1', () => {
  const s = mk(); place(s, 5.5, 5.5);
  const e = addEnemy(s, 8.6, 5.5, 'heavy'); still(s); e.hp = e.maxHp = 9999;
  for (const cell of [[4, 5], [5, 4], [5, 6]]) {
    hold(s, cell[0], cell[1]);
    run(s, 1, { cx: 12, cy: 5.5, lmb: true }); run(s, 45, { cx: 12, cy: 5.5 });
  }
  assert.equal(s.stats.shards.broken, 3); assert.equal(s.stats.shards.made, 27);
  assert.equal(s.wallet, 0, '아직 가까이 가지 않았다'); assert.equal(groundShards(s), 27);
  let craftedAt = -1;
  for (let i = 0; i < 120 && craftedAt < 0; i++) { const ev = run(s, 1, { mx: 1 }); if (types(ev).includes('craft')) craftedAt = s.tick; }
  assert.ok(craftedAt > 0, '걸어가는 동안 27개가 모여 제작된다');
  assert.equal(s.reserve.length, 1); assert.equal(s.wallet, 0); assert.equal(groundShards(s), 0);
  assert.equal(s.stats.shards.picked, 27); assert.equal(s.stats.shards.crafted, 1);
  const cnt = {}; for (const t of s.tiles) cnt[t.state] = (cnt[t.state] || 0) + 1;
  assert.deepEqual(cnt, { FLOOR: 397, SPENT: 3, RESERVE: 1 });
  assert.equal(s.tiles.length, 401);
});

test('T-B04 고립 탈출(V5-21): 사방이 구멍인 한 칸 섬에서 F로 한 칸을 놓으면 바깥과 이어지고 걸어 나갈 수 있다', () => {
  const s = mk(); place(s, 9.5, 9.5);
  for (const c of [[10, 9], [8, 9], [9, 10], [9, 8]]) carve(s, c[0], c[1]);
  stock(s, 1);
  run(s, 1, { cx: 10.5, cy: 9.5 });
  assert.equal(reachableRegionSize(s), 1);
  assert.ok(s.placePreview && s.placePreview.ok, '빈손이어도 F로 놓을 자리가 표시된다');
  run(s, 1, { cx: 10.5, cy: 9.5, f: true });
  assert.ok(reachableRegionSize(s) > 300, '바깥 바닥과 이어진다 ' + reachableRegionSize(s));
  run(s, 40, { mx: 1 });
  assert.equal(s.player.status, 'alive'); assert.equal(s.stats.falls.length, 0);
  assert.ok(s.player.x > 11.5, '놓은 칸을 지나 바깥으로 ' + s.player.x);
});

test('T-B04 깊은 고립(별도 사례): 두 칸 너비의 구멍에 갇히면 한 장으로는 이어지지 않고 두 장이 필요하다', () => {
  const s = mk(); place(s, 9.5, 9.5);
  for (let cy = 7; cy <= 11; cy++) for (let cx = 7; cx <= 11; cx++) if (cx !== 9 || cy !== 9) carve(s, cx, cy);
  stock(s, 2);
  run(s, 1, { cx: 10.5, cy: 9.5 });
  assert.equal(reachableRegionSize(s), 1);
  run(s, 1, { cx: 10.5, cy: 9.5, f: true });
  assert.equal(reachableRegionSize(s), 2, '한 장으로는 섬이 두 칸이 될 뿐이다');
  run(s, 20, { mx: 1 });
  run(s, 1, { cx: 11.5, cy: 9.5, f: true });
  assert.ok(reachableRegionSize(s) > 300);
  assert.equal(s.reserve.length, 0); assert.equal(s.stats.shards.fPlaces, 2);
});

test('T-B04 모든 바닥 칸에 더미가 있어도(예비·지갑 가득) 틱 계산이 충분히 빠르고 장부가 맞는다', () => {
  const s = mk(); place(s, 9.5, 9.5);
  stock(s, 3);
  dropTile(s, [[9, 9, 9]]); dropTile(s, [[9, 9, 9]]); dropTile(s, [[9, 9, 8]]);
  run(s, 1, {});
  assert.equal(s.wallet, 26);
  const cells = [];
  for (let k = 0; k < 40; k++) dropTile(s, []);        // 발판 40장 분량(360개)을 아래에서 바닥 칸마다 1개씩 놓는다
  for (let cy = 0; cy < 20; cy++) for (let cx = 0; cx < 20; cx++) if (isFloor(s.grid, cx, cy)) cells.push([cx, cy]);
  let left = 360;
  s.stats.shards.lostOut -= 360;
  for (const c of cells) { if (left <= 0) break; s.piles[c[1] * 20 + c[0]] += 1; left--; }
  for (let k = 0; left > 0; k++, left--) s.piles[cells[k][1] * 20 + cells[k][0]] += 1;
  assert.deepEqual(checkInvariants(s), []);
  assert.ok(piles(s).length >= 350, '더미 ' + piles(s).length + '칸');
  const t0 = process.hrtime.bigint();
  for (let i = 0; i < 600; i++) step(s, { mx: i % 120 < 60 ? 1 : -1, my: 0, cx: 12, cy: 9.5 });
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  assert.deepEqual(checkInvariants(s), []);
  assert.ok(ms / 600 < 1.0, '틱당 ' + (ms / 600).toFixed(3) + 'ms');
  assert.equal(s.wallet, 26);
});

test('T-B04 무작위 90초 런 12회(Q·F 포함): 매 틱 두 장부가 맞고, 끝난 발판마다 파편은 정확히 한 번(9개) 생긴다', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const s = mk({ mode: 'slice' }, { seed });
    const rng = makeRng(seed * 131);
    let dir = [0, 0], breaks = 0;
    for (let i = 0; i < 5400 && !s.over; i++) {
      if (i % 20 === 0) dir = [Math.floor(rng() * 3) - 1, Math.floor(rng() * 3) - 1];
      const p = s.player, a = rng() * 6.283, d = 0.5 + rng() * 3;
      const ev = run(s, 1, { mx: dir[0], my: dir[1], cx: p.x + Math.cos(a) * d, cy: p.y + Math.sin(a) * d,
        lmb: rng() < 0.12, rmb: rng() < 0.02, e: rng() < 0.02, q: rng() < 0.03, f: rng() < 0.03, slot: rng() < 0.02 ? (rng() < 0.5 ? 1 : 4) : 0 });
      for (const e of ev) if (e.type === 'break') { breaks++; assert.equal(e.spots.reduce((n, q) => n + q.n, 0), 9); }
    }
    assert.equal(breaks, s.stats.shards.broken, 'seed ' + seed);
    assert.equal(s.stats.shards.made, 9 * breaks);
    assert.equal(s.mode === 'spin', false);
  }
});
