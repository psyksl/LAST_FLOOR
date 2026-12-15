import test from 'node:test';
import assert from 'node:assert/strict';
import { makeConfig } from '../src/config.js';
import { makeCamera, worldToScreen, screenToWorld, visibleRect, minimapViewport, hudLayout, hudBandBottom, warnArrowPos, pointInRects, minimapPoint } from '../src/render/camera.js';

const cfg = makeConfig();
const SIZES = [[1280, 720], [1920, 1080]];
// 위쪽 HUD 띠의 아래 끝(미니맵 패널 아래 끝)을 HUD 수치에서 직접 계산한 값(px). 1280×720: 13 + 117, 1920×1080: 20 + 174
const BAND = { 720: 130, 1080: 194 };

test('T17 화면→월드→화면 왕복 오차가 0.01칸 이하(두 해상도, 두 카메라, 흔들림 포함)', () => {
  for (const [vw, vh] of SIZES) for (const mode of ['K1', 'K3']) for (const shake of [[0, 0], [3, -2]]) {
    for (let px = 0.3; px < 20; px += 2.37) for (let py = 0.3; py < 20; py += 3.11) {
      const cam = makeCamera(mode, vw, vh, px, py, cfg, shake[0], shake[1]);
      for (const [sx, sy] of [[0, 0], [vw, vh], [vw / 2, vh / 2], [123.5, 456.25]]) {
        const w = screenToWorld(cam, sx, sy), s = worldToScreen(cam, w.x, w.y);
        assert.ok(Math.abs(s.x - sx) < 1e-6 && Math.abs(s.y - sy) < 1e-6);
      }
      const w = worldToScreen(cam, 7.25, 3.5), back = screenToWorld(cam, w.x, w.y);
      assert.ok(Math.abs(back.x - 7.25) < 0.01 && Math.abs(back.y - 3.5) < 0.01);
    }
  }
});

test('K1 추적: 16x9칸이 보이고 플레이어가 중앙, 맵 경계에서 멈춘다', () => {
  for (const [vw, vh] of SIZES) {
    let cam = makeCamera('K1', vw, vh, 10, 10, cfg, 0, 0);
    let v = visibleRect(cam);
    assert.ok(Math.abs((v.x1 - v.x0) - 16) < 1e-9 && Math.abs((v.y1 - v.y0) - 9) < 1e-9);
    const c = worldToScreen(cam, 10, 10);
    assert.ok(Math.abs(c.x - vw / 2) < 1e-6 && Math.abs(c.y - vh / 2) < 1e-6);
    cam = makeCamera('K1', vw, vh, 0.3, 0.3, cfg, 0, 0);
    v = visibleRect(cam);
    assert.ok(Math.abs(v.x0 - (-1)) < 1e-9, '왼쪽은 벽 두께 1칸까지만 보인다');
    assert.ok(Math.abs(v.y0 - (-BAND[vh] / (vh / 9))) < 1e-9, '위쪽은 HUD 띠 높이만큼 올라가서 멈춘다(I-07) ' + v.y0);
    cam = makeCamera('K1', vw, vh, 19.7, 19.7, cfg, 0, 0);
    v = visibleRect(cam);
    assert.ok(Math.abs(v.x1 - 21) < 1e-9 && Math.abs(v.y1 - 21) < 1e-9);
  }
});

test('K3 고정: 맵 전체가 보이고 플레이어 위치와 무관', () => {
  for (const [vw, vh] of SIZES) {
    const a = makeCamera('K3', vw, vh, 1, 1, cfg, 0, 0), b = makeCamera('K3', vw, vh, 19, 19, cfg, 0, 0);
    assert.deepEqual(a, b);
    const v = visibleRect(a);
    assert.ok(v.x0 <= -1 + 1e-9 && v.y0 <= -1 + 1e-9 && v.x1 >= 21 - 1e-9 && v.y1 >= 21 - 1e-9);
  }
});

test('T18 미니맵 회색 테두리 = 실제 가시 범위를 맵 경계에서 자른 것', () => {
  for (const [vw, vh] of SIZES) {
    let r = minimapViewport(makeCamera('K1', vw, vh, 10, 10, cfg, 0, 0), cfg);
    assert.deepEqual([r.x0, r.y0, r.x1, r.y1], [2, 5.5, 18, 14.5]);
    r = minimapViewport(makeCamera('K1', vw, vh, 0.5, 0.5, cfg, 0, 0), cfg);
    assert.deepEqual([r.x0, r.y0, r.x1], [0, 0, 15]);
    assert.ok(Math.abs(r.y1 - (9 - BAND[vh] / (vh / 9))) < 1e-9, '위쪽 구석: 세로는 0 ~ 9 - HUD 띠(칸) ' + r.y1);
    r = minimapViewport(makeCamera('K3', vw, vh, 10, 10, cfg, 0, 0), cfg);
    assert.deepEqual([r.x0, r.y0, r.x1, r.y1], [0, 0, 20, 20], '고정 카메라에서는 테두리가 맵 전체');
  }
});

test('HUD 배치: 두 해상도에서 화면 안에 들어가고 서로 겹치지 않으며 미니맵은 우상단', () => {
  for (const [vw, vh] of SIZES) {
    const L = hudLayout(vw, vh, cfg);
    for (const r of L.blockRects) assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= vw && r.y + r.h <= vh, JSON.stringify(r));
    const m = L.minimap.panel;
    assert.ok(m.x > vw / 2 && m.y < vh / 2);
    assert.ok(L.status.x + L.status.w < L.top.x && L.top.x + L.top.w < m.x, '겹침 없음');
    assert.ok(L.minimap.pitch >= 4 && L.minimap.pitch <= 6, 'pitch ' + L.minimap.pitch);
    assert.equal(pointInRects(L.blockRects, m.x + 5, m.y + 5), true);
    assert.equal(pointInRects(L.blockRects, vw / 2, vh / 2), false);
    const p0 = minimapPoint(L, 0, 0), p1 = minimapPoint(L, 20, 20);
    assert.ok(p0.x >= m.x && p1.x <= m.x + m.w && p1.y <= m.y + m.h);
  }
});

// ---- 조정 1라운드: 넓은 추적 카메라 K2 (N-70 범위 안, 세로 12칸) ----
test('K2 추적(넓게): 세로 12칸·가로 16:9 비례, 가로는 경기장 전체가 항상 보이고 세로만 따라간다', () => {
  assert.ok(cfg.camWideH >= 9 && cfg.camWideH <= 13, 'N-70 조정 범위(세로 9~13)');
  for (const [vw, vh] of SIZES) {
    let cam = makeCamera('K2', vw, vh, 10, 10, cfg, 0, 0), v = visibleRect(cam);
    assert.ok(Math.abs((v.y1 - v.y0) - 12) < 1e-9 && Math.abs((v.x1 - v.x0) - 12 * 16 / 9) < 1e-9);
    assert.ok(Math.abs(worldToScreen(cam, 10, 10).y - vh / 2) < 1e-6, '세로는 플레이어 중심');
    for (const [px, py] of [[0.3, 0.3], [19.7, 19.7], [0.3, 19.7], [10, 3], [10, 17]]) {
      cam = makeCamera('K2', vw, vh, px, py, cfg, 0, 0); v = visibleRect(cam);
      assert.ok(v.x0 <= 0 && v.x1 >= 20, '맵의 가로 전체가 보인다 ' + px);
      assert.ok(v.x0 >= -1 - 1e-9 && v.x1 <= 21 + 1e-9 && v.y0 >= -BAND[vh] / (vh / 12) - 1e-9 && v.y1 <= 21 + 1e-9, '위쪽은 HUD 띠, 나머지는 벽 두께까지만 보인다');
    }
    const r = minimapViewport(makeCamera('K2', vw, vh, 10, 10, cfg, 0, 0), cfg);
    assert.deepEqual([r.x0, r.y0, r.x1, r.y1], [0, 4, 20, 16], '미니맵 테두리 = 실제 가시 범위');
    const rt = minimapViewport(makeCamera('K2', vw, vh, 10, 0.5, cfg, 0, 0), cfg);
    assert.deepEqual([rt.x0, rt.y0, rt.x1], [0, 0, 20]);
    assert.ok(Math.abs(rt.y1 - (12 - BAND[vh] / (vh / 12))) < 1e-9, '맨 위: 세로는 0 ~ 12 - HUD 띠(칸) ' + rt.y1);
  }
});

test('K2 화면→월드→화면 왕복 오차 0.01칸 이하(흔들림 포함)', () => {
  for (const [vw, vh] of SIZES) for (const shake of [[0, 0], [3, -2]]) {
    for (let px = 0.3; px < 20; px += 2.37) for (let py = 0.3; py < 20; py += 3.11) {
      const cam = makeCamera('K2', vw, vh, px, py, cfg, shake[0], shake[1]);
      for (const [sx, sy] of [[0, 0], [vw, vh], [vw / 2, vh / 2], [123.5, 456.25]]) {
        const w = screenToWorld(cam, sx, sy), s = worldToScreen(cam, w.x, w.y);
        assert.ok(Math.abs(s.x - sx) < 1e-6 && Math.abs(s.y - sy) < 1e-6);
      }
    }
  }
});

test('추적 카메라(K1·K2): 맨 위에서도 HUD 패널이 맵과 북쪽 문 표시를 덮지 않는다 (I-07)', () => {
  const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  for (const mode of ['K1', 'K2']) for (const [vw, vh] of SIZES.concat([[1620, 910], [1024, 576], [2560, 1080]])) {
    const L = hudLayout(vw, vh, cfg, mode);
    for (const r of L.blockRects) assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= vw && r.y + r.h <= vh, JSON.stringify(r));
    assert.ok(L.status.x + L.status.w < L.top.x && L.top.x + L.top.w < L.minimap.panel.x, '패널끼리 겹침 없음');
    assert.equal(hudBandBottom(vw, vh, cfg, mode), L.minimap.panel.y + L.minimap.panel.h, 'HUD 띠의 아래 끝 = 가장 긴 패널(미니맵)의 아래 끝');
    for (const px of [0.3, 5, 10, 15, 19.7]) {
      const cam = makeCamera(mode, vw, vh, px, 0.3, cfg, 0, 0);
      const mapTop = worldToScreen(cam, 0, 0).y;
      for (const r of L.blockRects) assert.ok(r.y + r.h <= mapTop + 1e-6, mode + ' ' + vw + ': 패널이 맵 첫 줄 위에 있다');
      const p = worldToScreen(cam, px, 0.3);
      assert.equal(pointInRects(L.blockRects, p.x, p.y), false, '맨 윗줄에 선 플레이어가 패널 아래에 들어가지 않는다');
      // 북쪽 문 표시(draw.js: 폭 2.4칸, y -0.9 ~ -0.1칸)
      const a = worldToScreen(cam, 10 - 1.2, -0.9), b = worldToScreen(cam, 10 + 1.2, -0.1);
      const door = { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y };
      // 문 표시 검사는 목표 해상도(세로 720 이상)에서만 한다. 더 작은 창은 HUD 글자 하한 때문에 패널이 상대적으로 커진다.
      if (vh >= 720) for (const r of L.blockRects) assert.equal(hit(r, door), false, mode + ' ' + vw + ' px ' + px + ': 패널이 북쪽 문 표시와 겹치지 않는다');
    }
    // 화면 중간에서는 플레이어가 세로 중앙이라 위쪽 패널과 닿지 않는다
    const camMid = makeCamera(mode, vw, vh, 10, 10, cfg, 0, 0), pm = worldToScreen(camMid, 10, 10);
    assert.ok(Math.abs(pm.y - vh / 2) < 1e-6);
  }
});

// ---- 스폰 예고 화살표: 화면 밖이거나 HUD 패널에 가려진 문 ----
test('스폰 예고 화살표: 보이는 문에는 없고, 화면 밖이거나 패널에 가려진 문에는 패널 밖에 그린다', () => {
  for (const [vw, vh] of SIZES) {
    const u = vh / 1080, L = hudLayout(vw, vh, cfg, 'K2');
    const rects = L.blockRects.concat([{ x: 12 * u, y: vh - 62 * u, w: 500 * u, h: 52 * u }]);
    const inAny = (p) => rects.some((r) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h);
    assert.equal(warnArrowPos({ x: vw / 2, y: vh / 2 }, vw, vh, rects, u), null, '화면 가운데에 보이는 문');
    // 화면 밖(오른쪽, 아래)
    let a = warnArrowPos({ x: vw + 300, y: vh / 2 }, vw, vh, rects, u);
    assert.ok(a && a.x < vw && a.x > vw - 60 * u && Math.abs(a.y - vh / 2) < 1e-9);
    a = warnArrowPos({ x: vw / 2 + 200, y: vh + 80 }, vw, vh, rects, u);
    assert.ok(a && a.y < vh && !inAny(a));
    // 미니맵·상태·시간 패널에 가려진 문(화면 안): 화살표가 패널 밖에 있고 패널 아래쪽에 놓인다
    for (const r of L.blockRects) {
      const s = { x: r.x + r.w / 2, y: r.y + r.h / 2 };
      a = warnArrowPos(s, vw, vh, rects, u);
      assert.ok(a, '가려진 문에는 화살표가 있다');
      assert.equal(inAny(a), false, '화살표는 패널 밖');
      assert.ok(a.y > r.y + r.h && a.y < r.y + r.h + 60 * u && Math.abs(a.x - s.x) < 50 * u, '패널 바로 아래');
    }
    // 실제 상황: K2, 플레이어가 맨 아래 오른쪽 → 동쪽 문(20.5, 10)이 미니맵 패널 아래에 놓인다
    const cam = makeCamera('K2', vw, vh, 19.7, 19.7, cfg, 0, 0), door = worldToScreen(cam, 20.5, 10);
    assert.equal(pointInRects([L.minimap.panel], door.x, door.y), true, '전제: 문 중심이 미니맵 패널 안');
    a = warnArrowPos(door, vw, vh, rects, u);
    assert.ok(a && !inAny(a) && a.y > L.minimap.panel.y + L.minimap.panel.h);
  }
});
