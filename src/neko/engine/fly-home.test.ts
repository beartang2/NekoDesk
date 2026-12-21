// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createNeko, type NekoController } from "./neko-engine";
import { ridesFor } from "./fly-rig.js";

/**
 * 세게 던지면 잡혔던 자리로 날아 돌아온다 — 잡고 다른 모니터로 건너왔어도(사용자 2026-12-15). 집은 세계를 옮길 때 같이 옮겨지니(flyWorld) 이 모니터 밖을
 * 가리키고, 그쪽에 맞닿은 모니터가 있으면 걸어서 건널 때처럼 끝을 열고 넘는다("edge" → 호스트가 창을 옮김 — 여기선 Rust neko_screen_cross 를 흉내).
 * 원래 모니터가 빠졌으면 지금 모니터에 내려앉는다
 */
type Monitor = { rect: [number, number, number, number]; ground: number };
const A: Monitor = { rect: [0, 0, 1710, 1112], ground: 1112 };
const B: Monitor = { rect: [1710, 32, 1920, 1080], ground: 1080 }; // 오른쪽, 높이가 다르다
const L: Monitor = { rect: [-1440, 120, 1440, 900], ground: 900 }; // 왼쪽, 더 낮다
type Engine = NekoController & {
  step(n: number): void; draw(): void; readonly held: number[] | null; readonly S: number;
  readonly cat: { x: number; y: number; mode: string; perch: { id: string } | null; head: { x: number; y: number }; fly: { key: string } | null };
};
let now = 0, seed = 4;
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
  seed = 4;
  vi.spyOn(Math, "random").mockImplementation(() => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const WIN = 7, TOP = { id: `${WIN}:t0`, win: WIN, x0: 500, x1: 1100, y: 640 }; // A 모니터의 창 윗변(전역 = A 기준)

/**
 * home 모니터(홈 자리 x, top 이면 그 창 위)에서 잡아 there 모니터 (tx, ty)로 옮긴 뒤 휙 던진다. monitors = 있는 모니터들(빠진 것은 뺀다).
 * 호스트 흉내: 끝을 넘으면("edge") 그쪽 모니터로 창을 옮기고(shiftWorld·setMonitors·setEdges 닫기), A 로 돌아오면 그 창 윗변을 조금 뒤에 다시 준다
 */
function throwBack(home: Monitor, hx: number, top: boolean, there: Monitor, t: number[], fling: number, monitors: Monitor[], refuse = false) {
  let cur = home;
  const size = () => Object.assign(window, { innerWidth: cur.rect[2], innerHeight: cur.rect[3] });
  const rel = (o: Monitor) => monitors.map(({ rect: [x, y, w, h], ground }): [number, number, number, number, number] => [x - o.rect[0], y - o.rect[1], w, h, y - o.rect[1] + ground]);
  const perches = () => (cur === A && top ? { tops: [TOP], walls: [] } : { tops: [], walls: [] });
  size();
  const cv = document.createElement("canvas");
  const n = createNeko(cv, { transparent: true, world: true, scale: 1 }) as Engine;
  n.setGround(cur.ground); n.setMonitors(rel(cur)); n.setWander(false); n.setChase(false); n.setPerches(perches()); n.step(60);
  let crosses = 0, pendingTops = -1, edges = 0, crossY: number | null = null;
  n.on("edge", (side: unknown) => {
    edges++;
    // Rust neko_screen_cross 흉내: 걸어 건너기는 커서 모니터로만 — 날아 돌아가는 건 엔진이 연 끝(flyCross)일 때만 커서와 상관없이 옮긴다
    if (refuse || n.flyCross !== side) { n.setEdges({ left: false, right: false }); return; } // 호스트가 거절(창을 안 옮긴다)
    const gx = cur.rect[0] + (side === "left" ? -10 : cur.rect[2] + 10), gy = cur.rect[1] + n.cat.y;
    const to = monitors.find((m) => m !== cur && gx >= m.rect[0] && gx < m.rect[0] + m.rect[2] && gy >= m.rect[1] - 400 && gy < m.rect[1] + m.rect[3] + 400);
    if (!to) { n.setEdges({ left: false, right: false }); return; }
    crossY ??= cur.rect[1] + n.cat.y; // 처음 건너는 높이(전역)
    n.shiftWorld(cur.rect[0] - to.rect[0], cur.rect[1] - to.rect[1], to.ground);
    cur = to; n.setMonitors(rel(cur)); n.setEdges({ left: false, right: false }); size(); n.resize();
    n.setPerches({ tops: [], walls: [] }); pendingTops = 36; // 창 윗변은 조금 뒤에 온다
    crosses++;
  });
  const point = (type: string, p: number[]) => cv.dispatchEvent(Object.assign(new MouseEvent(type, { clientX: p[0], clientY: p[1] }), { pointerId: 1, pointerType: "mouse" }));
  const run = (k: number, each?: (i: number) => void) => { for (let i = 0; i < k; i++) { each?.(i); n.step(1); now += 1000 / 120; n.draw(); if (pendingTops > 0 && --pendingTops === 0) n.setPerches(perches()); } };
  // 집에 세운다(창 위면 올려 둔다)
  n.cat.x = hx; run(120);
  if (top) { const p = [n.cat.head.x, n.cat.head.y]; point("pointerdown", p); now += 200; run(60, (i) => point("pointermove", [p[0] + (hx - p[0]) * Math.min(1, i / 40), 520])); point("pointerup", [hx, 520]); run(240); }
  expect(top ? n.cat.perch?.id : null).toBe(top ? TOP.id : null);
  const startGlobal = cur.rect[0] + n.cat.x;
  // 잡아서 다른 모니터로 옮긴다(호스트가 창을 옮긴다 — 끄는 동안 목덜미가 그 모니터에 들어가면)
  const h = [n.cat.head.x, n.cat.head.y];
  point("pointerdown", h); now += 200; run(30, (i) => point("pointermove", [h[0], h[1] - i * 3]));
  n.shiftWorld(cur.rect[0] - there.rect[0], cur.rect[1] - there.rect[1], there.ground);
  cur = there; n.setMonitors(rel(cur)); n.setEdges({ left: false, right: false }); size(); n.resize(); n.setPerches({ tops: [], walls: [] });
  run(120, (i) => point("pointermove", [t[0], t[1] - (120 - i) * 0.1]));
  // 휙 던진다
  let p = [t[0], t[1]];
  for (let i = 0; i < 6; i++) { p = [p[0] + fling, p[1] - 30]; point("pointermove", p); n.step(1); now += 8; }
  point("pointerup", p);
  const releaseY = cur.rect[1] + n.cat.y;
  let rode: string | null = null, outside = 0, landedAt = -1, touchGlobal = NaN; // touchGlobal: 날아와 내려앉은 순간의 자리(데굴데굴 착지는 그 뒤 앞으로 더 구른다)
  run(120 * 30, (i) => {
    if (n.cat.fly) rode ??= n.cat.fly.key;
    if (rode && Number.isNaN(touchGlobal) && n.cat.mode === "land") touchGlobal = cur.rect[0] + n.cat.x;
    if (n.cat.x < 0 || n.cat.x > cur.rect[2]) outside = i; // 마지막으로 모니터 밖이던 때
    if (landedAt < 0 && rode && !n.cat.fly) landedAt = i;
  });
  return { n, cur, crosses, rode, startGlobal, endGlobal: cur.rect[0] + n.cat.x, touchGlobal, edges, outside, landedAt, crossY, releaseY };
}

describe("던지면 다른 모니터에서도 잡혔던 자리로 날아 돌아온다", { timeout: 120_000 }, () => {
  test("오른쪽(높이 다른) 모니터로 옮겨 던지면 왼쪽 원래 모니터의 그 자리로", () => {
    const r = throwBack(A, 800, false, B, [500, 500], 60, [A, B]);
    expect(r.rode).toBeTruthy();
    expect(r.crosses).toBeGreaterThanOrEqual(1);
    expect(r.cur).toBe(A);
    expect(Math.abs(r.touchGlobal - r.startGlobal)).toBeLessThan(60);
    expect(r.n.cat.fly).toBeNull();
    // 처음부터 집(아래쪽 바닥) 쪽으로 대각선: 던진 높이 그대로 가로로 건너지 않고 이미 내려가며 건넌다(옛 코드: 던진 높이로 건넜다)
    expect(r.crossY! - r.releaseY).toBeGreaterThan(100);
  });

  test("왼쪽(더 낮은) 모니터로 옮겨 던져도 오른쪽 원래 모니터의 그 창 위로", () => {
    const r = throwBack(A, 800, true, L, [900, 400], -60, [A, L]);
    expect(r.cur).toBe(A);
    expect(r.n.cat.perch?.id).toBe(TOP.id);
    expect(Math.abs(r.touchGlobal - r.startGlobal)).toBeLessThan(80);
  });

  test("원래 모니터가 빠졌으면 지금 모니터에 내려앉는다", () => {
    const r = throwBack(A, 800, false, B, [500, 500], 60, [B]); // 옮긴 뒤 A 를 뺐다(목록에 없다)
    expect(r.cur).toBe(B);
    expect(r.crosses).toBe(0);
    expect(r.n.cat.fly).toBeNull();
    expect(["idle", "land", "sit", "loaf", "walk"]).toContain(r.n.cat.mode);
  });

  test("건너기를 거절당하면(돌아올 때 타는 것 모두) 몇 초 안에 이 모니터 화면 안에 내려앉고, 끝을 열어 둔 채 다시 넘지 않는다", () => {
    const rides = new Set<string>(), all = ridesFor("back").filter((k) => k !== "swing").sort(); // 줄 타기는 걸 창이 있어야 고른다(여긴 창이 없다)
    for (let k = 1; k <= 48 && rides.size < all.length; k++) {
      seed = k * 977;
      const r = throwBack(B, 600, false, A, [1500, 500], -40, [A, B], true);
      if (!r.rode || rides.has(r.rode)) continue;
      rides.add(r.rode);
      expect(r.cur, r.rode).toBe(A);
      expect(r.n.cat.x, r.rode).toBeGreaterThan(0);
      expect(r.n.cat.x, r.rode).toBeLessThan(A.rect[2]);
      expect(r.edges, r.rode).toBeLessThanOrEqual(2); // 거절된 뒤 끝을 다시 열어 넘기를 되풀이하지 않는다
      expect(r.landedAt, r.rode).toBeGreaterThan(0);
      expect(r.outside, r.rode).toBeLessThan(120 * 9); // 모니터 밖에 오래 남지 않는다
    }
    expect([...rides].sort()).toEqual(all);
  });

  test("집 쪽에 옆으로 맞닿은 모니터가 없으면(아래 모니터) 이 모니터 안에 내려앉는다", () => {
    const D: Monitor = { rect: [300, 1112, 1400, 900], ground: 900 }; // A 아래
    const r = throwBack(D, 700, false, A, [900, 500], 50, [A, D]);
    expect(r.cur).toBe(A);
    expect(r.crosses).toBe(0);
    expect(r.n.cat.x).toBeGreaterThan(0);
    expect(r.n.cat.x).toBeLessThan(A.rect[2]);
  });
});
