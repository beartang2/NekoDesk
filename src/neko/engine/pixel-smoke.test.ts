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


const ACTS = ["bubbles","draw","music","butterfly","snack","stretch","typing","reading","stamp","groom","knead","yarn","box","window","climb","think","wait","sleep","loaf"] as const;
const pupils = new Map<HTMLCanvasElement, number[]>();
/**
 * 픽셀 모드(docs/neko-pixel-mode.md) 연기 시험: 크기 셋 모두에서 켜고 활동 18개·탈것 여덟 가지·빛나는 선물을 돌리며 그려도
 * 예외가 없고(debug.pixel 이 켜져 있다고 답한다), 끄면 꺼진다. 숨은 캔버스·겹·찍기 길의 미정의 변수 같은 것을 잡는다(엔진은 JS 라 tsc 가 못 본다)
 */
describe("픽셀 모드 연기", { timeout: 30_000 }, () => { // 활동 18개·탈것 10가지를 세 크기로: 다른 시험과 같이 돌면 5초를 넘긴다
  for (const size of ["small", "normal", "large"] as const) {
    test(`픽셀 모드 ${size}: 활동을 돌리며 그려도 예외가 없다`, () => {
      vi.stubGlobal("ImageData", class { data: unknown; width: number; height: number; constructor(d: unknown, w: number, h: number) { this.data = d; this.width = w; this.height = h; } });
      const cv = document.createElement("canvas");
      const n = createNeko(cv, { transparent: true, scaleMode: "height" }) as Engine;
      n.pause();
      n.setDecor([{ id: "g", shape: validateShape({ v: 1, parts: [{ t: "rrect", x: 0, y: -10, w: 16, h: 16, rad: 2, rot: 0, c: "yellow" }], glow: "yellow" }), surface: "floor", x: 0.4 }] as never);
      n.setAppearance({ pixel: true, pixelSize: size } as never);
      n.step(120); n.draw();
      const dbg = (n as unknown as { debug: { pixel: () => unknown } }).debug;
      expect(dbg.pixel()).not.toBeNull();
      for (const a of ACTS) { n.act(a as never); n.step(90); n.draw(); n.step(30); n.draw(); }
      for (const ride of ["balloons", "chute", "jet", "bubble", "star", "swing", "boots", "wings", "magic", "plane"]) { // 탈것의 고양이 뒤 부분(풍선·낙하산 갓·먼 날개)도 도트 겹을 탄다
        const dev = n as unknown as { devFly: (k: string, w: string) => boolean }, ok = ["down", "up", "back"].some((w) => dev.devFly(ride, w));
        if (ok) for (let i = 0; i < 6; i++) { n.step(40); n.draw(); }
      }
      n.act(null as never); n.setAppearance({ pixel: false } as never); n.step(30); n.draw();
      expect((n as unknown as { debug: { pixel: () => unknown } }).debug.pixel()).toBeNull();
    });
    test(`픽셀 모드 ${size}: 비눗방울 막대의 고리 구멍이 메워지지 않고 테두리에 빙 둘러싸인다(사용자 2026-12-22)`, () => {
      vi.stubGlobal("ImageData", class { constructor(public data: unknown, public width: number, public height: number) {} });
      const cv = document.createElement("canvas"), n = createNeko(cv, { transparent: true, scaleMode: "height" }) as Engine;
      n.pause(); n.setAppearance({ pixel: true, pixelSize: size } as never);
      n.act("bubbles" as never); n.step(150); rects.get(cv)!.length = 0; n.draw();
      const all = rects.get(cv)!, hole = all.filter((r) => r[4] === "rgba(170,215,255,0.4)");
      expect(hole.length).toBeGreaterThan(0);
      const [, , w, h] = hole[0], key = (x: number, y: number) => `${Math.round(x)},${Math.round(y)}`, wand = new Set(all.filter((r) => r[3] === h).flatMap((r) => Array.from({ length: Math.round(r[2] / w) }, (_, i) => key(r[0] + i * w, r[1]))));
      for (const [x, y] of hole) for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) expect(wand.has(key(x + i * w, y + j * h))).toBe(true); // 구멍의 네 옆은 구멍이거나 고리다
    });
  }
});
