// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createNeko, type NekoController } from "./neko-engine";
import { blurGrid, gridMean, gridOk, paintBackdrop, type SnapBackdrop } from "./backdrop-grid";
import { roomWindows } from "./room-window";

/**
 * 사진 뒤 화면 색(사용자 결정 2026-12-17): 마당 사진은 호스트가 찍는 순간 넘긴 8×5 이하 칸의 평균 색을 부드럽게 번진 그라데이션으로 깔고
 * 그 위에 고양이 그림을 얹는다(글자·형체는 안 읽힌다). 못 받으면 예전처럼 옅은 포인트 색. 방·거실은 앱이 그린 층(setSnapScene, 2026-12-22)
 */
const grid = (rgb: number[], cols = 8, rows = 5, frac: SnapBackdrop["frac"] = [0, 0, 1, 1]): SnapBackdrop => ({ cols, rows, rgb, frac });
const flat = (r: number, g: number, b: number, cols = 8, rows = 5) => grid(Array.from({ length: cols * rows }, () => [r, g, b]).flat(), cols, rows);
/** 왼쪽 칸은 검정, 오른쪽으로 갈수록 흰색 */
const ramp = (cols = 8, rows = 5) => grid(Array.from({ length: cols * rows }, (_, i) => { const v = Math.round(((i % cols) / (cols - 1)) * 255); return [v, v, v]; }).flat(), cols, rows);

describe("격자 검사와 번진 판", () => {
  it("8×5 이하 칸에 칸마다 세 값(숫자), 읽은 몫이 쓸 만할 때만 쓴다 — 그보다 잘게(글자가 읽힐 만큼)는 안 받는다", () => {
    expect(gridOk(flat(10, 20, 30))).toBe(true);
    expect(gridOk(flat(10, 20, 30, 4, 3))).toBe(true);
    expect(gridOk(flat(10, 20, 30, 9, 5))).toBe(false); // 가로 9
    expect(gridOk(flat(10, 20, 30, 8, 6))).toBe(false); // 세로 6
    expect(gridOk(flat(10, 20, 30, 64, 40))).toBe(false); // 화면이 읽힐 크기
    expect(gridOk({ ...flat(1, 2, 3), rgb: [1, 2, 3] })).toBe(false); // 값이 모자람
    expect(gridOk({ ...flat(1, 2, 3), rgb: Array.from({ length: 120 }, () => NaN) })).toBe(false);
    expect(gridOk({ ...flat(1, 2, 3), frac: [0, 0, 0.01, 1] })).toBe(false); // 읽은 몫이 거의 없다
    expect(gridOk(null)).toBe(false);
    expect(gridOk({ cols: 8, rows: 5 })).toBe(false);
    expect(gridMean(flat(10, 20, 30))).toEqual([10, 20, 30]);
    expect(gridMean(ramp(2, 1))).toEqual([128, 128, 128]);
  });

  it("번진 판: 한 색이면 한 색, 왼쪽에서 오른쪽으로 어두운 데서 밝은 데로 매끈하게 — 칸 경계가 계단으로 안 보인다", () => {
    const f = blurGrid(flat(40, 80, 120).rgb, 8, 5);
    expect([f.w, f.h]).toEqual([32, 20]);
    for (let i = 0; i < f.w * f.h; i++) expect([f.data[i * 4], f.data[i * 4 + 1], f.data[i * 4 + 2], f.data[i * 4 + 3]]).toEqual([40, 80, 120, 255]);
    const r = blurGrid(ramp().rgb, 8, 5), row = (y: number) => Array.from({ length: r.w }, (_, x) => r.data[(y * r.w + x) * 4]);
    const mid = row(10);
    for (let x = 1; x < r.w; x++) expect(mid[x]).toBeGreaterThanOrEqual(mid[x - 1]); // 오른쪽으로 갈수록 밝다
    expect(mid[0]).toBeLessThan(40);
    expect(mid[r.w - 1]).toBeGreaterThan(215);
    // 칸 경계에서도 이웃 픽셀 차가 작다(칸 하나 = 36 단계의 계단이 아니라 4 픽셀에 걸쳐 번진다)
    const step = Math.max(...mid.slice(1).map((v, x) => v - mid[x]));
    expect(step).toBeLessThan(30);
  });

  it("번짐: 밝은 칸 하나가 뾰족한 봉우리로 남지 않고 이웃으로 퍼진다 — 번짐 없이(passes 0) 확대한 것보다 꼭대기가 낮고 이웃이 밝다", () => {
    const rgb = Array.from({ length: 5 * 5 }, (_, i) => (i === 12 ? [255, 255, 255] : [0, 0, 0])).flat(); // 가운데 칸만 흰색
    const sharp = blurGrid(rgb, 5, 5, 4, 0), soft = blurGrid(rgb, 5, 5), // 기본값(paintBackdrop 이 쓰는 것)
       at = (f: { w: number; data: Uint8ClampedArray }, x: number, y: number) => f.data[(y * f.w + x) * 4];
    const peak = (f: { w: number; h: number; data: Uint8ClampedArray }) => Math.max(...Array.from({ length: f.w * f.h }, (_, i) => f.data[i * 4]));
    expect(peak(soft)).toBeLessThan(peak(sharp));
    expect(at(soft, 15, 10)).toBeGreaterThan(at(sharp, 15, 10)); // 봉우리 밖(한 칸 조금 더 옆)은 번짐 쪽이 더 밝다
  });

  it("바깥값(칸 색의 최소·최대)을 넘지 않는다 — 번지면서 없던 색이 생기지 않는다", () => {
    const rgb = [0, 0, 0, 255, 255, 255, 255, 0, 0, 0, 0, 255];
    const f = blurGrid(rgb, 2, 2);
    for (let i = 0; i < f.w * f.h * 4; i++) { expect(f.data[i]).toBeGreaterThanOrEqual(0); expect(f.data[i]).toBeLessThanOrEqual(255); }
    expect(f.w * f.h).toBe(2 * 4 * 2 * 4);
  });

  it("paintBackdrop: 평균 색으로 바탕을 채우고 읽은 몫 자리에 번진 판을 늘려 그린다. 못 쓸 격자면 아무것도 안 그리고 false", () => {
    const calls: [string, ...unknown[]][] = [], made: { width: number; height: number; put: number }[] = [];
    const g = new Proxy({} as Record<string, unknown>, {
      get: (t, k: string) => (k in t ? t[k] : (...a: unknown[]) => { calls.push([k, ...a]); }),
      set: (t, k: string, v) => { t[k] = v; if (k === "fillStyle") calls.push(["fillStyle", v]); return true; },
    }) as unknown as CanvasRenderingContext2D;
    const make = () => {
      const c = { width: 0, height: 0, put: 0, getContext: () => ({ createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData: () => { c.put++; } }) };
      made.push(c);
      return c as unknown as HTMLCanvasElement;
    };
    expect(paintBackdrop(g, 160, 100, grid([1], 8, 5), make)).toBe(false);
    expect(calls).toEqual([]);
    expect(paintBackdrop(g, 160, 100, ramp(8, 5), make)).toBe(true);
    expect(calls[0]).toEqual(["fillStyle", "rgb(128,128,128)"]);
    expect(calls[1]).toEqual(["fillRect", 0, 0, 160, 100]);
    const draw = calls.find(([k]) => k === "drawImage")!;
    expect([draw[2], draw[3], draw[4], draw[5], draw[6], draw[7]]).toEqual([0, 0, 32, 20, 0, 0]); // 번진 판 통째로
    expect([draw[8], draw[9]]).toEqual([160, 100]); // 사진 전체로
    expect(made[0].put).toBe(1);
    // 모니터 가장자리라 오른쪽 40%만 읽었으면 그 몫 자리에만 그린다(나머지는 평균 색)
    calls.length = 0;
    expect(paintBackdrop(g, 160, 100, grid(ramp().rgb, 8, 5, [0.6, 0, 1, 0.5]), make)).toBe(true);
    const part = calls.find(([k]) => k === "drawImage")!;
    expect([part[6], part[7], part[8], part[9]]).toEqual([96, 0, 64, 50]);
  });
});

describe("엔진 snap 의 뒤 화면 색", () => {
  type Engine = NekoController & { step(n: number): void; draw(): void; readonly cat: { x: number; y: number } };
  type Rec = { c: HTMLCanvasElement; calls: [string, ...unknown[]][] };
  let recs: Rec[] = [];
  let dataUrl: { mock: { contexts: unknown[] } };
  beforeEach(() => {
    recs = [];
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    vi.stubGlobal("requestAnimationFrame", () => 1);
    vi.stubGlobal("Path2D", class { constructor() { return new Proxy(this, { get: () => () => {} }); } });
    const ctxs = new Map<HTMLCanvasElement, Rec>();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
      let rec = ctxs.get(this);
      if (!rec) { rec = { c: this, calls: [] }; ctxs.set(this, rec); recs.push(rec); }
      const r = rec;
      return new Proxy({} as Record<string, unknown>, {
        get: (t, k: string) => k in t ? t[k]
          : /ImageData$/.test(k) ? (...n: number[]) => ({ data: new Uint8ClampedArray(4 * n.slice(-2).reduce((a, b) => a * Math.max(1, b), 1)).fill(255) })
          : /Gradient$/.test(k) ? () => ({ addColorStop() {} })
          : k === "measureText" ? () => ({ width: 10 }) : k === "createPattern" ? () => ({ setTransform() {} }) : (...a: unknown[]) => { r.calls.push([k, ...a]); },
        set: (t, k: string, v) => { t[k] = v; if (k === "fillStyle" || k === "imageSmoothingEnabled" || k === "imageSmoothingQuality") r.calls.push([k, v]); return true; },
      }) as never;
    });
    dataUrl = vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/png;base64,AAAA");
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  const yard = () => {
    Object.assign(window, { innerWidth: 1400, innerHeight: 900 });
    const n = createNeko(document.createElement("canvas"), { transparent: true, world: true, scale: 1 }) as Engine;
    n.setGround(900); n.step(240); n.draw();
    return n;
  };
  /** snap 이 만든 사진 캔버스(PNG 로 구운 마지막 캔버스)와 그 위에 한 일 */
  const photo = () => recs.find((r) => r.c === dataUrl.mock.contexts[dataUrl.mock.contexts.length - 1])!;

  it("마당: 격자를 받으면 옅은 포인트 색 위에 번진 판을 깔고 그 위에 고양이 그림을 얹는다(바탕 → 번진 판 → 고양이 캔버스 차례)", () => {
    const n = yard(), got: { png: string }[] = [];
    n.on("moment", (m) => got.push(m));
    expect(n.snap("세수", ramp())).toBe(true);
    expect(got).toHaveLength(1);
    const p = photo(), names = p.calls.map(([k]) => k);
    expect(names.filter((k) => k === "drawImage")).toHaveLength(2);
    const [bg, cat] = p.calls.filter(([k]) => k === "drawImage");
    expect((bg[1] as HTMLCanvasElement).width).toBe(32); // 8×5 를 4배로 번진 판
    expect((bg[1] as HTMLCanvasElement).height).toBe(20);
    expect(cat[1]).not.toBe(bg[1]); // 그 뒤에 엔진 캔버스
    expect(p.calls.findIndex(([k]) => k === "fillRect")).toBeLessThan(p.calls.indexOf(bg));
    expect(p.calls.indexOf(bg)).toBeLessThan(p.calls.indexOf(cat));
  });

  it("마당: 격자가 없거나(null·생략) 못 쓰면(칸이 너무 잘다) 번진 판 없이 옅은 포인트 색 그대로", () => {
    for (const bg of [undefined, null, flat(1, 2, 3, 64, 40), { cols: 8, rows: 5, rgb: [], frac: [0, 0, 1, 1] }]) {
      recs.length = 0;
      const n = yard();
      expect(n.snap("또", bg as never)).toBe(true);
      expect(photo().calls.filter(([k]) => k === "drawImage")).toHaveLength(1); // 고양이 캔버스뿐
    }
  });

  const room = () => {
    const cv = document.createElement("canvas");
    cv.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: 420, bottom: 300, width: 420, height: 300, toJSON() {} });
    const n = createNeko(cv, { wander: false }) as Engine;
    n.setWander(false); n.setChase(false); n.step(240); n.draw();
    return n;
  };

  it("방·거실은 화면 색 격자를 안 쓴다(마당 겹창 몫) — 앱 그림(setSnapScene)이 없으면 옅은 포인트 색 위에 고양이뿐", () => {
    expect(room().snap("방", ramp())).toBe(true);
    expect(photo().calls.filter(([k]) => k === "drawImage")).toHaveLength(1);
  });

  it("방·거실(사용자 2026-12-22 — 방 사진이 옅은 포인트 색 한 가지였다): 앱이 그린 층을 합친 그림을 포인트 색 위에 사진 전체로 깔고 그 위에 고양이. 그림은 snap 이 자르는 무대 자리(css px)로 받는다", () => {
    const n = room(), scene = document.createElement("canvas"), asked: { x: number; y: number; w: number; h: number }[] = [];
    n.setSnapScene((r) => { asked.push(r); return scene; });
    expect(n.snap("방")).toBe(true);
    const p = photo(), draws = p.calls.filter(([k]) => k === "drawImage");
    expect(draws).toHaveLength(2);
    const [bg, cat] = draws;
    expect(bg[1]).toBe(scene);
    expect(bg.slice(2)).toEqual([0, 0, p.c.width, p.c.height]);
    expect(p.calls.findIndex(([k]) => k === "fillRect")).toBeLessThan(p.calls.indexOf(bg));
    expect(p.calls.indexOf(bg)).toBeLessThan(p.calls.indexOf(cat));
    expect(asked).toEqual([{ x: cat[2], y: cat[3], w: cat[4], h: cat[5] }]); // 1배 화면: 캔버스 픽셀 = css px
  });

  it("방·거실: 그림을 못 받았거나(null·오류) 그 그림 때문에 PNG 를 못 만들면(오염) 옅은 포인트 색으로 — 사진은 그래도 찍힌다", () => {
    for (const fn of [() => null, () => { throw new Error("x"); }]) {
      recs.length = 0;
      const n = room(), got: unknown[] = [];
      n.on("moment", (m) => got.push(m));
      n.setSnapScene(fn);
      expect(n.snap("방")).toBe(true);
      expect(got).toHaveLength(1);
      expect(photo().calls.filter(([k]) => k === "drawImage")).toHaveLength(1);
    }
    const n = room(), got: unknown[] = [], scene = document.createElement("canvas");
    n.on("moment", (m) => got.push(m));
    n.setSnapScene(() => scene);
    (dataUrl as unknown as { mockImplementationOnce(f: () => never): void }).mockImplementationOnce(() => { throw new DOMException("tainted", "SecurityError"); });
    expect(n.snap("방")).toBe(true);
    expect(got).toHaveLength(1);
    const p = photo();
    expect(p.calls.filter(([k]) => k === "drawImage")).toHaveLength(1); // 새 캔버스에 배경 없이
    expect(p.calls.some(([k, im]) => k === "drawImage" && im === scene)).toBe(false);
  });

  it("창밖 구경(방·거실): 사진 자리를 벽의 창까지 넓힌다 — 창 전체와 고양이 발(바닥)이 같이 든다. 다른 때는 고양이 둘레만", () => {
    const n = room();
    n.setRoomWindow("sidebar", true);
    const plain = n.snapRect()!, win = roomWindows("sidebar", 420, 300)[0];
    expect(plain.y).toBeGreaterThan(win.y); // 평소 자리엔 창 위쪽이 안 든다
    n.act("window"); n.step(600); n.draw();
    const r = n.snapRect()!;
    expect(r.y).toBeLessThanOrEqual(win.y);
    expect(r.x).toBeLessThanOrEqual(win.x);
    expect(r.x + r.w).toBeGreaterThanOrEqual(win.x + win.w);
    expect(r.y + r.h).toBeGreaterThanOrEqual(n.cat.y + 40); // 고양이 아래(발)까지
    expect(r.y + r.h).toBeLessThanOrEqual(300);
  });

  /** 사진 캔버스의 마지막 drawImage(고양이 그림) 인자와 그 직전의 부드럽게 줄이기 설정 */
  const catDraw = () => {
    const calls = photo().calls, i = calls.map(([k]) => k).lastIndexOf("drawImage");
    const flag = (k: string) => { for (let j = i - 1; j >= 0; j--) if (calls[j][0] === k) return calls[j][1]; return undefined; };
    return { args: calls[i].slice(2) as number[], // [sx, sy, sw, sh, dx, dy, dw, dh] — 첫 인자(그리는 캔버스)는 뺀다
       smooth: flag("imageSmoothingEnabled"), quality: flag("imageSmoothingQuality") };
  };
  const setDpr = (v: number) => Object.defineProperty(window, "devicePixelRatio", { value: v, configurable: true });
  afterEach(() => setDpr(1));

  it("선명하게(사용자 2026-12-17 '네코가 엄청 흐리게 나온다'): 레티나 마당은 원본(고양이 둘레 360×288)을 긴 변 256 으로만 줄이고 부드럽게(high) 줄인다 — 예전 160 이 아니다", () => {
    setDpr(2);
    const n = yard();
    n.snap("선명", null);
    const p = photo(), d = catDraw();
    expect([p.c.width, p.c.height]).toEqual([256, 205]);
    expect(d.args.slice(2, 4)).toEqual([360, 288]); // 원본 360×288 에서
    expect(d.args.slice(4)).toEqual([0, 0, 256, 205]);
    expect(d.smooth).toBe(true);
    expect(d.quality).toBe("high");
  });

  it("원본보다 키우지 않는다: 1배 화면은 고양이 둘레 180×144 그대로(키우면 흐려질 뿐)", () => {
    setDpr(1);
    const n = yard();
    n.snap("1배", null);
    expect([photo().c.width, photo().c.height]).toEqual([180, 144]);
  });

  it("도트 렌더를 켠 채 찍으면 칸 경계(정수)에서 잘라 정수배로 최근접 확대한다 — 칸이 번지지 않는다", () => {
    setDpr(1);
    const n = yard();
    n.setPixel(true); // 한 칸 3 CSS px → 버퍼는 3분의 1
    n.step(6); n.draw();
    recs.length = 0;
    expect(n.snap("도트", null)).toBe(true);
    const p = photo(), d = catDraw(), [sx, sy, sw, sh, , , dw, dh] = d.args, k = dw / sw;
    for (const v of [sx, sy, sw, sh]) expect(Number.isInteger(v)).toBe(true); // 칸 경계
    expect(Number.isInteger(k)).toBe(true);
    expect(k).toBeGreaterThanOrEqual(2); // 작은 버퍼를 정수배로 키웠다
    expect(dh / sh).toBe(k);
    expect(Math.max(dw, dh)).toBeLessThanOrEqual(256);
    expect(Math.max(dw, dh) + Math.max(sw, sh)).toBeGreaterThan(256); // 한 배 더 키우면 256 을 넘는다(가장 큰 정수배)
    expect(d.smooth).toBe(false);
    expect([p.c.width, p.c.height]).toEqual([dw, dh]);
  });

  it("snapRect: 마당에서 사진으로 자를 자리(창 좌표)를 알린다 — 고양이 둘레 180×144(S 배), 창 안. 산책 중이면 null", () => {
    const n = yard(), r = n.snapRect()!;
    expect(r.w).toBeCloseTo(180 * 1);
    expect(r.h).toBeCloseTo(144 * 1);
    expect(r.x + r.w / 2).toBeCloseTo(n.cat.x, 0); // 고양이를 가운데에 둔 창 좌표
    expect(r.x).toBeGreaterThanOrEqual(0);
    expect(r.y).toBeGreaterThanOrEqual(0);
    expect(r.x + r.w).toBeLessThanOrEqual(1400 + 1);
    // 아래는 바닥 밑 여유(영역)까지 닿아 창 밖으로 조금 나갈 수 있다 — Rust 가 모니터 안으로 자르고 읽은 몫(frac)을 돌려준다
    n.setAway(true);
    expect(n.snapRect()).toBeNull();
  });
});
