// T-A00 p1-b2 동일성: 일반 공격과 일반 적만 쓰는 런에서, 같은 시드와 같은 입력 기록이
// p1-b2(커밋 2d852ad)와 같은 규칙 상태(위치, HP, 발판, 적, 통계)를 낸다. 화면·소리·HUD는 비교하지 않는다.
// 기준 자료는 p1-b2 코드로 만든 tests/golden/b2_identity.json이다(tools/golden/make_b2_golden.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeConfig, makePreset } from '../src/config.js';
import { createState } from '../src/sim/state.js';
import { step } from '../src/sim/step.js';
import { IDENTITY_RUNS, makeScriptedInput, decodeLog, playRun } from './helpers/golden.js';

const golden = JSON.parse(readFileSync(new URL('./golden/b2_identity.json', import.meta.url), 'utf8'));
const api = { makeConfig, makePreset, createState, step };
// 새 빌드에서 p1-b2와 같은 조건을 만드는 설정: 적 종류를 일반만으로 한다. 공격 방식은 입력에 전환이 없으므로 일반 그대로다.
export const B2_EQUIV_CFG = { mixFast2: 0, mixFast3: 0, mixHeavy3: 0, shardsPerTile: 0 };

for (const run of IDENTITY_RUNS) {
  test('T-A00 p1-b2 동일성: ' + run.name, () => {
    const g = golden.runs.find((r) => r.name === run.name);
    assert.ok(g, '기준 자료에 런이 없다');
    let inputFn;
    if (run.kind === 'log') { const log = decodeLog(g.log); inputFn = (st, i) => log[i]; }
    else inputFn = makeScriptedInput(run.seed, run.opt);
    const r = playRun(api, Object.assign({}, run.cfg, B2_EQUIV_CFG), Object.assign({ mode: 'slice' }, run.preset), inputFn, run.kind === 'log' ? g.ticks : (run.ticks || 60 * 95));
    for (let k = 0; k < g.checks.length; k++) assert.equal(r.checks[k], g.checks[k], (k + 1) * 300 + '틱 시점의 규칙 상태가 p1-b2와 다르다');
    assert.deepEqual(r.brief, g.brief);
    assert.deepEqual(r.events, g.events);
    assert.equal(r.ticks, g.ticks);
    assert.equal(r.final, g.final, '최종 규칙 상태가 p1-b2와 다르다');
  });
}
