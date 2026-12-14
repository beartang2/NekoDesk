// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createNeko, type NekoController } from "./neko-engine";

/**
 * 쓰다듬는 자리(사용자 2026-12-14): 머리를 쓰다듬으면 머리가 눌렸다 돌아오고 몸은 살짝만, 기분 좋으면 손 쪽으로 기대며 눈을 가늘게.
 * 몸을 쓰다듬으면 그 자리에 가까운 외곽부터 출렁인다. 탭은 누른 자리를 넘기고, 탭/끌기 판정은 그대로다
 */
type Jig = { ox: number; oy: number; gx: number; gy: number };
type Cat = {
  x: number; y: number; face: number; head: { x: number; y: number }; headPress: { x: number }; headTilt: { x: number };
  petLean: number; petAt: { x: number; y: number } | null; jig: Jig[]; lid: { x: number }; smile: { x: number };
};
type Engine = NekoController & { step(n: number): void; readonly cat: Cat };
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
  vi.spyOn(Math, "random").mockReturnValue(0.5);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function stage() {
  Object.assign(window, { innerWidth: 1200, innerHeight: 800 });
  const cv = document.createElement("canvas");
  const n = createNeko(cv, { transparent: true, world: true, scale: 1 }) as Engine;
  n.setGround(800); n.setWander(false); n.setChase(false); n.step(240);
  const events: string[] = [];
  for (const ev of ["pet", "annoyed", "grab", "drop", "nyang"] as const) n.on(ev, () => events.push(ev));
  const point = (type: string, x: number, y: number) =>
    cv.dispatchEvent(Object.assign(new MouseEvent(type, { clientX: x, clientY: y }), { pointerId: 1, pointerType: "mouse" }));
  return { n, c: n.cat, events, point };
}
/** steps 동안 read 가 가장 크게 된 값 */
function peak(n: Engine, steps: number, read: () => number) {
  let m = 0;
  for (let i = 0; i < steps; i++) { n.step(1); now += DT_MS; m = Math.max(m, read()); }
  return m;
}
/** 외곽 점마다 쓰다듬기 전 자리(처짐 포함)에서 벗어난 만큼 */
function moved(c: Cat) {
  const rest = c.jig.map((j) => [j.ox, j.oy]);
  return (i: number) => Math.hypot(c.jig[i].ox - rest[i][0], c.jig[i].oy - rest[i][1]);
}
const farFromHead = (c: Cat, j: Jig) => Math.hypot(j.gx - c.head.x, j.gy - c.head.y) > 60;

describe("쓰다듬는 자리", () => {
  test("머리: 머리 스프링이 눌리고 몸 외곽은 몸을 쓰다듬을 때보다 작게 움직인다", () => {
    const a = stage(), d = moved(a.c);
    a.n.react("pet", { x: a.c.head.x, y: a.c.head.y - 12 });
    let body = 0;
    const press = peak(a.n, 40, () => { body = Math.max(body, ...a.c.jig.map((_, i) => d(i))); return a.c.headPress.x; });
    expect(press).toBeGreaterThan(0.03);

    const b = stage(), e = moved(b.c), j = b.c.jig.find((q) => farFromHead(b.c, q))!;
    b.n.react("pet", { x: j.gx, y: j.gy });
    const bodyPet = peak(b.n, 40, () => Math.max(...b.c.jig.map((_, i) => e(i))));
    expect(peak(b.n, 1, () => b.c.headPress.x)).toBeLessThan(0.01); // 몸을 쓰다듬으면 머리는 안 눌린다
    expect(body).toBeLessThan(bodyPet * 0.5);
  });

  test("몸: 쓰다듬은 자리에 가까운 외곽 점이 먼 점보다 크게 출렁인다(엉덩이·등 어디든)", () => {
    for (const pick of ["rear", "back"] as const) {
      const { n, c } = stage(), d = moved(c);
      const cand = c.jig.map((j, i) => ({ j, i })).filter(({ j }) => farFromHead(c, j));
      const at = cand.reduce((a, b) => (pick === "rear" ? b.j.gx * c.face < a.j.gx * c.face : b.j.gy < a.j.gy) ? b : a);
      const dist = (i: number) => Math.hypot(c.jig[i].gx - at.j.gx, c.jig[i].gy - at.j.gy);
      const far = c.jig.map((_, i) => i).reduce((a, b) => (dist(b) > dist(a) ? b : a));
      n.react("pet", { x: at.j.gx, y: at.j.gy });
      let near = 0, away = 0;
      peak(n, 30, () => { near = Math.max(near, d(at.i)); away = Math.max(away, d(far)); return 0; });
      expect(near, pick).toBeGreaterThan(0.5);
      expect(near, pick).toBeGreaterThan(away * 3);
    }
  });

  test("머리를 쓰다듬으면 손 쪽으로 고개를 기울여 기대고 눈을 가늘게 뜬다, 손을 떼면 돌아온다", () => {
    const tilt = (side: 1 | -1) => {
      const { n, c } = stage();
      expect(n.react("pet", { x: c.head.x + side * 20, y: c.head.y - 10 })).toBe(true);
      peak(n, 40, () => 0);
      return { tilt: c.headTilt.x, lean: c.petLean, lid: c.lid.x, smile: c.smile.x, n, c };
    };
    const r = tilt(1), l = tilt(-1);
    expect(r.lean).toBeGreaterThan(0);
    expect(r.tilt - l.tilt).toBeGreaterThan(0.15); // 오른쪽 손엔 오른쪽으로, 왼쪽 손엔 왼쪽으로
    expect(r.lid).toBeGreaterThan(0.3); // 웃는 눈(^)이 아니라 위아래가 반쯤 덮인 가는 눈
    expect(r.smile).toBeLessThan(0.7);
    peak(r.n, 180, () => 0); // 손을 뗐다(더 쓰다듬지 않는다)
    expect(r.c.petLean).toBe(0);
    expect(Math.abs(r.c.headTilt.x - l.c.headTilt.x)).toBeLessThan(0.15);
  });

  test("짜증·삐짐 중엔 머리를 쓰다듬어도 기대지 않는다(눌림은 그대로)", () => {
    const { n, c } = stage();
    n.setSulk(true);
    expect(n.react("pet", { x: c.head.x + 20, y: c.head.y - 10 })).toBe(false);
    expect(peak(n, 40, () => c.headPress.x)).toBeGreaterThan(0.03);
    expect(c.petLean).toBe(0);
  });

  test("탭은 누른 자리를 넘긴다, 끌면 쓰다듬기가 아니라 목덜미 잡기(판정 그대로)", () => {
    const a = stage(), j = a.c.jig.find((q) => farFromHead(a.c, q))!;
    const x = j.gx * 0.7 + a.c.x * 0.3, y = j.gy * 0.7 + a.c.y * 0.3; // 몸 안쪽
    a.point("pointerdown", x, y); now += 100; a.point("pointerup", x, y);
    expect(a.events).toEqual(["pet"]);
    expect(a.c.petAt).toMatchObject({ x, y });

    const b = stage();
    b.point("pointerdown", x, y); b.point("pointermove", x + 6, y); b.point("pointerup", x + 6, y);
    expect(b.events).toEqual(["grab", "drop"]);
    expect(b.c.petAt).toBeNull();

    const c = stage();
    c.point("pointerdown", x, y); now += 200; c.point("pointermove", x, y); c.point("pointerup", x, y); // 꾹 누르기(180ms 넘게)
    expect(c.events).toEqual(["grab", "drop"]);
  });
});
