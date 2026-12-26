// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createNeko, type NekoController } from "./neko-engine";

/**
 * 바닥선(사용자 2026-12-16 — 로봇청소기 밑이 잘려 안 보였다): 마당은 바닥선이 화면 맨 아래라 그 밑에 그린 것은 잘린다.
 * 놓인 소품(청소기·상자)은 바닥선 위에 그린다
 */
type Engine = NekoController & { step(n: number): void; draw(): void; readonly floorY: number; readonly S: number; readonly cat: { x: number; face: number; act: { on?: boolean; ph?: string } | null } };
const ctx = {} as Record<string, unknown>;

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("Path2D", class { constructor() { return new Proxy(this, { get: () => () => {} }); } });
  for (const k of Object.keys(ctx)) delete ctx[k];
  const g = new Proxy(ctx, {
    get: (t, k: string) => k in t ? t[k]
      : /ImageData$/.test(k) ? (...n: number[]) => ({ data: new Uint8ClampedArray(4 * n.slice(-2).reduce((a, b) => a * Math.max(1, b), 1)).fill(255) })
      : /Gradient$/.test(k) ? () => ({ addColorStop() {} })
      : k === "measureText" ? () => ({ width: 10 }) : k === "createPattern" ? () => ({ setTransform() {} }) : () => {},
    set: (t, k: string, v) => { t[k] = v; return true; },
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(g as never);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function yard() {
  Object.assign(window, { innerWidth: 1400, innerHeight: 900 });
  const n = createNeko(document.createElement("canvas"), { transparent: true, world: true, scale: 1 }) as Engine;
  n.setGround(840); n.setWander(false); n.setChase(false); n.step(240);
  return n;
}
const run = (n: Engine, steps: number) => { for (let i = 0; i < steps; i++) { n.step(1); n.draw(); } };

describe("바닥선 위에 놓인다(마당은 그 밑이 화면 밖)", { timeout: 60_000 }, () => {
  test("로봇청소기: 그림자·옆면이 바닥선을 안 넘고, 고양이도 그만큼 높이 탄다", () => {
    const n = yard();
    n.act("vacuum");
    run(n, 360);
    expect(n.cat.act?.on).toBe(true);
    expect(n.floorY).toBeLessThan(840 - 15); // 청소기 위(바닥선에서 19.6)
    const low: number[] = [];
    ctx.ellipse = (_x: number, y: number, rx: number, ry: number) => { if (rx > 40 * n.S) low.push(y + ry); };
    run(n, 120);
    expect(low.length).toBeGreaterThan(0);
    expect(Math.max(...low)).toBeLessThanOrEqual(840.01);
  });

  test("상자: 앞면 아래 끝이 바닥선", () => {
    const n = yard();
    n.act("box");
    run(n, 360);
    const low: number[] = [];
    ctx.arcTo = (x1: number, y1: number, x2: number, y2: number) => { if (Math.abs(x2 - x1) > 30 * n.S) low.push(Math.max(y1, y2)); };
    run(n, 60);
    expect(low.length).toBeGreaterThan(0);
    expect(Math.max(...low)).toBeLessThanOrEqual(840.01);
  });
});

test("돌아서도 발밑 그림자가 한 장 만에 튀지 않고 몸을 따라 옮겨 간다(사용자 2026-12-26 — 그림자가 깜빡인다)", { timeout: 60_000 }, () => {
  const n = yard(), xs: number[] = [];
  ctx.ellipse = (x: number, _y: number, rx: number) => { if (rx > 40 * n.S) xs.push(x - n.cat.x); };
  n.step(4); n.draw();
  n.cat.face = -n.cat.face;
  for (let i = 0; i < 30; i++) { n.step(4); n.draw(); } // 1초, 30장
  expect(xs.length).toBe(31);
  expect(Math.sign(xs[30])).toBe(-Math.sign(xs[0])); // 다 돌면 반대쪽
  expect(Math.max(...xs.slice(1).map((x, i) => Math.abs(x - xs[i])))).toBeLessThan(6 * n.S); // 전에는 한 장에 12
});
