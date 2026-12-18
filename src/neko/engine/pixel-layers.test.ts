// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createNeko, type NekoController } from "./neko-engine";
import { drawShape, primeShapeImage, validateShape } from "./gift-shape";

/**
 * 도트 렌더를 엔진의 벽 층(벽 선물 = 액자)도 타게 한 것(사용자 지시 2026-12-17): 고양이 캔버스와 같은 칸 격자·같은 길(createDot)로,
 * 그림이 바뀔 때만 다시 도트로 바꾼다(프레임마다 getImageData 금지). 끄면 예전 길 그대로. 선명(sharp)은 버퍼가 2배, 영역 자리는 칸 단위
 */
type Engine = NekoController & { step(n: number): void; draw(): void };
const W = 330, H = 230;

const put = new Map<HTMLCanvasElement, ReturnType<typeof vi.fn>>(), get = new Map<HTMLCanvasElement, ReturnType<typeof vi.fn>>(), clear = new Map<HTMLCanvasElement, ReturnType<typeof vi.fn>>();
const ctxs = new Map<HTMLCanvasElement, unknown>(), draws = new Map<HTMLCanvasElement, ReturnType<typeof vi.fn>>(); // draws: drawImage 호출(blit 한 번 = 도트 그림 한 번)
function ctxFor(cv: HTMLCanvasElement) {
  let c = ctxs.get(cv);
  if (!c) {
    const dr = vi.fn(), p = vi.fn(), g = vi.fn((_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(4 * w * h).fill(255) })), cl = vi.fn();
    put.set(cv, p); get.set(cv, g); clear.set(cv, cl); draws.set(cv, dr);
    // 변환 행렬만 흉내 낸다(save·restore·translate·scale·rotate·setTransform·transform·getTransform) — 그림이 놓이는 칸 자리를 시험하려고
    let m = [1, 0, 0, 1, 0, 0]; const st: number[][] = [];
    const mul = (a: number[], b: number[]) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
    const mat = {
      save: () => { st.push([...m]); }, restore: () => { m = st.pop() ?? m; },
      setTransform: (...a: number[]) => { m = a.length === 1 ? [(a[0] as unknown as DOMMatrix).a, (a[0] as unknown as DOMMatrix).b, (a[0] as unknown as DOMMatrix).c, (a[0] as unknown as DOMMatrix).d, (a[0] as unknown as DOMMatrix).e, (a[0] as unknown as DOMMatrix).f] : a; },
      translate: (x: number, y: number) => { m = mul(m, [1, 0, 0, 1, x, y]); }, scale: (x: number, y: number) => { m = mul(m, [x, 0, 0, y, 0, 0]); },
      rotate: (r: number) => { m = mul(m, [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]); }, transform: (...a: number[]) => { m = mul(m, a); },
      getTransform: () => ({ a: m[0], b: m[1], c: m[2], d: m[3], e: m[4], f: m[5] }),
    };
    c = new Proxy({ putImageData: p, getImageData: g, clearRect: cl, drawImage: dr, ...mat } as Record<string, unknown>, {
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
  ctxs.clear(); put.clear(); get.clear(); clear.clear(); draws.clear();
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
  put.get(cv)?.mockClear(); put.get(wall)?.mockClear(); draws.get(wall)?.mockClear();
  return { cv, wall, n };
}
/** 벽 층이 도트 그림을 내보낸 횟수 — 벽 층은 기기 해상도 캔버스에 도트 그림(low)을 한 번 얹는다(drawImage) */
const puts = (cv: HTMLCanvasElement) => draws.get(cv)?.mock.calls.length ?? 0;

describe("엔진 벽 층의 도트 길", () => {
  test("꺼져 있으면 예전 길 그대로: 벽 캔버스에 읽기·쓰기(도트 처리)가 없고 CSS 는 그대로", () => {
    const { cv, wall, n } = make();
    n.draw(); n.draw();
    expect(puts(wall)).toBe(0); expect(get.get(wall)?.mock.calls.length ?? 0).toBe(0);
    expect(wall.style.imageRendering).toBe(""); expect(cv.style.imageRendering).toBe("");
  });

  test("켜면 벽 캔버스도 고양이 캔버스처럼 기기 해상도이고(그림을 그 밑에 매끈하게 둘 수 있게), 도트 그림은 고양이와 같은 칸 격자로 처음 한 번 내보낸다", () => {
    const { cv, wall, n } = make();
    n.setPixel({ dot: 1 });
    n.draw();
    expect(wall.style.imageRendering).toBe(""); // CSS 로 키우지 않는다 — 도트는 정수배로 얹힌다
    expect([wall.width, wall.height]).toEqual([W, H]); // 기기 해상도(jsdom DPR 1)
    expect([cv.width, cv.height]).toEqual([W, H]);
    const cells = [Math.round(W / 3), Math.round(H / 3)]; // 고양이 도트 그림과 같은 칸 수·같은 격자(jsdom DPR 1: 보통 3 CSS px)
    expect([...get.entries()].some(([k, m]) => k !== cv && k !== wall && m.mock.calls.some((c) => c[2] === cells[0] && c[3] === cells[1]))).toBe(true);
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
  test("선명은 버퍼를 늘리지 않는다 — 읽기 크기는 칸 수 그대로(2배 슈퍼샘플 없음)", () => {
    const { cv, n } = make();
    const cells = [Math.round(W / 3), Math.round(H / 3)];
    n.setPixel({ dot: 1, sharp: true });
    expect([cv.width, cv.height]).toEqual([W, H]);
    for (const m of get.values()) m.mockClear();
    n.draw();
    const all = [...get.values()].flatMap((m) => m.mock.calls.map((c) => [c[2], c[3]]));
    expect(all.some(([w, h]) => w === cells[0] && h === cells[1])).toBe(true);
    expect(all.some(([w, h]) => w === cells[0] * 2)).toBe(false);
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
  test("선명·색 보존을 켜도 영역 자리가 도트 칸의 정수배다", () => {
    Object.assign(window, { innerWidth: 1400, innerHeight: 900 });
    const cv = document.createElement("canvas");
    const n = createNeko(cv, { transparent: true, world: true, scale: 0.8 }) as Engine;
    n.pause(); n.setGround(800); n.step(240);
    n.setPixel({ dot: 0, sharp: true, keep: true });
    n.draw();
    const m = /translate\(([-0-9.]+)px, *([-0-9.]+)px\)/.exec(cv.style.transform)!;
    expect(Number(m[1]) % 2).toBe(0); expect(Number(m[2]) % 2).toBe(0);
    expect(cv.width).toBe(n.region.w); // 화면 캔버스는 기기 해상도(jsdom DPR 1)
  });
});

describe("액자 안의 그림(도트 렌더) — 틀·몸체만 도트, 그림은 기기 해상도로", () => {
  const SRC = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==", PIC = { width: 40, height: 40 } as unknown as CanvasImageSource;
  const pictureFrame = (rot = 0) => ({
    ...frame(),
    rot,
    shape: validateShape({ v: 1, parts: [{ t: "rrect", x: 0, y: -12, w: 24, h: 24, rad: 1, rot: 0, c: "brown" }, { t: "rrect", x: 0, y: -12, w: 20, h: 20, rad: 0.5, rot: 0, c: "white" }], img: { x: 0, y: -12, w: 16, h: 16, src: SRC } }),
  });
  /** 벽 캔버스에 그린 그림 호출(그림 자체를 그린 drawImage)과 도트 그림을 얹은 호출, 그리고 low 캔버스의 알파 0 칸 */
  function run(dec: unknown, pixel: object | null) {
    primeShapeImage(SRC, PIC);
    const cv = document.createElement("canvas"), wall = document.createElement("canvas");
    const n = createNeko(cv, { transparent: true, scaleMode: "height" }) as Engine;
    n.pause(); n.setWallCanvas(wall); n.setDecor([dec] as never); n.step(300);
    if (pixel) n.setPixel(pixel as never);
    n.draw();
    const calls = draws.get(wall)!.mock.calls, pic = calls.filter((c) => c[0] === PIC), blit = calls.filter((c) => c[0] !== PIC);
    const holes: number[][] = [];
    for (const [k, m] of put) if (k !== cv && k !== wall) for (const c of m.mock.calls) { const d = c[0].data as Uint8ClampedArray, w = c[0].width ?? Math.round(W / 3); for (let p = 0; p < d.length / 4; p++) if (d[p * 4 + 3] === 0) holes.push([p % w, Math.floor(p / w)]); }
    return { n, wall, cv, calls, pic, blit, holes };
  }

  test("켜면 그림은 벽 캔버스에 기기 해상도로 그림 그대로 얹히고(도트 버퍼엔 안 그린다), 그 칸은 도트에서 비어 틈·겹침 없이 맞는다", () => {
    const { pic, blit, holes, calls } = run(pictureFrame(), { dot: 1 });
    expect(pic).toHaveLength(1); expect(blit).toHaveLength(1);
    expect(calls.indexOf(pic[0])).toBeLessThan(calls.indexOf(blit[0])); // 그림이 먼저(밑), 도트가 그 위
    const [, x0, y0, w, h] = pic[0] as number[];
    for (const v of [x0, y0, w, h]) expect(Number.isInteger(v)).toBe(true); // 칸 경계
    expect(w).toBeGreaterThanOrEqual(2); expect(h).toBeGreaterThanOrEqual(2);
    expect(holes).toHaveLength(w * h); // 비운 칸 = 그림 칸 사각형 그대로
    for (const [x, y] of holes) { expect(x >= x0 && x < x0 + w).toBe(true); expect(y >= y0 && y < y0 + h).toBe(true); }
  });

  test("끄면 예전 길 그대로: 그림은 벽 캔버스 문맥에 한 번 그려지고 도트 그림 얹기는 없다", () => {
    const { pic, blit, holes } = run(pictureFrame(), null);
    expect(pic).toHaveLength(1); expect(blit).toHaveLength(0); expect(holes).toHaveLength(0);
  });

  test("기울어 있어도(흔들림·각도) 그림이 도트로 안 바뀐다 — 가운데가 안에 드는 칸만 비우고 그 안에 그림", () => {
    const { pic, holes } = run(pictureFrame(0.25), { dot: 1 });
    expect(pic).toHaveLength(1);
    expect(holes.length).toBeGreaterThan(20); // 틀 안쪽 칸들이 비었다
  });

  test("그림 받는 곳은 그린 뒤 비운다 — 다른 곳(호스트 층·썸네일)이 그릴 땐 예전처럼 도형 안에 그린다", () => {
    run(pictureFrame(), { dot: 1 });
    const drawn = vi.fn(), ctx = new Proxy({ drawImage: drawn, getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) } as Record<string, unknown>, {
      get: (t, k: string) => (k in t ? t[k] : /Gradient$/.test(k) ? () => ({ addColorStop() {} }) : () => {}), set: () => true,
    }) as unknown as CanvasRenderingContext2D;
    drawShape(ctx, pictureFrame().shape, 50, 100, 1);
    expect(drawn).toHaveBeenCalledTimes(1);
  });
});
