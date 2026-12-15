import test from 'node:test';
import assert from 'node:assert/strict';
import { mk, run, place, carve, types, addEnemy, inp } from './helpers/util.js';

// 추락 규칙은 F2(피해 후 복귀)만 남았다(V5-07). 추락 여부는 추락 기록 수로 확인한다.
test('T12 구멍에 들어가 유예 안에 못 돌아오면 추락한다(최대 HP의 35% 피해 후 복귀)', () => {
  const s = mk(); place(s, 5.5, 5.5); carve(s, 6, 5);
  const ev = run(s, 30, { mx: 1 });
  assert.equal(s.stats.falls.length, 1); assert.equal(s.player.hp, 65); assert.equal(s.over, false);
  assert.ok(types(ev).includes('danger')); assert.ok(types(ev).includes('fall'));
});

test('P1-T08 1칸 구멍은 유예로 건널 수 없다(기본값과 조정 범위 최댓값)', () => {
  for (const cfg of [{}, { playerSpeed: 6.0, fallGrace: 0.133 }, { playerSpeed: 5.3, fallGrace: 0.15 }]) {
    const s = mk({}, cfg); place(s, 5.9, 5.5); carve(s, 6, 5);
    s.player.vx = s.cfg.playerSpeed;
    let maxX = 0;
    run(s, 40, (st) => { maxX = Math.max(maxX, st.player.x); return inp({ mx: 1 }); });
    assert.equal(s.stats.falls.length, 1, JSON.stringify(cfg));
    assert.ok(maxX < 7, 'x ' + maxX);
  }
});

test('P1-T08 유예 경계: 유예 직전에 돌아오면 생존, 유예를 넘기면 추락', () => {
  // 유예 0.10초 = 6틱. 구멍에 들어간 뒤 되돌아오는 틱 수를 바꿔 본다.
  const survive = mk(); place(survive, 5.95, 5.5); carve(survive, 6, 5);
  run(survive, 2, { mx: 1 });           // 구멍 진입
  assert.equal(survive.player.danger, true);
  run(survive, 20, { mx: -1 });         // 곧바로 복귀
  assert.equal(survive.stats.falls.length, 0);
  assert.equal(survive.player.danger, false);

  const fall = mk(); place(fall, 5.95, 5.5); carve(fall, 6, 5);
  run(fall, 5, { mx: 1 });              // 깊이 진입
  run(fall, 20, { mx: -1 });
  assert.equal(fall.stats.falls.length, 1);
});

test('유예 0이면 구멍에 들어간 틱에 추락한다', () => {
  const s = mk({}, { fallGrace: 0 }); place(s, 5.95, 5.5); carve(s, 6, 5);
  run(s, 2, { mx: 1 });
  assert.equal(s.stats.falls.length, 1); assert.equal(s.player.status, 'falling');
});

test('P1-T09 대각선 점 접촉(직교 칸 둘 다 구멍)은 통로가 아니다', () => {
  const s = mk(); place(s, 5.8, 5.8); carve(s, 6, 5); carve(s, 5, 6);
  run(s, 30, { mx: 1, my: 1 });
  assert.equal(s.stats.falls.length, 1);
  // 정확히 꼭짓점을 지나는 경우(같은 틱에 두 경계를 넘음)도 추락
  const t = mk(); carve(t, 6, 5); carve(t, 5, 6);
  place(t, 5.99, 5.99); t.player.vx = 4.5 * Math.SQRT1_2; t.player.vy = 4.5 * Math.SQRT1_2;
  run(t, 3, { mx: 1, my: 1 });
  assert.equal(t.stats.falls.length, 1);
});

test('P1-T10 구멍 모서리 스침(직교 칸 하나가 FLOOR)은 유예 안에 인접 칸에 오르면 생존', () => {
  const s = mk(); carve(s, 6, 5);
  place(s, 5.97, 5.9);                  // (5,5)에서 대각선으로 (6,6)을 향함. (5,6)은 FLOOR
  run(s, 30, { mx: 1, my: 1 });
  assert.equal(s.over, false);
  assert.equal(s.stats.falls.length, 0);
  assert.ok(s.player.x > 6);
  assert.ok(s.player.y > 6);
});

test('P1-T11 한 번 추락에 한 번 피해, 직전 안전 칸 중앙 복귀, 보유 발판 유지', () => {
  const s = mk(); place(s, 5.5, 5.5); carve(s, 6, 5);
  // 발판 하나를 든다
  run(s, 1, { cx: 5.5, cy: 6.5, e: true });
  run(s, 14, {});
  assert.equal(s.hand.state, 'held');
  const heldId = s.hand.tileId;
  const ev = run(s, 20, { mx: 1 });
  assert.equal(s.player.hp, 65);
  assert.equal(types(ev).filter((t) => t === 'fall').length, 1);
  run(s, 30, { mx: 1 });                // 연출 0.4초 동안 계속 누르고 있어도
  assert.equal(s.player.status, 'alive');
  assert.equal(s.player.hp, 65);
  assert.ok(Math.abs(s.player.x - 5.5) < 1e-9 && Math.abs(s.player.y - 5.5) < 1e-9, 'respawn at last safe center');
  assert.equal(s.hand.state, 'held'); assert.equal(s.hand.tileId, heldId);
});

test('P1-T11 복귀 후 방향키를 뗐다가 다시 눌러야 이동한다', () => {
  const s = mk(); place(s, 5.5, 5.5); carve(s, 6, 5);
  run(s, 120, { mx: 1 });               // 추락 → 복귀, 키는 계속 눌린 상태
  assert.equal(s.stats.falls.length, 1, '연쇄 추락 없음');
  assert.ok(Math.abs(s.player.x - 5.5) < 1e-9);
  run(s, 2, {});                        // 뗀다
  run(s, 3, { mx: -1 });                // 다시 누른다
  assert.ok(s.player.x < 5.5);
});

test('P1-T11 추락 무적과 접촉 무적은 별개, 연출 중과 복귀 무적 중에는 접촉 피해 없음', () => {
  const s = mk(); place(s, 5.5, 5.5); carve(s, 6, 5);
  addEnemy(s, 5.5, 5.5);
  run(s, 1, {});
  assert.equal(s.player.hp, 90);        // 접촉 1회
  run(s, 16, { mx: 1 });                // 추락 확정
  assert.equal(s.player.status, 'falling');
  const hpAfterFall = s.player.hp;
  assert.equal(hpAfterFall, 55);
  run(s, 60, {});                       // 연출 0.4초 + 복귀 무적 1.0초 중 일부
  assert.equal(s.player.hp, hpAfterFall);
  run(s, 50, {});                       // 무적 종료 후에는 다시 피해
  assert.ok(s.player.hp < hpAfterFall);
});

test('HP가 추락 피해 이하이면 패배', () => {
  const s = mk(); place(s, 5.5, 5.5); carve(s, 6, 5);
  s.player.hp = 30;
  run(s, 30, { mx: 1 });
  assert.equal(s.over, true); assert.equal(s.overReason, 'fall'); assert.equal(s.player.hp, 0);
});

test('유예 중에는 직전 안전 칸을 채취할 수 없다', () => {
  const s = mk(); place(s, 5.95, 5.5); carve(s, 6, 5);
  run(s, 2, { mx: 1 });
  assert.equal(s.player.danger, true);
  const ev = run(s, 1, { cx: 5.5, cy: 5.5, e: true });
  assert.ok(ev.some((e) => e.type === 'harvestFail' && e.reason === 'support'));
});

test('구멍 안에서 발밑에 설치하면 생존한다(보유 발판으로 다리 놓기)', () => {
  const s = mk(); place(s, 5.5, 5.5); carve(s, 6, 5);
  run(s, 1, { cx: 5.5, cy: 6.5, e: true }); run(s, 14, {});
  place(s, 5.97, 5.5);
  run(s, 1, { mx: 1 });
  assert.equal(s.player.danger, true);
  run(s, 1, { mx: 1, cx: 6.5, cy: 5.5, rmb: true });
  run(s, 20, { mx: 1 });
  assert.equal(s.stats.falls.length, 0);
});
