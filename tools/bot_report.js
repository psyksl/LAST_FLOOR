// 봇 측정 보고. 자동 시험 자료이며 사람 플레이 기록이 아니다. 합격/불합격이 아니라 참고 수치다.
// 사용: node tools/bot_report.js [시드 수]
import { makeConfig, makePreset } from '../src/config.js';
import { createState } from '../src/sim/state.js';
import { step } from '../src/sim/step.js';
import { checkInvariants, floorCount, reachableRegionSize } from '../src/sim/metrics.js';
import { basicBot, evadeBot, makeKiteBot } from '../tests/helpers/bots.js';

const N = Number(process.argv[2]) || 20;
function runOne(presetO, cfgO, makeBot) {
  const bot = makeBot();
  const st = createState(makeConfig(cfgO), makePreset(Object.assign({ mode: 'slice' }, presetO)));
  let viol = 0, i = 0;
  while (!st.over && i < 60 * 95) { step(st, bot(st, i)); if (i % 20 === 0 && checkInvariants(st).length) viol++; i++; }
  const s = st.stats;
  return { time: st.time, done: st.completed, reason: st.overReason, kills: s.kills, shots: s.shots, shotsHit: s.byMode.normal.shotsHit + s.byMode.spin.shotsHit + s.byMode.pierce.shotsHit, hits: s.hits, misses: s.misses,
    falls: s.falls.length, contact: s.contactDamage, floor: floorCount(st), reach: reachableRegionSize(st), viol, hp: st.player.hp,
    cancelRange: s.harvestCancels.range || 0, cancelFwd: s.harvestCancels.forward || 0, harvests: s.harvestManual + s.harvestAuto,
    cycle: s.cycleTimes.slice().sort((a, b) => a - b)[s.cycleTimes.length >> 1] || 0, autoFall: s.autoHarvestThenFall,
    multi: s.multiKillShots, best: s.bestMultiKill, switches: s.modeSwitches, byMode: JSON.parse(JSON.stringify(s.byMode)), killsByType: Object.assign({}, s.killsByType), spawnedByType: Object.assign({}, s.spawnedByType),
    fails: Object.assign({}, s.harvestFails) };
}
// 채취 시작이 거절된 횟수(사유별, 전체 런 합계). p1-b1의 결함 D-01을 놓친 뒤 추가한 항목.
function failSum(rows) {
  const o = {};
  for (const r of rows) for (const k of Object.keys(r.fails)) o[k] = (o[k] || 0) + r.fails[k];
  return o;
}
function agg(rows) {
  const m = (f) => rows.reduce((a, r) => a + f(r), 0) / rows.length;
  const sum = (f) => rows.reduce((a, r) => a + f(r), 0);
  const shots = sum((r) => r.shots), shotsHit = sum((r) => r.shotsHit);
  const modes = {};
  for (const k of ['normal', 'spin', 'pierce']) {
    const sh = sum((r) => r.byMode[k].shots), kl = sum((r) => r.byMode[k].kills), ht = sum((r) => r.byMode[k].hits);
    if (sh > 0) modes[k] = { 발사: (sh / rows.length).toFixed(1), 한장당명중: (ht / sh).toFixed(2), 한장당처치: (kl / sh).toFixed(2) };
  }
  const types = {};
  for (const k of ['normal', 'fast', 'heavy']) types[k] = sum((r) => r.killsByType[k] || 0) + '/' + sum((r) => r.spawnedByType[k] || 0);
  return {
    완주: rows.filter((r) => r.done).length + '/' + rows.length, 평균생존초: m((r) => r.time).toFixed(1), 평균처치: m((r) => r.kills).toFixed(1),
    평균발사: m((r) => r.shots).toFixed(1), 맞힌발사율: shots ? Math.round(100 * shotsHit / shots) + '%' : '-', 한장당처치: shots ? (sum((r) => r.kills) / shots).toFixed(2) : '-',
    평균다중처치: m((r) => r.multi).toFixed(1), 최다동시처치: Math.max(...rows.map((r) => r.best)), 평균전환: m((r) => r.switches).toFixed(1), 사이클중앙값초: m((r) => r.cycle).toFixed(2),
    평균추락: m((r) => r.falls).toFixed(2), 평균접촉피해: m((r) => r.contact).toFixed(0), 평균남은발판: m((r) => r.floor).toFixed(0),
    평균도달구역: m((r) => r.reach).toFixed(0), 고립런_닿는구역9칸이하: rows.filter((r) => r.reach <= 9).length + '/' + rows.length, 평균채취: m((r) => r.harvests).toFixed(1), 평균취소_사거리: m((r) => r.cancelRange).toFixed(1), 평균취소_전방: m((r) => r.cancelFwd).toFixed(1), 자동채취직후추락: sum((r) => r.autoFall),
    방식별: modes, 종류별_처치_등장: types, 채취실패_사유별합계: failSum(rows), 위반: sum((r) => r.viol),
  };
}
const seeds = []; for (let i = 0; i < N; i++) seeds.push(20261215 + i * 7919);
const table = {};
// 시작 공격(회전/관통) × 봇의 방식 사용법(normal 일반만 / skill 가진 방식만 = 회전·관통 강제 / smart 상황에 따라: 들어온 적 둘 이상이 2.0칸 안에 있으면 회전, 적이 한 줄로 서면 관통, 아니면 일반)
for (const skill of ['spin', 'pierce']) for (const style of ['normal', 'skill', 'smart'])
  table['이동 사격 ' + skill + ' · ' + style] = agg(seeds.map((seed) => runOne({ startSkill: skill }, { seed }, () => makeKiteBot(style))));
// 구멍 위 적 감속 켬(p2-a3 사용자 평가 권장 설정). 위의 같은 시드·같은 봇 줄(끔)과 짝을 이룬다
for (const skill of ['spin', 'pierce']) for (const style of ['skill', 'smart'])
  table['감속 켬 · 이동 사격 ' + skill + ' · ' + style] = agg(seeds.map((seed) => runOne({ startSkill: skill, holeSlow: true }, { seed }, () => makeKiteBot(style))));
table['이동 사격 spin · smart 지형(QA)'] = agg(seeds.map((seed) => runOne({ startSkill: 'spin', terrain: true }, { seed }, () => makeKiteBot('smart'))));
table['참고: 일반 적만(p1-b2 구성) · normal'] = agg(seeds.map((seed) => runOne({ startSkill: 'spin' }, { seed, mixFast2: 0, mixFast3: 0, mixHeavy3: 0 }, () => makeKiteBot('normal'))));
for (const skill of ['spin', 'pierce'])
  table['제자리 봇 ' + skill] = agg(seeds.map((seed) => runOne({ startSkill: skill }, { seed }, () => basicBot)));
table['회피 전용 봇 (공격 없음)'] = agg(seeds.map((seed) => runOne({}, { seed }, () => (st) => evadeBot(st))));
table['회피 전용 봇 지형(QA)'] = agg(seeds.map((seed) => runOne({ terrain: true }, { seed }, () => (st) => evadeBot(st))));
console.log('봇 측정 (시드 ' + N + '개, 각 90초 런, 자동 입력). 사람 플레이가 아니며 재미 판단 자료가 아니다.');
for (const k of Object.keys(table)) console.log(k.padEnd(30) + ' ' + JSON.stringify(table[k]));
