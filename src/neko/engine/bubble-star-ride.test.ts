// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createNeko, type NekoController } from "./neko-engine";
import { FLY_OPEN_H, RIDES } from "./fly-rig.js";

/**
 * 날기 탈것 둘(사용자 결정 2026-12-16).
 * 비눗방울 타기: 큰 방울 안에 들어가 둥실 내려오고, 방울이 바닥에 닿으면 톡 터진다. 누르면 '퐁' 터지고 낙하산으로 갈아탄다(낮으면 그냥 내려앉는다).
 * 별 타기: 마법 소품을 꺼내 지팡이를 휘두르면 끝 별이 커지고, 그 위에 앉아 빠르게 난다. 다 오면 별이 조각으로 깨지고 툭 떨어져 내려앉는다(엉덩방아·데굴데굴)
 */
type Rig = { o: number; ox: number; oy: number; R: number; fit: number[]; gone?: boolean; b: { x: number; y: number; r: number }; g: number; rad: number; x: number; y: number; sat?: boolean; pts: unknown[] };
type Fly = { key: string; why: string; phase: string; t: number; startle?: number; rig: Rig };
type Pt = { x: number; y: number };
type Cat = { x: number; y: number; vx: number; vy: number; mode: string; head: Pt; tail: Pt[]; legs: { footW: number[] }[]; fly: Fly | null; perch: { id: string } | null; lastLand?: string };
type Edges = { pane: number[]; items: { what: string; box: number[]; alpha: number }[] };
type Engine = NekoController & { step(n: number): void; draw(): void; readonly cat: Cat; readonly S: number; readonly floorY: number; readonly leftovers: number; debug: { edges(): Edges } };
const DT_MS = 1000 / 120;

let now = 0, calm = false;
beforeEach(() => {
  now = 1000; calm = false;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.stubGlobal("matchMedia", () => ({ get matches() { return calm; }, addEventListener() {}, removeEventListener() {} }));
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
  let seed = 7;
  vi.spyOn(Math, "random").mockImplementation(() => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function yard() {
  Object.assign(window, { innerWidth: 1400, innerHeight: 900 });
  const cv = document.createElement("canvas");
  const n = createNeko(cv, { transparent: true, world: true, scale: 1 }) as Engine;
  n.setGround(900); n.setWander(false); n.setChase(false); n.step(240);
  const point = (type: string, x: number, y: number) =>
    cv.dispatchEvent(Object.assign(new MouseEvent(type, { clientX: x, clientY: y }), { pointerId: 1, pointerType: "mouse" }));
  const run = (steps: number, each?: (i: number) => void) => { for (let i = 0; i < steps; i++) { each?.(i); n.step(1); now += DT_MS; if (i % 10 === 0) n.draw(); } };
  /** 목덜미를 잡아 (x, y) 로 천천히 옮긴 뒤 가만히 들고 있다 놓는다(던지지 않는다) */
  const lift = (x: number, y: number) => {
    const c = n.cat, h = [c.head.x, c.head.y];
    point("pointerdown", h[0], h[1]); now += 200; point("pointermove", h[0], h[1] - 6);
    run(240, (i) => { const k = Math.min(1, i / 160); point("pointermove", h[0] + (x - h[0]) * k, h[1] + (y - h[1]) * k); });
    point("pointerup", x, y);
  };
  /** 세게 던진다(날아 돌아온다) */
  const fling = () => {
    const c = n.cat, h = [c.head.x, c.head.y];
    point("pointerdown", h[0], h[1]); now += 200; point("pointermove", h[0], h[1] - 6);
    run(60, () => point("pointermove", h[0], h[1] - 80));
    run(6, (i) => point("pointermove", h[0] + 90 * (i + 1), h[1] - 80 - 40 * (i + 1))); // 휙
    point("pointerup", h[0] + 540, h[1] - 320);
  };
  const tap = (x: number, y: number) => { point("pointerdown", x, y); point("pointerup", x, y); };
  /** 탈것이 그림판 안에 있나(끝에 걸리면 이미 다 옅어졌나) */
  const inPane = (what: string) => {
    const E = n.debug.edges(), [x0, x1, y0, y1] = E.pane, o = E.items.find((i) => i.what === what);
    return !o || o.alpha <= 0.01 || (o.box[0] >= x0 - 1 && o.box[2] <= x1 + 1 && o.box[1] >= y0 - 1 && o.box[3] <= y1 + 1);
  };
  const fx = (what: string) => n.debug.edges().items.filter((i) => i.what === what).length;
  return { n, c: n.cat, point, run, lift, fling, tap, inPane, fx };
}
type Yard = ReturnType<typeof yard>;
/** 그 탈것만 나오게 해 놓고 돌린다 */
function only(key: keyof typeof RIDES, body: () => void) {
  const keep = { ...RIDES };
  try {
    for (const k of Object.keys(RIDES) as (keyof typeof RIDES)[]) if (k !== key) RIDES[k] = {};
    body();
  } finally { Object.assign(RIDES, keep); }
}
const grounded = (y: Yard) => !y.c.fly && y.c.mode !== "fall" && y.c.mode !== "air";

describe("비눗방울 타기", { timeout: 60_000 }, () => {
  /** 높이 들어 놓아 방울을 탄 채 내려오게 한다 */
  const ride = (body: (y: Yard, flown: unknown[]) => void) => only("bubble", () => {
    const y = yard(), flown: unknown[] = [];
    y.n.on("fly", (f) => flown.push(f));
    y.lift(y.c.x, 220);
    y.run(120 * 1.5);
    expect(y.c.fly?.key).toBe("bubble");
    body(y, flown);
  });

  test("펴면 고양이가 들어갈 만큼 큰 방울 안에서 천천히 내려오고, 방울이 먼저 바닥에 닿아 톡 터진 뒤 내려앉는다", () => ride((y, flown) => {
    const c = y.c, b = c.fly!.rig.b;
    expect(flown).toEqual([{ ride: "bubble", why: "down" }]);
    expect(b.r).toBeGreaterThan(70 * y.n.S); // 다 부풀었다
    expect(Math.hypot(c.x - b.x, c.y - b.y)).toBeLessThan(b.r * 0.4); // 고양이는 방울 안
    expect(c.vy).toBeLessThan(110 * y.n.S); // 둥실
    let inside = true, popHigh = -1, drops = 0;
    y.run(120 * 20, () => {
      if (!y.inPane("ride:bubble")) inside = false;
      if (popHigh < 0 && c.fly?.rig.gone) { popHigh = y.n.floorY - c.y; drops = y.fx("drop"); expect(c.mode).toBe("fall"); }
    });
    expect(inside).toBe(true);
    expect(popHigh).toBeGreaterThan(0); // 발이 닿기 전에 방울이 터졌다
    expect(drops).toBeGreaterThan(5);   // 물방울
    expect(grounded(y)).toBe(true);
    expect(y.n.leftovers).toBe(0);
    expect(y.fx("drop") + y.fx("twinkle")).toBe(0);
    expect(flown.length).toBe(1);
  }));

  test("체형이 달라도 날기 내내 꼬리·머리·발이 방울 안 — 둘레에 맞춘 크기(그리기 없이 시간만 흘려도)", () => only("bubble", () => {
    const looks = [{ build: "chubby", fur: "long", tail: "fluffy", legs: "long" }, { build: "slim", fur: "short", tail: "long", legs: "short" }] as const;
    for (const look of looks) for (const way of ["down", "back"] as const) { // back 은 도중에 몸을 돌린다(둘레 가운데가 반대쪽으로 옮아간다)
      const y = yard(), c = y.c, S = y.n.S;
      y.n.setAppearance(look);
      if (way === "down") y.lift(c.x, 220); else y.fling();
      let steps = 0, worst = 0, whole = 0, inside = true;
      for (let i = 0; i < 120 * 20 && c.fly?.phase !== "close"; i++) {
        y.n.step(1); now += DT_MS;
        const f = c.fly;
        if (!f || f.phase !== "go") continue;
        const b = f.rig.b, out = (x: number, y_: number, pad: number) => Math.hypot(x - b.x, y_ - b.y) + pad - b.r;
        steps++;
        whole = Math.max(whole, Math.hypot(f.rig.ox - f.rig.fit[0], f.rig.oy - f.rig.fit[1]) + f.rig.fit[2] - f.rig.R); // 귀·털·꼬리 굵기까지 든 점 전부(catCircle)
        worst = Math.max(worst, out(c.head.x, c.head.y, 20 * S), ...c.tail.map((p) => out(p.x, p.y, 0)), ...c.legs.map((L) => out(L.footW[0], L.footW[1], 0)));
        if (!y.inPane("ride:bubble")) inside = false;
      }
      expect(steps).toBeGreaterThan(120);
      expect(worst, `${look.build}:${way}`).toBeLessThanOrEqual(0);
      expect(whole, `${look.build}:${way}`).toBeLessThanOrEqual(0);
      expect(inside).toBe(true);
    }
  }));

  test("누르면 '퐁' 터지고 깜짝 놀라 낙하산으로 갈아탄다(같은 비행 — 한 번만 알린다). 방울 어디를 눌러도, 고양이 위여도", () => ride((y, flown) => {
    const c = y.c, b = c.fly!.rig.b;
    expect(y.n.hitDecor(b.x + b.r * 0.7, b.y - b.r * 0.5)).toBe("fly:bubble"); // 마당 창이 이 자리에서 클릭을 받는다
    expect(y.n.hitDecor(b.x + b.r + 12, b.y)).toBeNull();
    y.tap(c.head.x, c.head.y); // 고양이는 방울 안: 잡기가 아니라 방울이 터진다
    expect(c.mode).toBe("fall");
    expect(c.fly!.key).toBe("chute");
    expect(c.fly!.startle).toBeGreaterThan(0);
    expect(y.fx("drop")).toBeGreaterThan(5);
    expect(y.fx("twinkle")).toBeGreaterThan(5);
    expect(y.n.hitDecor(b.x, b.y - b.r * 0.8)).toBeNull();
    y.run(120 * 20);
    expect(grounded(y)).toBe(true);
    expect(y.n.leftovers).toBe(0);
    expect(flown.length).toBe(1);
  }));

  test("바닥이 가까우면 터져도 낙하산 없이 내려앉는다", () => ride((y) => {
    const c = y.c;
    let tapped = false;
    y.run(120 * 20, () => {
      if (tapped || !c.fly || c.fly.rig.gone || y.n.floorY - c.y > FLY_OPEN_H * y.n.S) return;
      tapped = true; y.tap(c.fly.rig.b.x, c.fly.rig.b.y);
      expect(c.fly?.key).toBe("bubble");
      expect(c.fly?.phase).toBe("close");
    });
    expect(tapped).toBe(true);
    expect(grounded(y)).toBe(true);
    expect(y.n.leftovers).toBe(0);
  }));

  test("움직임 줄이기: 터져도 물방울·반짝이가 없다", () => { calm = true; ride((y) => {
    const b = y.c.fly!.rig.b;
    y.tap(b.x, b.y);
    expect(y.c.fly!.key).toBe("chute");
    expect(y.fx("drop") + y.fx("twinkle")).toBe(0);
  }); });
});

describe("별 타기", { timeout: 60_000 }, () => {
  test("지팡이를 휘두르면 끝 별이 커져 그 위에 앉아 빠르게 오르고, 다 오면 별이 조각으로 깨지고 툭 떨어져 내려앉는다", () => only("star", () => {
    const y = yard(), c = y.c, S = y.n.S, F = y.n.floorY, x = c.x, flown: unknown[] = [];
    y.n.on("fly", (f) => flown.push(f));
    expect(y.n.magic).toBeNull();
    y.n.setPerches({ tops: [{ id: "hi", win: 2, x0: x + 100, x1: x + 400, y: F - 420 }], walls: [] });
    y.n.act("tower");
    let wand = false, grown = 0, fast = 0, dust = 0, inside = true, onTop = false, broke = null as null | { props: boolean; shards: number; rad: number };
    y.run(120 * 40, () => {
      const f = c.fly;
      if (!f) { if (c.perch?.id === "hi" && c.mode === "idle") onTop = true; return; }
      expect(f.key).toBe("star");
      if (!y.inPane("ride:star")) inside = false;
      if (f.phase !== "close" && f.t < 0.3 && f.t > 0.2) wand = !!y.n.magic?.hand && f.rig.rad === 0; // 아직 지팡이 끝에 있다(지팡이를 든다)
      if (f.phase === "go") { grown = Math.max(grown, f.rig.rad); if (f.rig.sat) { fast = Math.max(fast, Math.hypot(c.vx, c.vy)); dust = Math.max(dust, y.fx("twinkle")); } }
      if (f.phase === "close" && !broke) broke = { props: !!y.n.magic, shards: y.fx("shard"), rad: f.rig.rad };
    });
    expect(flown).toEqual([{ ride: "star", why: "up" }]);
    expect(wand).toBe(true);
    expect(grown).toBeGreaterThan(50 * S);  // 포옹 커졌다
    expect(fast).toBeGreaterThan(330 * S);  // 슝(마법 부유 230 보다 빠르다)
    expect(dust).toBeGreaterThan(5);        // 별가루 꼬리
    expect(inside).toBe(true);
    expect(onTop).toBe(true);
    expect(broke).toMatchObject({ props: true, rad: 0 }); // 별이 먼저 깨지고 소품은 그 뒤에 들어간다
    expect(broke!.shards).toBeGreaterThan(5);
    expect(["bump", "roll"]).toContain(c.lastLand); // 툭 떨어진 착지
    expect(y.n.magic).toBeNull();
    expect(y.n.leftovers).toBe(0);
  }));

  test("세게 던지면 별을 타고 잡혔던 자리로 돌아온다. 움직임 줄이기면 별가루가 없다", () => only("star", () => {
    for (const still of [false, true]) {
      calm = still;
      const y = yard(), c = y.c, home = c.x, h = [c.head.x, c.head.y];
      y.point("pointerdown", h[0], h[1]); now += 200; y.point("pointermove", h[0], h[1] - 6);
      y.run(60, () => y.point("pointermove", h[0], h[1] - 80));
      y.run(6, (i) => y.point("pointermove", h[0] + 90 * (i + 1), h[1] - 80 - 40 * (i + 1))); // 휙
      y.point("pointerup", h[0] + 540, h[1] - 320);
      let rode = "", dust = 0, tail = 0, shards = 0, touch = NaN;
      y.run(120 * 30, () => {
        if (rode && Number.isNaN(touch) && c.mode === "land") touch = c.x; // 내려앉은 순간(데굴데굴은 그 뒤 앞으로 구른다)
        const f = c.fly; if (!f) return;
        rode = `${f.key}:${f.why}`; shards = Math.max(shards, y.fx("shard"));
        if (f.rig.sat) { if (f.phase !== "close") dust = Math.max(dust, y.fx("twinkle")); tail = Math.max(tail, f.rig.pts.length); }
      });
      expect(rode).toBe("star:back");
      expect(Math.abs(touch - home)).toBeLessThan(40);
      expect(grounded(y)).toBe(true);
      expect(tail).toBeGreaterThan(5); // 꼬리 띠는 있다
      if (still) { expect(dust).toBe(0); expect(shards).toBe(0); expect(c.lastLand).toBe("soft"); } // 조각 없이 사라지고 사뿐히
      else { expect(dust).toBeGreaterThan(5); expect(shards).toBeGreaterThan(5); expect(["bump", "roll"]).toContain(c.lastLand); }
      expect(y.n.magic).toBeNull();
    }
  }));
});
