// LAST FLOOR — 모든 수치는 여기 한 곳에 둔다. ID는 docs/P1_PLAN.md §6.1과 docs/P2_PLAN.md의 N-번호.
export const BUILD_ID = 'p2-b1';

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

  // 공격 방식 [T] (P2_PLAN 4.2). 일반 = N-40~44
  projSpeed: 18,           // N-40 칸/초
  projRange: 9,            // N-41 칸
  projDamage: 110,         // N-42 (첫 적에서 끝남)
  fireInterval: 0.30,      // N-43 초 (발사 후 대기)
  projRadius: 0.25,        // N-44 칸
  // 회전 N-81 [변경 V5-19, p2-a3]: 발사한 방향에서 시작해 플레이어 주위를 같은 거리로 시계 방향 한 바퀴(빠른 휘두르기).
  // 모든 대상 같은 피해, 최대 spinMaxHits마리. 궤적 반경(발판 중심) spinOrbitR칸 고정, spinOrbitTime초에 spinOrbitDeg도
  spinDamage: 65, spinMaxHits: 4, spinRadius: 0.60, spinInterval: 0.45,
  spinOrbitR: 1.2, spinOrbitTime: 0.35, spinOrbitDeg: 360,
  // 관통 N-82: 맞은 순서대로 피해가 줄어든다. 최대 4마리
  pierceDmg1: 75, pierceDmg2: 70, pierceDmg3: 65, pierceDmg4: 60,
  pierceRadius: 0.20, pierceSpeed: 22, pierceRange: 10, pierceInterval: 0.45,

  // 파편과 예비 발판 [T] (P2_PLAN 5.2). 던진 발판은 비행이 끝난 자리에서 한 번 깨져 파편을 낸다
  shardsPerTile: 9,        // N-90 발판 1장이 끝날 때 생기는 파편(명중·빗나감·사거리 끝 모두 같다)
  craftCost: 27,           // N-91 예비 발판 1장 제작비
  reserveCap: 3,           // N-92 예비 발판 상한(손 1장과 별도)
  absorbRadius: 1.25,      // N-93 자동 흡수 반경(플레이어 중심 ~ 더미가 놓인 칸의 중심)
  shardBundles: 3, shardSpread: 0.45,   // N-94 묶음 수와 흩어지는 폭(끝난 지점, 진행 방향의 좌우)

  // 적 [T] (P2_PLAN 4.3). 일반 = N-50~53
  enemySpeedPct: 70,       // N-50 플레이어 대비 % (3.15칸/초)
  enemyRadius: 0.35,       // N-51 칸
  enemyHp: 100,            // N-52
  contactDamage: 10,       // N-53
  fastHp: 60, fastContact: 5, fastSpeed: 4.0, fastRadius: 0.28,       // N-86 고속
  heavyHp: 250, heavyContact: 25, heavySpeed: 2.2, heavyRadius: 0.45, // N-87 중장갑
  enemySpeedCapPct: 95,    // 안전 상한: 어떤 적도 플레이어 속도의 이 비율을 넘지 못한다(U06, 불변식 1)
  // A·B 단계 시험 런의 적 종류 비율(P2_PLAN 4.5). mixT1초까지 일반만, mixT2초까지 2구간, 그 뒤 3구간
  mixT1: 30, mixT2: 60, mixFast2: 30, mixFast3: 30, mixHeavy3: 15,   // %
  hitInvuln: 0.6,          // N-54 초
  enemyCap: 40,            // N-56
  spawnStart: 2.0,         // N-57 초
  spawnEnd: 1.0,           // N-57 초
  spawnRamp: 60,           // N-57 초
  spawnWarn: 2.0,          // N-58 초
  sliceLength: 90,         // N-59 초
  holeSlowMult: 0.70,      // N-61 (프리셋 holeSlow가 켜졌을 때만)

  camViewW: 16, camViewH: 9, // N-70 칸
  arenaMargin: 1,            // 외곽 벽 두께(표시용) 칸
  minimapPitch: 6,           // N-73 px (1080p 기준)
  hitStopMs: 75,             // N-74 처치 정지 표현(시각 전용, 범위 0~80) [변경 V5-18: 50 → 75]
  hitStopHitMs: 55,          // 명중 정지 표현 [T] [변경 V5-18: 30 → 55]
  hitStopMultiMs: 80,        // 다중 처치 정지 표현 [T] [변경 V5-18: 70 → 80]
  shakePx: 3,                // N-75 (1080p 기준)
});

// 프리셋: 재시작 시에만 적용된다. 입력 C1, 카메라 추적, 추락 후 복귀는 P1에서 확정되어 선택지가 없다(V5-07).
export const DEFAULT_PRESET = Object.freeze({
  mode: 'slice',       // 'slice' 90초 런 | 'practice' 적 없는 연습
  spin: false,         // 시험 전용: 회전도 가진 상태로 시작한다. 사용자 빌드의 설정 화면·주소 인자·키·휠로는 켤 수 없다(V5-20, V5-21)
  holeSlow: false,     // 선택 실험(P2-C까지 유지)
  terrain: false,      // 자체 QA 전용: 구멍이 미리 있는 초기 상태
  startCx: null, startCy: null, // null이면 N-05
});

export function makeConfig(overrides) {
  return Object.freeze(Object.assign({}, DEFAULT_CONFIG, overrides || {}));
}
export function makePreset(overrides) {
  return Object.freeze(Object.assign({}, DEFAULT_PRESET, overrides || {}));
}
