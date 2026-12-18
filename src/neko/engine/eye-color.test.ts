// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createNeko, type NekoAppearance, type NekoController } from "./neko-engine";
import { coatColors, eyeOf } from "./coat-colors.js";

/** 기본 넷의 홍채색(coat-colors EYES 와 같다 — 값이 바뀌면 이 시험도 같이) */
const EYES = { yellow: { c: "#f2cd3a" }, white: { c: "#f4f0e8" }, green: { c: "#c1dc62" }, blue: { c: "#8ec5ec" } } as const;

/**
 * 눈 색: 기본 넷 + 직접 고르기(사용자 지시 2026-12-18). 털 색 custom 과 같은 구조 — eye 가 "custom" 이면 eyeColor(#rrggbb)를 홍채색으로,
 * 망가진 색·모르는 값은 노랑. 엔진은 홍채색을 cat.eye.c 로만 읽는다(도트 렌더가 같은 값을 쓴다). 아주 어두운 눈 색은 테두리를 밝게 돌려 검은 털에서도 윤곽이 남는다
 */
type Engine = NekoController & { step(n: number): void; draw(): void; readonly cat: { eye: { c: string } } };
const base: NekoAppearance = { coat: "black", color: "#c8a27a", patterns: [], seed: 1, eye: "yellow", fur: "short", ear: "pointy", tail: "long", build: "normal", legs: "normal", soft: 0.6 };

let strokes: string[] = [];
beforeEach(() => {
  strokes = [];
  vi.spyOn(Math, "random").mockReturnValue(0.5);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("Path2D", class { constructor() { return new Proxy(this, { get: () => () => {} }); } });
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (t, k: string) => k in t ? t[k]
      : /ImageData$/.test(k) ? (...n: number[]) => ({ data: new Uint8ClampedArray(4 * n.slice(-2).reduce((a, b) => a * Math.max(1, b), 1)).fill(255) })
      : /Gradient$/.test(k) ? () => ({ addColorStop() {} })
      : k === "measureText" ? () => ({ width: 10 }) : k === "createPattern" ? () => ({ setTransform() {} })
      : k === "getTransform" ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) : () => {},
    set: (t, k: string, v) => { t[k] = v; if (k === "strokeStyle" && typeof v === "string") strokes.push(v); return true; },
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function engine(a: Partial<NekoAppearance>) {
  const cv = document.createElement("canvas");
  cv.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: 640, bottom: 320, width: 640, height: 320, toJSON() {} });
  const n = createNeko(cv, { wander: false, appearance: { ...base, ...a } }) as Engine;
  n.pause(); n.step(60);
  return n;
}

describe("눈 색 읽기(eyeOf)", () => {
  it("기본 넷은 그대로, 모르는 값은 노랑", () => {
    for (const k of ["yellow", "white", "green", "blue"] as const) expect(eyeOf({ eye: k }).c).toBe(EYES[k].c);
    expect(eyeOf({ eye: "red" as never }).c).toBe(EYES.yellow.c);
    expect(eyeOf({} as never).c).toBe(EYES.yellow.c);
  });

  it("custom: #rrggbb 만 받는다(대소문자 무시) — 망가진 색은 노랑, 기본 넷일 땐 eyeColor 를 안 본다", () => {
    expect(eyeOf({ eye: "custom", eyeColor: "#A1B2C3" }).c).toBe("#a1b2c3");
    for (const bad of ["red", "#12345", "#12345g", "123456", "", undefined]) expect(eyeOf({ eye: "custom", eyeColor: bad }).c).toBe(EYES.yellow.c);
    expect(eyeOf({ eye: "blue", eyeColor: "#a1b2c3" }).c).toBe(EYES.blue.c);
  });

  it("coatColors 의 눈 색도 같은 값(글로 쓴 모습·자기 그림이 읽는다)", () => {
    expect(coatColors({ ...base, eye: "custom", eyeColor: "#336699" }).eye).toBe("#336699");
    expect(coatColors({ ...base, eye: "green" }).eye).toBe(EYES.green.c);
    expect(coatColors({ ...base, eye: "custom", eyeColor: "nope" }).eye).toBe(EYES.yellow.c);
  });
});

describe("엔진 홍채색", () => {
  it("기본은 노랑, 프리셋 ↔ 직접 고른 색을 오가면 그때그때 바뀐다", () => {
    const n = engine({});
    expect(n.cat.eye.c).toBe(EYES.yellow.c);
    n.setAppearance({ eye: "custom", eyeColor: "#7a3fb5" });
    expect(n.cat.eye.c).toBe("#7a3fb5");
    n.setAppearance({ eyeColor: "#112233" }); // 직접 고른 색만 바꿔도
    expect(n.cat.eye.c).toBe("#112233");
    n.setAppearance({ eye: "blue" });
    expect(n.cat.eye.c).toBe(EYES.blue.c);
    n.setAppearance({ eye: "custom" }); // 직접 고른 색이 아직 남아 있다
    expect(n.cat.eye.c).toBe("#112233");
    n.setAppearance({ eye: "custom", eyeColor: "oops" });
    expect(n.cat.eye.c).toBe(EYES.yellow.c);
  });

  it("처음부터 직접 고른 색으로 서도 그 색(저장된 외형·창 사이 동기화로 들어오는 값)", () => {
    expect(engine({ eye: "custom", eyeColor: "#2a9d8f" }).cat.eye.c).toBe("#2a9d8f");
    expect(engine({ eye: "custom", eyeColor: "#2a9d8f" }).getAppearance()).toMatchObject({ eye: "custom", eyeColor: "#2a9d8f" });
  });
});

describe("아주 어두운 눈 색", () => {
  /** 이번 프레임들에서 이 색상(hue)으로 칠한 테두리 색의 명도(%) 가운데 가장 밝은 것 */
  const rimLightness = (n: Engine, hue: number) => {
    strokes = [];
    for (let i = 0; i < 6; i++) { n.step(20); n.draw(); }
    const ls = strokes.map((s) => s.match(new RegExp(`^hsl\\(${hue}, \\d+%, (\\d+)%\\)$`))).filter((m): m is RegExpMatchArray => !!m).map((m) => +m[1]);
    return ls.length ? Math.max(...ls) : -1;
  };

  it("테두리를 어둡게 더 낮추지 않고 밝게 돌려 검은 털에서도 눈 윤곽이 남는다(색은 그대로)", () => {
    const n = engine({ coat: "black", eye: "custom", eyeColor: "#10101c" });
    expect(n.cat.eye.c).toBe("#10101c"); // 고른 색을 건드리지 않는다
    expect(rimLightness(n, 240)).toBeGreaterThanOrEqual(25); // 명도 4% 짜리 눈의 테두리 — 예전 규칙이면 3%
  });

  it("밝은 눈 색은 예전 그대로 명도만 낮춘다(기본 넷도 같다)", () => {
    const n = engine({ coat: "black", eye: "custom", eyeColor: "#7fb2e6" }); // 명도 약 70%
    const L = rimLightness(n, 210);
    expect(L).toBeGreaterThan(40);
    expect(L).toBeLessThan(60); // 70% × 0.78 ≈ 55 — 어두운 눈 보정이 안 걸린다
    const y = engine({ coat: "black", eye: "yellow" });
    const ly = rimLightness(y, 48);
    expect(ly).toBeGreaterThan(40);
    expect(ly).toBeLessThan(50); // 58% × 0.78 ≈ 46
  });
});
