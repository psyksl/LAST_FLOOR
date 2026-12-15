// p1-b2 동일성 시험(T-A00)의 기준 자료를 만든다. p1-b2 코드(커밋 2d852ad)로 실행해야 한다.
// 사용: git archive 2d852ad src tests/helpers | tar -x -C <폴더>  →  node tools/golden/make_b2_golden.js <폴더>
// 결과: tests/golden/b2_identity.json (봇 입력 기록과 점검 해시). 자동 입력이며 사람 플레이가 아니다.
import { writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { IDENTITY_RUNS, makeScriptedInput, encodeLog, playRun } from '../../tests/helpers/golden.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const base = resolve(process.argv[2] || '');
if (!process.argv[2]) { console.error('p1-b2 소스를 푼 폴더를 지정하세요'); process.exit(1); }
const imp = (rel) => import(pathToFileURL(join(base, rel)).href);
const cfgM = await imp('src/config.js'), stateM = await imp('src/sim/state.js'), stepM = await imp('src/sim/step.js'), bots = await imp('tests/helpers/bots.js');
if (cfgM.BUILD_ID !== 'p1-b2') { console.error('p1-b2 코드가 아니다: ' + cfgM.BUILD_ID); process.exit(1); }
const api = { makeConfig: cfgM.makeConfig, makePreset: cfgM.makePreset, createState: stateM.createState, step: stepM.step };

const out = { source: 'p1-b2 (commit 2d852ad)', note: '자동 입력 기록. 사람 플레이가 아니다.', runs: [] };
for (const run of IDENTITY_RUNS) {
  const preset = Object.assign({ mode: 'slice', input: 'C1', camera: 'K1', fall: 'F2' }, run.preset);
  const maxTicks = run.ticks || 60 * 95;
  let inputFn, log = null;
  if (run.kind === 'log') {
    const bot = run.bot === 'kite' ? bots.makeKiteBot() : bots.basicBot;
    inputFn = (st, i) => bot(st, i); log = [];
  } else inputFn = makeScriptedInput(run.seed, run.opt);
  const r = playRun(api, run.cfg, preset, inputFn, maxTicks, log ? (a) => log.push(a) : null);
  const rec = { name: run.name, ticks: r.ticks, checks: r.checks, final: r.final, events: r.events, brief: r.brief };
  if (log) rec.log = encodeLog(log);
  out.runs.push(rec);
  console.log(run.name.padEnd(28), JSON.stringify(r.brief), JSON.stringify(r.events));
}
writeFileSync(join(ROOT, 'tests', 'golden', 'b2_identity.json'), JSON.stringify(out));
console.log('wrote tests/golden/b2_identity.json');
