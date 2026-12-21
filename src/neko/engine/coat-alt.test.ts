// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createNeko, type NekoAppearance } from "./neko-engine";
import { altBody, coatColors } from "./coat-colors";
// @ts-expect-error 엔진 안쪽 값(타입 없음)
import { COATS, customCoat } from "./coat-colors.js";

/**
 * 삼색의 다른 한 색(사용자 2026-12-15 — 고를 수 있게): 자동은 지금 규칙 그대로, 고르면 그 색. 엔진이 굽는 털 그림과 네코가 제 모습을
 * 그릴 때 보는 색값(coatColors)이 같은 색을 쓴다
 */
const base: NekoAppearance = { coat: "cheese", color: "#c8a27a", patterns: ["calico"], seed: 7, eye: "yellow", fur: "short", ear: "pointy", tail: "long", build: "normal", legs: "normal", soft: 0.6 };

describe("색값(coatColors)의 다른 한 색", () => {
  it("자동·없음·모르는 값은 지금 규칙: 털 색마다 정한 짝, 직접 고른 털은 밝으면 까망·어두우면 치즈", () => {
    for (const coat of ["black", "cheese", "gray", "cream", "white"] as const) {
      const want = COATS[COATS[coat].alt].body;
      for (const alt of ["auto", undefined, "rainbow"]) expect(coatColors({ ...base, coat, alt: alt as NekoAppearance["alt"] }).alt?.body).toBe(want);
    }
    expect(coatColors({ ...base, coat: "custom", color: "#f0e0d0" }).alt?.body).toBe(COATS.black.body);
    expect(coatColors({ ...base, coat: "custom", color: "#202020" }).alt?.body).toBe(COATS.cheese.body);
  });

  it("고른 기본 털·직접 고른 색을 따른다(직접 고른 색도 줄무늬·포인트 변형을 만든다)", () => {
    expect(coatColors({ ...base, alt: "gray" }).alt?.body).toBe(COATS.gray.body);
    expect(coatColors({ ...base, alt: "custom", altColor: "#3366cc" }).alt?.body).toBe("#3366cc");
    const c = customCoat("#3366cc");
    expect(coatColors({ ...base, alt: "custom", altColor: "#3366cc", patterns: ["calico", "tabby"] }).alt).toEqual({ body: c.tabby[0], stripe: c.tabby[1] });
    expect(coatColors({ ...base, alt: "custom", altColor: "#3366cc", patterns: ["calico", "point"] }).alt).toEqual({ body: c.point.body, tip: c.point.pt });
    expect(altBody({ ...base, alt: "white" })).toBe(COATS.white.body);
    expect(coatColors({ ...base, patterns: [], alt: "gray" }).alt).toBeUndefined(); // 삼색이 아니면 없다
  });
});

describe("엔진이 굽는 털 그림", () => {
  /** putImageData 로 구운 픽셀들(털 그림)을 모은다 */
  let baked: Uint8ClampedArray[] = [];
  beforeEach(() => {
    baked = [];
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    vi.stubGlobal("requestAnimationFrame", () => 1);
    vi.stubGlobal("Path2D", class { constructor() { return new Proxy(this, { get: () => () => {} }); } });
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (t, k: string) => k in t ? t[k]
        : k === "putImageData" ? (img: { data: Uint8ClampedArray }) => void baked.push(img.data)
        : /ImageData$/.test(k) ? (...n: number[]) => ({ data: new Uint8ClampedArray(4 * n.slice(-2).reduce((a, b) => a * Math.max(1, b), 1)).fill(255) })
        : /Gradient$/.test(k) ? () => ({ addColorStop() {} })
        : k === "measureText" ? () => ({ width: 10 }) : k === "createPattern" ? () => ({ setTransform() {} })
        : k === "getTransform" ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 })
        : () => {},
      set: (t, k: string, v) => { t[k] = v; return true; },
    });
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  /** 구운 그림에 이 색(#rrggbb) 그대로인 픽셀이 있나 */
  const has = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    return baked.some((d) => { for (let k = 0; k < d.length; k += 4) if (d[k] === r && d[k + 1] === g && d[k + 2] === b) return true; return false; });
  };
  const engine = (a: NekoAppearance) => {
    const cv = document.createElement("canvas");
    cv.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: 640, bottom: 320, width: 640, height: 320, toJSON() {} });
    return createNeko(cv, { wander: false, appearance: a });
  };

  it("자동은 지금과 같은 색(치즈 삼색 = 까망 얼룩), 고르면 coatColors 와 같은 색으로 다시 굽는다", () => {
    const n = engine(base);
    expect(has(coatColors(base).alt!.body)).toBe(true);
    expect(coatColors(base).alt!.body).toBe(COATS.black.body);

    for (const pick of [{ alt: "gray" }, { alt: "custom", altColor: "#3366cc" }] as Partial<NekoAppearance>[]) {
      baked = [];
      n.setAppearance({ ...base, ...pick });
      const want = coatColors({ ...base, ...pick }).alt!.body;
      expect(has(want)).toBe(true);
      expect(has(COATS.black.body)).toBe(false); // 예전 짝 색은 없다
    }
    n.destroy();
  });
});
