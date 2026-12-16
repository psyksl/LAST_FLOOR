// 회전(고정 반경 원)이 닿는 자리의 측정. 승인 수치는 바꾸지 않고, 보고서의 관찰 자료로만 쓴다.
// 서 있는 플레이어가 오른쪽을 겨눠 회전 한 장을 쏠 때, 그 주위 각 자리에 혼자 서 있는(움직이지 않는) 적이 맞는지를 규칙 코드로 실제로 돌려 본다.
// 사용: node tools/spin_coverage.js
import { mk, run, place, addEnemy, give } from '../tests/helpers/util.js';

function hitAt(type, dx, dy, px, py) {
  const s = mk({ startSkill: 'spin' }); place(s, px, py);
  const e = addEnemy(s, px + dx, py + dy, type); e.speed = 0;
  give(s); s.fireReadyAt = 0;
  run(s, 1, { cx: px + 3, cy: py, lmb: true, slot: 2 });
  let t = 0;
  while (s.projectiles.length && t < 60) { run(s, 1, {}); t++; if (s.stats.hits) return t; }
  return s.stats.hits ? t : -1;
}
const TYPES = [['normal', '일반(반경 0.35)'], ['fast', '고속(반경 0.28)'], ['heavy', '중장갑(반경 0.45)']];
const out = [];
for (const [type, name] of TYPES) {
  // 거리별: 그 거리의 원 둘레(5도 간격) 중 맞는 방향의 비율
  const rows = [];
  for (const d of [0.0, 0.1, 0.2, 0.3, 0.4, 0.58, 0.65, 0.75, 1.0, 1.5, 2.0, 2.1, 2.2, 2.3]) {
    let n = 0, hit = 0; const miss = [];
    for (let a = 0; a < 360; a += 5) { n++; const r = a * Math.PI / 180; if (hitAt(type, Math.cos(r) * d, Math.sin(r) * d, 10.5, 10.5) >= 0) hit++; else miss.push(a); }
    // 화면에서 시계 방향으로 잰 각도(겨눈 방향 = 0도)
    const span = miss.length ? miss[0] + '~' + miss[miss.length - 1] + '도' : '없음';
    rows.push({ d, share: Math.round(hit / n * 100), missSpan: span, missCount: miss.length });
  }
  out.push({ type, name, rows });
}
for (const o of out) {
  console.log(o.name);
  for (const r of o.rows) console.log('  거리 ' + r.d.toFixed(2) + '칸: 맞는 방향 ' + String(r.share).padStart(3) + '%' + (r.missCount ? '  (맞지 않는 방향: 겨눈 쪽에서 시계 방향으로 ' + r.missSpan + ' 사이 ' + r.missCount * 5 + '도 분량)' : ''));
}
// 벽 근처(p2-a3): 맵 밖으로 나가도 회전은 끝나지 않는다. 벽에서 떨어진 거리별로, 겨누는 방향 72가지에서 끝난 이유와 진행 시간, 궤적이 맵 안에 있는 비율
console.log('벽 근처(왼쪽 벽에서 떨어진 거리별, 겨누는 방향 72가지, 적 없음)');
for (const wall of [0.3, 0.5, 1.0, 1.5, 1.8, 2.0]) {
  let full = 0, sum = 0, inside = 0, pts = 0;
  for (let a = 0; a < 360; a += 5) {
    const s = mk({ startSkill: 'spin' }); place(s, wall, 10.5);
    give(s); s.fireReadyAt = 0;
    const r = a * Math.PI / 180;
    run(s, 1, { cx: wall + Math.cos(r) * 3, cy: 10.5 + Math.sin(r) * 3, lmb: true, slot: 2 });
    let t = 0;
    while (s.projectiles.length && t < 60) { const q = s.projectiles[0]; pts++; if (q.x >= 0 && q.x <= 20 && q.y >= 0 && q.y <= 20) inside++; run(s, 1, {}); t++; }
    if (s.stats.spinEnds.time) full++;
    sum += t;
  }
  console.log('  벽에서 ' + wall.toFixed(1) + '칸: 한 바퀴를 다 도는 방향 ' + Math.round(full / 72 * 100) + '%, 평균 진행 ' + (sum / 72 / 60).toFixed(2) + '초(정해진 값 0.35초), 발판이 맵 안에 있는 시간 ' + Math.round(inside / pts * 100) + '%');
}
// 벽에 붙어 있을 때 벽 쪽(맵 안)에 선 적: 플레이어가 왼쪽 벽에서 0.5칸, 적은 플레이어 둘레 1.2칸의 원 위 24방향
console.log('벽에 붙은 플레이어(왼쪽 벽에서 0.5칸) 둘레 1.2칸의 일반 적: 맵 안에 있는 자리에서 맞는 비율(겨누는 방향 8가지 × 적 자리 24가지)');
{
  let inN = 0, inHit = 0;
  for (let aim = 0; aim < 360; aim += 45) for (let a = 0; a < 360; a += 15) {
    const r = a * Math.PI / 180, ex = 0.5 + Math.cos(r) * 1.2, ey = 10.5 + Math.sin(r) * 1.2;
    if (ex < 0.36) continue;                      // 맵 안에 온전히 서 있을 수 있는 자리만
    const s = mk({ startSkill: 'spin' }); place(s, 0.5, 10.5);
    const e = addEnemy(s, ex, ey, 'normal'); e.speed = 0;
    give(s); s.fireReadyAt = 0;
    const ar = aim * Math.PI / 180;
    run(s, 1, { cx: 0.5 + Math.cos(ar) * 3, cy: 10.5 + Math.sin(ar) * 3, lmb: true, slot: 2 });
    let t = 0; while (s.projectiles.length && t < 60) { run(s, 1, {}); t++; }
    inN++; if (s.stats.hits) inHit++;
  }
  console.log('  ' + inHit + ' / ' + inN + ' (' + Math.round(inHit / inN * 100) + '%)');
}
