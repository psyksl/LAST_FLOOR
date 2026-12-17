// 불변식 검사, 측정 요약. 순수 함수.
import { HOLE, isFloor } from './grid.js';

// 위반 문자열 배열을 돌려준다(빈 배열 = 정상). docs/CLAUDE.md §6.3.
export function checkInvariants(state) {
  const v = [];
  const g = state.grid, cfg = state.cfg, p = state.player;
  const count = { FLOOR: 0, HELD: 0, IN_FLIGHT: 0, RESERVE: 0, SPENT: 0 };
  for (const t of state.tiles) {
    if (!(t.state in count)) { v.push('unknown tile state ' + t.state); continue; }
    count[t.state]++;
  }
  // 발판 보존식(불변식 5): FLOOR + HELD + IN_FLIGHT + RESERVE + SPENT = 처음 발판 수 + 파편으로 제작한 수 (카드 지급은 P2-D)
  const sh = state.stats.shards;
  const total = count.FLOOR + count.HELD + count.IN_FLIGHT + count.RESERVE + count.SPENT;
  if (total !== state.initialTiles + sh.crafted) v.push('conservation ' + total + ' != ' + state.initialTiles + ' + crafted ' + sh.crafted);
  if (count.RESERVE !== state.reserve.length) v.push('RESERVE count ' + count.RESERVE + ' != reserve ' + state.reserve.length);
  if (state.reserve.length > cfg.reserveCap) v.push('reserve cap exceeded');
  if (new Set(state.reserve).size !== state.reserve.length || state.reserve.some((id) => !state.tiles[id] || state.tiles[id].state !== 'RESERVE')) v.push('reserve list broken');
  // 파편 장부: 생긴 수 = 사라진 수 + 제작에 쓴 수 + 지갑 + 바닥 더미. 발판 1장은 끝날 때 한 번만 파편을 낸다
  let ground = 0;
  for (let i = 0; i < state.piles.length; i++) {
    if (state.piles[i] === 0) continue;
    ground += state.piles[i];
    if (g.tile[i] === HOLE) v.push('shard pile on a hole ' + i);
  }
  const lost = sh.lostHole + sh.lostOut + sh.lostHarvest;
  if (sh.made !== lost + sh.craftSpent + state.wallet + ground) v.push('shard ledger ' + sh.made + ' != ' + lost + ' + ' + sh.craftSpent + ' + ' + state.wallet + ' + ' + ground);
  if (count.SPENT !== sh.broken + (state.carved || 0)) v.push('SPENT ' + count.SPENT + ' != broken tiles ' + sh.broken);   // carved = 시험 도구가 미리 판 구멍
  if (sh.made !== cfg.shardsPerTile * sh.broken) v.push('shards made ' + sh.made + ' != ' + cfg.shardsPerTile + ' x ended tiles ' + sh.broken);
  if (sh.picked !== sh.craftSpent + state.wallet) v.push('shards picked ' + sh.picked + ' != spent + wallet');
  if (sh.craftSpent !== sh.crafted * cfg.craftCost) v.push('craft cost mismatch');
  if (state.wallet < 0 || state.wallet > (cfg.reserveCap - state.reserve.length + 1) * cfg.craftCost - 1) v.push('wallet out of range ' + state.wallet);
  let gridFloor = 0;
  const seen = new Set();
  for (let i = 0; i < g.tile.length; i++) {
    const id = g.tile[i];
    if (id === HOLE) continue;
    gridFloor++;
    if (seen.has(id)) v.push('tile ' + id + ' in two cells');
    seen.add(id);
    const t = state.tiles[id];
    if (!t || t.state !== 'FLOOR') v.push('cell holds non-FLOOR tile ' + id);
    else if (t.cy * g.w + t.cx !== i) v.push('tile ' + id + ' cell mismatch');
  }
  if (gridFloor !== count.FLOOR) v.push('grid floor ' + gridFloor + ' != FLOOR tiles ' + count.FLOOR);
  const held = state.hand.state === 'held' ? 1 : 0;
  if (count.HELD !== held) v.push('HELD count ' + count.HELD + ' != hand ' + held);
  if (held && state.tiles[state.hand.tileId].state !== 'HELD') v.push('hand tile not HELD');
  if (count.HELD > cfg.holdCap) v.push('hold cap exceeded');
  if (count.IN_FLIGHT !== state.projectiles.length) v.push('IN_FLIGHT ' + count.IN_FLIGHT + ' != projectiles ' + state.projectiles.length);
  if (!(p.hp >= 0 && p.hp <= cfg.playerMaxHp)) v.push('hp out of range ' + p.hp);
  if (!isFinite(p.x) || !isFinite(p.y)) v.push('player NaN');
  if (p.x < cfg.playerRadius - 1e-6 || p.y < cfg.playerRadius - 1e-6 || p.x > cfg.mapW - cfg.playerRadius + 1e-6 || p.y > cfg.mapH - cfg.playerRadius + 1e-6) v.push('player outside arena');
  if (state.enemies.length > cfg.enemyCap) v.push('enemy cap exceeded');
  for (const e of state.enemies) {
    if (!isFinite(e.x) || !isFinite(e.y)) v.push('enemy NaN');
    if (!(e.speed < cfg.playerSpeed)) v.push('enemy type speed >= player speed (' + e.type + ')');
  }
  for (const q of state.projectiles) {
    if (q.hitIds.length > q.maxHits || new Set(q.hitIds).size !== q.hitIds.length) v.push('projectile hit count/duplicate');
    if (state.tiles[q.tileId].state !== 'IN_FLIGHT') v.push('projectile tile not IN_FLIGHT');
    if (q.orbit && !(q.k >= 0 && q.k < q.orbit.ticks)) v.push('spin past its turn');
  }
  if (!state.owned[state.mode]) v.push('current mode not owned ' + state.mode);
  if (state.stats.maxEnemySpeed >= cfg.playerSpeed - 1e-9) v.push('enemy speed >= player speed');
  if (state.stats.maxPlayerSpeed > cfg.playerSpeed + 1e-6) v.push('player overspeed');
  return v;
}

export function floorCount(state) {
  let n = 0;
  for (const t of state.tiles) if (t.state === 'FLOOR') n++;
  return n;
}

// 플레이어가 걸어서 닿을 수 있는 구역 크기(변으로만 연결).
export function reachableRegionSize(state) {
  const g = state.grid, p = state.player;
  const sx = p.lastSafeCx, sy = p.lastSafeCy;
  if (!isFloor(g, sx, sy)) return 0;
  const seen = new Uint8Array(g.w * g.h);
  const stack = [sy * g.w + sx];
  seen[stack[0]] = 1;
  let n = 0;
  while (stack.length) {
    const i = stack.pop(); n++;
    const cx = i % g.w, cy = (i - cx) / g.w;
    const nb = [[cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]];
    for (const c of nb) {
      if (!isFloor(g, c[0], c[1])) continue;
      const j = c[1] * g.w + c[0];
      if (seen[j]) continue;
      seen[j] = 1; stack.push(j);
    }
  }
  return n;
}

// 종료 기록용: 마지막 안전 칸의 둘레와 작은 최종 맵. '#' 바닥, '.' 구멍, 'P' 플레이어가 있는 칸, 'S' 마지막 안전 칸(P와 다를 때).
export function finalMapLines(state) {
  const g = state.grid, p = state.player, sx = p.lastSafeCx, sy = p.lastSafeCy;
  const pcx = Math.floor(p.x), pcy = Math.floor(p.y);
  const side = (dx, dy) => (sx + dx < 0 || sy + dy < 0 || sx + dx >= g.w || sy + dy >= g.h ? '벽' : (isFloor(g, sx + dx, sy + dy) ? '바닥' : '구멍'));
  let diag = 0;
  for (const d of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) if (isFloor(g, sx + d[0], sy + d[1])) diag++;
  const lines = ['마지막 안전 칸 (' + sx + ',' + sy + '): 위 ' + side(0, -1) + ' · 오른쪽 ' + side(1, 0) + ' · 아래 ' + side(0, 1) + ' · 왼쪽 ' + side(-1, 0) + ' · 대각선 바닥 ' + diag + '칸',
    '최종 맵 (# 바닥, . 구멍, P 플레이어, S 마지막 안전 칸)', '  "걸어서 닿는 구역"은 S에서 변으로 이어진 바닥만 센다(대각선만 닿은 칸은 제외)'];
  for (let cy = 0; cy < g.h; cy++) {
    let row = '';
    for (let cx = 0; cx < g.w; cx++) row += cx === pcx && cy === pcy ? 'P' : (cx === sx && cy === sy ? 'S' : (isFloor(g, cx, cy) ? '#' : '.'));
    lines.push(row);
  }
  return lines;
}

function median(arr) {
  if (arr.length === 0) return null;
  const a = arr.slice().sort((x, y) => x - y);
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}
function fmtCounts(obj) {
  const keys = Object.keys(obj);
  if (keys.length === 0) return '0';
  let total = 0;
  for (const k of keys) total += obj[k];
  return total + ' (' + keys.map((k) => k + ' ' + obj[k]).join(', ') + ')';
}

// 파편과 예비 발판 기록(P2_PLAN 5.3, 점검 항목 Q-B1). 바닥 더미 합계도 함께 돌려준다.
export function groundShards(state) {
  let n = 0;
  for (let i = 0; i < state.piles.length; i++) n += state.piles[i];
  return n;
}
function shardLines(state) {
  const sh = state.stats.shards, cfg = state.cfg, ground = groundShards(state);
  const landLoss = sh.lostHole + sh.lostOut, landed = sh.made - landLoss;
  const pct = (a, b) => (b > 0 ? Math.round(100 * a / b) + '%' : '-');
  const cells = sh.harvestLossCells.slice(0, 6).map((c) => '(' + c.cx + ',' + c.cy + ')').join(' ') + (sh.harvestLossCells.length > 6 ? ' …' : '');
  return [
    '파편: 생성 ' + sh.made + ' (끝난 발판 ' + sh.broken + '장) / 착지 손실 ' + landLoss + ' (구멍 ' + sh.lostHole + ', 맵 밖 ' + sh.lostOut + ')',
    '  채취 손실 ' + sh.lostHarvest + (cells ? ' 위치 ' + cells : '') + ' / 수집 ' + sh.picked + ' / 미회수(바닥) ' + ground,
    '  회수율: 전체 ' + pct(sh.picked, sh.made) + ' · 바닥에 떨어진 것 중 ' + pct(sh.picked, landed) + ' / 지갑 ' + state.wallet + '/' + cfg.craftCost,
    '예비 발판: 제작 ' + sh.crafted + (sh.firstCraftAt >= 0 ? ' (첫 제작 ' + sh.firstCraftAt.toFixed(1) + '초)' : '') + ' / 보유 ' + state.reserve.length + '/' + cfg.reserveCap +
      ' / 사용: 공격 ' + sh.usedFire + ' · 설치 ' + sh.usedPlace,
    '  Q 장전 ' + sh.loads + ' (실패 ' + fmtCounts(sh.loadFails) + ') / F 설치 ' + sh.fPlaces + ' (실패 ' + fmtCounts(sh.fPlaceFails) + ')',
    '  상한 막힘: ' + sh.capBlocks + '회 · 막힌 파편 ' + sh.capBlockedShards + '개 (예비와 지갑이 가득 차 남긴 더미. 더미마다 한 번만 센다)',
  ];
}

export function buildSummary(state, buildId) {
  const s = state.stats, cfg = state.cfg, pr = state.preset;
  const t = state.time, mins = t / 60;
  const floor = floorCount(state);
  const reasonText = { time: '90초 완주', hp: 'HP 0', fall: '추락', '': '진행 중(중단)' }[state.overReason] || state.overReason;
  const MODE_KO = { normal: '일반', spin: '회전', pierce: '관통' };
  const modeLine = (m) => {
    const b = s.byMode[m];
    return MODE_KO[m] + ' 투척 ' + b.shots + (s.shots > 0 ? ' (' + Math.round(100 * b.shots / s.shots) + '%)' : '') + ' · 맞힌 횟수 ' + b.hits +
      ' · 처치 ' + b.kills + ' · 한 장당 처치 ' + (b.shots > 0 ? (b.kills / b.shots).toFixed(2) : '-');
  };
  const shotsHit = s.byMode.normal.shotsHit + s.byMode.spin.shotsHit + s.byMode.pierce.shotsHit;
  // 끝났을 때 아직 날고 있던 발판. 발사 = 맞힌 발사 + 빗나감 + 비행 중(아직 못 맞힘)
  const fly = (m, hit) => state.projectiles.filter((q) => (!m || q.mode === m) && (hit == null || (q.hitIds.length > 0) === hit)).length;
  const med = median(s.cycleTimes);
  const perMin = (n) => (mins > 0 ? (n / mins).toFixed(1) : '-');
  const selfFalls = s.falls.filter((f) => f.selfRecent).length;
  const lines = [
    'LAST FLOOR ' + buildId + ' 측정 요약',
    '설정: ' + (pr.mode === 'slice' ? '90초 런' : '연습') + ' / 공격 일반(1) + 관통(4)' + (state.owned.spin ? ' + 회전(시험 전용)' : '') +
      ' / 구멍 감속 ' + (pr.holeSlow ? '켬' : '끔') + (pr.terrain ? ' / 지형 시나리오(자체 QA용) 켬' : ''),
    '결과: ' + reasonText + ' / 생존 ' + t.toFixed(1) + '초' + (pr.mode !== 'slice' || state.completed ? '' : ' (90초 완주 아님)') + ' / 남은 HP ' + Math.round(state.player.hp),
    '처치 ' + s.kills + ' (분당 ' + perMin(s.kills) + ') / 등장 ' + s.spawned +
      ' / 종류별 처치/등장: 일반 ' + s.killsByType.normal + '/' + s.spawnedByType.normal + ', 고속 ' + s.killsByType.fast + '/' + s.spawnedByType.fast +
      ', 중장갑 ' + s.killsByType.heavy + '/' + s.spawnedByType.heavy,
    '발사 ' + s.shots + ' (분당 ' + perMin(s.shots) + ') / 한 마리 이상 맞힌 발사 ' + shotsHit + ' / 빗나감 ' + s.misses +
      ' / 명중률 ' + (shotsHit + s.misses > 0 ? Math.round(100 * shotsHit / (shotsHit + s.misses)) + '%' : '-') + ' / 맞힌 횟수 합계 ' + s.hits,
    '종료 시 비행 중 ' + fly() + ' (일반 ' + fly('normal') + (state.owned.spin ? ' · 회전 ' + fly('spin') : '') + ' · 관통 ' + fly('pierce') + ', 이 가운데 이미 맞힌 것 ' + fly('', true) + ')',
    '  발사 ' + s.shots + ' = 맞힌 발사 ' + shotsHit + ' + 빗나감 ' + s.misses + ' + 비행 중 못 맞힘 ' + fly('', false) + ' (명중률은 비행 중인 발사를 빼고 계산)',
    '발판 한 장당 처치 ' + (s.shots > 0 ? (s.kills / s.shots).toFixed(2) : 'N/A') + ' / 한 발로 2마리 이상 처치 ' + s.multiKillShots + '회 (최대 ' + s.bestMultiKill + '마리) / 방식 전환 ' + s.modeSwitches + '회',
    '방식별: ' + modeLine('normal'),
    '        ' + modeLine('pierce'),
  ].concat(state.owned.spin ? ['        ' + modeLine('spin'),
    '회전이 끝난 이유: 네 번째 명중 ' + s.spinEnds.hits + ' · 한 바퀴 ' + s.spinEnds.time + ' · 추락 ' + s.spinEnds.fall + ' · 비행 중 ' + fly('spin') + ' (합계 ' + s.byMode.spin.shots + ' = 회전 투척)'] : [], [
    '채취 ' + (s.harvestManual + s.harvestAuto) + ' (정밀 ' + s.harvestManual + ', 자동 ' + s.harvestAuto + ')' +
      ' / 실패 ' + fmtCounts(s.harvestFails) + ' / 취소 ' + fmtCounts(s.harvestCancels),
    '설치 ' + s.places + ' / 설치 실패 ' + fmtCounts(s.placeFails) + ' / 되돌린 채취 ' + s.undoneHarvests,
  ], shardLines(state), [
    '공격 사이클(초): 중앙값 ' + (med == null ? '-' : med.toFixed(2)) +
      ' / 최소 ' + (s.cycleTimes.length ? Math.min.apply(null, s.cycleTimes).toFixed(2) : '-') +
      ' / 최대 ' + (s.cycleTimes.length ? Math.max.apply(null, s.cycleTimes).toFixed(2) : '-'),
    '한 발당 커서 이동 ' + (s.shots > 0 ? (s.cursorTravelCells / s.shots).toFixed(1) + '칸' : '-'),
    '남은 발판 ' + floor + '/' + state.initialTiles + ' (' + (100 * floor / state.initialTiles).toFixed(1) + '%) / 걸어서 닿는 구역 ' + reachableRegionSize(state) + '칸',
    '추락 ' + s.falls.length + ' (방금 판 구멍 ' + selfFalls + ', 연쇄 ' + s.chainFalls + ', 자동 채취 직후 ' + s.autoHarvestThenFall + ')' +
      (s.falls.length ? ' 위치 ' + s.falls.map((f) => '(' + f.cx + ',' + f.cy + ')').join(' ') : ''),
    '받은 피해: 접촉 ' + s.contactDamage + ' (' + s.contactHits + '회) / 추락 ' + Math.round(s.fallDamage) + ' (맞은 피해의 합계. 최대 HP를 넘을 수 있다)',
    '실측 속도(칸/초): 플레이어 최대 ' + s.maxPlayerSpeed.toFixed(2) + ' / 적 최대 ' + s.maxEnemySpeed.toFixed(2),
    '적이 구멍 위에 있던 시간 비율 ' + (s.enemyTicks > 0 ? (100 * s.enemyHoleTicks / s.enemyTicks).toFixed(1) + '%' : '-') +
      ' / 자원 고갈 상태 ' + (s.exhaustedTicks / cfg.tickHz).toFixed(1) + '초',
  ], finalMapLines(state));
  return lines.join('\n');
}
