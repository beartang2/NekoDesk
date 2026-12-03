// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createNeko, type NekoController } from "./neko-engine";

/**
 * 마당의 나비(사용자: 모니터 밖으로 나간다, 고양이와 멀어지면 따라온다 — 더 자연스럽게). 모니터·그리는 영역에서 잘리지 않고,
 * 고양이가 멀어져도 밀리지 않고 날아온다. 나비가 그려진 것은 2D 그림 호출(날개 색을 칠할 때의 마지막 translate 와 흐림)로 본다
 */
type Fly = { x: number; y: number; c1: string };
type Engine = NekoController & { step(n: number): void; draw(): void; readonly leftovers: number; readonly cat: { x: number; y: number; head: { x: number; y: number }; act: { b: Fly } | null } };
const W = 1710, H = 1112, GROUND = 1112, DT = 1 / 120;
/** 나는 가장 빠른 속도(420) + 팔랑임(60), S = 1 */
const MAX_STEP = 480 * DT + 1e-6;
/** 나비 그림이 차지하는 크기(몸 가운데에서) */
const WING = { side: 16, top: 24, bottom: 4 };

let now = 0, alpha = 1, at = [0, 0], draws: { x: number; y: number; alpha: number; fill: unknown }[] = [];
beforeEach(() => {
  now = 1000;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("Path2D", class { constructor() { return new Proxy(this, { get: () => () => {} }); } });
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (t, k: string) => k in t ? t[k]
      : k === "translate" ? (x: number, y: number) => { at = [x, y]; }
      : /ImageData$/.test(k) ? (...n: number[]) => ({ data: new Uint8ClampedArray(4 * n.slice(-2).reduce((a, b) => a * Math.max(1, b), 1)).fill(255) })
      : /Gradient$/.test(k) ? () => ({ addColorStop() {} })
      : k === "measureText" ? () => ({ width: 10 }) : k === "createPattern" ? () => ({ setTransform() {} }) : () => {},
    set: (t, k: string, v) => { if (k === "globalAlpha") alpha = v as number; else t[k] = v; if (k === "fillStyle") draws.push({ x: at[0], y: at[1], alpha, fill: v }); return true; },
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
  HTMLCanvasElement.prototype.setPointerCapture = () => {};
  // 시드 난수(mulberry32) — 늘 같은 나비
  let seed = 11;
  vi.spyOn(Math, "random").mockImplementation(() => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function yard(x: number) {
  Object.assign(window, { innerWidth: W, innerHeight: H });
  const cv = document.createElement("canvas");
  const n = createNeko(cv, { transparent: true, world: true, scale: 1 }) as Engine;
  n.setGround(GROUND); n.setWander(false); n.step(60);
  n.cat.x = x; n.step(60);
  n.act("butterfly");
  const point = (type: string, p: number[]) =>
    cv.dispatchEvent(Object.assign(new MouseEvent(type, { clientX: p[0], clientY: p[1] }), { pointerId: 1, pointerType: "mouse" }));
  /** 머리를 잡는다 */
  const grab = () => { const p = [n.cat.head.x, n.cat.head.y]; point("pointerdown", p); now += 200; return p; };
  return { n, point, grab, b: n.cat.act!.b };
}
/** 한 스텝씩 돌리며 나비의 스텝당 이동과, 그려졌을 때 그림이 영역·모니터 밖으로 나간 정도(보이는데 잘린 만큼)를 잰다 */
function watch(n: Engine, b: Fly, steps: number, each?: (i: number) => void, spot = (p: Fly) => [p.x, p.y]) {
  let move = 0, cut = 0, shown = 0, clear = 0, p = spot(b);
  for (let i = 0; i < steps; i++) {
    each?.(i);
    n.step(1); now += 1000 * DT;
    const q = spot(b);
    move = Math.max(move, Math.hypot(q[0] - p[0], q[1] - p[1])); p = q;
    if (i % 4) continue;
    draws = []; n.draw();
    const d = draws.find((o) => o.x === b.x && o.y === b.y && o.fill === b.c1);
    if (!d || d.alpha < 0.02) continue;
    shown++;
    if (d.alpha >= 0.5) clear++;
    const r = n.region;
    cut = Math.max(cut,
      Math.max(r.x, 0) - (b.x - WING.side), b.x + WING.side - Math.min(r.x + r.w, W),
      Math.max(r.y, 0) - (b.y - WING.top), b.y + WING.bottom - Math.min(r.y + r.h, H));
  }
  return { move, cut, shown, clear };
}

describe("마당의 나비", () => {
  test.each([["왼쪽 끝", 100], ["가운데", 855], ["오른쪽 끝", 1610]])("%s: 1분 동안 모니터 안에서 날고, 보일 땐 잘리지 않는다", (_name, x) => {
    const { n, b } = yard(x);
    let lo = Infinity, hi = -Infinity, top = Infinity, low = -Infinity;
    const r = watch(n, b, 7200, () => { lo = Math.min(lo, b.x); hi = Math.max(hi, b.x); top = Math.min(top, b.y); low = Math.max(low, b.y); });
    expect(lo).toBeGreaterThanOrEqual(20); // 옛 코드: 왼쪽으로 -96, 오른쪽으로 1840 까지 나갔다
    expect(hi).toBeLessThanOrEqual(W - 20);
    expect(top).toBeGreaterThanOrEqual(27);
    expect(low).toBeLessThanOrEqual(GROUND - 25);
    expect(r.move).toBeLessThan(MAX_STEP);
    expect(r.cut).toBeLessThanOrEqual(0);
    expect(r.clear).toBeGreaterThan(1750); // 1800번 그리는 동안 거의 늘 또렷하다(뛰어 덮치고 달아나는 동안에도)
    n.destroy();
  }, 30_000);

  test("잡아서 한 번에 멀리 옮겨도 나비는 나는 속도로 날아와 고양이 곁에 온다", () => {
    const { n, b, grab, point } = yard(300);
    n.step(240);
    const from = grab(), to = [1400, 400];
    const r = watch(n, b, 960, (i) => { if (i % 2 === 0 && i <= 60) point("pointermove", from.map((s, k) => s + ((to[k] - s) * i) / 60)); });
    expect(n.held![0]).toBeCloseTo(1400, 0); // 0.5초에 1100px
    expect(r.move).toBeLessThan(MAX_STEP); // 옛 코드: 고양이와 같이 밀려 17.5
    expect(r.cut).toBeLessThanOrEqual(0);
    expect(Math.abs(b.x - n.cat.x)).toBeLessThan(260); // 8초 뒤엔 곁에(들려 있는 높이로도 올라온다)
    expect(Math.abs(b.y - n.cat.y)).toBeLessThan(300);
    n.destroy();
  });

  test.each([["왼쪽 끝", 100], ["가운데", 855], ["오른쪽 끝", 1610]])("%s에서 끝나면 모니터 안에서 흐려지며 사라진다", (_name, x) => {
    const { n, b } = yard(x);
    n.step(600);
    n.act(null);
    const r = watch(n, b, 230);
    expect(n.leftovers).toBe(0);
    expect(r.shown).toBeGreaterThan(40); // 1.8초(54번 그리기) 동안 — 끝까지 가기 전에 툭 사라지지 않는다
    expect(r.cut).toBeLessThanOrEqual(0);
    expect(r.move).toBeLessThan(MAX_STEP);
    expect(b.x).toBeGreaterThanOrEqual(20);
    expect(b.x).toBeLessThanOrEqual(W - 20);
    n.destroy();
  });

  test.each([["쫓는 중", false], ["사라지는 중", true]])("다른 모니터로 넘어가도 전역 자리가 이어진다(%s)", (_name, leaving) => {
    const { n, b, grab, point } = yard(1500);
    n.step(240);
    grab(); point("pointermove", [1700, 600]); n.step(60);
    if (leaving) n.act(null);
    let off = [0, 0];
    const r = watch(n, b, 200, (i) => {
      if (i !== 20) return;
      n.shiftWorld(-1710, -32, 1080); off = [1710, 32];
      Object.assign(window, { innerWidth: 1920, innerHeight: 1080 }); n.resize();
    }, (p) => [p.x + off[0], p.y + off[1]]);
    expect(r.move).toBeLessThan(MAX_STEP); // 옛 코드(사라지는 중): 안 옮겨져 352 튄다
    n.destroy();
  });

  test("넘어온 뒤엔 옆 모니터에서 날아 들어온다", () => {
    const { n, b, grab, point } = yard(1500);
    n.step(240);
    grab(); point("pointermove", [1700, 600]); n.step(60);
    n.shiftWorld(-1710, -32, 1080);
    Object.assign(window, { innerWidth: 1920, innerHeight: 1080 }); n.resize();
    point("pointermove", [200, 500]);
    expect(b.x).toBeLessThan(0);
    const r = watch(n, b, 480);
    expect(r.move).toBeLessThan(MAX_STEP);
    expect(b.x).toBeGreaterThan(20);
    expect(Math.abs(b.x - n.cat.x)).toBeLessThan(260);
    n.destroy();
  });
});
