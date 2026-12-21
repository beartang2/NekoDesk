// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createNeko, type NekoController } from "./neko-engine";

/**
 * 개발자 칸의 '이 탈것·이 상황으로 날기'(devFly, 개발 빌드만): 고른 탈것으로 펴고, 내려오기·돌아오기는 끝까지 날아 내려앉는다.
 * 오를 창이 없거나 모르는 탈것이거나 날기가 꺼진 엔진(폰)이면 안 난다. 고른 착지는 착지를 고를 때 한 번 쓰게 적어 둔다
 */
type Cat = { x: number; mode: string; fly: { key: string; why: string } | null; devLand?: string | null };
type Engine = NekoController & { step(n: number): void; draw(): void; readonly cat: Cat };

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
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function yard(o: { fly?: boolean; world?: boolean } = {}) {
  Object.assign(window, { innerWidth: 1400, innerHeight: 900 });
  const n = createNeko(document.createElement("canvas"), { transparent: true, world: true, scale: 1, ...o }) as Engine;
  n.setGround(900); n.setWander(false); n.setChase(false); n.step(240);
  /** 날기가 끝날 때까지 */
  const land = () => { for (let i = 0; i < 120 * 30 && (n.cat.fly || n.cat.mode === "fall"); i++) { n.step(1); now += 1000 / 120; if (i % 10 === 0) n.draw(); } };
  return { n, land };
}

describe("devFly", () => {
  test("고른 탈것·상황으로 펴고, 내려오기·돌아오기는 내려앉아 접는다. 돌아오기는 있던 자리로", () => {
    const { n, land } = yard();
    expect(n.devFly("chute", "down")).toBe(true);
    expect(n.cat.fly).toMatchObject({ key: "chute", why: "down" });
    land();
    expect(n.cat.fly).toBeNull();
    const x = n.cat.x;
    expect(n.devFly("jet", "back", "hero")).toBe(true);
    expect(n.cat.fly).toMatchObject({ key: "jet", why: "back" });
    expect(n.cat.devLand).toBe("hero");
    expect(Math.abs(n.cat.x - x)).toBeGreaterThan(100); // 옆 위로 옮겨 놓고
    land();
    expect(n.cat.fly).toBeNull();
    expect(Math.abs(n.cat.x - x)).toBeLessThan(80); // 날아 돌아왔다
  });

  test("오를 창이 없거나, 모르는 탈것이거나, 날기가 꺼진 엔진(폰)이면 안 난다", () => {
    const { n } = yard();
    expect(n.devFly("wings", "up")).toBe(false);
    expect(n.devFly("없는탈것", "down")).toBe(false);
    expect(n.cat.fly).toBeNull();
    expect(yard({ fly: false }).n.devFly("chute", "down")).toBe(false);
  });

  test("devFly 는 답을 한 번 알린다(devFlyResult) — 날면 block null, 못 하면 까닭(마당은 반환값이 다른 창이라 안 닿는다)", () => {
    const { n } = yard();
    const got: unknown[] = [];
    n.on("devFlyResult", (r) => got.push(r));
    expect(n.devFly("wings", "up")).toBe(false);
    expect(n.devFly("jet", "back")).toBe(true);
    expect(n.devFly("chute", "down")).toBe(false);
    expect(got).toEqual([
      { ride: "wings", why: "up", block: "오를 창 없음" },
      { ride: "jet", why: "back", block: null },
      { ride: "chute", why: "down", block: "나는 중" },
    ]);
    n.devFlyBlock("swing", "back");
    expect(got).toHaveLength(3); // 까닭만 물을 땐(devFlyBlock — 방은 그릴 때마다 묻는다) 알리지 않는다
  });

  test("탈것이 지금 못 쓰면 안 펴고 까닭을 알린다. 털실 줄은 걸 데(창 끝·천장)가 가까이 있을 때만 — 창이 없으면 못 건다(허공엔 안 건다, 사용자 2026-12-21)", () => {
    const { n } = yard();
    expect(n.devFlyBlock("chute", "up")).toBe("이 상황엔 안 탐");
    expect(n.devFlyBlock("jet", "back")).toBeNull();
    expect(n.devFlyBlock("swing", "up")).toBe("오를 창 없음"); // 오를 윗변이 없다
    expect(n.devFlyBlock("swing", "back")).toBe("걸 데 없음"); // 창이 없다: 걸 데가 없다
    const room = yard({ world: false }).n;
    expect(room.devFlyBlock("swing", "back")).toBe("마당에서만");
    expect(room.devFly("swing", "back")).toBe(false);
    expect(n.devFly("swing", "back")).toBe(false);
    expect(n.cat.fly).toBeNull();
    expect(n.devFly("jet", "back")).toBe(true);
    expect(n.cat.fly).toMatchObject({ key: "jet", why: "back" });
  });
});
