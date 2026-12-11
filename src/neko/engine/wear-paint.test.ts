// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createNeko, type NekoController } from "./neko-engine";
import { WEAR_FRAME, WEAR_NECK_FUR, WEAR_SLOTS, WEAR_TAIL_AT, wearBox, wearFrame } from "./wear-frame";
import { GARMENT_BOX, WEAR_CUTS } from "./wear-cut";

/**
 * 입은 것 그리기(docs/neko-wear-look.md): 자리마다 미리 그린 그림을 그 부위의 변환 그대로 찍는다 — 머리 것은 머리 좌표, 옷·목 것은
 * 몸통 좌표, 꼬리 것은 꼬리 길을 따라간다. 옷은 본대로 구운 두 장(몸 위·몸 밖 자락)이고, 몸 위 것은 몸통 외곽으로 오려 낸다.
 * 옷이 덮은 곳의 털 다발은 숨기고, 소매·바짓가랑이는 다리에 칠한다. 매 프레임에 도형을 다시 그리지 않는다.
 * 그림 자체는 안 본다(jsdom) — 무엇을 어떤 차례·변환으로 찍는지만. 실제 픽셀은 qa 화면에서 본다
 */
type Engine = NekoController & {
  readonly cat: { face: number; turn: { x: number; target: number }; mode: string; rot: number };
  step(n: number): void; draw(): void; resize(): void;
  readonly S: number;
  readonly floorY: number;
  debug: {
    H2W(x: number, y: number): [number, number]; L2W(x: number, y: number): [number, number]; tailSamples(): [number, number, number][]; bodyWorld(): [number, number][];
    wearCover(): { fur: boolean[] | null; legs: ({ reach: number; col: string; cuff: string } | null)[] | null };
  };
};
type Call = { k: string; a: unknown[]; xf: number[] };

let log: Call[] = [], made: HTMLCanvasElement[] = [], sets: string[] = [], pathOps = 0;
beforeEach(() => {
  log = []; made = []; sets = []; pathOps = 0;
  vi.spyOn(Math, "random").mockReturnValue(0.5);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("devicePixelRatio", 2);
  vi.stubGlobal("Path2D", class { tag = "path"; constructor() { return new Proxy(this, { get: (t, k) => (k === "tag" ? "path" : () => { pathOps++; }) }); } });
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

const shape = (c: string) => ({ v: 1, parts: [{ t: "rrect", x: 0, y: -16, w: 32, h: 32, rad: 0, rot: 0, c }] });
const PROPS = { head: shape("red"), neck: shape("blue"), tail: shape("pink") };
const garment = (cut: string, c = "teal") => ({ shape: shape(c), cut });
const boxKey = (b: { x0: number; y0: number; w: number; h: number }) => [b.x0, b.y0, b.w, b.h].join(",");
const GBOX = boxKey(GARMENT_BOX);

function engine(wear: Record<string, unknown> | null = PROPS, app: Record<string, unknown> = {}) {
  const n = createNeko(document.createElement("canvas"), { wander: false, appearance: { coat: "cheese", color: "#e8a44a", patterns: [], seed: 7, eye: "green", fur: "short", ear: "pointy", tail: "long", build: "normal", legs: "normal", soft: 0.5, ...app } as never }) as Engine;
  n.pause(); n.step(120);
  const before = made.length;
  if (wear) n.setWear(wear);
  log = []; sets = [];
  n.draw();
  return { n, tex: made.slice(before) };
}
/** 이번에 찍은 그림들(drawImage)과 그때의 변환·찍은 로컬 상자 */
const images = () => log.filter((c) => c.k === "drawImage").map((c) => ({ cv: c.a[0] as HTMLCanvasElement, box: (c.a.slice(1) as number[]).join(","), xf: c.xf, at: log.indexOf(c) }));
/** 찍은 그림 중 그 로컬 상자의 것 */
const drawn = (b: string) => images().filter((i) => i.box === b);
const prop = (slot: "head" | "neck" | "tail") => drawn(boxKey(wearBox(slot)))[0];
/** 변환이 로컬 점을 보내는 곳(DPR 2 로 나눈 세계 좌표) */
const map = (xf: number[], x: number, y: number) => [(xf[0] * x + xf[2] * y + xf[4]) / 2, (xf[1] * x + xf[3] * y + xf[5]) / 2];
const near = (a: number[], b: number[], eps = 0.01) => { expect(Math.abs(a[0] - b[0])).toBeLessThan(eps); expect(Math.abs(a[1] - b[1])).toBeLessThan(eps); };
const before = (i: number, k: string) => { for (let j = i - 1; j >= 0; j--) if (log[j].k === k) return j; return -1; };

describe("소품(머리·목·꼬리): 자리마다 한 장", () => {
  it("입은 자리마다 그림 한 장을 미리 그려 두고, 프레임마다 그 한 장씩만 찍는다. 안 입었으면 아무것도 안 찍는다", () => {
    const bare = engine(null);
    expect(bare.tex).toHaveLength(0);
    const bareImages = images().length; // 털 무늬(몸·머리) 등
    const { tex } = engine();
    expect(tex).toHaveLength(3);
    expect(images().length).toBe(bareImages + 3);
    for (const slot of ["head", "neck", "tail"] as const) expect(prop(slot)).toBeTruthy();
    const one = engine({ head: shape("red") });
    expect(one.tex).toHaveLength(1);
    expect(images().length).toBe(bareImages + 1);
  });

  it("몸 쪽 그늘을 그림에 구워 넣는다(부드러운 음영) — 미리 그릴 때 한 번, 매 프레임에는 없다", () => {
    const n = createNeko(document.createElement("canvas"), { wander: false }) as Engine;
    n.pause(); n.step(120); n.draw();
    n.setWear({ head: shape("red") });
    log = []; sets = [];
    n.draw(); // 처음 그릴 때 그림을 만든다
    const baked = { rects: log.filter((c) => c.k === "fillRect").length, ops: sets.filter((k) => k === "globalCompositeOperation").length };
    log = []; sets = [];
    n.draw();
    // 구울 때만: 도형 위에 얹기(source-atop)로 바꿨다 되돌리고(2번), 그늘 네모를 한 번 칠한다
    expect(baked.ops - sets.filter((k) => k === "globalCompositeOperation").length).toBe(2);
    expect(baked.rects - log.filter((c) => c.k === "fillRect").length).toBe(1);
  });

  it("머리 것은 머리 좌표(H2W), 목 것은 몸통 좌표(L2W) 그대로 — 서기·앉기·왼쪽 보기에서도", () => {
    for (const setup of [(_n: Engine) => {}, (n: Engine) => { n.setPose("sit"); n.step(400); }, (n: Engine) => { n.cat.face = -1; n.cat.turn.x = -1; n.cat.turn.target = -1; n.step(30); }]) {
      const { n } = engine();
      setup(n); log = []; n.draw();
      for (const [x, y] of [[0, 0], [10, -20], [-15, 8]]) {
        near(map(prop("head").xf, x, y), n.debug.H2W(x, y));
        near(map(prop("neck").xf, x, y), n.debug.L2W(x, y));
      }
    }
  });

  it("왼쪽을 보면 좌우가 뒤집힌다", () => {
    const { n } = engine();
    const right = prop("head").xf[0];
    n.cat.face = -1; n.cat.turn.x = -1; n.cat.turn.target = -1; n.step(30); log = []; n.draw();
    expect(Math.sign(prop("head").xf[0])).toBe(-Math.sign(right));
  });

  it("꼬리 것은 꼬리 길 위 그 자리(WEAR_TAIL_AT)에 붙고, 칸의 위쪽이 꼬리 끝 쪽을 본다. 크기는 고양이 크기(S)", () => {
    const { n } = engine();
    const xf = prop("tail").xf, ts = n.debug.tailSamples(), i = Math.round((ts.length - 1) * WEAR_TAIL_AT);
    near(map(xf, 0, 0), [ts[i][0], ts[i][1]]);
    const up = map(xf, 0, -1), o = map(xf, 0, 0), dir = [up[0] - o[0], up[1] - o[1]];
    const tip = [ts[i + 1][0] - ts[i - 1][0], ts[i + 1][1] - ts[i - 1][1]], len = Math.hypot(tip[0], tip[1]);
    near([dir[0] / n.S, dir[1] / n.S], [tip[0] / len, tip[1] / len], 0.001);
    expect(WEAR_FRAME.tail.oy).toBe(16); // 칸 가운데(y -16)가 꼬리에 붙는다
  });

  it("가림: 꼬리 것 → 목 것 → 머리 것 순서. 목 것은 머리 무늬보다 먼저(턱이 가린다), 머리 것은 머리 무늬 다음", () => {
    engine();
    expect(prop("tail").at).toBeLessThan(prop("neck").at);
    expect(prop("neck").at).toBeLessThan(prop("head").at);
    const all = images(), headTex = all[all.findIndex((i) => i === prop("head") || i.at === prop("head").at) - 1];
    expect(prop("neck").at).toBeLessThan(headTex.at);
    for (const slot of ["head", "neck"] as const) expect(before(prop(slot).at, "restore")).toBeGreaterThan(before(prop(slot).at, "clip")); // 오려 낸 밖에서
  });

  it("목 칸은 털 길이를 따른다: 단모는 그대로, 중모·장모는 목선(칸 y -24)을 그 자리에 두고 커진다. 다른 자리는 털 길이를 안 본다", () => {
    expect(wearFrame("neck", "short")).toBe(WEAR_FRAME.neck);
    expect(wearFrame("neck")).toBe(WEAR_FRAME.neck);
    expect(wearFrame("neck", "toString")).toBe(WEAR_FRAME.neck); // 모르는 값
    const line = (f: { u: number; oy: number }) => f.oy - 24 * f.u;
    for (const [a, b] of [["short", "medium"], ["medium", "long"]] as const) {
      expect(WEAR_NECK_FUR[b].u).toBeGreaterThan(WEAR_NECK_FUR[a].u);
      expect(WEAR_NECK_FUR[b].oy).toBeGreaterThan(WEAR_NECK_FUR[a].oy); // 아래로 커진다
      expect(WEAR_NECK_FUR[b].ox).toBe(WEAR_NECK_FUR[a].ox);
      expect(line(WEAR_NECK_FUR[b])).toBeCloseTo(line(WEAR_NECK_FUR[a]), 1);
    }
    expect(wearBox("neck", "long").w).toBeCloseTo(32 * WEAR_NECK_FUR.long.u);
    for (const slot of WEAR_SLOTS) if (slot !== "neck") expect(wearFrame(slot, "long")).toBe(WEAR_FRAME[slot]);
  });

  it("단모: 목 것은 머리 무늬 전에 한 번만. 중모·장모: 커진 칸으로, 머리(갈기)를 칠한 뒤 털 없는 머리 자리를 뺀 오려 내기 안에서 한 번 더 — 털에 묻히지 않는다", () => {
    engine({ neck: shape("blue") });
    expect(drawn(boxKey(wearBox("neck")))).toHaveLength(1);
    for (const fur of ["medium", "long"] as const) {
      const { tex } = engine({ neck: shape("blue"), head: shape("red") }, { fur });
      expect(tex).toHaveLength(2); // 그림은 한 장 그대로(같은 것을 두 번 찍는다)
      expect(drawn(boxKey(wearBox("neck")))).toHaveLength(0); // 단모 칸으로는 안 찍는다
      const [under, over] = drawn(boxKey(wearBox("neck", fur)));
      expect(over.cv).toBe(under.cv);
      expect(over.xf).toEqual(under.xf);
      const all = images(), headTex = all[all.findIndex((i) => i.at === over.at) - 1]; // 바로 앞에 찍은 것 = 머리 무늬
      expect(under.at).toBeLessThan(headTex.at);
      expect(headTex.at).toBeLessThan(over.at);
      expect(over.at).toBeLessThan(prop("head").at); // 머리 위에 쓴 것보다는 아래
      const clip = log[before(over.at, "clip")];
      expect(clip.a[1]).toBe("evenodd"); // 화면 네모에서 털 없는 머리를 뺀 곳
      expect(before(over.at, "restore")).toBeLessThan(before(over.at, "clip"));
    }
  });

  it("털 길이를 바꾸면 목 그림을 다시 굽는다(칸이 달라진다)", () => {
    const { n } = engine({ neck: shape("blue") });
    const count = made.length;
    n.setAppearance({ ...n.getAppearance(), fur: "long" });
    log = []; n.draw();
    expect(made.length).toBeGreaterThan(count);
    expect(drawn(boxKey(wearBox("neck", "long")))).toHaveLength(2);
    expect(drawn(boxKey(wearBox("neck")))).toHaveLength(0);
  });
});

describe("옷(윗옷·아랫옷): 본대로 구운 그림", () => {
  it("몸 위 것은 몸통 좌표 그대로, 오려 내기(clip) 안에서만 찍는다 — 몸이 휘어도 실루엣을 따라간다", () => {
    for (const setup of [(_n: Engine) => {}, (n: Engine) => { n.setPose("loaf"); n.step(400); }]) {
      const { n } = engine({ top: garment("top") });
      setup(n); log = []; n.draw();
      const on = drawn(GBOX)[0];
      const clip = before(on.at, "clip"), save = before(on.at, "save");
      expect(save).toBeLessThan(clip);
      expect(clip).toBeGreaterThan(before(on.at, "restore")); // 그 사이에 오려 내기가 풀리지 않았다
      expect((log[clip].a[0] as { tag?: string }).tag).toBe("path"); // 몸통 외곽 경로
      if (n.cat.mode !== "loaf") near(map(on.xf, 10, -5), n.debug.L2W(10, -5));
    }
  });

  it("아랫옷을 먼저, 윗옷을 그 위에 찍는다(윗옷 밑단이 바지 위로 온다) — 같은 오려 내기 안에서", () => {
    const { tex } = engine({ top: garment("top", "red"), bottom: garment("pants", "blue") });
    // 만든 차례: 윗옷(옷감·몸 위) → 아랫옷(옷감·몸 위)
    expect(tex).toHaveLength(4);
    const on = drawn(GBOX);
    expect(on.map((i) => i.cv)).toEqual([tex[3], tex[1]]);
    expect(before(on[1].at, "clip")).toBe(before(on[0].at, "clip"));
  });

  it("몸 밖 자락(망토 자락·치마, 특별한 옷의 몸 밖 그림)은 다리 위에, 몸통으로는 안 오려 내고 바닥에서만 자른다", () => {
    for (const cut of ["cape", "dress", "free"]) {
      const { n, tex } = engine({ top: garment(cut) });
      expect(tex).toHaveLength(3); // 옷감 · 몸 위 · 자락
      const [on, over] = drawn(GBOX);
      expect([on.cv, over.cv]).toEqual([tex[1], tex[2]]);
      expect(over.at).toBeGreaterThan(on.at);
      const rect = log.slice(before(over.at, "save"), over.at).find((c) => c.k === "rect")!;
      expect(rect).toBeTruthy(); // 바닥 위쪽 네모로만 자른다
      expect((rect.a[1] as number) + (rect.a[3] as number)).toBeCloseTo(Math.max(0, n.floorY + 1.5 * n.S), 3); // 그리는 영역 위 끝(0)에서 바닥까지
    }
    for (const cut of ["full", "top", "jacket", "pants"]) expect(engine({ top: garment(cut) }).tex).toHaveLength(2); // 자락이 없는 본
  });

  it("소매·바짓가랑이: 본마다 덮는 다리가 다르다", () => {
    const legs = (wear: Record<string, unknown>) => engine(wear).n.debug.wearCover().legs!.map((l) => (l ? l.reach : 0));
    // 다리 차례: 먼 뒷발 · 먼 앞발 · 가까운 뒷발 · 가까운 앞발
    expect(legs({ top: garment("full") })).toEqual([0.6, 0.6, 0.6, 0.6]);
    expect(legs({ top: garment("top") })).toEqual([0, 0.32, 0, 0.32]);
    expect(legs({ top: garment("jacket") })).toEqual([0, 0.72, 0, 0.72]);
    expect(legs({ bottom: garment("pants") })).toEqual([0.84, 0, 0.84, 0]);
    expect(legs({ top: garment("cape") })).toEqual([0, 0, 0, 0]);
    expect(legs({ top: garment("dress") })).toEqual([0, 0.3, 0, 0.3]);
    expect(legs({ top: garment("free") })).toEqual([0, 0, 0, 0]);
    expect(legs({ top: garment("jacket"), bottom: garment("pants") })).toEqual([0.84, 0.72, 0.84, 0.72]);
    expect(engine(null).n.debug.wearCover()).toEqual({ fur: null, legs: null });
  });

  it("본은 일곱 가지 다 구워진다", () => {
    for (const cut of WEAR_CUTS) expect(drawn(GBOX).length + engine({ top: garment(cut) }).tex.length).toBeGreaterThan(1);
  });
});

describe("긴 털", () => {
  it("옷이 덮은 곳의 털 다발은 경로에 넣지 않는다 — 옷 밖으로 털이 삐져나오지 않는다(중모·장모)", () => {
    for (const fur of ["medium", "long"]) {
      const ops = (wear: Record<string, unknown> | null) => { const { n } = engine(wear, { fur }); pathOps = 0; n.draw(); return pathOps; };
      const bare = ops(null), clothed = ops({ top: garment("full") });
      expect(clothed).toBeLessThan(bare - 60); // 몸통 털 다발 경로가 빠졌다(옷을 오려 내는 경로가 하나 늘어도)
      const cover = engine({ top: garment("full") }, { fur }).n.debug.wearCover();
      expect(cover.fur!.every(Boolean)).toBe(true);
    }
  });

  it("단모는 털 다발이 없어 달라지지 않는다", () => {
    const ops = (wear: Record<string, unknown> | null) => { const { n } = engine(wear, { fur: "short" }); pathOps = 0; n.draw(); return pathOps; };
    expect(ops({ head: shape("red") })).toBe(ops(null));
  });
});

describe("매 프레임 비용", () => {
  const ALL = { ...PROPS, top: garment("jacket", "red"), bottom: garment("pants", "blue") };

  it("다시 그릴 때 새 그림을 만들지 않고, 도형도 다시 그리지 않는다(흐림 shadowBlur 를 더 걸지 않는다)", () => {
    const blur = (n: Engine) => { sets = []; log = []; n.draw(); return sets.filter((k) => k === "shadowBlur").length; };
    const bareBlur = blur(engine(null).n);
    const worn = engine(ALL);
    const count = made.length;
    for (let i = 0; i < 5; i++) { worn.n.step(4); worn.n.draw(); }
    expect(made.length).toBe(count);
    expect(blur(worn.n)).toBe(bareBlur);
  });

  it("프레임마다 더하는 것: 찍기는 소품 셋 + 옷 그림(자켓 + 바지는 몸 위 둘, 망토는 몸 위·자락), 오려 내기는 옷 하나(자락이 있으면 하나 더)", () => {
    const count = (n: Engine) => { log = []; n.draw(); return { images: images().length, clips: log.filter((c) => c.k === "clip").length }; };
    const bare = count(engine(null).n), worn = count(engine(ALL).n), cape = count(engine({ top: garment("cape") }).n);
    expect(worn.images - bare.images).toBe(5);
    expect(worn.clips - bare.clips).toBe(1);
    expect(cape.images - bare.images).toBe(2);
    expect(cape.clips - bare.clips).toBe(2);
  });

  it("입은 것·크기·화면 배율이 바뀔 때와 그림을 잃었을 때만 다시 만든다", () => {
    const { n } = engine();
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
  });
});
