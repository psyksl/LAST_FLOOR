// evidence/results/*.json을 모아 한 장짜리 요약을 만든다.
const fs = require('fs');
const path = require('path');
const dir = path.join(process.env.LF_EVIDENCE || path.join(__dirname, '..', '..', 'evidence'), 'results');
let total = 0, failed = 0;
const lines = [];
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json')).sort()) {
  const r = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  total += r.checks.length; failed += r.failed;
  lines.push((r.failed ? 'FAIL ' : 'PASS ') + r.name.padEnd(28) + (r.checks.length - r.failed) + '/' + r.checks.length);
  for (const c of r.checks) if (!c.pass) lines.push('     x ' + c.label + ' [' + c.detail + ']');
}
const errs = fs.readdirSync(dir).filter((x) => x.endsWith('.error.txt'));
lines.push('', '합계: ' + (total - failed) + '/' + total + ' 통과, 실패 ' + failed + ', 실행 오류 ' + errs.length);
console.log(lines.join('\n'));
process.exit(failed || errs.length ? 1 : 0);
