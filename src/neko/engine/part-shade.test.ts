// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { hex2rgb } from "./coat-colors";
import { createNeko, type NekoAppearance, type NekoController } from "./neko-engine";

/** 겹친 부위의 그늘: 까만 고양이는 검게(2026-12-22), 다른 털은 제 털색을 어둡게 한 색으로 은은하게(사용자 2026-12-25) */
type Engine = NekoController & { step(n: number): void; draw(): void };
const BLACK = "rgba(0, 0, 0, 0.2)";
const used: string[] = [];
let now = 0;
beforeEach(() => {
  now = 1000;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("Path2D", class { constructor() { return new Proxy(this, { get: () => () => {} }); } });
  const ctx = new Proxy({ getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(4 * w * h).fill(255) }) } as Record<string, unknown>, {
    get: (t, k: string) => k in t ? t[k]
      : k === "createImageData" ? (w: number, h: number) => ({ data: new Uint8ClampedArray(4 * w * h).fill(255) })
      : /Gradient$/.test(k) ? () => ({ addColorStop() {} })
      : k === "measureText" ? () => ({ width: 10 }) : k === "createPattern" ? () => ({ setTransform() {} }) : () => {},
    set: (t, k: string, v) => { t[k] = v; if (k === "fillStyle") used.push(String(v)); return true; },
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
  Object.assign(window, { innerWidth: 1400, innerHeight: 900 });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const paint = (appearance: Partial<NekoAppearance>) => {
  const n = createNeko(document.createElement("canvas"), { transparent: true, world: true, scale: 0.8, wander: false, appearance: { patterns: [], ...appearance } as never }) as Engine;
  n.setGround(800); n.step(240); used.length = 0; n.draw(); n.destroy(); return [...used];
};
const shadeOf = (hex: string) => `rgb(${hex2rgb(hex).map((v: number, i: number) => Math.round(Math.min(v * 0.7, v * 0.45 + [58, 36, 48][i] * 0.55))).join(",")})`;

it("털색마다 제 색을 어둡게 한 그늘을 쓰고, 검정을 얹지 않는다", () => {
  for (const color of ["#e2984a", "#d9c8f2", "#f4f0ea"]) { const c = paint({ coat: "custom", color }); expect(c, color).toContain(shadeOf(color)); expect(c).not.toContain(BLACK); }
});
it("아주 어두운 털에서도 그늘이 털보다 밝지 않다", () => {
  const color = "#1c1a20", rgb = hex2rgb(color), c = paint({ coat: "custom", color }); expect(c).toContain(shadeOf(color)); shadeOf(color).match(/\d+/g)!.map(Number).forEach((v, i) => expect(v).toBeLessThan(rgb[i]));
});
it("까만 고양이는 전처럼 검은 그늘이다", () => { expect(paint({ coat: "black" })).toContain(BLACK); });
