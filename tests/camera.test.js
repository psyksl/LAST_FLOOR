import test from 'node:test';
import assert from 'node:assert/strict';
import { makeConfig } from '../src/config.js';
import { makeCamera, worldToScreen, screenToWorld, visibleRect, minimapViewport, hudLayout, pointInRects, minimapPoint } from '../src/render/camera.js';

const cfg = makeConfig();
const SIZES = [[1280, 720], [1920, 1080]];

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
    assert.ok(Math.abs(v.x0 - (-1)) < 1e-9 && Math.abs(v.y0 - (-1)) < 1e-9, '벽 두께 1칸까지만 보인다');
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
    assert.deepEqual([r.x0, r.y0, r.x1, r.y1], [0, 0, 15, 8]);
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
