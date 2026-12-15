// LAST FLOOR P1 — 모든 수치는 여기 한 곳에 둔다. ID는 docs/P1_PLAN.md §6.1의 N-번호.
export const BUILD_ID = 'p1-b2';

export const DEFAULT_CONFIG = Object.freeze({
  tickHz: 60,              // N-01 고정
  mapW: 20, mapH: 20,      // N-02 고정
  seed: 20261215,          // N-04
  startCx: 9, startCy: 9,  // N-05

  playerSpeed: 4.5,        // N-10 칸/초
  accelTime: 0.04,         // N-11 초
  playerRadius: 0.30,      // N-12 칸
  playerMaxHp: 100,        // N-13

  fallGrace: 0.10,         // N-21 초
  fallDamagePct: 35,       // N-22 최대 HP의 %
  fallAnimTime: 0.40,      // N-23 초
  respawnInvuln: 1.0,      // N-24 초
  respawnSearch: 3,        // N-25 칸(격자 거리)

  harvestRange: 2.0,       // N-30 칸(중심 간 직선 거리), 설치 사거리(N-32)도 같은 값
  harvestTime: 0.18,       // N-31 초
  holdCap: 1,              // N-34 고정
  forwardGuard: 1.6,       // N-35 칸
  inputBuffer: 0.15,       // N-36 초
  harvestRangeSlack: 0.9,  // N-37 칸 (조정 1라운드: 0.5 → 0.9, 범위 0~1.0)

  projSpeed: 18,           // N-40 칸/초
  projRange: 9,            // N-41 칸
  projDamage: 110,         // N-42
  fireInterval: 0.30,      // N-43 초
  projRadius: 0.25,        // N-44 칸
  c2AimLock: false,        // N-45 (false = 발사 시점 커서). true는 봇 비교 측정 전용

  enemySpeedPct: 70,       // N-50 플레이어 대비 %
  enemyRadius: 0.35,       // N-51 칸
  enemyHp: 100,            // N-52
  contactDamage: 10,       // N-53
  hitInvuln: 0.6,          // N-54 초
  enemyCap: 40,            // N-56
  spawnStart: 2.0,         // N-57 초
  spawnEnd: 1.0,           // N-57 초
  spawnRamp: 60,           // N-57 초
  spawnWarn: 2.0,          // N-58 초
  sliceLength: 90,         // N-59 초
  holeSlowMult: 0.70,      // N-61 (프리셋 holeSlow가 켜졌을 때만)

  camViewW: 16, camViewH: 9, // N-70 칸
  camWideH: 12,              // N-70 범위(세로 9~13) 안의 넓은 추적 K2. 가로는 16:9 비례(21.33칸)
  arenaMargin: 1,            // 외곽 벽 두께(표시용) 칸
  minimapPitch: 6,           // N-73 px (1080p 기준)
  hitStopMs: 50,             // N-74 시각 전용
  shakePx: 3,                // N-75 (1080p 기준)
});

// 프리셋: 재시작 시에만 적용된다.
export const DEFAULT_PRESET = Object.freeze({
  mode: 'slice',     // 'slice' 90초 런 | 'practice' 적 없는 연습
  input: 'A',        // 'A' | 'B' | 'C1' | 'C2'
  camera: 'K1',      // 'K1' 추적 16×9 | 'K2' 추적(넓게) 세로 12칸 | 'K3' 전체 고정
  fall: 'F2',        // 'F1' 즉시 패배 | 'F2' 피해 후 복귀
  holeSlow: false,   // 선택 실험
  terrain: false,    // 선택 실험: 구멍이 미리 있는 초기 상태
  startCx: null, startCy: null, // null이면 N-05
});

export function makeConfig(overrides) {
  return Object.freeze(Object.assign({}, DEFAULT_CONFIG, overrides || {}));
}
export function makePreset(overrides) {
  return Object.freeze(Object.assign({}, DEFAULT_PRESET, overrides || {}));
}
