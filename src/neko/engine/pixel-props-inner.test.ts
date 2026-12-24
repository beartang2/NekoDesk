// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";

/** 소품 겹(활동 소품·탈것)의 속: 잔 칸이 기기 2px 은 될 때만 잔 칸으로, 아니면 큰 칸으로(사용자 2026-12-24 — 도트 속에 원래 그림이 그대로 보인다) */
const seen = vi.hoisted(() => [] as { ghost?: boolean; inner?: boolean; fine?: number }[]);
vi.mock("./pixelate.js", async (orig) => { const m = await orig<typeof import("./pixelate")>(); return { ...m, pixelate: (src: never, o: never) => { seen.push(o); return m.pixelate(src, o); } }; });
import { createNeko, type NekoController } from "./neko-engine";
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
