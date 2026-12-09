// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createNeko, type NekoController } from "./neko-engine";

/**
 * 마당 캣타워: 올라탄 창을 옮기면 고양이가 같이 타고 간다(사용자 결정 2026-12-09 — 예전엔 떨어졌다). 호스트(neko_screen.rs)가
 * 움직인 만큼을 ride 로 주고, 너무 빠르면 안 준다. 창이 없어지거나 가려지거나 화면 밖이면 떨어진다.
 */
type Engine = NekoController & {
  step(n: number): void;
  readonly floorY: number;
  readonly cat: { x: number; y: number; vy: number; mode: string; perch: { win: number } | null; ride: number | null };
};
const WIN = 7;
const top = (x0: number, y: number, w = 600) => ({ id: `${WIN}:t0`, win: WIN, x0, x1: x0 + w, y });

let now = 0;
beforeEach(() => {
  now = 1000;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.spyOn(Math, "random").mockReturnValue(0.5);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("Path2D", class { constructor() { return new Proxy(this, { get: () => () => {} }); } });
  const ctx = new Proxy({} as Record<string, unknown>, { // 그림은 안 본다
    get: (t, k: string) => k in t ? t[k]
      : /ImageData$/.test(k) ? (...n: number[]) => ({ data: new Uint8ClampedArray(4 * n.slice(-2).reduce((a, b) => a * Math.max(1, b), 1)).fill(255) })
      : /Gradient$/.test(k) ? () => ({ addColorStop() {} })
      : k === "measureText" ? () => ({ width: 10 }) : k === "createPattern" ? () => ({ setTransform() {} }) : () => {},
    set: (t, k: string, v) => { t[k] = v; return true; },
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

/** 창(x0 400~1000, 윗변 600) 위에 고양이를 내려 세운다 */
function onWindow(): Engine {
  Object.assign(window, { innerWidth: 1710, innerHeight: 1112 });
  const n = createNeko(document.createElement("canvas"), { transparent: true, world: true, scale: 1 }) as Engine;
  n.setGround(1112); n.setWander(false); n.step(60);
  n.setPerches({ tops: [top(400, 600)], walls: [] });
  Object.assign(n.cat, { x: 700, y: 450, vy: 0, mode: "fall" });
  n.step(240);
  expect(n.cat.perch?.win).toBe(WIN);
  expect(n.floorY).toBe(600);
  return n;
}

/** 창을 16ms 마다 (dx, dy) 씩 k 번 옮긴다 — 호스트가 하는 대로 그 창 것만(partial)과 움직인 만큼(ride) */
function drag(n: Engine, from: [number, number], dx: number, dy: number, k: number, ride = true) {
  let [x0, y] = from;
  for (let i = 0; i < k; i++) {
    x0 += dx; y += dy;
    n.setPerches({ tops: [top(x0, y)], walls: [], partial: WIN, ...(ride ? { ride: { win: WIN, dx, dy } } : {}) });
    n.step(2); now += 16;
  }
  return [x0, y] as [number, number];
}

test("창을 옮기면 웅크린 채 같이 타고 가고, 멈추면 원래 자세로 돌아간다", () => {
  const n = onWindow(), labels: string[] = [];
  n.on("label", (l) => labels.push(l));
  n.setPose("sit");
  n.step(240);
  expect(n.cat.mode).toBe("sit");
  const x = n.cat.x;
  drag(n, [400, 600], 5, -2, 60);
  expect(n.cat.x).toBeCloseTo(x + 300, 5);
  expect(n.floorY).toBe(480);
  expect(n.cat.perch?.win).toBe(WIN);
  expect(n.cat.mode).toBe("crouch"); // 매달려 버티는 자세(뛰지 않는다)
  expect(labels).toContain("창 타는 중");
  n.step(30); // 0.25초: 아직 타는 중
  expect(n.cat.mode).toBe("crouch");
  n.step(240);
  expect(n.cat.ride).toBeNull();
  expect(n.cat.mode).toBe("sit");
  expect(n.cat.perch?.win).toBe(WIN);
});

test("하던 활동은 타고 가는 동안 멈췄다가 멈추면 그 자리에서 잇는다", () => {
  const n = onWindow();
  n.act("typing");
  n.step(120);
  expect(n.activity).toBe("typing");
  drag(n, [400, 600], -4, 0, 40);
  expect(n.cat.mode).toBe("crouch");
  n.step(240);
  expect(n.activity).toBe("typing");
  expect(n.cat.mode).toBe("act");
});

test("너무 빠르면(호스트가 탈 만큼을 안 줌) 떨어진다", () => {
  const n = onWindow();
  drag(n, [400, 600], 45, 0, 1, false);
  expect(n.cat.perch).toBeNull();
  expect(n.cat.mode).toBe("fall");
  n.step(600);
  expect(n.floorY).toBe(1112);
});

test("창 크기를 바꿔 위 가장자리가 움직이면 높이만 따라간다", () => {
  const n = onWindow(), x = n.cat.x;
  for (let i = 1; i <= 20; i++) { // 왼쪽 위 모서리를 끌어 올림: x0 도 바뀌지만 고양이는 옆으로 안 간다
    n.setPerches({ tops: [top(400 - 3 * i, 600 - 3 * i, 600 + 3 * i)], walls: [], partial: WIN, ride: { win: WIN, dx: 0, dy: -3 } });
    n.step(2);
  }
  expect(n.cat.x).toBeCloseTo(x, 5);
  expect(n.floorY).toBe(540);
  expect(n.cat.perch?.win).toBe(WIN);
});

test.each([
  ["닫힘·최소화(다 읽었더니 그 창이 없다)", { tops: [], walls: [] }],
  ["화면 밖(위로 나가 윗변이 없다)", { tops: [], walls: [], partial: WIN, ride: { win: WIN, dx: 0, dy: -620 } }],
  ["화면 끝에 걸려 발 밑이 잘렸다", { tops: [{ ...top(1600, 600, 110) }], walls: [], partial: WIN, ride: { win: WIN, dx: 1200, dy: 0 } }],
  ["다른 창에 가려 발 밑만 없다", { tops: [{ ...top(400, 600, 200) }, { ...top(900, 600, 100), id: `${WIN}:t1` }], walls: [], partial: WIN, ride: { win: WIN, dx: 0, dy: 0 } }],
])("%s: 떨어진다", (_, p) => {
  const n = onWindow();
  n.setPerches(p as Parameters<Engine["setPerches"]>[0]);
  expect(n.cat.perch).toBeNull();
  n.step(600);
  expect(n.floorY).toBe(1112);
});
