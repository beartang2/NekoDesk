// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createNeko, type NekoController } from "./neko-engine";
import { FAST_LAND, LANDS, RIDES, landsFor, pickLand, ridesFor } from "./fly-rig.js";

/**
 * 종이비행기와 착지 다섯 가지(사용자 결정 2026-12-16). 종이비행기는 오를 때·돌아올 때 타고 활공하다 내리면 혼자 날아가 사라진다.
 * 착지는 상황(내려앉는 빠르기·던져졌나·어설픈가)으로 후보를 정해 그 안에서 바로 앞에 쓴 것을 빼고 고르고, 움직임 줄이기면 사뿐히만
 */
type Fly = { key: string; why: string; phase: string; t: number; rig: { o?: number; gone?: boolean; wob?: number } };
type LandFx = { kind: string; t: number; a: number; rolled: number | null };
type Cat = { x: number; y: number; vy: number; mode: string; head: { x: number; y: number }; fly: Fly | null; landFx?: LandFx | null; lastLand?: string; lands?: number };
type Engine = NekoController & {
  step(n: number): void; draw(): void; readonly cat: Cat; readonly leftovers: number;
  debug: { edges(): { pane: [number, number, number, number]; items: { what: string; box: number[]; alpha: number }[] } };
};
const DT_MS = 1000 / 120;
let now = 0, reduce = false;
const saved = JSON.parse(JSON.stringify(RIDES)) as typeof RIDES;
beforeEach(() => {
  now = 1000; reduce = false;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.stubGlobal("matchMedia", () => ({ get matches() { return reduce; }, addEventListener() {}, removeEventListener() {} }));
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
  HTMLCanvasElement.prototype.setPointerCapture = () => {};
  let seed = 3;
  vi.spyOn(Math, "random").mockImplementation(() => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  });
});
afterEach(() => {
  vi.restoreAllMocks(); vi.unstubAllGlobals();
  for (const k of Object.keys(saved) as (keyof typeof RIDES)[]) RIDES[k] = { ...saved[k] }; // 탈것 표를 되돌린다(아래에서 종이비행기만 남겨 본다)
});

/** 그 상황엔 이 탈것만 남긴다(엔진이 같은 RIDES 표로 고른다) */
const only = (key: string) => { for (const k of Object.keys(RIDES) as (keyof typeof RIDES)[]) if (k !== key) RIDES[k] = {}; };

function yard() {
  Object.assign(window, { innerWidth: 1400, innerHeight: 900 });
  const cv = document.createElement("canvas");
  const n = createNeko(cv, { transparent: true, world: true, scale: 1 }) as Engine;
  n.setGround(900); n.setWander(false); n.setChase(false); n.step(240);
  const point = (type: string, x: number, y: number) =>
    cv.dispatchEvent(Object.assign(new MouseEvent(type, { clientX: x, clientY: y }), { pointerId: 1, pointerType: "mouse" }));
  const run = (steps: number, each?: (i: number) => void) => { for (let i = 0; i < steps; i++) { each?.(i); n.step(1); now += DT_MS; if (i % 10 === 0) n.draw(); } };
  /** 세게 던진다(날아 돌아온다) */
  const fling = () => {
    const c = n.cat, h = [c.head.x, c.head.y];
    point("pointerdown", h[0], h[1]); now += 200; point("pointermove", h[0], h[1] - 6);
    run(60, () => point("pointermove", h[0], h[1] - 80));
    run(6, (i) => point("pointermove", h[0] + 90 * (i + 1), h[1] - 80 - 40 * (i + 1)));
    point("pointerup", h[0] + 540, h[1] - 320);
  };
  /** 목덜미를 잡아 (x, y) 로 천천히 옮겨 놓는다 */
  const lift = (x: number, y: number) => {
    const c = n.cat, h = [c.head.x, c.head.y];
    point("pointerdown", h[0], h[1]); now += 200; point("pointermove", h[0], h[1] - 6);
    run(240, (i) => { const k = Math.min(1, i / 160); point("pointermove", h[0] + (x - h[0]) * k, h[1] + (y - h[1]) * k); });
    point("pointerup", x, y);
  };
  return { n, c: n.cat, run, fling, lift, point };
}

describe("착지 고르기(순수)", () => {
  test("상황마다 후보: 움직임 줄이기 사뿐히만, 어설프면 엉덩방아·데굴데굴, 빠르면 데굴데굴·히어로, 느리면 사뿐히·짠(던져졌다 돌아오면 히어로도)", () => {
    expect(LANDS).toEqual(["soft", "roll", "tada", "bump", "hero"]);
    expect(landsFor({ calm: true, v: 999, back: true, clumsy: true })).toEqual(["soft"]);
    expect(landsFor({ clumsy: true, v: 40 })).toEqual(["bump", "roll"]);
    expect(landsFor({ v: FAST_LAND + 1 })).toEqual(["roll", "hero"]);
    expect(landsFor({ v: 80 })).toEqual(["soft", "tada"]);
    expect(landsFor({ v: 80, back: true })).toEqual(["tada", "hero", "soft"]);
  });

  test("후보 안에서 바로 앞에 쓴 것은 다시 안 고르고, 다 나온다(무게 없이)", () => {
    for (const o of [{ v: 80 }, { v: 80, back: true }, { v: 400 }, { clumsy: true }]) {
      let last: string | null = null;
      const used = new Set<string>();
      for (let i = 0; i < 120; i++) {
        const k = pickLand(o, last);
        expect(landsFor(o)).toContain(k);
        expect(k).not.toBe(last);
        used.add(k); last = k;
      }
      expect(used.size).toBe(landsFor(o).length);
    }
    expect(pickLand({ calm: true }, "soft")).toBe("soft"); // 하나뿐이면 그대로
  });
});

describe("종이비행기", { timeout: 60_000 }, () => {
  test("오를 때·돌아올 때만 쓴다", () => {
    expect(ridesFor("up")).toContain("plane");
    expect(ridesFor("back")).toContain("plane");
    expect(ridesFor("down")).not.toContain("plane");
  });

  test("세게 던지면 종이비행기를 펴 엎드려 타고 활공해 돌아오고, 내리면 비행기는 혼자 날아가 옅어져 사라진다", () => {
    only("plane");
    const y = yard(), home = y.c.x;
    y.fling();
    let opened = 0, glided = false, gone = false, flewAway = 0;
    const wob = new Set<number>();
    for (let i = 0; i < 120 * 30; i++) {
      y.run(1);
      const F = y.c.fly;
      if (F?.key === "plane") {
        opened = Math.max(opened, F.rig.o ?? 0);
        if (F.phase === "go") { glided = true; wob.add(Math.round((F.rig.wob ?? 0) * 1000)); }
        if (F.rig.gone) gone = true;
      }
      const plane = y.n.debug.edges().items.find((it) => it.what === "plane");
      if (plane) flewAway = Math.max(flewAway, Math.abs((plane.box[0] + plane.box[2]) / 2 - y.c.x));
      if (!F && gone && y.n.leftovers === 0) break;
    }
    expect(opened).toBeGreaterThan(0.9);
    expect(glided).toBe(true);
    expect(wob.size).toBeGreaterThan(3); // 바람에 살짝 출렁
    expect(gone).toBe(true);
    expect(flewAway).toBeGreaterThan(60); // 고양이를 두고 앞으로 날아갔다
    expect(y.c.fly).toBeNull();
    expect(y.n.leftovers).toBe(0); // 다 옅어져 치웠다
    expect(Math.abs(y.c.x - home)).toBeLessThan(40);
  });

  test("날아가는 비행기는 그림판 끝에 닿기 전에 옅어진다", () => {
    only("plane");
    const y = yard();
    y.fling();
    const bad: string[] = [];
    for (let i = 0; i < 120 * 30; i++) {
      y.run(1);
      const E = y.n.debug.edges(), [x0, x1, y0, y1] = E.pane;
      for (const it of E.items) if (it.what === "plane" && it.alpha > 0.001 && (it.box[0] < x0 - 1 || it.box[2] > x1 + 1 || it.box[1] < y0 - 1 || it.box[3] > y1 + 1)) bad.push(it.box.map(Math.round).join(","));
      if (!y.c.fly && i > 600 && y.n.leftovers === 0) break;
    }
    expect(bad).toEqual([]);
  });
});

describe("착지 동작(엔진)", { timeout: 60_000 }, () => {
  /** 높이서 놓아 내려앉을 때까지: 날다 내려앉아 고른 착지들(탈것이 터져 그냥 떨어진 때처럼 고르지 않은 착지는 빼고) */
  const drops = (y: ReturnType<typeof yard>, times: number) => {
    const kinds: string[] = [];
    for (let k = 0; k < times; k++) {
      const before = y.c.lands ?? 0;
      y.lift(500 + (k % 3) * 200, 140);
      let flew = false;
      for (let i = 0; i < 120 * 25; i++) {
        y.run(1);
        if (y.c.fly) flew = true;
        if (flew && !y.c.fly && !y.c.landFx && y.c.mode !== "fall" && y.c.mode !== "land" && y.c.mode !== "air") break;
      }
      if ((y.c.lands ?? 0) > before) kinds.push(y.c.lastLand!);
      y.run(60);
    }
    return kinds;
  };

  test("날다 내려앉으면 상황 후보에서 고르고 같은 게 연달아 안 나온다. 끝나면 쉬기로 돌아온다", () => {
    const y = yard(), kinds = drops(y, 8);
    expect(kinds.length).toBeGreaterThan(3);
    for (let i = 1; i < kinds.length; i++) expect(kinds[i]).not.toBe(kinds[i - 1]);
    expect(new Set(kinds).size).toBeGreaterThan(1);
    expect(y.c.landFx ?? null).toBeNull();
    expect(y.n.leftovers).toBe(0);
  });

  test("데굴데굴은 몸을 한 바퀴 넘게 돌리고 다 구르면 바로 선다. 잡으면 착지 동작은 바로 끝난다", () => {
    const y = yard();
    let rolled = 0;
    for (let k = 0; k < 3 && !rolled; k++) {
      expect(y.n.devFly("chute", "down", "roll")).toBe(true); // 데굴데굴은 빠르거나 어설플 때 후보라 여기선 개발자 칸처럼 정해 둔다
      for (let i = 0; i < 120 * 25; i++) {
        y.run(1);
        const L = y.c.landFx;
        if (L?.kind === "roll") rolled = Math.max(rolled, L.a);
        if (rolled && !y.c.landFx) break;
      }
    }
    expect(rolled).toBeGreaterThanOrEqual(Math.PI * 2 - 1e-6);
    expect(y.c.landFx ?? null).toBeNull();
    // 엉덩방아 중에 잡으면 바로 끝
    expect(y.n.devFly("wings", "down", "bump")).toBe(true);
    let bump = false;
    for (let i = 0; i < 120 * 25 && !bump; i++) { y.run(1); bump = y.c.landFx?.kind === "bump"; }
    expect(bump).toBe(true);
    y.point("pointerdown", y.c.head.x, y.c.head.y); now += 200; y.point("pointermove", y.c.head.x, y.c.head.y - 30); y.run(2);
    expect(y.c.mode).toBe("grabbed");
    expect(y.c.landFx ?? null).toBeNull();
  });

  test("움직임 줄이기면 사뿐히만(동작·먼지 없이) — 개발자 칸이 정해도", () => {
    reduce = true;
    const y = yard();
    expect(new Set(drops(y, 4))).toEqual(new Set(["soft"]));
    y.n.devFly("chute", "down", "hero");
    let fx = false;
    for (let i = 0; i < 120 * 25 && (y.c.fly || y.c.mode === "fall" || y.c.mode === "land"); i++) { y.run(1); fx ||= !!y.c.landFx; }
    expect(fx).toBe(false);
  });
});
