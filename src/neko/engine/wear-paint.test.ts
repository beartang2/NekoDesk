// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createNeko, type NekoController } from "./neko-engine";
import { WEAR_FRAME, WEAR_TAIL_AT, wearBox } from "./wear-frame";

/**
 * 입은 것 그리기(docs/neko-wear-look.md): 자리마다 미리 그린 한 장을 그 부위의 변환 그대로 찍는다 — 머리 것은 머리 좌표, 몸·목 것은
 * 몸통 좌표, 꼬리 것은 꼬리 길을 따라간다. 몸에 입는 것은 몸통 외곽으로 오려 낸다. 매 프레임에 도형을 다시 그리지 않는다.
 * 그림 자체는 안 본다(jsdom) — 무엇을 어떤 차례·변환으로 찍는지만. 실제 픽셀은 qa 화면에서 본다
 */
type Engine = NekoController & {
  readonly cat: { face: number; turn: { x: number; target: number }; mode: string; rot: number };
  step(n: number): void; draw(): void; resize(): void;
  readonly S: number;
  debug: { H2W(x: number, y: number): [number, number]; L2W(x: number, y: number): [number, number]; tailSamples(): [number, number, number][]; bodyWorld(): [number, number][] };
};
type Call = { k: string; a: unknown[]; xf: number[] };

let log: Call[] = [], made: HTMLCanvasElement[] = [], sets: string[] = [];
beforeEach(() => {
  log = []; made = []; sets = [];
  vi.spyOn(Math, "random").mockReturnValue(0.5);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("devicePixelRatio", 2);
  vi.stubGlobal("Path2D", class { tag = "path"; constructor() { return new Proxy(this, { get: (t, k) => (k === "tag" ? "path" : () => {}) }); } });
  const make = document.createElement.bind(document);
  vi.spyOn(document, "createElement").mockImplementation(((tag: string) => { const el = make(tag); if (tag === "canvas") made.push(el as HTMLCanvasElement); return el; }) as never);
  // 그리는 호출을 그때의 변환과 함께 적는다
  let xf = [1, 0, 0, 1, 0, 0];
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (t, k: string) => k in t ? t[k]
      : /ImageData$/.test(k) ? (...n: number[]) => ({ data: new Uint8ClampedArray(4 * n.slice(-2).reduce((a, b) => a * Math.max(1, b), 1)).fill(255) })
      : /Gradient$/.test(k) ? () => ({ addColorStop() {} })
      : k === "measureText" ? () => ({ width: 10 }) : k === "createPattern" ? () => ({ setTransform() {} })
      : k === "getTransform" ? () => ({ a: xf[0], b: xf[1], c: xf[2], d: xf[3], e: xf[4], f: xf[5] })
      : (...a: unknown[]) => { if (k === "setTransform") xf = a as number[]; log.push({ k, a, xf: [...xf] }); },
    set: (t, k: string, v) => { sets.push(k); t[k] = v; return true; },
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const shape = (c: string) => ({ v: 1, parts: [{ t: "rrect", x: 0, y: -16, w: 20, h: 20, rad: 2, rot: 0, c }] });
const ALL = { head: shape("red"), neck: shape("blue"), body: shape("teal"), tail: shape("pink") };

function engine(wear: Record<string, unknown> | null = ALL) {
  const n = createNeko(document.createElement("canvas"), { wander: false }) as Engine;
  n.pause(); n.step(120);
  const before = made.length;
  if (wear) n.setWear(wear);
  log = []; sets = [];
  n.draw();
  return { n, tex: made.slice(before) };
}
/** 이번에 찍은 그림들(drawImage)과 그때의 변환·찍은 로컬 상자 */
const images = () => log.filter((c) => c.k === "drawImage").map((c) => ({ cv: c.a[0] as HTMLCanvasElement, box: c.a.slice(1) as number[], xf: c.xf, at: log.indexOf(c) }));
/** 변환이 로컬 점을 보내는 곳(DPR 2 로 나눈 세계 좌표) */
const map = (xf: number[], x: number, y: number) => [(xf[0] * x + xf[2] * y + xf[4]) / 2, (xf[1] * x + xf[3] * y + xf[5]) / 2];
const near = (a: number[], b: number[], eps = 0.01) => { expect(Math.abs(a[0] - b[0])).toBeLessThan(eps); expect(Math.abs(a[1] - b[1])).toBeLessThan(eps); };

describe("자리마다 한 장", () => {
  it("입은 자리마다 그림 한 장을 미리 그려 두고, 프레임마다 그 한 장씩만 찍는다. 안 입었으면 아무것도 안 찍는다", () => {
    const bare = engine(null);
    expect(bare.tex).toHaveLength(0);
    const bareImages = images().length; // 털 무늬(몸·머리) 등
    const { tex } = engine();
    expect(tex).toHaveLength(4);
    expect(images().filter((i) => tex.includes(i.cv))).toHaveLength(4);
    expect(images().length).toBe(bareImages + 4);
    const one = engine({ head: shape("red") });
    expect(one.tex).toHaveLength(1);
    expect(images().filter((i) => one.tex.includes(i.cv))).toHaveLength(1);
  });

  it("그림의 로컬 상자는 그 자리의 칸 전체(wearBox)다", () => {
    const { tex } = engine();
    const boxes = images().filter((i) => tex.includes(i.cv)).map((i) => i.box.join(","));
    for (const slot of ["head", "neck", "body", "tail"] as const) { const b = wearBox(slot); expect(boxes).toContain([b.x0, b.y0, b.w, b.h].join(",")); }
  });

  it("매 프레임 비용: 다시 그릴 때 새 그림을 만들지 않고, 도형도 다시 그리지 않는다(흐림 shadowBlur 를 더 걸지 않는다)", () => {
    const bare = engine(null);
    const blur = (n: Engine) => { sets = []; log = []; n.draw(); return sets.filter((k) => k === "shadowBlur").length; };
    const bareBlur = blur(bare.n), barePaths = log.filter((c) => c.k === "fill").length;
    const worn = engine();
    const count = made.length;
    for (let i = 0; i < 5; i++) { worn.n.step(4); worn.n.draw(); }
    expect(made.length).toBe(count);
    expect(blur(worn.n)).toBe(bareBlur);
    expect(log.filter((c) => c.k === "fill").length).toBe(barePaths); // 칠하기(fill)도 안 는다 — 찍기(drawImage)뿐
  });

  it("입은 것·크기·화면 배율이 바뀔 때와 그림을 잃었을 때만 다시 만든다", () => {
    const { n, tex } = engine();
    const count = () => made.length;
    let c0 = count();
    n.setWear({ head: shape("gold") }); n.draw();
    expect(count()).toBe(c0 + 1); // 입은 것이 바뀜: 그 한 장만
    c0 = count();
    n.draw(); expect(count()).toBe(c0);
    vi.stubGlobal("devicePixelRatio", 1); n.resize(); n.draw();
    expect(count()).toBe(c0 + 1); // 화면 배율이 바뀜: 입은 한 장을 다시
    c0 = count();
    n.repaint(); n.draw(); // iOS 가 그림을 버렸다(메모리 경고 뒤 호스트가 부른다)
    expect(count()).toBe(c0 + 1);
    expect(tex).toHaveLength(4);
  });
});

describe("기준을 따라간다", () => {
  const wearImages = (tex: HTMLCanvasElement[]) => { const by: Record<string, ReturnType<typeof images>[number]> = {}; for (const i of images()) { const k = tex.indexOf(i.cv); if (k >= 0) by[["head", "neck", "body", "tail"][k]] = i; } return by; };

  it("머리 것은 머리 좌표(H2W), 몸·목 것은 몸통 좌표(L2W) 그대로 — 서기·앉기·왼쪽 보기에서도", () => {
    for (const setup of [(_n: Engine) => {}, (n: Engine) => { n.setPose("sit"); n.step(400); }, (n: Engine) => { n.cat.face = -1; n.cat.turn.x = -1; n.cat.turn.target = -1; n.step(30); }]) {
      const { n, tex } = engine();
      setup(n); log = []; n.draw();
      const w = wearImages(tex);
      for (const [x, y] of [[0, 0], [10, -20], [-15, 8]]) {
        near(map(w.head.xf, x, y), n.debug.H2W(x, y));
        near(map(w.body.xf, x, y), n.debug.L2W(x, y));
        near(map(w.neck.xf, x, y), n.debug.L2W(x, y));
      }
    }
  });

  it("왼쪽을 보면 머리·몸 것도 좌우가 뒤집힌다", () => {
    const { n, tex } = engine();
    const right = wearImages(tex).head.xf[0];
    n.cat.face = -1; n.cat.turn.x = -1; n.cat.turn.target = -1; n.step(30); log = []; n.draw();
    expect(Math.sign(wearImages(tex).head.xf[0])).toBe(-Math.sign(right));
  });

  it("꼬리 것은 꼬리 길 위 그 자리(WEAR_TAIL_AT)에 붙고, 칸의 위쪽이 꼬리 끝 쪽을 본다. 크기는 고양이 크기(S)", () => {
    const { n, tex } = engine();
    const xf = wearImages(tex).tail.xf, ts = n.debug.tailSamples(), i = Math.round((ts.length - 1) * WEAR_TAIL_AT);
    near(map(xf, 0, 0), [ts[i][0], ts[i][1]]);
    const up = map(xf, 0, -1), o = map(xf, 0, 0), dir = [up[0] - o[0], up[1] - o[1]];
    const tip = [ts[i + 1][0] - ts[i - 1][0], ts[i + 1][1] - ts[i - 1][1]], len = Math.hypot(tip[0], tip[1]);
    near([dir[0] / n.S, dir[1] / n.S], [tip[0] / len, tip[1] / len], 0.001);
    expect(WEAR_FRAME.tail.oy).toBe(16); // 칸 가운데(y -16)가 꼬리에 붙는다
  });
});

describe("가림 순서와 몸 옷 자르기", () => {
  it("꼬리 것 → 몸 것 → 목 것 → 머리 것 순서로 찍는다: 꼬리 것은 몸 뒤, 목 것은 머리 밑, 머리 것은 머리 위", () => {
    const { tex } = engine();
    const at = (k: number) => images().find((i) => i.cv === tex[k])!.at; // 0 머리 1 목 2 몸 3 꼬리(만든 차례)
    expect(at(3)).toBeLessThan(at(2));
    expect(at(2)).toBeLessThan(at(1));
    expect(at(1)).toBeLessThan(at(0));
    // 머리 것은 머리 무늬(바로 앞의 drawImage) 다음, 목 것은 머리 무늬보다 먼저
    const all = images(), headTex = all[all.findIndex((i) => i.cv === tex[0]) - 1];
    expect(tex.includes(headTex.cv)).toBe(false);
    expect(at(1)).toBeLessThan(headTex.at);
  });

  it("몸에 입는 것은 오려 내기(clip) 안에서만 찍는다 — save · clip(경로) · 찍기 · restore. 다른 자리는 오려 내지 않는다", () => {
    const { tex } = engine();
    const at = (k: number) => images().find((i) => i.cv === tex[k])!.at;
    const before = (i: number, k: string) => { for (let j = i - 1; j >= 0; j--) if (log[j].k === k) return j; return -1; };
    const body = at(2), clip = before(body, "clip"), save = before(body, "save"), restore = log.findIndex((c, j) => j > body && c.k === "restore");
    expect(save).toBeLessThan(clip);
    expect(clip).toBeGreaterThan(before(body, "restore")); // 그 사이에 오려 내기가 풀리지 않았다
    expect((log[clip].a[0] as { tag?: string }).tag).toBe("path");
    expect(restore).toBeGreaterThan(body);
    for (const k of [0, 1]) expect(before(at(k), "restore")).toBeGreaterThan(before(at(k), "clip")); // 머리·목 것은 오려 낸 밖에서
  });
});
