// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createNeko, type NekoAppearance, type NekoController } from "./neko-engine";

/** 얼굴·자세 다듬기(사용자 승인 2026-12-22): 바닥 밑으로 안 내려가는 다리·털, 어두운 얼굴의 수염, 시큰둥한 눈 */
type Engine = NekoController & {
  step(n: number): void; draw(): void; readonly S: number; readonly floorY: number;
  readonly cat: { legs: object[]; petSulk: number; lidCross: { x: number }; coatTex: { whiskDark: number[] } };
  debug: { legSamples(L: object): number[][]; tailSamples(): number[][] };
};
const base: NekoAppearance = { coat: "black", color: "#c8a27a", patterns: [], seed: 1, eye: "yellow", fur: "short", ear: "pointy", tail: "long", build: "normal", legs: "normal", soft: 0.6 };
let low = -Infinity; // 경로에 넣은 점 가운데 가장 아래
beforeEach(() => {
  vi.spyOn(Math, "random").mockReturnValue(0.5);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("Path2D", class {
    addPath() {} closePath() {} ellipse() {} rect() {} bezierCurveTo() {} roundRect() {}
    moveTo(_x: number, y: number) { low = Math.max(low, y); }
    lineTo(_x: number, y: number) { low = Math.max(low, y); }
    quadraticCurveTo(_a: number, b: number, _x: number, y: number) { low = Math.max(low, b, y); }
    arc(_x: number, y: number, r: number) { low = Math.max(low, y + r); }
  });
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (t, k: string) => k in t ? t[k]
      : /ImageData$/.test(k) ? (...n: number[]) => ({ data: new Uint8ClampedArray(4 * n.slice(-2).reduce((a, b) => a * Math.max(1, b), 1)) })
      : /Gradient$/.test(k) ? () => ({ addColorStop() {} })
      : k === "measureText" ? () => ({ width: 10 }) : k === "getTransform" ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) : () => {},
    set: (t, k: string, v) => { t[k] = v; return true; },
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function engine(a: Partial<NekoAppearance> = {}) {
  const cv = document.createElement("canvas");
  cv.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: 700, bottom: 500, width: 700, height: 500, toJSON() {} });
  const n = createNeko(cv, { wander: false, appearance: { ...base, ...a } }) as Engine;
  n.pause(); n.step(60);
  return n;
}

it("앉기·식빵·엎드리기: 다리·꼬리·털이 바닥 밑 6px(거실·방 무대의 끝) 안에 있다 — 캔버스 끝에서 일자로 안 잘린다", () => {
  for (const look of [{}, { fur: "long", tail: "fluffy" }, { fur: "medium" }, { build: "chubby" }] as Partial<NekoAppearance>[]) for (const pose of ["sit", "loaf", "lie"] as const) {
    const n = engine({ coat: "gray", ...look }); // 까만 고양이는 몸 안쪽으로 오려 내는 그늘 경로까지 세게 된다
    n.setPose(pose); n.step(400);
    const lim = n.floorY + 1.5 * n.S + 0.01;
    for (const L of n.cat.legs) for (const [, y, r] of n.debug.legSamples(L)) expect(y + r).toBeLessThanOrEqual(lim);
    for (const [, y, r] of n.debug.tailSamples()) expect(y + r).toBeLessThanOrEqual(lim);
    low = -Infinity; n.draw();
    expect(low, `${JSON.stringify(look)} ${pose}`).toBeLessThanOrEqual(n.floorY + 6);
  }
});

it("수염: 어두운 얼굴만 밝은 회색으로 덧칠한다 — 다른 털 색은 그대로", () => {
  const dark = (a: Partial<NekoAppearance>) => engine(a).cat.coatTex.whiskDark;
  for (const d of dark({})) expect(d).toBeGreaterThan(0.95);
  for (const coat of ["cream", "cheese", "gray"] as const) expect(dark({ coat })).toEqual([0, 0]);
});

it("시큰둥한 곧은 눈꺼풀은 짜증 낼 때만 — 식빵의 반쯤 감은 눈은 둥글다", () => {
  const n = engine();
  n.setPose("loaf"); n.step(300);
  expect(n.cat.lidCross.x).toBeLessThan(0.01);
  n.cat.petSulk = 5; n.step(120);
  expect(n.cat.lidCross.x).toBeGreaterThan(0.9);
});
