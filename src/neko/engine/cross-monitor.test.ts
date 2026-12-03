// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createNeko, type NekoController } from "./neko-engine";

/**
 * 마당: 고양이를 잡고 모니터를 넘길 때 전역 자리가 이어지는가(사용자: 자꾸 반대쪽으로 팍 튄다). 사용자 모니터 배치 그대로다.
 * 알림 순서는 작은 Tauri 창으로 잰 것: 포인터 알림은 16ms 에 하나, 창을 옮겼다는 알림 바로 뒤에 옛 창 좌표 알림이 하나 더 온다.
 */
type Monitor = { rect: [number, number, number, number]; ground: number };
const A: Monitor = { rect: [0, 0, 1710, 1112], ground: 1112 };
const B: Monitor = { rect: [1710, 32, 1920, 1080], ground: 1080 };
const C: Monitor = { rect: [656, 1112, 1373, 954], ground: 954 };
const inside = ({ rect: [x, y, w, h] }: Monitor, p: number[]) => p[0] >= x && p[1] >= y && p[0] < x + w && p[1] < y + h;

type Engine = NekoController & {
  step(n: number): void;
  readonly cat: { head: { x: number; y: number } };
};
let now = 0;
beforeEach(() => {
  now = 1000;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("Path2D", class { constructor() { return new Proxy(this, { get: () => () => {} }); } });
  // 그림은 안 본다
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (t, k: string) => k in t ? t[k]
      : /ImageData$/.test(k) ? (...n: number[]) => ({ data: new Uint8ClampedArray(4 * n.slice(-2).reduce((a, b) => a * Math.max(1, b), 1)).fill(255) })
      : /Gradient$/.test(k) ? () => ({ addColorStop() {} })
      : k === "measureText" ? () => ({ width: 10 }) : k === "createPattern" ? () => ({ setTransform() {} }) : () => {},
    set: (t, k: string, v) => { t[k] = v; return true; },
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
  HTMLCanvasElement.prototype.setPointerCapture = () => {};
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

/** start 에서 초속 v 로 1.2초 끈다. 화면 창(NekoScreen)·Rust(follow)가 하는 대로: 목덜미가 다른 모니터에 들어가면 창을 옮긴다 */
function drag(from: Monitor, start: number[], v: number[], late: number) {
  let cur = from;
  const size = () => Object.assign(window, { innerWidth: cur.rect[2], innerHeight: cur.rect[3] });
  size();
  const cv = document.createElement("canvas");
  const n = createNeko(cv, { transparent: true, world: true, scale: 1 }) as Engine;
  n.setGround(cur.ground); n.setWander(false); n.step(60);
  const point = (type: string, g: number[], m: Monitor) =>
    cv.dispatchEvent(Object.assign(new MouseEvent(type, { clientX: g[0] - m.rect[0], clientY: g[1] - m.rect[1] }), { pointerId: 1, pointerType: "mouse" }));
  const global = (p: number[]) => [cur.rect[0] + p[0], cur.rect[1] + p[1]];
  const g0 = global([n.cat.head.x, n.cat.head.y]);
  point("pointerdown", g0, cur); now += 200;
  for (let i = 0; i <= 120; i++) { point("pointermove", g0.map((s, k) => s + ((start[k] - s) * i) / 120), cur); n.step(2); now += 16; }
  n.step(240);
  let g = start, held = n.held, old: Monitor[] = [];
  const cat = [global(n.held!)], cursor = [g];
  let moves = 0, counted = 0;
  for (let t = 0; t < 1200; t += 16) {
    now += 16;
    const next = [g[0] + v[0] * 0.016, g[1] + v[1] * 0.016];
    if ([A, B, C].some((m) => inside(m, next))) g = next;
    point("pointermove", g, old.shift() ?? cur);
    n.step(2);
    cat.push(global(n.held!)); cursor.push(g);
    if (moves) counted = Math.max(counted, n.lateMoves);
    if (t % 32) continue;
    const at = global(held!), to = [A, B, C].find((m) => m !== cur && inside(m, at));
    if (to) {
      const was = global(n.held!), o = cur;
      n.shiftWorld(cur.rect[0] - to.rect[0], cur.rect[1] - to.rect[1], to.ground);
      cur = to; size(); n.resize();
      expect(global(n.held!)[0]).toBeCloseTo(was[0], 6); // 넘어간 직후 전역 자리는 직전 그대로
      expect(global(n.held!)[1]).toBeCloseTo(was[1], 6);
      old = Array(late).fill(o);
      moves++;
    }
    held = n.held;
  }
  n.destroy();
  const len = Math.hypot(v[0], v[1]), along = (p: number[], q: number[]) => ((p[0] - q[0]) * v[0] + (p[1] - q[1]) * v[1]) / len;
  return {
    moves, counted, end: cur,
    /** 한 프레임(16ms)에 가장 멀리 간 거리 */
    step: Math.max(...cat.slice(1).map((p, i) => Math.hypot(p[0] - cat[i][0], p[1] - cat[i][1]))),
    /** 커서를 앞지른 거리 · 커서와 반대로 간 거리 */
    ahead: Math.max(...cat.map((p, i) => along(p, cursor[i]))),
    back: Math.max(...cat.slice(1).map((p, i) => -along(p, cat[i]))),
  };
}

const cases: [string, Monitor, number[], number[], Monitor][] = [
  ["내장 → 오른쪽", A, [1500, 500], [900, 0], B],
  ["오른쪽 → 내장", B, [1950, 500], [-900, 0], A],
  ["내장 → 오른쪽 천천히", A, [1600, 500], [250, 0], B],
  ["오른쪽 → 내장 천천히", B, [1810, 500], [-250, 0], A],
  ["내장 → 아래", A, [1000, 900], [0, 600], C],
  ["아래 → 내장", C, [1000, 1300], [0, -600], A],
  ["아래 → 오른쪽", C, [1900, 1300], [0, -600], B],
  ["오른쪽 → 아래", B, [1900, 950], [0, 600], C],
];
for (const [name, from, start, v, to] of cases) {
  test.each([0, 1, 2])(`${name}: 튀지 않고 한 번에 건너간다(옛 창 좌표 알림 %i개)`, (late) => {
    const r = drag(from, start, v, late);
    expect(r.moves).toBe(1);
    expect(r.end).toBe(to);
    expect(r.step).toBeLessThan(20); // 튈 때는 91~131
    expect(r.ahead).toBeLessThan(10); // 튈 때는 104~216
    expect(r.back).toBeLessThan(1);
    expect(r.counted).toBe(late);
  });
}

test("옮긴 지 오래면 옛 좌표로 읽지 않는다 — 손이 정말 멀리 간 것이다", () => {
  Object.assign(window, { innerWidth: 1710, innerHeight: 1112 });
  const cv = document.createElement("canvas");
  const n = createNeko(cv, { transparent: true, world: true, scale: 1 }) as Engine;
  n.setGround(1112); n.setWander(false); n.step(60);
  const point = (type: string, x: number, y: number) => cv.dispatchEvent(Object.assign(new MouseEvent(type, { clientX: x, clientY: y }), { pointerId: 1, pointerType: "mouse" }));
  point("pointerdown", n.cat.head.x, n.cat.head.y); now += 200;
  point("pointermove", 1700, 500);
  n.shiftWorld(-1710, -32, 1080);
  now += 300;
  point("pointermove", 1500, 500);
  expect(n.lateMoves).toBe(0);
  n.step(240);
  expect(n.held![0]).toBeCloseTo(1500, 0);
  n.destroy();
});

test("끌고 가는 중에 창이 옮겨져도(크기까지 바뀌어도) 꼬리가 튕기지 않는다", () => {
  vi.spyOn(Math, "random").mockReturnValue(0.5);
  const tail = (cross: boolean) => {
    Object.assign(window, { innerWidth: 9000, innerHeight: 4000 });
    const cv = document.createElement("canvas");
    const n = createNeko(cv, { transparent: true, world: true, scale: 1 }) as Engine & { cat: { tail: { x: number; y: number }[] } };
    n.setGround(3000); n.setWander(false); n.step(60);
    let x = n.cat.head.x, off = [0, 0];
    const y = n.cat.head.y - 300;
    const point = (type: string) => cv.dispatchEvent(Object.assign(new MouseEvent(type, { clientX: x + off[0], clientY: (type === "pointerdown" ? y + 300 : y) + off[1] }), { pointerId: 1, pointerType: "mouse" }));
    point("pointerdown"); now += 200;
    const out: number[] = [];
    for (let i = 0; i < 360; i++) {
      x += 7.5; point("pointermove"); n.step(1); now += 8;
      if (cross && i === 150) {
        n.shiftWorld(-1710, -32, 2968); off = [-1710, -32];
        Object.assign(window, { innerWidth: 8800, innerHeight: 4100 }); n.resize();
      }
      if (i > 150) out.push(...n.cat.tail.flatMap((t) => [t.x - off[0], t.y - off[1]]));
    }
    n.destroy();
    return out;
  };
  const still = tail(false), moved = tail(true);
  expect(Math.max(...still.map((v, i) => Math.abs(v - moved[i])))).toBeLessThan(1); // 튕길 때는 28
});
