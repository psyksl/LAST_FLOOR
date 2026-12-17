// 키·마우스 → 틱 단위 입력. 누르는 순간 1회만 전달한다(자동 반복 없음).
// 입력은 이 "기능 이름 → 키" 표 하나로 관리한다(P2_PLAN 3.1). 키 설정 화면은 없다.
export const KEYMAP = {
  moveUp: ['KeyW', 'ArrowUp'], moveDown: ['KeyS', 'ArrowDown'], moveLeft: ['KeyA', 'ArrowLeft'], moveRight: ['KeyD', 'ArrowRight'],
  harvest: ['KeyE'],                                   // 정밀 채취(커서 칸)
  reserveLoad: ['KeyQ'],                               // 예비 발판을 손에 든다
  reservePlace: ['KeyF'],                              // 예비 발판을 커서가 가리킨 구멍에 바로 놓는다(F1 측정 표시와는 다른 기능)
  slot1: ['Digit1', 'Numpad1'], slot2: ['Digit2', 'Numpad2'], slot3: ['Digit3', 'Numpad3'], slot4: ['Digit4', 'Numpad4'], slot5: ['Digit5', 'Numpad5'],
  pause: ['Escape', 'KeyP'], mute: ['KeyM'], debug: ['F1'], restart: ['KeyR'], confirm: ['Enter', 'NumpadEnter'],
  fire: ['Mouse0'],                                    // 빈손: 자동 채취 / 보유: 발사
  place: ['Mouse2'],                                   // 든 발판 설치
  modeNext: ['WheelDown'], modePrev: ['WheelUp'],      // 공격 방식 순환(가진 방식만)
};
const FN_OF = {};
for (const fn in KEYMAP) for (const code of KEYMAP[fn]) FN_OF[code] = fn;
const MOVE = { moveUp: [0, -1], moveDown: [0, 1], moveLeft: [-1, 0], moveRight: [1, 0] };

export function createInput(target, handlers) {
  const I = { down: {}, e: 0, q: 0, f: 0, l: 0, r: 0, slot: 0, wheel: 0, mx: 0, my: 0, hasMouse: false, travel: 0, enabled: false };
  const W = { acc: 0, last: -1e9, ignoreUntil: -1e9 };      // 휠 누적(작은 값용)
  window.addEventListener('keydown', (ev) => {
    const fn = FN_OF[ev.code];
    // Tab은 비워 둔 키다. 플레이 중에는 포커스가 캔버스 밖으로 나가지 않게만 한다.
    if (fn in MOVE || fn === 'debug' || (ev.code === 'Tab' && I.enabled)) ev.preventDefault();
    if (ev.repeat || !fn) return;
    if (handlers.onKey && handlers.onKey(fn) === true) { ev.preventDefault(); return; }   // 처리한 키가 포커스된 버튼을 다시 누르지 않게 한다
    if (!I.enabled) return;
    if (fn in MOVE) I.down[ev.code] = MOVE[fn];
    else if (fn === 'harvest') I.e = Math.min(2, I.e + 1);
    else if (fn === 'reserveLoad') I.q = Math.min(2, I.q + 1);
    else if (fn === 'reservePlace') I.f = Math.min(2, I.f + 1);
    else if (fn.slice(0, 4) === 'slot') I.slot = Number(fn.slice(4));
  });
  window.addEventListener('keyup', (ev) => { delete I.down[ev.code]; });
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
    const fn = FN_OF['Mouse' + ev.button];
    if (fn === 'fire') I.l = Math.min(2, I.l + 1);
    else if (fn === 'place') I.r = Math.min(2, I.r + 1);
  });
  target.addEventListener('wheel', (ev) => {
    ev.preventDefault();
    if (!I.enabled || ev.deltaY === 0) return;
    // 마우스 휠 한 칸(큰 값)은 그대로 한 칸이다. 트랙패드나 고해상도 휠처럼 작은 값이 잇달아 오면 모아서 한 칸으로 치고,
    // 한 칸을 넘긴 뒤 0.18초 동안의 나머지 작은 값은 버린다(한 번 쓸었는데 여러 번 바뀌지 않게).
    const d = ev.deltaY * (ev.deltaMode === 1 ? 40 : (ev.deltaMode === 2 ? 400 : 1)), now = performance.now();
    let steps = 0;
    if (Math.abs(d) >= 50) { steps = 1; W.acc = 0; }
    else if (now >= W.ignoreUntil) {
      if (now - W.last > 200 || Math.sign(d) !== Math.sign(W.acc)) W.acc = 0;
      W.acc += d;
      if (Math.abs(W.acc) >= 30) { steps = 1; W.acc = 0; W.ignoreUntil = now + 180; }
    }
    W.last = now;
    if (!steps) return;
    const fn = FN_OF[d > 0 ? 'WheelDown' : 'WheelUp'];
    I.wheel = Math.max(-3, Math.min(3, I.wheel + (fn === 'modeNext' ? 1 : -1)));   // 한 틱에 한 칸씩 처리한다
  }, { passive: false });
  target.addEventListener('contextmenu', (ev) => ev.preventDefault());
  window.addEventListener('blur', () => { inputClear(I); if (handlers.onBlur) handlers.onBlur(); });
  return I;
}
// 눌린 키와 대기 중인 입력을 모두 비운다(일시정지, 포커스 이탈, 재시작).
export function inputClear(I) { I.down = {}; I.e = 0; I.q = 0; I.f = 0; I.l = 0; I.r = 0; I.slot = 0; I.wheel = 0; }
// 한 틱 분량의 입력을 꺼낸다.
export function inputPoll(I) {
  let mx = 0, my = 0;
  for (const code in I.down) { mx += I.down[code][0]; my += I.down[code][1]; }
  const out = { mx: Math.sign(mx), my: Math.sign(my), e: I.e > 0, q: I.q > 0, f: I.f > 0, lmb: I.l > 0, rmb: I.r > 0, slot: I.slot, wheel: Math.sign(I.wheel) };
  if (I.e > 0) I.e--; if (I.q > 0) I.q--; if (I.f > 0) I.f--; if (I.l > 0) I.l--; if (I.r > 0) I.r--;
  I.slot = 0; I.wheel -= Math.sign(I.wheel);
  return out;
}
