// 격자. 칸은 반열림 구간 [n, n+1) — 경계선 위의 점은 좌표가 큰 쪽 칸에 속한다.
export const HOLE = -1;

// 지형 시나리오(R2-04): 같은 20x20 맵에서 일부 구멍이 미리 있는 초기 상태.
// 중앙 섬(1칸 폭 다리 2개), 섬 안의 갈림길, 막다른 반도.
export function terrainHoleAt(cx, cy) {
  const ring = (cx >= 4 && cx <= 15 && cy === 4) ||
    (cx >= 4 && cx <= 15 && cy >= 15 && cy <= 17) ||
    (cy >= 4 && cy <= 17 && cx === 4) ||
    (cy >= 4 && cy <= 17 && cx === 15);
  const bridge = (cx === 9 && cy === 4) || (cx === 15 && cy === 10);
  const peninsula = cx === 8 && (cy === 15 || cy === 16);
  const fork = cy === 11 && cx >= 7 && cx <= 12;
  return (ring && !bridge && !peninsula) || fork;
}

export function createGrid(w, h, holeFn) {
  const n = w * h;
  const g = {
    w, h,
    tile: new Int32Array(n),          // 발판 ID 또는 HOLE
    fixed: new Uint8Array(n),         // 1 = 채취 불가(문턱 등)
    inactive: new Uint8Array(n),      // 1 = 원래 비활성(설치·채취 불가)
    holeSince: new Float64Array(n),   // 구멍이 된 시각(초), 초기 구멍은 -1
  };
  const tiles = [];
  for (let cy = 0; cy < h; cy++) {
    for (let cx = 0; cx < w; cx++) {
      const i = cy * w + cx;
      g.holeSince[i] = -1;
      if (holeFn && holeFn(cx, cy)) { g.tile[i] = HOLE; continue; }
      const id = tiles.length;
      tiles.push({ id, state: 'FLOOR', cx, cy, lastTick: -1, originCx: cx, originCy: cy, harvestedAt: -99 });
      g.tile[i] = id;
    }
  }
  return { grid: g, tiles };
}

export function inBounds(g, cx, cy) { return cx >= 0 && cy >= 0 && cx < g.w && cy < g.h; }
export function cellIndex(g, cx, cy) { return cy * g.w + cx; }
export function isFloor(g, cx, cy) {
  return inBounds(g, cx, cy) && g.tile[cy * g.w + cx] !== HOLE;
}
export function isHole(g, cx, cy) {
  return inBounds(g, cx, cy) && g.tile[cy * g.w + cx] === HOLE && !g.inactive[cy * g.w + cx];
}
export function cellOf(v) { return Math.floor(v); }
