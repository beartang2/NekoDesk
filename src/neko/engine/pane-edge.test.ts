// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createNeko, type NekoController } from "./neko-engine";

/**
 * 그림판 끝에서 잘리지 않기(매니저 2026-12-15 — 놓아 보낸 풍선이 마당 그림판 위 끝에서 잘린 채 사라졌다).
 * 마당은 고양이 둘레 600×440·S 만 그리고(고양이는 가로 가운데·세로 70%) 모니터 밖도 안 보인다. 앱 패널은 무대가 그림판이다.
 * 그림판 끝 가까이 가는 것은 끝에 닿기 전에 다 옅어지거나(효과·놓아 보낸 풍선·떠나는 나비), 그림판 안에서만 움직이거나 줄어든다
 * (털실 공·낙하산·풍선 다발). 엔진이 알리는 상자(debug.edges)와, 2D 그림 호출로 실제 찍힌 점(현재 경로의 점·원) 둘 다로 본다
 */
type Box = [number, number, number, number];
type Edges = { pane: Box; items: { what: string; box: Box; alpha: number }[] };
type Bfly = { x: number; y: number; vx: number; vy: number; tx: number; ty: number; rt: number };
type Cat = { x: number; y: number; mode: string; head: { x: number; y: number }; fly: { key: string } | null; act: { ball?: { x: number; r: number; trail: number }; b?: Bfly } | null };
type Engine = NekoController & {
  step(n: number): void; draw(): void; readonly cat: Cat; readonly S: number; readonly floorY: number; readonly leftovers: number;
  readonly region: { x: number; y: number; w: number; h: number }; debug: { edges(): Edges };
};
const DT_MS = 1000 / 120;

/** 2D 그림 흉내: 변환·투명도를 따라가며, fill()/stroke() 로 칠한 지금 경로의 점(원은 반지름까지)을 캔버스 픽셀로 모은다 */
let now = 0, marks: { x: number; y: number; rx: number; ry: number; alpha: number }[] = [];
beforeEach(() => {
  now = 1000;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("Path2D", class { constructor() { return new Proxy(this, { get: () => () => {} }); } });
  type M = [number, number, number, number, number, number];
  let m: M = [1, 0, 0, 1, 0, 0], alpha = 1, shadow = 0, path: { x: number; y: number; rx: number; ry: number }[] = [];
  const stack: { m: M; alpha: number; shadow: number }[] = [];
  const mul = (a: M, b: M): M => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
  /** 원·타원은 둘레 상자(rx, ry — 돌아간 타원은 긴 쪽으로) */
  const pt = (x: number, y: number, rx = 0, ry = rx, turned = false) => {
    const k = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])), big = Math.max(rx, ry) * k, tilt = turned || Math.abs(m[1]) > 1e-6;
    path.push({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5], rx: tilt ? big : rx * Math.abs(m[0]), ry: tilt ? big : ry * Math.abs(m[3]) });
  };
  const paint = (p?: unknown) => { if (p === undefined && alpha > 0.01 && !shadow) for (const q of path) marks.push({ ...q, alpha }); };
  const fns: Record<string, (...a: number[]) => void> = {
    setTransform: (...a) => { m = a.slice(0, 6) as M; }, resetTransform: () => { m = [1, 0, 0, 1, 0, 0]; },
    translate: (x, y) => { m = mul(m, [1, 0, 0, 1, x, y]); }, scale: (x, y) => { m = mul(m, [x, 0, 0, y, 0, 0]); },
    rotate: (a) => { m = mul(m, [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0]); },
    save: () => { stack.push({ m, alpha, shadow }); }, restore: () => { const s = stack.pop(); if (s) ({ m, alpha, shadow } = s); },
    beginPath: () => { path = []; }, moveTo: (x, y) => pt(x, y), lineTo: (x, y) => pt(x, y),
    quadraticCurveTo: (_a, _b, x, y) => pt(x, y), bezierCurveTo: (_a, _b, _c, _d, x, y) => pt(x, y),
    arc: (x, y, r) => pt(x, y, r), ellipse: (x, y, rx, ry, rot) => pt(x, y, rx, ry, Math.abs(rot) > 1e-6),
    rect: (x, y, w, h) => { pt(x, y); pt(x + w, y + h); },
    fill: paint as never, stroke: paint as never,
  };
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (t, k: string) => k === "globalAlpha" ? alpha : k in fns ? fns[k] : k in t ? t[k]
      : /ImageData$/.test(k) ? (...n: number[]) => ({ data: new Uint8ClampedArray(4 * n.slice(-2).reduce((a, b) => a * Math.max(1, b), 1)).fill(255) })
      : /Gradient$/.test(k) ? () => ({ addColorStop() {} })
      : k === "measureText" ? () => ({ width: 10 }) : k === "createPattern" ? () => ({ setTransform() {} }) : () => {},
    set: (t, k: string, v) => { if (k === "globalAlpha") alpha = v; else if (k === "shadowOffsetX") shadow = v; else t[k] = v; return true; },
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
  HTMLCanvasElement.prototype.setPointerCapture = () => {};
  let seed = 5;
  vi.spyOn(Math, "random").mockImplementation(() => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function stage(world: boolean) {
  const cv = document.createElement("canvas");
  let n: Engine;
  if (world) {
    Object.assign(window, { innerWidth: 1400, innerHeight: 900 });
    n = createNeko(cv, { transparent: true, world: true, scale: 1 }) as Engine;
    n.setGround(840); // 바닥은 Dock 위: 그 밑(그림자 등)도 모니터 안
  } else {
    cv.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: 640, bottom: 560, width: 640, height: 560, toJSON() {} }); // 키 큰 방(낙하산이 펴질 만큼)
    n = createNeko(cv, { wander: false }) as Engine;
  }
  n.setWander(false); n.setChase(false); n.step(240);
  const point = (type: string, x: number, y: number) =>
    cv.dispatchEvent(Object.assign(new MouseEvent(type, { clientX: x, clientY: y }), { pointerId: 1, pointerType: "mouse" }));
  const bad: string[] = [];
  let shown = 0;
  /** 한 번 그리고, 보이는 것이 그림판 밖으로 나갔는지 본다(엔진이 알리는 상자 + 실제 찍힌 점) */
  const look = () => {
    marks = []; n.draw();
    const E = n.debug.edges(), R = n.region, [x0, x1, y0, y1] = E.pane, tol = 1;
    for (const it of E.items) {
      if (it.alpha <= 0.001) continue;
      shown++;
      const [a, b, c, d] = it.box;
      if (a < x0 - tol || c > x1 + tol || b < y0 - tol || d > y1 + tol) bad.push(`${it.what} ${it.box.map(Math.round)} 밖(그림판 ${E.pane.map(Math.round)}, 투명도 ${it.alpha.toFixed(2)})`);
    }
    for (const q of marks) { // 캔버스 픽셀(DPR 1) = 세계 - 그림판 자리
      const x = q.x + R.x, y = q.y + R.y;
      if (y > n.floorY - 30 * n.S && x - q.rx >= x0 - tol && x + q.rx <= x1 + tol && y - q.ry >= y0 - tol) continue; // 바닥 높이(발·그림자)가 무대 아래 끝에 걸치는 건 고양이 몸 — 여기서 안 본다
      if (x - q.rx < x0 - tol || x + q.rx > x1 + tol || y - q.ry < y0 - tol || y + q.ry > y1 + tol) bad.push(`점 ${Math.round(x)},${Math.round(y)} r${q.rx.toFixed(1)}×${q.ry.toFixed(1)} 밖(그림판 ${E.pane.map(Math.round)}, 투명도 ${q.alpha.toFixed(2)})`);
    }
  };
  const run = (steps: number, each?: (i: number) => void) => { for (let i = 0; i < steps; i++) { each?.(i); n.step(1); now += DT_MS; look(); } };
  /** 목덜미를 잡아 (x, y) 로 옮긴다. fling 이면 놓기 직전에 휙 던진다 */
  const lift = (x: number, y: number, fling = false) => {
    const h = [n.cat.head.x, n.cat.head.y];
    point("pointerdown", h[0], h[1]); now += 200; point("pointermove", h[0], h[1] - 6);
    run(200, (i) => { const k = Math.min(1, i / 140); point("pointermove", h[0] + (x - h[0]) * k, h[1] + (y - h[1]) * k); });
    let ex = x, ey = y;
    if (fling) for (let i = 0; i < 6; i++) { ex += 60; ey -= 25; point("pointermove", ex, ey); n.step(1); now += DT_MS; }
    point("pointerup", ex, ey);
  };
  /** 내려앉고 탈것을 다 치울 때까지 */
  const settle = (max = 120 * 20) => { const rides: string[] = []; for (let i = 0; i < max; i++) { run(1); if (n.cat.fly && !rides.includes(n.cat.fly.key)) rides.push(n.cat.fly.key); if (!n.cat.fly && rides.length && n.cat.mode !== "fall" && n.cat.mode !== "air") break; } return rides; };
  /** 밖으로 나간 것들을 종류별로(숫자를 지운 꼴로) 묶어 센다 — 실패 메시지가 짧게 */
  const report = () => {
    const g = new Map<string, { n: number; eg: string }>();
    for (const b of bad) { const k = b.replace(/-?\d+(\.\d+)?/g, "#"); const o = g.get(k); if (o) o.n++; else g.set(k, { n: 1, eg: b }); }
    return [...g.values()].sort((a, b) => b.n - a.n).slice(0, 12).map((o) => `${o.n}× ${o.eg}`);
  };
  return { n, lift, run, settle, bad, report, shown: () => shown };
}

describe("그림판 끝에서 잘리지 않기", { timeout: 120_000 }, () => {
  test("마당: 내려앉으며 놓아 보낸 풍선은 그림판 위 끝에 닿기 전에 다 옅어지고 치워진다", () => {
    const y = stage(true);
    let seen = false;
    for (let k = 0; k < 16 && !seen; k++) {
      y.lift(y.n.cat.x, 220);
      y.settle();
      for (let i = 0; i < 120 * 5 && y.n.leftovers > 0; i++) {
        const E = y.n.debug.edges(), b = E.items.find((o) => o.what === "balloons");
        if (b) { if (!seen) expect(b.alpha).toBeGreaterThan(0.5); seen = true; } // 놓은 바로 뒤엔 보인다
        y.run(1);
      }
      expect(y.n.leftovers, JSON.stringify(y.n.debug.edges().items.map((o) => o.what))).toBe(0); // 다 옅어지면 치운다
      y.run(120);
    }
    expect(seen).toBe(true);
    expect(y.report()).toEqual([]);
  });

  test("마당: 모니터 위 끝 가까이 들어 놓아도 낙하산 갓·풍선 다발·줄·깃털이 모니터 위로 안 나간다", () => {
    const y = stage(true), rides = new Set<string>();
    for (let k = 0; k < 8 || (k < 40 && !(rides.has("balloons") && rides.has("chute"))); k++) { // 탈것이 늘어도 낙하산·풍선이 다 나올 때까지
      y.lift(y.n.cat.x + (k % 2 ? 80 : -80), 110); // 머리가 모니터 위 끝에서 110 — 몸은 들어오고, 머리 위 탈것은 모자라다
      for (const r of y.settle()) rides.add(r);
      y.run(120 * 3);
    }
    expect([...rides].sort()).toEqual(expect.arrayContaining(["balloons", "chute"]));
    expect(y.report()).toEqual([]);
  });

  test("마당: 세게 던져 날아 돌아오는 동안 뒤에 남은 연기·깃털·별가루가 그림판 끝에서 잘리지 않는다", () => {
    const y = stage(true), rides = new Set<string>();
    for (let k = 0; k < 6; k++) {
      y.lift(500, 420, true);
      for (const r of y.settle()) rides.add(r);
      y.run(120 * 2);
    }
    expect(rides.size).toBeGreaterThanOrEqual(3);
    expect(y.shown()).toBeGreaterThan(0);
    expect(y.report()).toEqual([]);
  });

  test("마당: 털실 공은 풀린 실까지 그림판 안에서만 구른다", () => {
    const y = stage(true), S = y.n.S;
    y.n.act("yarn");
    let rolled = 0;
    y.run(120 * 40, () => {
      const b = y.n.cat.act?.ball, R = y.n.region;
      if (!b) return;
      rolled = Math.max(rolled, Math.abs(b.x - y.n.cat.x));
      const left = b.x - b.r - (b.trail < 0 ? 40 * S : 0), right = b.x + b.r + (b.trail > 0 ? 40 * S : 0); // 풀린 실은 trail 쪽으로 40
      expect(left).toBeGreaterThanOrEqual(Math.max(R.x, 0) - 0.5);
      expect(right).toBeLessThanOrEqual(Math.min(R.x + R.w, 1400) + 0.5);
    });
    expect(rolled).toBeGreaterThan(60 * S); // 실제로 굴렀다
  });

  test("마당: 나비는 날 곳 끝으로 빨리 가다가도 끝 가까이에서 미리 느려지며 돈다(끝에서 꺾여 튕기지 않는다)", () => {
    const y = stage(true), S = y.n.S;
    y.n.act("butterfly");
    y.run(240);
    const b = y.n.cat.act!.b!, R = y.n.region, top = Math.max(R.y, 0) + 60 * S; // 날 곳(flyBox) 위 끝: 그림판 위 끝에서 60 안쪽
    Object.assign(b, { x: y.n.cat.x, y: top + 110 * S, vx: 0, vy: -320 * S, tx: y.n.cat.x, ty: top - 200 * S, rt: 9 }); // 위로 휙(목적지는 끝 너머)
    let minY = Infinity, nearV = 0, prev = Math.hypot(b.vx, b.vy), jump = 0;
    y.run(120, () => {
      minY = Math.min(minY, b.y);
      if (b.y < top + 12 * S) nearV = Math.max(nearV, -b.vy);
      const v = Math.hypot(b.vx, b.vy); if (prev > 60 * S) jump = Math.max(jump, (prev - v) / prev); prev = v;
    });
    expect(minY).toBeGreaterThan(top - 8 * S); // 끝을 넘어 그림판 끝으로 가지 않는다
    expect(nearV).toBeLessThan(70 * S); // 끝 가까이 왔을 땐 이미 느리다(옛 코드: 끝을 넘을 때까지 빠르다가 넘어서야 급히 섰다)
    expect(jump).toBeLessThan(0.1); // 한 스텝에 빠르기가 확 줄지 않는다
    expect(y.report()).toEqual([]);
  });

  test("방(앱 패널): 놀이를 마치고 떠나는 나비는 무대 끝에 닿기 전에 다 옅어진다", () => {
    const y = stage(false);
    y.n.act("butterfly");
    y.run(120 * 4);
    y.n.act(null);
    let left = false;
    y.run(120 * 2, () => { if (y.n.debug.edges().items.some((o) => o.what === "butterfly" && o.alpha > 0.3)) left = true; });
    expect(left).toBe(true); // 떠나는 동안 보였다
    expect(y.report()).toEqual([]);
  });

  test("방(앱 패널): 위가 낮은 무대에서 높이 놓아도 낙하산·풍선 다발이 무대 위·옆으로 안 나간다", () => {
    const y = stage(false), rides = new Set<string>();
    for (let k = 0; k < 8; k++) {
      y.lift(k % 2 ? 250 : 390, 60);
      for (const r of y.settle()) rides.add(r);
      y.run(120 * 3);
    }
    expect(rides.size).toBeGreaterThan(0);
    expect(y.report()).toEqual([]);
  });
});
