// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createNeko, type NekoController } from "./neko-engine";
import { accentHex } from "../furnitureHost";
import { DARK_CONTRAST, LIGHT_CONTRAST, MIN_CONTRAST, contrast, isBright, luminance, toLinear, visibleAccent } from "./tone.js";

/**
 * 네코 뒤 바탕에 맞춘 소품·아우라 색(사용자 2026-12-16): 고른 색이 바탕과 갈리면 그대로, 아니면 경계가 보일 만큼만 살짝(밝은 바탕에선 짙게,
 * 어두운 바탕에선 밝게). 바탕 밝기 0~1 은 화면 흑백 잣대(CaptureOverlay 와 같은 BRIGHT·HYSTERESIS)
 */
type Engine = NekoController & { step(n: number): void; debug: { ptc(k?: number): string; accent(): string } };
let calm = false;

beforeEach(() => {
  calm = false;
  vi.stubGlobal("matchMedia", () => ({ get matches() { return calm; }, addEventListener() {}, removeEventListener() {} }));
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
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); document.documentElement.removeAttribute("style"); });

function engine(dark: boolean, accent: string, world = false) {
  const cv = document.createElement("canvas");
  if (world) Object.assign(window, { innerWidth: 1400, innerHeight: 900 });
  else cv.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: 640, bottom: 320, width: 640, height: 320, toJSON() {} });
  const n = createNeko(cv, world ? { transparent: true, world: true, scale: 1 } : { wander: false }) as Engine;
  n.setTheme({ dark, accent });
  /** 물들이기(0.4초)가 끝날 만큼 */
  return { n, cv, run: () => n.step(72) };
}
const rgb = (s: string) => s.match(/\d+/g)!.slice(0, 3).map(Number);
const hexRgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const against = (hex: string, gray: number) => contrast(luminance(hex), toLinear(gray));

describe("바탕에 맞춘 색(tone.js)", () => {
  test("밝고 어둡기는 여유 폭을 두고 바뀐다(CaptureOverlay 와 같은 기준)", () => {
    expect([isBright(0.5), isBright(0.4)]).toEqual([true, false]);
    expect([isBright(0.4, true), isBright(0.37, true)]).toEqual([true, false]); // 밝던 바탕은 0.38 아래로 내려가야 어둡다
    expect([isBright(0.45, false), isBright(0.47, false)]).toEqual([false, true]); // 어둡던 바탕은 0.46 을 넘어야 밝다
  });

  test("이미 갈리는 색은 그대로(기본 하늘 + 밝은 바탕)", () => {
    expect(visibleAccent("#75a7ce", 0.93, true)).toBe("#75a7ce");
    expect(visibleAccent("#75a7ce", 0.15, false)).toBe("#75a7ce");
  });

  test("아주 옅은 색 + 밝은 바탕: 살짝만 짙게 — 갈릴 만큼만", () => {
    const to = visibleAccent("#e8f0ff", 0.93, true);
    expect(to).not.toBe("#e8f0ff");
    expect(against(to, 0.93)).toBeGreaterThanOrEqual(LIGHT_CONTRAST);
    hexRgb(to).forEach((v, i) => expect(v).toBeGreaterThan(hexRgb("#e8f0ff")[i] * 0.75)); // 많아야 4분의 1
  });

  test("중간 밝기 바탕은 1.25 만 — 기본 하늘이 회색 바탕화면에서 짙어지지 않게", () => {
    expect(against("#75a7ce", 0.52)).toBeGreaterThan(MIN_CONTRAST);
    expect(visibleAccent("#75a7ce", 0.52, true)).toBe("#75a7ce");
  });

  test("어두운 색 + 어두운 바탕: 살짝만 밝게", () => {
    const to = visibleAccent("#1a1a40", 0.11, false);
    expect(luminance(to)).toBeGreaterThan(luminance("#1a1a40"));
    expect(against(to, 0.11)).toBeGreaterThanOrEqual(DARK_CONTRAST);
    hexRgb(to).forEach((v, i) => { const from = hexRgb("#1a1a40")[i]; expect(v).toBeLessThanOrEqual(from + (255 - from) * 0.3); }); // 흰색 많아야 30%
  });
});

describe("setBackdrop(엔진)", () => {
  test("시작 색은 고른 색: 갈리면 바탕이 뭐든 그대로", () => {
    const { n, run } = engine(false, "#75a7ce");
    expect(n.debug.accent()).toBe("#75a7ce");
    n.setBackdrop(0.93); run();
    expect(n.debug.accent()).toBe("#75a7ce");
    n.setBackdrop(0.1); run();
    expect(n.debug.accent()).toBe("#75a7ce");
  });

  test("바탕을 모르면(null) 앱 테마의 바탕으로, 알면 그 바탕으로 — 라이트 앱 + 어두운 바탕화면", () => {
    const { n, run } = engine(false, "#e8f0ff");
    const themed = n.debug.accent();
    expect(themed).not.toBe("#e8f0ff"); // 라이트 앱: 옅은 색은 조금 짙게
    n.setBackdrop(0.1); run();
    expect(n.debug.accent()).toBe("#e8f0ff"); // 뒤는 어둡다: 고른 색 그대로
    n.setBackdrop(null); run();
    expect(n.debug.accent()).toBe(themed);
  });

  test("다크 앱 + 어두운 색: 조금 밝게, 뒤가 밝으면 고른 색 그대로", () => {
    const { n, run } = engine(true, "#1a1a40");
    expect(luminance(n.debug.accent())).toBeGreaterThan(luminance("#1a1a40"));
    n.setBackdrop(0.9); run();
    expect(n.debug.accent()).toBe("#1a1a40");
  });

  test("색은 0.4초쯤에 걸쳐 물든다(움직임 줄이기면 바로)", () => {
    const { n } = engine(false, "#e8f0ff");
    const before = n.debug.accent();
    n.setBackdrop(0.1);
    expect(n.debug.accent()).toBe(before);
    n.step(12);
    expect(n.debug.accent()).not.toBe(before);
    expect(n.debug.accent()).not.toBe("#e8f0ff");
    n.step(60);
    expect(n.debug.accent()).toBe("#e8f0ff");

    calm = true;
    const { n: still } = engine(false, "#e8f0ff");
    still.setBackdrop(0.1);
    expect(still.debug.accent()).toBe("#e8f0ff");
  });

  test("아우라 톤도 툭 안 바뀌고 0.4초에 걸쳐 — 색이 그대로인 기본 하늘도", () => {
    const { n, cv, run } = engine(false, "#75a7ce", true);
    n.setBackdrop(0.9); run();
    const before = cv.style.filter;
    n.setBackdrop(0.1);
    expect(cv.style.filter).toBe(before);
    n.step(12);
    const mid = cv.style.filter;
    expect(mid).not.toBe(before);
    n.step(60);
    expect(cv.style.filter).not.toBe(mid);
    expect(n.debug.accent()).toBe("#75a7ce");

    calm = true;
    const { n: still, cv: cv2 } = engine(false, "#75a7ce", true);
    still.setBackdrop(0.9);
    const at = cv2.style.filter;
    still.setBackdrop(0.1);
    expect(cv2.style.filter).not.toBe(at);
  });

  test("자잘한 변화라도 밝고 어두운 쪽이 넘어가면 바꾼다", () => {
    const { n, run } = engine(false, "#6b6b6b"), chosen = luminance("#6b6b6b"), lum = () => luminance(n.debug.accent());
    n.setBackdrop(0.45); run();
    n.setBackdrop(0.3); run(); // 어둡다
    n.setBackdrop(0.45); run();
    expect(lum()).toBeGreaterThan(chosen); // 아직 어두운 쪽(0.46 안 넘음)
    n.setBackdrop(0.48); run(); // 0.03 차이지만 0.46 을 넘었다
    expect(lum()).toBeLessThan(chosen); // 밝은 쪽으로 넘어갔다: 짙게
  });

  test("경계에서 안 떨린다: 자잘한 흔들림은 무시하고, 밝고 어두운 쪽은 여유 폭을 넘어야 바뀐다", () => {
    const { n, run } = engine(false, "#6b6b6b"), chosen = luminance("#6b6b6b"), lum = () => luminance(n.debug.accent());
    n.setBackdrop(0.44); run();
    const first = n.debug.accent();
    expect(lum()).toBeLessThan(chosen); // 밝은 바탕: 짙게
    n.setBackdrop(0.46); run();
    expect(n.debug.accent()).toBe(first); // 자잘한 흔들림은 무시
    for (const v of [0.41, 0.45, 0.39, 0.43, 0.4]) { n.setBackdrop(v); run(); expect(lum(), String(v)).toBeLessThan(chosen); } // 여전히 밝은 쪽
    n.setBackdrop(0.3); run();
    expect(n.debug.accent()).toBe("#6b6b6b"); // 어두운 쪽: 이미 갈려 그대로
    n.setBackdrop(0.45); run();
    expect(lum()).toBeGreaterThan(chosen); // 아직 어두운 쪽(0.46 안 넘음): 밝게
    n.setBackdrop(0.5); run();
    expect(n.debug.accent()).toBe("#6b6b6b"); // 밝은 쪽: 이미 갈려 그대로
  });

  test("ptc: 소품의 색은 그 바탕의 색에서 짙고 옅게", () => {
    const { n, run } = engine(false, "#e8618c");
    for (const v of [0.9, 0.1]) {
      n.setBackdrop(v); run();
      const [base, pale, deep] = [0, 0.5, -0.35].map((k) => rgb(n.debug.ptc(k)));
      expect(base).toEqual(hexRgb(n.debug.accent()));
      pale.forEach((x, i) => expect(x).toBeGreaterThanOrEqual(base[i]));
      deep.forEach((x, i) => expect(x).toBeLessThanOrEqual(base[i]));
    }
  });

  test("아우라: 바탕을 모르면 그 색, 밝은 바탕엔 짙게·어두운 바탕엔 밝게 — 마당 세기는 그대로(0.22)", () => {
    const { n, cv, run } = engine(false, "#75a7ce", true);
    const aura = () => rgb(cv.style.filter.slice(cv.style.filter.indexOf("rgba(")));
    const sum = (c: number[]) => c[0] + c[1] + c[2], own = sum(hexRgb("#75a7ce"));
    expect(aura()).toEqual(hexRgb("#75a7ce"));
    n.setBackdrop(0.9); run();
    expect(sum(aura())).toBeLessThan(own);
    expect(cv.style.filter).toContain("0.220");
    n.setBackdrop(0.1); run();
    expect(sum(aura())).toBeGreaterThan(own);
    expect(cv.style.filter).toContain("0.220");
  });
});

test("가구·소품의 시작 색은 고른 색(--accent-base), 없으면 --accent", () => {
  const s = document.documentElement.style;
  s.setProperty("--accent", "#3d6d94");
  s.setProperty("--accent-base", "#75a7ce");
  expect(accentHex()).toBe("#75a7ce");
  s.removeProperty("--accent-base");
  expect(accentHex()).toBe("#3d6d94");
});
