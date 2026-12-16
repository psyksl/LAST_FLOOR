// 결과 기록 보완(p2-a3, V5-19 A3-03): 마지막 안전 칸과 최종 맵, 종료 시 비행 중인 발판, 발사 수의 관계.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mk, run, place, addEnemy, give, still, carve, inp } from './helpers/util.js';
import { buildSummary, finalMapLines, reachableRegionSize, checkInvariants } from '../src/sim/metrics.js';
import { makeConfig, makePreset } from '../src/config.js';
import { createState } from '../src/sim/state.js';
import { step } from '../src/sim/step.js';
import { makeRng } from '../src/sim/rng.js';

test('최종 맵 기록: 마지막 안전 칸, 둘레 4칸, 대각선, 20줄 맵이 실제 격자와 같다. 변으로 이어진 칸이 없으면 대각선에 바닥이 있어도 "닿는 구역 1칸"이다', () => {
  const s = mk(); place(s, 6.5, 3.5); run(s, 1, {});
  for (const [cx, cy] of [[6, 2], [7, 3], [6, 4], [5, 3]]) carve(s, cx, cy);     // 위·오른쪽·아래·왼쪽만 구멍, 대각선은 바닥
  const L = finalMapLines(s);
  assert.equal(L[0], '마지막 안전 칸 (6,3): 위 구멍 · 오른쪽 구멍 · 아래 구멍 · 왼쪽 구멍 · 대각선 바닥 4칸');
  assert.equal(L.length, 3 + 20);
  const rows = L.slice(3);
  assert.ok(rows.every((r) => r.length === 20));
  assert.equal(rows[3], '#####.P.############'); assert.equal(rows[2], '######.#############'); assert.equal(rows[4], '######.#############');
  for (let cy = 0; cy < 20; cy++) for (let cx = 0; cx < 20; cx++) {
    const ch = rows[cy][cx], hole = s.grid.tile[cy * 20 + cx] === -1;
    if (ch !== 'P' && ch !== 'S') assert.equal(ch, hole ? '.' : '#', cx + ',' + cy);
  }
  assert.equal(reachableRegionSize(s), 1);
  assert.ok(buildSummary(s, 'test').includes('걸어서 닿는 구역 1칸') && buildSummary(s, 'test').endsWith(rows[19]));
  // 결과 상자(700px, 13px 글자)에서 가로로 잘리지 않도록 새로 넣은 줄은 92칸(한글 2칸) 이내
  const wid = (t) => [...t].reduce((n, c) => n + (c.charCodeAt(0) > 0x2e80 ? 2 : 1), 0);
  for (const line of L.concat(buildSummary(s, 'test').split('\n').filter((x) => /종료 시 비행|비행 중 못 맞힘|받은 피해|회전이 끝난/.test(x)))) assert.ok(wid(line) <= 92, line);
  // 맵 가장자리: 벽으로 표시
  const e = mk(); place(e, 0.5, 0.5); run(e, 1, {});
  assert.ok(finalMapLines(e)[0].includes('위 벽 · 오른쪽 바닥 · 아래 바닥 · 왼쪽 벽 · 대각선 바닥 1칸'));
});

test('종료 시 비행 중인 발판이 요약에 나오고, 회전이 끝난 이유의 합계가 회전 투척 수와 같다', () => {
  const s = mk({ startSkill: 'spin' }); place(s, 10.5, 10.5);
  const e = addEnemy(s, 11.7, 10.5, 'heavy'); still(s);
  give(s); s.fireReadyAt = 0; run(s, 1, { cx: 14, cy: 10.5, lmb: true, slot: 2 });     // 회전 1(아직 못 맞힘)
  let t = buildSummary(s, 'test');
  assert.ok(t.includes('종료 시 비행 중 1 (일반 0 · 회전 1 · 관통 0, 이 가운데 이미 맞힌 것 0)'), t);
  assert.ok(t.includes('발사 1 = 맞힌 발사 0 + 빗나감 0 + 비행 중 못 맞힘 1'));
  assert.ok(t.includes('회전이 끝난 이유: 네 번째 명중 0 · 한 바퀴 0 · 추락 0 · 비행 중 1 (합계 1 = 회전 투척)'));
  run(s, 1, {});                                                                       // 중장갑을 맞히고 계속 돈다
  give(s); s.fireReadyAt = 0; run(s, 1, { cx: 10.5, cy: 3, lmb: true, slot: 1 });      // 일반 1(날아가는 중)
  t = buildSummary(s, 'test');
  assert.equal(e.hp, 185);
  assert.ok(t.includes('종료 시 비행 중 2 (일반 1 · 회전 1 · 관통 0, 이 가운데 이미 맞힌 것 1)'), t);
  assert.ok(t.includes('발사 2 = 맞힌 발사 1 + 빗나감 0 + 비행 중 못 맞힘 1'));
  run(s, 60, {});
  t = buildSummary(s, 'test');
  assert.ok(t.includes('종료 시 비행 중 0 ') && t.includes('발사 2 = 맞힌 발사 1 + 빗나감 1 + 비행 중 못 맞힘 0'));
  assert.ok(t.includes('한 바퀴 1 · 추락 0 · 비행 중 0 (합계 1 = 회전 투척)'));
});

test('무작위 90초 런의 매 틱에서: 발사 = 맞힌 발사 + 빗나감 + 비행 중 못 맞힘, 회전 투척 = 끝난 이유 합계 + 비행 중인 회전', () => {
  const rng = makeRng(99);
  const s = createState(makeConfig({ seed: 31337, playerMaxHp: 100000, fallDamagePct: 0.02 }), makePreset({ mode: 'slice', startSkill: 'spin' }));
  let mv = [0, 0];
  for (let i = 0; i < 5400 && !s.over; i++) {
    if (rng() < 0.04) mv = [Math.floor(rng() * 3) - 1, Math.floor(rng() * 3) - 1];
    const a = rng() * Math.PI * 2;
    step(s, inp({ mx: mv[0], my: mv[1], cx: s.player.x + Math.cos(a) * 2, cy: s.player.y + Math.sin(a) * 2, lmb: rng() < 0.15, slot: rng() < 0.03 ? (rng() < 0.7 ? 2 : 1) : 0 }));
    assert.deepEqual(checkInvariants(s), []);
    const st = s.stats, hit = st.byMode.normal.shotsHit + st.byMode.spin.shotsHit + st.byMode.pierce.shotsHit;
    assert.equal(st.shots, hit + st.misses + s.projectiles.filter((q) => q.hitIds.length === 0).length, 'tick ' + s.tick);
    assert.equal(st.byMode.spin.shots, st.spinEnds.hits + st.spinEnds.time + st.spinEnds.fall + s.projectiles.filter((q) => q.mode === 'spin').length, 'tick ' + s.tick);
  }
  assert.ok(s.stats.byMode.spin.shots >= 5 && s.stats.byMode.normal.shots >= 5, JSON.stringify(s.stats.byMode));
});
