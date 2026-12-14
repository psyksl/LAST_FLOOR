// 고정 시간 간격 루프의 누적기. 렌더 주기와 무관하게 같은 틱 수가 진행된다.
export function makeLoop(tickHz) {
  return { dt: 1 / tickHz, acc: 0, maxSteps: 8 };
}
// 이번 프레임에 진행할 틱 수를 돌려주고 누적기를 갱신한다.
export function consumeFrame(loop, frameDt) {
  loop.acc += Math.min(Math.max(frameDt, 0), 0.25);
  let n = 0;
  while (loop.acc >= loop.dt - 1e-12 && n < loop.maxSteps) { loop.acc -= loop.dt; n++; }
  if (n === loop.maxSteps && loop.acc > loop.dt) loop.acc = 0;   // 너무 밀리면 버린다(느려질 뿐 건너뛰지 않음)
  return n;
}
export function loopAlpha(loop) { return Math.min(1, Math.max(0, loop.acc / loop.dt)); }
