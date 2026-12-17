// 자동 시험용 봇. 사람 플레이가 아니다.
import { isFloor } from '../../src/sim/grid.js';
import { modeSpec, SLOT_MODES } from '../../src/sim/rules.js';

const SPIN_NEAR = 2.0;   // 자동 입력이 회전을 쓰는 거리(칸). 일반 적이 닿는 띠의 바깥 끝(2.15칸) 바로 안쪽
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

const OUT = () => ({ mx: 0, my: 0, cx: 0, cy: 0, e: false, lmb: false, rmb: false, uiBlock: false, slot: 0, wheel: 0 });

// 기본 봇: 가까운 적에게 던지고, 적이 가까우면 물러난다.
export function basicBot(state, tickIdx) {
  const p = state.player, h = state.hand;
  const ne = nearestEnemy(state);
  const out = OUT(); out.cx = p.x + 3; out.cy = p.y;
  if (p.status !== 'alive') return out;
  const threat = ne && ne.d < 3.5;
  if (p.moveLock) return out;
  const mv = safeMove(state, threat);
  if (threat) { out.mx = mv[0]; out.my = mv[1]; }
  const target = ne ? ne.e : null;
  const act = tickIdx % 3 === 0;                 // 사람처럼 입력 간격을 둔다
  if (target) { out.cx = target.x; out.cy = target.y; }
  if (h.state === 'held') { if (target && act && ne.d < 9) out.lmb = true; }
  else if (h.state === 'empty' && target && act) out.lmb = true;
  return out;
}

// 회피 전용 봇: 공격하지 않고 도망만 다닌다.
export function evadeBot(state) {
  const p = state.player;
  const out = OUT(); out.cx = p.x + 3; out.cy = p.y;
  if (p.status !== 'alive' || p.moveLock) return out;
  const mv = safeMove(state, state.enemies.length > 0);
  out.mx = mv[0]; out.my = mv[1];
  return out;
}

// 이동 사격 봇: 계속 움직이며(구멍·벽·적을 피해), 이미 겨눈 적은 다시 쏘지 않는다.
// 90초 런을 끝까지 돌려 보는 용도의 자동 입력이다. 사람 플레이가 아니다.
// style: 'normal' 일반 공격만 | 'skill' 가진 방식(회전 또는 관통)만 | 'smart' 회전은 표적 둘레에 적이 뭉쳐 있을 때, 관통은 적이 줄지어 있거나 고속 적을 겨눌 때 쓰고 아니면 일반.
// 방식 전환 키는 던지기 직전에만 누른다.
export function makeKiteBot(style) {
  const sty = style || 'normal';
  const claims = new Map();           // 적 id → 그 적을 향한 발판이 도착할 때까지의 시각
  let lastDir = DIRS[0], tgtId = -1;
  return function kiteBot(state, tickIdx) {
    const p = state.player, h = state.hand, g = state.grid, cfg = state.cfg;
    const out = OUT(); out.cx = p.x + 3; out.cy = p.y;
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
    // 공격 방식 고르기(자동 입력)
    const skill = state.owned.spin ? 'spin' : 'pierce';
    let want = 'normal';
    if (sty === 'skill') want = skill;
    else if (sty === 'smart') {
      const sp = modeSpec(cfg, skill), ux = (target.x - p.x) / td, uy = (target.y - p.y) / td;
      let n = 0;
      for (const e of state.enemies) {
        if (skill === 'spin') { if (e.entered && Math.hypot(e.x - p.x, e.y - p.y) < SPIN_NEAR) n++; continue; }   // 회전: 내 둘레 가까이에 붙은 적
        const ox = e.x - p.x, oy = e.y - p.y, along = ox * ux + oy * uy;
        if (along > 0 && along < sp.range && Math.abs(ox * uy - oy * ux) < sp.radius + e.r + 0.4) n++;      // 관통: 조준선 가까이에 줄지은 적
      }
      if (skill === 'spin') { if (n >= 2) want = skill; }
      else if (td <= sp.range - 0.5 && (n >= 2 || target.type === 'fast')) want = skill;
    }
    const ready = h.state === 'held' && state.time >= state.fireReadyAt;
    if (want !== state.mode && (sty !== 'smart' || ready)) out.slot = SLOT_MODES.indexOf(want);
    const spec = modeSpec(cfg, state.mode);
    // 회전은 직선으로 날지 않는다: 표적이 내 둘레(SPIN_NEAR) 안에 들어왔을 때 표적 쪽에서 시작하게 쏜다
    const reach = spec.orbit ? SPIN_NEAR : spec.range - 0.5, flight = spec.orbit ? 0.3 : td / spec.speed;
    const lead = spec.orbit ? 0 : td / spec.speed, dt = 1 / cfg.tickHz;
    const ax = target.x + (target.x - target.px) / dt * lead, ay = target.y + (target.y - target.py) / dt * lead;
    const act = tickIdx % 3 === 0;
    out.cx = ax; out.cy = ay;
    if (h.state === 'held') {
      if (act && td <= reach && state.time >= state.fireReadyAt && state.tiles[h.tileId].lastTick < state.tick + 1) {
        out.lmb = true;
        // 이 한 발로 죽을 적만 "이미 겨눈 적"으로 기억한다(여러 발이 필요한 적은 계속 쏜다)
        if (target.hp <= spec.dmg[0]) claims.set(target.id, state.time + flight + 0.12);
      }
    } else if (h.state === 'empty') {
      if (act && state.candidate) out.lmb = true;
    }
    return out;
  };
}

// 파편·예비 발판을 쓰는 봇(P2-B 측정용 자동 입력). 이동 사격 봇의 입력에 아래를 덧붙인다. 사람 플레이가 아니다.
// use: 'ignore' 덧붙이지 않음(지나가다 닿은 파편만 주워진다) | 'use' 빈손이고 적이 4칸 안이면 Q로 예비를 든다, 사방이 구멍이면 F로 한 칸을 놓는다
//      | 'collect' use에 더해, 4.5칸 안에 적이 없으면 6칸 안의 가장 가까운 더미 쪽으로 걷는다(구멍은 피한다)
export function makeShardBot(style, use) {
  const kite = makeKiteBot(style);
  return function shardBot(state, tickIdx) {
    const out = kite(state, tickIdx);
    const p = state.player, g = state.grid, h = state.hand;
    if (use === 'ignore' || p.status !== 'alive') return out;
    let nd = Infinity;
    for (const e of state.enemies) if (e.entered) nd = Math.min(nd, Math.hypot(e.x - p.x, e.y - p.y));
    const pcx = Math.floor(p.x), pcy = Math.floor(p.y);
    if (state.reserve.length > 0) {
      const nb = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      if (nb.every((d) => !isFloor(g, pcx + d[0], pcy + d[1]))) {       // 한 칸 섬: 바깥 바닥과 닿는 이웃 구멍에 F
        for (const d of nb) {
          const cx = pcx + d[0], cy = pcy + d[1];
          if (cx < 0 || cy < 0 || cx >= g.w || cy >= g.h) continue;
          if (nb.some((q) => (cx + q[0] !== pcx || cy + q[1] !== pcy) && isFloor(g, cx + q[0], cy + q[1]))) { out.cx = cx + 0.5; out.cy = cy + 0.5; out.f = true; out.lmb = false; return out; }
        }
      }
      if (h.state === 'empty' && nd < 4 && tickIdx % 3 === 0) { out.q = true; out.lmb = false; }
    }
    if (use === 'collect' && nd > 4.5 && !p.moveLock) {
      let best = null, bd = 6;
      for (let cy = Math.max(0, pcy - 6); cy <= Math.min(g.h - 1, pcy + 6); cy++) for (let cx = Math.max(0, pcx - 6); cx <= Math.min(g.w - 1, pcx + 6); cx++) {
        if (!state.piles[cy * g.w + cx]) continue;
        const d = Math.hypot(cx + 0.5 - p.x, cy + 0.5 - p.y);
        if (d < bd) { bd = d; best = [cx + 0.5, cy + 0.5]; }
      }
      if (best) {
        const mx = Math.sign(Math.round((best[0] - p.x) * 2)), my = Math.sign(Math.round((best[1] - p.y) * 2)), len = Math.hypot(mx, my) || 1;
        const fl = (x, y) => isFloor(g, Math.floor(x), Math.floor(y));
        let ok = mx !== 0 || my !== 0;
        for (const s of [0.35, 0.7, 1.1]) if (!fl(p.x + mx / len * s, p.y + my / len * s) || !fl(p.x + mx / len * s, p.y) || !fl(p.x, p.y + my / len * s)) ok = false;
        if (ok) { out.mx = mx; out.my = my; }
      }
    }
    return out;
  };
}
