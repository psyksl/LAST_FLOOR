import test from 'node:test';
import assert from 'node:assert/strict';
import { mk, run, place, carve, types, addEnemy, inp } from './helpers/util.js';
import { step, cancelPending } from '../src/sim/step.js';
import { smartCandidate, harvestBlockReason } from '../src/sim/rules.js';
import { HOLE, isFloor } from '../src/sim/grid.js';
import { floorCount } from '../src/sim/metrics.js';

const HT = 12; // 채취 0.18초를 넘기는 틱 수

function harvestAt(s, cx, cy) {
  run(s, 1, { cx: cx + 0.5, cy: cy + 0.5, e: true });
  run(s, HT, { cx: cx + 0.5, cy: cy + 0.5 });
}

test('T01 자기 발밑 발판은 채취할 수 없다', () => {
  const s = mk(); place(s, 5.5, 5.5);
  const ev = run(s, 1, { cx: 5.5, cy: 5.5, e: true });
  assert.ok(ev.some((e) => e.type === 'harvestFail' && e.reason === 'support'));
  assert.equal(s.hand.state, 'empty');
  assert.equal(floorCount(s), 400);
});

test('T01 채취 중 그 칸 위로 이동하면 완료 시 취소되고 자원 변화가 없다', () => {
  const s = mk(); place(s, 5.5, 5.5);
  run(s, 1, { cx: 6.5, cy: 5.5, e: true });
  assert.equal(s.hand.state, 'harvesting');
  const ev = run(s, HT, { mx: 1, cx: 6.5, cy: 5.5 });
  assert.ok(ev.some((e) => e.type === 'harvestCancel' && e.reason === 'support'));
  assert.equal(s.hand.state, 'empty');
  assert.equal(floorCount(s), 400);
  assert.equal(s.over, false);
});

test('P1-03 사거리: 직선 거리 2.0칸까지(칸 중앙 기준 12칸)', () => {
  const s = mk(); place(s, 10.5, 10.5);
  let n = 0;
  for (let cy = 0; cy < 20; cy++) for (let cx = 0; cx < 20; cx++) if (harvestBlockReason(s, cx, cy, 0) === '') n++;
  assert.equal(n, 12);
  assert.equal(harvestBlockReason(s, 12, 10, 0), '');
  assert.equal(harvestBlockReason(s, 12, 11, 0), 'range');
  assert.equal(harvestBlockReason(s, 13, 10, 0), 'range');
});

test('T02 채취 후 여러 칸 이동해도 같은 발판 ID를 보유하고 자원 변동이 없다', () => {
  const s = mk(); place(s, 5.5, 5.5);
  const id = s.grid.tile[5 * 20 + 6];
  harvestAt(s, 6, 5);
  assert.equal(s.hand.state, 'held'); assert.equal(s.hand.tileId, id);
  assert.equal(s.grid.tile[5 * 20 + 6], HOLE);
  run(s, 300, (st, i) => inp({ mx: i < 150 ? -1 : 0, my: i >= 150 ? 1 : 0 }));
  assert.equal(s.hand.tileId, id);
  assert.equal(s.tiles[id].state, 'HELD');
  assert.equal(floorCount(s), 399);
  assert.equal(s.stats.maxPlayerSpeed <= 4.5 + 1e-9, true);
});

test('T03 원래 자리로 복구, T05 다른 빈 칸 복구', () => {
  const s = mk(); place(s, 5.5, 5.5);
  harvestAt(s, 6, 5);
  const id = s.hand.tileId;
  let ev = run(s, 1, { cx: 6.5, cy: 5.5, rmb: true });
  assert.ok(types(ev).includes('place'));
  assert.equal(s.grid.tile[5 * 20 + 6], id);
  assert.equal(floorCount(s), 400);
  assert.equal(s.stats.undoneHarvests, 1);
  // 다른 칸: (6,5)를 들고 (5,6)이 구멍인 곳에 놓는다
  carve(s, 5, 6);
  harvestAt(s, 6, 5);
  ev = run(s, 1, { cx: 5.5, cy: 6.5, rmb: true });
  assert.ok(types(ev).includes('place'));
  assert.equal(s.grid.tile[6 * 20 + 5], id);
  assert.equal(s.grid.tile[5 * 20 + 6], HOLE);
  assert.equal(s.tiles[id].cx, 5); assert.equal(s.tiles[id].cy, 6);
});

test('T04 사거리 밖 원위치 복구는 실패하고 보유를 유지한다', () => {
  const s = mk(); place(s, 5.5, 5.5);
  harvestAt(s, 6, 5);
  run(s, 80, { mx: -1 });                       // 왼쪽으로 멀어진다
  const ev = run(s, 1, { cx: 6.5, cy: 5.5, rmb: true });
  assert.ok(ev.some((e) => e.type === 'placeFail' && e.reason === 'range'));
  assert.equal(s.hand.state, 'held');
});

test('T06 정상 칸·경기장 밖·떨어진 구멍에는 설치할 수 없고 자원을 쓰지 않는다', () => {
  const s = mk(); place(s, 1.5, 1.5);
  harvestAt(s, 2, 1);
  let ev = run(s, 1, { cx: 1.5, cy: 2.5, rmb: true });
  assert.ok(ev.some((e) => e.type === 'placeFail' && e.reason === 'notHole'));
  ev = run(s, 1, { cx: -0.5, cy: 1.5, rmb: true });
  assert.ok(ev.some((e) => e.type === 'placeFail' && e.reason === 'bounds'));
  // 사방이 구멍인 구멍(정상 바닥과 변으로 닿지 않음)
  for (const c of [[2, 2], [3, 1], [3, 2], [3, 3], [2, 3], [1, 3], [4, 2], [2, 4]]) carve(s, c[0], c[1]);
  carve(s, 2, 0); carve(s, 3, 0);
  place(s, 1.5, 2.5);
  ev = run(s, 1, { cx: 3.5, cy: 2.5, rmb: true });
  assert.ok(ev.some((e) => e.type === 'placeFail' && e.reason === 'noAdjacent'), JSON.stringify(ev));
  assert.equal(s.hand.state, 'held');
});

test('보유 중 E는 추가 채취하지 않는다', () => {
  const s = mk(); place(s, 5.5, 5.5);
  harvestAt(s, 6, 5);
  const ev = run(s, 1, { cx: 5.5, cy: 6.5, e: true });
  assert.ok(ev.some((e) => e.type === 'hint' && e.reason === 'alreadyHeld'));
  assert.equal(floorCount(s), 399);
});

test('P1-T06 A: 빈손 좌클릭은 아무것도 하지 않는다', () => {
  const s = mk({ input: 'A' }); place(s, 5.5, 5.5);
  run(s, 30, { cx: 6.5, cy: 5.5, lmb: true });
  assert.equal(s.hand.state, 'empty'); assert.equal(s.stats.shots, 0); assert.equal(floorCount(s), 400);
});

test('P1-T06 B: 첫 클릭은 채취만, 다음 클릭이 발사', () => {
  const s = mk({ input: 'B' }); place(s, 5.5, 5.5);
  run(s, 1, { cx: 6.5, cy: 5.5, lmb: true });
  run(s, 30, { cx: 9.5, cy: 5.5 });
  assert.equal(s.hand.state, 'held'); assert.equal(s.stats.shots, 0);
  run(s, 1, { cx: 9.5, cy: 5.5, lmb: true });
  assert.equal(s.stats.shots, 1); assert.equal(s.hand.state, 'empty');
});

test('P1-T04 C1: 자동 후보 채취, 채취 중 선입력 클릭은 완료 다음 틱에 발사', () => {
  const s = mk({ input: 'C1' }); place(s, 5.5, 5.5);
  run(s, 1, { cx: 12.5, cy: 5.5 });             // 후보 계산
  assert.deepEqual(s.candidate, { cx: 7, cy: 5, auto: true });
  run(s, 1, { cx: 12.5, cy: 5.5, lmb: true });
  assert.equal(s.hand.state, 'harvesting');
  run(s, 6, { cx: 12.5, cy: 5.5 });
  run(s, 1, { cx: 12.5, cy: 5.5, lmb: true });  // 채취 중 선입력
  const ev = run(s, 8, { cx: 12.5, cy: 5.5 });
  const done = ev.find((e) => e.type === 'harvestDone'), fired = ev.find((e) => e.type === 'fire');
  assert.ok(done && fired);
  assert.equal(fired.tick, done.tick + 1, '채취 완료와 발사는 다른 틱');
  assert.equal(s.stats.harvestAuto, 1);
});

test('C1: 첫 클릭만으로는 발사되지 않는다', () => {
  const s = mk({ input: 'C1' }); place(s, 5.5, 5.5);
  run(s, 1, { cx: 12.5, cy: 5.5 });
  run(s, 1, { cx: 12.5, cy: 5.5, lmb: true });
  run(s, 60, { cx: 12.5, cy: 5.5 });
  assert.equal(s.hand.state, 'held'); assert.equal(s.stats.shots, 0);
});

test('P1-T04 C2: 클릭 한 번으로 채취 후 다음 틱 발사, 한 번만', () => {
  const s = mk({ input: 'C2' }); place(s, 5.5, 5.5);
  run(s, 1, { cx: 12.5, cy: 5.5 });
  const ev = run(s, 1, { cx: 12.5, cy: 5.5, lmb: true }).concat(run(s, 40, { cx: 12.5, cy: 5.5 }));
  const done = ev.find((e) => e.type === 'harvestDone'), fires = ev.filter((e) => e.type === 'fire');
  assert.equal(fires.length, 1);
  assert.equal(fires[0].tick, done.tick + 1);
  assert.equal(s.hand.state, 'empty');
  assert.equal(floorCount(s), 399);
});

test('C2: 발사 방향은 발사 시점의 커서', () => {
  const s = mk({ input: 'C2' }); place(s, 5.5, 5.5);
  run(s, 1, { cx: 12.5, cy: 5.5 });
  run(s, 1, { cx: 12.5, cy: 5.5, lmb: true });
  const ev = run(s, 20, { cx: 5.5, cy: 12.5 });  // 채취 중 커서를 아래로 옮김
  const f = ev.find((e) => e.type === 'fire');
  assert.ok(Math.abs(f.dx) < 1e-9 && f.dy > 0.99);
});

test('P1-T03 C2: 후보가 없으면 아무것도 소모하지 않는다', () => {
  const s = mk({ input: 'C2' }); place(s, 5.5, 5.5);
  for (let cy = 2; cy <= 8; cy++) for (let cx = 2; cx <= 8; cx++) if (!(cx === 5 && cy === 5)) carve(s, cx, cy);
  const before = floorCount(s);
  run(s, 1, { cx: 12.5, cy: 5.5 });
  assert.equal(s.candidate, null);
  const ev = run(s, 1, { cx: 12.5, cy: 5.5, lmb: true }).concat(run(s, 30, { cx: 12.5, cy: 5.5 }));
  assert.ok(ev.some((e) => e.type === 'harvestFail' && e.reason === 'noTarget'));
  assert.equal(floorCount(s), before); assert.equal(s.stats.shots, 0);
});

test('P1-T03 C2: 발사 간격 중 클릭은 바닥만 제거하지 않는다(선입력 안에 조건이 되면 1회 실행)', () => {
  const s = mk({ input: 'C2' }); place(s, 5.5, 5.5);
  run(s, 1, { cx: 12.5, cy: 5.5 });
  run(s, 1, { cx: 12.5, cy: 5.5, lmb: true });
  let ev = run(s, 13, { cx: 12.5, cy: 5.5 });
  const fireTick = ev.find((e) => e.type === 'fire').tick;
  // 발사 직후 곧바로 클릭: 채취 0.18초 뒤에도 간격(0.30초)이 안 풀리므로 즉시 수락되지 않는다
  ev = run(s, 1, { cx: 12.5, cy: 5.5, lmb: true });
  assert.equal(s.hand.state, 'empty', '즉시 채취 시작 안 함');
  assert.ok(ev.some((e) => e.type === 'hint' && e.reason === 'notReady'));
  ev = run(s, 40, { cx: 12.5, cy: 5.5 });
  const fires = ev.filter((e) => e.type === 'fire');
  assert.equal(fires.length, 1, '선입력으로 1회만 실행');
  assert.ok(fires[0].tick - fireTick >= 18, '발사 간격 0.30초 준수: ' + (fires[0].tick - fireTick));
  assert.equal(s.hand.state, 'empty');
  assert.equal(s.stats.shots, 2); assert.equal(floorCount(s), 398);
});

test('C2: 선입력 시간이 지나면 버려진다(늦은 자동 실행 없음)', () => {
  const s = mk({ input: 'C2' }, { fireInterval: 0.45 }); place(s, 5.5, 5.5);
  run(s, 1, { cx: 12.5, cy: 5.5 });
  run(s, 1, { cx: 12.5, cy: 5.5, lmb: true });
  run(s, 13, { cx: 12.5, cy: 5.5 });
  assert.equal(s.stats.shots, 1);
  run(s, 1, { cx: 12.5, cy: 5.5, lmb: true });   // 간격 0.45초: 0.15초 선입력 안에 조건 불충족
  run(s, 60, { cx: 12.5, cy: 5.5 });
  assert.equal(s.stats.shots, 1); assert.equal(s.hand.state, 'empty'); assert.equal(floorCount(s), 399);
});

test('보유 중 발사 간격이 안 풀렸을 때의 클릭은 선입력으로 기억했다가 풀리면 발사', () => {
  const s = mk({ input: 'A' }); place(s, 5.5, 5.5);
  harvestAt(s, 6, 5);
  run(s, 1, { cx: 9.5, cy: 5.5, lmb: true });
  const t0 = s.tick;
  run(s, 1, { cx: 5.5, cy: 6.5, e: true }); run(s, HT, { cx: 9.5, cy: 5.5 });
  assert.equal(s.hand.state, 'held');
  const ev = run(s, 1, { cx: 9.5, cy: 5.5, lmb: true }).concat(run(s, 10, { cx: 9.5, cy: 5.5 }));
  const f = ev.find((e) => e.type === 'fire');
  assert.ok(f, '선입력 발사');
  assert.ok(f.tick - t0 >= 18);
});

test('자동 후보: 커서가 사거리 안 유효 칸 위면 그 칸, 멀면 커서 쪽 사거리 끝 칸', () => {
  const s = mk({ input: 'C1' }); place(s, 10.5, 10.5);
  assert.deepEqual(smartCandidate(s, 11.5, 11.5), { cx: 11, cy: 11 });
  assert.deepEqual(smartCandidate(s, 18.5, 10.5), { cx: 12, cy: 10 });
  assert.deepEqual(smartCandidate(s, 10.5, 2.5), { cx: 10, cy: 8 });
  // 자기 칸은 후보가 아니다
  const c = smartCandidate(s, 10.5, 10.5);
  assert.ok(!(c.cx === 10 && c.cy === 10));
  // 결정론: 같은 입력이면 같은 결과, 동률은 플레이어에 가까운 칸 → 행 → 열
  assert.deepEqual(smartCandidate(s, 10.5, 10.5), smartCandidate(s, 10.5, 10.5));
  assert.deepEqual(smartCandidate(s, 10.5, 10.5), { cx: 10, cy: 9 });
});

test('자동 후보: 이동 중에는 진행 방향 앞 칸이 후보가 되지 않는다', () => {
  const s = mk({ input: 'C1' }); place(s, 10.5, 10.5);
  s.player.vx = 4.5;                             // 오른쪽으로 이동 중
  const c = smartCandidate(s, 12.5, 10.5);       // 커서도 오른쪽
  assert.ok(c.cy !== 10 || c.cx < 10, JSON.stringify(c));
  // 수동 E는 전방 보호를 적용하지 않는다(의도적 선택 존중)
  assert.equal(harvestBlockReason(s, 11, 10, 0), '');
});

test('P1-T01 자동 채취 중 방향을 바꿔 대상이 진행 방향 앞에 놓이면 완료 시 취소(무소모, 대체 없음)', () => {
  const s = mk({ input: 'C1' }); place(s, 10.5, 10.5);
  run(s, 1, { cx: 12.5, cy: 10.5 });
  assert.deepEqual(s.candidate, { cx: 12, cy: 10, auto: true });
  run(s, 1, { cx: 12.5, cy: 10.5, lmb: true });
  const ev = run(s, 5, { cx: 12.5, cy: 10.5 }).concat(run(s, 8, { mx: 1, cx: 12.5, cy: 10.5 }));
  assert.ok(ev.some((e) => e.type === 'harvestCancel' && e.reason === 'forward'), JSON.stringify(ev));
  assert.equal(s.hand.state, 'empty');
  assert.equal(floorCount(s), 400);
  assert.equal(ev.filter((e) => e.type === 'harvestStart').length, 0, '다른 칸으로 대체하지 않음');
});

test('P1-T02 채취 중 사거리(허용 오차 포함)를 벗어나면 취소', () => {
  const s = mk({ input: 'A' }, { harvestTime: 0.30 }); place(s, 10.5, 10.5);
  run(s, 1, { cx: 12.5, cy: 10.5, e: true });
  const ev = run(s, 20, { mx: -1, cx: 12.5, cy: 10.5 });   // 반대로 1.3칸 이상 이동
  assert.ok(ev.some((e) => e.type === 'harvestCancel' && e.reason === 'range'));
  assert.equal(floorCount(s), 400);
});

test('P1-T05 일시정지·포커스 이탈: 예약 발사와 선입력이 사라지고 든 발판은 유지된다', () => {
  const s = mk({ input: 'C2' }); place(s, 5.5, 5.5);
  run(s, 1, { cx: 12.5, cy: 5.5 });
  run(s, 1, { cx: 12.5, cy: 5.5, lmb: true });
  run(s, 3, { cx: 12.5, cy: 5.5 });
  cancelPending(s);                              // 일시정지/포커스 이탈
  run(s, 40, { cx: 12.5, cy: 5.5 });
  assert.equal(s.stats.shots, 0);
  assert.equal(s.hand.state, 'held');
});

test('P1-T05 채취 중 추락하면 채취와 예약이 취소되고 자원 변화가 없다', () => {
  const s = mk({ input: 'C2', fall: 'F2' }); place(s, 5.9, 5.5); carve(s, 6, 5);
  run(s, 1, { cx: 5.5, cy: 9.5 });
  run(s, 1, { mx: 1, cx: 5.5, cy: 9.5, lmb: true });
  assert.equal(s.hand.state, 'harvesting');
  const before = floorCount(s);
  run(s, 60, { mx: 1, cx: 5.5, cy: 9.5 });
  assert.equal(s.stats.falls.length, 1);
  assert.equal(s.hand.state, 'empty'); assert.equal(s.stats.shots, 0);
  assert.equal(floorCount(s), before);
});

test('HUD·미니맵 위 클릭(uiBlock)은 전투 입력이 되지 않는다', () => {
  const s = mk({ input: 'C2' }); place(s, 5.5, 5.5);
  run(s, 1, { cx: 12.5, cy: 5.5 });
  run(s, 30, { cx: 12.5, cy: 5.5, lmb: true, e: true, rmb: true, uiBlock: true });
  assert.equal(s.hand.state, 'empty'); assert.equal(floorCount(s), 400);
});

test('고정(문턱)·비활성 칸은 채취할 수 없고 후보도 아니다', () => {
  const s = mk({ input: 'C1' }); place(s, 10.5, 10.5);
  s.grid.fixed[10 * 20 + 12] = 1;
  assert.equal(harvestBlockReason(s, 12, 10, 0), 'fixed');
  const c = smartCandidate(s, 18.5, 10.5);
  assert.ok(!(c.cx === 12 && c.cy === 10));
});
