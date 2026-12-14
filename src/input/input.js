// 키·마우스 → 틱 단위 입력. 누르는 순간 1회만 전달한다(자동 반복 없음).
const MOVE_KEYS = {
  KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0],
};

export function createInput(target, handlers) {
  const I = { down: {}, e: 0, l: 0, r: 0, mx: 0, my: 0, hasMouse: false, travel: 0, enabled: false };
  window.addEventListener('keydown', (ev) => {
    if (ev.code in MOVE_KEYS || ev.code === 'Tab' || ev.code === 'F1') ev.preventDefault();
    if (ev.repeat) return;
    if (handlers.onKey && handlers.onKey(ev.code) === true) { ev.preventDefault(); return; }   // 처리한 키가 포커스된 버튼을 다시 누르지 않게 한다
    if (!I.enabled) return;
    if (ev.code in MOVE_KEYS) I.down[ev.code] = true;
    else if (ev.code === 'KeyE') I.e = Math.min(2, I.e + 1);
  });
  window.addEventListener('keyup', (ev) => { if (ev.code in MOVE_KEYS) delete I.down[ev.code]; });
  target.addEventListener('mousemove', (ev) => {
    const r = target.getBoundingClientRect();
    const x = ev.clientX - r.left, y = ev.clientY - r.top;
    if (I.hasMouse) I.travel += Math.hypot(x - I.mx, y - I.my);
    I.mx = x; I.my = y; I.hasMouse = true;
  });
  target.addEventListener('mousedown', (ev) => {
    const r = target.getBoundingClientRect();
    I.mx = ev.clientX - r.left; I.my = ev.clientY - r.top; I.hasMouse = true;
    if (handlers.onMouseDown && handlers.onMouseDown(ev.button, I.mx, I.my) === true) return;
    if (!I.enabled) return;
    if (ev.button === 0) I.l = Math.min(2, I.l + 1);
    else if (ev.button === 2) I.r = Math.min(2, I.r + 1);
  });
  target.addEventListener('contextmenu', (ev) => ev.preventDefault());
  window.addEventListener('blur', () => { inputClear(I); if (handlers.onBlur) handlers.onBlur(); });
  return I;
}
// 눌린 키와 대기 중인 입력을 모두 비운다(일시정지, 포커스 이탈, 재시작).
export function inputClear(I) { I.down = {}; I.e = 0; I.l = 0; I.r = 0; }
// 한 틱 분량의 입력을 꺼낸다.
export function inputPoll(I) {
  let mx = 0, my = 0;
  for (const code in I.down) { mx += MOVE_KEYS[code][0]; my += MOVE_KEYS[code][1]; }
  const out = { mx: Math.sign(mx), my: Math.sign(my), e: I.e > 0, lmb: I.l > 0, rmb: I.r > 0 };
  if (I.e > 0) I.e--; if (I.l > 0) I.l--; if (I.r > 0) I.r--;
  return out;
}
