// 판정 규칙(순수 함수). docs/P1_PLAN.md §6.2, §6.3, §16.
import { HOLE, inBounds, isFloor, cellOf } from './grid.js';

export function distToCellCenter(px, py, cx, cy) {
  return Math.hypot(cx + 0.5 - px, cy + 0.5 - py);
}

// 수동(E) 기준 채취 가능 여부. 실패 사유 문자열 또는 '' (가능).
export function harvestBlockReason(state, cx, cy, extraRange) {
  const g = state.grid, p = state.player;
  if (!inBounds(g, cx, cy)) return 'bounds';
  const i = cy * g.w + cx;
  if (g.tile[i] === HOLE) return 'notFloor';
  if (g.fixed[i] || g.inactive[i]) return 'fixed';
  if (cx === cellOf(p.x) && cy === cellOf(p.y)) return 'support';
  if (cx === p.lastSafeCx && cy === p.lastSafeCy) return 'support';
  if (distToCellCenter(p.x, p.y, cx, cy) > state.cfg.harvestRange + (extraRange || 0) + 1e-9) return 'range';
  return '';
}

// 전방 보호 구간이 지나는 칸인지(자동 채취 전용). dir은 단위 벡터.
export function inForwardGuard(state, cx, cy, dirX, dirY) {
  const p = state.player, cfg = state.cfg;
  const r = cfg.playerRadius, L = cfg.forwardGuard;
  const nx = -dirY, ny = dirX;
  for (let s = 0; s <= L + 1e-9; s += 0.1) {
    const bx = p.x + dirX * s, by = p.y + dirY * s;
    for (let k = -1; k <= 1; k++) {
      if (cellOf(bx + nx * r * k) === cx && cellOf(by + ny * r * k) === cy) return true;
    }
  }
  return false;
}

// 현재 실제 이동 방향(잔류 속도 포함). 거의 정지면 null.
export function moveDir(state) {
  const p = state.player;
  const sp = Math.hypot(p.vx, p.vy);
  if (sp < state.cfg.playerSpeed * 0.05) return null;
  return { x: p.vx / sp, y: p.vy / sp };
}

// 자동 후보: 전방 보호 후 커서에 가장 가까운 채취 가능 칸.
// 동률: 플레이어에 가까운 칸 → 행 번호 작은 칸 → 열 번호 작은 칸.
export function smartCandidate(state, cursorX, cursorY) {
  const p = state.player, g = state.grid, R = state.cfg.harvestRange;
  const dir = moveDir(state);
  let best = null, bestD = Infinity, bestP = Infinity;
  const x0 = Math.max(0, cellOf(p.x - R - 1)), x1 = Math.min(g.w - 1, cellOf(p.x + R + 1));
  const y0 = Math.max(0, cellOf(p.y - R - 1)), y1 = Math.min(g.h - 1, cellOf(p.y + R + 1));
  for (let cy = y0; cy <= y1; cy++) {
    for (let cx = x0; cx <= x1; cx++) {
      if (harvestBlockReason(state, cx, cy, 0) !== '') continue;
      if (dir && inForwardGuard(state, cx, cy, dir.x, dir.y)) continue;
      const d = Math.hypot(cx + 0.5 - cursorX, cy + 0.5 - cursorY);
      const dp = distToCellCenter(p.x, p.y, cx, cy);
      if (d < bestD - 1e-9 || (Math.abs(d - bestD) <= 1e-9 && dp < bestP - 1e-9)) {
        best = { cx, cy }; bestD = d; bestP = dp;
      }
    }
  }
  return best;
}

// 설치 가능 여부. 실패 사유 또는 ''.
export function placeBlockReason(state, cx, cy, extraRange) {
  const g = state.grid, p = state.player;
  if (!inBounds(g, cx, cy)) return 'bounds';
  const i = cy * g.w + cx;
  if (g.inactive[i]) return 'bounds';
  if (g.tile[i] !== HOLE) return 'notHole';
  if (distToCellCenter(p.x, p.y, cx, cy) > state.cfg.harvestRange + (extraRange || 0) + 1e-9) return 'range';
  if (!(isFloor(g, cx + 1, cy) || isFloor(g, cx - 1, cy) || isFloor(g, cx, cy + 1) || isFloor(g, cx, cy - 1))) return 'noAdjacent';
  return '';
}

// 추락 유예 중 생존 인정 칸(해석 I-01): 직전 안전 칸, 그 칸과 변을 맞댄 칸,
// 대각선 칸 중 사이의 직교 칸 하나 이상이 FLOOR인 칸.
export function rescueAllowed(g, lsx, lsy, cx, cy) {
  const dx = cx - lsx, dy = cy - lsy;
  if (dx === 0 && dy === 0) return true;
  if (Math.abs(dx) > 1 || Math.abs(dy) > 1) return false;
  if (dx === 0 || dy === 0) return true;
  return isFloor(g, lsx + dx, lsy) || isFloor(g, lsx, lsy + dy);
}

// F2 복귀 칸: 직전 안전 칸 우선. 그 칸이 없어졌으면 그 칸과 변을 맞댄 FLOOR(북→동→남→서 순).
// 변으로 이어진 구역만 허용하므로 가장 가까운 후보는 항상 인접 칸이다. 없으면 null(패배).
// (N-25 탐색 한도는 인접 칸만 보므로 P1에서는 1로 충분하다.)
export function findRespawnCell(g, lsx, lsy) {
  if (isFloor(g, lsx, lsy)) return { cx: lsx, cy: lsy };
  const dirs = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  for (const d of dirs) {
    if (isFloor(g, lsx + d[0], lsy + d[1])) return { cx: lsx + d[0], cy: lsy + d[1] };
  }
  return null;
}
