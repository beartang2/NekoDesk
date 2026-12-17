// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createNeko, type NekoController } from "./neko-engine";
import { HOOK, RIDES, hookPath, lob, pickRide, ridesFor, stepHang } from "./fly-rig.js";

/**
 * 멋있는 날기 둘(사용자 결정 2026-12-16): 털실 줄 타기(창 윗변 모서리에 털실을 걸고 흔들다 놓고 다음 모서리에 건다 — 걸 길이 있을 때만)와
 * 로켓 부츠 + 망토(히어로 자세로 곧게 난다)
 */
type Pt = { x: number; y: number };
type Rig = { o?: number; mode?: string; mt?: number; path?: (Pt & { id: string | null; end: number; far?: boolean; edge?: boolean })[] | null; i?: number; len?: number; cape?: Pt[]; lit?: boolean };
type Fly = { key: string; why: string; phase: string; t: number; through?: boolean; rig: Rig };
type Cat = { x: number; y: number; vx: number; vy: number; mode: string; face: number; head: Pt; fly: Fly | null; perch: { id: string } | null; legs: { footW: [number, number]; hip: [number, number] }[] };
type Edges = { pane: [number, number, number, number]; items: { what: string; box: [number, number, number, number]; alpha: number }[] };
type Engine = NekoController & {
  step(n: number): void; draw(): void; readonly cat: Cat; readonly S: number; readonly floorY: number; readonly leftovers: number;
  debug: { edges(): Edges; hipWorld(L: unknown): [number, number] };
};
const DT_MS = 1000 / 120;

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
  HTMLCanvasElement.prototype.setPointerCapture = () => {};
  let seed = 11;
  vi.spyOn(Math, "random").mockImplementation(() => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

/** 이 탈것만 나오게 하고 마당을 연다 */
function yard(only: keyof typeof RIDES) {
  const keep = { ...RIDES };
  for (const k of Object.keys(RIDES) as (keyof typeof RIDES)[]) if (k !== only) RIDES[k] = {};
  Object.assign(window, { innerWidth: 1400, innerHeight: 900 });
  const cv = document.createElement("canvas");
  const n = createNeko(cv, { transparent: true, world: true, scale: 1 }) as Engine;
  n.setGround(900); n.setWander(false); n.setChase(false); n.step(240);
  const point = (type: string, x: number, y: number) =>
    cv.dispatchEvent(Object.assign(new MouseEvent(type, { clientX: x, clientY: y }), { pointerId: 1, pointerType: "mouse" }));
  const run = (steps: number, each?: (i: number) => void) => { for (let i = 0; i < steps; i++) { each?.(i); n.step(1); now += DT_MS; if (i % 10 === 0) n.draw(); } };
  /** 세게 던진다(날아가다 멈추고 날아서 돌아온다 — fly.test 와 같은 손놀림) */
  const fling = () => {
    const c = n.cat, h = [c.head.x, c.head.y];
    point("pointerdown", h[0], h[1]); now += 200; point("pointermove", h[0], h[1] - 6);
    run(60, () => point("pointermove", h[0], h[1] - 80));
    run(6, (i) => point("pointermove", h[0] + 90 * (i + 1), h[1] - 80 - 40 * (i + 1)));
    point("pointerup", h[0] + 540, h[1] - 320);
  };
  return { n, c: n.cat, run, fling, restore: () => Object.assign(RIDES, keep) };
}
/** 그림판 끝 검사: 이 탈것 상자가 그림판 안 */
function inside(n: Engine, what: string) {
  n.draw();
  const { pane: [x0, x1, y0, y1], items } = n.debug.edges(), it = items.find((o) => o.what === what);
  if (!it) return null;
  const [a, b, c, d] = it.box;
  return a >= x0 - 0.5 && c <= x1 + 0.5 && b >= y0 - 0.5 && d <= y1 + 0.5;
}

describe("털실 줄 타기·부츠(순수)", () => {
  test("걸 길: 닿는 모서리를 차례로 밟아 갈 곳에 닿는다 — 하나는 꼭 걸고, 걸 데가 없으면 null", () => {
    const A = { x: 100, y: -200 }, B = { x: 300, y: -330 };
    expect(hookPath([0, 0], [300, -250], [A])).toEqual([A]); // 한 번 걸고 휙
    expect(hookPath([0, 0], [500, -430], [B, A])).toEqual([A, B]); // B 는 바닥에서 안 닿는다: A 에 매달려 흔든 뒤 B
    expect(hookPath([0, 0], [500, -430], [A])).toBeNull(); // 마지막 매달린 자리에서 너무 멀다
    expect(hookPath([0, 0], [50, -10], [])).toBeNull(); // 창이 없으면 못 탄다(바로 닿는 곳이어도)
    expect(hookPath([0, 0], [50, -10], [{ x: 30, y: 60 }])).toBeNull(); // 발밑 모서리엔 안 건다
    expect(hookPath([0, 0], [50, -10], [{ x: 30, y: -(HOOK.rise + 20) }])).toBeNull(); // 너무 높은 모서리
  });

  test("매달린 몸은 줄보다 멀어지지 않고 흔들리며, 흔들기(push)로 점점 크게 흔들린다. 포물선은 갈 곳에 닿는다", () => {
    const swingOut = (push: number) => {
      let x = -60, y = 80, px = x, py = y, far = 0, crossed = 0;
      for (let i = 0; i < 480; i++) {
        const [nx, ny] = stepHang(x, y, px, py, 0, 0, 100, 1 / 120, 2050, push * Math.sign((x - px) || 1));
        expect(Math.hypot(nx, ny)).toBeLessThanOrEqual(100 + 1e-6);
        if (Math.sign(nx) !== Math.sign(x)) crossed++;
        px = x; py = y; x = nx; y = ny; far = Math.max(far, Math.abs(x));
      }
      return { far, crossed };
    };
    const still = swingOut(0), pumped = swingOut(400);
    expect(still.crossed).toBeGreaterThan(3); // 진자: 밑을 지나 오간다
    expect(pumped.far).toBeGreaterThan(still.far);

    const g = 2050, [vx, vy, T] = lob(0, 0, 240, -150, g, 40);
    let x = 0, y = 0, top = 0, v = vy;
    const n = Math.round(T * 1200);
    for (let i = 0; i < n; i++) { v += g / 1200; x += vx / 1200; y += v / 1200; top = Math.min(top, y); }
    expect(Math.hypot(x - 240, y + 150)).toBeLessThan(4);
    expect(top).toBeLessThan(-150 - 35); // 높은 쪽보다 위로 넘어 내려앉는다
  });

  test("조건(ok)으로 못 쓰는 탈것은 안 고른다(무게 없이) — 쓰임은 오르기·돌아오기", () => {
    expect(RIDES.swing).toEqual({ up: true, back: true, yard: true }); // 마당에서만(개발자 칸이 이 표시를 본다)
    expect(RIDES.boots).toEqual({ up: true, back: true });
    expect(ridesFor("up", RIDES, (k) => k !== "swing")).not.toContain("swing");
    for (let i = 0; i < 100; i++) expect(pickRide("back", null, Math.random, RIDES, (k) => k !== "swing")).not.toBe("swing");
  });
});

describe("털실 줄 타기(엔진)", { timeout: 60_000 }, () => {
  test("못 닿는 높은 창으로: 모서리에 걸고 흔들다 놓고 다음 창 모서리에 다시 걸어 오른다 — 줄은 그림판 안, 지나는 창엔 안 내린다", () => {
    const y = yard("swing");
    try {
      const F = y.n.floorY, x = y.c.x, flown: unknown[] = [];
      y.n.on("fly", (f) => flown.push(f));
      // hi: 바닥에서 한 번엔 못 닿는 높은 창(창 탐험은 그 가운데 X 밑까지 걸어가 난다), peg: 그 옆 좁은 창(올라설 곳은 아니다)의 모서리
      const X = x + 400;
      y.n.setPerches({ tops: [{ id: "peg", win: 3, x0: X - 130, x1: X - 100, y: F - 250 }, { id: "hi", win: 2, x0: X - 150, x1: X + 150, y: F - 400 }], walls: [] });
      y.n.act("tower");
      const hooked: string[] = [];
      let onTop = false, ride: Fly | null = null, outside = 0, landedMid = false, longest = 0;
      y.run(120 * 30, () => {
        const f = y.c.fly;
        if (f) ride = f;
        if (f?.rig.mode === "hang") {
          const a = f.rig.path![f.rig.i!], k = `${a.id}:${a.end}`;
          if (hooked[hooked.length - 1] !== k) hooked.push(k);
          if (f.rig.mt! > 0.05) longest = Math.max(longest, Math.hypot(y.c.x - a.x, y.c.y - a.y) - f.rig.len!); // 걸린 순간의 덜컥 뒤로
          if (inside(y.n, "ride:swing") === false) outside++;
        }
        if (f && f.phase !== "close" && y.c.perch?.id === "peg") landedMid = true;
        if (y.c.perch?.id === "hi" && y.c.mode === "idle") onTop = true;
      });
      expect(ride).not.toBeNull();
      expect(ride!.key).toBe("swing");
      expect(flown).toEqual([{ ride: "swing", why: "up" }]); // 비행 하나에 한 번
      expect(hooked).toEqual(["peg:0", "hi:0"]); // 줄 걸기 → 놓고 다음 줄
      expect(longest).toBeLessThan(2); // 줄은 안 늘어난다(진자)
      expect(outside).toBe(0);
      expect(landedMid).toBe(false);
      expect(onTop).toBe(true);
      expect(y.c.fly).toBeNull();
      expect(y.n.leftovers).toBe(0);
    } finally { y.restore(); }
  });

  /** 줄 타기 한 번의 자취: 걸린 데·줄 길이·각, 걸음마다 가장 멀리 튄 거리·빠르기, 가장 낮은 y, x 범위, 그림판 밖으로 나간 줄 */
  const trace = (y: ReturnType<typeof yard>, steps = 120 * 14) => {
    const c = y.c, t = { hooks: [] as string[], far: false, edge: false, maxStep: 0, maxV: 0, low: -1e9, minX: 1e9, maxX: -1e9, maxAng: 0, maxLen: 0, outside: 0, nan: false, seen: false, top: "" };
    let px = c.x, py = c.y, prev = "";
    y.run(steps, (i) => {
      if (Number.isNaN(c.x + c.y)) t.nan = true;
      t.maxStep = Math.max(t.maxStep, Math.hypot(c.x - px, c.y - py)); px = c.x; py = c.y;
      t.maxV = Math.max(t.maxV, Math.hypot(c.vx, c.vy)); t.low = Math.max(t.low, c.y); t.minX = Math.min(t.minX, c.x); t.maxX = Math.max(t.maxX, c.x);
      const f = c.fly, r = f?.rig;
      if (f?.key === "swing" && r?.mode === "hang" && r.path) {
        const a = r.path[r.i!], k = `${a.id}:${a.end}`;
        t.seen = true; if (k !== prev) { t.hooks.push(k); prev = k; }
        t.far ||= !!a.far; t.edge ||= !!a.edge;
        t.maxLen = Math.max(t.maxLen, r.len!); t.maxAng = Math.max(t.maxAng, Math.abs(Math.atan2(c.x - a.x, c.y - a.y)));
        if (i % 6 === 0 && inside(y.n, "ride:swing") === false) t.outside++; // 줄은 그림판 안(밖으로 나가는 줄은 끝 앞에서 옅어진다)
      }
      if (c.perch?.id) t.top = c.perch.id;
    });
    return t;
  };
  /** 진자가 터지지 않는다: 한 걸음에 안 튀고, 빠르기·각이 한계 안, 모니터·바닥 안, 줄은 한두 번만 건다 */
  const steady = (t: ReturnType<typeof trace>, S: number) => {
    expect(t.nan).toBe(false);
    expect(t.maxStep).toBeLessThan(25 * S);
    expect(t.maxV).toBeLessThan(2600 * S);
    expect(t.maxAng).toBeLessThan(1.5);
    expect(t.minX).toBeGreaterThan(0);
    expect(t.maxX).toBeLessThan(1400);
    expect(t.low).toBeLessThanOrEqual(900);
    expect(t.outside).toBe(0);
    expect(t.hooks.length).toBeLessThanOrEqual(2);
  };

  test("창이 하나도 없어도 건다(사용자 2026-12-17): 세게 던지면 화면 위 가장자리에 걸어 흔들다 놓고, 있던 자리로 내려앉는다", () => {
    const y = yard("swing");
    try {
      const home = y.c.x, flown: unknown[] = [];
      y.n.on("fly", (f) => flown.push(f));
      y.fling();
      const t = trace(y);
      expect(flown).toEqual([{ ride: "swing", why: "back" }]);
      expect(t.seen).toBe(true);
      expect(t.edge).toBe(true); // 화면 위 가장자리(화면 밖)
      expect(t.hooks).toHaveLength(1);
      steady(t, y.n.S);
      expect(Math.abs(y.c.x - home)).toBeLessThan(80);
      expect(y.c.fly).toBeNull();
      expect(y.n.leftovers).toBe(0);
    } finally { y.restore(); }
  });

  test("창이 하나뿐이고 바닥에서 안 닿는 높이여도: 가장 가까운 모서리에 한 번에 걸어 그 윗변에 오른다", () => {
    const y = yard("swing");
    try {
      const F = y.n.floorY, x = y.c.x;
      y.n.setPerches({ tops: [{ id: "hi", win: 2, x0: x + 100, x1: x + 400, y: F - 420 }], walls: [] });
      y.n.act("tower");
      const t = trace(y);
      expect(t.hooks).toEqual(["hi:0"]);
      expect(t.far).toBe(true);
      steady(t, y.n.S);
      expect(y.c.perch?.id).toBe("hi");
      expect(y.c.fly).toBeNull();
      expect(y.n.leftovers).toBe(0);
    } finally { y.restore(); }
  });

  test.each([
    ["멀고 높은 창", 200, { x0: 1000, x1: 1300, y: -600 }],
    ["멀고 낮은 창", 150, { x0: 1050, x1: 1350, y: -200 }],
    ["바로 옆 좁은 창", 600, { x0: 700, x1: 780, y: -330 }],
  ])("개발 버튼 오르기: %s — 몸 둘레 한계 없이 가장 가까운 모서리에 걸어 오르고, 진자가 안정하다", (_n, cx, w) => {
    const y = yard("swing");
    try {
      y.c.x = cx; y.run(30);
      const F = y.n.floorY;
      y.n.setPerches({ tops: [{ id: "w", win: 1, x0: w.x0, x1: w.x1, y: F + w.y }], walls: [] });
      expect(y.n.devFly("swing", "up")).toBe(true);
      const t = trace(y);
      expect(t.seen).toBe(true);
      expect(t.hooks).toHaveLength(1);
      steady(t, y.n.S);
      expect(y.c.perch?.id).toBe("w");
      expect(y.c.fly).toBeNull();
    } finally { y.restore(); }
  });

  test("긴 줄은 처음 거는 한 번뿐: 놓은 뒤 멀리 남아도 다시 걸지 않고 여느 날기로 간다", () => {
    const y = yard("swing");
    try {
      const flown: unknown[] = [];
      y.n.on("fly", (f) => flown.push(f));
      y.c.x = 200; y.run(30);
      expect(y.n.devFly("swing", "back")).toBe(true);
      const t = trace(y, 120 * 20);
      expect(t.hooks.length).toBeLessThanOrEqual(1);
      expect(flown).toHaveLength(1);
    } finally { y.restore(); }
  });
});

describe("로켓 부츠 + 망토(엔진)", { timeout: 60_000 }, () => {
  test("세게 던지면 부츠를 신고 망토를 펴서 날아 돌아오고, 내려앉으면 쏙 — 망토는 그림판 안, 앞발 하나를 앞으로 뻗는다", () => {
    const y = yard("boots");
    try {
      const home = y.c.x, flown: unknown[] = [];
      y.n.on("fly", (f) => flown.push(f));
      y.fling();
      let opened = 0, lit = false, outside = 0, reach = 0, trail = 0;
      for (let i = 0; i < 120 * 30; i++) {
        y.run(1);
        const f = y.c.fly;
        if (f?.phase === "go") {
          opened = Math.max(opened, f.rig.o ?? 0); lit ||= !!f.rig.lit;
          if (i % 7 === 0 && inside(y.n, "ride:boots") === false) outside++;
          const L = y.c.legs[3], h = y.n.debug.hipWorld(L);
          reach = Math.max(reach, (L.footW[0] - h[0]) * y.c.face); // 가까운 앞발이 어깨보다 앞으로
          const cape = f.rig.cape!, end = cape[cape.length - 1];
          if (Math.abs(y.c.vx) > 150) trail = Math.max(trail, -(end.x - cape[0].x) * Math.sign(y.c.vx)); // 망토 끝이 나는 반대쪽으로 날린다
        }
        if (!y.c.fly && i > 120 && y.c.mode !== "fall" && y.c.mode !== "air") break;
      }
      expect(flown).toEqual([{ ride: "boots", why: "back" }]);
      expect(opened).toBeGreaterThan(0.95);
      expect(lit).toBe(true);
      expect(outside).toBe(0);
      expect(reach).toBeGreaterThan(18);
      expect(trail).toBeGreaterThan(20);
      expect(Math.abs(y.c.x - home)).toBeLessThan(40);
      expect(y.c.fly).toBeNull(); // 접고 버렸다
    } finally { y.restore(); }
  });

  test("못 닿는 높은 창에도 부츠로 오른다", () => {
    const y = yard("boots");
    try {
      const F = y.n.floorY, x = y.c.x;
      y.n.setPerches({ tops: [{ id: "hi", win: 2, x0: x + 100, x1: x + 400, y: F - 420 }], walls: [] });
      y.n.act("tower");
      let key = "", onTop = false;
      y.run(120 * 40, () => { if (y.c.fly) key = y.c.fly.key; if (y.c.perch?.id === "hi" && y.c.mode === "idle") onTop = true; });
      expect(key).toBe("boots");
      expect(onTop).toBe(true);
      expect(y.c.fly).toBeNull();
    } finally { y.restore(); }
  });
});
