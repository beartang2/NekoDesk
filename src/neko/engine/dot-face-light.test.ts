// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createNeko, type NekoController } from "./neko-engine";

// createDot 에 걸린 옵션(zonesFn 등)을 엿본다 — 엔진은 그대로 그대로 돌고 set 만 지나가며 본다
const dotSets: Record<string, unknown>[] = [];
vi.mock("./pixel-render.js", async (orig) => {
  const m = await orig<typeof import("./pixel-render.js")>();
  return { ...m, createDot: (...a: Parameters<typeof m.createDot>) => { const d = m.createDot(...a); const set = d.set; d.set = (o) => { dotSets.push(o as never); set(o); }; return d; } };
});
import { validateShape } from "./gift-shape";

/**
 * 도트 렌더의 후속 수정(사용자 피드백 2026-12-17): 눈 하이라이트(생기용 흰 점)를 한 칸으로 지킨다 · 번지는 빛(발광·가장자리 그림자)은 도트로 안 바꾸고
 * 화면 캔버스(빛 층)에 매끈하게 — 도트 그림은 그 위에 정수배로 얹힌다. 꺼져 있으면 모두 예전 길 그대로
 */
type Engine = NekoController & { step(n: number): void; draw(): void };
const W = 330, H = 230;
type Rect = [number, number, number, number, string];
let tsc = 1; // 목 문맥 getTransform 의 배율(1 = 화면 px 그대로, 1/4 = 4px 도트 칸 단위)
const rects = new Map<HTMLCanvasElement, Rect[]>(), grads = new Map<HTMLCanvasElement, ReturnType<typeof vi.fn>>(), ctxs = new Map<HTMLCanvasElement, unknown>();
function ctxFor(cv: HTMLCanvasElement) {
  let c = ctxs.get(cv);
  if (!c) {
    let last = 0;
    const list: Rect[] = [], rg = vi.fn(() => ({ addColorStop() {} })), st = { fillStyle: "" } as Record<string, unknown>;
    rects.set(cv, list); grads.set(cv, rg);
    const base: Record<string, unknown> = {
      fillRect: (x: number, y: number, w: number, h: number) => { list.push([x, y, w, h, String(st.fillStyle)]); },
      createRadialGradient: rg, getTransform: () => ({ a: tsc, b: 0, c: 0, d: tsc, e: 0, f: 0 }),
      getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(4 * w * h).fill(255) }),
      putImageData: () => {}, drawImage: () => {},
      arc: (_x: number, _y: number, r: number) => { last = r; },
      fill: () => { if (String(st.fillStyle) === "#141216") (pupils.get(cv) ?? pupils.set(cv, []).get(cv)!).push(last); },
    };
    c = new Proxy(base, {
      get: (t, k: string) => k in t ? t[k] : k === "fillStyle" ? st.fillStyle : k === "createImageData" ? (w: number, h: number) => ({ data: new Uint8ClampedArray(4 * w * h).fill(255) })
        : /Gradient$/.test(k) ? () => ({ addColorStop() {} }) : k === "measureText" ? () => ({ width: 10 }) : k === "createPattern" ? () => ({ setTransform() {} }) : () => {},
      set: (t, k: string, v) => { if (k === "fillStyle") st.fillStyle = v; else t[k] = v; return true; },
    });
    ctxs.set(cv, c);
  }
  return c;
}
beforeEach(() => {
  rects.clear(); grads.clear(); ctxs.clear(); pupils.clear(); tsc = 1;
  vi.spyOn(performance, "now").mockReturnValue(1000);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("Path2D", class { constructor() { return new Proxy(this, { get: () => () => {} }); } });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) { return ctxFor(this) as never; });
  vi.spyOn(HTMLCanvasElement.prototype, "getBoundingClientRect").mockReturnValue({ width: W, height: H, left: 0, top: 0, right: W, bottom: H, x: 0, y: 0, toJSON() {} } as DOMRect);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const glow = (on: boolean) => ({ id: "g", shape: validateShape({ v: 1, parts: [{ t: "rrect", x: 0, y: -10, w: 16, h: 16, rad: 2, rot: 0, c: "yellow" }], ...(on ? { glow: "yellow" } : {}) }), surface: "floor", u: 0.7, v: 0.5, size: 1, scale: 1, at: "sidebar" });
function make(glowOn = false) {
  const cv = document.createElement("canvas");
  const n = createNeko(cv, { transparent: true, scaleMode: "height" }) as Engine;
  n.pause(); n.setDecor([glow(glowOn)] as never); n.step(300); n.draw();
  return { cv, n };
}
const pupils = new Map<HTMLCanvasElement, number[]>();
const bufferCtxs = (cv: HTMLCanvasElement) => [...grads.keys()].filter((k) => k !== cv);
const whiteCells = (cv: HTMLCanvasElement) => bufferCtxs(cv).flatMap((k) => rects.get(k)!).filter((r) => r[4] === "rgba(255,255,255,0.95)");

describe("눈 하이라이트(도트)", () => {
  test("도트 렌더가 꺼져 있으면 예전 원 그리기 — 한 칸 정사각형이 없다", () => {
    const { cv, n } = make();
    n.draw();
    expect(whiteCells(cv)).toHaveLength(0);
  });

  test("켜면 한 칸 크기(도트 한 칸 = 한 픽셀)의 흰 정사각형이 격자에 딱 맞게 — 눈마다 하나씩", () => {
    const { cv, n } = make();
    n.setPixel({ dot: 1 });
    for (const k of bufferCtxs(cv)) rects.get(k)!.length = 0;
    n.draw();
    const hl = whiteCells(cv);
    expect(hl.length).toBeGreaterThanOrEqual(2);
    for (const [x, y, w, h] of hl) { expect([w, h]).toEqual([1, 1]); expect(Number.isInteger(x) && Number.isInteger(y)).toBe(true); }
  });

  test("선명이어도 하이라이트는 한 칸(2×2 슈퍼샘플이 없다)", () => {
    const { cv, n } = make();
    n.setPixel({ dot: 1, sharp: true });
    for (const k of bufferCtxs(cv)) rects.get(k)!.length = 0;
    n.draw();
    const hl = whiteCells(cv);
    expect(hl.length).toBeGreaterThanOrEqual(2);
    for (const [, , w, h] of hl) expect([w, h]).toEqual([1, 1]);
  });
});

describe("빛 층(도트)", () => {
  test("발광 도형의 빛무리: 도트일 땐 화면 캔버스(빛 층)에 그리고 도트 버퍼에는 안 그린다. 꺼져 있으면 예전처럼 화면 캔버스에", () => {
    const off = make(false), offGlow = make(true);
    off.n.draw(); offGlow.n.draw();
    const d0 = grads.get(offGlow.cv)!.mock.calls.length - grads.get(off.cv)!.mock.calls.length; // 꺼짐: 빛무리 하나만큼 화면 캔버스 호출이 늘어난다
    expect(d0).toBeGreaterThan(0);

    for (const c of [rects, grads, ctxs]) c.clear();
    const a = make(false), b = make(true);
    a.n.setPixel({ dot: 1 }); b.n.setPixel({ dot: 1 });
    for (const m of grads.values()) m.mockClear();
    a.n.draw(); b.n.draw();
    const onScreen = grads.get(b.cv)!.mock.calls.length - grads.get(a.cv)!.mock.calls.length; // 도트: 빛무리는 화면 캔버스(빛 층)로
    expect(onScreen).toBeGreaterThan(0);
    const buf = (e: { cv: HTMLCanvasElement }) => bufferCtxs(e.cv).filter((k) => k !== a.cv && k !== b.cv && !(k === a.cv)).reduce((s, k) => s + grads.get(k)!.mock.calls.length, 0);
    expect(buf(b)).toBe(buf(a)); // 두 장면의 버퍼 그라데이션은 같다(빛무리가 버퍼에 안 그려졌다)
  });

  test("도트일 땐 가장자리 그림자(번짐)도 빛 층에 — 화면 캔버스에 shadowBlur 이 걸린다", () => {
    const { cv, n } = make();
    n.setPixel({ dot: 1 });
    const blurs: number[] = [];
    const ctx = ctxFor(cv) as Record<string, unknown>;
    let b = 0;
    Object.defineProperty(ctx, "shadowBlur", { set: (v: number) => { b = v; if (v) blurs.push(v); }, get: () => b, configurable: true });
    n.draw();
    expect(blurs.length).toBeGreaterThan(0);
  });
});

describe("선명이 눈을 건드리지 않게(눈 원)", () => {
  test("도트일 때 엔진은 두 눈의 원(중심·반지름)을 프레임마다 모아 두고 선명에 넘긴다 — 꺼져 있으면 모으지 않는다", () => {
    const { n } = make();
    dotSets.length = 0;
    n.setPixel({ dot: 1, sharp: true }); n.draw();
    const dev = dotSets.find((o) => typeof o.zonesFn === "function")!;
    expect(dev).toBeTruthy();
    const zones = (dev.zonesFn as () => number[][])();
    expect(zones).toHaveLength(2); // 눈마다 하나
    for (const [x, y, r] of zones) { expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true); expect(r).toBeGreaterThanOrEqual(2.5); } // 눈은 최소 5칸(반지름 2.5칸)
    n.draw(); expect((dev.zonesFn as () => number[][])()).toHaveLength(2); // 프레임마다 새로 — 쌓이지 않는다
    n.setPixel(null); dotSets.length = 0; n.draw();
    expect(dotSets).toHaveLength(0);
  });
});

describe("눈동자 최소 크기(도트)", () => {
  const pupilR = (cv: HTMLCanvasElement) => bufferCtxs(cv).flatMap((k) => pupils.get(k) ?? []).filter((r) => r > 0 && r < 30);

  test("꺼져 있으면 예전 크기(눈 반지름의 약 0.74배)", () => {
    const { cv, n } = make();
    n.draw();
    const r = [...(pupils.get(cv) ?? [])].filter((x) => x > 0 && x < 30);
    expect(r.length).toBeGreaterThanOrEqual(2);
  });

  test("도트 크기(작게·보통·크게) 모두에서 눈동자 반지름이 한 칸(CSS px) 이상 — 2×2칸 아래로 줄지 않는다", () => {
    for (const [level, css] of [[0, 2], [1, 3], [2, 4]] as const) { // 한 칸(CSS px): 2 · 3 · 4
      const { cv, n } = make();
      n.setPixel({ dot: level });
      for (const k of bufferCtxs(cv)) pupils.delete(k);
      n.draw();
      const r = pupilR(cv);
      expect(r.length).toBeGreaterThanOrEqual(2);
      for (const x of r) expect(x).toBeGreaterThanOrEqual(css - 1e-9);
    }
  });
  test("눈동자가 2×2칸 근처로 작으면(크게 4px) 격자에 딱 맞는 검은 2×2칸 정사각형 — 안티앨리어싱 원이 아니다", () => {
    tsc = 1 / 4; // 버퍼 한 칸 = 화면 4px: 눈동자 반지름 약 1칸
    const { cv, n } = make();
    (n as unknown as { setScale(s: number): void }).setScale(0.7); // 마당·방 기본 크기쯤
    n.setPixel({ dot: 2 });
    for (const k of bufferCtxs(cv)) { pupils.delete(k); rects.get(k)!.length = 0; }
    n.draw();
    expect(pupilR(cv)).toHaveLength(0); // 원(arc)으로 안 그린다
    const sq = bufferCtxs(cv).flatMap((k) => rects.get(k)!).filter((r) => r[4] === "#141216");
    expect(sq).toHaveLength(2); // 눈마다 하나
    for (const [x, y, w, h] of sq) { expect([w, h]).toEqual([2, 2]); expect(Number.isInteger(x) && Number.isInteger(y)).toBe(true); }
  });
});
