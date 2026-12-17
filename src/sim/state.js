// 런 상태 생성. 같은 (cfg, preset)이면 항상 같은 초기 상태가 나온다.
import { createGrid, terrainHoleAt, isFloor } from './grid.js';
import { makeRng } from './rng.js';
import { enemyTypeAt } from './rules.js';

export function doorList(cfg) {
  const w = cfg.mapW, h = cfg.mapH;
  return [
    { id: 0, side: 'N', x: w / 2, y: -0.5 },
    { id: 1, side: 'E', x: w + 0.5, y: h / 2 },
    { id: 2, side: 'S', x: w / 2, y: h + 0.5 },
    { id: 3, side: 'W', x: -0.5, y: h / 2 },
  ];
}

// 스폰 일정은 런 시작 시 미리 만든다(R2-03). 플레이 내용의 영향을 받지 않는다.
// 적 종류는 별도의 난수열로 정한다(문과 시각의 일정은 P1과 같게 유지된다).
export function buildSpawnSchedule(cfg) {
  const rng = makeRng(cfg.seed), typeRng = makeRng((cfg.seed ^ 0x9E3779B9) >>> 0);
  const out = [];
  let bag = [];
  let t = cfg.spawnWarn; // 첫 스폰도 예고 시간을 지킨다
  while (t < cfg.sliceLength - 1e-9) {
    if (bag.length === 0) {
      bag = [0, 1, 2, 3];
      for (let i = bag.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = bag[i]; bag[i] = bag[j]; bag[j] = tmp;
      }
    }
    out.push({ t, door: bag.pop(), type: enemyTypeAt(cfg, t, typeRng()) });
    const k = Math.min(1, t / cfg.spawnRamp);
    t += cfg.spawnStart + (cfg.spawnEnd - cfg.spawnStart) * k;
  }
  return out;
}

export function emptyStats() {
  return {
    shots: 0, hits: 0, misses: 0, kills: 0,
    harvestManual: 0, harvestAuto: 0, harvestFails: {}, harvestCancels: {},
    places: 0, placeFails: {}, undoneHarvests: 0,
    cycleTimes: [], falls: [], chainFalls: 0,
    contactDamage: 0, fallDamage: 0, contactHits: 0,
    cursorTravelCells: 0,
    maxPlayerSpeed: 0, maxEnemySpeed: 0,
    enemyTicks: 0, enemyHoleTicks: 0,
    exhaustedTicks: 0, spawned: 0,
    autoHarvestThenFall: 0,
    // P2-A: 방식별 기록(shots 투척, shotsHit 한 마리 이상 맞힌 투척, hits 맞힌 횟수, kills 처치), 한 발 다중 처치, 종류별 등장·처치
    byMode: { normal: { shots: 0, shotsHit: 0, hits: 0, kills: 0 }, spin: { shots: 0, shotsHit: 0, hits: 0, kills: 0 }, pierce: { shots: 0, shotsHit: 0, hits: 0, kills: 0 } },
    multiKillShots: 0, bestMultiKill: 0, modeSwitches: 0,
    // 회전이 끝난 이유(hits 네 번째 명중, time 한 바퀴 끝, fall 회전 중 추락). p2-a3부터 맵 밖으로 나가도 끝나지 않는다
    spinEnds: { hits: 0, time: 0, fall: 0 },
    spawnedByType: { normal: 0, fast: 0, heavy: 0 }, killsByType: { normal: 0, fast: 0, heavy: 0 },
    // P2-B 파편 장부와 예비 발판 기록(P2_PLAN 5.3). made = lostHole + lostOut + lostHarvest + craftSpent + 지갑 + 바닥 더미
    shards: { broken: 0, made: 0, lostHole: 0, lostOut: 0, lostHarvest: 0, harvestLossCells: [], picked: 0, craftSpent: 0, crafted: 0, firstCraftAt: -1,
      capBlocks: 0, capBlockedShards: 0, loads: 0, loadFails: {}, fPlaces: 0, fPlaceFails: {}, usedFire: 0, usedPlace: 0 },
  };
}

export function createState(cfg, preset) {
  const made = createGrid(cfg.mapW, cfg.mapH, preset.terrain ? terrainHoleAt : null);
  const grid = made.grid, tiles = made.tiles;
  let scx = preset.startCx == null ? cfg.startCx : preset.startCx;
  let scy = preset.startCy == null ? cfg.startCy : preset.startCy;
  if (!isFloor(grid, scx, scy)) { scx = cfg.startCx; scy = cfg.startCy; }
  return {
    cfg, preset,
    tick: 0, time: 0,
    grid, tiles,
    initialTiles: tiles.length,
    doors: doorList(cfg),
    player: {
      x: scx + 0.5, y: scy + 0.5, px: scx + 0.5, py: scy + 0.5,
      vx: 0, vy: 0, hp: cfg.playerMaxHp,
      aimX: 1, aimY: 0,
      status: 'alive',           // 'alive' | 'falling' | 'dead'
      danger: false, dangerT: 0,
      lastSafeCx: scx, lastSafeCy: scy,
      fallT: 0,
      contactInvulnUntil: -1, fallInvulnUntil: -1,
      moveLock: false, lastRespawnAt: -99,
    },
    hand: {
      state: 'empty',            // 'empty' | 'harvesting' | 'held'
      tileId: -1, cx: -1, cy: -1, t0: 0, auto: false,
      fireBufferAt: -99, fromReserve: false,
    },
    // 공격 방식: 일반(1번)과 관통(4번)을 처음부터 가진다. 회전(2번)은 P3 재검토 항목이라 시험 전용 설정으로만 켜진다(V5-21)
    mode: 'normal',
    owned: { normal: true, spin: preset.spin === true, pierce: true },
    // 예비 발판(발판 ID, 먼저 만든 것부터 쓴다)과 파편. piles = 칸별 바닥 더미, capMark = 상한에 막힌 더미 표시(중복 집계 방지)
    reserve: [], wallet: 0,
    piles: new Uint16Array(cfg.mapW * cfg.mapH), capMark: new Uint8Array(cfg.mapW * cfg.mapH),
    fireReadyAt: 0, lastLaunchAt: -1,
    cursorX: scx + 1.5, cursorY: scy + 0.5,
    candidate: null, placePreview: null,
    projectiles: [], enemies: [], nextEnemyId: 1,
    schedule: preset.mode === 'slice' ? buildSpawnSchedule(cfg) : [],
    spawnIdx: 0,
    events: [],
    stats: emptyStats(),
    over: false, overReason: '', completed: false,
    lastAutoHarvest: { cx: -1, cy: -1, at: -99 },
  };
}
