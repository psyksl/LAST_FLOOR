// 두 빌드(보존한 이전 빌드와 현재 빌드)에 똑같은 연출 장면과 똑같은 자동 입력을 주고 프레임 단위로 찍어 나란히 붙인 비교 영상을 만든다.
// 브라우저 시계를 시험이 직접 넘기므로(프레임당 16ms) 두 쪽의 프레임 번호가 같은 순간이다. 모든 입력은 자동 입력이며 사람 플레이가 아니다.
// 사용: node tools/e2e/compare.cjs <이전 빌드 html> <현재 빌드 html> <결과 폴더> [왼쪽 이름] [오른쪽 이름]
const L = require('./lib.cjs');
const path = require('path');
const fs = require('fs');
const cp = require('child_process');

const Q = (o) => Object.keys(o).map((k) => k + '=' + o[k]).join('&');
async function film(html, dir) {
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  const s = await L.open({ clock: true, html, query: Q({ auto: 1, mode: 'practice', mute: 1, skill: 'pierce' }) });      // skill=pierce: p2-a3는 시작 기술을 골라야 4번이 열린다. p2-b1은 이 값을 무시한다(일반·관통을 처음부터 준다)
  const page = s.page;
  let n = 0, hitsSeen = 0; const marks = [], hitFrames = [];
  const frame = async () => {
    await L.adv(page, 1);
    const h = await page.evaluate(() => window.__LF.app.state.stats.hits);
    if (h > hitsSeen) { hitsSeen = h; hitFrames.push(n); }           // 이 프레임에 명중이 있었다
    await page.screenshot({ path: path.join(dir, String(n++).padStart(5, '0') + '.jpg'), type: 'jpeg', quality: 82 });
  };
  const run = async (k) => { for (let i = 0; i < k; i++) await frame(); };
  const mark = (name) => marks.push({ name, frame: n });
  const stage = (list) => page.evaluate((arr) => { const st = window.__LF.app.state; for (const [t, x, y] of arr) { const id = window.__LF.spawn(t, x, y); st.enemies.find((e) => e.id === id).speed = 0; } }, list);
  const cursor = async (wx, wy, k) => { await L.moveTo(page, wx, wy); await run(k || 6); };
  const lmb = async () => { await page.mouse.down(); await page.mouse.up(); };
  // 빈손 좌클릭 = 겨눈 쪽 칸을 채취, 다시 좌클릭 = 발사. 기다리는 프레임 수는 두 빌드에서 같다.
  const throwAt = async (wx, wy, after) => { await cursor(wx, wy, 8); await lmb(); await run(34); await lmb(); await run(after || 55); };
  await L.adv(page, 6);
  const P = { x: 9.5, y: 9.5 };

  // 장면 1. 일반 공격의 타격감: 중장갑(처치 아님) → 일반 적(처치) → 고속 적(처치)
  mark('1 일반 공격: 중장갑 타격, 일반·고속 처치');
  await cursor(12.5, 9.5, 20);
  // 프레임 묶음 그림용 화면 영역(플레이어가 움직이지 않는 동안 카메라는 그대로다)
  const clips = {};
  for (const [name, r] of [['1_heavy_hit', [11.5, 8, 15.5, 11]], ['2_normal_kill', [11, 5.8, 15, 8.8]], ['3_fast_kill', [11, 10.2, 15, 13.2]]]) {
    const c0 = await L.toClient(page, r[0], r[1]), c1 = await L.toClient(page, r[2], r[3]);
    clips[name] = { x: Math.round(c0.x), y: Math.round(c0.y), w: Math.round(c1.x - c0.x), h: Math.round(c1.y - c0.y) };
  }
  await stage([['heavy', 13.5, 9.5], ['normal', 13.0, 7.3], ['fast', 13.0, 11.7]]);
  await run(40);
  await throwAt(13.5, 9.5);
  await throwAt(13.0, 7.3);
  await throwAt(13.0, 11.7);
  await throwAt(13.5, 9.5);
  await throwAt(13.5, 9.5, 70);

  await page.evaluate(() => { window.__LF.app.state.enemies.length = 0; }); await run(10);      // 남은 적을 치운다(자체 QA용 정리)

  // 장면 2. 관통: 왼쪽으로 한 줄로 선 일반 적 넷에 두 장(첫 장은 넷을 모두 맞히고 끝난다, 둘째 장은 처치)
  mark('2 관통: 한 줄로 선 일반 적 넷에 두 장');
  {
    const c0 = await L.toClient(page, 2.5, 8), c1 = await L.toClient(page, 8.5, 11);
    clips['4_pierce_row'] = { x: Math.round(c0.x), y: Math.round(c0.y), w: Math.round(c1.x - c0.x), h: Math.round(c1.y - c0.y), hit: hitFrames.length, step: 2 };
  }
  await stage([['normal', 6.5, 9.5], ['normal', 5.5, 9.5], ['normal', 4.5, 9.5], ['normal', 3.5, 9.5]]);
  await cursor(5.0, 9.5, 20);
  await page.keyboard.press('Digit4'); await run(40);
  await throwAt(5.0, 9.5, 90);
  await throwAt(5.0, 9.5, 110);

  const info = await page.evaluate(() => { const a = window.__LF.app, st = a.state; return { build: window.__LF.buildId, stats: { shots: st.stats.shots, hits: st.stats.hits, kills: st.stats.kills, byMode: st.stats.byMode }, violations: a.invariantViolations.slice() }; });
  await s.browser.close();
  return { frames: n, marks, info, errors: s.errors.slice(), hitFrames, clips };
}

(async () => {
  const [oldHtml, newHtml, out, nameA, nameB] = process.argv.slice(2);
  if (!oldHtml || !newHtml || !out) { console.log('사용: node tools/e2e/compare.cjs <이전 html> <현재 html> <결과 폴더> [왼쪽 이름] [오른쪽 이름]'); process.exit(2); }
  fs.mkdirSync(out, { recursive: true });
  const A = await film(oldHtml, path.join(out, '_a')), B = await film(newHtml, path.join(out, '_b'));
  const la = nameA || A.info.build, lb = nameB || B.info.build;
  console.log(la, JSON.stringify(A.info), A.errors.join('|'));
  console.log(lb, JSON.stringify(B.info), B.errors.join('|'));
  if (A.frames !== B.frames) { console.log('프레임 수가 다름: ' + A.frames + ' / ' + B.frames); process.exit(1); }
  const font = '/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc';
  const label = (t) => "drawtext=fontfile=" + font + ":text='" + t + "':x=16:y=h-44:fontsize=26:fontcolor=white:box=1:boxcolor=black@0.6:boxborderw=8";
  const filt = '[0:v]scale=960:540,' + label(la + ' (이전 빌드) · 자동 입력') + '[l];[1:v]scale=960:540,' + label(lb + ' (이번 빌드) · 자동 입력') + '[r];[l][r]hstack=inputs=2[v]';
  // 실제 속도(1초에 62.5프레임 = 프레임당 16ms)와 4배 느린 속도 두 가지
  for (const [fps, name] of [['62.5', 'compare_' + la + '_vs_' + lb + '_auto_input_staged.mp4'], ['15.625', 'compare_' + la + '_vs_' + lb + '_slow4x_auto_input_staged.mp4']]) {
    cp.execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', fps, '-i', path.join(out, '_a', '%05d.jpg'), '-framerate', fps, '-i', path.join(out, '_b', '%05d.jpg'),
      '-filter_complex', filt, '-map', '[v]', '-r', fps === '62.5' ? '60' : '30', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '24', '-preset', 'medium', '-movflags', '+faststart', path.join(out, name)]);
    console.log('made ' + name + ' ' + fs.statSync(path.join(out, name)).size + ' bytes');
  }
  // 일반 공격의 명중 순간(두 빌드에서 같은 프레임)을 한 프레임씩 잘라 위아래로 붙인다: 윗줄 = 이전 빌드, 아랫줄 = 현재 빌드
  const strips = [];
  Object.keys(A.clips).forEach((name, i) => {
    const c = A.clips[name], hi = c.hit == null ? i : c.hit, step = c.step || 1;
    const fa = A.hitFrames[hi], fb = B.hitFrames[hi];
    if (fa == null || fa !== fb) { console.log('묶음 그림 건너뜀(' + name + '): 명중 프레임 ' + fa + ' / ' + fb); return; }
    const files = [];
    for (const d of ['_a', '_b']) for (let k = -1; k <= 10; k++) {
      const f = path.join(out, d + '_' + name + '_' + String(k + 1).padStart(2, '0') + '.png');
      cp.execFileSync('convert', [path.join(out, d, String(fa + k * step).padStart(5, '0') + '.jpg'), '-crop', c.w + 'x' + c.h + '+' + c.x + '+' + c.y, '+repage', f]);
      files.push(f);
    }
    const png = 'compare_strip_' + name + '_top_' + la + '_bottom_' + lb + '.png';
    cp.execFileSync('montage', files.concat(['-tile', '12x2', '-geometry', '+2+2', '-background', '#202020', path.join(out, png)]));
    files.forEach((f) => fs.unlinkSync(f));
    strips.push({ name, file: png, hitFrame: fa, frames: step === 1 ? '명중 1프레임 전부터 10프레임 뒤까지(프레임당 16ms)' : '첫 명중 ' + step + '프레임 전부터 ' + step + '프레임 간격으로 12장(프레임당 16ms)' });
    console.log('made ' + png);
  });
  fs.writeFileSync(path.join(out, 'compare_info.json'), JSON.stringify({ left: { name: la, html: path.basename(oldHtml), info: A.info, errors: A.errors }, right: { name: lb, html: path.basename(newHtml), info: B.info, errors: B.errors }, frames: A.frames, frameMs: 16, marks: B.marks, hitFrames: { left: A.hitFrames, right: B.hitFrames }, strips, input: '자동 입력(연출 장면). 사람 플레이 아님' }, null, 1));
  if (!process.env.LF_KEEP_FRAMES) { fs.rmSync(path.join(out, '_a'), { recursive: true, force: true }); fs.rmSync(path.join(out, '_b'), { recursive: true, force: true }); }
  process.exit(A.errors.length + B.errors.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
