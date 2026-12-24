// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createNeko, type NekoController } from "./neko-engine";
import { validateShape } from "./gift-shape";

/** 복셀 무대가 읽는 stage 와 누른 자리 바꾸기(setPointMap). 그리기는 쉬고(setShown false) 시간만 흘린 채로 본다 */
let c: NekoController, cv: HTMLCanvasElement;
beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("Path2D", class { constructor() { return new Proxy(this, { get: () => () => {} }); } });
  const ctx: unknown = new Proxy({} as Record<string, unknown>, { get: (t, k: string) => (k in t ? t[k] : /ImageData$/.test(k) ? (...n: number[]) => ({ data: new Uint8ClampedArray(4 * n.slice(-2).reduce((a, b) => a * Math.max(1, b), 1)) }) : /Gradient$|Pattern$/.test(k) ? () => ({ addColorStop() {} }) : k === "measureText" ? () => ({ width: 1 }) : k === "getTransform" ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) : () => {}), set: (t, k: string, v) => { t[k] = v; return true; } });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
  cv = document.createElement("canvas"); cv.getBoundingClientRect = () => ({ left: 0, top: 0, width: 228, height: 200, right: 228, bottom: 200, x: 0, y: 0 }) as DOMRect; document.body.append(cv);
  c = createNeko(cv, { wander: false }); c.setShown(false);
});
afterEach(() => { c.destroy(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it("네코의 자리·자세와 놓인 물건을 알려 준다", () => {
  c.setDecor([{ id: "a", shape: validateShape({ parts: [{ t: "circle", x: 0, y: -10, r: 10, c: "red" }] }), surface: "floor", u: 0.8 }, { id: "w", shape: validateShape({ parts: [{ t: "rrect", x: 0, y: -10, w: 20, h: 20, rad: 1, rot: 0, c: "blue" }] }), surface: "wall", u: 0.5, v: 0.6 }] as never);
  const s = c.stage; expect([s.W, s.H, s.floorY]).toEqual([228, 200, 194]); expect(s.cat.lift).toBe(0); expect(s.cat.x).toBeGreaterThan(0); expect(Math.abs(s.cat.turn)).toBeLessThanOrEqual(1.2);
  const [a, w] = s.gifts; expect(a).toMatchObject({ id: "a", wall: false, drag: false, hidden: false, on: null }); expect(a.bottom).toBeCloseTo(194); expect(a.u).toBeGreaterThan(0); expect(w.wall).toBe(true); expect(w.bottom).toBeLessThan(150);
});
it("누른 자리를 바꿔 읽고, null 이면 그대로다", () => {
  const seen: [number, number][] = []; c.setPointMap((x, y) => { seen.push([x, y]); return [x, y]; });
  cv.dispatchEvent(new MouseEvent("pointerdown", { clientX: 40, clientY: 50, bubbles: true })); expect(seen).toContainEqual([40, 50]); const n = seen.length;
  c.setPointMap(null); cv.dispatchEvent(new MouseEvent("pointerdown", { clientX: 41, clientY: 50, bubbles: true })); expect(seen.length).toBe(n);
});
