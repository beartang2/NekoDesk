// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createNeko, type NekoController } from "./neko-engine";
import { validateShape } from "./gift-shape";

/**
 * 도트 렌더를 엔진의 벽 층(벽 선물 = 액자)도 타게 한 것(사용자 지시 2026-12-17): 고양이 캔버스와 같은 칸 격자·같은 길(createDot)로,
 * 그림이 바뀔 때만 다시 도트로 바꾼다(프레임마다 getImageData 금지). 끄면 예전 길 그대로. 선명(sharp)은 버퍼가 2배, 영역 자리는 칸 단위
 */
type Engine = NekoController & { step(n: number): void; draw(): void };
const W = 330, H = 230;

const put = new Map<HTMLCanvasElement, ReturnType<typeof vi.fn>>(), get = new Map<HTMLCanvasElement, ReturnType<typeof vi.fn>>(), clear = new Map<HTMLCanvasElement, ReturnType<typeof vi.fn>>();
const ctxs = new Map<HTMLCanvasElement, unknown>();
function ctxFor(cv: HTMLCanvasElement) {
  let c = ctxs.get(cv);
  if (!c) {
    const p = vi.fn(), g = vi.fn((_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(4 * w * h).fill(255) })), cl = vi.fn();
    put.set(cv, p); get.set(cv, g); clear.set(cv, cl);
    c = new Proxy({ putImageData: p, getImageData: g, clearRect: cl } as Record<string, unknown>, {
      get: (t, k: string) => k in t ? t[k]
        : k === "createImageData" ? (w: number, h: number) => ({ data: new Uint8ClampedArray(4 * w * h).fill(255) })
        : /Gradient$/.test(k) ? () => ({ addColorStop() {} })
        : k === "measureText" ? () => ({ width: 10 }) : k === "createPattern" ? () => ({ setTransform() {} }) : () => {},
      set: (t, k: string, v) => { t[k] = v; return true; },
    });
    ctxs.set(cv, c);
  }
  return c;
}
// createDot 의 버퍼 캔버스는 문서 밖에서 만들어진다 — 어느 화면 캔버스의 버퍼인지는 크기·쓰임으로 가리지 않고, 화면 캔버스의 put 만 센다
beforeEach(() => {
  ctxs.clear(); put.clear(); get.clear(); clear.clear();
  vi.spyOn(performance, "now").mockReturnValue(1000);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("Path2D", class { constructor() { return new Proxy(this, { get: () => () => {} }); } });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) { return ctxFor(this) as never; });
  vi.spyOn(HTMLCanvasElement.prototype, "getBoundingClientRect").mockReturnValue({ width: W, height: H, left: 0, top: 0, right: W, bottom: H, x: 0, y: 0, toJSON() {} } as DOMRect);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const frame = (u = 0.6) => ({ id: "f1", shape: validateShape({ v: 1, parts: [{ t: "rrect", x: 0, y: -12, w: 24, h: 24, rad: 1, rot: 0, c: "brown" }, { t: "rrect", x: 0, y: -12, w: 18, h: 18, rad: 0.5, rot: 0, c: "white" }] }), surface: "wall", u, v: 0.45, size: 1, scale: 1, at: "sidebar", frame: true });
function make() {
  const cv = document.createElement("canvas"), wall = document.createElement("canvas");
  const n = createNeko(cv, { transparent: true, scaleMode: "height" }) as Engine;
  n.pause(); n.setWallCanvas(wall); n.setDecor([frame()] as never); n.step(300); n.draw(); // 300 스텝(2.5초): 놓을 때의 뿅이 다 끝난 뒤
  put.get(cv)?.mockClear(); put.get(wall)?.mockClear();
  return { cv, wall, n };
}
const puts = (cv: HTMLCanvasElement) => put.get(cv)?.mock.calls.length ?? 0;

describe("엔진 벽 층의 도트 길", () => {
  test("꺼져 있으면 예전 길 그대로: 벽 캔버스에 읽기·쓰기(도트 처리)가 없고 CSS 는 그대로", () => {
    const { cv, wall, n } = make();
    n.draw(); n.draw();
    expect(puts(wall)).toBe(0); expect(get.get(wall)?.mock.calls.length ?? 0).toBe(0);
    expect(wall.style.imageRendering).toBe(""); expect(cv.style.imageRendering).toBe("");
  });

  test("켜면 벽 캔버스도 고양이 캔버스와 같은 칸 수·pixelated 로, 처음 한 번 도트로 바꿔 내보낸다", () => {
    const { cv, wall, n } = make();
    n.setPixel({ dot: 1 });
    n.draw();
    expect(wall.style.imageRendering).toBe("pixelated");
    expect([wall.width, wall.height]).toEqual([Math.round(W / 3), Math.round(H / 3)]); // 고양이 도트 그림과 같은 칸 수·같은 격자(jsdom DPR 1: 보통(2.5)은 기기 픽셀 정수배 3)
    expect([cv.width, cv.height]).toEqual([W, H]); // 화면 캔버스는 기기 해상도
    expect(puts(wall)).toBe(1);
  });

  test("그림이 안 바뀌면 다시 안 읽는다(프레임마다 getImageData 금지) — 놓인 자리가 바뀌면 그때만 다시", () => {
    const { wall, n } = make();
    n.setPixel({ dot: 1 }); n.draw();
    const p0 = puts(wall);
    for (let i = 0; i < 30; i++) { n.step(1); n.draw(); }
    expect(puts(wall)).toBe(p0);
    n.setDecor([frame(0.8)] as never); n.draw();
    expect(puts(wall)).toBe(p0 + 1);
    n.draw(); n.draw();
    expect(puts(wall)).toBe(p0 + 1);
  });

  test("벽 선물이 없으면 빈 그림을 한 번 내보내고(지움) 그 뒤엔 일을 안 한다", () => {
    const { wall, n } = make();
    n.setPixel({ dot: 1 }); n.draw();
    n.setDecor([] as never); n.draw();
    const p = puts(wall);
    n.draw(); n.draw();
    expect(puts(wall)).toBe(p);
  });

  test("끄면 벽 층이 예전 길로 돌아간다: CSS 를 지우고, 다시 그린다(지우고 그리기) — 도트 처리는 더 없다", () => {
    const { wall, n } = make();
    n.setPixel({ dot: 1 }); n.draw();
    const p = puts(wall), c0 = clear.get(wall)!.mock.calls.length;
    n.setPixel(null); n.draw();
    expect(wall.style.imageRendering).toBe("");
    expect(puts(wall)).toBe(p);
    expect(clear.get(wall)!.mock.calls.length).toBeGreaterThan(c0);
  });

  test("옵션이 바뀌면 벽 층도 다시 만든다(선명으로 바꿔 2배 버퍼)", () => {
    const { wall, n } = make();
    n.setPixel({ dot: 1 }); n.draw();
    const p = puts(wall);
    n.setPixel({ dot: 1, sharp: true }); n.draw();
    expect(puts(wall)).toBe(p + 1);
  });
});

describe("선명(sharp) 엔진 길", () => {
  test("화면 캔버스는 칸 수 그대로, 버퍼는 2배로 읽는다", () => {
    const { cv, n } = make();
    const cells = [Math.round(W / 3), Math.round(H / 3)];
    n.setPixel({ dot: 1, sharp: true });
    expect([cv.width, cv.height]).toEqual([W, H]);
    for (const m of get.values()) m.mockClear();
    n.draw();
    // 화면 캔버스의 문맥이 아니라 버퍼의 문맥이 읽는다 — 읽기 크기는 2배(어느 문맥이든 화면 칸 수의 2배 읽기가 한 번 있다)
    const all = [...get.values()].flatMap((m) => m.mock.calls.map((c) => [c[2], c[3]]));
    expect(all.some(([w, h]) => w === cells[0] * 2 && h === cells[1] * 2)).toBe(true);
  });

  test("비용 알림에 엔진 밖 층의 프레임당 평균(layers)이 실린다", () => {
    const { n } = make();
    const costs: { layers: number }[] = [];
    n.on("pixelCost", (c) => costs.push(c));
    n.setPixel({ dot: 1 });
    for (let i = 0; i < 125; i++) n.draw();
    expect(costs.length).toBeGreaterThanOrEqual(1);
    expect(typeof costs[0].layers).toBe("number");
  });
});

describe("마당(WORLD) 엔진도 새 선택지를 그대로 받는다", () => {
  test("선명·색 보존·팔레트를 켜도 영역 자리가 도트 칸의 정수배다", () => {
    Object.assign(window, { innerWidth: 1400, innerHeight: 900 });
    const cv = document.createElement("canvas");
    const n = createNeko(cv, { transparent: true, world: true, scale: 0.8 }) as Engine;
    n.pause(); n.setGround(800); n.step(240);
    n.setPixel({ dot: 0, sharp: true, keep: true, pal: true });
    n.draw();
    const m = /translate\(([-0-9.]+)px, *([-0-9.]+)px\)/.exec(cv.style.transform)!;
    expect(Number(m[1]) % 2).toBe(0); expect(Number(m[2]) % 2).toBe(0);
    expect(cv.width).toBe(n.region.w); // 화면 캔버스는 기기 해상도(jsdom DPR 1)
  });
});
