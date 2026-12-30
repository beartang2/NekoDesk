// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SNOW_R, pixelBox, snowBalls, snowLayer, stackYs, type SnowView } from "./snowman";
import { pixelCell, pixelFine } from "./pixelate";
import { drawSnowmanDeco } from "./weather-play";

/** 마당에 남는 눈사람 그림·움직임·클릭(사용자 2026-12-17): 눈덩이 자리는 엔진이 쌓는 식과 같고, 일이 있을 때만 움직이고, 누르면 부서진다 */
const V: SnowView = { id: "a", u: 0.5, levels: 3, m: 1, rot: [0.4, 1.1, 2], melting: false, W: 1000, H: 600, floorY: 560, scale: 1, accent: "#6a4fd3", dark: false };
const g = { W: 1000, floorY: 560, S: 1 };
let raf: ReturnType<typeof vi.fn>, clears = 0, drawn: string[] = [];
beforeEach(() => {
  raf = vi.fn(() => 1);
  clears = 0; drawn = [];
  vi.stubGlobal("requestAnimationFrame", raf);
  vi.stubGlobal("cancelAnimationFrame", () => {});
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (t, k: string) => (k in t ? t[k] : /Gradient$/.test(k) ? () => ({ addColorStop() {} }) : k === "clearRect" ? () => { clears++; } : () => { drawn.push(k); }),
    set: (t, k: string, v) => { t[k] = v; return true; },
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("눈덩이 자리", () => {
  it("다 쌓은 모습(m=1)은 엔진과 같다: 반지름 24·18·13(S 배), 아래 눈덩이는 바닥에 닿고 위는 0.8 겹쳐 올라앉는다", () => {
    const b = snowBalls({ u: 0.5, levels: 3, m: 1 }, g);
    expect(b.map((o) => o.r)).toEqual(SNOW_R);
    expect(b[0].y).toBe(560 - 24);
    expect(b[1].y).toBeCloseTo(b[0].y - (24 + 18) * 0.8);
    expect(b[2].y).toBeCloseTo(b[1].y - (18 + 13) * 0.8);
    expect(new Set(b.map((o) => o.x))).toEqual(new Set([500]));
    expect(stackYs([10, 5], 100)).toEqual([90, 90 - 12]);
    expect(snowBalls({ u: 0.5, levels: 2, m: 1 }, { ...g, S: 2 }).map((o) => o.r)).toEqual([48, 36]);
  });

  it("눈덩이마다 구른 각도(무늬)를 그대로 넘긴다 — 엔진이 쌓을 때 그린 것과 같게. 모르면 0", () => {
    expect(snowBalls(V, g).map((o) => o.rot)).toEqual([0.4, 1.1, 2]);
    expect(snowBalls({ u: 0.5, levels: 2, m: 1 }, g).map((o) => o.rot)).toEqual([0, 0]);
  });

  it("녹을수록 작아지고 바닥에 붙어 있다. 다 녹아도 점은 아니다(0.3배)", () => {
    const full = snowBalls({ u: 0.5, levels: 3, m: 1 }, g), half = snowBalls({ u: 0.5, levels: 3, m: 0.5 }, g), low = snowBalls({ u: 0.5, levels: 3, m: 0 }, g);
    expect(half[0].r).toBeLessThan(full[0].r);
    expect(low[0].r).toBeCloseTo(24 * 0.3);
    for (const b of [full, half, low]) expect(b[0].y + b[0].r).toBeCloseTo(560); // 바닥에 닿아 있다
    expect(half[2].y).toBeGreaterThan(full[2].y); // 키도 낮아진다
  });
});

describe("선물 창의 눈사람 층 — 클릭과 부서지기", () => {
  const make = (o: Parameters<typeof snowLayer>[1] = {}) => {
    const onChange = vi.fn();
    return { onChange, layer: snowLayer(document.createElement("canvas"), { onChange, manual: true, rand: () => 0.5, ...o }) };
  };
  const run = (layer: ReturnType<typeof snowLayer>, sec: number, dt = 0.05) => { for (let t = 0; t < sec - 1e-9; t += dt) layer.step(dt); };

  it("눈덩이마다 칸을 준다 — 그 밖은 클릭이 뒤로 지나간다. 칸 모서리라도 눈 밖이면 안 받는다", () => {
    const { layer } = make();
    expect(layer.boxes()).toEqual([]);
    layer.set(V);
    const b = layer.boxes();
    expect(b).toHaveLength(3);
    expect(b[0]).toEqual([500 - 24, 560 - 48, 48, 48]);
    expect(layer.hit(100, 100)).toBeNull();
    expect(layer.hit(500 - 24 + 1, 560 - 48 + 1)).toBeNull(); // 아래 눈덩이 칸의 왼쪽 위 모서리 — 둥근 눈 밖
    expect(layer.boxes()).toHaveLength(3);
  });

  it("누르면 부서진다: 칸이 없어지고(Rust 에 다시 알린다) 눈 뭉치·가루·목도리·단추 조각이 튀었다가 떨어져 사라진다. 치우기 전에 다시 온 같은 눈사람은 안 그린다", () => {
    const { layer, onChange } = make();
    layer.set(V);
    onChange.mockClear();
    expect(layer.hit(500, 536)).toBe("a");
    expect(layer.boxes()).toEqual([]);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(layer.peek().ghost).toBe(true); // 몸이 바로 사라지지 않고 조각으로 나뉘며 옅어진다
    const n0 = layer.peek().bits;
    expect(n0).toBeGreaterThanOrEqual(3 * (7 + 9) + 6); // 눈덩이 셋 × (뭉치 7 + 가루 9) + 목도리 둘·단추 둘·눈 둘
    const counts: number[] = [];
    for (let i = 0; i < 40; i++) { layer.step(0.05); counts.push(layer.peek().bits); }
    expect(counts[2]).toBe(n0); // 처음엔 다 떠 있다
    expect(counts[counts.length - 1]).toBe(0); // 2초 안에 다 사라진다
    expect(layer.peek().ghost).toBe(false);
    expect(counts).toEqual([...counts].sort((a, b) => b - a)); // 줄기만 한다
    layer.set(V); // 아직 안 치운 같은 눈사람
    expect(layer.boxes()).toEqual([]);
    expect(layer.hit(500, 536)).toBeNull();
    layer.set({ ...V, id: "b" }); // 새 눈사람은 그린다
    expect(layer.boxes()).toHaveLength(3);
  });

  it("눈사람이 한 번도 안 온 층에 시간이 흘러도 깨지지 않는다", () => {
    const { layer } = make();
    expect(() => layer.step(1)).not.toThrow();
    expect(layer.boxes()).toEqual([]);
  });

  it("움직임 줄이기면 조각 없이 바로 사라진다", () => {
    const { layer } = make({ still: () => true });
    layer.set(V);
    expect(layer.hit(500, 536)).toBe("a");
    expect(layer.peek().bits).toBe(0);
  });

  it("보이던 눈사람이 치워지면 부서지고(다 녹은 게 아니니까), 계속 서 있는 건 안 부서진다", () => {
    const { layer } = make();
    layer.set(V);
    layer.set({ ...V, m: 0.8 }); // 녹는 중
    expect(layer.peek().bits).toBe(0);
    layer.set(null);
    expect(layer.peek()).toMatchObject({ away: false });
    expect(layer.peek().bits).toBeGreaterThan(40);
    expect(layer.boxes()).toEqual([]);
  });

  it("거의 다 녹은 눈사람이 없어지면 부서지지 않고 가라앉아 웅덩이로 — 칸은 바로 거둔다", () => {
    const { layer } = make();
    layer.set({ ...V, m: 0.2 });
    layer.set(null);
    expect(layer.peek()).toMatchObject({ away: true, bits: 0 });
    expect(layer.boxes()).toEqual([]);
    run(layer, 2);
    expect(layer.peek().away).toBe(false);
  });
});

describe("살랑·반짝·물방울 — 일이 있을 때만", () => {
  const make = (o: Parameters<typeof snowLayer>[1] = {}) => snowLayer(document.createElement("canvas"), { manual: true, rand: () => 0.5, ...o });
  /** dt 초씩 sec 초 돌리며 본 것을 모은다 */
  function watch(layer: ReturnType<typeof snowLayer>, sec: number, dt = 0.05) {
    const seen = { sway: 0, glint: false, drops: 0, ripples: 0, first: { sway: 0, glint: 0, drop: 0 } };
    for (let t = 0; t < sec - 1e-9; t += dt) {
      layer.step(dt);
      const p = layer.peek();
      if (Math.abs(p.sway) > Math.abs(seen.sway)) seen.sway = p.sway;
      if (Math.abs(p.sway) > 0.2 && !seen.first.sway) seen.first.sway = t;
      if (p.glint && !seen.glint) { seen.glint = true; seen.first.glint = t; }
      if (p.drops && !seen.first.drop) seen.first.drop = t;
      seen.drops = Math.max(seen.drops, p.drops); seen.ripples = Math.max(seen.ripples, p.ripples);
    }
    return seen;
  }

  it("고양이 창이 같은 눈사람을 아직 그리는 동안(hold)은 가만히 있다 — 걷히면 조금 있다 목도리가 한 번 살랑이고 가끔 반짝인다", () => {
    const layer = make();
    layer.set({ ...V, hold: true });
    expect(watch(layer, 60)).toMatchObject({ sway: 0, glint: false, drops: 0 }); // 가려 있는 동안 움직이면 걷힐 때 튀어나온다
    layer.set({ ...V, hold: false });
    const seen = watch(layer, 40);
    expect(seen.first.sway).toBeGreaterThan(1.4);
    expect(Math.abs(seen.sway)).toBeGreaterThan(0.5);
    expect(Math.abs(seen.sway)).toBeLessThanOrEqual(1);
    expect(seen.glint).toBe(true);
    expect(seen.first.glint).toBeGreaterThan(1.4);
    expect(seen.drops).toBe(0); // 안 녹는다
    layer.step(0.05);
    // 살랑이는 건 몇 초뿐 — 다시 가만히
    const later = watch(layer, 3);
    expect(Math.abs(layer.peek().sway)).toBeLessThanOrEqual(1);
    expect(later.drops).toBe(0);
  });

  it("움직임 줄이기: 살랑·반짝·물방울 다 끈다(멈춘 그림만)", () => {
    const layer = make({ still: () => true });
    layer.set({ ...V, m: 0.6, melting: true });
    const seen = watch(layer, 40);
    expect(seen).toMatchObject({ sway: 0, glint: false, drops: 0, ripples: 0 });
  });

  it("녹는 중(영상 기온)이면 눈덩이 아래에서 물방울이 똑 떨어져 웅덩이에 물결이 인다. 얼어 있거나 안 녹았으면 안 떨어진다", () => {
    const melting = make();
    melting.set({ ...V, m: 0.6, melting: true });
    const seen = watch(melting, 20);
    expect(seen.drops).toBeGreaterThan(0);
    expect(seen.ripples).toBeGreaterThan(0);
    expect(seen.first.drop).toBeGreaterThan(1.4); // 막 보이고 조금 있다
    const frozen = make();
    frozen.set({ ...V, m: 0.6, melting: false });
    expect(watch(frozen, 30)).toMatchObject({ drops: 0, ripples: 0 });
    const whole = make();
    whole.set({ ...V, m: 1, melting: true }); // 아직 하나도 안 녹았다
    expect(watch(whole, 30).drops).toBe(0);
  });

  it("더 녹을수록 물방울이 자주 떨어진다", () => {
    const n = (m: number) => { const l = make(); l.set({ ...V, m, melting: true }); let c = 0, was = 0; for (let t = 0; t < 60; t += 0.05) { l.step(0.05); const d = l.peek().drops; if (d > was) c++; was = d; } return c; };
    expect(n(0.2)).toBeGreaterThan(n(0.9));
  });

  it("크기가 바뀌면(녹음) 한 번에 줄지 않고 녹아내린다 — 클릭 칸도 따라간다", () => {
    const layer = make();
    layer.set(V);
    const w0 = layer.boxes()[0][2];
    layer.set({ ...V, m: 0.5 });
    expect(layer.peek().m).toBe(1); // 바로 안 줄었다
    layer.step(0.2);
    const mid = layer.peek().m;
    expect(mid).toBeLessThan(1);
    expect(mid).toBeGreaterThan(0.5);
    expect(layer.boxes()[0][2]).toBeLessThan(w0);
    for (let i = 0; i < 100; i++) layer.step(0.05);
    expect(layer.peek().m).toBeCloseTo(0.5, 3);
  });

  it("스스로 돌 때: 일이 없으면 다시 안 그리고(타이머 하나만 자고 있다), 일이 생기는 때에만 깨어 프레임을 돈다", () => {
    let clock = 1000;
    vi.spyOn(performance, "now").mockImplementation(() => clock);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame"] });
    const layer = snowLayer(document.createElement("canvas"), { rand: () => 0.5 });
    layer.set(V);
    const painted = clears;
    expect(vi.getTimerCount()).toBe(1); // 다음 일(살랑)까지 자는 타이머
    clock += 3000; vi.advanceTimersByTime(3000); // 살랑이기 전(3.5초 — rand 0.5)
    expect(clears).toBe(painted);
    clock += 1000; vi.advanceTimersByTime(1000); // 살랑이기 시작
    expect(clears).toBeGreaterThan(painted);
    layer.destroy();
  });
});

describe("목도리 살랑(drawSnowmanDeco 의 wind)", () => {
  const calls = (wind?: number) => {
    const log: [string, ...unknown[]][] = [];
    const ctx = new Proxy({} as Record<string, unknown>, { get: (t, k: string) => (k in t ? t[k] : (...a: unknown[]) => { log.push([k, ...a]); }), set: (t, k: string, v) => { t[k] = v; return true; } });
    const balls = [{ x: 100, y: 80, r: 24 }, { x: 100, y: 46, r: 18 }, { x: 100, y: 22, r: 13 }];
    drawSnowmanDeco(ctx as never, balls, 1, { eye: "#000", scarf: "#f0f", scarfLo: "#a0a", button: "#000" }, wind);
    return log;
  };
  it("바람이 없으면(0·생략) 변환 없이 예전 그대로 — 엔진이 쌓는 동안 그림이 한 점도 안 바뀐다", () => {
    for (const w of [undefined, 0]) expect(calls(w).filter(([k]) => ["save", "rotate", "translate", "restore"].includes(k))).toEqual([]);
  });
  it("바람이 불면 늘어진 끝이 매인 곳을 축으로 돌린다(방향이 바람 부호를 따른다)", () => {
    const rot = (w: number) => calls(w).filter(([k]) => k === "rotate").map(([, a]) => a as number);
    expect(rot(1)).toEqual([0.3]);
    expect(rot(-0.5)).toEqual([-0.15]);
    const log = calls(0.5).map(([k]) => k);
    expect(log.indexOf("save")).toBeLessThan(log.indexOf("rotate"));
    expect(log.indexOf("restore")).toBeGreaterThan(log.indexOf("rotate"));
  });
});

/**
 * 픽셀 모드(사용자 2026-12-21: "눈사람은 픽셀로 보였다가 완성 후에는 픽셀 모드가 혼자만 꺼지네"): 완성돼 남은 눈사람도 엔진이 쌓는 동안
 * 그린 것과 같은 도트·같은 격자로 그린다 — 엔진 소품 겹(neko-engine pixelLayer, PW)은 가로를 모니터 왼쪽 끝에서, 세로를 바닥선에서 칸 단위로 센다
 */
describe("픽셀 모드 — 남은 눈사람도 도트", () => {
  const reg = (S: number, anchor: number, floorY: number): [number, number, number, number] => [anchor - 220 * S, floorY - 300 * S, 440 * S, 330 * S];
  const geo = { W: 1000, H: 600, floorY: 560, S: 1 };
  const mod = (a: number, n: number) => ((a % n) + n) % n; // -0 도 0

  it("상자는 엔진과 같은 격자에 놓인다: 가로는 모니터 왼쪽 끝에서·세로는 바닥선에서 칸의 배수, 눈사람 둘레를 다 덮는다", () => {
    for (const [dpr, size, S, anchor] of [[2, "normal", 1, 500], [2, "large", 0.7, 333.3], [1, "small", 1.4, 80], [2, "small", 1, 990]] as const) {
      const g = { ...geo, S, floorY: 543.7 }, r = reg(S, anchor, g.floorY), b = pixelBox(g, r, dpr, size)!;
      expect(b.cell).toBe(pixelCell(S, dpr, size)); // 엔진(pixelCell)과 같은 한 칸
      expect(b.fine).toBe(pixelFine(S, dpr, size));
      expect(mod(b.x0, b.cell)).toBe(0);
      expect(mod(b.y0 - Math.round(g.floorY * dpr), b.cell)).toBe(0);
      expect(mod(b.w, b.cell)).toBe(0);
      expect(mod(b.h, b.cell)).toBe(0);
      expect(b.x0).toBeGreaterThanOrEqual(0);
      expect(b.y0).toBeGreaterThanOrEqual(0);
      expect(b.x0).toBeLessThanOrEqual(Math.max(0, r[0] * dpr) + 1e-9);
      expect(b.x0 + b.w).toBeGreaterThanOrEqual(Math.min(g.W * dpr, (r[0] + r[2]) * dpr) - 1e-9);
      expect(b.y0 + b.h).toBeGreaterThanOrEqual(Math.min(g.H * dpr, (r[1] + r[3]) * dpr) - 1e-9);
    }
  });

  it("기기 배율이 2 를 넘으면 엔진처럼 2 배율로 센다(엔진 캔버스는 최대 2배로 만들어 CSS 로 늘어난다) — 이 창 캔버스에는 그만큼 키워 얹는다", () => {
    const b = pixelBox(geo, reg(1, 500, 560), 3, "normal")!;
    expect(b.gd).toBe(2);
    expect(b.k).toBe(1.5);
    expect(b.cell).toBe(pixelCell(1, 2, "normal"));
  });

  it("모니터 밖이면 null", () => {
    expect(pixelBox(geo, [5000, 100, 400, 300], 2, "normal")).toBeNull();
  });

  // 캔버스마다 그림 기록을 따로 갖는 가짜 문맥: 숨은 캔버스에는 눈사람 자리에 불투명한 덩어리가 있다고 돌려준다
  type Log = { name: string; args: unknown[] }[];
  const logs = new Map<HTMLCanvasElement, Log>();
  const smoothing = new Map<HTMLCanvasElement, boolean[]>();
  function fakeContext(this: HTMLCanvasElement) {
    const cv = this, log: Log = [], sm: boolean[] = [];
    logs.set(cv, log); smoothing.set(cv, sm);
    const state: Record<string, unknown> = { canvas: cv };
    return new Proxy(state, {
      get: (t, k: string) => {
        if (k in t) return t[k];
        if (/Gradient$/.test(k)) return () => ({ addColorStop() {} });
        if (k === "getImageData") return (x: number, y: number, w: number, h: number) => {
          log.push({ name: k, args: [x, y, w, h] });
          const data = new Uint8ClampedArray(w * h * 4);
          for (let j = Math.floor(h * 0.3); j < Math.floor(h * 0.9); j++) for (let i = Math.floor(w * 0.4); i < Math.floor(w * 0.6); i++) { const q = (j * w + i) * 4; data[q] = data[q + 1] = data[q + 2] = 240; data[q + 3] = 255; }
          return { data, width: w, height: h };
        };
        if (k === "putImageData") return (...a: unknown[]) => { log.push({ name: k, args: a }); };
        return (...a: unknown[]) => { log.push({ name: k, args: a }); };
      },
      set: (t, k: string, v) => { if (k === "imageSmoothingEnabled") sm.push(v as boolean); t[k] = v; return true; },
    });
  }
  const names = (c: HTMLCanvasElement, n: string) => (logs.get(c) ?? []).filter((e) => e.name === n);
  const hiddenOf = (display: HTMLCanvasElement) => [...logs.keys()].find((c) => c !== display && names(c, "getImageData").length) ?? null;
  beforeEach(() => {
    logs.clear(); smoothing.clear();
    vi.stubGlobal("ImageData", class { constructor(public data: Uint8ClampedArray, public width: number, public height: number) {} });
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) { return (logs.has(this) ? (this as unknown as { __c: never }).__c : ((this as unknown as { __c: unknown }).__c = fakeContext.call(this))) as never; });
  });
  afterEach(() => { Object.defineProperty(window, "devicePixelRatio", { value: 1, configurable: true }); });
  const dpr = (v: number) => Object.defineProperty(window, "devicePixelRatio", { value: v, configurable: true });
  const mk = (cv: HTMLCanvasElement) => snowLayer(cv, { manual: true, rand: () => 0.5 });
  const P: SnowView = { ...V, pixel: "normal" };

  it("도트로: 숨은 캔버스에 그려 줄이고, 화면에는 칸이 또렷하게(보간 끔) 격자 칸 선에 맞춰 찍는다 — 원래 그림은 안 그린다", () => {
    dpr(2);
    const cv = document.createElement("canvas"), layer = mk(cv);
    layer.set(P);
    const hid = hiddenOf(cv)!;
    expect(hid).not.toBeNull();
    expect(names(hid, "getImageData")).toHaveLength(1);
    const blits = names(cv, "drawImage");
    expect(blits).toHaveLength(1); // 화면에 찍은 건 도트 그림 한 장뿐
    const [src, , , , , dx, dy, dw, dh] = blits[0].args as [HTMLCanvasElement, number, number, number, number, number, number, number, number];
    expect(src).not.toBe(cv);
    const cell = pixelCell(1, 2, "normal");
    expect(mod(dx, cell)).toBe(0); // 가로는 모니터 왼쪽 끝에서 칸의 배수
    expect(mod(dy - Math.round(560 * 2), cell)).toBe(0); // 세로는 바닥선에서 칸의 배수
    expect(dw).toBeGreaterThan(0);
    expect(dh).toBeGreaterThan(0);
    expect(smoothing.get(cv)).toContain(false);
    expect(names(cv, "fill").length + names(cv, "ellipse").length).toBe(0); // 화면 캔버스에 눈사람을 직접 그리지 않았다
    expect(names(hid, "ellipse").length).toBeGreaterThan(5); // 눈덩이·그림자는 숨은 캔버스에
  });

  it("끄면(pixel 없음·null) 예전 그대로: 숨은 캔버스도 도트 줄이기도 없이 화면에 직접 그린다", () => {
    dpr(2);
    for (const view of [V, { ...V, pixel: null }]) {
      logs.clear();
      const cv = document.createElement("canvas"), layer = mk(cv);
      layer.set(view);
      expect(hiddenOf(cv)).toBeNull();
      expect(names(cv, "getImageData")).toHaveLength(0);
      expect(names(cv, "ellipse").length).toBeGreaterThan(5);
    }
  });

  it("움직이는 중이 아니고 같은 모습이면 만들어 둔 도트 그림을 다시 찍기만 한다 — 새로 줄이지 않는다", () => {
    dpr(2);
    const cv = document.createElement("canvas"), layer = mk(cv);
    layer.set(P);
    const hid = hiddenOf(cv)!;
    expect(names(hid, "getImageData")).toHaveLength(1);
    layer.set({ ...P }); // 호스트가 같은 눈사람을 또 보냈다(선물이 바뀌는 때마다)
    layer.set({ ...P });
    expect(names(hid, "getImageData")).toHaveLength(1);
    expect(names(cv, "drawImage")).toHaveLength(3); // 찍기는 매번
    layer.set({ ...P, m: 0.9 }); // 녹기 시작하면 다시 만든다
    expect(names(hid, "getImageData")).toHaveLength(2);
  });

  it("움직이는 동안은 매 장 새로 만든다(살랑이는 목도리가 도트로도 움직인다)", () => {
    dpr(2);
    const cv = document.createElement("canvas"), layer = mk(cv);
    layer.set({ ...P, props: { nose: 1, tilt: 0, arm: [0.4, 0.4], scarf: true, stones: [0.3, 0.6] } });
    const hid = hiddenOf(cv)!;
    const before = names(hid, "getImageData").length;
    for (let i = 0; i < 160; i++) layer.step(0.05); // 8초: 3.5초쯤 살랑이기 시작(rand 0.5)
    expect(names(hid, "getImageData").length).toBeGreaterThan(before + 3); // 살랑·반짝이 있었던 만큼
  }, 20_000);

  it("켰다 끄면 격자 둘레에 남은 도트가 지워진다(전체를 지우고 원래 길로)", () => {
    dpr(2);
    const cv = document.createElement("canvas"), layer = mk(cv);
    layer.set(P);
    const clears0 = names(cv, "clearRect").length;
    layer.set(V);
    const full = names(cv, "clearRect").slice(clears0).some((c) => (c.args as number[]).join() === [0, 0, 1000, 600].join());
    expect(full).toBe(true);
    expect(names(cv, "ellipse").length).toBeGreaterThan(5);
  });

  it("부서질 때도 도트: 조각이 튀는 동안 도트 그림을 계속 새로 만든다(눈사람이 치워져도 크기 이름을 기억한다)", () => {
    dpr(2);
    const cv = document.createElement("canvas"), layer = mk(cv);
    layer.set(P);
    const hid = hiddenOf(cv)!, n0 = names(hid, "getImageData").length;
    expect(layer.hit(500, 536)).toBe("a");
    expect(names(hid, "getImageData").length).toBe(n0 + 1);
    for (let i = 0; i < 10; i++) layer.step(0.05);
    expect(names(hid, "getImageData").length).toBeGreaterThan(n0 + 5);
    expect(names(cv, "ellipse").length).toBe(0);
  });
});

/**
 * 끌어 옮기기·등장(사용자 2026-12-21: 트리·눈사람을 선물처럼 모니터에 붙이고 끌어서 옮긴다 · 안 보던 데스크탑에 눈사람이 갑자기 생기지 않게):
 * 눌러서 안 끌고 떼면 예전처럼 부서지고(호스트가 hit), 끌면 집어 들어 손을 따라오고, 놓으면 바닥으로 내려앉는다
 */
describe("끌어 옮기기와 등장", () => {
  const make = (o: Parameters<typeof snowLayer>[1] = {}) => {
    const onChange = vi.fn();
    return { onChange, layer: snowLayer(document.createElement("canvas"), { onChange, manual: true, rand: () => 0.5, ...o }) };
  };
  const run = (layer: ReturnType<typeof snowLayer>, sec: number, dt = 1 / 60) => { for (let t = 0; t < sec - 1e-9; t += dt) layer.step(dt); };
  const down = (layer: ReturnType<typeof snowLayer>) => expect(layer.grab(500, 536)).toBe(true); // 아래 눈덩이 가운데

  it("눌렀다 안 끌고 떼면(release) 아무 일 없다 — 부수는 건 호스트가 hit 로. 눈사람 밖은 못 잡는다", () => {
    const { layer } = make();
    layer.set(V);
    expect(layer.grab(100, 100)).toBe(false);
    down(layer);
    expect(layer.peek().held).toBe(false);
    expect(layer.release()).toBeNull();
    expect(layer.boxes()).toHaveLength(3);
  });

  it("끌면 집어 올려 손을 따라온다: 바닥에서 뜨고(그림자는 바닥에), 가는 쪽 반대로 기울고, 손을 따라 x 가 바뀐다. 잡은 점은 그대로(튀지 않는다)", () => {
    const { layer } = make();
    layer.set(V);
    down(layer);
    layer.move(505, 536); // 잡은 점 그대로 조금 — 집어 올린다
    expect(layer.peek()).toMatchObject({ held: true });
    run(layer, 0.4);
    const p0 = layer.peek();
    expect(p0.lift).toBeGreaterThan(5); // 바닥에서 조금 떴다
    expect(p0.x).toBeGreaterThan(499); expect(p0.x).toBeLessThan(510);
    for (let i = 0; i < 24; i++) { layer.move(505 + i * 14, 536 - i * 6); layer.step(1 / 60); } // 오른쪽 위로 끌어 간다
    const p1 = layer.peek();
    expect(p1.x).toBeGreaterThan(700);
    expect(p1.lift).toBeGreaterThan(80);
    expect(p1.tilt).toBeLessThan(-0.02); // 가는 쪽 반대로 기운다(위쪽이 뒤처진다)
    expect(layer.boxes()).toEqual([]); // 들고 있는 동안은 클릭 칸이 없다(Rust 가 놓을 때까지 받는다)
    run(layer, 1);
    expect(Math.abs(layer.peek().tilt)).toBeLessThan(0.02); // 멈추면 바로 선다
  });

  it("놓으면 그 자리 u 를 돌려주고 바닥으로 내려앉는다: 중력으로 떨어지고(lift 감소), 닿으면 납작해졌다 돌아오고 가루가 튀며, 다 서면 클릭 칸을 다시 알린다", () => {
    const { layer, onChange } = make();
    layer.set(V);
    down(layer);
    for (let i = 0; i < 10; i++) { layer.move(500 + i * 30, 536 - i * 20); run(layer, 0.03); }
    run(layer, 0.2);
    const r = layer.release()!;
    expect(r.id).toBe("a");
    expect(r.u).toBeCloseTo(layer.peek().x! / 1000, 1); // 손을 놓은 자리 그대로
    expect(layer.peek()).toMatchObject({ held: false, dropping: true });
    onChange.mockClear();
    const lifts: number[] = [];
    let squashed = 0, bits = 0;
    for (let i = 0; i < 120 && layer.peek().dropping; i++) { layer.step(1 / 60); const p = layer.peek(); lifts.push(p.lift); squashed = Math.max(squashed, p.squash); bits = Math.max(bits, p.bits); }
    expect(lifts[0]).toBeGreaterThan(lifts[5]); // 내려온다
    expect(lifts[lifts.length - 1]).toBe(0);
    expect(squashed).toBeGreaterThan(0.03); // 닿는 순간 눈이 납작해진다
    expect(bits).toBeGreaterThan(3); // 가루가 튄다
    expect(layer.peek()).toMatchObject({ dropping: false, squash: 0, lift: 0 });
    expect(onChange).toHaveBeenCalled(); // 선 자리로 클릭 칸을 다시 알린다
    const [b0] = layer.boxes();
    expect(b0[0] + b0[2] / 2).toBeCloseTo(r.u * 1000); // 칸이 선 자리에
  });

  it("화면이 늦게 그려져도(한 걸음 45~50ms — 도트 모드·바쁜 맥) 내려앉은 눈사람이 점점 크게 출렁이지 않고 선다(사용자 2026-12-23: 옮기니 출렁이며 커지다 깨졌다)", () => {
    for (const dt of [0.045, 0.05, 0.2]) {
      const { layer } = make();
      layer.set(V);
      down(layer);
      for (let i = 0; i < 10; i++) { layer.move(500 + i * 30, 536 - i * 20); run(layer, 0.03); }
      layer.release();
      let peak = 0;
      for (let i = 0; i < 80 && layer.peek().dropping; i++) { layer.step(dt); peak = Math.max(peak, Math.abs(layer.peek().squash)); }
      expect(peak, `한 걸음 ${dt}s`).toBeLessThanOrEqual(0.14); // 닿는 순간의 납작함보다 커지지 않는다
      expect(layer.peek(), `한 걸음 ${dt}s`).toMatchObject({ dropping: false, squash: 0, lift: 0 });
    }
  });

  it("놓은 자리는 메인 창이 저장한 값이 올 때까지 그대로 서 있는다(옛 자리로 튀지 않는다) — 같은 u 가 오면 넘겨받고, 안 오면 2.5초 뒤 저장된 자리로", () => {
    const { layer } = make();
    layer.set(V);
    down(layer); layer.move(600, 536); run(layer, 0.3);
    const r = layer.release()!;
    run(layer, 1.5);
    const x = layer.peek().x!;
    layer.set(V); // 호스트가 옛 자리 그대로 한 번 더 보냈다(아직 저장 전)
    expect(layer.peek().x).toBeCloseTo(x, 3);
    layer.set({ ...V, u: r.u }); // 저장됐다
    expect(layer.peek().x).toBeCloseTo(r.u * 1000, 1);
    // 안 오면
    const b = make().layer;
    b.set(V); b.grab(500, 536); b.move(600, 536); run(b, 0.3); b.release(); run(b, 3);
    expect(b.peek().x).toBeCloseTo(500, 1);
  });

  it("움직임 줄이기면 집어 들어도 뜨지 않고 놓으면 바로 선다(순간이동은 아니고 그 자리에 선다)", () => {
    const { layer } = make({ still: () => true });
    layer.set(V);
    down(layer); layer.move(640, 480);
    expect(layer.peek().lift).toBeGreaterThan(0); // 손을 따라(움직임 줄이기라도 끄는 건 사용자가 한다)
    layer.release();
    run(layer, 0.2);
    expect(layer.peek()).toMatchObject({ dropping: false, lift: 0 });
    expect(layer.peek().x).toBeCloseTo(640, 0);
  });

  it("다른 모니터로 건너가면(leave) 부서지지 않고 조용히 사라진다. 메인 창이 치우기 전에 같은 눈사람이 다시 와도 안 그리고, null 이 오면 다시 그린다", () => {
    const { layer } = make();
    layer.set(V);
    down(layer); layer.move(700, 500); run(layer, 0.2);
    layer.leave();
    expect(layer.peek().bits).toBe(0);
    expect(layer.peek().ghost).toBe(false);
    expect(layer.boxes()).toEqual([]);
    layer.set(V); // 옛 자리로 한 번 더(메인 창이 아직 모른다)
    expect(layer.boxes()).toEqual([]);
    layer.set(null); // 메인 창이 알아챘다
    layer.set(V); // 나중에 이 모니터로 다시 돌아왔다
    expect(layer.boxes()).toHaveLength(3);
  });

  it("모니터를 넘는 동안 두 창이 같은 몸을 그린다(visit): 저쪽에 있던 자리에서 이어지고, 놓으면 들려 있던 높이에서 내려앉고, 도로 데려가면 바로 치운다(사용자 2026-12-30)", () => {
    const { layer: from } = make(), { layer: to } = make(), N: [number, number, number, number, number] = [1000, 0, 1600, 900, 860], there = { ...V, W: 1600, H: 900, floorY: 860 };
    from.set(V); to.set(null); down(from); from.move(940, 300); run(from, 0.5);
    const show = (x: number, y: number, on?: typeof N) => { from.move(x, y, on); const h = from.holding()!; to.visit(there, { from: [h.from[0] - 1000, h.from[1]], to: [h.to[0] - 1000, h.to[1]] }); };
    show(1300, 300, N); const x0 = from.peek().x!; expect(x0).toBeLessThan(1000);
    for (let i = 0; i < 30; i++) { expect(to.peek().x! + 1000).toBeCloseTo(from.peek().x!, 3); expect(860 - to.peek().lift).toBeCloseTo(560 - from.peek().lift, 3); from.step(1 / 60); to.step(1 / 60); if (i % 5 === 4) show(1300 + i * 4, 300, N); }
    expect(to.peek().x).toBeGreaterThan(300);
    to.set(null); expect(to.peek().x).toBeGreaterThan(300); // 메인 창은 아직 저쪽 것으로 안다
    const lift = to.peek().lift; to.hint({ id: "a", x: 420, lift: 9 }); to.set({ ...there, u: 420 / 1600 });
    expect(to.peek()).toMatchObject({ held: false, dropping: true, growing: false, bits: 0 }); expect(to.peek().lift).toBeCloseTo(lift, 3);
    run(to, 2); expect(to.peek()).toMatchObject({ dropping: false, lift: 0 }); expect(to.peek().x).toBeCloseTo(420, 0); expect(to.boxes()).toHaveLength(3);
    const { layer: back } = make(); back.set(null); back.visit(there, { from: [-20, 300], to: [80, 300] }); run(back, 0.1); back.unvisit(); expect(back.peek()).toMatchObject({ x: null, held: false, ghost: false, bits: 0 });
  });

  it("다른 모니터에서 끌려 온 눈사람(hint)은 놓은 높이에서 내려앉는다 — 눈사람이 먼저 와도, 알림이 먼저 와도. 한참 지난 알림은 버린다", () => {
    for (const hintFirst of [true, false]) {
      const { layer } = make();
      layer.set(null);
      if (hintFirst) layer.hint({ id: "a", x: 300, lift: 200 });
      layer.set({ ...V, u: 0.3 });
      if (!hintFirst) layer.hint({ id: "a", x: 300, lift: 200 });
      expect(layer.peek()).toMatchObject({ dropping: true, growing: false });
      expect(layer.peek().lift).toBeGreaterThan(150);
      expect(layer.peek().x).toBeCloseTo(300, 0);
      run(layer, 2);
      expect(layer.peek()).toMatchObject({ dropping: false, lift: 0 });
    }
    const { layer } = make();
    vi.spyOn(performance, "now").mockReturnValue(0);
    layer.hint({ id: "a", x: 300, lift: 200 });
    vi.spyOn(performance, "now").mockReturnValue(10_000); // 3초가 넘었다
    layer.set({ ...V, u: 0.3 });
    expect(layer.peek().dropping).toBe(false);
  });

  it("방금 쌓은(hold) 눈사람이 처음 나타날 때는 눈덩이가 아래부터 차례로 자라고 꾸밈이 나온다(고양이 창이 안 보이는 데스크탑에서 갑자기 생기지 않게). 창이 새로 떠서 서 있던 것·움직임 줄이기·같은 눈사람의 갱신은 그냥 선다", () => {
    const { layer } = make();
    layer.set({ ...V, hold: true });
    expect(layer.peek().growing).toBe(true);
    const w = () => layer.boxes().map((b) => b[2]); // 눈덩이마다 지름
    expect(w()[0]).toBeLessThan(10); // 처음엔 아주 작다
    run(layer, 0.3);
    const mid = w();
    expect(mid[0]).toBeGreaterThan(30); // 아래 눈덩이가 먼저 자란다
    expect(mid[2]).toBeLessThan(mid[0] * 0.3); // 위 눈덩이는 아직
    expect(layer.peek().bits).toBeGreaterThan(0); // 눈 가루가 내려앉는다
    run(layer, 1.6);
    expect(layer.peek().growing).toBe(false);
    expect(w()).toEqual([48, 36, 26]); // 다 자랐다
    layer.set({ ...V, hold: true, m: 0.9 }); // 같은 눈사람의 갱신
    expect(layer.peek().growing).toBe(false);
    for (const [view, o] of [[V, {}], [{ ...V, hold: true }, { still: () => true }]] as [SnowView, Parameters<typeof snowLayer>[1]][]) {
      const m = make(o).layer;
      m.set(view);
      expect(m.peek().growing).toBe(false);
      expect(m.boxes().map((b) => b[2])).toEqual([48, 36, 26]);
    }
  });
});
