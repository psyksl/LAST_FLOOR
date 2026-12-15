// 단일 오프라인 HTML 빌드. 의존성 없음.
// src/의 모듈을 정해진 순서로 이어 붙여(가져오기·내보내기 구문 제거) dist/index.html 하나로 만든다.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ORDER = [
  'config.js', 'sim/rng.js', 'sim/grid.js', 'sim/rules.js', 'sim/state.js', 'sim/step.js', 'sim/metrics.js',
  'loop.js', 'render/camera.js', 'render/draw.js', 'render/audio.js', 'input/input.js', 'main.js',
];

export function buildBundle() {
  const parts = [];
  const seen = new Map();
  for (const rel of ORDER) {
    let src = readFileSync(join(ROOT, 'src', rel), 'utf8');
    src = src.replace(/^import\s[\s\S]*?from\s+'[^']+';\s*$/gm, '');
    src = src.replace(/^export\s+(?=(function|const|let|class)\s)/gm, '');
    if (/^\s*(import|export)\s/m.test(src)) throw new Error('unsupported import/export syntax left in ' + rel);
    const re = /^(?:function|const|let|class)\s+([A-Za-z_$][\w$]*)/gm;
    let m;
    while ((m = re.exec(src))) {
      if (seen.has(m[1])) throw new Error('duplicate top-level name "' + m[1] + '" in ' + rel + ' and ' + seen.get(m[1]));
      seen.set(m[1], rel);
    }
    parts.push('// ---- ' + rel + ' ----\n' + src.trim() + '\n');
  }
  return '(function () {\n\'use strict\';\n' + parts.join('\n') + '})();';
}

export function buildHtml() {
  const bundle = buildBundle();
  if (bundle.indexOf('</script') >= 0) throw new Error('bundle contains a closing script tag');
  const cfgSrc = readFileSync(join(ROOT, 'src', 'config.js'), 'utf8');
  const buildId = /BUILD_ID = '([^']+)'/.exec(cfgSrc)[1];
  const tpl = readFileSync(join(ROOT, 'src', 'index.template.html'), 'utf8');
  const html = tpl.split('__BUILD_ID__').join(buildId).replace('/*__BUNDLE__*/', () => bundle);
  if (/(src|href)\s*=\s*["']?(https?:)?\/\//i.test(html) || /@import|url\(/i.test(html)) throw new Error('external resource reference found');
  return { html, bundle, buildId };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const out = buildHtml();
  mkdirSync(join(ROOT, 'dist'), { recursive: true });
  writeFileSync(join(ROOT, 'dist', 'index.html'), out.html);
  console.log('built dist/index.html  build ' + out.buildId + '  ' + Buffer.byteLength(out.html, 'utf8') + ' bytes');
}
