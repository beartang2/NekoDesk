// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createNeko, type NekoController } from "./neko-engine";

/**
 * 마당: 데스크탑(Spaces)을 넘기면 순간이동하지 않고 가까운 끝에서 걸어 들어온다(사용자 결정 2026-12-09). 호스트(neko_screen.rs)가
 * NSWorkspace 알림을 받으면 넘긴 순간 "leave", 넘김이 멈추면 "enter" 를 준다.
 */
type Engine = NekoController & {
  step(n: number): void;
  readonly floorY: number;
  readonly carrying: boolean;
  readonly S: number;
  readonly W: number;
  readonly cat: { x: number; y: number; vy: number; mode: string; speed: number; perch: { win: number } | null; trot: boolean };
};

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

function yard(x: number): Engine {
  Object.assign(window, { innerWidth: 1710, innerHeight: 1112 });
  const n = createNeko(document.createElement("canvas"), { transparent: true, world: true, scale: 1 }) as Engine;
  n.setGround(1112); n.setWander(false); n.step(60);
  Object.assign(n.cat, { x });
  n.step(120);
  return n;
}
/** 걸어 들어오는 동안 가장 빠른 걸음과 끝난 자리 */
function walkIn(n: Engine, secs = 8) {
  let top = 0;
  for (let i = 0; i < secs * 60; i++) { n.step(2); top = Math.max(top, n.cat.speed); }
  return top;
}

test.each([[300, "left"], [1400, "right"]] as const)("넘긴 순간 가까운 끝 밖으로, 다 넘기면 원래 자리(%i) 근처까지 종종걸음으로 들어온다(%s)", (x, side) => {
  const n = yard(x);
  n.switchDesk("leave");
  expect(side === "left" ? n.cat.x < 0 : n.cat.x > n.W).toBe(true);
  n.step(60); // 넘기는 동안은 밖에 있다
  expect(side === "left" ? n.cat.x < 0 : n.cat.x > n.W).toBe(true);
  n.switchDesk("enter");
  expect(n.cat.trot).toBe(true);
  const top = walkIn(n);
  expect(Math.abs(n.cat.x - x)).toBeLessThan(30);
  expect(n.cat.trot).toBe(false);
  expect(top).toBeGreaterThan(74 * n.S * 1.4); // 평소 걸음(74·S, 기분 따라 조금)보다 빠르다 — 종종걸음
});

test("연달아 빠르게 넘기면 처음 자리를 기억해 마지막에 한 번만 들어온다", () => {
  const n = yard(500);
  n.switchDesk("leave");
  const out = n.cat.x;
  n.step(20); n.switchDesk("leave"); n.step(20); n.switchDesk("leave");
  expect(n.cat.x).toBeCloseTo(out, 0); // 더 옮기지 않는다
  n.switchDesk("enter");
  walkIn(n);
  expect(Math.abs(n.cat.x - 500)).toBeLessThan(30);
});

test("창 위에 있었으면 내려와 바닥으로 따라온다(그 창은 옛 데스크탑에)", () => {
  const n = yard(700);
  n.setPerches({ tops: [{ id: "7:t0", win: 7, x0: 400, x1: 1000, y: 600 }], walls: [] });
  Object.assign(n.cat, { x: 700, y: 450, vy: 0, mode: "fall" });
  n.step(240);
  expect(n.cat.perch?.win).toBe(7);
  n.switchDesk("leave");
  n.setPerches({ tops: [], walls: [] }); // 새 데스크탑엔 그 창이 없다
  n.switchDesk("enter");
  walkIn(n);
  expect(n.cat.perch).toBeNull();
  expect(n.floorY).toBe(1112);
  expect(Math.abs(n.cat.x - 700)).toBeLessThan(30);
});

test("입에 문 파일은 그대로 물고 온다", () => {
  const n = yard(600);
  n.carry([{ id: "mouth:a", kind: "image", image: document.createElement("img") }]);
  expect(n.carrying).toBe(true);
  n.switchDesk("leave"); n.switchDesk("enter");
  walkIn(n);
  expect(n.carrying).toBe(true);
});

test("자고 있었으면 들어와 멈춘 뒤 다시 눕는다", () => {
  const n = yard(900);
  n.setPose("lie");
  n.step(240);
  expect(n.cat.mode).toBe("lie");
  n.switchDesk("leave"); n.switchDesk("enter");
  walkIn(n, 10); // 가까운 끝(오른쪽)에서 870px
  expect(Math.abs(n.cat.x - 900)).toBeLessThan(30);
  expect(n.cat.mode).toBe("lie");
});

test("leave 없이 enter 만 와도 끝 밖에서 걸어 들어온다", () => {
  const n = yard(400);
  n.switchDesk("enter");
  expect(n.cat.x).toBeLessThan(0);
  walkIn(n);
  expect(Math.abs(n.cat.x - 400)).toBeLessThan(30);
});
