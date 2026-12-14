// 불변식 검사, 측정 요약. 순수 함수.
import { HOLE, isFloor } from './grid.js';

// 위반 문자열 배열을 돌려준다(빈 배열 = 정상). docs/CLAUDE.md §6.3.
export function checkInvariants(state) {
  const v = [];
  const g = state.grid, cfg = state.cfg, p = state.player;
  const count = { FLOOR: 0, HELD: 0, IN_FLIGHT: 0, SPENT: 0 };
  for (const t of state.tiles) {
    if (!(t.state in count)) { v.push('unknown tile state ' + t.state); continue; }
    count[t.state]++;
  }
  const total = count.FLOOR + count.HELD + count.IN_FLIGHT + count.SPENT;
  if (total !== state.initialTiles) v.push('conservation ' + total + ' != ' + state.initialTiles);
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
  for (const e of state.enemies) if (!isFinite(e.x) || !isFinite(e.y)) v.push('enemy NaN');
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

export function buildSummary(state, buildId) {
  const s = state.stats, cfg = state.cfg, pr = state.preset;
  const t = state.time, mins = t / 60;
  const floor = floorCount(state);
  const reasonText = { time: '90초 완주', hp: 'HP 0', fall: '추락', '': '진행 중(중단)' }[state.overReason] || state.overReason;
  const med = median(s.cycleTimes);
  const perMin = (n) => (mins > 0 ? (n / mins).toFixed(1) : '-');
  const selfFalls = s.falls.filter((f) => f.selfRecent).length;
  const lines = [
    'LAST FLOOR ' + buildId + ' 측정 요약',
    '프리셋: 입력 ' + pr.input + ' / 카메라 ' + pr.camera + ' / 추락 ' + pr.fall +
      ' / 구멍 감속 ' + (pr.holeSlow ? '켬' : '끔') + ' / 지형 시나리오 ' + (pr.terrain ? '켬' : '끔') +
      ' / ' + (pr.mode === 'slice' ? '90초 런' : '연습'),
    '결과: ' + reasonText + ' / 생존 ' + t.toFixed(1) + '초' + (pr.mode !== 'slice' || state.completed ? '' : ' (90초 완주 아님)') + ' / 남은 HP ' + Math.round(state.player.hp),
    '처치 ' + s.kills + ' (분당 ' + perMin(s.kills) + ') / 등장 ' + s.spawned,
    '발사 ' + s.shots + ' (분당 ' + perMin(s.shots) + ') / 명중 ' + s.hits + ' / 빗나감 ' + s.misses +
      ' / 명중률 ' + (s.hits + s.misses > 0 ? Math.round(100 * s.hits / (s.hits + s.misses)) + '%' : '-'),
    '발판당 처치 ' + (s.shots > 0 ? (s.kills / s.shots).toFixed(2) : 'N/A'),
    '채취 ' + (s.harvestManual + s.harvestAuto) + ' (정밀 ' + s.harvestManual + ', 자동 ' + s.harvestAuto + ')' +
      ' / 실패 ' + fmtCounts(s.harvestFails) + ' / 취소 ' + fmtCounts(s.harvestCancels),
    '설치 ' + s.places + ' / 설치 실패 ' + fmtCounts(s.placeFails) + ' / 되돌린 채취 ' + s.undoneHarvests,
    '공격 사이클(초): 중앙값 ' + (med == null ? '-' : med.toFixed(2)) +
      ' / 최소 ' + (s.cycleTimes.length ? Math.min.apply(null, s.cycleTimes).toFixed(2) : '-') +
      ' / 최대 ' + (s.cycleTimes.length ? Math.max.apply(null, s.cycleTimes).toFixed(2) : '-'),
    '한 발당 커서 이동 ' + (s.shots > 0 ? (s.cursorTravelCells / s.shots).toFixed(1) + '칸' : '-'),
    '남은 발판 ' + floor + '/' + state.initialTiles + ' (' + (100 * floor / state.initialTiles).toFixed(1) + '%) / 걸어서 닿는 구역 ' + reachableRegionSize(state) + '칸',
    '추락 ' + s.falls.length + ' (방금 판 구멍 ' + selfFalls + ', 연쇄 ' + s.chainFalls + ', 자동 채취 직후 ' + s.autoHarvestThenFall + ')' +
      (s.falls.length ? ' 위치 ' + s.falls.map((f) => '(' + f.cx + ',' + f.cy + ')').join(' ') : ''),
    '받은 피해: 접촉 ' + s.contactDamage + ' (' + s.contactHits + '회) / 추락 ' + Math.round(s.fallDamage),
    '실측 속도(칸/초): 플레이어 최대 ' + s.maxPlayerSpeed.toFixed(2) + ' / 적 최대 ' + s.maxEnemySpeed.toFixed(2),
    '적이 구멍 위에 있던 시간 비율 ' + (s.enemyTicks > 0 ? (100 * s.enemyHoleTicks / s.enemyTicks).toFixed(1) + '%' : '-') +
      ' / 자원 고갈 상태 ' + (s.exhaustedTicks / cfg.tickHz).toFixed(1) + '초',
  ];
  return lines.join('\n');
}
