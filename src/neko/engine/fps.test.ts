// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createNeko, type NekoController } from "./neko-engine";
import { motionLoop } from "./decor-draw";
// @ts-expect-error node 타입은 앱 tsconfig 에 없다
import { readFileSync } from "node:fs";

/**
 * 프레임 상한(docs/neko-perf.md §5.5 — 폰 발열 측정 2026-12-10). 폰은 평소도 졸 때도 20, 맥은 평소 30·졸 때 15 그대로.
 * 잡거나 끌거나 창을 탈 때는 둘 다 60
 */
type Engine = NekoController & { readonly fps: number; readonly cat: { mode: string; mood: string; ride: number | null } };

let reduced = false;
const mqSubs = new Set<() => void>();
beforeEach(() => {
  reduced = false; mqSubs.clear();
  vi.spyOn(Math, "random").mockReturnValue(0.5);
  vi.stubGlobal("matchMedia", () => ({
    get matches() { return reduced; },
    addEventListener: (_: string, f: () => void) => mqSubs.add(f), removeEventListener: (_: string, f: () => void) => mqSubs.delete(f),
  }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("Path2D", class { constructor() { return new Proxy(this, { get: () => () => {} }); } });
  const ctx = new Proxy({} as Record<string, unknown>, { // 그림은 안 본다
    get: (t, k: string) => k in t ? t[k]
      : /ImageData$/.test(k) ? (...n: number[]) => ({ data: new Uint8ClampedArray(4 * n.slice(-2).reduce((a, b) => a * Math.max(1, b), 1)).fill(255) })
      : /Gradient$/.test(k) ? () => ({ addColorStop() {} })
      : k === "measureText" ? () => ({ width: 10 }) : k === "createPattern" ? () => ({ setTransform() {} }) : () => {},
    set: (t, k: string, v) => { t[k] = v; return true; },
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function engine(options: Record<string, unknown>): Engine {
  vi.stubGlobal("requestAnimationFrame", () => 1);
  const n = createNeko(document.createElement("canvas"), { wander: false, ...options }) as Engine;
  Object.assign(n.cat, { mode: "idle", mood: "normal", ride: null });
  return n;
}
/** 평소 · 졸 때 · 누워 있을 때 · 잡혔을 때 · 창을 탈 때의 상한 */
function caps(n: Engine) {
  const at = (set: Partial<Engine["cat"]>) => { Object.assign(n.cat, { mode: "idle", mood: "normal", ride: null }, set); return n.fps; };
  return { idle: at({}), sleepy: at({ mood: "sleepy" }), lie: at({ mode: "lie" }), held: at({ mode: "grabbed" }), ride: at({ ride: 7 }), walkSleepy: at({ mood: "sleepy", mode: "walk" }) };
}

describe("엔진 프레임 상한", () => {
  it("맥(기본): 평소 30, 졸거나 누우면 15, 잡거나 창을 타면 60 — 그대로다", () => {
    expect(caps(engine({}))).toEqual({ idle: 30, sleepy: 15, lie: 15, held: 60, ride: 60, walkSleepy: 30 });
  });

  it("폰(호스트가 maxFps 20·sleepFps 20): 평소도 졸 때도 누워 있을 때도 20, 잡거나 창을 타면 60", () => {
    expect(caps(engine({ maxFps: 20, sleepFps: 20 }))).toEqual({ idle: 20, sleepy: 20, lie: 20, held: 60, ride: 60, walkSleepy: 20 });
  });

  it("sleepFps 는 평소 상한을 넘지 못하고, 틀린 값이면 기본 15", () => {
    expect(caps(engine({ maxFps: 20, sleepFps: 45 })).sleepy).toBe(20);
    for (const sleepFps of [0, -3, NaN, "20", undefined]) expect(caps(engine({ sleepFps })).sleepy).toBe(15);
  });

  it("호스트: 폰이면 20·20 을 주고, 맥이면 아무것도 안 준다(엔진 기본)", () => {
    const host = readFileSync("src/neko/nekoHost.ts", "utf8") as string;
    expect(host).toContain("export const nekoFps = (phone: boolean): { maxFps?: number; sleepFps?: number } => (phone ? { maxFps: 20, sleepFps: 20 } : {});");
    expect(host).toContain("createNeko(nekoCanvas(), { appearance: useNekoStore.getState().appearance, ...nekoFps(IS_PHONE) })");
    expect(host).not.toMatch(/setMaxFps/); // 다른 데서 상한을 덮지 않는다
  });
});

describe("움직이는 물건 그리기(motionLoop)", () => {
  /** rAF 를 손으로 돌린다 */
  function frames() {
    let next: ((t: number) => void) | null = null, asked = 0, id = 0;
    vi.stubGlobal("requestAnimationFrame", (f: (t: number) => void) => { next = f; asked++; return ++id; });
    vi.stubGlobal("cancelAnimationFrame", () => { next = null; });
    return { get asked() { return asked; }, get waiting() { return next !== null; }, run(t: number) { const f = next; next = null; f?.(t); } };
  }

  it("평소: rAF 를 이어 걸며 48ms 마다 그린다. 끄면 멈춘다", () => {
    const raf = frames(), tick = vi.fn();
    const stop = motionLoop(tick);
    raf.run(100); raf.run(110); raf.run(200);
    expect(tick).toHaveBeenCalledTimes(2);
    expect(raf.waiting).toBe(true);
    stop();
    expect(raf.waiting).toBe(false);
  });

  it("동작 줄이기: rAF 를 아예 안 건다(예전엔 빈 rAF 가 계속 돌았다). 풀리면 다시 돌고, 도는 중에 켜지면 멈춘다", () => {
    reduced = true;
    const raf = frames(), tick = vi.fn();
    const stop = motionLoop(tick);
    expect(raf.asked).toBe(0);
    reduced = false; mqSubs.forEach((f) => f());
    expect(raf.asked).toBe(1);
    raf.run(100);
    expect(tick).toHaveBeenCalledTimes(1);
    expect(raf.waiting).toBe(true);
    reduced = true;
    raf.run(200);
    expect(tick).toHaveBeenCalledTimes(1);
    expect(raf.waiting).toBe(false); // 다음 것을 안 걸었다
    stop();
    reduced = false; mqSubs.forEach((f) => f()); // 끈 뒤에는 다시 안 돈다
    expect(raf.waiting).toBe(false);
  });
});
