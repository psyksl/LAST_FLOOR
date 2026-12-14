// 런 상태 생성. 같은 (cfg, preset)이면 항상 같은 초기 상태가 나온다.
import { createGrid, terrainHoleAt, isFloor } from './grid.js';
import { makeRng } from './rng.js';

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
export function buildSpawnSchedule(cfg) {
  const rng = makeRng(cfg.seed);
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
    out.push({ t, door: bag.pop() });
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
      pendingFire: false, fireBufferAt: -99, clickBufferAt: -99,
      lockAimX: 0, lockAimY: 0,
    },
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
