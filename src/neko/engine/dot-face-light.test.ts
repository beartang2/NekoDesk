// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createNeko, type NekoController } from "./neko-engine";

import { validateShape } from "./gift-shape";

/**
 * 도트 렌더의 후속 수정(사용자 피드백 2026-12-17): 눈 하이라이트(생기용 흰 점)를 한 칸으로 지킨다 · 번지는 빛(발광·가장자리 그림자)은 도트로 안 바꾸고
 * 화면 캔버스(빛 층)에 매끈하게 — 도트 그림은 그 위에 정수배로 얹힌다. 꺼져 있으면 모두 예전 길 그대로
 */
type Engine = NekoController & { step(n: number): void; draw(): void };
const W = 330, H = 230;
type Rect = [number, number, number, number, string];
let tsc = 1; // 목 문맥 getTransform 의 배율(1 = 화면 px 그대로, 1/4 = 4px 도트 칸 단위)
const translates = new Map<HTMLCanvasElement, number[][]>();
const rects = new Map<HTMLCanvasElement, Rect[]>(), grads = new Map<HTMLCanvasElement, ReturnType<typeof vi.fn>>(), ctxs = new Map<HTMLCanvasElement, unknown>();
function ctxFor(cv: HTMLCanvasElement) {
  let c = ctxs.get(cv);
  if (!c) {
    let last = 0;
    const list: Rect[] = [], rg = vi.fn(() => ({ addColorStop() {} })), st = { fillStyle: "" } as Record<string, unknown>;
    rects.set(cv, list); grads.set(cv, rg);
    const base: Record<string, unknown> = {
      fillRect: (x: number, y: number, w: number, h: number) => { list.push([x, y, w, h, String(st.fillStyle)]); },
      translate: (x: number, y: number) => { (translates.get(cv) ?? translates.set(cv, []).get(cv)!).push([x, y]); },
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
  rects.clear(); grads.clear(); ctxs.clear(); pupils.clear(); translates.clear(); tsc = 1;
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
    n.setPixel(true);
    for (const k of bufferCtxs(cv)) rects.get(k)!.length = 0;
    n.draw();
    const hl = whiteCells(cv);
    expect(hl.length).toBeGreaterThanOrEqual(2);
    for (const [x, y, w, h] of hl) { expect([w, h]).toEqual([1, 1]); expect(Number.isInteger(x) && Number.isInteger(y)).toBe(true); }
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

  test("도트(한 칸 3 CSS px)에서 눈동자 반지름이 한 칸 이상 — 2×2칸 아래로 줄지 않는다", () => {
    const { cv, n } = make();
    n.setPixel(true);
    for (const k of bufferCtxs(cv)) pupils.delete(k);
    n.draw();
    const r = pupilR(cv);
    expect(r.length).toBeGreaterThanOrEqual(2);
    for (const x of r) expect(x).toBeGreaterThanOrEqual(3 - 1e-9);
  });
  test("눈동자가 2×2칸 근처로 작으면(작은 고양이) 격자에 딱 맞는 검은 2×2칸 정사각형 — 안티앨리어싱 원이 아니다", () => {
    tsc = 1 / 3; // 버퍼 한 칸 = 화면 3px
    const { cv, n } = make();
    (n as unknown as { setScale(s: number): void }).setScale(0.5); // 기본(0.7~0.8)보다 작은 고양이: 눈동자 반지름 약 1칸
    n.setPixel(true);
    for (const k of bufferCtxs(cv)) { pupils.delete(k); rects.get(k)!.length = 0; }
    n.draw();
    expect(pupilR(cv)).toHaveLength(0); // 원(arc)으로 안 그린다
    const sq = bufferCtxs(cv).flatMap((k) => rects.get(k)!).filter((r) => r[4] === "#141216");
    expect(sq).toHaveLength(2); // 눈마다 하나
    for (const [x, y, w, h] of sq) { expect([w, h]).toEqual([2, 2]); expect(Number.isInteger(x) && Number.isInteger(y)).toBe(true); }
  });
});

describe("칸 고정(도트): 숨 쉴 때 몸에 붙은 것이 한 칸씩 옮겨 다니지 않는다", () => {
  /** 눈 한가운데로 옮기는 translate 들(머리 둘레 translate 는 모두 포함 — 어느 하나라도 칸 안에서 흔들리면 달라진다) */
  const tr = (cv: HTMLCanvasElement) => [cv, ...bufferCtxs(cv)].flatMap((k) => translates.get(k) ?? []);
  const drawAfter = (n: Engine, cv: HTMLCanvasElement, dx: number, dy: number, rot = 0) => {
    const c = (n as unknown as { cat: { head: { x: number; y: number }; headRot: number } }).cat;
    const hx = c.head.x, hy = c.head.y, hr = c.headRot;
    c.head.x += dx; c.head.y += dy; c.headRot += rot;
    for (const k of [cv, ...bufferCtxs(cv)]) translates.delete(k);
    n.draw();
    const out = tr(cv).map((p) => [...p]);
    c.head.x = hx; c.head.y = hy; c.headRot = hr;
    return out;
  };

  test("도트가 꺼져 있으면 머리가 조금만 움직여도 눈 자리가 따라 움직인다(예전 길 그대로)", () => {
    const { cv, n } = make(); n.setPixel(true); n.setPixel(false);
    const a = drawAfter(n, cv, 0, 0), b = drawAfter(n, cv, 0.4, 0.3);
    expect(a.length).toBeGreaterThan(0); expect(b).not.toEqual(a);
  });

  test("켜면 머리가 아주 조금(0.1칸·기울기 0.003) 움직여도 눈 자리·하이라이트·눈동자가 그대로", () => {
    const { cv, n } = make();
    n.setPixel(true); // 한 칸 3px
    const cell = 3;
    const base = drawAfter(n, cv, 0, 0); expect(base.length).toBeGreaterThan(0);
    for (const [dx, dy, rot] of [[0.1 * cell, 0, 0], [0, 0.1 * cell, 0], [-0.1 * cell, 0.1 * cell, 0], [-0.05, 0.05, 0.003], [0, 0, -0.003]] as const) expect(drawAfter(n, cv, dx, dy, rot)).toEqual(base);
  });

  test("숨 쉬듯 오가도(폭 0.4칸) 칸 문턱에서 왔다 갔다 하지 않는다 — 한 번도 안 바뀐다(히스테리시스)", () => {
    const { cv, n } = make();
    n.setPixel(true);
    const cell = 3; drawAfter(n, cv, 0, 0);
    let prev = JSON.stringify(drawAfter(n, cv, 0, 0)), changes = 0;
    for (let i = 0; i < 60; i++) {
      const w = Math.sin(i * 0.9) * 0.2 * cell; // 한 칸의 0.2배(폭 0.4칸 — 숨쉬기 머리 움직임쯤) 안에서 오르내림
      const cur = JSON.stringify(drawAfter(n, cv, w, w * 0.6, 0));
      if (cur !== prev) changes++;
      prev = cur;
    }
    expect(changes).toBe(0); // 폭 0.4칸 오르내림은 칸 문턱(히스테리시스 폭 0.5칸) 안 — 칸이 안 바뀐다
  });

  test("한 칸 넘게 움직이면 눈도 칸 단위로 따라간다(칸의 정수배만큼)", () => {
    const { cv, n } = make();
    n.setPixel(true);
    const base = drawAfter(n, cv, 0, 0), moved = drawAfter(n, cv, 2 * 3, 0);
    expect(moved).not.toEqual(base);
    const eyes = moved.map((p, i) => [p[0] - base[i][0], p[1] - base[i][1]]).filter((d) => d[0] !== 0 || d[1] !== 0);
    expect(eyes.length).toBeGreaterThan(0);
    for (const [dx] of eyes) expect(Math.abs(dx) % 3).toBeCloseTo(0, 5); // 한 칸(3px)의 정수배
  });
});
