// 두 빌드(보존한 이전 빌드와 현재 빌드)에 똑같은 연출 장면과 똑같은 자동 입력을 주고 프레임 단위로 찍어 나란히 붙인 비교 영상을 만든다.
// 브라우저 시계를 시험이 직접 넘기므로(프레임당 16ms) 두 쪽의 프레임 번호가 같은 순간이다. 모든 입력은 자동 입력이며 사람 플레이가 아니다.
// 사용: node tools/e2e/compare.cjs <이전 빌드 html> <현재 빌드 html> <결과 폴더> [왼쪽 이름] [오른쪽 이름]
const L = require('./lib.cjs');
const path = require('path');
const fs = require('fs');
const cp = require('child_process');

const Q = (o) => Object.keys(o).map((k) => k + '=' + o[k]).join('&');
// 회전(나선) 궤적 위의 점(현재 빌드의 명세 값). 이전 빌드에도 같은 자리에 적을 세운다.
function spiralPt(P, aim, f) {
  const a0 = Math.atan2(aim[1] - P.y, aim[0] - P.x), a = a0 + Math.PI * 2 * f, r = 0.7 + 2.0 * f;
  return [P.x + Math.cos(a) * r, P.y + Math.sin(a) * r];
}

async function film(html, dir) {
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  const s = await L.open({ clock: true, html, query: Q({ auto: 1, mode: 'practice', mute: 1, skill: 'spin' }) });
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

  // 장면 2. 회전: 내 둘레에 일반 적 넷(현재 빌드의 나선 궤적 위). 두 장을 던진다
  mark('2 회전: 내 둘레의 일반 적 넷에 두 장');
  const aim = [6.5, 8.3];
  await stage([0.15, 0.40, 0.65, 0.90].map((f) => ['normal', ...spiralPt(P, aim, f)]));
  await cursor(aim[0], aim[1], 30);
  await page.keyboard.press('Digit2'); await run(40);
  await throwAt(aim[0], aim[1], 80);
  await throwAt(aim[0], aim[1], 100);
  await page.keyboard.press('Digit1'); await run(20);

  // 장면 3. 표시: 빈손의 채취 후보 → 든 채로 설치할 수 있는 구멍 → 멀어져 설치할 수 없는 구멍
  mark('3 표시: 채취 후보, 설치할 수 있는 구멍, 설치할 수 없는 구멍');
  await cursor(9.5, 12.0, 50);                // 빈손: 아래쪽 칸이 채취 후보
  await cursor(11.5, 11.5, 40);
  await cursor(9.5, 12.0, 20);
  await lmb(); await run(40);                 // 채취 → 보유
  // 가까운 구멍 하나(H)와, 구멍 없이 걸어갈 수 있는 방향을 상태에서 고른다(두 빌드의 상태가 같으므로 같은 것이 골라진다)
  const plan = await page.evaluate(() => {
    const st = window.__LF.app.state, g = st.grid, p = st.player, pcx = Math.floor(p.x), pcy = Math.floor(p.y);
    const hole = (x, y) => x >= 0 && y >= 0 && x < g.w && y < g.h && g.tile[y * g.w + x] === -1;
    let best = null;
    for (const [dx, dy, keys] of [[0, -1, ['KeyW']], [-1, 0, ['KeyA']], [1, 0, ['KeyD']], [0, 1, ['KeyS']], [-1, -1, ['KeyA', 'KeyW']], [1, -1, ['KeyD', 'KeyW']], [-1, 1, ['KeyA', 'KeyS']], [1, 1, ['KeyD', 'KeyS']]]) {
      const len = Math.hypot(dx, dy), ux = dx / len, uy = dy / len;
      let clear = true; for (let d = 0.1; d <= 3.4; d += 0.1) if (hole(Math.floor(p.x + ux * d), Math.floor(p.y + uy * d))) clear = false;
      if (!clear) continue;
      for (let y = pcy - 2; y <= pcy + 2; y++) for (let x = pcx - 2; x <= pcx + 2; x++) {
        if (!hole(x, y) || Math.hypot(x + 0.5 - p.x, y + 0.5 - p.y) > 1.9) continue;
        const far = Math.hypot(x + 0.5 - (p.x + ux * 2.6), y + 0.5 - (p.y + uy * 2.6));
        if (far > 2.4 && far < 4.2 && (!best || far > best.far)) best = { keys, hx: x, hy: y, far };
      }
    }
    return best;
  });
  if (!plan) throw new Error('설치 표시 장면을 만들 수 없음(가까운 구멍이나 빈 길이 없음)');
  const H = [plan.hx + 0.5, plan.hy + 0.5], OPP = { KeyW: 'KeyS', KeyS: 'KeyW', KeyA: 'KeyD', KeyD: 'KeyA' }, back = plan.keys.map((k) => OPP[k]);
  const hold = async (keys, k) => { for (const c of keys) await page.keyboard.down(c); await run(k); for (const c of keys) await page.keyboard.up(c); };
  await cursor(H[0], H[1], 70);               // 가까운 구멍(설치 가능)
  await hold(plan.keys, 35);
  await cursor(H[0], H[1], 90);               // 멀어진 같은 구멍(설치 불가)
  await page.mouse.down({ button: 'right' }); await page.mouse.up({ button: 'right' }); await run(80);       // 우클릭 실패 안내
  await hold(back, 35);
  await cursor(H[0], H[1], 50);
  await page.mouse.down({ button: 'right' }); await page.mouse.up({ button: 'right' }); await run(60);       // 설치

  const info = await page.evaluate(() => { const a = window.__LF.app, st = a.state; return { build: window.__LF.buildId, stats: { shots: st.stats.shots, hits: st.stats.hits, kills: st.stats.kills, byMode: st.stats.byMode, places: st.stats.places, placeFails: st.stats.placeFails }, violations: a.invariantViolations.slice() }; });
  info.plan = plan;
  await s.browser.close();
  return { frames: n, marks, info, errors: s.errors, hitFrames, clips };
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
    const fa = A.hitFrames[i], fb = B.hitFrames[i];
    if (fa == null || fa !== fb) { console.log('묶음 그림 건너뜀(' + name + '): 명중 프레임 ' + fa + ' / ' + fb); return; }
    const c = A.clips[name], files = [];
    for (const d of ['_a', '_b']) for (let k = -1; k <= 10; k++) {
      const f = path.join(out, d + '_' + name + '_' + String(k + 1).padStart(2, '0') + '.png');
      cp.execFileSync('convert', [path.join(out, d, String(fa + k).padStart(5, '0') + '.jpg'), '-crop', c.w + 'x' + c.h + '+' + c.x + '+' + c.y, '+repage', f]);
      files.push(f);
    }
    const png = 'compare_strip_' + name + '_top_' + la + '_bottom_' + lb + '.png';
    cp.execFileSync('montage', files.concat(['-tile', '12x2', '-geometry', '+2+2', '-background', '#202020', path.join(out, png)]));
    files.forEach((f) => fs.unlinkSync(f));
    strips.push({ name, file: png, hitFrame: fa, frames: '명중 1프레임 전부터 10프레임 뒤까지(프레임당 16ms)' });
    console.log('made ' + png);
  });
  fs.writeFileSync(path.join(out, 'compare_info.json'), JSON.stringify({ left: { name: la, html: path.basename(oldHtml), info: A.info, errors: A.errors }, right: { name: lb, html: path.basename(newHtml), info: B.info, errors: B.errors }, frames: A.frames, frameMs: 16, marks: B.marks, hitFrames: { left: A.hitFrames, right: B.hitFrames }, strips, input: '자동 입력(연출 장면). 사람 플레이 아님' }, null, 1));
  if (!process.env.LF_KEEP_FRAMES) { fs.rmSync(path.join(out, '_a'), { recursive: true, force: true }); fs.rmSync(path.join(out, '_b'), { recursive: true, force: true }); }
  process.exit(A.errors.length + B.errors.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
