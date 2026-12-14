// 자동 시험용 봇. 사람 플레이가 아니다.
import { isFloor } from '../../src/sim/grid.js';
import { harvestBlockReason } from '../../src/sim/rules.js';

const DIRS = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

function nearestEnemy(state) {
  const p = state.player;
  let best = null, bd = Infinity;
  for (const e of state.enemies) {
    const d = Math.hypot(e.x - p.x, e.y - p.y);
    if (d < bd) { bd = d; best = e; }
  }
  return best ? { e: best, d: bd } : null;
}

// 구멍을 피해 가장 가까운 적에게서 멀어지는 방향
function safeMove(state, threat) {
  const p = state.player, g = state.grid;
  let best = DIRS[0], bs = -Infinity;
  for (const d of DIRS) {
    const len = Math.hypot(d[0], d[1]) || 1;
    const ux = d[0] / len, uy = d[1] / len;
    let ok = true;
    for (const s of [0.35, 0.7, 1.1]) {
      const x = p.x + ux * s, y = p.y + uy * s;
      if (!isFloor(g, Math.floor(x), Math.floor(y))) { ok = false; break; }
      if (d[0] !== 0 && d[1] !== 0) {
        if (!isFloor(g, Math.floor(x), Math.floor(p.y)) || !isFloor(g, Math.floor(p.x), Math.floor(y))) { ok = false; break; }
      }
    }
    if (!ok) continue;
    const nx = p.x + ux * 0.8, ny = p.y + uy * 0.8;
    let score = 0;
    if (threat) {
      let minD = Infinity;
      for (const e of state.enemies) minD = Math.min(minD, Math.hypot(e.x - nx, e.y - ny));
      score = minD;
    }
    score -= Math.hypot(nx - 10, ny - 10) * 0.05;   // 중앙 선호(벽에 갇히지 않게)
    if (d[0] === 0 && d[1] === 0) score -= 0.01;
    if (score > bs) { bs = score; best = d; }
  }
  return best;
}

// 기본 봇: 가까운 적에게 던지고, 적이 가까우면 물러난다.
export function basicBot(state, tickIdx) {
  const p = state.player, h = state.hand, mode = state.preset.input;
  const ne = nearestEnemy(state);
  const out = { mx: 0, my: 0, cx: p.x + 3, cy: p.y, e: false, lmb: false, rmb: false, uiBlock: false };
  if (p.status !== 'alive') return out;
  const threat = ne && ne.d < 3.5;
  if (p.moveLock) return out;
  const mv = safeMove(state, threat);
  if (threat) { out.mx = mv[0]; out.my = mv[1]; }
  const target = ne ? ne.e : null;
  const act = tickIdx % 3 === 0;                 // 사람처럼 입력 간격을 둔다
  if (h.state === 'held') {
    if (target) { out.cx = target.x; out.cy = target.y; if (act && ne.d < 9) out.lmb = true; }
  } else if (h.state === 'empty' && target) {
    if (mode === 'A' || mode === 'B') {
      // 적 쪽의 채취 가능한 칸을 직접 가리킨다
      let best = null, bd = Infinity;
      for (let cy = Math.floor(p.y) - 2; cy <= Math.floor(p.y) + 2; cy++) {
        for (let cx = Math.floor(p.x) - 2; cx <= Math.floor(p.x) + 2; cx++) {
          if (harvestBlockReason(state, cx, cy, 0) !== '') continue;
          const d = Math.hypot(cx + 0.5 - target.x, cy + 0.5 - target.y);
          if (d < bd) { bd = d; best = { cx, cy }; }
        }
      }
      if (best) { out.cx = best.cx + 0.5; out.cy = best.cy + 0.5; if (act) { if (mode === 'A') out.e = true; else out.lmb = true; } }
    } else {
      out.cx = target.x; out.cy = target.y;
      if (act) out.lmb = true;
    }
  } else if (target) { out.cx = target.x; out.cy = target.y; }
  return out;
}

// 회피 전용 봇: 공격하지 않고 도망만 다닌다.
export function evadeBot(state) {
  const p = state.player;
  const out = { mx: 0, my: 0, cx: p.x + 3, cy: p.y, e: false, lmb: false, rmb: false, uiBlock: false };
  if (p.status !== 'alive' || p.moveLock) return out;
  const mv = safeMove(state, state.enemies.length > 0);
  out.mx = mv[0]; out.my = mv[1];
  return out;
}

// 이동 사격 봇: 계속 움직이며(구멍·벽·적을 피해), 이미 겨눈 적은 다시 쏘지 않는다.
// 90초 런을 끝까지 돌려 보는 용도의 자동 입력이다. 사람 플레이가 아니다.
export function makeKiteBot() {
  const claims = new Map();           // 적 id → 그 적을 향한 발판이 도착할 때까지의 시각
  let lastDir = DIRS[0], tgtId = -1;
  return function kiteBot(state, tickIdx) {
    const p = state.player, h = state.hand, g = state.grid, cfg = state.cfg, mode = state.preset.input;
    const out = { mx: 0, my: 0, cx: p.x + 3, cy: p.y, e: false, lmb: false, rmb: false, uiBlock: false };
    if (p.status !== 'alive') return out;
    const fl = (x, y) => isFloor(g, Math.floor(x), Math.floor(y));
    // 이동
    let nd = Infinity;
    for (const e of state.enemies) nd = Math.min(nd, Math.hypot(e.x - p.x, e.y - p.y));
    if (!p.moveLock && state.enemies.length > 0) {
      let best = DIRS[0], bs = -Infinity;
      for (const d of DIRS) {
        const len = Math.hypot(d[0], d[1]) || 1, ux = d[0] / len, uy = d[1] / len;
        let ok = true;
        if (d[0] !== 0 || d[1] !== 0) {
          for (const s of [0.35, 0.7, 1.1, 1.6]) {
            const x = p.x + ux * s, y = p.y + uy * s;
            if (!fl(x, y) || (d[0] !== 0 && d[1] !== 0 && (!fl(x, p.y) || !fl(p.x, y)))) { ok = false; break; }
          }
        }
        if (!ok) continue;
        const nx = p.x + ux * 1.5, ny = p.y + uy * 1.5;
        let minD = 7;
        for (const e of state.enemies) minD = Math.min(minD, Math.hypot(e.x - nx, e.y - ny));
        let open = 0;
        for (let cy = Math.floor(ny) - 2; cy <= Math.floor(ny) + 2; cy++) for (let cx = Math.floor(nx) - 2; cx <= Math.floor(nx) + 2; cx++) if (isFloor(g, cx, cy)) open++;
        const wall = Math.min(3, nx, ny, cfg.mapW - nx, cfg.mapH - ny);
        const score = minD * 1.5 + open * 0.12 + wall * 0.5 + (d === lastDir ? 0.35 : 0) - (d[0] === 0 && d[1] === 0 ? 2.0 : 0);
        if (score > bs) { bs = score; best = d; }
      }
      lastDir = best; out.mx = best[0]; out.my = best[1];
    }
    // 표적: 아직 겨누지 않은 가장 가까운 적
    for (const [id, until] of claims) if (until < state.time) claims.delete(id);
    let target = null, td = Infinity;
    if (h.state !== 'empty' && tgtId >= 0) {          // 채취 중·보유 중에는 겨누던 적을 유지한다
      for (const e of state.enemies) if (e.id === tgtId) { target = e; td = Math.hypot(e.x - p.x, e.y - p.y); }
    }
    if (!target) {
      for (const e of state.enemies) {
        if (!e.entered || claims.has(e.id)) continue;
        const d = Math.hypot(e.x - p.x, e.y - p.y);
        if (d < td) { td = d; target = e; }
      }
    }
    if (!target || td > 8.5) { tgtId = -1; return out; }
    tgtId = target.id;
    const lead = td / cfg.projSpeed, dt = 1 / cfg.tickHz;
    const ax = target.x + (target.x - target.px) / dt * lead, ay = target.y + (target.y - target.py) / dt * lead;
    const act = tickIdx % 3 === 0;
    const claim = (extra) => claims.set(target.id, state.time + extra + td / cfg.projSpeed + 0.12);
    if (h.state === 'held') {
      out.cx = ax; out.cy = ay;
      if (act && state.time >= state.fireReadyAt && state.tiles[h.tileId].lastTick < state.tick + 1) { out.lmb = true; claim(0); }
    } else if (h.state === 'empty') {
      if (mode === 'A' || mode === 'B') {
        const len = Math.hypot(out.mx, out.my) || 1, ux = out.mx / len, uy = out.my / len;
        let best = null, bd = Infinity;
        for (let cy = Math.floor(p.y) - 2; cy <= Math.floor(p.y) + 2; cy++) {
          for (let cx = Math.floor(p.x) - 2; cx <= Math.floor(p.x) + 2; cx++) {
            if (harvestBlockReason(state, cx, cy, 0) !== '') continue;
            if ((out.mx || out.my) && (cx + 0.5 - p.x) * ux + (cy + 0.5 - p.y) * uy > 0.2) continue;   // 가는 길은 파지 않는다
            const d = Math.hypot(cx + 0.5 - target.x, cy + 0.5 - target.y);
            if (d < bd) { bd = d; best = { cx, cy }; }
          }
        }
        if (best) { out.cx = best.cx + 0.5; out.cy = best.cy + 0.5; if (act) { if (mode === 'A') out.e = true; else out.lmb = true; } }
      } else {
        out.cx = ax; out.cy = ay;
        if (act && state.candidate) { out.lmb = true; if (mode === 'C2') claim(cfg.harvestTime + 0.05); }
      }
    } else { out.cx = ax; out.cy = ay; }
    return out;
  };
}
