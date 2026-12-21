// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createNeko, type NekoController } from "./neko-engine";
import { FLY_OPEN_H, RIDES, makeRope, makeWing, pickRide, pushApart, ridesFor, shouldOpen, steer, stepRope, stepWing } from "./fly-rig.js";

/**
 * 유르미가 난다(사용자 2026-12-15): 높은 데서 떨어지면 펴고 천천히 내려오고, 못 닿는 높은 창엔 날아 오르고, 세게 던지면 날아 돌아온다.
 * 탈것은 상황에 맞는 것 중에서 바로 앞에 쓴 것을 빼고 고르고, 다 쓰면 치운다
 */
type Fly = { key: string; why: string; phase: string; t: number; sink?: number; startle?: number; rig: { bs?: { pop?: boolean }[] } };
type Cat = { x: number; y: number; vy: number; mode: string; face: number; head: { x: number; y: number }; fly: Fly | null; perch: { id: string } | null };
type Engine = NekoController & {
  step(n: number): void; draw(): void; readonly cat: Cat; readonly S: number; readonly floorY: number; readonly leftovers: number;
  debug: { towerMoves(): { kind: string; t?: { id: string } }[] };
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
  let seed = 7;
  vi.spyOn(Math, "random").mockImplementation(() => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function yard(o: { fly?: boolean } = {}) {
  Object.assign(window, { innerWidth: 1400, innerHeight: 900 });
  const cv = document.createElement("canvas");
  const n = createNeko(cv, { transparent: true, world: true, scale: 1, ...o }) as Engine;
  n.setGround(900); n.setWander(false); n.setChase(false); n.step(240);
  const point = (type: string, x: number, y: number) =>
    cv.dispatchEvent(Object.assign(new MouseEvent(type, { clientX: x, clientY: y }), { pointerId: 1, pointerType: "mouse" }));
  /** 한 스텝씩(그리기도 가끔) */
  const run = (steps: number, each?: (i: number) => void) => { for (let i = 0; i < steps; i++) { each?.(i); n.step(1); now += DT_MS; if (i % 10 === 0) n.draw(); } };
  /** 목덜미를 잡아 (x, y) 로 천천히 옮긴 뒤 가만히 들고 있다 놓는다(던지지 않는다) */
  const lift = (x: number, y: number) => {
    const c = n.cat, h = [c.head.x, c.head.y];
    point("pointerdown", h[0], h[1]); now += 200; point("pointermove", h[0], h[1] - 6);
    run(240, (i) => { const k = Math.min(1, i / 160); point("pointermove", h[0] + (x - h[0]) * k, h[1] + (y - h[1]) * k); });
    point("pointerup", x, y);
  };
  return { n, c: n.cat, point, run, lift };
}
/** 날기가 끝날 때까지(착지 + 접기) — 그동안 본 탈것 */
function untilDown(y: ReturnType<typeof yard>, max = 120 * 20) {
  const seen: Fly[] = [];
  let landVy = 0;
  for (let i = 0; i < max; i++) {
    const was = y.c.mode;
    y.run(1);
    if (y.c.fly && !seen.includes(y.c.fly)) seen.push(y.c.fly);
    if ((was === "fall" || was === "air") && y.c.mode === "land") landVy = Math.max(landVy, y.c.vy);
    if (!y.c.fly && seen.length && y.c.mode !== "fall" && y.c.mode !== "air") break;
  }
  return seen;
}

describe("탈것 고르기·리그(순수)", () => {
  test("상황마다 맞는 것 중에서, 바로 앞에 쓴 것은 다시 안 고른다", () => {
    expect(ridesFor("down").sort()).toEqual(["balloons", "bubble", "chute", "magic", "wings"]);
    expect(ridesFor("up").sort()).toEqual(["balloons", "boots", "jet", "magic", "plane", "star", "swing", "wings"]);
    expect(ridesFor("back").sort()).toEqual(["balloons", "boots", "bubble", "jet", "magic", "plane", "star", "swing", "wings"]);
    for (const why of ["down", "up", "back"] as const) {
      let last: string | null = null;
      const used = new Set<string>();
      for (let i = 0; i < 200; i++) {
        const k = pickRide(why, last);
        expect(RIDES[k as keyof typeof RIDES][why]).toBe(true);
        expect(k).not.toBe(last);
        used.add(k!); last = k;
      }
      expect(used.size).toBe(ridesFor(why).length); // 매번 바뀌되 다 나온다
    }
  });

  test("펴는 높이 기준: 내려가는 중이고 FLY_OPEN_H(S) 넘게 남았을 때만", () => {
    expect(shouldOpen({ armed: true, vy: 10, remain: (FLY_OPEN_H + 5) * 2, S: 2 })).toBe(true);
    expect(shouldOpen({ armed: true, vy: 10, remain: (FLY_OPEN_H - 5) * 2, S: 2 })).toBe(false); // 무대가 커져도(S) 같은 높이
    expect(shouldOpen({ armed: true, vy: -10, remain: 999, S: 1 })).toBe(false); // 올라가는 중
    expect(shouldOpen({ armed: false, vy: 10, remain: 999, S: 1 })).toBe(false); // 제 힘으로 뛴 것
  });

  test("줄은 늘어나지 않고, 날개 끝은 뿌리보다 늦게 따라오고, 풍선은 겹치지 않고, 날아가면 목표에 닿는다", () => {
    const r = makeRope(6, 0, 0, 5, 0, -1);
    for (let i = 0; i < 240; i++) stepRope(r, [Math.sin(i / 60) * 10, 0], null, 1 / 120, { seg: 5, grav: 400, lift: 2600 });
    for (let i = 1; i < r.length; i++) expect(Math.hypot(r[i].x - r[i - 1].x, r[i].y - r[i - 1].y)).toBeCloseTo(5, 0);
    expect(r[5].y).toBeLessThan(r[0].y - 15); // 풍선 쪽 끝이 떠오른다

    const w = makeWing([0.75, 0.35, 0.3]);
    let lagged = false;
    for (let i = 0; i < 240; i++) {
      const a0 = w.a[0];
      stepWing(w, 1 / 120, { rate: 15, amp: 0.75, rest: [0.75, 0.35, 0.3] });
      if (Math.sign(w.a[0] - a0) !== Math.sign(w.v[2] || 0) && Math.abs(w.v[0]) > 1) lagged = true; // 뿌리가 돌아설 때 끝은 아직 반대로
    }
    expect(lagged).toBe(true);

    const balls = [{ x: 0, y: 0, r: 10 }, { x: 4, y: 0, r: 10 }, { x: 0, y: 5, r: 10 }];
    for (let i = 0; i < 30; i++) pushApart(balls);
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) expect(Math.hypot(balls[i].x - balls[j].x, balls[i].y - balls[j].y)).toBeGreaterThan(19);

    let p = [0, 0], v = [0, 0];
    for (let i = 0; i < 600; i++) { v = steer(p[0], p[1], v[0], v[1], 300, -200, 1 / 120, { vmax: 300, amax: 900 }); p = [p[0] + v[0] / 120, p[1] + v[1] / 120]; }
    expect(Math.hypot(p[0] - 300, p[1] + 200)).toBeLessThan(3);
  });
});

describe("날기(엔진)", { timeout: 60_000 }, () => {
  test("높이서 놓으면 펴서 천천히 내려오고, 낮게 놓으면 안 편다. 다 내려오면 치운다", () => {
    const y = yard(), x = y.c.x, flown: unknown[] = [];
    y.n.on("fly", (f) => flown.push(f)); // 비행 하나에 한 번(호스트가 네코 기억에 남긴다)
    y.lift(x, 220);
    const seen = untilDown(y);
    expect(seen.length).toBe(1);
    expect(RIDES[seen[0].key as keyof typeof RIDES].down).toBe(true);
    expect(seen[0].why).toBe("down");
    expect(flown).toEqual([{ ride: seen[0].key, why: "down" }]);
    expect(y.c.fly).toBeNull(); // 접고 버렸다
    y.run(120 * 3); // 놓아 보낸 풍선도 날아가 사라진다
    expect(y.n.leftovers).toBe(0);

    const z = yard();
    z.lift(z.c.x, z.n.floorY - (FLY_OPEN_H + 20) * z.n.S); // 발 아래까지 기준보다 낮다
    expect(untilDown(z, 120 * 4)).toEqual([]);
  });

  test("날기를 끈 엔진(폰): 높이서 놓으면 그냥 떨어지고, 세게 던져도 날지 않는다 — fly 이벤트도 없다", () => {
    const y = yard({ fly: false }), flown: unknown[] = [];
    y.n.on("fly", (f) => flown.push(f));
    y.lift(y.c.x, 220);
    expect(untilDown(y)).toEqual([]);
    expect(y.c.mode).not.toBe("fall"); // 다 떨어졌다

    const c = y.c, h = [c.head.x, c.head.y];
    y.run(240);
    y.point("pointerdown", h[0], h[1]); now += 200; y.point("pointermove", h[0], h[1] - 6);
    y.run(60, () => y.point("pointermove", h[0], h[1] - 80));
    y.run(6, (i) => y.point("pointermove", h[0] + 90 * (i + 1), h[1] - 80 - 40 * (i + 1))); // 휙
    y.point("pointerup", h[0] + 540, h[1] - 320);
    expect(untilDown(y, 120 * 10)).toEqual([]);
    expect(flown).toEqual([]);
    expect(y.n.leftovers).toBe(0);
  });

  test("높이서 두 번 놓으면 다른 탈것이 나온다", () => {
    const y = yard(), keys: string[] = [];
    for (let k = 0; k < 2; k++) { y.lift(y.c.x, 220); keys.push(untilDown(y)[0].key); y.run(240); }
    expect(keys[0]).not.toBe(keys[1]);
  });

  test("세게 던지면 날아가다 멈추고 날아서 잡혔던 자리로 돌아온다", () => {
    const y = yard(), home = y.c.x, c = y.c, h = [c.head.x, c.head.y], flown: unknown[] = [];
    y.n.on("fly", (f) => flown.push(f));
    y.point("pointerdown", h[0], h[1]); now += 200; y.point("pointermove", h[0], h[1] - 6);
    y.run(60, () => y.point("pointermove", h[0], h[1] - 80));
    y.run(6, (i) => y.point("pointermove", h[0] + 90 * (i + 1), h[1] - 80 - 40 * (i + 1))); // 휙
    y.point("pointerup", h[0] + 540, h[1] - 320);
    const seen = untilDown(y, 120 * 30);
    expect(seen.map((f) => f.why)).toEqual(["back"]);
    expect(RIDES[seen[0].key as keyof typeof RIDES].back).toBe(true);
    expect(flown).toEqual([{ ride: seen[0].key, why: "back" }]);
    expect(Math.abs(c.x - home)).toBeLessThan(40);
    expect(c.fly).toBeNull();
  });

  test("점프·옆면으로 못 닿는 높은 창에만 날아 오른다(닿는 창은 뛰어서)", () => {
    const y = yard(), F = y.n.floorY, x = y.c.x;
    y.n.setPerches({ tops: [{ id: "lo", win: 1, x0: x - 400, x1: x - 200, y: F - 100 }, { id: "hi", win: 2, x0: x + 100, x1: x + 400, y: F - 420 }], walls: [] });
    const moves = y.n.debug.towerMoves();
    expect(moves.find((m) => m.t?.id === "lo")?.kind).toBe("jump");
    expect(moves.find((m) => m.t?.id === "hi")?.kind).toBe("fly");

    y.n.setPerches({ tops: [{ id: "hi", win: 2, x0: x + 100, x1: x + 400, y: F - 420 }], walls: [] });
    y.n.act("tower");
    let flew: Fly | null = null, onTop = false;
    y.run(120 * 40, () => { if (y.c.fly) flew = y.c.fly; if (y.c.perch?.id === "hi" && y.c.mode === "idle") onTop = true; });
    expect(flew).not.toBeNull();
    expect(flew!.why).toBe("up");
    expect(RIDES[flew!.key as keyof typeof RIDES].up).toBe(true);
    expect(onTop).toBe(true);
  });

  test("마법 부유: 고깔모자·별 지팡이를 꺼내 별빛 고리에 감싸여 뜨고, 내려앉으면 소품까지 치운다 — 못 닿는 창에도 오른다", () => {
    const keep = { ...RIDES };
    try {
      for (const k of Object.keys(RIDES) as (keyof typeof RIDES)[]) if (k !== "magic") RIDES[k] = {}; // 마법 부유만 나오게
      const y = yard(), F = y.n.floorY, x = y.c.x;
      expect(y.n.magic).toBeNull();
      y.lift(x, 220);
      let props: unknown = null, vy = 0;
      y.run(120 * 20, () => { if (y.c.fly?.phase === "go") { props = y.n.magic; vy = y.c.vy; } });
      expect(props).toEqual({ hat: true, out: false, hand: true, orbit: true }); // 모자를 쓰고 지팡이를 앞발에 쥐고 고리에 감싸였다
      expect(vy).toBeLessThan(140 * y.n.S); // 내려앉기 직전: 천천히 내려온다
      expect(y.c.fly).toBeNull();
      expect(y.n.magic).toBeNull(); // 리그도 소품도 남지 않는다
      expect(y.n.leftovers).toBe(0);

      y.n.setPerches({ tops: [{ id: "hi", win: 2, x0: x + 100, x1: x + 400, y: F - 420 }], walls: [] });
      y.n.act("tower");
      let key = "", onTop = false;
      y.run(120 * 40, () => { if (y.c.fly) key = y.c.fly.key; if (y.c.perch?.id === "hi" && y.c.mode === "idle") onTop = true; });
      expect(key).toBe("magic");
      expect(onTop).toBe(true);
      expect(y.n.magic).toBeNull();
    } finally { Object.assign(RIDES, keep); }
  });
});

// 사용자 결정 2026-12-15: 풍선을 타는 동안 풍선을 누르면 하나씩 터진다
describe("풍선 터트리기", { timeout: 60_000 }, () => {
  /** 풍선만 나오게 해 놓고 높이 들어 놓아 풍선을 탄 채 내려오게 한다 */
  const ride = (run: (y: ReturnType<typeof yard>) => void) => {
    const keep = { ...RIDES };
    try {
      for (const k of Object.keys(RIDES) as (keyof typeof RIDES)[]) if (k !== "balloons") RIDES[k] = {};
      const y = yard();
      y.lift(y.c.x, 220);
      y.run(120 * 2);
      expect(y.c.fly?.key).toBe("balloons");
      run(y);
    } finally { Object.assign(RIDES, keep); }
  };
  /** 풍선 위의 한 점: 화면이 클릭을 받을지 묻는 판정(hitDecor)으로 찾는다 — 마당 창이 그 자리에서 클릭을 받는다 */
  const onBalloon = (y: ReturnType<typeof yard>) => {
    for (let dy = 300; dy > 40; dy -= 6) for (let dx = -160; dx <= 160; dx += 6) {
      const p = [y.c.x + dx, y.c.y - dy];
      if (y.n.hitDecor(p[0], p[1]) === "fly:balloon") return p;
    }
    return null;
  };
  const left = (y: ReturnType<typeof yard>) => y.c.fly?.rig.bs?.filter((b) => !b.pop).length;
  const tap = (y: ReturnType<typeof yard>, p: number[]) => { y.point("pointerdown", p[0], p[1]); y.point("pointerup", p[0], p[1]); };

  test("누르면 하나씩 터지고 깜짝 놀라며 더 빨리 내려온다. 마지막이 터지면 낙하산으로 갈아탄다(같은 비행 — 한 번만 알린다)", () => ride((y) => {
    let flies = 0;
    y.n.on("fly", () => { flies++; });
    expect(y.n.hit(...(onBalloon(y) as [number, number]))).toBe(false); // 고양이 몸이 아니라 풍선 자리
    tap(y, onBalloon(y)!);
    expect(left(y)).toBe(2);
    expect(y.c.fly!.sink).toBe(150); // 셋일 때 90
    expect(y.c.fly!.startle).toBeGreaterThan(0);
    expect(y.c.mode).toBe("fall"); // 잡힌 게 아니다
    y.run(30); y.n.draw();
    tap(y, onBalloon(y)!);
    expect([left(y), y.c.fly!.sink]).toEqual([1, 230]);
    y.run(30);
    tap(y, onBalloon(y)!);
    expect(y.c.fly!.key).toBe("chute"); // 다 터졌다: 높으니 낙하산
    expect(onBalloon(y)).toBeNull();
    y.n.draw();
    const seen = untilDown(y);
    expect(seen.every((f) => f.key === "chute")).toBe(true);
    expect(y.c.fly).toBeNull();
    y.run(120);
    expect(y.n.leftovers).toBe(0);
    expect(flies).toBe(0); // 갈아탄 것은 새 비행이 아니다(처음 한 번은 듣기 전에 지났다)
  }));

  test("바닥이 가까우면 다 터져도 낙하산 없이 내려앉는다", () => ride((y) => {
    const high = () => y.n.floorY - y.c.y;
    y.run(120 * 20, () => { if (high() < 150 * y.n.S && left(y) === 3) for (let k = 0; k < 3; k++) { const p = onBalloon(y); if (p) tap(y, p); } });
    expect(y.c.fly).toBeNull();
    expect(y.c.mode).not.toBe("fall");
    expect(y.n.leftovers).toBe(0);
  }));

  test("고양이를 눌러 끄는 것은 지금처럼 목덜미 잡기 — 풍선은 안 터진다", () => ride((y) => {
    const h = [y.c.head.x, y.c.head.y];
    y.point("pointerdown", h[0], h[1]); now += 200; y.point("pointermove", h[0], h[1] - 6);
    y.run(4);
    expect(y.c.mode).toBe("grabbed");
    expect(y.c.fly?.rig.bs?.some((b) => b.pop) ?? false).toBe(false);
    y.point("pointerup", h[0], h[1] - 6);
  }));
});
