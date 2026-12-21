// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createNeko, type NekoController } from "./neko-engine";

/**
 * 착지 데굴데굴(사용자 2026-12-16): 머리·발·꼬리를 말아 넣은 둥근 공으로 딱 한 바퀴, 휘리릭(약 0.5초), 튀지 않고 바닥에 붙어
 * 나아간 거리와 돈 각이 맞게. 칠한 것(털 다발·귀·수염·꼬리까지)은 바닥 밑으로 안 나간다. 그림 호출로 찍힌 점을 모아 본다
 */
type Ball = { k: number; r: number };
type LandFx = { kind: string; go?: boolean; a: number; rolled: number | null; t: number; dist: number };
type Engine = NekoController & {
  step(n: number): void; draw(): void; readonly S: number; readonly floorY: number;
  readonly cat: { x: number; y: number; landFx?: LandFx | null; mode: string; fly: unknown };
  debug: { ball(): Ball; bodyWorld(): number[][] };
};
const DT = 1 / 120;
type Pt = { x: number; y: number; r: number };
let marks: Pt[] = [], now = 0;

/** 점을 모으는 Path2D(실루엣·털 다발이 여기에 그려진다). 원은 반지름까지 */
class Rec {
  pts: Pt[] = [];
  moveTo(x: number, y: number) { this.pts.push({ x, y, r: 0 }); }
  lineTo(x: number, y: number) { this.pts.push({ x, y, r: 0 }); }
  quadraticCurveTo(_a: number, _b: number, x: number, y: number) { this.pts.push({ x, y, r: 0 }); }
  bezierCurveTo(_a: number, _b: number, _c: number, _d: number, x: number, y: number) { this.pts.push({ x, y, r: 0 }); }
  arc(x: number, y: number, r: number) { this.pts.push({ x, y, r }); }
  ellipse(x: number, y: number, rx: number, ry: number) { this.pts.push({ x, y, r: Math.max(rx, ry) }); }
  rect(x: number, y: number, w: number, h: number) { this.pts.push({ x, y, r: 0 }, { x: x + w, y: y + h, r: 0 }); }
  closePath() {}
  addPath(p: Rec) { this.pts.push(...p.pts); }
}

beforeEach(() => {
  now = 1000;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("Path2D", Rec);
  type M = [number, number, number, number, number, number];
  let m: M = [1, 0, 0, 1, 0, 0], alpha = 1, shadow = 0, fill = "", path: Pt[] = [], clipped = false;
  const stack: { m: M; alpha: number; shadow: number; fill: string; clipped: boolean }[] = [];
  const mul = (a: M, b: M): M => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
  const at = (p: Pt): Pt => ({ x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5], r: p.r * Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) });
  const pt = (x: number, y: number, r = 0) => path.push(at({ x, y, r }));
  /** 칠하기: 바닥 그림자(그림자 색)·그림자만 보내는 칠(shadowOffsetX)·오려 낸 안쪽 칠(실루엣 밖으론 안 보인다)은 빼고, 보이는 투명도만 */
  const paint = (p?: Rec) => {
    if (clipped || shadow || alpha <= 0.05 || /^rgba\((0, 0, 0|20, 14, 24)/.test(fill)) return;
    for (const q of p instanceof Rec ? p.pts.map(at) : path) marks.push(q);
  };
  const fns: Record<string, (...a: never[]) => void> = {
    setTransform: ((...a: number[]) => { m = a.slice(0, 6) as M; }) as never, resetTransform: () => { m = [1, 0, 0, 1, 0, 0]; },
    translate: ((x: number, y: number) => { m = mul(m, [1, 0, 0, 1, x, y]); }) as never, scale: ((x: number, y: number) => { m = mul(m, [x, 0, 0, y, 0, 0]); }) as never,
    rotate: ((a: number) => { m = mul(m, [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0]); }) as never,
    save: () => { stack.push({ m, alpha, shadow, fill, clipped }); }, restore: () => { const s = stack.pop(); if (s) ({ m, alpha, shadow, fill, clipped } = s); },
    beginPath: () => { path = []; }, moveTo: ((x: number, y: number) => pt(x, y)) as never, lineTo: ((x: number, y: number) => pt(x, y)) as never,
    quadraticCurveTo: ((_a: number, _b: number, x: number, y: number) => pt(x, y)) as never,
    bezierCurveTo: ((_a: number, _b: number, _c: number, _d: number, x: number, y: number) => pt(x, y)) as never,
    arc: ((x: number, y: number, r: number) => pt(x, y, r)) as never, ellipse: ((x: number, y: number, rx: number, ry: number) => pt(x, y, Math.max(rx, ry))) as never,
    rect: ((x: number, y: number, w: number, h: number) => { pt(x, y); pt(x + w, y + h); }) as never,
    fill: ((p?: Rec) => paint(p)) as never, stroke: ((p?: Rec) => paint(p)) as never, clip: ((p?: Rec) => { if (p instanceof Rec) { paint(p); clipped = true; } else path = []; }) as never,
  };
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (t, k: string) => k === "globalAlpha" ? alpha : k in fns ? fns[k] : k in t ? t[k]
      : /ImageData$/.test(k) ? (...n: number[]) => ({ data: new Uint8ClampedArray(4 * n.slice(-2).reduce((a, b) => a * Math.max(1, b), 1)).fill(255) })
      : /Gradient$/.test(k) ? () => ({ addColorStop() {} })
      : k === "measureText" ? () => ({ width: 10 }) : k === "createPattern" ? () => ({ setTransform() {} })
      : k === "getTransform" ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) : () => {},
    set: (t, k: string, v) => { if (k === "globalAlpha") alpha = v; else if (k === "shadowOffsetX") shadow = v; else { if (k === "fillStyle") fill = String(v); t[k] = v; } return true; },
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
  let seed = 9;
  vi.spyOn(Math, "random").mockImplementation(() => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const LOOKS: [string, Record<string, unknown>][] = [
  ["단모 보통", { fur: "short", build: "normal", tail: "long" }],
  ["장모 통통 복슬꼬리", { fur: "long", build: "chubby", tail: "fluffy", ear: "pointy" }],
  ["중모 날씬 동글귀", { fur: "medium", build: "slim", tail: "long", ear: "round", legs: "long" }],
];

function engine(look: Record<string, unknown>, width = 1000) {
  const cv = document.createElement("canvas");
  cv.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: width, bottom: 360, width, height: 360, toJSON() {} });
  const n = createNeko(cv, { wander: false, appearance: { coat: "cheese", patterns: ["white"], seed: 7, eye: "green", soft: 0.6, legs: "normal", ...look } as never }) as Engine;
  n.pause(); n.step(240);
  return n;
}
type Frame = { t: number; a: number; rolled: boolean; x: number; y: number; k: number; r: number; low: number; round: number };
/** 그냥 앉아 있을 때 가장 아래로 내려가는 칠(기존 앉은 꼬리) — 구르기가 이보다 더 내려가지 않는지 견준다 */
function sitLow(look: Record<string, unknown>) {
  const n = engine(look);
  n.setPose("sit");
  let worst = 0;
  for (let i = 0; i < 600; i++) { n.step(1); if (i % 6) continue; marks = []; n.draw(); worst = Math.max(worst, ...marks.map((q) => q.y + q.r - n.floorY)); }
  return worst;
}
/** 데굴데굴을 시켜, 착지 동작이 끝날 때까지 스텝마다 본 것 */
function roll(n: Engine) {
  expect(n.devFly("chute", "down", "roll")).toBe(true);
  const frames: Frame[] = [];
  for (let i = 0; i < 120 * 30; i++) {
    n.step(1); now += DT * 1000;
    const L = n.cat.landFx;
    if (!L || !L.go) { if (frames.length) break; continue; }
    marks = []; n.draw();
    const B = n.debug.ball(), c = n.cat;
    const low = Math.max(...marks.map((q) => q.y + q.r)) - n.floorY;
    const d = n.debug.bodyWorld().map(([x, y]) => Math.hypot(x - c.x, y - c.y));
    frames.push({ t: L.t, a: L.a, rolled: L.rolled != null, x: c.x, y: c.y, k: B.k, r: B.r, low, round: Math.min(...d) / Math.max(...d) });
  }
  return frames;
}

describe("착지 데굴데굴", () => {
  test.each(LOOKS)("%s: 딱 한 바퀴, 약 0.5초, 튀지 않고 거리와 각이 맞고, 둥글고, 바닥 밑으로 안 나간다", (_name, look) => {
    const n = engine(look);
    const frames = roll(n);
    const rolling = frames.filter((f) => !f.rolled), full = rolling.filter((f) => f.k > 0.999);
    expect(rolling.length).toBeGreaterThan(20);
    expect(Math.max(...frames.map((f) => f.a))).toBeCloseTo(Math.PI * 2, 6); // 딱 한 바퀴
    const spin = rolling.filter((f) => f.a > 1e-6);
    expect(spin.length * DT).toBeGreaterThan(0.3);
    expect(spin.length * DT).toBeLessThan(0.65);
    expect(rolling.length * DT).toBeLessThan(0.75); // 말기까지
    const ys = full.map((f) => f.y);
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(0.6); // 튀지 않는다
    for (const f of full) expect(f.round).toBeGreaterThan(0.9); // 둥글다
    const dist = Math.abs(rolling[rolling.length - 1].x - rolling[0].x), r = full[0].r;
    expect(dist / (Math.PI * 2 * r)).toBeGreaterThan(0.95); // 미끄러져 보이지 않게: 나아간 거리 = 둘레
    expect(dist / (Math.PI * 2 * r)).toBeLessThan(1.05);
    // 공인 동안(k ≥ 0.9) 털·귀·수염·꼬리까지 바닥 밑으로 안 간다. 펴고 앉은 뒤의 꼬리 끝은 늘 앉기와 같다(그보다 더 내려가지 않는다)
    expect(Math.max(...frames.filter((f) => f.k >= 0.9).map((f) => f.low))).toBeLessThan(1.5);
    expect(Math.max(...frames.map((f) => f.low))).toBeLessThan(sitLow(look) + 2);
    expect(n.cat.landFx ?? null).toBeNull();
  }, 60_000);

  test("높이서 빠르게 떨어져도 한 바퀴. 좁으면 남은 자리만큼만 나아가고 벽 밖으로 안 간다", () => {
    const n = engine(LOOKS[0][1], 360);
    const frames = roll(n);
    expect(Math.max(...frames.map((f) => f.a))).toBeCloseTo(Math.PI * 2, 6);
    for (const f of frames) { expect(f.x).toBeGreaterThan(0); expect(f.x).toBeLessThan(360); }
  }, 60_000);
});
