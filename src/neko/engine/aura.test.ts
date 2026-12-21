// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createNeko, type NekoController } from "./neko-engine";

/**
 * 아우라(사용자 2026-12-15): 고양이 캔버스에 거는 아주 옅은 포인트 색 drop-shadow. 방·거실·폰은 호스트가 잰 세기(setAura 0..1 → 투명도 0~0.36,
 * 0 이면 filter 없음), 마당은 뒤를 모르니 늘 아주 옅게(0.22). 색은 포인트 색을 따른다
 */
beforeEach(() => {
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

function engine(world: boolean) {
  const cv = document.createElement("canvas");
  if (world) Object.assign(window, { innerWidth: 1400, innerHeight: 900 });
  else cv.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: 640, bottom: 320, width: 640, height: 320, toJSON() {} });
  const n = createNeko(cv, world ? { transparent: true, world: true, scale: 1 } : { wander: false }) as NekoController;
  n.setTheme({ dark: true, accent: "#3c8cdc" });
  return { n, cv };
}

describe("아우라", () => {
  test("방·거실·폰: 세기 0 이면 filter 를 안 걸고, 세기만큼 옅은 포인트 색 빛(3단계 없음 — 많아야 0.36)", () => {
    const { n, cv } = engine(false);
    n.setAura(0);
    expect(cv.style.filter).toBe("");
    n.setAura(1);
    expect(cv.style.filter).toMatch(/^drop-shadow\(0 0 [\d.]+px rgba\(60, 140, 220, 0\.360\)\)$/);
    n.setAura(0.5);
    expect(cv.style.filter).toContain("0.180");
    n.setAura(5);
    expect(cv.style.filter).toContain("0.360"); // 넘쳐도 2단계까지
    n.setTheme({ dark: false, accent: "#e8618c" });
    expect(cv.style.filter).toContain("rgba(232, 97, 140"); // 포인트 색을 바꾸면 따라간다
    n.destroy();
  });

  test("아우라를 안 걸면 호스트가 캔버스에 건 filter(부팅 네코 테두리)를 지우지 않는다 — 켰다 끄면 엔진 것만 지운다", () => {
    const cv = document.createElement("canvas");
    cv.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: 640, bottom: 320, width: 640, height: 320, toJSON() {} });
    const rim = "drop-shadow(0 0 1.4px rgba(255, 255, 255, 0.55))";
    cv.style.filter = rim;
    const n = createNeko(cv, { wander: false, transparent: true }) as NekoController;
    n.setTheme({ dark: true, accent: "#3c8cdc" });
    n.setAura(0);
    expect(cv.style.filter).toBe(rim);
    n.setAura(1);
    expect(cv.style.filter).toContain("0.360");
    n.setAura(0);
    expect(cv.style.filter).toBe("");
    n.destroy();
  });

  test("마당: 늘 아주 옅게(0.22) — 호스트가 0 을 보내도", () => {
    const { n, cv } = engine(true);
    expect(cv.style.filter).toContain("rgba(60, 140, 220, 0.220)");
    n.setAura(0);
    expect(cv.style.filter).toContain("0.220");
    n.destroy();
  });
});
