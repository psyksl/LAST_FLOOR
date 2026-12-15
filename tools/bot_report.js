// 봇 측정 보고. 자동 시험 자료이며 사람 플레이 기록이 아니다. 합격/불합격이 아니라 참고 수치다.
// 사용: node tools/bot_report.js [시드 수]
import { makeConfig, makePreset } from '../src/config.js';
import { createState } from '../src/sim/state.js';
import { step } from '../src/sim/step.js';
import { checkInvariants, floorCount, reachableRegionSize } from '../src/sim/metrics.js';
import { basicBot, evadeBot, makeKiteBot } from '../tests/helpers/bots.js';

const N = Number(process.argv[2]) || 20;
function runOne(presetO, cfgO, botOrFactory) {
  const bot = botOrFactory === makeKiteBot ? makeKiteBot() : botOrFactory;
  const st = createState(makeConfig(cfgO), makePreset(Object.assign({ mode: 'slice' }, presetO)));
  let viol = 0, i = 0;
  while (!st.over && i < 60 * 95) { step(st, bot(st, i)); if (i % 20 === 0 && checkInvariants(st).length) viol++; i++; }
  const s = st.stats;
  return { time: st.time, done: st.completed, reason: st.overReason, kills: s.kills, shots: s.shots, hits: s.hits, misses: s.misses,
    falls: s.falls.length, contact: s.contactDamage, floor: floorCount(st), reach: reachableRegionSize(st), viol, hp: st.player.hp,
    cancelRange: s.harvestCancels.range || 0, cancelFwd: s.harvestCancels.forward || 0, harvests: s.harvestManual + s.harvestAuto,
    cycle: s.cycleTimes.slice().sort((a, b) => a - b)[s.cycleTimes.length >> 1] || 0, autoFall: s.autoHarvestThenFall,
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
  const shots = rows.reduce((a, r) => a + r.shots, 0), hits = rows.reduce((a, r) => a + r.hits, 0);
  return {
    완주: rows.filter((r) => r.done).length + '/' + rows.length, 평균생존초: m((r) => r.time).toFixed(1), 평균처치: m((r) => r.kills).toFixed(1),
    평균발사: m((r) => r.shots).toFixed(1), 명중률: shots ? Math.round(100 * hits / shots) + '%' : '-', 사이클중앙값초: m((r) => r.cycle).toFixed(2),
    평균추락: m((r) => r.falls).toFixed(2), 평균접촉피해: m((r) => r.contact).toFixed(0), 평균남은발판: m((r) => r.floor).toFixed(0),
    평균도달구역: m((r) => r.reach).toFixed(0), 평균채취: m((r) => r.harvests).toFixed(1), 평균취소_사거리: m((r) => r.cancelRange).toFixed(1), 평균취소_전방: m((r) => r.cancelFwd).toFixed(1), 자동채취직후추락: rows.reduce((a, r) => a + r.autoFall, 0), 채취실패_사유별합계: failSum(rows), 위반: rows.reduce((a, r) => a + r.viol, 0),
  };
}
const seeds = []; for (let i = 0; i < N; i++) seeds.push(20261215 + i * 7919);
const table = {};
for (const input of ['A', 'B', 'C1', 'C2']) for (const fall of ['F2', 'F1'])
  table['이동 사격 봇 ' + input + '/' + fall] = agg(seeds.map((seed) => runOne({ input, fall }, { seed }, makeKiteBot)));
table['이동 사격 봇 C2/F2 구멍감속'] = agg(seeds.map((seed) => runOne({ input: 'C2', fall: 'F2', holeSlow: true }, { seed }, makeKiteBot)));
table['이동 사격 봇 C2/F2 지형'] = agg(seeds.map((seed) => runOne({ input: 'C2', fall: 'F2', terrain: true }, { seed }, makeKiteBot)));
table['C2 방향: 발사 시점 조준(채택)'] = agg(seeds.map((seed) => runOne({ input: 'C2', fall: 'F2' }, { seed, c2AimLock: false }, makeKiteBot)));
table['C2 방향: 클릭 시점 고정(비교)'] = agg(seeds.map((seed) => runOne({ input: 'C2', fall: 'F2' }, { seed, c2AimLock: true }, makeKiteBot)));
table['참고: C2, 완료 허용 오차 0.5(p1-b1 값)'] = agg(seeds.map((seed) => runOne({ input: 'C2', fall: 'F2' }, { seed, harvestRangeSlack: 0.5 }, makeKiteBot)));
table['참고: C2, 완료 허용 오차 0.9(현재값)'] = agg(seeds.map((seed) => runOne({ input: 'C2', fall: 'F2' }, { seed, harvestRangeSlack: 0.9 }, makeKiteBot)));
for (const input of ['A', 'B', 'C1', 'C2']) for (const fall of ['F2', 'F1'])
  table['제자리 봇 ' + input + '/' + fall] = agg(seeds.map((seed) => runOne({ input, fall }, { seed }, basicBot)));
table['제자리 봇 C2/F2 구멍감속'] = agg(seeds.map((seed) => runOne({ input: 'C2', fall: 'F2', holeSlow: true }, { seed }, basicBot)));
table['제자리 봇 C2/F2 지형'] = agg(seeds.map((seed) => runOne({ input: 'C2', fall: 'F2', terrain: true }, { seed }, basicBot)));
table['회피 전용 봇 (공격 없음)'] = agg(seeds.map((seed) => runOne({ input: 'A', fall: 'F2' }, { seed }, (st) => evadeBot(st))));
table['회피 전용 봇 지형'] = agg(seeds.map((seed) => runOne({ input: 'A', fall: 'F2', terrain: true }, { seed }, (st) => evadeBot(st))));
console.log('봇 측정 (시드 ' + N + '개, 각 90초 런, 자동 입력). 사람 플레이가 아니며 재미 판단 자료가 아니다.');
for (const k of Object.keys(table)) console.log(k.padEnd(28) + ' ' + JSON.stringify(table[k]));
