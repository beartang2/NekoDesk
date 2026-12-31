// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LOST } from "./doorway";
import { validateShape } from "./gift-shape";
import { createNeko, type NekoController } from "./neko-engine";

/** 마당(모니터 전체가 무대)의 고양이 문: 벽이 없어 네코 곁에 홀로 선다 */
beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("requestAnimationFrame", () => 1); vi.stubGlobal("innerWidth", 1600); vi.stubGlobal("innerHeight", 900);
  vi.stubGlobal("Path2D", class { constructor() { return new Proxy(this, { get: () => () => {} }); } });
  const ctx: unknown = new Proxy({} as Record<string, unknown>, { get: (t, k: string) => (k in t ? t[k] : /ImageData$/.test(k) ? (...n: number[]) => ({ data: new Uint8ClampedArray(4 * n.slice(-2).reduce((a, b) => a * Math.max(1, b), 1)) }) : /Gradient$|Pattern$/.test(k) ? () => ({ addColorStop() {} }) : k === "measureText" ? () => ({ width: 1 }) : k === "getTransform" ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) : () => {}), set: (t, k: string, v) => { t[k] = v; return true; } });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const make = (): NekoController => { const cv = document.createElement("canvas"); document.body.append(cv); const c = createNeko(cv, { world: true, transparent: true, scale: 1, wander: false } as never); c.setChase(false); run(c, 0.5); return c; };
const run = (c: NekoController, s: number, each?: () => boolean | void) => { for (let t = 0; t < s; t += 1 / 60) { (c as unknown as { step(n: number): void }).step(2); if (each?.()) return t; } return Infinity; };
const x = (c: NekoController) => c.stage.cat.x;

it("곁에 문이 솟아 그리로 나가고, 다 나가면 exit 한 번. 모니터 끝까지 걷지 않고 끝을 넘지도 않는다", () => {
  for (const at of [700, 60, 1540]) {
    const c = make(), out: string[] = [], edge = vi.fn(); c.on("exit", (s) => out.push(s)); c.on("edge", edge); c.walkTo(at); run(c, 60, () => c.stage.cat.mode === "idle"); const from = x(c), S = c.stage.S;
    c.leave("right"); expect(run(c, 15, () => { expect(x(c)).toBeGreaterThan(0); expect(x(c)).toBeLessThan(1600); expect(Math.abs(x(c) - from)).toBeLessThan(420 * S); return c.stage.out; })).toBeLessThan(8);
    run(c, 4); expect(out).toHaveLength(1); expect(edge).not.toHaveBeenCalled(); expect(c.stage.door).toBeNull(); expect(c.stage.out).toBe(true); c.destroy();
  }
});
it("들어올 때도 있던 자리의 문에서 나와 몇 걸음 걷고 선다. 끝에 가까우면 안쪽으로 나온다", () => {
  for (const at of [700, 60, 1540]) {
    const c = make(); c.walkTo(at); run(c, 60, () => c.stage.cat.mode === "idle"); const from = x(c), S = c.stage.S; c.enterFrom("left"); expect(c.stage.out).toBe(true); run(c, 0.3); expect(c.stage.out).toBe(true);
    expect(run(c, 10, () => !c.stage.out && !c.stage.door)).toBeLessThan(9); run(c, 4); expect(c.stage.cat.mode).toBe("idle"); expect(Math.abs(x(c) - from)).toBeLessThan(420 * S); expect(x(c)).toBeGreaterThan(60 * S); expect(x(c)).toBeLessThan(1600 - 60 * S); c.destroy();
  }
});
it("창 위에 있었으면 내려와서 나간다", () => {
  const c = make(); c.setPerches({ tops: [{ id: "7:top", win: 7, x0: 400, x1: 1100, y: 600 }], walls: [] } as never); Object.assign((c as unknown as { cat: object }).cat, { x: 750, y: 380, vy: 0, mode: "fall" }); run(c, 3); expect(c.perch).toBeTruthy();
  c.leave("left"); expect(run(c, 25, () => { c.leave("left"); return c.stage.out; })).toBeLessThan(20); expect(c.perch).toBeFalsy(); c.destroy();
});
it("산책: 문이 있던 자리에 팻말이 서고, 돌아오면 바로 그 자리 문에서 나온다. 그사이 비치지 않는다", () => {
  const c = make(); c.leave("right"); run(c, 15, () => c.stage.out && !c.stage.door); const door = x(c); c.setAway(true); run(c, 20); expect(x(c)).toBe(door); c.setAway(false); expect(c.stage.out).toBe(true); expect(c.stage.door).toMatchObject({ way: 1 });
  expect(run(c, 10, () => !c.stage.out)).toBeLessThan(2); expect(Math.abs(x(c) - door)).toBeLessThan(90 * c.stage.S); run(c, 8); expect(c.stage.door).toBeNull(); expect(c.stage.cat.mode).toBe("idle"); c.destroy();
});
it("나가 있는 동안 아무도 안 부르면 스스로 돌아오고, 찾으러 갈 때(arrive)는 문과 상관없이 모니터 끝에서 들어온다", () => {
  const c = make(); c.leave("right"); run(c, 15, () => c.stage.out && !c.stage.door); run(c, LOST + 2); expect(c.stage.out).toBe(false);
  run(c, 6); c.leave("right"); run(c, 15, () => c.stage.out && !c.stage.door); c.arrive("left"); expect(c.stage.out).toBe(false); expect(x(c)).toBeLessThan(0); run(c, 3); expect(x(c)).toBeGreaterThan(0); c.destroy();
});
it("모니터를 건너면 문도 같이 옮겨지고, 문을 지나는 동안엔 옆 모니터로 걸어 나가라는 말을 안 듣는다", () => {
  const c = make(), out = vi.fn(), edge = vi.fn(); c.on("exit", out); c.on("edge", edge); c.leave("right"); run(c, 5, () => !!c.stage.door); c.walkOut("left"); const was = x(c); c.shiftWorld(-300, 0); expect(x(c)).toBeCloseTo(was - 300, 0);
  expect(run(c, 12, () => c.stage.out)).toBeLessThan(6); run(c, 3); expect(out).toHaveBeenCalledTimes(1); expect(edge).not.toHaveBeenCalled(); expect(Math.abs(x(c) - (was - 300))).toBeLessThan(300 * c.stage.S); c.destroy();
});
it("물고 들어오면 문을 다 지나서 내려놓는다", () => {
  const c = make(), put = vi.fn(); c.on("put", put); c.carry({ id: "gift:a", kind: "shape", shape: validateShape({ parts: [{ t: "circle", x: 0, y: -10, r: 10, c: "red" }] }), size: 1 } as never); c.enterFrom("left", { put: "gift:a" });
  run(c, 14, () => put.mock.calls.length > 0); expect(put).toHaveBeenCalledWith(expect.objectContaining({ id: "a", surface: "floor" })); expect(c.stage.out).toBe(false); c.destroy();
});
it("나가다 말면: 문에 닿기 전이면 그 자리에 서고(순간이동 없이) 문은 닫힌다. 문간이었으면 나갔다가 바로 돌아온다", () => {
  const c = make(), out = vi.fn(); c.on("exit", out); let was = x(c), jump = 0; const watch = () => { jump = Math.max(jump, Math.abs(x(c) - was)); was = x(c); };
  c.leave("right"); run(c, 5, () => !!c.stage.door); c.turnBack(); watch(); run(c, 6, watch); expect(jump).toBeLessThan(12 * c.stage.S); expect(c.stage.out).toBe(false); expect(c.stage.door).toBeNull(); expect(out).not.toHaveBeenCalled(); expect(c.stage.cat.mode).toBe("idle");
  c.leave("right"); run(c, 15, () => c.stage.out); c.turnBack(); run(c, 6, () => !c.stage.out); expect(c.stage.out).toBe(false); run(c, 6); expect(c.stage.door).toBeNull(); expect(c.stage.cat.mode).toBe("idle"); expect(out).toHaveBeenCalledTimes(1);
  c.turnBack(); run(c, 1); expect(c.stage.out).toBe(false); c.destroy();
});
