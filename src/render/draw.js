// Canvas 그리기. 상태를 읽기만 한다. 연출(들어 올림, 부양, 낙하)은 여기에서만 처리하고 판정에 영향이 없다.
import { HOLE, isFloor } from '../sim/grid.js';
import { activeWarnings } from '../sim/step.js';
import { worldToScreen, visibleRect, minimapViewport, minimapPoint } from './camera.js';

const FONT = '"Segoe UI","Malgun Gothic","Apple SD Gothic Neo","Noto Sans KR","WenQuanYi Zen Hei",sans-serif';
const COLOR = {
  abyss: '#05070b', wall: '#1a212b', wallEdge: '#3b4758',
  floorA: '#34485f', floorB: '#2e4157', floorLine: '#516b88', floorSide: '#16202c',
  green: '#42C77A', red: '#E55757', amber: '#ffb84d',
  player: '#f4f7fb', accent: '#4fb3ff', enemy: '#ff6a4d', enemyCore: '#57160e',
  tile: '#a9c0d8', tileEdge: '#e6eef7', panel: 'rgba(8,12,18,0.72)', text: '#e8eef5', dim: '#93a1b2',
};
export const HINT_TEXT = {
  support: '서 있는 칸은 뺄 수 없음', range: '사거리 밖', notFloor: '발판이 없는 칸', fixed: '고정 칸',
  noTarget: '채취할 발판 없음', notReady: '발사 대기 중', emptyHand: 'E로 발판을 먼저 채취', alreadyHeld: '이미 발판을 들고 있음',
  nothingHeld: '들고 있는 발판 없음', notHole: '빈 칸에만 설치', noAdjacent: '바닥과 이어진 빈 칸에만 설치',
  bounds: '경기장 밖', forward: '진행 방향이라 채취 취소', gone: '채취 취소', busy: '채취 취소', fall: '채취 취소',
};
const INPUT_HELP = {
  A: 'E 채취(커서 칸) → 좌클릭 발사',
  B: '좌클릭 채취(커서 칸) → 좌클릭 발사',
  C1: '좌클릭 채취(강조된 칸) → 좌클릭 발사 · E 정밀 채취',
  C2: '좌클릭 = 채취+발사(강조된 칸) · E 정밀 채취 후 들고 다니기',
};

function lerp(a, b, t) { return a + (b - a) * t; }
function setFont(ctx, px, bold) { ctx.font = (bold ? '600 ' : '') + Math.max(11, Math.round(px)) + 'px ' + FONT; }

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

  // 채취 후보 강조
  if (state.candidate) {
    const c = state.candidate, sx = W(c.cx), sy = H(c.cy);
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = Math.max(2, sc * 0.05);
    ctx.strokeRect(sx + inset * 2, sy + inset * 2, sc - inset * 4, sc - inset * 4);
    if (c.auto) { ctx.fillStyle = 'rgba(255,255,255,0.14)'; ctx.fillRect(sx + inset * 2, sy + inset * 2, sc - inset * 4, sc - inset * 4); }
  }
  // 채취·설치 사거리(칸 중심이 이 원 안에 있어야 한다)와, 빈손일 때 채취할 수 없는 커서 칸 표시
  if (p.status === 'alive' && h.state !== 'harvesting') {
    const rx = lerp(p.px, p.x, alpha), ry = lerp(p.py, p.y, alpha);
    ctx.strokeStyle = 'rgba(255,255,255,0.13)'; ctx.lineWidth = Math.max(1, sc * 0.02);
    ctx.beginPath(); ctx.arc(W(rx), H(ry), cfg.harvestRange * sc, 0, Math.PI * 2); ctx.stroke();
    const mode = state.preset.input;
    if (h.state === 'empty' && !state.candidate && (mode === 'A' || mode === 'B')) {
      const ccx = Math.floor(state.cursorX), ccy = Math.floor(state.cursorY);
      if (ccx >= 0 && ccy >= 0 && ccx < g.w && ccy < g.h) {
        ctx.strokeStyle = 'rgba(229,87,87,0.55)'; ctx.lineWidth = Math.max(1, sc * 0.03);
        ctx.setLineDash([sc * 0.12, sc * 0.10]);
        ctx.strokeRect(W(ccx) + inset * 2, H(ccy) + inset * 2, sc - inset * 4, sc - inset * 4);
        ctx.setLineDash([]);
      }
    }
  }
  // 설치 미리보기
  if (state.placePreview) {
    const c = state.placePreview, sx = W(c.cx), sy = H(c.cy);
    ctx.fillStyle = c.ok ? 'rgba(66,199,122,0.35)' : 'rgba(229,87,87,0.18)';
    ctx.fillRect(sx + inset, sy + inset, sc - inset * 2, sc - inset * 2);
    ctx.strokeStyle = c.ok ? COLOR.green : COLOR.red; ctx.lineWidth = Math.max(2, sc * 0.04);
    ctx.strokeRect(sx + inset, sy + inset, sc - inset * 2, sc - inset * 2);
  }

  const ppx = lerp(p.px, p.x, alpha), ppy = lerp(p.py, p.y, alpha);

  // 조준선
  if (p.status === 'alive') {
    ctx.strokeStyle = h.state === 'held' ? 'rgba(255,255,255,0.32)' : 'rgba(255,255,255,0.10)';
    ctx.lineWidth = Math.max(1, sc * 0.02);
    ctx.setLineDash([sc * 0.18, sc * 0.14]);
    ctx.beginPath(); ctx.moveTo(W(ppx), H(ppy));
    ctx.lineTo(W(ppx + p.aimX * cfg.projRange), H(ppy + p.aimY * cfg.projRange)); ctx.stroke();
    ctx.setLineDash([]);
  }

  // 적: 하단 부양광 + 본체. 부양 흔들림은 연출.
  for (const e of state.enemies) {
    const ex = lerp(e.px, e.x, alpha), ey = lerp(e.py, e.y, alpha);
    const bob = Math.sin(now * 5 + e.id * 1.7) * 0.04;
    const r = cfg.enemyRadius;
    ctx.fillStyle = 'rgba(255,130,80,' + (0.30 + 0.10 * Math.sin(now * 7 + e.id)).toFixed(3) + ')';
    ctx.beginPath(); ctx.ellipse(W(ex), H(ey + r * 0.55), r * 1.05 * sc, r * 0.45 * sc, 0, 0, Math.PI * 2); ctx.fill();
    const flash = state.time - e.hitAt < 0.09;
    ctx.fillStyle = flash ? '#ffffff' : COLOR.enemy;
    ctx.beginPath(); ctx.arc(W(ex), H(ey - 0.10 + bob), r * 0.95 * sc, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = flash ? '#ffffff' : COLOR.enemyCore;
    ctx.beginPath(); ctx.arc(W(ex), H(ey - 0.10 + bob), r * 0.42 * sc, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.lineWidth = Math.max(1, sc * 0.03);
    ctx.beginPath(); ctx.arc(W(ex), H(ey - 0.10 + bob), r * 0.95 * sc, 0, Math.PI * 2); ctx.stroke();
  }

  // 날아가는 발판
  for (const q of state.projectiles) {
    const qx = lerp(q.px, q.x, alpha), qy = lerp(q.py, q.y, alpha);
    ctx.strokeStyle = 'rgba(169,192,216,0.45)'; ctx.lineWidth = sc * 0.22; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(W(qx - q.dx * Math.min(1.1, q.dist)), H(qy - q.dy * Math.min(1.1, q.dist))); ctx.lineTo(W(qx), H(qy)); ctx.stroke();
    ctx.lineCap = 'butt';
    ctx.save(); ctx.translate(W(qx), H(qy)); ctx.rotate(now * 22);
    const s = sc * 0.5;
    ctx.fillStyle = COLOR.tile; ctx.fillRect(-s / 2, -s / 2, s, s);
    ctx.strokeStyle = COLOR.tileEdge; ctx.lineWidth = Math.max(1, sc * 0.03); ctx.strokeRect(-s / 2, -s / 2, s, s);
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
      ctx.fillStyle = COLOR.tile; ctx.fillRect(W(bx) - s / 2, H(by) - s / 2, s, s);
      ctx.strokeStyle = COLOR.tileEdge; ctx.lineWidth = Math.max(1, sc * 0.03); ctx.strokeRect(W(bx) - s / 2, H(by) - s / 2, s, s);
    }
    ctx.globalAlpha = 1;
  }

  // 처치 순간의 짧은 정지 표현(시각 전용, 시뮬레이션 시계는 멈추지 않는다)
  for (const gh of fx.ghosts) {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(W(gh.x), H(gh.y - 0.10), cfg.enemyRadius * 1.05 * sc, 0, Math.PI * 2); ctx.fill();
  }
  // 파편(작고 짧게, 구멍을 가리지 않는다)
  for (const q of fx.particles) {
    if (q.delay > 0) continue;
    const t = q.age / q.life;
    ctx.globalAlpha = Math.max(0, 1 - t);
    ctx.fillStyle = q.color;
    const s = q.size * sc * (1 - 0.5 * t);
    ctx.fillRect(W(q.x) - s / 2, H(q.y) - s / 2, s, s);
  }
  ctx.globalAlpha = 1;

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
  const handText = state.hand.state === 'harvesting' ? '채취 중…' : (held ? '좌클릭 발사 · 우클릭 설치' : '');
  ctx.fillText(handText, st.x + 152 * u, st.y + 68 * u);
  setFont(ctx, 18 * u, true); ctx.fillStyle = COLOR.text;
  const pct = (100 * info.floor / state.initialTiles).toFixed(1);
  ctx.fillText('남은 바닥 ' + info.floor + ' / ' + state.initialTiles + ' (' + pct + '%)', st.x + 14 * u, st.y + 104 * u);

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

  // 미니맵: 녹색 채움 = 정상, 빨간 빈 사각 = 제거됨, 회색 테두리 = 현재 화면
  const mm = layout.minimap; panel(ctx, mm.panel, u);
  const pitch = mm.pitch, dot = Math.max(2, pitch - 2);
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

  // 하단: 프리셋과 조작 안내
  setFont(ctx, 16 * u, false);
  const pr = state.preset;
  const line1 = '입력 ' + pr.input + ' · 카메라 ' + (pr.camera === 'K1' ? '추적' : '고정') + ' · 추락 ' + (pr.fall === 'F2' ? '피해 후 복귀' : '즉시 패배') +
    (pr.holeSlow ? ' · 구멍 감속' : '') + (pr.terrain ? ' · 지형 시나리오' : '') + (info.muted ? ' · 음소거' : '');
  const line2 = 'WASD 이동 · ' + INPUT_HELP[pr.input] + ' · 우클릭 설치 · ESC 정지 · M 음소거';
  const tw = Math.max(ctx.measureText(line1).width, ctx.measureText(line2).width);
  const helpRect = { x: 12 * u, y: cam.vh - 62 * u, w: tw + 20 * u, h: 52 * u };
  ctx.fillStyle = 'rgba(5,8,12,0.62)'; ctx.fillRect(helpRect.x, helpRect.y, helpRect.w, helpRect.h);
  ctx.fillStyle = COLOR.dim; ctx.fillText(line1, 22 * u, cam.vh - 40 * u);
  ctx.fillStyle = COLOR.text; ctx.fillText(line2, 22 * u, cam.vh - 19 * u);

  // 불가 사유 등 짧은 안내(플레이어 위쪽)
  const ps = worldToScreen(cam, p.x, p.y);
  let k = 0;
  for (const hnt of fx.hints) {
    const t = hnt.age / hnt.life;
    ctx.globalAlpha = Math.max(0, 1 - t * t);
    setFont(ctx, 19 * u, true); ctx.textAlign = 'center';
    const y = ps.y - (98 + 30 * k) * u - 12 * u * t;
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

  // 화면 밖 스폰 예고: 화면 가장자리 방향 표시(HUD 패널에 가리지 않도록 가장 위에 그린다)
  for (const id of warn) {
    const d = state.doors[id], s = worldToScreen(cam, d.x, d.y);
    const pad = 46 * u;
    if (s.x >= 0 && s.x <= cam.vw && s.y >= 0 && s.y <= cam.vh) continue;
    const ex = Math.min(cam.vw - pad, Math.max(pad, s.x));
    let ey = Math.min(cam.vh - pad, Math.max(pad, s.y));
    // 패널 글자를 가리지 않도록 패널 바로 아래(위쪽 패널) 또는 위(아래쪽 안내)로 비켜 그린다.
    const gap = 30 * u;
    for (const r of layout.blockRects.concat([helpRect])) {
      if (ex < r.x - gap || ex > r.x + r.w + gap || ey < r.y - gap || ey > r.y + r.h + gap) continue;
      ey = r.y < cam.vh / 2 ? r.y + r.h + gap + 6 * u : r.y - gap - 6 * u;
    }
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
