// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createNeko, type NekoController } from "./neko-engine";

/**
 * 도트 렌더 스위치(setPixel, 사용자 결정 2026-12-17): 켜면 엔진이 도트 한 칸 = 그림 한 픽셀인 작은 버퍼에 그리고 도트로 바꿔 화면 캔버스에
 * 1:1 로 옮긴다(CSS 가 정수배로 키운다). 끄면 예전 길 그대로 — 추가 버퍼·프레임당 일이 없다
 */
type Engine = NekoController & { step(n: number): void; draw(): void; cat: { x: number; y: number } };

const put = vi.fn();
const xf = vi.fn();
const get = vi.fn((_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(4 * w * h).fill(255) }));
let now = 0;
beforeEach(() => {
  now = 1000;
  put.mockClear(); get.mockClear(); xf.mockClear();
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("Path2D", class { constructor() { return new Proxy(this, { get: () => () => {} }); } });
  const ctx = new Proxy({ putImageData: put, getImageData: get, setTransform: xf } as Record<string, unknown>, {
    get: (t, k: string) => k in t ? t[k]
      : k === "createImageData" ? (w: number, h: number) => ({ data: new Uint8ClampedArray(4 * w * h).fill(255) })
      : /Gradient$/.test(k) ? () => ({ addColorStop() {} })
      : k === "measureText" ? () => ({ width: 10 }) : k === "createPattern" ? () => ({ setTransform() {} }) : () => {},
    set: (t, k: string, v) => { t[k] = v; return true; },
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
  Object.assign(window, { innerWidth: 1400, innerHeight: 900 });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const make = () => {
  const cv = document.createElement("canvas");
  const n = createNeko(cv, { transparent: true, world: true, scale: 0.8 }) as Engine;
  n.setGround(800); n.step(240); n.draw();
  put.mockClear(); get.mockClear(); // 털 무늬를 만들 때의 읽기·쓰기는 센 것이 아니다
  return { cv, n };
};

describe("도트 렌더 스위치", () => {
  test("꺼져 있으면 도트 처리를 안 한다 — 읽기·쓰기 0, 화면 캔버스는 CSS 크기 × DPR 그대로", () => {
    const { cv, n } = make();
    n.draw(); n.draw();
    expect(get).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();
    expect(cv.width).toBe(n.region.w); // jsdom DPR 1
    expect(cv.style.imageRendering).toBe("");
  });

  test("켜면 버퍼가 도트 한 칸 = 한 픽셀로 줄고 CSS 가 정수배로 키운다, 그릴 때마다 도트 처리한다", () => {
    const { cv, n } = make();
    const w0 = cv.width;
    n.setPixel({ dot: 0 }); // 한 칸 2 CSS px
    const { w, h } = n.region;
    expect(w % 2).toBe(0); // 영역이 칸의 정수배
    expect(cv.width).toBe(w0); // 화면 캔버스는 기기 해상도 그대로(빛 층이 매끈하다) — 도트 그림은 낮은 해상도에 놓여 정수배로 키워 얹힌다
    expect(cv.style.imageRendering).toBe("");
    put.mockClear();
    n.draw(); n.draw();
    expect(put).toHaveBeenCalledTimes(2); // 도트 그림(low)에 놓는다
    expect(get).toHaveBeenLastCalledWith(0, 0, w / 2, h / 2); // 칸 수: 도트 한 칸 = 한 픽셀
  });

  test("크기 단계: 작게 2 · 보통 2.5→기기 픽셀 정수배(1배에선 3) · 크게 3 CSS px", () => {
    const { cv, n } = make();
    for (const [level, css] of [[0, 2], [1, 3], [2, 3]] as const) {
      n.setPixel({ dot: level });
      n.draw();
      expect(get.mock.calls[get.mock.calls.length - 1][2] * css).toBe(n.region.w);
    }
  });

  test("끄면 예전 크기·CSS 로 돌아오고 다시 처리하지 않는다", () => {
    const { cv, n } = make();
    const w0 = cv.width;
    n.setPixel({ dot: 1, snap: true });
    n.setPixel(null);
    expect(cv.width).toBe(w0);
    expect(cv.style.imageRendering).toBe("");
    put.mockClear();
    n.draw();
    expect(put).not.toHaveBeenCalled();
  });

  test("꺼진 채 또 끄는 건 아무 일도 안 한다", () => {
    const { cv, n } = make();
    const w0 = cv.width;
    n.setPixel(null);
    expect(cv.width).toBe(w0);
  });

  test("켜진 동안 120프레임마다 프레임당 비용을 알린다(개발자 칸이 보여 준다)", () => {
    const { n } = make();
    const got: { draw: number; pass: number; w: number; h: number }[] = [];
    n.on("pixelCost", (c) => got.push(c));
    n.setPixel({ dot: 1 });
    for (let i = 0; i < 60; i++) n.draw();
    expect(got).toHaveLength(0);
    for (let i = 0; i < 120; i++) n.draw();
    expect(got).toHaveLength(1);
    expect(got[0].w).toBeGreaterThan(0);
    expect(got[0].pass).toBeGreaterThanOrEqual(0);
  });

  test("격자 맞춤: 고양이 자리가 도트 칸 경계에 오도록 그림을 반 칸 안쪽으로 옮겨 그린다(꺼 두면 그대로)", () => {
    const { n } = make();
    // 고양이를 칸 한가운데 걸리는 자리로: 한 칸 = 그림 0.5 CSS px⁻¹
    const where = (snap: boolean) => {
      n.setPixel({ dot: 0, snap });
      n.shiftWorld(0.37 - (n.cat.x * 0.5 % 1) * 2, 0); // 칸의 몇 분의 몇에 걸리게
      xf.mockClear();
      n.draw();
      const base = xf.mock.calls.filter((c) => c[0] === 0.5 && c[1] === 0 && c[2] === 0 && c[3] === 0.5).pop()!; // 마지막 기본 변환
      return (((n.cat.x * 0.5 + base[4]) % 1) + 1) % 1; // 고양이 자리가 도트 칸 안 어디쯤인가(0 = 경계)
    };
    const off = where(false), on = where(true);
    expect(Math.min(off, 1 - off)).toBeGreaterThan(0.05);
    expect(Math.min(on, 1 - on)).toBeLessThan(1e-6);
  });
});
