// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error node 타입은 앱 tsconfig 에 없다
import { readFileSync } from "node:fs";
import { createNeko, type NekoController } from "./neko-engine";
import { MIX } from "./activity-mix";
import { SOLO_KEYS } from "../director/needs";
import { ACT_LABEL } from "../actLabels";

/**
 * 마법(사용자 결정 2026-12-15): 고깔모자·별 지팡이는 쓰는 동안만 있고 끝나면 치워진다. 마법 놀이는 혼자 놀기 목록에 무게 없이 들어가고,
 * 띄워 옮기기는 물건을 물지 않고 띄워 데려가 바닥에 내려놓는다. 머리 옷을 쓰고 있으면 모자는 생략한다.
 * 그림 자체는 안 본다(jsdom) — 상태와 물건 자리만. 실제 모습은 qa 화면에서 본다
 */
type Engine = NekoController & {
  readonly cat: { x: number; mode: string; act: { stage?: string } | null };
  step(n: number): void; draw(): void;
  readonly floorY: number; readonly leftovers: number; readonly activities: string[];
  debug: { loose(): { decor: { id: string; x: number; bottom: number; moving: boolean }[] } };
};

beforeEach(() => {
  vi.spyOn(Math, "random").mockReturnValue(0.5);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("devicePixelRatio", 2);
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
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const box = { v: 1, parts: [{ t: "rrect", x: 0, y: -10, w: 20, h: 20, rad: 2, rot: 0, c: "red" }] };
function engine() {
  const cv = document.createElement("canvas");
  cv.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: 640, bottom: 320, width: 640, height: 320, toJSON() {} }); // jsdom 엔 배치가 없다: 걸을 폭을 준다
  const n = createNeko(cv, { wander: false, appearance: { coat: "custom", color: "#cdbfe6", patterns: [], seed: 7, eye: "green", fur: "short", ear: "pointy", tail: "long", build: "normal", legs: "normal", soft: 0.5 } as never }) as Engine;
  n.pause(); n.step(120);
  return n;
}
/** 될 때까지 한 스텝씩(못 되면 false) */
const until = (n: Engine, ok: () => boolean, max = 6000) => { for (let i = 0; i < max; i++) { if (ok()) return true; n.step(1); } return ok(); };

describe("마법 놀이", () => {
  it("혼자 놀기 목록에 있고 고르는 무게가 없다: 숨은 게이지를 안 바꾸고, 감독의 고르기 코드에 따로 적힌 것이 없다", () => {
    expect(SOLO_KEYS).toContain("magic");
    expect(ACT_LABEL.magic).toBe("마법 놀이");
    expect((MIX as Record<string, { fills?: Record<string, number> }>).magic.fills).toEqual({ energy: 0, curiosity: 0, clean: 0, affection: 0 });
    expect(readFileSync("src/neko/director/needs.ts", "utf8")).not.toMatch(/magic/);
  });

  it("쓰는 동안만 고깔모자·별 지팡이가 나오고(앞발에 쥔다), 끝나면 쏙 들어간 뒤 치워진다 — 떠 있던 별도", () => {
    const n = engine();
    expect(n.activities).toContain("magic");
    expect(n.magic).toBeNull();
    n.act("magic"); n.step(400); n.draw();
    expect(n.activity).toBe("magic");
    expect(n.magic).toEqual({ hat: true, out: false, hand: true, orbit: true });
    n.act(null); n.step(2);
    expect(n.magic).toMatchObject({ out: true });
    n.draw(); n.step(60);
    expect(n.magic).toBeNull();
    expect(n.leftovers).toBe(0);
  });

  it("머리 옷을 쓰고 있으면 모자를 생략한다(지팡이는 그대로)", () => {
    const n = engine();
    n.setWear({ head: box });
    n.act("magic"); n.step(120); n.draw();
    expect(n.magic).toMatchObject({ hat: false, hand: true });
    n.setWear({});
    expect(n.magic).toMatchObject({ hat: true });
  });
});

describe("띄워 옮기기", () => {
  const start = (magic: boolean) => {
    const n = engine();
    n.setDecor([{ id: "g", shape: box, surface: "floor", u: 0.8, size: "large" }]);
    const x0 = n.debug.loose().decor[0].x;
    n.aim({ gift: "g", play: "carry", ...(magic ? { magic: true } : {}) });
    n.act("giftplay");
    return { n, x0 };
  };

  it("물지 않고 띄워 데려가(큰 것도) 다른 자리 바닥에 내려놓는다 — 다 내려놓으면 소품이 치워진다", () => {
    const { n, x0 } = start(true);
    expect(until(n, () => n.carrying)).toBe(true);
    expect(n.carried()).toMatchObject([{ id: "decor:g", float: true }]);
    expect(n.magic).toMatchObject({ hat: true });
    n.draw();
    n.step(30);
    expect(n.magic).toMatchObject({ hand: false, orbit: true }); // 걷는 동안: 지팡이는 입에, 궤도는 물건 둘레
    expect(until(n, () => !n.carrying)).toBe(true);
    n.step(120);
    const d = n.debug.loose().decor[0];
    expect(d.bottom).toBeCloseTo(n.floorY, 0);
    expect(Math.abs(d.x - x0)).toBeGreaterThan(20);
    expect(d.moving).toBe(false);
    expect(n.activity).toBeNull();
    expect(n.magic).toBeNull();
  });

  it("마법이 아니면 지금처럼: 큰 것은 물고 옮기지 않고, 소품도 안 나온다", () => {
    const { n } = start(false);
    n.step(600);
    expect(n.carrying).toBe(false);
    expect(n.magic).toBeNull();
  });

  it("들어오며 내려놓기(다른 장소에서 띄워 온 것): 내려앉힌 뒤에 put 을 알린다", () => {
    const n = engine();
    const puts: { id: string }[] = [];
    n.on("put", (p) => { puts.push(p as { id: string }); });
    n.carry({ id: "gift:a", kind: "shape", shape: box, size: "small", float: true });
    n.enterFrom("left", { put: "gift:a" });
    expect(until(n, () => puts.length > 0)).toBe(true);
    expect(puts[0].id).toBe("a");
    expect(n.carrying).toBe(false);
    n.step(60);
    expect(n.magic).toBeNull();
  });
});

describe("지팡이로 조명", () => {
  it("마법으로 시키면 다가가 톡 치지 않고 지팡이를 들어 켠다 — 안 시키면 지금처럼 앞발로", () => {
    const run = (magic: boolean) => {
      const n = engine();
      n.setFurniture([{ id: "l", kind: "lamp", at: "sidebar", slot: 0 }]);
      const on0 = n.furniture[0].on;
      if (magic) n.aim({ magic: true });
      n.act("lamp");
      let used = false;
      const ok = until(n, () => { used = used || !!n.magic; return n.furniture[0].on !== on0; });
      n.step(300);
      return { ok, used, left: n.magic, act: n.activity };
    };
    expect(run(true)).toEqual({ ok: true, used: true, left: null, act: null });
    expect(run(false)).toEqual({ ok: true, used: false, left: null, act: null });
  });
});

