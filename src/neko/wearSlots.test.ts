// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createNeko, type NekoController } from "./engine/neko-engine";
import { WEAR_FRAME, WEAR_GRID, WEAR_GUIDE, WEAR_LABEL, WEAR_SLOTS, WEAR_TAIL_AT, isWearSlot, wearBox, type Wear } from "./wearSlots";

/** 입을 것의 자리와 좌표계(docs/neko-wear-look.md) — 자리마다 하나, 칸이 몸의 어디에 놓이는지, 엔진 setWear 의 꼴 */
type Engine = NekoController & {
  readonly cat: { mode: string; turn: { x: number } };
  debug: { H2W(x: number, y: number): [number, number]; L2W(x: number, y: number): [number, number] };
};

beforeEach(() => {
  vi.spyOn(Math, "random").mockReturnValue(0.5);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("Path2D", class { constructor() { return new Proxy(this, { get: () => () => {} }); } });
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (t, k: string) => k in t ? t[k]
      : /ImageData$/.test(k) ? (...n: number[]) => ({ data: new Uint8ClampedArray(4 * n.slice(-2).reduce((a, b) => a * Math.max(1, b), 1)).fill(255) })
      : /Gradient$/.test(k) ? () => ({ addColorStop() {} })
      : k === "measureText" ? () => ({ width: 10 }) : k === "createPattern" ? () => ({ setTransform() {} }) : () => {},
    set: (t, k: string, v) => { t[k] = v; return true; },
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const engine = () => createNeko(document.createElement("canvas"), { wander: false }) as Engine;
const dot = (c: string) => ({ v: 1, parts: [{ t: "circle", x: 0, y: -8, r: 6, c }] });

describe("자리", () => {
  it("넷, 자리마다 하나: 머리 위·목·몸·꼬리. 이름·좌표계·설명이 자리마다 다 있다", () => {
    expect([...WEAR_SLOTS]).toEqual(["head", "neck", "body", "tail"]);
    for (const slot of WEAR_SLOTS) {
      expect(WEAR_LABEL[slot]).toBeTruthy();
      expect(WEAR_FRAME[slot].u).toBeGreaterThan(0);
      expect(WEAR_GUIDE[slot]).toContain("칸은 가로 -16~16, 세로 -32~0");
      expect(isWearSlot(slot)).toBe(true);
    }
    expect(Object.keys(WEAR_FRAME).sort()).toEqual([...WEAR_SLOTS].sort());
    for (const bad of ["face", "", null, 3, "constructor", "toString"]) expect(isWearSlot(bad)).toBe(false);
  });

  it("칸(32×32)이 그 자리의 크기 한도다: 칸 전체가 차지하는 로컬 상자는 칸 크기 × 32", () => {
    expect(WEAR_GRID).toEqual({ x0: -16, x1: 16, y0: -32, y1: 0, w: 32, h: 32 });
    for (const slot of WEAR_SLOTS) {
      const f = WEAR_FRAME[slot], b = wearBox(slot);
      expect(b).toEqual({ x0: f.ox - 16 * f.u, y0: f.oy - 32 * f.u, w: 32 * f.u, h: 32 * f.u });
    }
    expect(WEAR_TAIL_AT).toBeGreaterThan(0);
    expect(WEAR_TAIL_AT).toBeLessThan(1);
  });

  it("설명은 구조만 말한다: 무엇을 그릴지(물건 이름·예시)가 없다", () => {
    const all = Object.values(WEAR_GUIDE).join("\n");
    expect(all).not.toMatch(/예[:를 ]|예시|처럼|같은 것|모자|리본|목걸이|스카프|방울|옷|안경|왕관|넥타이|조끼|망토/);
  });
});

describe("설명의 숫자는 엔진의 몸 치수와 맞는다", () => {
  /** 칸 → 그 부위 로컬 */
  const local = (slot: "head" | "body" | "neck", gx: number, gy: number) => [WEAR_FRAME[slot].ox + gx * WEAR_FRAME[slot].u, WEAR_FRAME[slot].oy + gy * WEAR_FRAME[slot].u];

  it("머리: 꼭대기 선이 가운데에서 y -4(머리 로컬 -27), 귀 안쪽 밑동이 x ±7·y -2 쯤", () => {
    expect(local("head", 0, -4)).toEqual([0, -27]);
    const [ex, ey] = local("head", 7, -2); // 뾰족 귀 밑변 안쪽 점 (10, -24)
    expect(Math.abs(ex - 10)).toBeLessThan(1);
    expect(ey).toBe(-24);
    expect(wearBox("head").w / 74).toBeCloseTo(2 / 3, 1); // 머리 폭(볼 ±37)의 3분의 2쯤
  });

  it("몸: 칸 가로가 몸통 길이(엉덩이 -46 ~ 가슴 50), 등·배가 y -26·-6 쯤, 꼬리 뿌리가 (-13, -19) 쯤", () => {
    const b = wearBox("body");
    expect([b.x0, b.x0 + b.w]).toEqual([-46, 50]);
    expect(local("body", 0, -26)[1]).toBeCloseTo(-30, 0);
    expect(local("body", 0, -6)[1]).toBeCloseTo(30, 0);
    const [tx, ty] = local("body", -13, -19); // TAIL_ROOT (-37, -10)
    expect(Math.abs(tx + 37)).toBeLessThan(2);
    expect(Math.abs(ty + 10)).toBeLessThan(2);
  });

  it("목: 칸 폭이 몸통 길이의 3분의 1쯤, 턱 선(몸통 로컬 y -4 쯤)이 y -26, 가슴 앞선(x 47~50)이 x 10~13", () => {
    expect(wearBox("neck").w / 96).toBeCloseTo(1 / 3, 1);
    expect(local("neck", 0, -26)[1]).toBeCloseTo(-4, 0);
    expect(local("neck", 10, 0)[0]).toBeCloseTo(47, 0);
    expect(local("neck", 13, 0)[0]).toBeCloseTo(50, 0);
    // 앞다리 뿌리(먼 쪽 (28, 13))는 왼쪽 아래 구석
    const [lx, ly] = [(28 - 38) / 0.9, (13 - 19.4) / 0.9];
    expect(lx).toBeLessThan(-8);
    expect(ly).toBeGreaterThan(-10);
  });
});

describe("엔진 setWear", () => {
  it("자리 → 도형을 통째로 받는다. 없는 자리·null 은 벗은 것", () => {
    const n = engine();
    expect(n.wear).toEqual({});
    const wear: Wear = { head: dot("red") as never, body: dot("blue") as never, tail: null };
    n.setWear(wear);
    expect(Object.keys(n.wear).sort()).toEqual(["body", "head"]);
    expect(n.wear.head!.parts[0]).toMatchObject({ t: "circle", c: "red" });
    n.setWear({ neck: dot("green") }); // 통째로 바뀐다: 머리·몸은 벗는다
    expect(Object.keys(n.wear)).toEqual(["neck"]);
    n.setWear(null);
    expect(n.wear).toEqual({});
  });

  it("도형은 다시 검사한다: 망가진 것·쓸 만한 도형이 없는 것은 안 입은 것으로(기본 조약돌을 입히지 않는다). 모르는 자리는 버린다", () => {
    const n = engine();
    n.setWear({ head: { parts: [{ t: "blob" }] }, neck: "글자", body: { parts: [{ t: "circle", x: 999, y: -8, r: 6, c: "없는색" }] }, face: dot("red"), constructor: dot("red") } as never);
    expect(Object.keys(n.wear)).toEqual(["body"]);
    expect(n.wear.body!.parts[0]).toMatchObject({ x: 16, c: "gray" }); // 칸 밖은 칸 끝으로, 모르는 색은 회색
  });

  it("돌려주는 것은 사본이다(밖에서 고쳐도 입은 것이 안 바뀐다)", () => {
    const n = engine();
    n.setWear({ head: dot("red") });
    const got = n.wear as Record<string, unknown>;
    delete got.head;
    expect(Object.keys(n.wear)).toEqual(["head"]);
  });
});
