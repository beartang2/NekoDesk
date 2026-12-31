// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createNeko, type NekoController } from "./neko-engine";

/**
 * 로봇청소기 타기(사용자 결정 2026-12-15): 청소기가 뿅 나오면 폴짝 올라타 한참 실려 다니고, 벽·끝에 닿으면 멈췄다 돌아서고,
 * 다 타면 내려와 청소기는 치워진다. 잡으면 내려 잡히고, 마당에선 그림판 안, 폰(날기 끔)에서도 된다
 */
type Vac = { x: number; dir: number; v: number };
type Act = { key: string; stage: string; on: boolean; dur: number; vac: Vac };
type Engine = NekoController & {
  step(n: number): void; draw(): void; readonly floorY: number; readonly S: number; readonly W: number; readonly leftovers: number;
  readonly region: { x: number; y: number; w: number; h: number };
  readonly cat: { x: number; y: number; face: number; mode: string; act: Act | null; head: { x: number; y: number } };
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
  let seed = 9;
  vi.spyOn(Math, "random").mockImplementation(() => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function room(opts: Record<string, unknown> = {}) {
  const cv = document.createElement("canvas");
  cv.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: 700, bottom: 320, width: 700, height: 320, toJSON() {} });
  const n = createNeko(cv, { wander: false, ...opts }) as Engine;
  n.setChase(false); n.step(240);
  return { n, cv };
}
function yard() {
  Object.assign(window, { innerWidth: 1400, innerHeight: 900 });
  const cv = document.createElement("canvas");
  const n = createNeko(cv, { transparent: true, world: true, scale: 1 }) as Engine;
  n.setGround(840); n.setWander(false); n.setChase(false); n.step(240);
  return { n, cv };
}
const run = (n: Engine, steps: number, each?: () => void) => { for (let i = 0; i < steps; i++) { n.step(1); now += DT_MS; n.draw(); each?.(); } };

describe("로봇청소기 타기", { timeout: 60_000 }, () => {
  test("뿅 나온 청소기에 폴짝 올라타 실려 다니고, 끝에 닿으면 멈췄다 돌아선다", () => {
    const { n } = room(), base = n.floorY;
    n.cat.x = 600; n.cat.face = 1; n.step(30); // 오른쪽 끝 가까이: 곧 끝에 닿는다
    n.act("vacuum");
    const A = n.cat.act!;
    run(n, 240);
    expect(A.on).toBe(true);
    expect(n.floorY).toBeLessThan(base - 5); // 청소기 위
    let turns = 0, dir = A.vac.dir, lo = Infinity, hi = -Infinity, gap = 0;
    run(n, 120 * 25, () => {
      if (A.vac.dir !== dir) { turns++; dir = A.vac.dir; }
      lo = Math.min(lo, A.vac.x); hi = Math.max(hi, A.vac.x);
      gap = Math.max(gap, Math.abs(n.cat.x - A.vac.x)); // 고양이가 청소기와 같이 간다
    });
    expect(turns).toBeGreaterThanOrEqual(1);
    expect(hi - lo).toBeGreaterThan(150 * n.S); // 한참 돌아다녔다
    expect(gap).toBeLessThan(1);
    expect(lo).toBeGreaterThanOrEqual(100 * n.S - 20 * n.S); // 걷는 끝(EDGE) 안 — 벽 앞에서 돌아선다
    expect(hi).toBeLessThanOrEqual(n.W - 100 * n.S + 20 * n.S);
  });

  test("다 타면 폴짝 내려 바닥에 서고 청소기는 치워진다", () => {
    const { n } = room(), base = n.floorY;
    n.act("vacuum");
    const A = n.cat.act!;
    run(n, 240);
    A.dur = 0;
    run(n, 120 * 4);
    expect(n.cat.act).toBeNull();
    expect(n.floorY).toBe(base);
    run(n, 120);
    expect(n.leftovers).toBe(0); // 쏙 들어가고 남는 것 없음
    expect(["idle", "land", "walk", "sit", "loaf"]).toContain(n.cat.mode);
  });

  test("타는 중에 목덜미를 잡으면 내려 잡히고 청소기는 쏙", () => {
    const { n, cv } = room(), base = n.floorY;
    n.act("vacuum");
    run(n, 360);
    expect(n.cat.act?.on).toBe(true);
    const point = (type: string, x: number, y: number) => cv.dispatchEvent(Object.assign(new MouseEvent(type, { clientX: x, clientY: y }), { pointerId: 1, pointerType: "mouse" }));
    point("pointerdown", n.cat.head.x, n.cat.head.y); now += 200; point("pointermove", n.cat.head.x, n.cat.head.y - 20);
    run(n, 30);
    expect(n.cat.mode).toBe("grabbed");
    expect(n.cat.act).toBeNull();
    expect(n.floorY).toBe(base);
  });

  test("마당: 청소기와 고양이가 그림판·모니터 안에서 다닌다", () => {
    const { n } = yard();
    n.act("vacuum");
    const A = n.cat.act!, S = n.S;
    let out = 0;
    run(n, 120 * 30, () => {
      const R = n.region, x0 = Math.max(R.x, 0), x1 = Math.min(R.x + R.w, 1400);
      if (A.vac.x - 52 * S < x0 - 0.5 || A.vac.x + 52 * S > x1 + 0.5) out++;
    });
    expect(A.on).toBe(true);
    expect(out).toBe(0);
  });

  test("다른 장소로 나서면 시간이 남았어도 멈춰 내려서 걸어 나간다 — 못 나가고 있다가 순간이동하지 않게", () => {
    for (const [make, ride] of [[room, 20], [room, 90], [room, 600], [yard, 600]] as const) { // 막 부른 때·올라타는 때·타는 때
      const { n } = make(), base = n.floorY; let out = 0, last = n.cat.x, jump = 0;
      n.on("exit", () => out++); n.act("vacuum"); run(n, ride);
      expect(n.cat.act?.on).toBe(ride === 600); last = n.cat.x;
      for (let i = 0; i < 15 && !out; i++) { n.leave("right"); n.act(null); run(n, 120, () => { if (!n.stage.out) jump = Math.max(jump, Math.abs(n.cat.x - last)); last = n.cat.x; }); } // 부르는 쪽은 몇 번 이른다(doorTrip.walkOut)
      expect(out).toBe(1); expect(jump).toBeLessThan(6 * n.S); expect(n.cat.act).toBeNull(); expect(n.floorY).toBe(base); expect(n.leftovers).toBe(0); n.destroy();
    }
  });

  test("폰(날기 끔 등 다른 옵션)에서도 탄다", () => {
    const { n } = room({ fly: false, maxFps: 30 });
    n.act("vacuum");
    run(n, 240);
    expect(n.cat.act?.key).toBe("vacuum");
    expect(n.cat.act?.on).toBe(true);
  });

  test("쓰다듬거나 감독이 다른 놀이를 보내도 정한 시간까지 타고, 내린 뒤에 그 놀이로 넘어간다", () => {
    const { n } = room();
    n.act("vacuum");
    const A = n.cat.act!;
    run(n, 240);
    A.dur = 6;
    for (let i = 0; i < 4; i++) { n.react("pet", { x: n.cat.head.x, y: n.cat.head.y }); run(n, 40); }
    n.act("draw"); // 쓰다듬기로 계획이 바뀌었다
    run(n, 120);
    expect(n.cat.act).toBe(A); // 아직 탄다 — 청소기가 안 사라진다
    expect(A.on).toBe(true);
    run(n, 120 * 6);
    expect(n.cat.act?.key).toBe("draw"); // 다 타고 내린 뒤 넘어갔다
  });
});
