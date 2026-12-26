// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createNeko, type NekoController } from "./neko-engine";
import { motionLoop } from "./decor-draw";
import { stillAll, stir } from "./stir";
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
    expect(host).toContain("createNeko(nekoCanvas(), { appearance: useNekoStore.getState().appearance, ...nekoFps(IS_PHONE), fly: !IS_PHONE, lite: IS_PHONE })"); // 폰은 날지도 않는다(fly.test)
    expect(host).not.toMatch(/setMaxFps/); // 다른 데서 상한을 덮지 않는다
  });
});

describe("그릴 자리가 안 보일 때(setShown — 폰: 네코가 방에 있고 대화 목록 장이 닫힘)", () => {
  type Hidden = Engine & { setShown(on: boolean): void; advance(sec: number): void; readonly frames: number; readonly cat: { modeT: number } };
  /** rAF·타이머를 손으로 돌리는 엔진(폰 상한) */
  function setup() {
    let now = 1000, next: ((t: number) => void) | null = null, asked = 0;
    vi.useFakeTimers();
    vi.spyOn(performance, "now").mockImplementation(() => now);
    const n = createNeko(document.createElement("canvas"), { wander: false, maxFps: 20, sleepFps: 20 }) as Hidden;
    vi.stubGlobal("requestAnimationFrame", (f: (t: number) => void) => { next = f; asked++; return asked; });
    vi.stubGlobal("cancelAnimationFrame", () => { next = null; });
    /** ms 만큼 흘려 걸린 타이머·rAF 를 돌린다(한 프레임) */
    const tick = (ms: number) => { now += ms; vi.advanceTimersByTime(ms); const f = next; next = null; f?.(now); };
    return { n, tick, pass: (ms: number) => { now += ms; }, get asked() { return asked; }, get waiting() { return next !== null || vi.getTimerCount() > 0; } };
  }
  afterEach(() => { vi.useRealTimers(); });

  it("안 보이면 그리지 않고 rAF·타이머도 안 건다. 시간은 advance 로 흐른다", () => {
    const e = setup();
    e.n.setShown(true); // 이미 보이는 중: 아무 일도 없다
    e.tick(60); e.tick(60);
    const drawn = e.n.frames;
    expect(drawn).toBeGreaterThan(0);

    e.n.setShown(false);
    expect(e.waiting).toBe(false);
    const asked = e.asked;
    for (let i = 0; i < 20; i++) e.tick(500);
    expect(e.n.frames).toBe(drawn);   // 그리기 0번
    expect(e.asked).toBe(asked);      // rAF 0
    expect(e.waiting).toBe(false);

    // 호스트의 느린 타이머: 한 번에 0.5초씩 — 네코의 시간(자세 시계)이 흐른다
    const t0 = e.n.cat.modeT;
    e.n.advance(0.5); e.pass(500); e.n.advance(0.5);
    expect(e.n.cat.modeT - t0).toBeCloseTo(1, 1);
    expect(e.n.frames).toBe(drawn);
    // 상한 바뀜·앱이 다시 앞으로 옴(kick)이 와도 다음 프레임을 안 건다
    e.n.setMaxFps(20);
    document.dispatchEvent(new Event("visibilitychange"));
    for (let i = 0; i < 6; i++) e.tick(500); // 다시 보임 뒤 1.5초에 한 번 더 살피는 것(revive)까지
    expect(e.asked).toBe(asked);
    expect(e.waiting).toBe(false);
  });

  it("다시 보이면 기다리지 않고 그 자리에서 바로 한 번 그리고(옛 모습·빈 칸이 안 보인다) 이어 간다", () => {
    const e = setup();
    e.tick(60);
    e.n.setShown(false);
    e.pass(5000);
    const drawn = e.n.frames, t0 = e.n.cat.modeT;
    e.n.setShown(true);
    expect(e.n.frames).toBe(drawn + 1); // rAF 를 기다리지 않았다
    expect(e.n.cat.modeT).toBe(t0);     // 안 보인 동안의 시간을 한꺼번에 흘리지 않는다(그건 advance 몫)
    expect(e.waiting).toBe(true);
    e.tick(60);
    expect(e.n.frames).toBe(drawn + 2);
  });

  it("멈춘 엔진(pause — 산책 중)은 보여도 안 그린다. 안 보이는 채로 다시 돌려도(resume) 안 건다", () => {
    const e = setup();
    e.tick(60);
    const drawn = e.n.frames;
    e.n.pause();
    e.n.setShown(false); e.n.setShown(true);
    expect(e.n.frames).toBe(drawn);
    e.n.setShown(false);
    e.n.resume();
    expect(e.waiting).toBe(false);
    e.n.setShown(true);
    expect(e.n.frames).toBe(drawn + 1);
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

  it("가만히 있으면 rAF 를 안 건다. 건드리면 48ms 마다 그리고, 다 멈추면 멈춘 모습으로 한 번 더 그리고 쉰다. 끄면 멈춘다", () => {
    vi.useFakeTimers({ toFake: ["Date"], now: 1_000_000 }); stillAll();
    const raf = frames(), tick = vi.fn(), stop = motionLoop(() => ["a"], tick);
    expect(raf.asked).toBe(0); stir("b"); expect(raf.asked).toBe(0); // 이 그림에 없는 물건
    stir("a"); raf.run(100); raf.run(110); raf.run(200); expect(tick).toHaveBeenCalledTimes(2); expect(raf.waiting).toBe(true);
    vi.setSystemTime(1_000_000 + 16_000); raf.run(300); expect(tick).toHaveBeenCalledTimes(3); expect(raf.waiting).toBe(false);
    stir("a"); expect(raf.waiting).toBe(true); stop(); expect(raf.waiting).toBe(false); stir("a"); expect(raf.waiting).toBe(false); vi.useRealTimers();
  });

  it("동작 줄이기: 건드려도 rAF 를 안 건다. 풀리면 돌고, 도는 중에 켜지면 멈춘다", () => {
    stillAll(); reduced = true;
    const raf = frames(), tick = vi.fn(), stop = motionLoop(() => ["a"], tick);
    stir("a"); expect(raf.asked).toBe(0);
    reduced = false; mqSubs.forEach((f) => f()); expect(raf.asked).toBe(1); raf.run(100); expect(tick).toHaveBeenCalledTimes(1); expect(raf.waiting).toBe(true);
    reduced = true; raf.run(200); expect(raf.waiting).toBe(false);
    stop(); reduced = false; mqSubs.forEach((f) => f()); expect(raf.waiting).toBe(false); // 끈 뒤에는 다시 안 돈다
  });
});
