// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createNeko, type NekoController } from "./neko-engine";

/** 그림을 다 그리면 붓을 옆으로 치워 보여 주고, 종이를 옆으로 갈아 끼운 뒤 새 그림을 그린다(사용자 2026-12-31) */
let calm = false;
beforeEach(() => {
  calm = false; vi.stubGlobal("matchMedia", () => ({ get matches() { return calm; }, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} }); vi.stubGlobal("requestAnimationFrame", () => 1); vi.stubGlobal("innerWidth", 1600); vi.stubGlobal("innerHeight", 900);
  vi.stubGlobal("Path2D", class { constructor() { return new Proxy(this, { get: () => () => {} }); } });
  const ctx: unknown = new Proxy({} as Record<string, unknown>, { get: (t, k: string) => (k in t ? t[k] : /ImageData$/.test(k) ? (...n: number[]) => ({ data: new Uint8ClampedArray(4 * n.slice(-2).reduce((a, b) => a * Math.max(1, b), 1)) }) : /Gradient$|Pattern$/.test(k) ? () => ({ addColorStop() {} }) : k === "measureText" ? () => ({ width: 1 }) : () => {}), set: (t, k: string, v) => { t[k] = v; return true; } });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
type Act = { hold: number; slide: number; tip: [number, number]; plan: object; r: { x0: number; w: number } };
/** 다 그린 순간까지 */
function drawn() {
  const cv = document.createElement("canvas"); document.body.append(cv); const c = createNeko(cv, { world: true, transparent: true, scale: 1, wander: false } as never) as NekoController & { step(n: number): void; cat: { act: Act; face: number } };
  c.setChase(false); c.step(60); c.act("draw"); for (let i = 0; i < 12000 && !(c.cat.act.hold >= 0); i++) c.step(2); expect(c.cat.act.hold).toBeGreaterThanOrEqual(0); return c;
}
it("붓이 종이 밖으로 비키고, 종이는 고양이 반대쪽으로 끊김 없이 빠진다. 다 빠진 뒤에야 새 그림이다", () => {
  const c = drawn(), A = c.cat.act, plan = A.plan; let tip = A.tip, slide = 0, most = 0; c.step(120); expect(A.tip[0] < A.r.x0 || A.tip[0] > A.r.x0 + A.r.w).toBe(true); expect(A.slide).toBe(0);
  tip = A.tip; for (let i = 0; i < 1200 && A.plan === plan; i++) { c.step(1); if (A.plan !== plan) break; expect(A.slide).toBeGreaterThanOrEqual(slide); expect(A.slide - slide).toBeLessThan(0.05); slide = A.slide; most = Math.max(most, Math.hypot(A.tip[0] - tip[0], A.tip[1] - tip[1])); tip = A.tip; }
  expect(A.plan).not.toBe(plan); expect(slide).toBeGreaterThan(0.99); expect(A.slide).toBe(0); expect(most).toBeLessThan(3); c.destroy();
});
it("움직임 줄이기면 종이가 미끄러지지 않고 바로 새 그림이다", () => { calm = true; const c = drawn(), A = c.cat.act, plan = A.plan; for (let i = 0; i < 1200 && A.plan === plan; i++) { c.step(1); expect(A.slide).toBe(0); } expect(A.plan).not.toBe(plan); c.destroy(); });
