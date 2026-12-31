// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";

/** 소품 겹(활동 소품·탈것)의 속: 잔 칸이 기기 2px 은 될 때만 잔 칸으로, 아니면 큰 칸으로(사용자 2026-12-24 — 도트 속에 원래 그림이 그대로 보인다) */
const seen = vi.hoisted(() => [] as { ghost?: boolean; inner?: boolean; fine?: number; fineIn?: { w: number; h: number } | null }[]);
vi.mock("./pixelate.js", async (orig) => { const m = await orig<typeof import("./pixelate")>(); return { ...m, pixelate: (src: never, o: never) => { seen.push(o); return m.pixelate(src, o); } }; });
import { createNeko, type NekoController } from "./neko-engine";
import { drawShape, setShapePixel, validateShape } from "./gift-shape";
import { pixelCell, pixelFine, pixelInner } from "./pixelate";

type Engine = NekoController & { step(n: number): void; draw(): void };
const put = vi.fn();
const xf = vi.fn();
const get = vi.fn((_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(4 * w * h).fill(255) }));
let now = 0;
beforeEach(() => {
  now = 1000;
  put.mockClear(); get.mockClear(); xf.mockClear();
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("Path2D", class { constructor() { return new Proxy(this, { get: () => () => {} }); } });
  const ctx = new Proxy({ putImageData: put, getImageData: get, setTransform: xf } as Record<string, unknown>, {
    get: (t, k: string) => k in t ? t[k]
      : k === "createImageData" ? (w: number, h: number) => ({ data: new Uint8ClampedArray(4 * w * h).fill(255) })
      : /Gradient$/.test(k) ? () => ({ addColorStop() {} })
      : k === "measureText" ? () => ({ width: 10 }) : k === "createPattern" ? () => ({ setTransform() {} }) : () => {},
    set: (t, k: string, v) => { t[k] = v; return true; },
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
  Object.assign(window, { innerWidth: 1400, innerHeight: 900 });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });


it.each([1, 2].flatMap((dpr) => (["small", "normal", "large"] as const).map((size) => [dpr, size] as const)))("배율 %i · %s", (dpr, size) => {
  vi.stubGlobal("devicePixelRatio", dpr); vi.stubGlobal("ImageData", class { constructor(public data: Uint8ClampedArray, public width: number, public height: number) {} });
  const n = createNeko(document.createElement("canvas"), { transparent: true, world: true, scale: 0.8, wander: false, appearance: { pixel: true, pixelSize: size } }) as Engine;
  n.setGround(800); n.step(240); n.act("typing"); n.step(300); seen.length = 0; n.draw(); n.step(60); n.draw();
  const props = seen.filter((o) => o.ghost && (o.fine ?? 1) >= 1 && "inner" in o), want = pixelInner(pixelCell(0.8, dpr, size), pixelFine(0.8, dpr, size));
  expect(props.length).toBeGreaterThan(0); expect(props.some((o) => o.inner) || !want).toBe(true); if (!want) for (const o of props) expect(o.inner).toBe(false);
  n.destroy();
});

it("활동이 없어도 쓴 헤드폰은 소품 겹을 탄다 — 빠지면 도트 네코 위에 원래 그림이 얹힌다", () => {
  vi.stubGlobal("devicePixelRatio", 2); vi.stubGlobal("ImageData", class { constructor(public data: Uint8ClampedArray, public width: number, public height: number) {} });
  const layers = (on: boolean) => { const n = createNeko(document.createElement("canvas"), { transparent: true, world: true, scale: 0.8, wander: false, appearance: { pixel: true, pixelSize: "normal" } }) as Engine; n.setGround(800); n.setHeadphones(on); n.step(240); seen.length = 0; n.draw(); n.step(12); n.draw(); const c = seen.filter((o) => o.ghost).length; n.destroy(); return c; };
  expect(layers(false)).toBe(0); expect(layers(true)).toBeGreaterThanOrEqual(2); // 고양이 뒤(먼 컵)와 앞(가까운 컵)
});

it("네코가 그린 그림 액자: 픽셀 모드에선 안의 그림도 도트 그림 한 장으로 찍는다 — 도트 틀 위에 원래 그림을 따로 칠하지 않는다", () => {
  vi.stubGlobal("ImageData", class { constructor(public data: Uint8ClampedArray, public width: number, public height: number) {} });
  const calls: string[] = [];
  const main = new Proxy({} as Record<string, unknown>, { get: (_t, k: string) => (k === "getTransform" ? () => ({ a: 4, b: 0, c: 0, d: 4, e: 0, f: 0 }) : (/^(fill|stroke|drawImage)/.test(k) ? () => { calls.push(k); } : () => {})), set: () => true }) as never;
  const box = { t: "rrect", x: 0, y: -11, rad: 1, rot: 0 }, shape = validateShape({ v: 1, parts: [{ ...box, w: 26, h: 22, c: "brown" }, { ...box, w: 21, h: 17, c: "white" }, { t: "circle", x: 0, y: -11, r: 4, c: "blue" }] });
  setShapePixel(main, 4, 2); drawShape(main, shape, 0, 0, 4, 0, null, true);
  expect(calls).toEqual(["drawImage"]);
});

it.each([1, 2].flatMap((dpr) => (["small", "normal", "large"] as const).map((size) => [dpr, size] as const)).slice(1))("이젤의 그림은 도트 크기와 상관없이 가장 잔 칸으로 찍는다(배율 %i · %s) — 종이 안만", (dpr, size) => {
  vi.stubGlobal("devicePixelRatio", dpr); vi.stubGlobal("ImageData", class { constructor(public data: Uint8ClampedArray, public width: number, public height: number) {} });
  const n = createNeko(document.createElement("canvas"), { transparent: true, world: true, scale: 0.8, wander: false, appearance: { pixel: true, pixelSize: size } }) as Engine, fine = () => { seen.length = 0; n.step(60); n.draw(); return seen.filter((o) => o.inner && o.fineIn); };
  n.setGround(800); n.step(240); n.act("draw"); n.step(300); const art = fine(); expect(art.length).toBeGreaterThan(0); for (const o of art) { expect(pixelCell(0.8, dpr, size) / o.fine!).toBe(1); expect(o.fineIn!.w).toBeGreaterThan(0); expect(o.fineIn!.w).toBeLessThan(200 * dpr * 4); }
  n.act("typing"); n.step(600); expect(fine()).toEqual([]); n.destroy();
});
