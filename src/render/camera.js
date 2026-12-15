// 카메라와 화면 배치(순수 함수). 화면 좌표는 16:9 뷰포트(vw x vh) 기준 px.
// 흔들림 오프셋도 변환에 포함하므로 표시와 커서의 월드 좌표가 항상 일치한다.

// mode: 'follow' 플레이 중의 추적 카메라(16×9칸) | 'overview' 시작 위치 선택 화면의 전체 보기
export function makeCamera(mode, vw, vh, px, py, cfg, shakeX, shakeY) {
  const m = cfg.arenaMargin;
  let scale, cx, cy;
  if (mode === 'overview') {
    scale = Math.min(vw / (cfg.mapW + 2 * m), vh / (cfg.mapH + 2 * m));
    cx = cfg.mapW / 2; cy = cfg.mapH / 2;
  } else {
    scale = Math.min(vw / cfg.camViewW, vh / cfg.camViewH);
    const hw = vw / scale / 2, hh = vh / scale / 2;
    // 위쪽은 HUD 띠(상태·시간·미니맵 패널)의 아래 끝이 맵 첫 줄의 위 끝에 닿을 때 멈춘다.
    // 벽 두께만큼만 올라가면 위쪽 구석에 선 플레이어와 북쪽 문 표시가 패널에 가려진다(해석 I-07).
    const mTop = Math.max(m, hudBandBottom(vw, vh, cfg) / scale);
    // 가시 범위가 경기장(벽 포함)보다 넓은 축은 가운데에 고정한다.
    cx = 2 * hw >= cfg.mapW + 2 * m ? cfg.mapW / 2 : Math.min(cfg.mapW + m - hw, Math.max(-m + hw, px));
    cy = 2 * hh >= cfg.mapH + m + mTop ? (cfg.mapH + m - mTop) / 2 : Math.min(cfg.mapH + m - hh, Math.max(-mTop + hh, py));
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

// 스폰 예고 화살표를 그릴 위치(px). s = 문 중심의 화면 좌표, rects = HUD 패널과 아래쪽 안내문.
// 문이 화면 밖이거나, 화면 안이어도 패널에 가려져 있으면 위치를 돌려준다. 문이 그대로 보이면 null.
// 화살표는 패널 글자를 가리지 않도록 패널 바로 아래(위쪽 패널) 또는 위(아래쪽 안내문)로 비켜 놓는다.
export function warnArrowPos(s, vw, vh, rects, u) {
  const pad = 46 * u, gap = 30 * u, cover = 10 * u;
  const onScreen = s.x >= 0 && s.x <= vw && s.y >= 0 && s.y <= vh;
  if (onScreen) {
    let covered = false;
    for (const r of rects) if (s.x >= r.x - cover && s.x <= r.x + r.w + cover && s.y >= r.y - cover && s.y <= r.y + r.h + cover) covered = true;
    if (!covered) return null;
  }
  const ex = Math.min(vw - pad, Math.max(pad, s.x));
  let ey = Math.min(vh - pad, Math.max(pad, s.y));
  for (const r of rects) {
    if (ex < r.x - gap || ex > r.x + r.w + gap || ey < r.y - gap || ey > r.y + r.h + gap) continue;
    ey = r.y < vh / 2 ? r.y + r.h + gap + 6 * u : r.y - gap - 6 * u;
  }
  return { x: ex, y: ey };
}

// 화면 위쪽 HUD 띠의 아래 끝(px). 추적 카메라가 위쪽에서 멈추는 위치를 정한다.
export function hudBandBottom(vw, vh, cfg) {
  const L = hudLayout(vw, vh, cfg);
  return Math.max(L.status.y + L.status.h, L.top.y + L.top.h, L.slots.y + L.slots.h, L.minimap.panel.y + L.minimap.panel.h);
}

// HUD 배치. u = vh/1080. 전투 입력을 받지 않는 영역(blockRects)도 함께 돌려준다.
// 공격 슬롯 5칸은 시간 패널과 미니맵 사이(위쪽 띠 안)에 둔다. 아래쪽에 두면 맵 남쪽 줄과 남쪽 문을 가린다.
export function hudLayout(vw, vh, cfg) {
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
  const top = { x: Math.round(vw / 2 - 170 * u), y: Math.round(16 * u), w: Math.round(340 * u), h: Math.round(64 * u) };
  const slotW = Math.round(84 * u), slotGap = Math.round(8 * u), slotsW = slotW * 5 + slotGap * 4;
  const free0 = top.x + top.w, free1 = minimap.panel.x;
  const slots = { x: Math.round((free0 + free1) / 2 - slotsW / 2), y: top.y, w: slotsW, h: top.h, slotW, slotGap };
  return { u, minimap, status, top, slots, blockRects: [minimap.panel, status, top, slots] };
}
export function pointInRects(rects, x, y) {
  for (const r of rects) if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return true;
  return false;
}
// 미니맵 위의 화면 좌표(칸 → px)
export function minimapPoint(layout, wx, wy) {
  return { x: layout.minimap.x + wx * layout.minimap.pitch, y: layout.minimap.y + wy * layout.minimap.pitch };
}
