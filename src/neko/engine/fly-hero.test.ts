// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createNeko, type NekoController } from "./neko-engine";
import { HOOK, RIDES, aimShot, hookPath, lob, pickRide, ridesFor, stepHang } from "./fly-rig.js";

/**
 * 멋있는 날기 둘(사용자 결정 2026-12-16): 털실 줄 타기(창 윗변 모서리에 털실을 걸고 흔들다 놓고 다음 모서리에 건다 — 걸 길이 있을 때만)와
 * 로켓 부츠 + 망토(히어로 자세로 곧게 난다)
 */
type Pt = { x: number; y: number };
type Rig = { o?: number; mode?: string; mt?: number; path?: (Pt & { id: string | null; end: number; kind?: string })[] | null; i?: number; len?: number; cape?: Pt[]; lit?: boolean; flip?: { t: number; T: number } | null; yank?: number | null };
type Fly = { key: string; why: string; phase: string; t: number; through?: boolean; rig: Rig };
type Cat = { x: number; y: number; vx: number; vy: number; mode: string; face: number; rot: number; shakeRot: number; head: Pt; fly: Fly | null; perch: { id: string } | null; legs: { footW: [number, number]; hip: [number, number] }[] };
type Edges = { pane: [number, number, number, number]; items: { what: string; box: [number, number, number, number]; alpha: number }[] };
type Engine = NekoController & {
  step(n: number): void; draw(): void; readonly cat: Cat; readonly S: number; readonly floorY: number; readonly leftovers: number;
  debug: { edges(): Edges; hipWorld(L: unknown): [number, number]; hooks(): (Pt & { id: string; kind: string })[] };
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

  test("놓을 때의 빠르기(aimShot): 그 방향 그대로 쏘면 겨눈 자리를 지난다 — 뒤쪽이거나 쏘는 직선보다 위면 못 닿는다(null)", () => {
    const g = 2050, th = 1.0, ux = Math.cos(th), uy = -Math.sin(th); // 오른쪽 위로 57°
    const s = aimShot(0, 0, ux, uy, 120, -60, g)!;
    expect(s).not.toBeNull();
    const [v, T] = s, n = Math.round(T * 2400);
    let x = 0, y = 0, vy = v * uy;
    for (let i = 0; i < n; i++) { vy += g / 2400; x += (v * ux) / 2400; y += vy / 2400; }
    expect(Math.hypot(x - 120, y + 60)).toBeLessThan(2); // 그 빠르기로 날면 겨눈 자리에
    expect(aimShot(0, 0, ux, uy, -50, -60, g)).toBeNull(); // 뒤쪽
    expect(aimShot(0, 0, ux, uy, 40, -80, g)).toBeNull(); // 쏘는 직선(40 가면 62 오른다)보다 위
    expect(aimShot(0, 0, -ux, uy, -120, -60, g)![0]).toBeCloseTo(v, 6); // 왼쪽으로도 같다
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

  /** 계단처럼 놓인 창 셋(A → B → C, 각각 왼쪽 모서리에 건다)과 그 밑에서 떠나는 고양이 — 진자로 이어 건널 수 있는 자리 */
  const stairs = (y: ReturnType<typeof yard>) => {
    const F = y.n.floorY, X = 880;
    y.c.x = 240; y.run(30);
    y.n.setPerches({ tops: [{ id: "A", win: 4, x0: X - 520, x1: X - 400, y: F - 230 }, { id: "B", win: 3, x0: X - 300, x1: X - 200, y: F - 380 }, { id: "C", win: 2, x0: X - 60, x1: X + 240, y: F - 530 }], walls: [] });
  };

  test("스파이더맨처럼(사용자 2026-12-21): 놓을 때 속도가 안 끊기고, 놓는 순간 한 바퀴 재주를 돌고, 날면서 다음 모서리에 실을 쏴 멈춤 없이 이어 간다", () => {
    const y = yard("swing");
    try {
      stairs(y);
      expect(y.n.devFly("swing", "up")).toBe(true);
      const c = y.c, S = y.n.S, hooks: string[] = [];
      type Hang = { vmax: number; at: number; out: number; after: number; jump: number; jerk: number; sweep: [number, number] };
      const hangs: Hang[] = [], gaps: number[] = [], flips: { max: number; back: boolean; doneAtHook: boolean }[] = [];
      let cur: Hang | null = null, prev = "", pv = [0, 0], since = -1, flip: { max: number; back: boolean; doneAtHook: boolean } | null = null, slowest = 1e9, outside = 0, shots = 0;
      y.run(120 * 12, (i) => {
        const f = c.fly, r = f?.key === "swing" ? f.rig : null, mode = r?.mode ?? "", sp = Math.hypot(c.vx, c.vy);
        const a = r?.path ? r.path[r.i!] : null;
        if (mode === "hang" && a) {
          const ang = Math.atan2(c.x - a.x, c.y - a.y), k = `${a.id}:${a.end}`;
          if (prev !== "hang") {
            if (hooks[hooks.length - 1] !== k) hooks.push(k);
            cur = { vmax: 0, at: 0, out: 0, after: 0, jump: 0, jerk: 0, sweep: [ang, ang] }; hangs.push(cur);
            if (since >= 0) { gaps.push((i - since) / 120); since = -1; }
            if (flip) { flip.doneAtHook = c.shakeRot === 0; flip = null; }
          }
          if (prev === "hang") cur!.jerk = Math.max(cur!.jerk, Math.hypot(c.vx - pv[0], c.vy - pv[1])); // 매달린 동안 한 걸음의 속도 변화(줄이 팽팽해지는 덜컥까지)
          if (sp > cur!.vmax) { cur!.vmax = sp; cur!.at = ang; }
          cur!.sweep = [Math.min(cur!.sweep[0], ang), Math.max(cur!.sweep[1], ang)]; cur!.out = sp;
        } else if (prev === "hang" && cur) { // 방금 놓았다
          cur.after = sp; cur.jump = Math.hypot(c.vx - pv[0], c.vy - pv[1]); since = i;
          flip = { max: 0, back: false, doneAtHook: true }; flips.push(flip);
        }
        if (flip && (mode === "air" || mode === "throw" || mode === "fling")) { // 재주: 도는 각은 늘기만 하다가 한 바퀴에서 0 으로
          const s = Math.abs(c.shakeRot);
          if (s > 0 && s < flip.max - 1e-6) flip.back = true;
          flip.max = Math.max(flip.max, s);
        }
        if (hangs.length && (mode === "air" || mode === "throw" || (mode === "hang" && hangs.length > 1))) slowest = Math.min(slowest, sp); // 첫 줄을 놓은 뒤부터 마지막 줄까지
        if (mode === "throw" && r!.mt! > 0) { shots++; if (i % 3 === 0 && inside(y.n, "ride:swing") === false) outside++; } // 쏘는 실도 그림판 안
        if (mode === "hang" && i % 6 === 0 && inside(y.n, "ride:swing") === false) outside++;
        prev = mode; pv = [c.vx, c.vy];
      });
      expect(hooks).toEqual(["A:0", "B:0", "C:0"]);
      expect(c.perch?.id).toBe("C");
      expect(c.fly).toBeNull();
      expect(hangs).toHaveLength(3);
      for (const h of hangs) {
        expect(h.jump).toBeLessThan(120 * S); // 놓는 걸음의 속도 변화(예전엔 포물선으로 갈아 끼워 900 을 넘었다)
        expect(h.jerk).toBeLessThan(260 * S); // 줄이 팽팽해질 때도 한 걸음에 뚝 서지 않는다
        expect(Math.abs(h.after / h.out - 1)).toBeLessThan(0.15); // 진자가 달리던 빠르기 그대로
        expect(h.vmax).toBeGreaterThan(600 * S); // 눈에 띄게 빠르게
        expect(Math.abs(h.at)).toBeLessThan(0.7); // 가장 빠른 곳은 호의 아래쪽
        expect(h.sweep[1] - h.sweep[0]).toBeGreaterThan(1.3); // 큰 호(75° 넘게)
      }
      expect(gaps).toHaveLength(2);
      for (const g of gaps) { expect(g).toBeGreaterThan(0.25); expect(g).toBeLessThan(0.6); } // 놓고 다음 줄이 팽팽해지기까지: 재주 한 바퀴 + 실 쏘기
      expect(slowest).toBeGreaterThan(150 * S); // 첫 줄부터 내려앉기 전까지 멈춰 서지 않는다
      expect(flips).toHaveLength(3);
      for (const f of flips) {
        expect(f.max).toBeGreaterThan(Math.PI * 2 * 0.97); // 한 바퀴
        expect(f.max).toBeLessThanOrEqual(Math.PI * 2 + 1e-6);
        expect(f.back).toBe(false); // 되돌아가지 않는다
        expect(f.doneAtHook).toBe(true); // 다음 줄이 팽팽해지기 전에 다 돈다
      }
      expect(shots).toBeGreaterThan(20);
      expect(outside).toBe(0);
      expect(Math.abs(c.rot)).toBeLessThan(0.5); // 다 돌고 바로 선다
    } finally { y.restore(); }
  });

  test("재주는 움직임 줄이기에선 돌지 않는다 — 그래도 이어 건너 오른다", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
    const y = yard("swing");
    try {
      stairs(y);
      expect(y.n.devFly("swing", "up")).toBe(true);
      let spun = 0;
      y.run(120 * 14, () => { spun = Math.max(spun, Math.abs(y.c.shakeRot)); });
      expect(spun).toBe(0);
      expect(y.c.perch?.id).toBe("C");
      expect(y.c.fly).toBeNull();
    } finally { y.restore(); }
  });

  test("다음 모서리가 거의 바로 위여도 이어 오른다 — 한 걸음에 속도를 갈아 끼우지 않는다(그 선을 넘어가 걸리거나, 안 되면 줄을 당겨 솟구친다)", () => {
    const y = yard("swing");
    try {
      const F = y.n.floorY, X = y.c.x + 400;
      y.c.x = X; y.run(30);
      y.n.setPerches({ tops: [{ id: "peg", win: 3, x0: X - 130, x1: X - 100, y: F - 250 }, { id: "hi", win: 2, x0: X - 150, x1: X + 150, y: F - 400 }], walls: [] });
      expect(y.n.devFly("swing", "up")).toBe(true);
      let jump = 0, pv: number[] | null = null, flew = false;
      y.run(120 * 12, () => {
        const f = y.c.fly;
        if (f?.key === "swing" && f.rig.mode !== "free" && f.rig.mode !== "aim") { if (pv) jump = Math.max(jump, Math.hypot(y.c.vx - pv[0], y.c.vy - pv[1])); pv = [y.c.vx, y.c.vy]; flew = true; } else pv = null;
      });
      expect(flew).toBe(true);
      expect(jump).toBeLessThan(260 * y.n.S); // 한 걸음(1/120초)의 속도 변화: 줄이 팽팽해지는 덜컥·당겨 솟구치기까지(예전엔 놓는 걸음에 1000)
      expect(y.c.perch?.id).toBe("hi");
    } finally { y.restore(); }
  });

  /** 창 하나(네모)를 세운다: 윗변·두 옆면(다 보인다). bots = "host" 면 아래쪽 면도 호스트가 준 것처럼, "none" 이면 호스트가 '보이는 아래쪽 면 없음'으로, 안 주면 엔진이 옆면에서 어림 */
  const windowAt = (y: ReturnType<typeof yard>, r: { x0: number; x1: number; top: number; bot: number }, bots?: "host" | "none") => {
    const F = y.n.floorY;
    y.n.setPerches({
      tops: [{ id: "w", win: 1, x0: r.x0, x1: r.x1, y: F - r.top }],
      walls: [{ id: "w:l", win: 1, x: r.x0, y0: F - r.top, y1: F - r.bot, face: "left" }, { id: "w:r", win: 1, x: r.x1, y0: F - r.top, y1: F - r.bot, face: "right" }],
      ...(bots ? { bottoms: bots === "host" ? [{ id: "w:b", win: 1, x0: r.x0, x1: r.x1, y: F - r.bot }] : [] } : {}),
    });
  };
  /** 줄 타기 자취: 줄마다 걸린 자리(종류·자리)·걸린 때 몸 자리·줄이 선 각의 폭·최고 빠르기·놓는 걸음의 속도 변화, 걸린 자리가 그림판 밖(안 보임)이던 걸음 수, 당겨 솟구친 수 */
  const ropes = (y: ReturnType<typeof yard>, steps = 120 * 14) => {
    const c = y.c, list: { kind: string; ax: number; ay: number; x: number; y: number; lo: number; hi: number; vmax: number; jump: number; dur: number; slow: number }[] = [];
    let prev = "", pv = [0, 0], cur: (typeof list)[number] | null = null, unseen = 0, yanks = 0, yanking = false, maxStep = 0, maxV = 0, px = c.x, py = c.y, spun = 0, nan = false;
    y.run(steps, (i) => {
      const f = c.fly, r = f?.key === "swing" ? f.rig : null, mode = r?.mode ?? "", a = r?.path ? r.path[r.i!] : null;
      if (Number.isNaN(c.x + c.y)) nan = true;
      if (f) { maxStep = Math.max(maxStep, Math.hypot(c.x - px, c.y - py)); maxV = Math.max(maxV, Math.hypot(c.vx, c.vy)); spun = Math.max(spun, Math.abs(c.shakeRot)); }
      px = c.x; py = c.y;
      if (mode === "hang" && a) {
        const ang = Math.atan2(c.x - a.x, c.y - a.y);
        if (prev !== "hang") { cur = { kind: a.kind ?? "top", ax: a.x, ay: a.y, x: c.x, y: c.y, lo: ang, hi: ang, vmax: 0, jump: 0, dur: 0, slow: 1e9 }; list.push(cur); }
        cur!.dur += 1 / 120; if (r!.mt! > 0.15) cur!.slow = Math.min(cur!.slow, Math.hypot(c.vx, c.vy)); // 매달린 시간 · 걸린 뒤 가장 느렸던 때(끝까지 올라 멈췄다 되돌아오면 0 가까이)
        cur!.lo = Math.min(cur!.lo, ang); cur!.hi = Math.max(cur!.hi, ang); cur!.vmax = Math.max(cur!.vmax, Math.hypot(c.vx, c.vy));
        if (r!.yank != null && !yanking) yanks++;
        yanking = r!.yank != null;
      } else if (prev === "hang" && cur) cur.jump = Math.hypot(c.vx - pv[0], c.vy - pv[1]);
      if (a && (mode === "hang" || (mode === "throw" && r!.mt! > 0)) && i % 3 === 0) { // 걸린·걸 자리가 지금 그림판 안에 보이나(줄 끝이 허공에서 옅어지지 않는다)
        y.n.draw();
        const [x0, x1, y0, y1] = y.n.debug.edges().pane;
        if (!(a.x > x0 + 2 && a.x < x1 - 2 && a.y > y0 + 2 && a.y < y1 - 2)) unseen++;
      }
      prev = mode; pv = [c.vx, c.vy];
    });
    return { list, unseen, yanks, maxStep, maxV, spun, nan };
  };

  test.each([["엔진이 옆면에서 어림한 아래쪽 면", undefined], ["호스트가 준 아래쪽 면", "host" as const]])(
    "허공에 안 건다(사용자 2026-12-21): 높은 창은 아래쪽 면에 걸고 → 옆면을 좌우로 넘나들며 → 윗모서리에서 창 위로. 걸린 자리는 늘 보이고 줄마다 크게 흔든다 — %s", (_n, bots) => {
      const y = yard("swing");
      try {
        const S = y.n.S;
        y.c.x = 700; y.run(30);
        windowAt(y, { x0: 520, x1: 880, top: 620, bot: 240 }, bots); // 윗변은 몸 위로 560 — 모서리엔 바로 못 건다
        expect(y.n.devFly("swing", "up")).toBe(true);
        const t = ropes(y), kinds = t.list.map((o) => o.kind);
        expect(kinds.length).toBeGreaterThanOrEqual(3);
        expect(kinds[0]).toBe("bot"); // 먼저 창 아래쪽 면
        expect(kinds).toContain("side"); // 옆면을 타고
        expect(kinds[kinds.length - 1]).toBe("top"); // 마지막은 윗모서리
        expect(t.unseen).toBe(0); // 걸린 자리가 그림판 밖인 적이 없다
        expect(t.yanks).toBe(0); // 곧장 당겨 오르지 않는다
        for (const o of t.list) {
          expect(o.hi - o.lo).toBeGreaterThan(1.2); // 줄마다 70° 넘게 흔든다
          expect(o.jump).toBeLessThan(150 * S); // 놓는 걸음에 속도가 안 끊긴다
          expect(o.dur).toBeLessThan(0.8); // 한 번 흔들고 놓는다(끝까지 올라 멈췄다 한 번 더 왕복하지 않는다)
          expect(o.slow).toBeGreaterThan(200 * S); // 매달린 채 멈춰 서지 않는다
          expect(Math.hypot(o.ax - o.x, o.ay - o.y)).toBeLessThan(300 * S); // 걸 때 줄이 그림판 안에 드는 길이
        }
        for (let i = 1; i < t.list.length; i++) expect(t.list[i].y).toBeLessThan(t.list[i - 1].y); // 걸 때마다 더 높이
        const side = t.list.filter((o) => o.kind !== "bot").map((o) => Math.sign(o.x - o.ax)); // 걸릴 때 몸이 있는 쪽
        for (let i = 1; i < side.length; i++) expect(side[i]).toBe(-side[i - 1]); // 그 선을 좌우로 넘나든다
        expect(t.spun).toBeGreaterThan(Math.PI * 2 * 0.97); // 놓으며 재주
        expect(t.nan).toBe(false);
        expect(t.maxStep).toBeLessThan(25 * S);
        expect(t.maxV).toBeLessThan(2600 * S);
        expect(y.c.perch?.id).toBe("w");
        expect(y.c.fly).toBeNull();
        expect(y.n.leftovers).toBe(0);
      } finally { y.restore(); }
    });

  test("걸 자리는 창 윗모서리·아래쪽 면·옆면·모니터 천장·좌우 벽뿐 — 허공엔 없다. 옆 모니터와 맞닿은 쪽은 벽이 아니다. 아래쪽 면은 호스트가 주면 그것만", () => {
    const y = yard("swing");
    try {
      const F = y.n.floorY, S = y.n.S;
      windowAt(y, { x0: 520, x1: 880, top: 620, bot: 240 });
      const hooks = y.n.debug.hooks(), kinds = new Set(hooks.map((h) => h.kind));
      expect([...kinds].sort()).toEqual(["bot", "ceil", "side", "top", "wall"]);
      for (const h of hooks) {
        expect(h.x).toBeGreaterThan(8 * S); expect(h.x).toBeLessThan(1400 - 8 * S); // 모니터 옆 끝엔 안 건다
        if (h.kind === "top") { expect(h.y).toBe(F - 620); expect([520, 880]).toContain(h.x); }
        if (h.kind === "bot") { expect(h.y).toBe(F - 240); expect(h.x).toBeGreaterThanOrEqual(520); expect(h.x).toBeLessThanOrEqual(880); }
        if (h.kind === "side") { expect([520, 880]).toContain(h.x); expect(h.y).toBeGreaterThan(F - 620); expect(h.y).toBeLessThanOrEqual(F - 240); }
        if (h.kind === "ceil") expect(h.y).toBeLessThan(20 * S); // 천장(그림판 위 끝 안쪽)
      }
      const wallX = () => new Set(y.n.debug.hooks().filter((h) => h.kind === "wall").map((h) => h.x));
      expect([...wallX()]).toEqual([12 * S, 1400 - 12 * S]);
      y.n.setMonitors([[0, 0, 1400, 900, F], [1400, 0, 1400, 900, F]]); // 오른쪽에 모니터가 맞닿았다
      expect([...wallX()]).toEqual([12 * S]);
      y.n.setMonitors([]);
      expect(hooks.filter((h) => h.kind === "bot").length).toBeGreaterThan(3); // 아래쪽 면 어디든(점을 여럿 찍는다)
      windowAt(y, { x0: 520, x1: 880, top: 620, bot: 240 }, "none"); // 호스트: 보이는 아래쪽 면이 없다(다른 창에 가렸다)
      expect(y.n.debug.hooks().some((h) => h.kind === "bot")).toBe(false);
    } finally { y.restore(); }
  });

  type Win = { id: number; x0: number; x1: number; top: number; bot: number };
  /** 창 여럿(먼저 온 것이 앞): 뒤 창의 면은 앞 창이 가린 구간을 뺀다(Rust 가 보내는 것처럼) */
  const windows = (y: ReturnType<typeof yard>, list: Win[]) => {
    const F = y.n.floorY, tops: object[] = [], walls: object[] = [], bottoms: object[] = [];
    const cut = (a: number, b: number, holes: [number, number][]) => holes.reduce((segs, [h0, h1]) => segs.flatMap(([p, q]) => (h1 <= p || h0 >= q ? [[p, q]] : [[p, Math.min(q, h0)], [Math.max(p, h1), q]].filter(([u, v]) => v - u >= 15))), [[a, b]]);
    list.forEach((w, i) => {
      const front = list.slice(0, i), at = (h: number) => front.filter((f) => f.top > h && f.bot < h).map((f): [number, number] => [f.x0, f.x1]);
      cut(w.x0, w.x1, at(w.top)).forEach(([x0, x1], k) => tops.push({ id: `${w.id}:t${k}`, win: w.id, x0, x1, y: F - w.top }));
      if (w.bot > 2) cut(w.x0, w.x1, at(w.bot)).forEach(([x0, x1], k) => bottoms.push({ id: `${w.id}:b${k}`, win: w.id, x0, x1, y: F - w.bot }));
      for (const [x, face] of [[w.x0, "left"], [w.x1, "right"]] as const) cut(F - w.top, F - w.bot, front.filter((f) => f.x0 < x && f.x1 > x).map((f): [number, number] => [F - f.top, F - f.bot]))
        .forEach(([y0, y1], k) => walls.push({ id: `${w.id}:${face}${k}`, win: w.id, x, y0, y1, face }));
    });
    y.n.setPerches({ tops, walls, bottoms } as never);
  };
  test.each<[string, number, Win[], string, string]>([
    ["겹친 창: 앞 창 아래쪽 면에서 뒤 창으로 옮겨 탄다", 420, [{ id: 2, x0: 620, x1: 1200, top: 680, bot: 300 }, { id: 1, x0: 200, x1: 760, top: 420, bot: 120 }], "2:t0", "windows"],
    ["거의 전체 폭 창: 벽을 차며 오른다", 420, [{ id: 1, x0: 60, x1: 1340, top: 700, bot: 260 }], "1:t0", "wall"],
    ["창에서 먼 자리: 모니터 벽으로 오른다", 1250, [{ id: 1, x0: 520, x1: 880, top: 620, bot: 240 }], "1:t0", "wall"],
    ["가장 높은 창은 천장에 붙어 못 서면 그다음 높은 창으로", 420, [{ id: 1, x0: 420, x1: 900, top: 400, bot: 200 }, { id: 2, x0: 300, x1: 780, top: 580, bot: 300 }, { id: 3, x0: 520, x1: 1050, top: 800, bot: 460 }], "2:t0", ""],
  ])("오르기(사용자 2026-12-21: 창 아래부터 창 벽면·모니터를 타고타고, 겹친 창끼리도) — %s", (_n, x, list, goal, via) => {
    const y = yard("swing");
    try {
      const S = y.n.S;
      y.c.x = x; y.run(30); windows(y, list);
      expect(y.n.devFlyBlock("swing", "up")).toBeNull();
      expect(y.n.devFly("swing", "up")).toBe(true);
      const ids: string[] = []; let faced = 0, at = 0;
      let pv: number[] | null = null, dv = 0;
      y.run(120 * 14, () => {
        const f = y.c.fly, r = f?.key === "swing" ? f.rig : null, a = r?.path?.[r.i!] as { id?: string; kind?: string; x: number } | undefined;
        if (r?.mode === "hang" && a) { const id = String(a.id); if (ids[ids.length - 1] !== id) ids.push(id); if (a.kind === "wall") { at++; if (y.c.face === Math.sign(a.x - 700)) faced++; } }
        if (r && r.mode !== "aim" && y.c.mode !== "land") { if (pv && r.mode === "hang") dv = Math.max(dv, Math.hypot(y.c.vx - pv[0], y.c.vy - pv[1])); pv = [y.c.vx, y.c.vy]; } else pv = null;
      });
      expect(y.c.perch?.id).toBe(goal);
      expect(dv).toBeLessThan(450 * S); // 매달린 동안 한 걸음에 뚝 서거나 튀지 않는다
      const wins = ids.map((i) => i.split(":")[0]).filter((w) => w !== "wall" && w !== "ceil");
      if (via === "windows") { expect(new Set(wins).size).toBe(2); expect(ids.some((i) => i.startsWith("wall"))).toBe(false); } // 창으로 이어지면 모니터 벽은 안 쓴다
      if (via === "wall") { expect(ids.some((i) => i.startsWith("wall"))).toBe(true); expect(faced).toBe(at); } // 벽을 본 채 찬다(줄마다 돌아서지 않는다)
    } finally { y.restore(); }
  });

  test("설 자리가 있는 창이 없으면 까닭을 알린다", () => {
    const y = yard("swing");
    try {
      windows(y, [{ id: 1, x0: 0, x1: 700, top: 800, bot: 0 }]);
      expect(y.n.devFlyBlock("swing", "up")).toBe("창 위에 설 자리 없음");
    } finally { y.restore(); }
  });

  test("걸 데가 가까이(그림판 안) 없으면 줄 타기를 안 고른다 — 창이 없을 때, 창 아래쪽 면도 너무 높을 때(다른 탈것으로 간다)", () => {
    const y = yard("swing");
    try {
      expect(y.n.devFlyBlock("swing", "back")).toBe("걸 데 없음"); // 창이 하나도 없다(2026-12-17 엔 화면 위 가장자리에 걸었다 — 허공이라 뺐다)
      expect(y.n.devFly("swing", "back")).toBe(false);
      y.c.x = 700; y.run(30);
      windowAt(y, { x0: 520, x1: 880, top: 700, bot: 420 }); // 아래쪽 면이 몸 위로 360
      expect(y.n.devFlyBlock("swing", "up")).toBe("걸 데 없음");
      const F = y.n.floorY; // 닿는 높이의 창이지만 아래쪽이 다른 창에 가렸다: 아래쪽 면이 없고 옆면도 위쪽만 보인다
      y.n.setPerches({ tops: [{ id: "w", win: 1, x0: 520, x1: 880, y: F - 620 }], walls: [{ id: "w:l", win: 1, x: 520, y0: F - 620, y1: F - 400, face: "left" }, { id: "w:r", win: 1, x: 880, y0: F - 620, y1: F - 400, face: "right" }], bottoms: [] });
      expect(y.n.devFlyBlock("swing", "up")).toBe("걸 데 없음");
      windowAt(y, { x0: 520, x1: 880, top: 620, bot: 240 });
      expect(y.n.devFlyBlock("swing", "up")).toBeNull();
      expect(y.c.fly).toBeNull();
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
