// Canvas 그리기. 상태를 읽기만 한다. 연출(들어 올림, 부양, 낙하)은 여기에서만 처리하고 판정에 영향이 없다.
import { HOLE, isFloor } from '../sim/grid.js';
import { activeWarnings } from '../sim/step.js';
import { modeSpec, SLOT_MODES, spinPreviewPath } from '../sim/rules.js';
import { worldToScreen, visibleRect, minimapViewport, minimapPoint, warnArrowPos } from './camera.js';

const FONT = '"Segoe UI","Malgun Gothic","Apple SD Gothic Neo","Noto Sans KR","WenQuanYi Zen Hei",sans-serif';
const COLOR = {
  abyss: '#05070b', wall: '#1a212b', wallEdge: '#3b4758',
  floorA: '#34485f', floorB: '#2e4157', floorLine: '#516b88', floorSide: '#16202c',
  green: '#42C77A', red: '#E55757', amber: '#ffb84d', cand: 'rgba(222,44,56,0.95)', candLine: 'rgba(255,150,150,0.95)',
  player: '#f4f7fb', accent: '#4fb3ff', enemy: '#ff6a4d', enemyCore: '#57160e',
  tile: '#a9c0d8', tileEdge: '#e6eef7', panel: 'rgba(8,12,18,0.72)', text: '#e8eef5', dim: '#93a1b2',
};
// 공격 방식별 색(조준선, 날아가는 발판, 슬롯). 모양도 다르다: 일반 네모, 회전 바람개비, 관통 긴 창
export const MODE_COLOR = { normal: '#a9c0d8', spin: '#ffd166', pierce: '#7ee0ff' };
const MODE_RGB = { normal: '169,192,216', spin: '255,209,102', pierce: '126,224,255' };
export const MODE_NAME = { normal: '일반', spin: '회전', pierce: '관통' };
// 적 종류별 색(본체, 속, 처치 조각). 모양도 다르다: 일반 원, 고속 작은 마름모와 꼬리 빛, 중장갑 큰 팔각형과 두꺼운 테두리
export const ENEMY_COLOR = { normal: ['#ff6a4d', '#57160e'], fast: ['#ff5fb0', '#5a0f3a'], heavy: ['#c2452f', '#2a0d09'] };
export const HINT_TEXT = {
  support: '서 있는 칸은 뺄 수 없음', range: '사거리 밖', notFloor: '발판이 없는 칸', fixed: '고정 칸',
  noTarget: '채취할 발판 없음', alreadyHeld: '이미 발판을 들고 있음',
  justPicked: '방금 든 발판 · 한 번 더 눌러 설치', slotLocked: '아직 없는 공격 방식', slotNone: '비어 있는 칸',
  nothingHeld: '들고 있는 발판 없음', notHole: '빈 칸에만 설치', noAdjacent: '바닥과 이어진 빈 칸에만 설치',
  bounds: '경기장 밖', forward: '진행 방향이라 채취 취소', gone: '채취 취소', busy: '채취 취소', fall: '채취 취소',
  noReserve: '예비 발판 없음', load_noReserve: '예비 발판 없음', load_harvesting: '채취 중에는 예비 발판을 들 수 없음',
  crafted: '예비 발판 +1', pileLost: '칸 위의 파편도 사라짐', capBlocked: '예비 발판이 가득 차 파편을 더 줍지 못함',
};
const HELP_LINE = 'WASD 이동 · 좌클릭 채취(강조된 칸) → 좌클릭 발사 · E 정밀 채취 · 우클릭 설치 · Q 예비 장전 · F 예비 설치 · 1·4 또는 휠 공격 방식 · ESC 정지 · M 음소거';
// 파편 더미 안에서 k번째 파편이 놓이는 자리(월드 좌표). 깨진 조각이 내려앉는 자리와 주울 때 떠나는 자리가 같다.
const PILE_OFF = [[0, 0], [-0.20, -0.15], [0.20, -0.12], [-0.15, 0.20], [0.18, 0.18], [0, -0.28], [-0.30, 0.02], [0.30, 0.03], [0, 0.30]];
export function pileSlot(cx, cy, k) { const o = PILE_OFF[((k % 9) + 9) % 9]; return { x: cx + 0.5 + o[0], y: cy + 0.5 + o[1] }; }
// 파편 조각(자원): 발판 색의 작은 네모와 밝은 테두리. 처치 조각(적 색의 세모)과 색·모양이 다르다.
function shardChip(ctx, x, y, s, fill, edge) {
  ctx.fillStyle = fill; ctx.fillRect(x - s / 2, y - s / 2, s, s);
  ctx.strokeStyle = edge; ctx.lineWidth = Math.max(1, s * 0.16); ctx.strokeRect(x - s / 2, y - s / 2, s, s);
}

function lerp(a, b, t) { return a + (b - a) * t; }
function setFont(ctx, px, bold) { ctx.font = (bold ? '600 ' : '') + Math.max(11, Math.round(px)) + 'px ' + FONT; }

// 적의 외곽선 경로(화면 좌표). 본체, 처치 잔상, 겹침 외곽선에 함께 쓴다.
function enemyPath(ctx, type, x, y, r) {
  ctx.beginPath();
  if (type === 'fast') { ctx.moveTo(x, y - r * 1.25); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r * 1.25); ctx.lineTo(x - r, y); ctx.closePath(); }
  else if (type === 'heavy') {
    for (let k = 0; k < 8; k++) { const a = Math.PI / 8 + k * Math.PI / 4; if (k === 0) ctx.moveTo(x + Math.cos(a) * r * 1.06, y + Math.sin(a) * r * 1.06); else ctx.lineTo(x + Math.cos(a) * r * 1.06, y + Math.sin(a) * r * 1.06); }
    ctx.closePath();
  } else ctx.arc(x, y, r * 0.95, 0, Math.PI * 2);
}
// 공격 방식 모양(중심 0,0, 크기 s px). 날아가는 발판과 슬롯 아이콘에 함께 쓴다.
function modeShape(ctx, mode, s, rgb, lw) {
  ctx.fillStyle = 'rgb(' + rgb + ')'; ctx.strokeStyle = COLOR.tileEdge; ctx.lineWidth = lw;
  if (mode === 'pierce') {         // 진행 방향(+x)으로 긴 창
    ctx.beginPath(); ctx.moveTo(s * 1.3, 0); ctx.lineTo(s * 0.2, -s * 0.34); ctx.lineTo(-s * 1.1, -s * 0.22); ctx.lineTo(-s * 1.1, s * 0.22); ctx.lineTo(s * 0.2, s * 0.34); ctx.closePath();
    ctx.fill(); ctx.stroke();
  } else if (mode === 'spin') {    // 네모에 날 네 개가 달린 바람개비
    for (let k = 0; k < 4; k++) {
      ctx.rotate(Math.PI / 2);
      ctx.beginPath(); ctx.moveTo(s * 0.35, -s * 0.35); ctx.lineTo(s * 1.0, -s * 0.55); ctx.lineTo(s * 0.35, s * 0.2); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    ctx.fillRect(-s * 0.38, -s * 0.38, s * 0.76, s * 0.76); ctx.strokeRect(-s * 0.38, -s * 0.38, s * 0.76, s * 0.76);
  } else { ctx.fillRect(-s / 2, -s / 2, s, s); ctx.strokeRect(-s / 2, -s / 2, s, s); }
}

export function drawWorld(ctx, state, cam, alpha, fx, now) {
  const cfg = state.cfg, g = state.grid, sc = cam.scale, p = state.player;
  const W = (wx) => wx * sc + cam.ox, H = (wy) => wy * sc + cam.oy;
  ctx.fillStyle = COLOR.abyss;
  ctx.fillRect(0, 0, cam.vw, cam.vh);

  // 외곽 벽과 문 위치
  const m = cfg.arenaMargin;
  ctx.fillStyle = COLOR.wall;
  ctx.fillRect(W(-m), H(-m), (cfg.mapW + 2 * m) * sc, (cfg.mapH + 2 * m) * sc);
  ctx.fillStyle = COLOR.abyss;
  ctx.fillRect(W(0), H(0), cfg.mapW * sc, cfg.mapH * sc);
  ctx.strokeStyle = COLOR.wallEdge; ctx.lineWidth = Math.max(1, sc * 0.04);
  ctx.strokeRect(W(0), H(0), cfg.mapW * sc, cfg.mapH * sc);
  const warn = activeWarnings(state);
  const blink = Math.floor(now * 6) % 2 === 0;
  for (const d of state.doors) {
    const warning = warn.indexOf(d.id) >= 0;
    const horiz = d.side === 'N' || d.side === 'S';
    const dw = horiz ? 2.4 : m * 0.8, dh = horiz ? m * 0.8 : 2.4;
    const x = horiz ? d.x - dw / 2 : (d.side === 'W' ? -m * 0.9 : cfg.mapW + m * 0.1);
    const y = horiz ? (d.side === 'N' ? -m * 0.9 : cfg.mapH + m * 0.1) : d.y - dh / 2;
    ctx.fillStyle = warning ? (blink ? COLOR.amber : '#7a5720') : '#2b3948';
    ctx.fillRect(W(x), H(y), dw * sc, dh * sc);
    ctx.strokeStyle = warning ? '#fff0c8' : '#55677d'; ctx.lineWidth = Math.max(1, sc * 0.03);
    ctx.strokeRect(W(x), H(y), dw * sc, dh * sc);
  }

  // 발판과 구멍
  const v = visibleRect(cam);
  const x0 = Math.max(0, Math.floor(v.x0)), x1 = Math.min(g.w - 1, Math.floor(v.x1));
  const y0 = Math.max(0, Math.floor(v.y0)), y1 = Math.min(g.h - 1, Math.floor(v.y1));
  const inset = Math.max(1, sc * 0.03);
  const h = state.hand;
  for (let cy = y0; cy <= y1; cy++) {
    for (let cx = x0; cx <= x1; cx++) {
      const i = cy * g.w + cx, sx = W(cx), sy = H(cy);
      if (g.tile[i] !== HOLE) {
        if (h.state === 'harvesting' && h.cx === cx && h.cy === cy) continue; // 들어 올리는 중인 칸은 따로 그린다
        ctx.fillStyle = (cx + cy) % 2 === 0 ? COLOR.floorA : COLOR.floorB;
        ctx.fillRect(sx + inset, sy + inset, sc - inset * 2, sc - inset * 2);
        ctx.fillStyle = COLOR.floorLine;
        ctx.fillRect(sx + inset, sy + inset, sc - inset * 2, Math.max(1, sc * 0.035));
        if (g.fixed[i]) { ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fillRect(sx + sc * 0.3, sy + sc * 0.3, sc * 0.4, sc * 0.4); }
      } else {
        // 위쪽 칸이 바닥이면 그 발판의 옆면(두께)을 보여 준다.
        if (isFloor(g, cx, cy - 1) || cy === 0) {
          const grd = ctx.createLinearGradient(0, sy, 0, sy + sc * 0.34);
          grd.addColorStop(0, COLOR.floorSide); grd.addColorStop(1, 'rgba(22,32,44,0)');
          ctx.fillStyle = grd;
          ctx.fillRect(sx + inset, sy, sc - inset * 2, sc * 0.34);
        }
        const since = g.holeSince[i];
        if (since >= 0 && state.time - since < 0.25) {
          ctx.fillStyle = 'rgba(255,255,255,' + (0.35 * (1 - (state.time - since) / 0.25)).toFixed(3) + ')';
          ctx.fillRect(sx, sy, sc, sc);
        }
      }
    }
  }

  // 채취 중인 발판: 떠오르는 연출(판정 무관)
  if (h.state === 'harvesting') {
    const prog = Math.min(1, (state.time - h.t0) / cfg.harvestTime);
    const sx = W(h.cx), sy = H(h.cy), lift = prog * sc * 0.28;
    ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(sx + inset, sy + inset, sc - inset * 2, sc - inset * 2);
    ctx.fillStyle = COLOR.tile; ctx.fillRect(sx + inset, sy + inset - lift, sc - inset * 2, sc - inset * 2);
    ctx.strokeStyle = COLOR.tileEdge; ctx.lineWidth = Math.max(1, sc * 0.03);
    ctx.strokeRect(sx + inset, sy + inset - lift, sc - inset * 2, sc - inset * 2);
  }

  // 채취 후보: 그 칸의 발판 표면을 붉은 불투명 색으로 칠한다(칸 사이 틈은 그대로). 굵은 테두리와 꺾쇠는 없다(V5-18). 깜빡이지 않는다.
  if (state.candidate) {
    const c = state.candidate, sx = W(c.cx), sy = H(c.cy);
    ctx.fillStyle = COLOR.cand; ctx.fillRect(sx + inset, sy + inset, sc - inset * 2, sc - inset * 2);
    ctx.fillStyle = COLOR.candLine; ctx.fillRect(sx + inset, sy + inset, sc - inset * 2, Math.max(1, sc * 0.035));
  }
  // 채취·설치 사거리(칸 중심이 이 원 안에 있어야 한다)
  if (p.status === 'alive' && h.state !== 'harvesting') {
    const rx = lerp(p.px, p.x, alpha), ry = lerp(p.py, p.y, alpha);
    ctx.strokeStyle = 'rgba(255,255,255,0.13)'; ctx.lineWidth = Math.max(1, sc * 0.02);
    ctx.beginPath(); ctx.arc(W(rx), H(ry), cfg.harvestRange * sc, 0, Math.PI * 2); ctx.stroke();
  }
  // 설치 미리보기: 설치할 수 있는 구멍에만 옅은 녹색으로 표시한다. 설치할 수 없는 구멍에는 아무것도 그리지 않는다(V5-18).
  if (state.placePreview && state.placePreview.ok) {
    const c = state.placePreview, sx = W(c.cx), sy = H(c.cy);
    ctx.lineWidth = Math.max(2, sc * 0.05);
    ctx.fillStyle = 'rgba(66,199,122,0.35)'; ctx.fillRect(sx + inset, sy + inset, sc - inset * 2, sc - inset * 2);
    ctx.strokeStyle = COLOR.green; ctx.strokeRect(sx + inset, sy + inset, sc - inset * 2, sc - inset * 2);
    ctx.setLineDash([sc * 0.10, sc * 0.08]); ctx.strokeRect(sx + sc * 0.24, sy + sc * 0.24, sc * 0.52, sc * 0.52); ctx.setLineDash([]);
  }

  // 파편 더미: 칸마다 파편 수만큼(9개까지) 작은 조각을 그리고, 더 많으면 수를 적는다. 아직 날아오는 중인 조각(fx.landing)은 빼고 그린다.
  // 채취 후보 칸 위의 더미는 주황색으로 바꿔, 그 칸을 뜯으면 함께 사라진다는 것을 알린다.
  const hide = new Map(), cs = Math.max(5, sc * 0.13);
  for (const ld of fx.landing) hide.set(ld.i, (hide.get(ld.i) || 0) + ld.n);
  for (let cy = y0; cy <= y1; cy++) {
    for (let cx = x0; cx <= x1; cx++) {
      const i = cy * g.w + cx, n = state.piles[i] - (hide.get(i) || 0);
      if (n <= 0) continue;
      const warnPile = !!state.candidate && state.candidate.cx === cx && state.candidate.cy === cy;
      for (let k = Math.min(9, n) - 1; k >= 0; k--) { const q = pileSlot(cx, cy, k); shardChip(ctx, W(q.x), H(q.y), cs, warnPile ? COLOR.amber : COLOR.tile, warnPile ? '#3a2500' : COLOR.tileEdge); }
      if (n > 9) {
        setFont(ctx, sc * 0.20, true); ctx.textAlign = 'right';
        ctx.lineWidth = Math.max(2, sc * 0.04); ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.strokeText('×' + n, W(cx + 0.96), H(cy + 0.95));
        ctx.fillStyle = '#ffffff'; ctx.fillText('×' + n, W(cx + 0.96), H(cy + 0.95)); ctx.textAlign = 'left';
      }
    }
  }

  const ppx = lerp(p.px, p.x, alpha), ppy = lerp(p.py, p.y, alpha);

  // 조준선: 빈손이면 없다. 채취하는 동안 서서히 나타나고, 들고 있으면 현재 공격 방식의 폭과 사거리로 그린다.
  const aimA = h.state === 'held' ? 1 : (h.state === 'harvesting' ? Math.min(1, Math.max(0, (state.time - h.t0) / cfg.harvestTime)) : 0);
  if (p.status === 'alive' && aimA > 0 && state.mode === 'spin') {
    // 회전(p2-a3): 발판 중심이 도는 길(반경이 고정된 원)을 얇은 점선으로, 발판이 실제로 닿는 띠의 안팎 경계를 더 옅은 실선으로 보여 준다.
    // 시작 자리에는 발판 크기의 원, 4분의 1바퀴 자리에는 도는 방향 화살촉. 면은 칠하지 않는다. 맵 밖 부분은 그리지 않는다(실제 발판도 밖에서는 맞히지 않는다).
    const spec = modeSpec(cfg, 'spin'), rgb = MODE_RGB.spin, pts = spinPreviewPath(cfg, ppx, ppy, p.aimX, p.aimY), n = pts.length;
    ctx.save(); ctx.beginPath(); ctx.rect(W(0), H(0), cfg.mapW * sc, cfg.mapH * sc); ctx.clip();
    ctx.strokeStyle = 'rgba(' + rgb + ',' + (0.26 * aimA).toFixed(3) + ')'; ctx.lineWidth = Math.max(1, sc * 0.02);
    for (const rr of [spec.orbit.r - spec.radius, spec.orbit.r + spec.radius]) { ctx.beginPath(); ctx.arc(W(ppx), H(ppy), rr * sc, 0, Math.PI * 2); ctx.stroke(); }
    ctx.strokeStyle = 'rgba(' + rgb + ',' + (0.62 * aimA).toFixed(3) + ')'; ctx.lineWidth = Math.max(1.5, sc * 0.035);
    ctx.setLineDash([sc * 0.20, sc * 0.13]); ctx.beginPath();
    for (let i = 0, pen = false; i < n; i++) { if (pts[i].out) { pen = false; continue; } if (pen) ctx.lineTo(W(pts[i].x), H(pts[i].y)); else ctx.moveTo(W(pts[i].x), H(pts[i].y)); pen = true; }
    ctx.stroke(); ctx.setLineDash([]);
    const i = n >> 2, a = Math.atan2(pts[i].y - pts[i - 2].y, pts[i].x - pts[i - 2].x), hx = W(pts[i].x), hy = H(pts[i].y), L = sc * 0.26;
    ctx.fillStyle = 'rgba(' + rgb + ',' + (0.80 * aimA).toFixed(3) + ')';
    ctx.beginPath(); ctx.moveTo(hx + Math.cos(a) * L * 0.6, hy + Math.sin(a) * L * 0.6);
    ctx.lineTo(hx + Math.cos(a + 2.5) * L, hy + Math.sin(a + 2.5) * L); ctx.lineTo(hx + Math.cos(a - 2.5) * L, hy + Math.sin(a - 2.5) * L); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(' + rgb + ',' + (0.12 * aimA).toFixed(3) + ')'; ctx.strokeStyle = 'rgba(' + rgb + ',' + (0.70 * aimA).toFixed(3) + ')'; ctx.lineWidth = Math.max(1, sc * 0.025);
    ctx.beginPath(); ctx.arc(W(pts[0].x), H(pts[0].y), spec.radius * sc, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.restore();
  } else if (p.status === 'alive' && aimA > 0) {
    const spec = modeSpec(cfg, state.mode), rgb = MODE_RGB[state.mode];
    const ax = p.aimX, ay = p.aimY, nx = -ay * spec.radius, ny = ax * spec.radius, ex = ppx + ax * spec.range, ey = ppy + ay * spec.range;
    ctx.fillStyle = 'rgba(' + rgb + ',' + (0.09 * aimA).toFixed(3) + ')';
    ctx.beginPath(); ctx.moveTo(W(ppx + nx), H(ppy + ny)); ctx.lineTo(W(ex + nx), H(ey + ny)); ctx.lineTo(W(ex - nx), H(ey - ny)); ctx.lineTo(W(ppx - nx), H(ppy - ny)); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(' + rgb + ',' + (0.45 * aimA).toFixed(3) + ')'; ctx.lineWidth = Math.max(1, sc * 0.02);
    ctx.beginPath(); ctx.moveTo(W(ppx + nx), H(ppy + ny)); ctx.lineTo(W(ex + nx), H(ey + ny)); ctx.lineTo(W(ex - nx), H(ey - ny)); ctx.lineTo(W(ppx - nx), H(ppy - ny)); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,' + (0.38 * aimA).toFixed(3) + ')';
    ctx.setLineDash([sc * 0.18, sc * 0.14]);
    ctx.beginPath(); ctx.moveTo(W(ppx), H(ppy)); ctx.lineTo(W(ex), H(ey)); ctx.stroke();
    ctx.setLineDash([]);
  }

  // 회전 발판이 방금 지나온 길: 짧고 굵은 호. 적보다 먼저 그려 적을 가리지 않는다. 머리 쪽이 진하고 꼬리로 갈수록 옅고 가늘다. 맵 안쪽만 그린다.
  ctx.save(); ctx.beginPath(); ctx.rect(W(0), H(0), cfg.mapW * sc, cfg.mapH * sc); ctx.clip();
  for (const [id, tr] of fx.trails) {
    const q = tr.live ? state.projectiles.find((z) => z.tileId === id) : null, pts = tr.pts.slice();
    if (q) pts.push({ x: lerp(q.px, q.x, alpha), y: lerp(q.py, q.y, alpha), age: 0 });
    ctx.lineCap = 'round';
    for (let i = 1; i < pts.length; i++) {
      const k = Math.max(0, 1 - pts[i].age / tr.life);
      if (k <= 0) continue;
      ctx.strokeStyle = 'rgba(' + MODE_RGB.spin + ',' + (0.60 * k).toFixed(3) + ')'; ctx.lineWidth = Math.max(1, sc * (0.10 + 0.75 * k));
      ctx.beginPath(); ctx.moveTo(W(pts[i - 1].x), H(pts[i - 1].y)); ctx.lineTo(W(pts[i].x), H(pts[i].y)); ctx.stroke();
    }
    ctx.lineCap = 'butt';
  }
  ctx.restore();

  // 적: 종류마다 모양이 다르다. 맞으면 제 색과 윤곽을 유지한 채 맞은 쪽이 밝게 빛나고, 밀려 보였다 돌아오며 맞은 방향으로 찌그러졌다 펴진다(표시만. 판정 위치와 크기는 그대로다).
  for (const e of state.enemies) {
    let ex = lerp(e.px, e.x, alpha), ey = lerp(e.py, e.y, alpha), sq = 0;
    const rc = fx.recoil.get(e.id);
    if (rc) { const k = Math.pow(1 - rc.age / rc.life, 2); ex += rc.dx * rc.amp * k; ey += rc.dy * rc.amp * k; sq = k * rc.amp; }
    const r = e.r, col = ENEMY_COLOR[e.type], bob = e.type === 'heavy' ? 0 : Math.sin(now * 5 + e.id * 1.7) * 0.04;
    const cx = W(ex), cy = H(ey - 0.10 + bob), flash = !!rc && rc.age < 0.12;
    if (e.type === 'fast') {       // 긴 꼬리 빛(이동 반대 방향)
      const vx = e.x - e.px, vy = e.y - e.py, vl = Math.hypot(vx, vy);
      if (vl > 1e-6) {
        const tx = -vx / vl, ty = -vy / vl, g2 = ctx.createLinearGradient(cx, cy, cx + tx * sc * 1.1, cy + ty * sc * 1.1);
        g2.addColorStop(0, 'rgba(255,150,210,0.75)'); g2.addColorStop(1, 'rgba(255,150,210,0)');
        ctx.strokeStyle = g2; ctx.lineWidth = r * sc * 0.9; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + tx * sc * 1.1, cy + ty * sc * 1.1); ctx.stroke(); ctx.lineCap = 'butt';
      }
    }
    ctx.fillStyle = 'rgba(255,130,80,' + (0.30 + 0.10 * Math.sin(now * 7 + e.id)).toFixed(3) + ')';
    ctx.beginPath(); ctx.ellipse(W(ex), H(ey + r * 0.55), r * 1.05 * sc, r * 0.45 * sc, 0, 0, Math.PI * 2); ctx.fill();
    ctx.save();
    if (sq > 0) { ctx.translate(cx, cy); ctx.rotate(rc.side); ctx.scale(1 - sq, 1 + sq * 0.7); ctx.rotate(-rc.side); ctx.translate(-cx, -cy); }
    enemyPath(ctx, e.type, cx, cy, r * sc);
    ctx.fillStyle = col[0]; ctx.fill();
    ctx.strokeStyle = flash ? '#ffffff' : (e.type === 'heavy' ? '#e9d3c2' : 'rgba(0,0,0,0.55)'); ctx.lineWidth = Math.max(1, sc * (e.type === 'heavy' ? 0.09 : (flash ? 0.06 : 0.03))); ctx.stroke();
    enemyPath(ctx, e.type, cx, cy, r * sc * 0.44);
    ctx.fillStyle = col[1]; ctx.fill();
    if (flash) {                   // 맞은 쪽 가장자리의 밝은 초승달
      ctx.strokeStyle = '#fff6cf'; ctx.lineWidth = sc * 0.13; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(cx, cy, r * sc * 0.78, rc.side - 0.95, rc.side + 0.95); ctx.stroke(); ctx.lineCap = 'butt';
    }
    ctx.restore();
    if (e.hp < e.maxHp) {          // 맞은 뒤에도 살아 있는 적: 작은 HP 표시
      const bw = Math.max(r * 2, 0.6) * sc, bh = Math.max(3, sc * 0.07), bx = cx - bw / 2, by = cy - r * sc * 1.35 - bh - sc * 0.06;
      ctx.fillStyle = 'rgba(0,0,0,0.75)'; ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
      ctx.fillStyle = '#ffe9a8'; ctx.fillRect(bx, by, bw * Math.max(0, e.hp / e.maxHp), bh);
    }
  }

  // 처치 조각: 적의 색과 모양을 한 큰 조각. 정지 표현 동안(age < 0)은 제자리에서 흰 금이 간 모습이고, 그 뒤 흩어지며 옅어진다. 플레이어보다 먼저 그린다.
  for (const ch of fx.chunks) {
    const t = Math.max(0, ch.age) / ch.life;
    ctx.save(); ctx.translate(W(ch.x), H(ch.y - 0.10)); ctx.rotate(ch.rot); ctx.globalAlpha = Math.min(1, (1 - t) * 2.2);
    ctx.beginPath(); ctx.moveTo(0, 0);
    for (let k = 0; k <= 3; k++) {
      const a = ch.a + ch.da * k / 3, rr = (ch.type === 'fast' ? 1 / (Math.abs(Math.cos(a)) + Math.abs(Math.sin(a)) / 1.25) : (ch.type === 'heavy' ? 1.06 : 0.95)) * ch.r * sc;
      ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    ctx.closePath(); ctx.fillStyle = ENEMY_COLOR[ch.type][0]; ctx.fill();
    ctx.strokeStyle = ch.age < 0 ? '#ffffff' : 'rgba(0,0,0,0.6)'; ctx.lineWidth = Math.max(1.5, sc * (ch.age < 0 ? 0.06 : 0.03)); ctx.stroke();
    ctx.restore();
  }
  ctx.globalAlpha = 1;

  // 날아가는 발판: 방식마다 모양과 꼬리가 다르다(일반 네모, 회전 도는 바람개비, 관통 길고 가는 창). 크기는 판정 반경을 따른다.
  for (const q of state.projectiles) {
    const qx = lerp(q.px, q.x, alpha), qy = lerp(q.py, q.y, alpha), rgb = MODE_RGB[q.mode];
    const tl = q.orbit ? 0 : Math.min(q.mode === 'pierce' ? 2.6 : 1.2, q.dist);   // 회전의 꼬리는 위에서 지나온 길로 그린다
    if (tl > 0.01) {
      const g2 = ctx.createLinearGradient(W(qx), H(qy), W(qx - q.dx * tl), H(qy - q.dy * tl));
      g2.addColorStop(0, 'rgba(' + rgb + ',0.55)'); g2.addColorStop(1, 'rgba(' + rgb + ',0)');
      ctx.strokeStyle = g2; ctx.lineWidth = sc * q.radius * 1.1; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(W(qx - q.dx * tl), H(qy - q.dy * tl)); ctx.lineTo(W(qx), H(qy)); ctx.stroke();
      ctx.lineCap = 'butt';
    }
    ctx.save();
    if (q.orbit) { ctx.beginPath(); ctx.rect(W(0), H(0), cfg.mapW * sc, cfg.mapH * sc); ctx.clip(); }   // 회전 발판은 맵 안쪽만 보인다
    ctx.translate(W(qx), H(qy));
    if (q.mode === 'pierce') ctx.rotate(Math.atan2(q.dy, q.dx)); else ctx.rotate((state.time - q.bornAt) * (q.mode === 'spin' ? 30 : 12));
    if (q.mode === 'spin') { ctx.strokeStyle = 'rgba(' + rgb + ',0.45)'; ctx.lineWidth = Math.max(1, sc * 0.03); ctx.beginPath(); ctx.arc(0, 0, q.radius * sc, 0, Math.PI * 1.5); ctx.stroke(); }
    modeShape(ctx, q.mode, sc * (q.mode === 'spin' ? q.radius * 0.95 : (q.mode === 'pierce' ? q.radius * 2.6 : 0.5)), rgb, Math.max(1, sc * 0.03));
    ctx.restore();
  }

  // 플레이어
  if (p.status !== 'dead' || fx.deathFade > 0) {
    let scaleP = 1, alphaP = 1;
    if (p.status === 'falling') { const t = Math.min(1, p.fallT / cfg.fallAnimTime); scaleP = 1 - 0.75 * t; alphaP = 1 - 0.7 * t; }
    if (p.status === 'dead') { scaleP = Math.max(0.05, fx.deathFade); alphaP = fx.deathFade; }
    const invuln = state.time < Math.max(p.contactInvulnUntil, p.fallInvulnUntil);
    if (p.status === 'alive' && invuln && Math.floor(now * 14) % 2 === 0) alphaP = 0.45;
    const r = cfg.playerRadius * scaleP;
    ctx.globalAlpha = alphaP;
    if (p.status === 'alive') {
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.beginPath(); ctx.ellipse(W(ppx), H(ppy + r * 0.75), r * 1.0 * sc, r * 0.4 * sc, 0, 0, Math.PI * 2); ctx.fill();
    }
    if (p.danger && p.status === 'alive') {
      ctx.strokeStyle = blink ? '#ff4444' : '#ffb0b0'; ctx.lineWidth = Math.max(2, sc * 0.06);
      ctx.beginPath(); ctx.arc(W(ppx), H(ppy), r * 1.7 * sc, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.fillStyle = COLOR.player;
    ctx.beginPath(); ctx.arc(W(ppx), H(ppy), r * sc, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = COLOR.accent; ctx.lineWidth = Math.max(2, sc * 0.06);
    ctx.beginPath(); ctx.arc(W(ppx), H(ppy), r * sc, 0, Math.PI * 2); ctx.stroke();
    // 조준 방향 표시
    const kick = Math.max(0, 1 - (state.time - state.lastLaunchAt) / 0.08) * (state.lastLaunchAt >= 0 ? 0.12 : 0);
    const ax = p.aimX, ay = p.aimY, tipD = r * 1.75 - kick, baseD = r * 1.05 - kick;
    ctx.fillStyle = COLOR.accent;
    ctx.beginPath();
    ctx.moveTo(W(ppx + ax * tipD), H(ppy + ay * tipD));
    ctx.lineTo(W(ppx + ax * baseD - ay * r * 0.45), H(ppy + ay * baseD + ax * r * 0.45));
    ctx.lineTo(W(ppx + ax * baseD + ay * r * 0.45), H(ppy + ay * baseD - ax * r * 0.45));
    ctx.closePath(); ctx.fill();
    // 보유 발판: 기체 옆에 떠 있는 작은 발판
    if (h.state === 'held') {
      const bx = ppx + 0.34, by = ppy - 0.50 + Math.sin(now * 4) * 0.03, s = 0.40 * sc;
      ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(W(bx) - s / 2 + sc * 0.04, H(by) - s / 2 + sc * 0.06, s, s);
      ctx.fillStyle = MODE_COLOR[state.mode]; ctx.fillRect(W(bx) - s / 2, H(by) - s / 2, s, s);
      ctx.strokeStyle = COLOR.tileEdge; ctx.lineWidth = Math.max(1, sc * 0.03); ctx.strokeRect(W(bx) - s / 2, H(by) - s / 2, s, s);
    }
    ctx.globalAlpha = 1;
  }

  // 플레이어와 겹친 적은 플레이어 그림에 가려지므로 외곽선을 위에 한 번 더 그린다(표시만)
  if (p.status === 'alive') {
    for (const e of state.enemies) {
      if (Math.hypot(e.x - p.x, e.y - p.y) >= cfg.playerRadius + e.r) continue;
      enemyPath(ctx, e.type, W(lerp(e.px, e.x, alpha)), H(lerp(e.py, e.y, alpha) - 0.10), e.r * sc);
      ctx.strokeStyle = ENEMY_COLOR[e.type][0]; ctx.lineWidth = Math.max(2, sc * 0.05); ctx.stroke();
    }
  }

  // 정지 표현(시각 전용, 시뮬레이션 시계는 멈추지 않는다): 닿은 자리에 박힌 발판(흰색)만 잠깐 멈춰 보인다. 죽은 적의 멈춘 모습은 위의 처치 조각이 맡는다.
  // 살아 있는 적, 플레이어, 구멍, 날아가는 발판은 언제나 실제 위치에 그린다.
  for (const gh of fx.ghosts) {
    ctx.save(); ctx.translate(W(gh.x), H(gh.y)); ctx.rotate(gh.rot);
    modeShape(ctx, gh.mode, sc * (gh.mode === 'spin' ? 0.57 : (gh.mode === 'pierce' ? 0.52 : 0.5)), '255,255,255', Math.max(1, sc * 0.03));
    ctx.restore();
  }
  // 충격 모양: 닿은 자리에서 발판이 나아가던 쪽으로 퍼지는 굵고 짧은 부채꼴(색 바탕 + 흰 속). 닿은 프레임부터 보이고 퍼지며 사라진다.
  for (const sp of fx.sparks) {
    const t = sp.age / sp.life, k = 1 - t, a = Math.atan2(sp.dy, sp.dx), x0 = W(sp.x), y0 = H(sp.y), L = sp.size * (0.55 + 0.85 * t) * sc;
    ctx.globalAlpha = Math.min(1, k * 1.8);
    for (const [len, half, col] of [[L, 0.62, 'rgb(' + sp.rgb + ')'], [L * 0.72, 0.36, '#ffffff']]) {
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.moveTo(x0 - Math.cos(a) * L * 0.18, y0 - Math.sin(a) * L * 0.18); ctx.arc(x0, y0, len, a - half, a + half); ctx.closePath(); ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
  // 충격 고리
  for (const rg of fx.rings) {
    if (rg.age < 0) continue;
    const t = rg.age / rg.life;
    ctx.strokeStyle = 'rgba(' + rg.rgb + ',' + (0.85 * (1 - t)).toFixed(3) + ')'; ctx.lineWidth = Math.max(1, sc * 0.07 * (1 - t));
    ctx.beginPath(); ctx.arc(W(rg.x), H(rg.y), (rg.r0 + (rg.r1 - rg.r0) * (1 - (1 - t) * (1 - t))) * sc, 0, Math.PI * 2); ctx.stroke();
  }
  // 장식 조각(작고 짧게, 구멍을 가리지 않는다). 처치 조각은 적 색의 세모다(나중에 줍는 자원 파편과 색·모양이 다르다).
  for (const q of fx.particles) {
    if (q.delay > 0) continue;
    const t = q.age / q.life;
    ctx.globalAlpha = Math.max(0, 1 - t);
    ctx.fillStyle = q.color;
    const s = q.size * sc * (1 - 0.5 * t);
    if (q.tri) {
      const a0 = q.rot + q.vr * q.age;
      ctx.beginPath();
      for (let k = 0; k < 3; k++) { const a = a0 + k * 2.094; if (k === 0) ctx.moveTo(W(q.x) + Math.cos(a) * s, H(q.y) + Math.sin(a) * s); else ctx.lineTo(W(q.x) + Math.cos(a) * s, H(q.y) + Math.sin(a) * s); }
      ctx.closePath(); ctx.fill();
    } else ctx.fillRect(W(q.x) - s / 2, H(q.y) - s / 2, s, s);
  }
  ctx.globalAlpha = 1;
  // 날아가는 파편 조각(표시 전용): 깨진 자리 → 더미가 놓일 자리(작은 포물선), 더미 → 플레이어(빨려 온다). 구멍이나 맵 밖으로 간 조각은 어두워지고 작아지며 사라진다.
  for (const ch of fx.chips) {
    if (ch.age < 0) continue;
    const t = ch.age / ch.life, e = ch.toPlayer ? t * t : 1 - (1 - t) * (1 - t), lost = ch.fate === 'hole' || ch.fate === 'out';
    const x = lerp(ch.x0, ch.toPlayer ? ppx : ch.x1, e), y = lerp(ch.y0, ch.toPlayer ? ppy : ch.y1, e) - (ch.toPlayer ? 0 : Math.sin(Math.PI * t) * 0.22);
    ctx.globalAlpha = lost ? 1 - 0.85 * t : 1;
    shardChip(ctx, W(x), H(y), cs * (lost ? 1.2 - 0.8 * t : (ch.toPlayer ? 1.1 - 0.4 * t : 1.3 - 0.3 * t)), lost ? '#66788c' : COLOR.tile, lost ? '#93a1b2' : COLOR.tileEdge);
  }
  ctx.globalAlpha = 1;
  // 글자: 피해 숫자(명중 흰색, 처치 주황색. 적 머리 위로 떠오른다)와 한 발로 여러 마리를 잡았을 때의 "×2", "×3"(금색, 더 크고 더 위)
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const tx of fx.texts) {
    const t = tx.age / tx.life, yy = H(tx.y - (tx.dmg ? 0.60 + 0.35 * t : 1.50 + 0.5 * t));   // 피해 숫자는 HP 표시 막대 위, ×N은 그 위
    ctx.globalAlpha = Math.max(0, 1 - t * t);
    setFont(ctx, sc * (tx.dmg ? (tx.kill ? 0.40 : 0.34) : 0.50) * (1 + (tx.dmg ? 0.45 : 0.7) * Math.max(0, 1 - tx.age / (tx.dmg ? 0.08 : 0.12))), true);
    ctx.lineWidth = Math.max(2, sc * 0.06); ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.strokeText(tx.text, W(tx.x), yy);
    ctx.fillStyle = tx.dmg ? (tx.kill ? '#ffb347' : '#ffffff') : '#ffe36b'; ctx.fillText(tx.text, W(tx.x), yy);
  }
  ctx.globalAlpha = 1; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
}

function panel(ctx, r, u) {
  ctx.fillStyle = COLOR.panel; ctx.fillRect(r.x, r.y, r.w, r.h);
  ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.lineWidth = Math.max(1, u); ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
}

export function drawHud(ctx, state, cam, layout, fx, now, info) {
  const u = layout.u, cfg = state.cfg, p = state.player, g = state.grid;
  ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';

  // 상태 패널: 체력, 보유, 남은 바닥
  const st = layout.status; panel(ctx, st, u);
  setFont(ctx, 18 * u, true); ctx.fillStyle = COLOR.text;
  ctx.fillText('HP', st.x + 14 * u, st.y + 32 * u);
  const bx = st.x + 56 * u, bw = st.w - 172 * u, bh = 18 * u, by = st.y + 17 * u;
  ctx.fillStyle = '#1b232d'; ctx.fillRect(bx, by, bw, bh);
  const hpK = Math.max(0, p.hp / cfg.playerMaxHp);
  ctx.fillStyle = hpK > 0.35 ? COLOR.green : COLOR.red; ctx.fillRect(bx, by, bw * hpK, bh);
  ctx.strokeStyle = 'rgba(255,255,255,0.3)'; ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
  ctx.fillStyle = COLOR.text; ctx.textAlign = 'right';
  ctx.fillText(Math.ceil(p.hp) + ' / ' + cfg.playerMaxHp, st.x + st.w - 14 * u, st.y + 32 * u);
  ctx.textAlign = 'left';
  const held = state.hand.state === 'held' ? 1 : 0;
  setFont(ctx, 18 * u, true);
  ctx.fillStyle = held ? '#ffffff' : COLOR.dim;
  ctx.fillText('보유 ' + held + ' / ' + cfg.holdCap, st.x + 14 * u, st.y + 68 * u);
  ctx.fillStyle = held ? COLOR.tile : '#2a3644';
  ctx.fillRect(st.x + 120 * u, st.y + 52 * u, 20 * u, 20 * u);
  ctx.strokeStyle = held ? COLOR.tileEdge : '#445466'; ctx.strokeRect(st.x + 120 * u + 0.5, st.y + 52 * u + 0.5, 20 * u - 1, 20 * u - 1);
  setFont(ctx, 14 * u, false); ctx.fillStyle = COLOR.dim;
  const nRes = state.reserve.length;
  const handText = state.hand.state === 'harvesting' ? '채취 중…' : (held ? '좌클릭 발사 · 우클릭 설치' : (nRes > 0 ? 'Q 예비 장전 · F 예비 설치' : ''));
  ctx.fillText(handText, st.x + 152 * u, st.y + 68 * u);
  setFont(ctx, 18 * u, true); ctx.fillStyle = COLOR.text;
  const pct = (100 * info.floor / state.initialTiles).toFixed(1);
  ctx.fillText('남은 바닥 ' + info.floor + ' / ' + state.initialTiles + ' (' + pct + '%)', st.x + 14 * u, st.y + 104 * u);
  // 예비 발판 칸(최대 3)과 파편 진행(다음 한 장까지). 방금 만든 칸은 잠깐 밝게 빛난다. 예비가 가득 차면 막대가 주황색이 된다.
  const full = nRes >= cfg.reserveCap, ry = st.y + 124 * u;
  ctx.fillStyle = nRes > 0 ? COLOR.text : COLOR.dim; ctx.fillText('예비', st.x + 14 * u, st.y + 140 * u);
  for (let k = 0; k < cfg.reserveCap; k++) {
    const rx = st.x + (62 + 26 * k) * u, has = k < nRes;
    ctx.fillStyle = has ? COLOR.tile : '#2a3644'; ctx.fillRect(rx, ry, 20 * u, 20 * u);
    if (has && k === nRes - 1 && info.craftFlash > 0) { ctx.fillStyle = 'rgba(255,255,255,' + info.craftFlash.toFixed(3) + ')'; ctx.fillRect(rx - 3 * u, ry - 3 * u, 26 * u, 26 * u); }
    ctx.strokeStyle = has ? COLOR.tileEdge : '#445466'; ctx.lineWidth = Math.max(1, u); ctx.strokeRect(rx + 0.5, ry + 0.5, 20 * u - 1, 20 * u - 1);
  }
  ctx.fillStyle = COLOR.dim; ctx.fillText('파편', st.x + 154 * u, st.y + 140 * u);
  const sx0 = st.x + 200 * u, sw = 92 * u;
  ctx.fillStyle = '#1b232d'; ctx.fillRect(sx0, ry + 3 * u, sw, 14 * u);
  ctx.fillStyle = full ? COLOR.amber : COLOR.tile; ctx.fillRect(sx0, ry + 3 * u, sw * Math.min(1, state.wallet / cfg.craftCost), 14 * u);
  ctx.strokeStyle = 'rgba(255,255,255,0.3)'; ctx.strokeRect(sx0 + 0.5, ry + 3 * u + 0.5, sw - 1, 14 * u - 1);
  ctx.fillStyle = COLOR.text; ctx.textAlign = 'right'; ctx.fillText(state.wallet + ' / ' + cfg.craftCost, st.x + st.w - 14 * u, st.y + 140 * u); ctx.textAlign = 'left';

  // 상단 중앙: 시간, 처치
  const tp = layout.top; panel(ctx, tp, u);
  ctx.textAlign = 'center'; setFont(ctx, 26 * u, true); ctx.fillStyle = COLOR.text;
  if (state.preset.mode === 'slice') {
    const t = Math.min(cfg.sliceLength, state.time);
    const mm = Math.floor(t / 60), ss = Math.floor(t % 60);
    ctx.fillText((mm < 10 ? '0' : '') + mm + ':' + (ss < 10 ? '0' : '') + ss + ' / 01:30', tp.x + tp.w * 0.36, tp.y + 42 * u);
    ctx.fillText('처치 ' + state.stats.kills, tp.x + tp.w * 0.80, tp.y + 42 * u);
  } else {
    setFont(ctx, 22 * u, true);
    ctx.fillText('연습 (적 없음)', tp.x + tp.w / 2, tp.y + 41 * u);
  }
  ctx.textAlign = 'left';

  // 공격 슬롯 5칸(고정): 1 일반, 4 관통. P2에서 쓰지 않는 2(회전, V5-20)·3·5번은 번호와 빗금만. 아직 없는 방식은 자물쇠와 이름.
  const sl = layout.slots;
  for (let n = 1; n <= 5; n++) {
    const m = SLOT_MODES[n], bx2 = sl.x + (n - 1) * (sl.slotW + sl.slotGap), r = { x: bx2, y: sl.y, w: sl.slotW, h: sl.h };
    const owned = m && state.owned[m], sel = m === state.mode;
    panel(ctx, r, u);
    if (sel) { ctx.fillStyle = 'rgba(' + MODE_RGB[m] + ',0.22)'; ctx.fillRect(r.x, r.y, r.w, r.h); ctx.strokeStyle = MODE_COLOR[m]; ctx.lineWidth = Math.max(2, 3 * u); ctx.strokeRect(r.x + 1.5 * u, r.y + 1.5 * u, r.w - 3 * u, r.h - 3 * u); }
    setFont(ctx, 15 * u, true); ctx.fillStyle = owned ? COLOR.text : '#6c7a8b'; ctx.textAlign = 'left';
    ctx.fillText(String(n), r.x + 7 * u, r.y + 19 * u);
    const icx = r.x + r.w / 2, icy = r.y + 27 * u;
    if (!m || (m === 'spin' && !owned)) {   // 빗금
      ctx.save(); ctx.beginPath(); ctx.rect(r.x + 4 * u, r.y + 24 * u, r.w - 8 * u, r.h - 28 * u); ctx.clip();
      ctx.strokeStyle = 'rgba(147,161,178,0.35)'; ctx.lineWidth = Math.max(1, 2 * u);
      ctx.beginPath(); for (let k = -r.h; k < r.w; k += 9 * u) { ctx.moveTo(r.x + k, r.y + r.h); ctx.lineTo(r.x + k + r.h, r.y); } ctx.stroke();
      ctx.restore();
      continue;
    }
    ctx.save(); ctx.translate(icx, icy); ctx.globalAlpha = owned ? 1 : 0.35;
    if (m === 'pierce') ctx.rotate(-0.5);
    modeShape(ctx, m, (m === 'normal' ? 22 : (m === 'spin' ? 15 : 13)) * u, MODE_RGB[m], Math.max(1, 1.5 * u));
    ctx.restore();
    if (!owned) {                   // 자물쇠
      const lx = r.x + r.w - 17 * u, ly = r.y + 14 * u;
      ctx.strokeStyle = '#c8d3df'; ctx.lineWidth = Math.max(1, 2 * u); ctx.beginPath(); ctx.arc(lx, ly - 3 * u, 4 * u, Math.PI, 0); ctx.stroke();
      ctx.fillStyle = '#c8d3df'; ctx.fillRect(lx - 6 * u, ly - 3 * u, 12 * u, 9 * u);
    }
    setFont(ctx, 16 * u, sel); ctx.textAlign = 'center'; ctx.fillStyle = sel ? '#ffffff' : (owned ? COLOR.text : '#6c7a8b');
    ctx.fillText(MODE_NAME[m], icx, r.y + r.h - 7 * u);
  }
  ctx.textAlign = 'left';

  // 미니맵: 녹색 채움 = 정상, 빨간 빈 사각 = 제거됨, 회색 테두리 = 현재 화면
  const mm = layout.minimap; panel(ctx, mm.panel, u);
  const pitch = mm.pitch, dot = pitch >= 6 ? pitch - 2 : Math.max(2, pitch - 1);   // 작은 화면에서는 도트 사이 틈을 1px로 줄여 도트를 키운다
  for (let cy = 0; cy < g.h; cy++) {
    for (let cx = 0; cx < g.w; cx++) {
      const i = cy * g.w + cx, x = mm.x + cx * pitch + 1, y = mm.y + cy * pitch + 1;
      if (g.inactive[i]) continue;
      if (g.tile[i] !== HOLE) { ctx.fillStyle = COLOR.green; ctx.fillRect(x, y, dot, dot); }
      else { ctx.strokeStyle = COLOR.red; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, dot - 1, dot - 1); }
    }
  }
  const warn = activeWarnings(state), blink = Math.floor(now * 6) % 2 === 0;
  for (const d of state.doors) {
    const q = minimapPoint(layout, Math.min(g.w, Math.max(0, d.x)), Math.min(g.h, Math.max(0, d.y)));
    const on = warn.indexOf(d.id) >= 0;
    ctx.fillStyle = on ? (blink ? COLOR.amber : '#6b4c1a') : '#5a6b80';
    const s = Math.max(3, 5 * u);
    ctx.fillRect(q.x - s, q.y - s, s * 2, s * 2);
  }
  const vp = minimapViewport(cam, cfg);
  const a = minimapPoint(layout, vp.x0, vp.y0), b = minimapPoint(layout, vp.x1, vp.y1);
  ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = Math.max(3, 3 * u); ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
  ctx.strokeStyle = '#d5dbe3'; ctx.lineWidth = Math.max(1.5, 1.5 * u); ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
  const pm = minimapPoint(layout, p.x, p.y);
  ctx.fillStyle = '#000000'; ctx.fillRect(pm.x - 3 * u - 1, pm.y - 3 * u - 1, 6 * u + 2, 6 * u + 2);
  ctx.fillStyle = '#ffffff'; ctx.fillRect(pm.x - 3 * u, pm.y - 3 * u, 6 * u, 6 * u);
  setFont(ctx, 15 * u, true); ctx.fillStyle = COLOR.text; ctx.textAlign = 'center';
  ctx.fillText(info.floor + ' / ' + state.initialTiles, mm.panel.x + mm.panel.w / 2, mm.panel.y + mm.panel.h - 12 * u);
  ctx.textAlign = 'left';

  // 하단: 조작 안내와 켜져 있는 설정
  setFont(ctx, 16 * u, false);
  const pr = state.preset;
  const flags = [];
  if (pr.holeSlow) flags.push('구멍 감속 켬'); if (pr.terrain) flags.push('지형 시나리오(자체 QA용)'); if (info.muted) flags.push('음소거'); if (!info.shakeOn) flags.push('화면 흔들림 끔');
  const line1 = flags.join(' · ');
  const tw = Math.max(ctx.measureText(line1).width, ctx.measureText(HELP_LINE).width), hh = (line1 ? 52 : 31) * u;
  const helpRect = { x: 12 * u, y: cam.vh - hh - 10 * u, w: tw + 20 * u, h: hh };
  ctx.fillStyle = 'rgba(5,8,12,0.62)'; ctx.fillRect(helpRect.x, helpRect.y, helpRect.w, helpRect.h);
  if (line1) { ctx.fillStyle = COLOR.dim; ctx.fillText(line1, 22 * u, cam.vh - 40 * u); }
  ctx.fillStyle = COLOR.text; ctx.fillText(HELP_LINE, 22 * u, cam.vh - 19 * u);

  // 발판을 처음 들었을 때와 예비 발판을 처음 만들었을 때의 안내(화면 아래, 짧게. 둘이 겹치면 위아래로 쌓는다)
  let bn = 0;
  for (const [left, ht] of [[info.holdHint, '좌클릭 발사  /  우클릭 설치'], [info.reserveHint, '예비 발판 완성  ·  Q 손에 들기  /  F 구멍에 바로 설치']]) {
    if (!(left > 0)) continue;
    ctx.globalAlpha = Math.min(1, left / 0.4);
    setFont(ctx, 24 * u, true); ctx.textAlign = 'center';
    const hw = ctx.measureText(ht).width + 36 * u, hy = cam.vh - hh - (64 + 50 * bn++) * u;
    ctx.fillStyle = 'rgba(5,8,12,0.85)'; ctx.fillRect(cam.vw / 2 - hw / 2, hy, hw, 42 * u);
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = Math.max(1, u); ctx.strokeRect(cam.vw / 2 - hw / 2 + 0.5, hy + 0.5, hw - 1, 42 * u - 1);
    ctx.fillStyle = '#ffffff'; ctx.fillText(ht, cam.vw / 2, hy + 30 * u);
    ctx.globalAlpha = 1; ctx.textAlign = 'left';
  }

  // 불가 사유 등 짧은 안내(플레이어 위쪽)
  const ps = worldToScreen(cam, p.x, p.y);
  // 플레이어가 화면 맨 위에 있으면 안내가 위쪽 HUD 패널에 겹치므로 플레이어 아래에 둔다
  let bandBottom = 0;
  for (const q of layout.blockRects) bandBottom = Math.max(bandBottom, q.y + q.h);
  const below = ps.y - (118 + 30 * Math.max(0, fx.hints.length - 1)) * u < bandBottom;
  let k = 0;
  for (const hnt of fx.hints) {
    const t = hnt.age / hnt.life;
    ctx.globalAlpha = Math.max(0, 1 - t * t);
    setFont(ctx, 19 * u, true); ctx.textAlign = 'center';
    const y = below ? ps.y + (112 + 30 * k) * u + 12 * u * t : ps.y - (98 + 30 * k) * u - 12 * u * t;
    const w = ctx.measureText(hnt.text).width + 18 * u;
    ctx.fillStyle = 'rgba(5,8,12,0.80)'; ctx.fillRect(ps.x - w / 2, y - 20 * u, w, 28 * u);
    ctx.fillStyle = hnt.warn ? '#ffd0d0' : '#ffffff'; ctx.fillText(hnt.text, ps.x, y);
    k++;
  }
  ctx.globalAlpha = 1; ctx.textAlign = 'left';

  // 복귀 후 방향키 재입력 안내
  if (p.moveLock && p.status === 'alive') {
    setFont(ctx, 19 * u, true); ctx.textAlign = 'center';
    const mlText = '방향키를 뗐다가 다시 누르세요', mlW = ctx.measureText(mlText).width + 18 * u;
    ctx.fillStyle = 'rgba(5,8,12,0.80)'; ctx.fillRect(ps.x - mlW / 2, ps.y + 50 * u, mlW, 28 * u);
    ctx.fillStyle = '#ffe9a8';
    ctx.fillText(mlText, ps.x, ps.y + 70 * u);
    ctx.textAlign = 'left';
  }

  // 피격 화면 테두리
  if (fx.hurtFlash > 0) {
    ctx.strokeStyle = 'rgba(229,87,87,' + (0.55 * fx.hurtFlash).toFixed(3) + ')';
    ctx.lineWidth = 18 * u; ctx.strokeRect(0, 0, cam.vw, cam.vh);
  }

  // 스폰 예고 방향 표시: 문이 화면 밖이거나 HUD 패널·안내문에 가려져 있을 때(가장 위에 그린다)
  for (const id of warn) {
    const d = state.doors[id], s = worldToScreen(cam, d.x, d.y);
    const ap = warnArrowPos(s, cam.vw, cam.vh, layout.blockRects.concat([helpRect]), u);
    if (!ap) continue;
    const ex = ap.x, ey = ap.y;
    const ang = Math.atan2(s.y - ey, s.x - ex);
    ctx.save(); ctx.translate(ex, ey); ctx.rotate(ang);
    ctx.fillStyle = blink ? COLOR.amber : '#a8741f';
    ctx.beginPath(); ctx.moveTo(26 * u, 0); ctx.lineTo(-12 * u, -18 * u); ctx.lineTo(-12 * u, 18 * u); ctx.closePath(); ctx.fill();
    ctx.restore();
    setFont(ctx, 20 * u, true); ctx.fillStyle = '#1a1205'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('!', ex, ey);
  }
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';

  // 디버그 표시
  if (info.debugLines) {
    setFont(ctx, 14 * u, false);
    const lines = info.debugLines, lh = 19 * u;
    let w = 0; for (const l of lines) w = Math.max(w, ctx.measureText(l).width);
    const x = cam.vw - w - 34 * u, y = cam.vh - lines.length * lh - 24 * u;
    ctx.fillStyle = 'rgba(0,0,0,0.78)'; ctx.fillRect(x - 10 * u, y - 6 * u, w + 20 * u, lines.length * lh + 14 * u);
    ctx.fillStyle = '#b9f5c8';
    for (let i = 0; i < lines.length; i++) ctx.fillText(lines[i], x, y + (i + 0.8) * lh);
  }
}

// 시작 위치 선택 화면(전체 맵)
export function drawStartPick(ctx, state, cam, hover, now) {
  const sc = cam.scale, u = cam.vh / 1080;
  if (hover) {
    const ok = isFloor(state.grid, hover.cx, hover.cy);
    ctx.strokeStyle = ok ? '#ffffff' : COLOR.red; ctx.lineWidth = Math.max(2, sc * 0.08);
    ctx.strokeRect(hover.cx * sc + cam.ox, hover.cy * sc + cam.oy, sc, sc);
  }
  // 안내는 맵을 가리지 않도록 왼쪽 여백에 쓴다.
  const tx = 24 * u;
  ctx.textAlign = 'left';
  setFont(ctx, 28 * u, true); ctx.fillStyle = '#ffffff';
  ctx.fillText('시작할 칸을 클릭하세요', tx, 64 * u);
  setFont(ctx, 18 * u, false); ctx.fillStyle = COLOR.amber;
  ctx.fillText('깜빡이는 문에서 첫 적이 나옵니다', tx, 100 * u);
  ctx.fillStyle = COLOR.dim;
  ctx.fillText('ESC 설정 화면으로', tx, 130 * u);
}
