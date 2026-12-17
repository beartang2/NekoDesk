// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createNeko, type NekoController } from "./neko-engine";

/**
 * 사진첩(사용자 설계 2026-12-17): snap 은 엔진 캔버스(네코·소품)에서 고양이 둘레만 작은 PNG 로 잘라 "moment" 로 알린다.
 * 화면은 안 담는다 — 엔진이 그린 캔버스만 읽는다. 산책 중이면 안 찍는다
 */
type Engine = NekoController & { step(n: number): void; draw(): void };

let now = 0;
beforeEach(() => {
  now = 1000;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("Path2D", class { constructor() { return new Proxy(this, { get: () => () => {} }); } });
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (t, k: string) => k in t ? t[k]
      : /ImageData$/.test(k) ? (...n: number[]) => ({ data: new Uint8ClampedArray(4 * n.slice(-2).reduce((a, b) => a * Math.max(1, b), 1)).fill(255) })
      : /Gradient$/.test(k) ? () => ({ addColorStop() {} })
      : k === "measureText" ? () => ({ width: 10 }) : k === "createPattern" ? () => ({ setTransform() {} }) : () => {},
    set: (t, k: string, v) => { t[k] = v; return true; },
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); Object.defineProperty(window, "devicePixelRatio", { value: 1, configurable: true }); });

describe("snap", () => {
  test("고양이 둘레를 잘라(레티나는 긴 변 256 까지) tag 와 함께 알리고, 산책 중이면 안 찍는다", () => {
    Object.defineProperty(window, "devicePixelRatio", { value: 2, configurable: true });
    const made: HTMLCanvasElement[] = [];
    const make = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation(((t: string) => { const el = make(t); if (t === "canvas") made.push(el as HTMLCanvasElement); return el; }) as typeof document.createElement);
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/png;base64,AAAA");
    Object.assign(window, { innerWidth: 1400, innerHeight: 900 });
    const n = createNeko(document.createElement("canvas"), { transparent: true, world: true, scale: 1 }) as Engine;
    n.setGround(900); n.step(240); n.draw();
    const got: { tag: string; png: string }[] = [];
    n.on("moment", (m) => got.push(m));
    expect(n.snap("세수")).toBe(true);
    expect(got).toEqual([{ tag: "세수", png: "data:image/png;base64,AAAA" }]);
    const out = made[made.length - 1];
    expect(Math.max(out.width, out.height)).toBe(256); // 레티나 원본 360×288 을 긴 변 256 으로(예전 160 은 0.55배로 줄여 흐렸다)
    n.setAway(true);
    expect(n.snap("또")).toBe(false);
    expect(got).toHaveLength(1);
  });
});
