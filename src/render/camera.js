// 카메라와 화면 배치(순수 함수). 화면 좌표는 16:9 뷰포트(vw x vh) 기준 px.
// 흔들림 오프셋도 변환에 포함하므로 표시와 커서의 월드 좌표가 항상 일치한다.

// mode: 'K1' 추적 | 'K3' 전체 고정
export function makeCamera(mode, vw, vh, px, py, cfg, shakeX, shakeY) {
  const m = cfg.arenaMargin;
  let scale, cx, cy;
  if (mode === 'K3') {
    scale = Math.min(vw / (cfg.mapW + 2 * m), vh / (cfg.mapH + 2 * m));
    cx = cfg.mapW / 2; cy = cfg.mapH / 2;
  } else {
    scale = Math.min(vw / cfg.camViewW, vh / cfg.camViewH);
    const hw = vw / scale / 2, hh = vh / scale / 2;
    cx = Math.min(cfg.mapW + m - hw, Math.max(-m + hw, px));
    cy = Math.min(cfg.mapH + m - hh, Math.max(-m + hh, py));
  }
  return {
    mode, scale, vw, vh,
    ox: vw / 2 - cx * scale + (shakeX || 0),
    oy: vh / 2 - cy * scale + (shakeY || 0),
  };
}
export function worldToScreen(cam, wx, wy) {
  return { x: wx * cam.scale + cam.ox, y: wy * cam.scale + cam.oy };
}
export function screenToWorld(cam, sx, sy) {
  return { x: (sx - cam.ox) / cam.scale, y: (sy - cam.oy) / cam.scale };
}
// 실제로 화면에 보이는 월드 범위
export function visibleRect(cam) {
  const a = screenToWorld(cam, 0, 0), b = screenToWorld(cam, cam.vw, cam.vh);
  return { x0: a.x, y0: a.y, x1: b.x, y1: b.y };
}
// 미니맵 회색 테두리: 가시 범위를 맵 경계에서 잘라 낸 것(칸 단위)
export function minimapViewport(cam, cfg) {
  const v = visibleRect(cam);
  return {
    x0: Math.max(0, Math.min(cfg.mapW, v.x0)), y0: Math.max(0, Math.min(cfg.mapH, v.y0)),
    x1: Math.max(0, Math.min(cfg.mapW, v.x1)), y1: Math.max(0, Math.min(cfg.mapH, v.y1)),
  };
}

// HUD 배치. u = vh/1080. 전투 입력을 받지 않는 영역(blockRects)도 함께 돌려준다.
// mode가 'K3'(전체 고정)이면 시간 패널을 왼쪽 여백으로 옮긴다(맵 위쪽 문과 첫 줄을 가리지 않게).
export function hudLayout(vw, vh, cfg, mode) {
  const u = Math.max(vh / 1080, 0.62);   // 작은 창에서도 글자가 패널 안에 들어가도록 하한을 둔다
  const pitch = Math.max(3, Math.round(cfg.minimapPitch * u));
  const pad = Math.round(10 * u);
  const mapW = pitch * cfg.mapW, mapH = pitch * cfg.mapH;
  const panelW = mapW + pad * 2, panelH = mapH + pad * 2 + Math.round(34 * u);
  const minimap = {
    panel: { x: vw - panelW - Math.round(20 * u), y: Math.round(20 * u), w: panelW, h: panelH },
    pitch, pad,
  };
  minimap.x = minimap.panel.x + pad; minimap.y = minimap.panel.y + pad;
  const status = { x: Math.round(20 * u), y: Math.round(20 * u), w: Math.round(380 * u), h: Math.round(128 * u) };
  const top = mode === 'K3'
    ? { x: status.x, y: status.y + status.h + Math.round(12 * u), w: Math.round(340 * u), h: Math.round(64 * u) }
    : { x: Math.round(vw / 2 - 170 * u), y: Math.round(16 * u), w: Math.round(340 * u), h: Math.round(64 * u) };
  return { u, minimap, status, top, blockRects: [minimap.panel, status, top] };
}
export function pointInRects(rects, x, y) {
  for (const r of rects) if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return true;
  return false;
}
// 미니맵 위의 화면 좌표(칸 → px)
export function minimapPoint(layout, wx, wy) {
  return { x: layout.minimap.x + wx * layout.minimap.pitch, y: layout.minimap.y + wy * layout.minimap.pitch };
}
