// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createNeko, type NekoController } from "./neko-engine";

/**
 * 새 놀이 둘(사용자 결정 2026-12-15). 그림은 안 본다(jsdom) — 상태와 자리만.
 * - 비눗방울: 막대로 불고, 닿는 방울은 앞발로 톡. 사용자가 방울을 누르면 그 순간 터진다(잡기와 안 섞인다). 떠 있는 수엔 상한이 있고,
 *   그림판 끝을 안 넘는다. 움직임 줄이기면 물방울 없이 사라진다
 *   크고 화려하게(사용자 2026-12-16): 큰 방울·작은 방울이 섞이고, 막 무늬는 한 번 구워 돌려 쓰고, 큰 반사광이 가끔 별처럼 반짝인다
 * - 상자 뒤지기: 종이 석 장 다음엔 장난감이 튀어나와 바로 이어 논다(처음 종이 공, 다음 태엽 쥐). 활동은 그대로 dig. 다 놀면 장난감은 치워지고
 *   상자가 다시 나와 뒤지기를 잇는다. 놀 자리가 없는 좁은 데선 종이만
 */
type Box = [number, number, number, number];
type Toy = { kind: "ball" | "mouse"; st: "fly" | "floor" | "held"; x: number; y: number; t: number; hits: number };
type Act = { key: string; ph?: string; tap?: { u: number } | null; toy?: Toy | null; props: unknown[] };
type Engine = NekoController & {
  step(n: number): void; draw(): void; walkTo(x: number): void; readonly S: number; readonly W: number; readonly floorY: number; readonly leftovers: number;
  readonly cat: { x: number; y: number; mode: string; act: Act | null };
  readonly bubbles: { x: number; y: number; r: number; R: number; glint: number; spin: number }[];
  debug: { edges(): { pane: Box; items: { what: string; box: Box; alpha: number }[] }; readonly bubbleBakes: number };
};
const DT_MS = 1000 / 120;
let now = 0, calm = false;

beforeEach(() => {
  now = 1000; calm = false;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.stubGlobal("matchMedia", () => ({ get matches() { return calm; }, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("Path2D", class { constructor() { return new Proxy(this, { get: () => () => {} }); } });
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (t, k: string) => k in t ? t[k]
      : /ImageData$/.test(k) ? (...n: number[]) => ({ data: new Uint8ClampedArray(4 * n.slice(-2).reduce((a, b) => a * Math.max(1, b), 1)).fill(255) })
      : /Gradient$/.test(k) ? () => ({ addColorStop() {} })
      : k === "measureText" ? () => ({ width: 10 }) : k === "createPattern" ? () => ({ setTransform() {} })
      : k === "getTransform" ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 })
      : () => {},
    set: (t, k: string, v) => { t[k] = v; return true; },
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
  HTMLCanvasElement.prototype.setPointerCapture = () => {};
  let seed = 11;
  vi.spyOn(Math, "random").mockImplementation(() => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

/** 방(앱 패널) w×h, 또는 마당(world — 고양이 둘레만 그리는 그림판) */
function stage(w: number, h = 320, world = false) {
  const cv = document.createElement("canvas");
  let n: Engine;
  if (world) {
    Object.assign(window, { innerWidth: 1400, innerHeight: 900 });
    n = createNeko(cv, { transparent: true, world: true, scale: 1 }) as Engine;
    n.setGround(840);
  } else {
    cv.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: w, bottom: h, width: w, height: h, toJSON() {} });
    n = createNeko(cv, { wander: false }) as Engine;
  }
  n.setWander(false); n.setChase(false); n.step(240);
  const point = (type: string, x: number, y: number) =>
    cv.dispatchEvent(Object.assign(new MouseEvent(type, { clientX: x, clientY: y }), { pointerId: 1, pointerType: "mouse" }));
  /** 한 스텝씩, ok 가 될 때까지(못 되면 false) */
  const until = (ok: () => unknown, sec = 60, each?: () => void) => { for (let i = 0; i < sec * 120; i++) { if (ok()) return true; n.step(1); now += DT_MS; each?.(); } return !!ok(); };
  /** 보이는 것(what 이 pre 로 시작) 가운데 그림판 밖으로 나간 것 */
  const outside = (pre: string) => {
    const E = n.debug.edges(), [x0, x1, y0, y1] = E.pane;
    return E.items.filter((it) => it.what.startsWith(pre) && it.alpha > 0.001 && (it.box[0] < x0 - 1 || it.box[2] > x1 + 1 || it.box[1] < y0 - 1 || it.box[3] > y1 + 1))
      .map((it) => `${it.what} ${it.box.map(Math.round)} / 그림판 ${E.pane.map(Math.round)}`);
  };
  return { n, c: n.cat, point, until, outside };
}

describe("비눗방울", { timeout: 120_000 }, () => {
  test("불면 방울이 뜨고, 닿는 방울은 앞발로 톡. 떠 있는 수는 상한(넓은 자리 8·좁은 자리 5) 안, 끝나면 남은 방울도 제 수명에 사라진다", () => {
    for (const [w, cap] of [[640, 8], [360, 5]] as const) {
      const { n, c, until } = stage(w);
      n.act("bubbles");
      let most = 0, pawPops = 0, before = 0, u = -1;
      until(() => false, 40, () => {
        const k = n.bubbles.length, tap = c.act!.tap;
        if (k < before && u >= 0 && u < 0.2 && (!tap || tap.u >= 0.2)) pawPops++; // 앞발이 닿는 순간(0.2초) 줄었다
        most = Math.max(most, k); before = k; u = tap ? tap.u : -1;
      });
      expect(n.activity).toBe("bubbles");
      expect(most).toBeGreaterThanOrEqual(3); expect(most).toBeLessThanOrEqual(cap);
      expect(pawPops).toBeGreaterThanOrEqual(1);
      n.act(null);
      until(() => false, 10);
      expect(n.bubbles.length).toBe(0); expect(n.leftovers).toBe(0); // 막대도 방울도 안 남는다
    }
  });

  test("방울을 누르면 그 순간 터진다 — 잡기로 안 넘어가고, 고양이를 눌러 끌면 지금처럼 잡기. 마당 창은 hitDecor 로 방울 자리를 안다", () => {
    const { n, c, point, until } = stage(640);
    n.act("bubbles");
    expect(until(() => n.bubbles.length >= 3, 10)).toBe(true);
    const b = n.bubbles[n.bubbles.length - 1], k = n.bubbles.length;
    expect(n.hitDecor(b.x, b.y)).toBe("play:bubble");
    point("pointerdown", b.x, b.y);
    expect(n.bubbles.length).toBe(k - 1); // 누르는 순간
    now += 250; point("pointermove", b.x + 12, b.y - 12); until(() => false, 0.2); point("pointerup", b.x + 12, b.y - 12);
    expect(c.mode).not.toBe("grabbed"); expect(n.activity).toBe("bubbles");
    expect(n.debug.edges().items.some((it) => it.what === "drop")).toBe(true); // 작은 물방울
    // 고양이 몸(방울 없는 자리)을 눌러 끌면 잡기
    expect(until(() => n.hit(c.x, c.y) && n.hitDecor(c.x, c.y) === null, 10)).toBe(true);
    const left = n.bubbles.length, [x, y] = [c.x, c.y];
    point("pointerdown", x, y);
    expect(n.bubbles.length).toBe(left);
    now += 250; point("pointermove", x + 14, y - 14); until(() => false, 0.1);
    expect(c.mode).toBe("grabbed");
    point("pointerup", x + 14, y - 14);
  });

  test("움직임 줄이기: 물방울 없이 방울만 사라진다", () => {
    calm = true;
    const { n, point, until } = stage(640);
    n.act("bubbles");
    expect(until(() => n.bubbles.length >= 2, 10)).toBe(true);
    const b = n.bubbles[0], k = n.bubbles.length;
    point("pointerdown", b.x, b.y);
    expect(n.bubbles.length).toBe(k - 1);
    expect(n.debug.edges().items.some((it) => it.what === "drop" || it.what === "twinkle")).toBe(false); // 물방울도 반짝이도 없다
    // 막은 안 돌고(방울마다 제 각에 멈춤) 반사광도 안 반짝인다
    const R = n.bubbles[0].R, me = () => n.bubbles.find((o) => o.R === R), spin = me()!.spin;
    let lit = 0, seen = 0;
    until(() => !me(), 3, () => { const o = me(); if (!o) return; seen++; if (o.glint > 0) lit++; expect(o.spin).toBe(spin); });
    expect(seen).toBeGreaterThan(60); expect(lit).toBe(0);
  });

  test("큰 방울(15~21)·작은 방울(7~12)이 섞이고, 막 무늬는 한 번만 굽는다 — 포인트 색·테마가 바뀔 때만 다시", () => {
    const { n, until } = stage(640);
    n.act("bubbles");
    const sizes = new Set<number>();
    until(() => false, 60, () => { for (const b of n.bubbles) sizes.add(b.R / n.S); });
    const all = [...sizes];
    expect(all.length).toBeGreaterThan(20);
    expect(Math.min(...all)).toBeGreaterThanOrEqual(7); expect(Math.max(...all)).toBeLessThanOrEqual(21);
    expect(all.some((v) => v <= 12)).toBe(true); expect(all.some((v) => v >= 15)).toBe(true); expect(all.some((v) => v > 12 && v < 15)).toBe(false);
    expect(n.debug.bubbleBakes).toBe(0); // 아직 안 그렸다
    expect(until(() => n.bubbles.length >= 2, 10)).toBe(true);
    for (let i = 0; i < 60; i++) { n.step(1); n.draw(); }
    expect(n.debug.bubbleBakes).toBe(1); // 방울이 여럿이고 프레임이 흘러도 한 번
    n.setTheme({ dark: true, accent: "#3f8fe0" });
    expect(until(() => n.bubbles.length >= 1, 10)).toBe(true);
    n.draw(); n.draw();
    expect(n.debug.bubbleBakes).toBe(2);
  });

  test("큰 반사광은 방울마다 1.9초에 한 번, 0.75초쯤 반짝이고, 막은 천천히 돈다", () => {
    const { n, until } = stage(640);
    n.act("bubbles");
    const seen = new Map<number, { was: number; rise: number[]; on: number; lens: number[]; spin0: number; t0: number; spin: number; t: number }>();
    let t = 0;
    until(() => false, 40, () => {
      t += 1 / 120;
      for (const b of n.bubbles) {
        let o = seen.get(b.R);
        if (!o) seen.set(b.R, (o = { was: b.glint, rise: [], on: 0, lens: [], spin0: b.spin, t0: t, spin: b.spin, t }));
        if (b.glint > 0 && o.was === 0) { o.rise.push(t); o.on = 0; }
        if (b.glint > 0) o.on++; else if (o.was > 0 && o.rise.length) o.lens.push(o.on / 120);
        o.was = b.glint; o.spin = b.spin; o.t = t;
      }
    });
    const gaps = [...seen.values()].flatMap((o) => o.rise.slice(1).map((v, i) => v - o.rise[i])), lens = [...seen.values()].flatMap((o) => o.lens);
    expect(gaps.length).toBeGreaterThan(5); expect(lens.length).toBeGreaterThan(5);
    for (const g of gaps) expect(g).toBeCloseTo(1.9, 1);
    for (const l of lens) { expect(l).toBeGreaterThan(0.7); expect(l).toBeLessThan(0.8); }
    const turned = [...seen.values()].filter((o) => o.t - o.t0 > 1).map((o) => (o.spin - o.spin0) / (o.t - o.t0));
    expect(turned.length).toBeGreaterThan(3);
    for (const w of turned) expect(w).toBeCloseTo(0.45, 2);
  });

  test("마당: 방울은 그림판 끝을 안 넘는다 — 노는 동안에도, 끝내고 고양이가 걸어가 그림판이 옮겨져도(끝 전에 옅어진다)", () => {
    const { n, c, until, outside } = stage(0, 0, true);
    const bad = new Set<string>();
    let seen = 0;
    const look = () => { seen += n.bubbles.length; for (const s of outside("bubble")) bad.add(s); };
    n.act("bubbles");
    until(() => false, 30, look);
    n.act(null); n.walkTo(c.x + 500);
    until(() => false, 8, look);
    expect(seen).toBeGreaterThan(0);
    expect([...bad].slice(0, 5)).toEqual([]);
  });
});

describe("상자에서 나온 장난감", { timeout: 120_000 }, () => {
  test("뒤지다 종이 공이 튀어나와 톡톡 굴리고, 다음엔 태엽 쥐를 쫓다 덮친다 — 활동은 내내 dig, 다 놀면 치워지고 상자가 다시 나온다", () => {
    const { n, c, until } = stage(640);
    const labels: string[] = [];
    n.on("label", (l) => labels.push(l));
    const toy = () => c.act?.toy ?? null, dig = () => { expect(n.activity).toBe("dig"); };
    n.act("dig");
    // 종이 공
    expect(until(toy)).toBe(true); dig();
    expect(toy()!.kind).toBe("ball"); expect(toy()!.st).toBe("fly"); expect(c.act!.props.length).toBe(2); // 날아오는 동안 상자는 그대로
    expect(until(() => toy()?.st === "floor", 5)).toBe(true);
    expect(c.act!.props.length).toBe(0); // 상자는 쏙
    let hits = 0;
    expect(until(() => !toy(), 40, () => { hits = Math.max(hits, toy()?.hits ?? 0); })).toBe(true); dig();
    expect(hits).toBeGreaterThanOrEqual(4); // 톡톡 네 번
    until(() => false, 1.5);
    expect(c.mode).toBe("act"); expect(c.act!.props.length).toBe(2); expect(n.leftovers).toBe(0); // 다시 뒤진다: 상자가 나왔고 공은 안 남았다
    // 태엽 쥐
    expect(until(toy)).toBe(true); dig();
    expect(toy()!.kind).toBe("mouse");
    const modes = new Set<string>();
    expect(until(() => toy()?.st === "held", 40, () => modes.add(c.mode))).toBe(true); dig();
    expect(modes.has("crouch")).toBe(true); expect(modes.has("air")).toBe(true); // 엉덩이 씰룩 → 덮침
    expect(until(() => !toy(), 5)).toBe(true);
    until(() => false, 1.5);
    expect(c.mode).toBe("act"); expect(c.act!.props.length).toBe(2); expect(n.leftovers).toBe(0);
    expect(labels).toContain("종이 공 굴리는 중"); expect(labels).toContain("태엽 쥐 쫓는 중"); expect(labels[labels.length - 1]).toBe("상자 뒤지는 중");
    // 놀다가 그만두면 장난감도 치워진다. 다음 뒤지기는 처음처럼 그 자리에서
    expect(until(() => toy()?.st === "floor")).toBe(true);
    n.act(null);
    expect(c.act).toBeNull();
    until(() => false, 1);
    expect(n.leftovers).toBe(0);
    n.act("dig"); until(() => false, 1);
    expect(c.mode).toBe("act");
  });

  test("마당: 장난감은 그림판 끝을 안 넘는다. 좁은 자리(사이드바 220)에선 종이만 나온다", () => {
    const y = stage(0, 0, true), bad = new Set<string>(), kinds = new Set<string>();
    y.n.act("dig");
    y.until(() => kinds.size === 2 && !y.c.act?.toy, 110, () => { const t = y.c.act?.toy; if (t) kinds.add(t.kind); for (const s of y.outside("toy")) bad.add(s); });
    expect([...kinds].sort()).toEqual(["ball", "mouse"]);
    expect([...bad].slice(0, 5)).toEqual([]);
    const s = stage(220, 300);
    let any = false;
    s.n.act("dig");
    s.until(() => false, 40, () => { any ||= !!s.c.act?.toy; });
    expect(any).toBe(false); expect(s.n.activity).toBe("dig");
  });
});
