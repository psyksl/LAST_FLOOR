// p1-b2 동일성 시험(T-A00)용 도구: 규칙 상태 요약, 시드 고정 자동 입력, 입력 기록의 저장 형식.
// 자동 입력이며 사람 플레이가 아니다. src/를 가져오지 않는다(옛 코드와 새 코드에 똑같이 쓰기 위해).
import { createHash } from 'node:crypto';

const PLAYER_KEYS = ['x', 'y', 'px', 'py', 'vx', 'vy', 'hp', 'aimX', 'aimY', 'status', 'danger', 'dangerT',
  'lastSafeCx', 'lastSafeCy', 'fallT', 'contactInvulnUntil', 'fallInvulnUntil', 'moveLock', 'lastRespawnAt'];
const HAND_KEYS = ['state', 'tileId', 'cx', 'cy', 't0', 'auto', 'fireBufferAt'];
const PROJ_KEYS = ['x', 'y', 'px', 'py', 'dx', 'dy', 'dist', 'tileId', 'bornAt'];
const ENEMY_KEYS = ['id', 'x', 'y', 'px', 'py', 'hp', 'entered', 'hitAt', 'bornAt', 'door'];
const TILE_KEYS = ['state', 'cx', 'cy', 'lastTick', 'originCx', 'originCy', 'harvestedAt'];
// p1-b2의 통계 항목. 새 빌드가 더한 항목은 비교하지 않는다.
export const B2_STAT_KEYS = ['shots', 'hits', 'misses', 'kills', 'harvestManual', 'harvestAuto', 'harvestFails', 'harvestCancels',
  'places', 'placeFails', 'undoneHarvests', 'cycleTimes', 'falls', 'chainFalls', 'contactDamage', 'fallDamage', 'contactHits',
  'maxPlayerSpeed', 'maxEnemySpeed', 'enemyTicks', 'enemyHoleTicks', 'exhaustedTicks', 'spawned', 'autoHarvestThenFall'];
// p1-b2에 있던 규칙 사건. 알림(hint)처럼 표현만 다루는 사건은 세지 않는다.
export const B2_EVENT_TYPES = ['fire', 'hit', 'kill', 'miss', 'place', 'hurt', 'fall', 'respawn', 'harvestStart', 'harvestDone',
  'harvestCancel', 'harvestFail', 'placeFail', 'spawn', 'danger', 'saved', 'over'];

function pick(obj, keys) { const o = {}; for (const k of keys) o[k] = obj[k]; return o; }
function sortedObj(obj) { const o = {}; for (const k of Object.keys(obj).sort()) o[k] = obj[k]; return o; }

// 규칙 상태(위치, HP, 발판, 적, 통계). 화면·소리·HUD 값은 넣지 않는다.
export function ruleState(state) {
  const st = pick(state.stats, B2_STAT_KEYS);
  st.harvestFails = sortedObj(st.harvestFails); st.harvestCancels = sortedObj(st.harvestCancels); st.placeFails = sortedObj(st.placeFails);
  return {
    tick: state.tick, time: state.time, over: state.over, overReason: state.overReason, completed: state.completed,
    player: pick(state.player, PLAYER_KEYS), hand: pick(state.hand, HAND_KEYS),
    fireReadyAt: state.fireReadyAt, lastLaunchAt: state.lastLaunchAt, cursorX: state.cursorX, cursorY: state.cursorY,
    candidate: state.candidate ? [state.candidate.cx, state.candidate.cy] : null,
    placePreview: state.placePreview ? [state.placePreview.cx, state.placePreview.cy, state.placePreview.ok, state.placePreview.reason] : null,
    projectiles: state.projectiles.map((q) => pick(q, PROJ_KEYS)),
    enemies: state.enemies.map((e) => pick(e, ENEMY_KEYS)),
    nextEnemyId: state.nextEnemyId, spawnIdx: state.spawnIdx,
    tiles: state.tiles.map((t) => pick(t, TILE_KEYS)),
    gridTile: Array.from(state.grid.tile), holeSince: Array.from(state.grid.holeSince),
    lastAutoHarvest: pick(state.lastAutoHarvest, ['cx', 'cy', 'at']),
    stats: st,
  };
}
export function hashOf(value) { return createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 24); }

// 사람이 읽을 요약(어긋났을 때 어디가 다른지 보기 위한 것)
export function brief(state) {
  let floor = 0; for (const t of state.tiles) if (t.state === 'FLOOR') floor++;
  const s = state.stats, p = state.player;
  return { tick: state.tick, reason: state.overReason, hp: p.hp, x: +p.x.toFixed(4), y: +p.y.toFixed(4), floor, enemies: state.enemies.length,
    shots: s.shots, hits: s.hits, kills: s.kills, places: s.places, falls: s.falls.length, harvests: s.harvestManual + s.harvestAuto, contactHits: s.contactHits };
}

function mulberry(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 시드 고정 자동 입력. 상태에서는 플레이어 위치만 읽는다(커서를 플레이어 근처에 두어 설치·정밀 채취가 실제로 일어나게 한다).
export function makeScriptedInput(seed, o) {
  const opt = Object.assign({ idle: 0.45, maxSeg: 40, pL: 0.06, pR: 0.02, pE: 0.012, reach: 3.2 }, o || {});
  const rnd = mulberry(seed);
  let mx = 0, my = 0, left = 0, ox = 1.5, oy = 0, tx = 1.5, ty = 0;
  return function scripted(state) {
    if (left <= 0) {
      if (rnd() < opt.idle) { mx = 0; my = 0; } else { mx = Math.floor(rnd() * 3) - 1; my = Math.floor(rnd() * 3) - 1; }
      left = 3 + Math.floor(rnd() * opt.maxSeg);
    }
    left--;
    if (rnd() < 0.04) { const a = rnd() * Math.PI * 2, r = rnd() * opt.reach; tx = Math.cos(a) * r; ty = Math.sin(a) * r; }
    ox += (tx - ox) * 0.25; oy += (ty - oy) * 0.25;
    return { mx, my, cx: state.player.x + ox, cy: state.player.y + oy,
      e: rnd() < opt.pE, lmb: rnd() < opt.pL, rmb: rnd() < opt.pR, uiBlock: rnd() < 0.01 };
  };
}

// 입력 기록 저장 형식: 틱마다 1바이트(이동·버튼) + 커서 좌표 2개(64비트 실수)를 base64로.
export function encodeLog(log) {
  const n = log.length, flags = new Uint8Array(n), cur = new Float64Array(n * 2);
  for (let i = 0; i < n; i++) {
    const a = log[i];
    flags[i] = (a.mx + 1) | ((a.my + 1) << 2) | (a.e ? 16 : 0) | (a.lmb ? 32 : 0) | (a.rmb ? 64 : 0) | (a.uiBlock ? 128 : 0);
    cur[i * 2] = a.cx; cur[i * 2 + 1] = a.cy;
  }
  return { n, flags: Buffer.from(flags.buffer).toString('base64'), cursor: Buffer.from(cur.buffer).toString('base64') };
}
export function decodeLog(enc) {
  const fb = Buffer.from(enc.flags, 'base64'), cb = Buffer.from(enc.cursor, 'base64');
  const flags = new Uint8Array(fb.buffer, fb.byteOffset, enc.n);
  const cur = new Float64Array(cb.buffer.slice(cb.byteOffset, cb.byteOffset + enc.n * 16));
  const out = new Array(enc.n);
  for (let i = 0; i < enc.n; i++) {
    const f = flags[i];
    out[i] = { mx: (f & 3) - 1, my: ((f >> 2) & 3) - 1, cx: cur[i * 2], cy: cur[i * 2 + 1], e: !!(f & 16), lmb: !!(f & 32), rmb: !!(f & 64), uiBlock: !!(f & 128) };
  }
  return out;
}

// 동일성 시험의 런 목록. 옛 코드로 기준을 만들 때와 새 코드로 비교할 때 같은 목록을 쓴다.
export const IDENTITY_RUNS = [
  { name: 'bot-kite-기본시드', kind: 'log', bot: 'kite', cfg: {}, preset: {} },
  { name: 'bot-kite-구멍감속', kind: 'log', bot: 'kite', cfg: { seed: 20269134 }, preset: { holeSlow: true } },
  { name: 'bot-kite-지형', kind: 'log', bot: 'kite', cfg: { seed: 20277053 }, preset: { terrain: true } },
  { name: 'bot-basic', kind: 'log', bot: 'basic', cfg: { seed: 20284972 }, preset: {} },
  { name: 'scripted-1', kind: 'scripted', seed: 101, cfg: {}, preset: {} },
  { name: 'scripted-2', kind: 'scripted', seed: 202, cfg: { seed: 777 }, preset: {} },
  { name: 'scripted-3-구멍감속', kind: 'scripted', seed: 303, cfg: { seed: 4242 }, preset: { holeSlow: true } },
  { name: 'scripted-4-지형', kind: 'scripted', seed: 404, cfg: { seed: 99 }, preset: { terrain: true } },
  // 오래 버티는 런: 체력을 크게, 추락 피해를 작게 해서 90초 동안 채취·설치·추락·접촉이 계속 일어나게 한다(시험용 수치)
  { name: 'scripted-5-장기', kind: 'scripted', seed: 505, cfg: { seed: 31337, playerMaxHp: 100000, fallDamagePct: 0.02 }, preset: {} },
  { name: 'scripted-6-장기-공격위주', kind: 'scripted', seed: 606, opt: { idle: 0.25, pL: 0.12, pR: 0.01 }, cfg: { seed: 5150, playerMaxHp: 100000, fallDamagePct: 0.02 }, preset: {} },
  { name: 'scripted-7-장기-설치위주', kind: 'scripted', seed: 707, opt: { idle: 0.6, pL: 0.05, pR: 0.06, pE: 0.03 }, cfg: { seed: 8086, playerMaxHp: 100000, fallDamagePct: 0.02 }, preset: { holeSlow: true } },
  { name: 'scripted-8-연습', kind: 'scripted', seed: 808, ticks: 2400, cfg: {}, preset: { mode: 'practice' } },
];
export const CHECK_EVERY = 300;

// 런 하나를 끝까지 돌리고 중간 점검 해시와 최종 해시를 돌려준다.
// api = { makeConfig, makePreset, createState, step }, inputFn(state, tickIdx) → 입력.
export function playRun(api, cfgO, presetO, inputFn, maxTicks, onTick) {
  const st = api.createState(api.makeConfig(cfgO), api.makePreset(presetO));
  const checks = [], events = {};
  let rolling = '';
  let i = 0;
  while (!st.over && i < maxTicks) {
    const a = inputFn(st, i);
    if (onTick) onTick(a);
    const ev = api.step(st, a);
    for (const e of ev) if (B2_EVENT_TYPES.indexOf(e.type) >= 0) events[e.type] = (events[e.type] || 0) + 1;
    i++;
    if (i % CHECK_EVERY === 0) { rolling = hashOf([rolling, ruleState(st)]); checks.push(rolling); }
  }
  return { ticks: i, checks, final: hashOf([rolling, ruleState(st), sortedObj(events)]), events: sortedObj(events), brief: brief(st), state: st };
}
