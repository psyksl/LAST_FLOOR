// 한 틱 진행. DOM·Canvas에 접근하지 않는다. 같은 입력열이면 항상 같은 결과.
// 입력: { mx, my (-1|0|1), cx, cy (커서 월드 좌표), e, lmb, rmb (이번 틱에 눌림), uiBlock,
//         slot (이번 틱에 누른 공격 슬롯 번호 1~5, 없으면 0), wheel (휠: +1 다음, -1 이전, 없으면 0),
//         q (예비 발판 장전), f (예비 발판 직접 설치) }
import { HOLE, inBounds, isFloor, cellOf } from './grid.js';
import {
  harvestBlockReason, inForwardGuard, moveDir, smartCandidate,
  placeBlockReason, rescueAllowed, findRespawnCell,
  SLOT_MODES, MODE_ORDER, modeSpec, enemySpec, spinOffset, ORBIT_SUB, inMap,
} from './rules.js';

const EPS = 1e-9;

function emit(state, type, data) {
  const ev = data || {};
  ev.type = type;
  state.events.push(ev);
}
function bump(obj, key) { obj[key] = (obj[key] || 0) + 1; }

// ---------- 예약 취소 (일시정지, 포커스 이탈, 추락) ----------
export function cancelPending(state) {
  state.hand.fireBufferAt = -99;
}

function resetHand(h) {
  h.state = 'empty'; h.tileId = -1; h.cx = -1; h.cy = -1; h.auto = false;
  h.fireBufferAt = -99; h.fromReserve = false;
}

// ---------- 공격 방식 전환 (즉시. 채취 중이든 들고 있든 된다. 날아가는 발판에는 영향 없음) ----------
function switchMode(state, inp) {
  let next = state.mode;
  if (inp.slot >= 1 && inp.slot <= 5) {
    const m = SLOT_MODES[inp.slot];
    // 회전(2번)은 P2에서 얻을 방법이 없으므로 3·5번과 같은 빈 칸이다(V5-21)
    if (!m || (m === 'spin' && !state.owned.spin)) { emit(state, 'hint', { reason: 'slotNone' }); return; }
    if (!state.owned[m]) { emit(state, 'hint', { reason: 'slotLocked' }); return; }
    next = m;
  } else if (inp.wheel) {
    const have = MODE_ORDER.filter((m) => state.owned[m]);   // 휠은 가진 방식만 돈다
    const i = have.indexOf(state.mode), n = have.length;
    next = have[((i + (inp.wheel > 0 ? 1 : -1)) % n + n) % n];
  }
  if (next === state.mode) return;
  state.mode = next;
  state.stats.modeSwitches++;
  emit(state, 'modeSwitch', { mode: next });
}

// ---------- 이동 ----------
function movePlayer(state, inp, dt) {
  const p = state.player, cfg = state.cfg;
  let ix = inp.mx || 0, iy = inp.my || 0;
  if (p.moveLock) {
    if (ix === 0 && iy === 0) p.moveLock = false;
    ix = 0; iy = 0;
  }
  const len = Math.hypot(ix, iy);
  let tx = 0, ty = 0;
  if (len > 0) { tx = ix / len * cfg.playerSpeed; ty = iy / len * cfg.playerSpeed; }
  const dvx = tx - p.vx, dvy = ty - p.vy;
  const dv = Math.hypot(dvx, dvy);
  const maxDv = cfg.accelTime > 0 ? cfg.playerSpeed * dt / cfg.accelTime : Infinity;
  if (dv <= maxDv) { p.vx = tx; p.vy = ty; }
  else { p.vx += dvx / dv * maxDv; p.vy += dvy / dv * maxDv; }
  p.x += p.vx * dt; p.y += p.vy * dt;
  const r = cfg.playerRadius;
  if (p.x < r) { p.x = r; p.vx = 0; }
  if (p.x > cfg.mapW - r) { p.x = cfg.mapW - r; p.vx = 0; }
  if (p.y < r) { p.y = r; p.vy = 0; }
  if (p.y > cfg.mapH - r) { p.y = cfg.mapH - r; p.vy = 0; }
}

// ---------- 지지 판정과 추락 ----------
function confirmFall(state) {
  const p = state.player, cfg = state.cfg, g = state.grid, h = state.hand;
  const cx = cellOf(p.x), cy = cellOf(p.y);
  let selfRecent = false;
  if (inBounds(g, cx, cy)) {
    const since = g.holeSince[cy * g.w + cx];
    selfRecent = since >= 0 && state.time - since <= 2.0;
  }
  const chain = state.time - p.lastRespawnAt <= 2.0;
  state.stats.falls.push({ t: +state.time.toFixed(2), cx, cy, selfRecent, chain });
  if (chain) state.stats.chainFalls++;
  const la = state.lastAutoHarvest;
  if (la.cx === cx && la.cy === cy && state.time - la.at <= 2.0) state.stats.autoHarvestThenFall++;
  // 예약 취소. 채취 중이던 것은 취소(무소모), 이미 든 발판은 보유 유지.
  if (h.state === 'harvesting') {
    bump(state.stats.harvestCancels, 'fall');
    resetHand(h);
  } else cancelPending(state);
  p.danger = false; p.dangerT = 0; p.vx = 0; p.vy = 0;
  const dmg = cfg.playerMaxHp * cfg.fallDamagePct / 100;
  p.hp -= dmg; state.stats.fallDamage += dmg;
  if (p.hp <= EPS) {
    p.hp = 0; p.status = 'dead';
    state.over = true; state.overReason = 'fall';
    emit(state, 'fall', { fatal: true });
    return;
  }
  p.status = 'falling'; p.fallT = 0;
  emit(state, 'fall', { fatal: false });
}

function updateFalling(state, dt) {
  const p = state.player, cfg = state.cfg;
  p.fallT += dt;
  if (p.fallT < cfg.fallAnimTime - EPS) return;
  const c = findRespawnCell(state.grid, p.lastSafeCx, p.lastSafeCy);
  if (!c) {
    p.status = 'dead'; state.over = true; state.overReason = 'fall';
    return;
  }
  p.x = c.cx + 0.5; p.y = c.cy + 0.5; p.px = p.x; p.py = p.y;
  p.vx = 0; p.vy = 0;
  p.lastSafeCx = c.cx; p.lastSafeCy = c.cy;
  p.status = 'alive'; p.danger = false; p.dangerT = 0;
  p.fallInvulnUntil = state.time + cfg.respawnInvuln;
  p.moveLock = true;
  p.lastRespawnAt = state.time;
  emit(state, 'respawn', {});
}

function updateSupport(state, dt) {
  const p = state.player, g = state.grid, cfg = state.cfg;
  const cx = cellOf(p.x), cy = cellOf(p.y);
  const onFloor = isFloor(g, cx, cy);
  if (!p.danger) {
    if (onFloor) {
      if (cx !== p.lastSafeCx || cy !== p.lastSafeCy) {
        // 대각선 점 접촉(직교 칸 둘 다 구멍)은 통로가 아니다.
        if (!rescueAllowed(g, p.lastSafeCx, p.lastSafeCy, cx, cy)) { confirmFall(state); return; }
        p.lastSafeCx = cx; p.lastSafeCy = cy;
      }
    } else {
      p.danger = true; p.dangerT = 0;
      emit(state, 'danger', {});
      if (cfg.fallGrace <= EPS) confirmFall(state);
    }
  } else {
    p.dangerT += dt;
    if (onFloor) {
      if (rescueAllowed(g, p.lastSafeCx, p.lastSafeCy, cx, cy)) {
        p.danger = false; p.dangerT = 0;
        p.lastSafeCx = cx; p.lastSafeCy = cy;
        emit(state, 'saved', {});
      } else confirmFall(state);
    } else if (p.dangerT >= cfg.fallGrace - EPS) confirmFall(state);
  }
}

// ---------- 채취·설치·발사 ----------
function startHarvest(state, cx, cy, auto) {
  const h = state.hand, g = state.grid;
  h.state = 'harvesting';
  h.tileId = g.tile[cy * g.w + cx];
  h.cx = cx; h.cy = cy; h.t0 = state.time; h.auto = auto;
  h.fireBufferAt = -99;
  emit(state, 'harvestStart', { cx, cy, auto });
}

function completeHarvest(state) {
  const h = state.hand, g = state.grid, cfg = state.cfg;
  const cx = h.cx, cy = h.cy, i = cy * g.w + cx;
  let reason = '';
  if (g.tile[i] !== h.tileId || h.tileId === HOLE) reason = 'gone';
  else reason = harvestBlockReason(state, cx, cy, cfg.harvestRangeSlack);
  if (reason === '' && h.auto) {
    const dir = moveDir(state);
    if (dir && inForwardGuard(state, cx, cy, dir.x, dir.y)) reason = 'forward';
  }
  const tile = reason === '' ? state.tiles[h.tileId] : null;
  if (tile && tile.lastTick === state.tick) reason = 'busy';
  if (reason !== '') {
    bump(state.stats.harvestCancels, reason);
    emit(state, 'harvestCancel', { cx, cy, reason });
    resetHand(h);
    return;
  }
  g.tile[i] = HOLE; g.holeSince[i] = state.time;
  if (state.piles[i] > 0) {
    // 더미가 놓인 칸을 뜯으면 더미도 사라진다(채취 손실)
    const sh = state.stats.shards, n = state.piles[i];
    sh.lostHarvest += n; sh.harvestLossCells.push({ cx, cy, n });
    state.piles[i] = 0; state.capMark[i] = 0;
    emit(state, 'pileLost', { cx, cy, n });
  }
  tile.state = 'HELD'; tile.lastTick = state.tick;
  tile.originCx = cx; tile.originCy = cy; tile.harvestedAt = state.time;
  h.state = 'held';
  if (h.auto) { state.stats.harvestAuto++; state.lastAutoHarvest = { cx, cy, at: state.time }; }
  else state.stats.harvestManual++;
  emit(state, 'harvestDone', { cx, cy, auto: h.auto });
}

function tryPlace(state) {
  const h = state.hand, g = state.grid;
  if (h.state !== 'held') {
    if (h.state === 'empty') emit(state, 'hint', { reason: 'nothingHeld' });
    return;
  }
  const tile = state.tiles[h.tileId];
  // 채취가 끝난 바로 그 틱에는 설치하지 않는다(발판 한 틱 1회 전이). 무소모로 거절하고 알린다(점검 항목 Q-A1).
  if (tile.lastTick === state.tick) { emit(state, 'hint', { reason: 'justPicked' }); return; }
  const cx = cellOf(state.cursorX), cy = cellOf(state.cursorY);
  const pv = state.placePreview;
  const reason = placeBlockReason(state, cx, cy, shownTol(state, pv && pv.ok ? pv : null, cx, cy));
  if (reason !== '') {
    bump(state.stats.placeFails, reason);
    emit(state, 'placeFail', { cx, cy, reason });
    return;
  }
  const i = cy * g.w + cx;
  g.tile[i] = tile.id; g.holeSince[i] = -1;
  tile.state = 'FLOOR'; tile.cx = cx; tile.cy = cy; tile.lastTick = state.tick;
  state.stats.places++;
  if (h.fromReserve) state.stats.shards.usedPlace++;
  if (cx === tile.originCx && cy === tile.originCy && state.time - tile.harvestedAt <= 1.5) state.stats.undoneHarvests++;
  resetHand(h);
  emit(state, 'place', { cx, cy });
}

function canFireNow(state) {
  const h = state.hand;
  if (h.state !== 'held') return false;
  if (state.time < state.fireReadyAt - EPS) return false;
  return state.tiles[h.tileId].lastTick < state.tick;
}

function fire(state) {
  const h = state.hand, p = state.player, cfg = state.cfg;
  const tile = state.tiles[h.tileId];
  let dx = state.cursorX - p.x, dy = state.cursorY - p.y;
  let len = Math.hypot(dx, dy);
  if (len < 1e-6) { dx = p.aimX; dy = p.aimY; len = Math.hypot(dx, dy) || 1; }
  dx /= len; dy /= len;
  tile.state = 'IN_FLIGHT'; tile.lastTick = state.tick;
  // 발사하는 순간의 방식·피해·반경·사거리·속도·최대 타격 수를 발판에 기록한다. 나중의 방식 전환은 영향이 없다.
  const mode = state.mode, spec = modeSpec(cfg, mode);
  const pr = { x: p.x, y: p.y, px: p.x, py: p.y, dx, dy, dist: 0, tileId: tile.id, bornAt: state.time,
    mode, dmg: spec.dmg, radius: spec.radius, speed: spec.speed, range: spec.range, maxHits: spec.dmg.length, hitIds: [], kills: 0 };
  if (spec.orbit) {
    // 회전: 시작 각과 궤적 값을 발사 순간에 기록한다. 중심(cx, cy)은 틱마다 플레이어 위치를 따라간다.
    pr.orbit = spec.orbit; pr.a0 = Math.atan2(dy, dx); pr.k = 0; pr.cx = p.x; pr.cy = p.y;
    const o = spinOffset(pr.orbit, pr.a0, 0);
    pr.x = pr.px = p.x + o.x; pr.y = pr.py = p.y + o.y;
    pr.dx = -dy; pr.dy = dx;        // 나아가는 방향(시계 방향 접선). 표시와 타격 방향에 쓴다
  }
  state.projectiles.push(pr);
  if (h.fromReserve) state.stats.shards.usedFire++;
  resetHand(h);
  state.fireReadyAt = state.time + spec.interval;   // 대기 타이머는 하나. 방금 쏜 방식의 대기 시간이 적용된다
  state.stats.shots++; state.stats.byMode[mode].shots++;
  if (state.lastLaunchAt >= 0) state.stats.cycleTimes.push(+(state.time - state.lastLaunchAt).toFixed(3));
  state.lastLaunchAt = state.time;
  emit(state, 'fire', { dx, dy, mode });
}

// 표시된 후보·설치 미리보기는 직전 틱 끝의 위치로 계산한 것이고, 입력은 이번 틱의 이동 뒤에 처리한다.
// 화면에 표시됐던 바로 그 칸에 한해 이번 틱의 실제 이동분(최대 한 틱 거리)만큼 사거리를 너그럽게 본다.
// 표시된 적 없는 칸에는 적용하지 않는다(사거리 2.0칸 규칙 유지). 결함 D-01, 해석 I-06.
function shownTol(state, shown, cx, cy) {
  if (!shown || shown.cx !== cx || shown.cy !== cy) return 0;
  const p = state.player;
  return Math.min(Math.hypot(p.x - p.px, p.y - p.py), state.cfg.playerSpeed / state.cfg.tickHz) + EPS;
}

// 빈손 좌클릭(입력 C1): 화면에 강조된 후보(직전 틱 끝에 계산된 것)를 채취하기 시작한다. 발사는 다음 클릭.
function emptyHandClick(state) {
  const cand = state.candidate;
  if (!cand) { bump(state.stats.harvestFails, 'noTarget'); emit(state, 'harvestFail', { reason: 'noTarget' }); return; }
  const reason = harvestBlockReason(state, cand.cx, cand.cy, shownTol(state, cand, cand.cx, cand.cy));
  if (reason !== '') { bump(state.stats.harvestFails, reason); emit(state, 'harvestFail', { cx: cand.cx, cy: cand.cy, reason }); return; }
  startHarvest(state, cand.cx, cand.cy, true);
}

function tryHarvestManual(state) {
  const h = state.hand;
  if (h.state === 'held') { emit(state, 'hint', { reason: 'alreadyHeld' }); return; }
  if (h.state !== 'empty') return;
  const cx = cellOf(state.cursorX), cy = cellOf(state.cursorY);
  const reason = harvestBlockReason(state, cx, cy, shownTol(state, state.candidate, cx, cy));
  if (reason !== '') {
    bump(state.stats.harvestFails, reason);
    emit(state, 'harvestFail', { cx, cy, reason });
    return;
  }
  startHarvest(state, cx, cy, false);
}

// ---------- 예비 발판 (P2_PLAN 5.2) ----------
// Q: 빈손이고 채취 중이 아닐 때 예비 1장이 손으로 온다. 그 틱에는 쏘거나 설치할 수 없다(발판 한 틱 1회 전이).
function tryLoadReserve(state) {
  const h = state.hand, sh = state.stats.shards;
  const reason = h.state === 'held' ? 'alreadyHeld' : (h.state === 'harvesting' ? 'harvesting' : (state.reserve.length === 0 ? 'noReserve' : ''));
  if (reason !== '') { bump(sh.loadFails, reason); emit(state, 'hint', { reason: reason === 'alreadyHeld' ? 'alreadyHeld' : 'load_' + reason }); return; }
  const tile = state.tiles[state.reserve.shift()];
  tile.state = 'HELD'; tile.lastTick = state.tick;
  h.state = 'held'; h.tileId = tile.id; h.cx = -1; h.cy = -1; h.auto = false; h.fireBufferAt = -99; h.fromReserve = true;
  state.capMark.fill(0);
  sh.loads++;
  emit(state, 'reserveLoad', {});
}
// F: 커서가 가리킨 구멍에 예비 1장을 바로 놓는다. 조건은 우클릭 설치와 같다. 손에 든 발판과 무관하다.
function tryPlaceReserve(state) {
  const g = state.grid, sh = state.stats.shards;
  const cx = cellOf(state.cursorX), cy = cellOf(state.cursorY);
  const pv = state.placePreview;
  const reason = state.reserve.length === 0 ? 'noReserve' : placeBlockReason(state, cx, cy, shownTol(state, pv && pv.ok ? pv : null, cx, cy));
  if (reason !== '') { bump(sh.fPlaceFails, reason); emit(state, 'placeFail', { cx, cy, reason, reserve: true }); return; }
  const tile = state.tiles[state.reserve.shift()], i = cy * g.w + cx;
  g.tile[i] = tile.id; g.holeSince[i] = -1;
  tile.state = 'FLOOR'; tile.cx = cx; tile.cy = cy; tile.lastTick = state.tick;
  state.capMark.fill(0);
  sh.fPlaces++; sh.usedPlace++;
  emit(state, 'place', { cx, cy, reserve: true });
}

// ---------- 파편 (P2_PLAN 5.2, 5.3) ----------
// 발판의 비행이 끝난 자리에서 한 번 깨진다. 끝난 지점과 그 좌우(진행 방향의 수직)에 묶음으로 떨어지고,
// 정상 바닥이면 그 칸의 더미에 더해지며 구멍·맵 밖·비활성 칸이면 사라진다. 무작위는 없다.
function breakTile(state, pr) {
  const cfg = state.cfg, g = state.grid, sh = state.stats.shards;
  const nb = cfg.shardBundles, base = Math.floor(cfg.shardsPerTile / nb), extra = cfg.shardsPerTile - base * nb;
  const spots = [];
  for (let k = 0; k < nb; k++) {
    const n = base + (k < extra ? 1 : 0);
    if (n <= 0) continue;
    // k = 0 끝난 지점, 1 왼쪽, 2 오른쪽, 3 왼쪽 두 칸째 …
    const side = k === 0 ? 0 : (k % 2 ? -1 : 1) * Math.ceil(k / 2) * cfg.shardSpread;
    const x = pr.x - pr.dy * side, y = pr.y + pr.dx * side, cx = cellOf(x), cy = cellOf(y);
    let fate = 'pile';
    if (!inBounds(g, cx, cy) || g.inactive[cy * g.w + cx]) { fate = 'out'; sh.lostOut += n; }
    else if (g.tile[cy * g.w + cx] === HOLE) { fate = 'hole'; sh.lostHole += n; }
    else state.piles[cy * g.w + cx] += n;
    sh.made += n;
    spots.push({ x, y, cx, cy, n, fate });
  }
  sh.broken++;
  emit(state, 'break', { x: pr.x, y: pr.y, dx: pr.dx, dy: pr.dy, mode: pr.mode, hit: pr.hitIds.length > 0, spots });
}
// 지갑이 받을 수 있는 양: 예비에 남은 자리만큼 만들고도 제작비에 1개 모자란 데까지(예비가 가득이면 26개).
function walletRoom(state) {
  const cfg = state.cfg;
  return (cfg.reserveCap - state.reserve.length + 1) * cfg.craftCost - 1 - state.wallet;
}
// 흡수: 플레이어 중심이 정상 바닥 칸 위에 있을 때만. 반경 안의 더미를 가까운 것부터(같으면 행·열 순서) 그 틱에 가져온다.
// 그다음 제작: 지갑이 제작비 이상이고 예비에 자리가 있으면 한 틱에 1장.
function updateShards(state) {
  const p = state.player, g = state.grid, cfg = state.cfg, sh = state.stats.shards;
  if (p.status === 'alive' && !p.danger && isFloor(g, cellOf(p.x), cellOf(p.y))) {
    const R = cfg.absorbRadius, near = [];
    const x0 = Math.max(0, cellOf(p.x - R)), x1 = Math.min(g.w - 1, cellOf(p.x + R));
    const y0 = Math.max(0, cellOf(p.y - R)), y1 = Math.min(g.h - 1, cellOf(p.y + R));
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        if (state.piles[cy * g.w + cx] === 0) continue;
        const d = Math.hypot(cx + 0.5 - p.x, cy + 0.5 - p.y);
        if (d <= R + EPS) near.push({ cx, cy, d });
      }
    }
    near.sort((a, b) => a.d - b.d || a.cy - b.cy || a.cx - b.cx);
    for (const c of near) {
      const i = c.cy * g.w + c.cx, take = Math.min(state.piles[i], Math.max(0, walletRoom(state)));
      if (take > 0) {
        state.piles[i] -= take; state.wallet += take; sh.picked += take;
        emit(state, 'absorb', { cx: c.cx, cy: c.cy, n: take });
      }
      if (state.piles[i] === 0) state.capMark[i] = 0;
      else if (!state.capMark[i]) {
        // 상한에 막혀 남은 더미. 막힌 상태가 되는 순간에 한 번만 센다(사건 수와 파편 수를 따로. 점검 항목 Q-B1)
        state.capMark[i] = 1; sh.capBlocks++; sh.capBlockedShards += state.piles[i];
        emit(state, 'capBlocked', { cx: c.cx, cy: c.cy, n: state.piles[i] });
      }
    }
  }
  if (state.wallet >= cfg.craftCost && state.reserve.length < cfg.reserveCap && cfg.craftCost > 0) {
    const id = state.tiles.length;
    state.tiles.push({ id, state: 'RESERVE', cx: -1, cy: -1, lastTick: state.tick, originCx: -1, originCy: -1, harvestedAt: -99 });
    state.reserve.push(id);
    state.wallet -= cfg.craftCost; sh.craftSpent += cfg.craftCost; sh.crafted++;
    if (sh.firstCraftAt < 0) sh.firstCraftAt = state.time;
    emit(state, 'craft', { reserve: state.reserve.length });
  }
}

function handleActions(state, inp) {
  const h = state.hand, cfg = state.cfg;
  const blocked = !!inp.uiBlock;
  const pressE = !blocked && !!inp.e, pressL = !blocked && !!inp.lmb, pressR = !blocked && !!inp.rmb;
  const pressQ = !blocked && !!inp.q, pressF = !blocked && !!inp.f;
  // 0. 채취 완료 (FLOOR→HELD). 같은 틱에는 발사·설치하지 않는다.
  if (h.state === 'harvesting' && state.time - h.t0 >= cfg.harvestTime - EPS) completeHarvest(state);
  // 1. 설치
  if (pressR) tryPlace(state);
  // 1b. 예비 설치(F). 우클릭과 같은 틱이면 우클릭만 처리한다(한 틱에 설치 1건)
  else if (pressF) tryPlaceReserve(state);
  // 1c. 예비 장전(Q). 좌클릭보다 먼저 처리한다(같은 틱의 좌클릭은 선입력으로 남아 다음 틱에 발사된다)
  if (pressQ) tryLoadReserve(state);
  // 2. 공격
  if (pressL) {
    if (h.state === 'held') {
      if (canFireNow(state)) fire(state);
      else h.fireBufferAt = state.time;       // 대기시간·같은 틱: 선입력으로 기억
    } else if (h.state === 'harvesting') {
      h.fireBufferAt = state.time;            // 채취 중 클릭: 완료 후 발사 선입력
    } else emptyHandClick(state);
  }
  if (h.state === 'held' && canFireNow(state) && state.time - h.fireBufferAt <= cfg.inputBuffer + EPS) fire(state);
  // 3. 채취
  if (pressE) tryHarvestManual(state);
}

// ---------- 투사체 ----------
// 일반은 첫 적에서 끝난다. 관통은 최대 타격 수만큼 맞히거나 사거리 끝·맵 밖에서 끝난다(발판은 끝날 때 한 번만 SPENT).
// 회전은 플레이어 주위의 고정 반경 원을 한 바퀴 돌며 최대 타격 수·한 바퀴 끝·플레이어 추락 중 먼저 온 것에서 끝난다. 맵 밖 구간은 판정하지 않는다.
// 한 틱에 여러 적과 닿으면 가까운(경로에서 먼저 닿는) 순서, 같으면 ID가 작은 쪽이 먼저다. 같은 적은 한 발에 한 번만 맞는다.
// 이번 틱에 죽은 적은 틱이 끝날 때 치운다(같은 틱에 겹쳐 온 다른 발판은 그 적에 맞는다. p1-b2와 같다).

// (pr.x, pr.y)에서 (ux, uy) 방향으로 len만큼 가는 구간에서 가장 먼저 닿는, 아직 맞지 않은 적. 없으면 null.
function firstContact(state, pr, ux, uy, len) {
  let bestT = Infinity, bestE = null;
  for (const e of state.enemies) {
    if (pr.hitIds.length > 0 && pr.hitIds.indexOf(e.id) >= 0) continue;
    if (pr.orbit && !inMap(state.cfg, e.x, e.y)) continue;   // 회전은 맵 밖(문으로 들어오는 중)의 적을 맞히지 않는다
    const hitR = pr.radius + e.r;
    const ox = e.x - pr.x, oy = e.y - pr.y;
    const proj = ox * ux + oy * uy;
    const perp2 = ox * ox + oy * oy - proj * proj;
    if (perp2 > hitR * hitR) continue;
    const half = Math.sqrt(hitR * hitR - perp2);
    let t = proj - half;
    if (t < 0) { if (proj + half < 0) continue; t = 0; }
    if (t <= len + EPS && t < bestT) { bestT = t; bestE = e; }
  }
  return bestE ? { e: bestE, t: bestT } : null;
}
// 발판이 지금 위치에서 적 e를 맞힌다. 피해·처치·기록·알림. 최대 타격 수에 닿았으면 true.
function applyHit(state, pr, e, ux, uy) {
  const ms = state.stats.byMode[pr.mode];
  const dmg = pr.dmg[pr.hitIds.length];
  pr.hitIds.push(e.id);
  e.hp -= dmg; e.hitAt = state.time;
  state.stats.hits++; ms.hits++;
  if (pr.hitIds.length === 1) ms.shotsHit++;
  // hx, hy = 닿은 순간의 발판 위치(표시용)
  const info = { x: e.x, y: e.y, dx: ux, dy: uy, id: e.id, enemy: e.type, mode: pr.mode, dmg, hx: pr.x, hy: pr.y };
  if (e.hp <= 0 && !e.dead) {
    e.dead = true; state.stats.kills++; ms.kills++; state.stats.killsByType[e.type]++;
    pr.kills++;
    if (pr.kills === 2) state.stats.multiKillShots++;
    if (pr.kills > state.stats.bestMultiKill) state.stats.bestMultiKill = pr.kills;
    info.chain = pr.kills;     // 이 발판 한 장으로 잡은 수(표시용)
    emit(state, 'kill', info);
  } else emit(state, 'hit', info);
  return pr.hitIds.length >= pr.maxHits;
}

// 선분 (x, y) + u·t (0 ≤ t ≤ len) 가운데 맵 사각형 안에 있는 구간 [a, b]. 없으면 null.
function clipToMap(cfg, x, y, ux, uy, len) {
  let a = 0, b = len;
  for (const [p, d, hi] of [[x, ux, cfg.mapW], [y, uy, cfg.mapH]]) {
    if (Math.abs(d) < 1e-12) { if (p < 0 || p > hi) return null; continue; }
    a = Math.max(a, Math.min(-p / d, (hi - p) / d)); b = Math.min(b, Math.max(-p / d, (hi - p) / d));
  }
  return a <= b ? [a, b] : null;
}
// 회전 발판 한 틱. 끝났으면 이유('hits' | 'time' | 'fall'), 아니면 ''.
// 맵 밖으로 나가도 끝나지 않는다. 구간마다 맵 안쪽 부분만 충돌을 검사한다(밖에 있는 동안은 맞히지 않고, 다시 들어오면 맞힌다).
function moveOrbit(state, pr) {
  const p = state.player, cfg = state.cfg, o = pr.orbit;
  // 회전 중에 추락이 확정됐거나 쓰러졌으면 회전만 끝낸다(복귀 순간 궤적이 건너뛰며 맞히는 일을 막는다). 발판은 그대로 소모된다.
  if (p.status !== 'alive') return 'fall';
  const c0x = pr.cx, c0y = pr.cy, k0 = pr.k;
  for (let j = 1; j <= ORBIT_SUB; j++) {
    const f = j / ORBIT_SUB, off = spinOffset(o, pr.a0, k0 + f);
    const tx = c0x + (p.x - c0x) * f + off.x, ty = c0y + (p.y - c0y) * f + off.y;
    const full = Math.hypot(tx - pr.x, ty - pr.y);
    if (full > 1e-12) { pr.dx = (tx - pr.x) / full; pr.dy = (ty - pr.y) / full; }
    const seg = clipToMap(cfg, pr.x, pr.y, pr.dx, pr.dy, full);
    if (seg) {
      pr.x += pr.dx * seg[0]; pr.y += pr.dy * seg[0];
      let len = seg[1] - seg[0];
      for (;;) {
        const c = firstContact(state, pr, pr.dx, pr.dy, len);
        if (!c) break;
        pr.x += pr.dx * c.t; pr.y += pr.dy * c.t;
        if (applyHit(state, pr, c.e, pr.dx, pr.dy)) return 'hits';
        len = Math.max(0, len - c.t);
      }
    }
    pr.x = tx; pr.y = ty;
  }
  pr.k = k0 + 1; pr.cx = p.x; pr.cy = p.y;
  return pr.k >= o.ticks ? 'time' : '';
}

function updateProjectiles(state, dt) {
  const cfg = state.cfg, list = state.projectiles;
  for (let k = list.length - 1; k >= 0; k--) {
    const pr = list[k];
    pr.px = pr.x; pr.py = pr.y;
    // 이번 틱에 발사된 발판은 다음 틱부터 움직인다(발판 한 틱 1회 전이).
    const tile = state.tiles[pr.tileId];
    if (tile.lastTick === state.tick) continue;
    if (pr.orbit) {
      const why = moveOrbit(state, pr);
      if (why === '') continue;
      state.stats.spinEnds[why]++;
      if (pr.hitIds.length === 0) { state.stats.misses++; emit(state, 'miss', { x: pr.x, y: pr.y, mode: pr.mode, why }); }
      else if (why !== 'hits') emit(state, 'projEnd', { x: pr.x, y: pr.y, mode: pr.mode, why });
    } else {
      let len = Math.min(pr.speed * dt, pr.range - pr.dist);
      let ended = false;
      for (;;) {
        // 남은 이동 구간에서 가장 먼저 닿는 적을 찾는다(스윕).
        const c = firstContact(state, pr, pr.dx, pr.dy, len);
        if (!c) break;
        pr.x += pr.dx * c.t; pr.y += pr.dy * c.t;
        if (applyHit(state, pr, c.e, pr.dx, pr.dy)) { ended = true; break; }
        pr.dist += c.t; len = Math.max(0, len - c.t);
      }
      if (!ended) {
        pr.x += pr.dx * len; pr.y += pr.dy * len; pr.dist += len;
        const out = pr.x < 0 || pr.y < 0 || pr.x > cfg.mapW || pr.y > cfg.mapH;
        if (!out && pr.dist < pr.range - EPS) continue;
        if (pr.hitIds.length === 0) { state.stats.misses++; emit(state, 'miss', { x: pr.x, y: pr.y, mode: pr.mode }); }
        else emit(state, 'projEnd', { x: pr.x, y: pr.y, mode: pr.mode });
      }
    }
    breakTile(state, pr);
    tile.state = 'SPENT'; tile.lastTick = state.tick;
    list.splice(k, 1);
  }
  if (state.enemies.some((e) => e.dead)) state.enemies = state.enemies.filter((e) => !e.dead);
}

// ---------- 적 ----------
export function activeWarnings(state) {
  const out = [];
  for (let i = state.spawnIdx; i < state.schedule.length; i++) {
    const s = state.schedule[i];
    if (s.t - state.cfg.spawnWarn > state.time + EPS) break;
    out.push(s.door);
  }
  return out;
}

// 적 하나. 종류별 수치(HP, 반경, 속도, 접촉 피해)는 등장할 때 정해진다.
export function makeEnemy(state, type, x, y, door, entered) {
  const sp = enemySpec(state.cfg, type);
  return { id: state.nextEnemyId++, x, y, px: x, py: y, hp: sp.hp, maxHp: sp.hp, type, r: sp.r, speed: sp.speed, contact: sp.contact,
    entered: !!entered, dead: false, hitAt: -99, bornAt: state.time, door };
}

function updateSpawns(state) {
  const cfg = state.cfg;
  while (state.spawnIdx < state.schedule.length) {
    const s = state.schedule[state.spawnIdx];
    if (s.t > state.time + EPS) break;
    if (state.enemies.length >= cfg.enemyCap) break;   // 상한이면 대기(일정 순서 유지)
    const d = state.doors[s.door];
    state.enemies.push(makeEnemy(state, s.type, d.x, d.y, s.door, false));
    state.stats.spawned++; state.stats.spawnedByType[s.type]++;
    state.spawnIdx++;
    emit(state, 'spawn', { door: s.door, enemy: s.type });
  }
}

function updateEnemies(state, dt) {
  const cfg = state.cfg, p = state.player, g = state.grid, list = state.enemies;
  const n = list.length;
  const nx = new Array(n), ny = new Array(n), maxStep = new Array(n);
  for (let i = 0; i < n; i++) {
    const e = list[i];
    e.px = e.x; e.py = e.y;
    const base = e.speed, r = e.r;
    let sp = base;
    const overHole = inBounds(g, cellOf(e.x), cellOf(e.y)) && g.tile[cellOf(e.y) * g.w + cellOf(e.x)] === HOLE;
    state.stats.enemyTicks++;
    if (overHole) { state.stats.enemyHoleTicks++; if (state.preset.holeSlow) sp = base * cfg.holeSlowMult; }
    maxStep[i] = sp * dt;
    // 문 안쪽으로 곧게 들어온 뒤에 플레이어를 추적한다(벽을 가로지르지 않는다).
    let tx = p.x, ty = p.y;
    if (!e.entered) {
      const door = state.doors[e.door];
      tx = Math.min(cfg.mapW - r - 0.01, Math.max(r + 0.01, door.x));
      ty = Math.min(cfg.mapH - r - 0.01, Math.max(r + 0.01, door.y));
    }
    const dx = tx - e.x, dy = ty - e.y, d = Math.hypot(dx, dy);
    if (d > (e.entered ? 0.05 : 1e-6)) { nx[i] = e.x + dx / d * Math.min(maxStep[i], d); ny[i] = e.y + dy / d * Math.min(maxStep[i], d); }
    else { nx[i] = e.x; ny[i] = e.y; }
  }
  // 간단한 분리(겹침 완화). 상한과 감쇠를 둔다.
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const dx = nx[j] - nx[i], dy = ny[j] - ny[i];
      const d = Math.hypot(dx, dy), min = (list[i].r + list[j].r) * 0.9;
      if (d >= min) continue;
      let ux = 1, uy = 0;
      if (d > 1e-6) { ux = dx / d; uy = dy / d; } else { ux = Math.cos(list[i].id * 2.399); uy = Math.sin(list[i].id * 2.399); }
      const push = Math.min((min - d) * 0.25, 0.02);
      nx[i] -= ux * push; ny[i] -= uy * push;
      nx[j] += ux * push; ny[j] += uy * push;
    }
  }
  for (let i = 0; i < n; i++) {
    const e = list[i], r = e.r;
    // 한 틱 이동량은 어떤 경우에도 속도 상한을 넘지 않는다(U06).
    let mx = nx[i] - e.x, my = ny[i] - e.y;
    const m = Math.hypot(mx, my);
    if (m > maxStep[i]) { mx = mx / m * maxStep[i]; my = my / m * maxStep[i]; }
    e.x += mx; e.y += my;
    const inside = e.x >= r && e.x <= cfg.mapW - r && e.y >= r && e.y <= cfg.mapH - r;
    if (inside) e.entered = true;
    else if (e.entered) {
      e.x = Math.min(cfg.mapW - r, Math.max(r, e.x));
      e.y = Math.min(cfg.mapH - r, Math.max(r, e.y));
    }
    const sp = Math.hypot(e.x - e.px, e.y - e.py) / dt;
    if (sp > state.stats.maxEnemySpeed) state.stats.maxEnemySpeed = sp;
  }
  // 접촉 피해: 무적 시간당 1회. 밀치기 없음. 여러 적과 겹치면 접촉 피해가 가장 큰 적의 피해를 받는다.
  if (p.status === 'alive' && state.time >= p.contactInvulnUntil - EPS && state.time >= p.fallInvulnUntil - EPS) {
    let worst = null;
    for (const e of list) {
      if (Math.hypot(e.x - p.x, e.y - p.y) < cfg.playerRadius + e.r && (!worst || e.contact > worst.contact)) worst = e;
    }
    if (worst) {
      p.hp -= worst.contact;
      state.stats.contactDamage += worst.contact; state.stats.contactHits++;
      p.contactInvulnUntil = state.time + cfg.hitInvuln;
      emit(state, 'hurt', { dmg: worst.contact, enemy: worst.type });
      if (p.hp <= EPS) { p.hp = 0; p.status = 'dead'; state.over = true; state.overReason = 'hp'; }
    }
  }
}

// ---------- 표시용 후보 ----------
function updateCandidate(state) {
  const h = state.hand, p = state.player;
  state.candidate = null; state.placePreview = null;
  if (p.status !== 'alive') return;
  if (h.state === 'empty') {
    const c = smartCandidate(state, state.cursorX, state.cursorY);
    if (c) state.candidate = { cx: c.cx, cy: c.cy, auto: true };
  }
  // 설치 미리보기: 손의 발판(우클릭)과 예비 발판(F)이 같은 판정을 쓴다. 예비가 있으면 빈손이어도 표시한다
  if (h.state === 'held' || state.reserve.length > 0) {
    const cx = cellOf(state.cursorX), cy = cellOf(state.cursorY);
    if (inBounds(state.grid, cx, cy) && state.grid.tile[cy * state.grid.w + cx] === HOLE) {
      const reason = placeBlockReason(state, cx, cy);
      state.placePreview = { cx, cy, ok: reason === '', reason };
    }
  }
}

// 고갈 상태 기록(P1에서는 패배 처리하지 않는다).
function isExhausted(state) {
  const h = state.hand, p = state.player, g = state.grid;
  if (h.state !== 'empty' || state.projectiles.length > 0 || state.reserve.length > 0) return false;
  const x0 = Math.max(0, cellOf(p.x) - 3), x1 = Math.min(g.w - 1, cellOf(p.x) + 3);
  const y0 = Math.max(0, cellOf(p.y) - 3), y1 = Math.min(g.h - 1, cellOf(p.y) + 3);
  const lx = p.lastSafeCx, ly = p.lastSafeCy;
  for (let cy = y0; cy <= y1; cy++) {
    for (let cx = x0; cx <= x1; cx++) {
      if (!isFloor(g, cx, cy) || (cx === lx && cy === ly)) continue;
      if (Math.abs(cx - lx) + Math.abs(cy - ly) === 1) return false;   // 옮겨 설 수 있는 이웃 칸이 있다
      // 자기 칸 안의 어느 지점에서든 사거리 안에 드는 칸
      const nearX = Math.min(lx + 1, Math.max(lx, cx + 0.5)), nearY = Math.min(ly + 1, Math.max(ly, cy + 0.5));
      if (Math.hypot(cx + 0.5 - nearX, cy + 0.5 - nearY) <= state.cfg.harvestRange) return false;
    }
  }
  return true;
}

// ---------- 한 틱 ----------
export function step(state, inp) {
  state.events.length = 0;
  if (state.over) return state.events;
  const cfg = state.cfg, dt = 1 / cfg.tickHz, p = state.player;
  state.tick++;
  state.time = state.tick * dt;
  p.px = p.x; p.py = p.y;
  if (typeof inp.cx === 'number' && typeof inp.cy === 'number' && isFinite(inp.cx) && isFinite(inp.cy)) {
    state.cursorX = inp.cx; state.cursorY = inp.cy;
  }
  if (p.status !== 'dead' && (inp.slot || inp.wheel)) switchMode(state, inp);
  if (p.status === 'alive') {
    const ax = state.cursorX - p.x, ay = state.cursorY - p.y, al = Math.hypot(ax, ay);
    if (al > 1e-6) { p.aimX = ax / al; p.aimY = ay / al; }
    movePlayer(state, inp, dt);
    const sp = Math.hypot(p.x - p.px, p.y - p.py) / dt;
    if (sp > state.stats.maxPlayerSpeed) state.stats.maxPlayerSpeed = sp;
    updateSupport(state, dt);
  } else if (p.status === 'falling') {
    updateFalling(state, dt);
  }
  if (!state.over && p.status === 'alive') handleActions(state, inp);
  updateProjectiles(state, dt);
  if (!state.over) updateShards(state);
  if (!state.over && state.preset.mode === 'slice') updateSpawns(state);
  if (!state.over) updateEnemies(state, dt);
  updateCandidate(state);
  if (!state.over && state.tick % 15 === 0 && p.status === 'alive' && isExhausted(state)) state.stats.exhaustedTicks += 15;
  if (!state.over && state.preset.mode === 'slice' && state.time >= cfg.sliceLength - EPS) {
    state.over = true; state.overReason = 'time'; state.completed = true;
  }
  if (state.over) emit(state, 'over', { reason: state.overReason });
  return state.events;
}
