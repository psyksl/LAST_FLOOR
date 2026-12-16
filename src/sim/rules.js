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

// ---------- 공격 방식과 적 종류 (P2_PLAN 4.2, 4.3) ----------
// 슬롯 번호(1~5) → 공격 방식. 3번과 5번은 P2에 없는 칸이다.
export const SLOT_MODES = [null, 'normal', 'spin', null, 'pierce', null];
export const MODE_ORDER = ['normal', 'spin', 'pierce'];

// 발사하는 순간에 발판에 기록할 값. dmg[i] = i번째로 맞은 적이 받는 피해.
export function modeSpec(cfg, mode) {
  if (mode === 'spin') {
    const dmg = [];
    for (let i = 0; i < cfg.spinMaxHits; i++) dmg.push(cfg.spinDamage);
    // 회전은 직선으로 날지 않는다. orbit = 나선 궤적(틱 수, 도는 각, 궤적 반경의 처음과 끝)
    return { dmg, radius: cfg.spinRadius, interval: cfg.spinInterval,
      orbit: { ticks: Math.max(1, Math.round(cfg.spinOrbitTime * cfg.tickHz)), sweep: cfg.spinOrbitDeg * Math.PI / 180, r0: cfg.spinOrbitR0, r1: cfg.spinOrbitR1 } };
  }
  if (mode === 'pierce') {
    return { dmg: [cfg.pierceDmg1, cfg.pierceDmg2, cfg.pierceDmg3, cfg.pierceDmg4],
      radius: cfg.pierceRadius, speed: cfg.pierceSpeed, range: cfg.pierceRange, interval: cfg.pierceInterval };
  }
  return { dmg: [cfg.projDamage], radius: cfg.projRadius, speed: cfg.projSpeed, range: cfg.projRange, interval: cfg.fireInterval };
}

// 나선 회전: 발사 뒤 k틱째에 발판 중심이 회전 중심(플레이어)에서 떨어진 위치. k는 소수여도 된다.
// 각은 화면에서 시계 방향으로 늘어난다(y가 아래로 커지는 좌표). 반경은 r0에서 r1까지 일정하게 넓어진다.
export function spinOffset(orbit, a0, k) {
  const f = k / orbit.ticks, a = a0 + orbit.sweep * f, r = orbit.r0 + (orbit.r1 - orbit.r0) * f;
  return { x: Math.cos(a) * r, y: Math.sin(a) * r };
}
export const ORBIT_SUB = 4;   // 나선 한 틱을 나누는 구간 수(곡선과 직선 구간의 차이가 0.001칸 아래가 된다)
// 조준 표시용: (px, py)에 서서 (ax, ay) 방향으로 회전을 쏘면 발판 중심이 지나갈 점들(처음 위치 포함, 틱마다 ORBIT_SUB개).
// 맵 밖으로 나가는 점에서 끊는다(실제 발판도 거기서 끝난다). 플레이어가 서 있을 때의 실제 궤적과 같다.
export function spinPreviewPath(cfg, px, py, ax, ay) {
  const orbit = modeSpec(cfg, 'spin').orbit, a0 = Math.atan2(ay, ax), pts = [];
  for (let i = 0; i <= orbit.ticks * ORBIT_SUB; i++) {
    const o = spinOffset(orbit, a0, i / ORBIT_SUB), x = px + o.x, y = py + o.y;
    pts.push({ x, y });
    if (i > 0 && (x < 0 || y < 0 || x > cfg.mapW || y > cfg.mapH)) break;
  }
  return pts;
}

// 적 종류별 수치. 속도에는 안전 상한을 건다(어떤 설정에서도 플레이어보다 느리다).
export function enemySpec(cfg, type) {
  let hp = cfg.enemyHp, contact = cfg.contactDamage, r = cfg.enemyRadius, speed = cfg.playerSpeed * cfg.enemySpeedPct / 100;
  if (type === 'fast') { hp = cfg.fastHp; contact = cfg.fastContact; r = cfg.fastRadius; speed = cfg.fastSpeed; }
  else if (type === 'heavy') { hp = cfg.heavyHp; contact = cfg.heavyContact; r = cfg.heavyRadius; speed = cfg.heavySpeed; }
  return { hp, contact, r, speed: Math.min(speed, cfg.playerSpeed * cfg.enemySpeedCapPct / 100) };
}

// 시험 런의 시각 t에 등장할 적 종류. u는 0 이상 1 미만의 난수.
export function enemyTypeAt(cfg, t, u) {
  let fast = 0, heavy = 0;
  if (t >= cfg.mixT2) { fast = cfg.mixFast3; heavy = cfg.mixHeavy3; }
  else if (t >= cfg.mixT1) fast = cfg.mixFast2;
  const k = u * 100;
  if (k < heavy) return 'heavy';
  if (k < heavy + fast) return 'fast';
  return 'normal';
}
