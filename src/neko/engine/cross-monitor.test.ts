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
// Rust neko_screen.rs 의 drag_to·monitors_from 과 같은 규칙: 지금 모니터를 16(막 떠난 모니터로는 28) 넘게 벗어나 들어가야 옮긴다
const beyond = ({ rect: [x, y, w, h] }: Monitor, p: number[]) => Math.max(x - p[0], p[0] - x - w, y - p[1], p[1] - y - h, 0);
const dragTo = (cur: Monitor, p: number[], left: Monitor | null) => [A, B, C].find((m) => m !== cur && inside(m, p) && beyond(cur, p) >= (m === left ? 28 : 16));
const monitorsFrom = (o: Monitor) => [A, B, C].map(({ rect: [x, y, w, h], ground }): [number, number, number, number, number] => [x - o.rect[0], y - o.rect[1], w, h, y - o.rect[1] + ground]);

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
  n.setGround(cur.ground); n.setMonitors(monitorsFrom(cur)); n.setWander(false); n.step(60);
  const point = (type: string, g: number[], m: Monitor) =>
    cv.dispatchEvent(Object.assign(new MouseEvent(type, { clientX: g[0] - m.rect[0], clientY: g[1] - m.rect[1] }), { pointerId: 1, pointerType: "mouse" }));
  const global = (p: number[]) => [cur.rect[0] + p[0], cur.rect[1] + p[1]];
  const g0 = global([n.cat.head.x, n.cat.head.y]);
  point("pointerdown", g0, cur); now += 200;
  for (let i = 0; i <= 120; i++) { point("pointermove", g0.map((s, k) => s + ((start[k] - s) * i) / 120), cur); n.step(2); now += 16; }
  n.step(240);
  let g = start, held = n.held, old: Monitor[] = [];
  const cat = [global(n.held!)], cursor = [g];
  let moves = 0, counted = 0, left: Monitor | null = null;
  for (let t = 0; t < 1200; t += 16) {
    now += 16;
    const next = [g[0] + v[0] * 0.016, g[1] + v[1] * 0.016];
    if ([A, B, C].some((m) => inside(m, next))) g = next;
    point("pointermove", g, old.shift() ?? cur);
    n.step(2);
    cat.push(global(n.held!)); cursor.push(g);
    if (moves) counted = Math.max(counted, n.lateMoves);
    if (t % 32) continue;
    const to = dragTo(cur, global(held!), left);
    if (to) {
      const was = global(n.held!), o = left = cur;
      n.shiftWorld(cur.rect[0] - to.rect[0], cur.rect[1] - to.rect[1], to.ground);
      cur = to; n.setMonitors(monitorsFrom(cur)); size(); n.resize();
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

/**
 * 0.1.44 로그(사용자: 줄었는데 한 번씩 튄다): 목덜미 (1647, 819) → (1675, 819) → (1725, 819) 로 1초에 3번 건넜다. 엔진이 끝 63px(60·1.05)
 * 안쪽에 묶어 둔 목덜미가 손이 경계를 넘는 순간 한꺼번에 따라붙었고(손 60px/s 인데 8.3px/8ms), 그사이 낡은 알림 대신 커서로 봤다.
 * 손을 전역 path 로 움직이며 화면 창·Rust 가 하는 대로(16ms 알림·폴러, 옮기는 동안 알림 버림, 옛 창 좌표 하나) 돌린다.
 */
function ride(from: Monitor, path: (t: number) => number[], ms: number) {
  let cur = from, left: Monitor | null = null, hidden = 0, key = "", old: Monitor[] = [];
  const size = () => Object.assign(window, { innerWidth: cur.rect[2], innerHeight: cur.rect[3] });
  size();
  const cv = document.createElement("canvas");
  const n = createNeko(cv, { transparent: true, world: true, scale: 1.05 }) as Engine & { cat: { x: number; y: number; mode: string } };
  n.setGround(cur.ground); n.setMonitors(monitorsFrom(cur)); n.setWander(false); n.step(60);
  const point = (type: string, g: number[], m = cur) =>
    cv.dispatchEvent(Object.assign(new MouseEvent(type, { clientX: g[0] - m.rect[0], clientY: g[1] - m.rect[1] }), { pointerId: 1, pointerType: "mouse" }));
  const global = (p: number[]) => [cur.rect[0] + p[0], cur.rect[1] + p[1]];
  const g0 = global([n.cat.head.x, n.cat.head.y]), start = path(0);
  point("pointerdown", g0); now += 200;
  for (let i = 0; i <= 120; i++) { point("pointermove", g0.map((s, k) => s + ((start[k] - s) * i) / 120)); n.step(2); now += 16; }
  n.step(400);
  let told = global(n.held!), prev = told, speed = 0;
  const went: string[] = [], depths: number[] = [];
  for (let t = 0; t < ms; t += 8) {
    now += 8;
    if (t % 16 === 0) point("pointermove", path(t), old.shift() ?? cur);
    n.step(1);
    const g = global(n.held!);
    speed = Math.max(speed, Math.hypot(g[0] - prev[0], g[1] - prev[1]) / 0.008);
    prev = g;
    if (hidden && now >= hidden) { hidden = 0; key = ""; }
    if (t % 16 === 8 && !hidden) { const k = n.held!.map(Math.round).join(); if (k !== key) { key = k; told = g; } }
    const to = t % 16 === 0 && !hidden ? dragTo(cur, told, left) : undefined;
    if (!to) continue;
    depths.push(beyond(cur, told));
    old = [left = cur];
    n.shiftWorld(cur.rect[0] - to.rect[0], cur.rect[1] - to.rect[1], to.ground);
    cur = to; n.setMonitors(monitorsFrom(cur)); size(); n.resize();
    hidden = now + 48;
    went.push(to === A ? "A" : to === B ? "B" : "C");
  }
  /** 놓고 5초: 한 스텝에 가장 멀리 간 거리와 끝 자리(전역) */
  const drop = () => {
    let p = global([n.cat.x, n.cat.y]), step = 0;
    point("pointerup", path(ms));
    for (let i = 0; i < 600; i++) { n.step(1); const q = global([n.cat.x, n.cat.y]); step = Math.max(step, Math.hypot(q[0] - p[0], q[1] - p[1])); p = q; }
    return { step, at: p, mode: n.cat.mode };
  };
  return { went: went.join(""), speed, depths, held: prev, drop, n };
}

test.each<[string, Monitor, (t: number) => number[], number, string, number]>([
  ["느리게 오른쪽", A, (t) => [1600 + 0.06 * t, 819], 4000, "B", 80],
  ["느리게 왼쪽", B, (t) => [1800 - 0.06 * t, 819], 4000, "A", 80],
  ["쉬었다가 조금 더(로그 12:16:31)", A, (t) => [t < 600 ? 1690 : Math.min(1735, 1690 + (t - 600) * 0.15), 819], 2000, "B", 200],
  ["빨리 오른쪽", A, (t) => [1500 + 0.9 * t, 819], 600, "B", 1100],
  ["빨리 왼쪽", B, (t) => [1900 - 0.9 * t, 700], 600, "A", 1100],
  ["느리게 아래", A, (t) => [1000, 1000 + 0.06 * t], 5000, "C", 160], // 아래 모니터 위쪽에선 두 배로 따라잡는다
  ["느리게 위", C, (t) => [1000, 1300 - 0.06 * t], 5500, "A", 160],
  ["모서리 지나기(로그 12:16:24)", C, (t) => [1500 + 0.2 * t, 1200 - 0.2 * t], 2500, "AB", 700],
  ["아래에서 바로 오른쪽으로", C, (t) => [1660 + 0.2 * t, 1200 - 0.2 * t], 2500, "B", 700],
])("%s: 한 번씩만 건너고 목덜미가 손보다 빨리 튀지 않는다", (_name, from, path, ms, want, fast) => {
  const r = ride(from, path, ms);
  expect(r.went).toBe(want);
  expect(r.speed).toBeLessThan(fast); // 같은 규칙에 옛 엔진을 넣으면 손 60px/s 에 558px/s
  expect(Math.min(...r.depths)).toBeGreaterThanOrEqual(16); // 경계 앞에서 건너가지 않는다
  r.n.destroy();
});

test.each<[string, (t: number) => number[], number]>([
  ["경계에서 ±8px", (t) => [1710 + 8 * Math.sin(t / 150), 819], 0],
  ["경계에서 ±20px(1초에 한 번)", (t) => [1710 + 20 * Math.sin(t / 150), 819], 1],
  ["세 모니터가 만나는 모서리에서 반지름 25px", (t) => [1710 + 25 * Math.sin(t / 200), 1112 + 25 * Math.cos(t / 200)], 1],
])("%s 흔들어도 오가지 않는다", (_name, path, most) => {
  const r = ride(A, path, 6000);
  expect(r.went.length).toBeLessThanOrEqual(most);
  r.n.destroy();
});

test.each<[string, Monitor, number[], Monitor]>([
  ["오른쪽 끝", A, [1705, 819], A],
  ["왼쪽 끝", B, [1715, 500], B],
  ["바닥 끝(아래 모니터와 맞닿음)", A, [1000, 1105], A],
  ["아래로 걸친 채", A, [1000, 1140], A],
  ["아래 모니터 위쪽", C, [1000, 1175], C],
])("맞닿은 끝에 걸쳐 놓아도 순간이동하지 않고 그 모니터 안에 선다: %s", { repeats: 7 }, (_name, from, at, home) => {
  const r = ride(from, () => at, 300);
  const d = r.drop();
  expect(d.step).toBeLessThan(14); // 떨어지는 가장 빠른 속도(1500·1.05)가 스텝에 13.1. 옛 벽은 놓는 순간 48 당겼다
  expect(inside(home, d.at)).toBe(true);
  r.n.destroy();
});

test("모니터가 하나뿐이거나 막힌 끝이면 예전처럼 안쪽에 묶는다", () => {
  const r = ride(A, () => [5, 20], 300); // 왼쪽·위는 옆 모니터가 없다
  expect(r.held[0]).toBeCloseTo(63, 0);
  expect(r.held[1]).toBeCloseTo(31.5, 0);
  r.n.destroy();
});

test("네코가 갖고 놀던 물건을 끌어 넘겨도 놓기 전에 다른 모니터에 보이고, 놓은 모니터로 옮긴다(사용자 2026-12-30)", () => {
  Object.assign(window, { innerWidth: A.rect[2], innerHeight: A.rect[3] });
  const cv = document.createElement("canvas"), n = createNeko(cv, { transparent: true, world: true, scale: 1 }) as Engine;
  n.setGround(A.ground); n.setMonitors(monitorsFrom(A)); n.setWander(false);
  const shape = { v: 1, parts: [{ t: "circle", x: 0, y: -8, r: 8, c: "red" }] };
  n.setDecor([{ id: "a", shape, size: "large", surface: "floor", u: 0.5, at: "screen" }] as never); n.step(30);
  const seen: ({ x: number; bottom: number } | null)[] = [], put: unknown[] = [], moved: unknown[] = []; let held: string[] = [];
  n.on("decorCarry", (c) => { seen.push(c); }); n.on("decorPutOn", (p) => { put.push(p); }); n.on("decorMove", (m) => { moved.push(m); }); n.on("decorHeld", (h) => { held = h; });
  const point = (type: string, x: number, y: number) => cv.dispatchEvent(Object.assign(new MouseEvent(type, { clientX: x, clientY: y }), { pointerId: 1, pointerType: "mouse" }));
  const [g] = n.stage.gifts; // 누르는 칸은 그릴 때 정해진다(시험은 안 그린다)
  point("pointerdown", g.x, g.bottom - g.h / 2); point("pointermove", 1000, 500); n.step(5);
  expect(held).toEqual(["a"]); expect(seen[seen.length - 1]).toMatchObject({ x: 1000 });
  point("pointermove", 2200, 500); n.step(120);
  const last = seen[seen.length - 1]!; expect(last.x).toBeGreaterThan(2100); expect(put).toEqual([]);
  point("pointerup", 2200, 500); n.step(5);
  expect(put).toEqual([{ id: "a", on: 1, x: expect.closeTo(last.x - B.rect[0], 0), y: expect.any(Number) }]); expect(moved).toEqual([]); expect(seen[seen.length - 1]).toBeNull(); expect(held).toEqual([]);
});
