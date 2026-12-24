// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createNeko, type NekoController } from "../engine/neko-engine";
import { neckLift } from "../engine/wear-frame";
import { GARMENT_SLOTS, WEAR_CUTS, WEAR_CUT_GUIDE, WEAR_CUT_LABEL, WEAR_CUT_SLOTS, WEAR_FRAME, WEAR_GRID, WEAR_GUIDE, WEAR_LABEL, WEAR_SLOTS, WEAR_TAIL_AT, cutOf, isWearCut, isWearSlot, wearBox, type Wear } from "./wearSlots";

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
  it("다섯, 자리마다 하나: 머리 위·목·윗옷·아랫옷·꼬리. 이름·좌표계·설명이 자리마다 다 있다", () => {
    expect([...WEAR_SLOTS]).toEqual(["head", "neck", "top", "bottom", "tail"]);
    expect([...GARMENT_SLOTS]).toEqual(["top", "bottom"]);
    expect(WEAR_FRAME.top).toEqual(WEAR_FRAME.bottom); // 옷 자리 둘은 같은 몸통 좌표를 쓴다
    for (const slot of WEAR_SLOTS) {
      expect(WEAR_LABEL[slot]).toBeTruthy();
      expect(WEAR_FRAME[slot].u).toBeGreaterThan(0);
      expect(WEAR_GUIDE[slot]).toContain("칸은 가로 -16~16, 세로 -32~0");
      expect(isWearSlot(slot)).toBe(true);
    }
    expect(Object.keys(WEAR_FRAME).sort()).toEqual([...WEAR_SLOTS].sort());
    for (const bad of ["face", "body", "", null, 3, "constructor", "toString"]) expect(isWearSlot(bad)).toBe(false);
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
    const all2 = all + Object.values(WEAR_CUT_GUIDE).join("\n");
    expect(all2).not.toMatch(/예[:를 ]|예시|처럼|같은 것|모자|리본|목걸이|스카프|방울|안경|왕관|넥타이|조끼|티셔츠|후드|청바지|줄무늬|물방울|체크/);
  });
});

describe("설명의 숫자는 엔진의 몸 치수와 맞는다", () => {
  /** 칸 → 그 부위 로컬 */
  const local = (slot: "head" | "top" | "neck", gx: number, gy: number) => [WEAR_FRAME[slot].ox + gx * WEAR_FRAME[slot].u, WEAR_FRAME[slot].oy + gy * WEAR_FRAME[slot].u];

  it("머리: 꼭대기 선이 가운데에서 y -4(머리 로컬 -27), 귀 안쪽 밑동이 x ±7·y -2 쯤", () => {
    expect(local("head", 0, -4)).toEqual([0, -27]);
    const [ex, ey] = local("head", 7, -2); // 뾰족 귀 밑변 안쪽 점 (10, -24)
    expect(Math.abs(ex - 10)).toBeLessThan(1);
    expect(ey).toBe(-24);
    expect(wearBox("head").w / 74).toBeCloseTo(2 / 3, 1); // 머리 폭(볼 ±37)의 3분의 2쯤
  });

  it("몸: 칸 가로가 몸통 길이(엉덩이 -46 ~ 가슴 50), 등·배가 y -26·-6 쯤, 꼬리 뿌리가 (-13, -19) 쯤", () => {
    const b = wearBox("top");
    expect([b.x0, b.x0 + b.w]).toEqual([-46, 50]);
    expect(local("top", 0, -26)[1]).toBeCloseTo(-30, 0);
    expect(local("top", 0, -6)[1]).toBeCloseTo(30, 0);
    const [tx, ty] = local("top", -13, -19); // TAIL_ROOT (-37, -10)
    expect(Math.abs(tx + 37)).toBeLessThan(2);
    expect(Math.abs(ty + 10)).toBeLessThan(2);
  });

  it("목: 칸 폭이 목 굵기(28)·머리 폭(74)의 5분의 2쯤, 턱 끝(머리 로컬 y 27)이 칸 가운데의 y -24, 칸 끝은 10칸쯤 말려 올라간다", () => {
    expect(Math.abs(wearBox("neck").w - 28)).toBeLessThan(1.5);
    expect(wearBox("neck").w / 74).toBeCloseTo(2 / 5, 1);
    expect(local("neck", 0, -24)[1]).toBeCloseTo(27, 0);
    expect(neckLift(0)).toBe(0);
    expect(neckLift(16)).toBeCloseTo(10, 0);
    expect(neckLift(-16)).toBe(neckLift(16));
    expect(neckLift(8)).toBeLessThan(neckLift(16) / 4); // 가운데 쪽은 거의 안 올라간다(가운데에 단 것은 그대로)
  });
});

describe("옷 본", () => {
  it("일곱: 전신 옷·윗옷·자켓·바지·망토·치마 달린 옷, 그리고 본이 자르지 않는 특별한 옷. 이름과 설명(본마다 한 줄)이 다 있다", () => {
    expect([...WEAR_CUTS]).toEqual(["full", "top", "jacket", "pants", "cape", "dress", "free"]);
    expect(WEAR_CUT_GUIDE.free).toMatch(/자르지 않는다/);
    for (const cut of WEAR_CUTS) {
      expect(WEAR_CUT_LABEL[cut]).toBeTruthy();
      expect(WEAR_CUT_GUIDE[cut]).toMatch(/덮|옷이 된다/);
      expect(WEAR_CUT_GUIDE[cut]).not.toContain("\n");
      expect(isWearCut(cut)).toBe(true);
    }
    for (const bad of ["coat", "", null, 3, "constructor"]) expect(isWearCut(bad)).toBe(false);
  });

  it("본마다 차지하는 자리: 윗옷 자리 = 윗옷·자켓·망토, 아랫옷 자리 = 바지, 전신 옷·치마 달린 옷·특별한 옷은 둘 다(윗옷 자리에 놓인다)", () => {
    expect(WEAR_CUT_SLOTS).toEqual({ top: ["top"], jacket: ["top"], cape: ["top"], pants: ["bottom"], full: ["top", "bottom"], dress: ["top", "bottom"], free: ["top", "bottom"] });
  });

  it("본이 없거나 모르면 그 자리의 기본 본: 윗옷 자리 = 윗옷, 아랫옷 자리 = 바지, 자리를 모르면 전신 옷", () => {
    expect(cutOf("cape", "top")).toBe("cape");
    expect(cutOf(undefined, "top")).toBe("top");
    expect(cutOf("없는 본", "bottom")).toBe("pants");
    expect(cutOf(null)).toBe("full");
    expect(cutOf("toString", "top")).toBe("top");
  });
});

describe("엔진 setWear", () => {
  it("자리 → 도형을 통째로 받는다. 없는 자리·null 은 벗은 것", () => {
    const n = engine();
    expect(n.wear).toEqual({});
    const wear: Wear = { head: dot("red") as never, top: dot("blue") as never, tail: null };
    n.setWear(wear);
    expect(Object.keys(n.wear).sort()).toEqual(["head", "top"]);
    expect(n.wear.head!.parts[0]).toMatchObject({ t: "circle", c: "red" });
    n.setWear({ neck: dot("green") }); // 통째로 바뀐다: 머리·윗옷은 벗는다
    expect(Object.keys(n.wear)).toEqual(["neck"]);
    n.setWear(null);
    expect(n.wear).toEqual({});
    expect(n.wearCuts).toEqual({});
  });

  it("옷 자리는 { shape, cut } 도 받는다. 본이 없으면 그 자리의 기본 본, 전신 옷은 윗옷 자리 하나로", () => {
    const n = engine();
    n.setWear({ top: { shape: dot("red"), cut: "jacket" }, bottom: dot("blue") });
    expect(n.wearCuts).toEqual({ top: "jacket", bottom: "pants" });
    expect(n.wear.top!.parts[0]).toMatchObject({ c: "red" });
    n.setWear({ top: { shape: dot("red"), cut: "full" }, bottom: null });
    expect(n.wearCuts).toEqual({ top: "full" });
    n.setWear({ top: { shape: dot("red"), cut: "모르는 본" }, bottom: { shape: dot("blue") } });
    expect(n.wearCuts).toEqual({ top: "top", bottom: "pants" });
    n.setWear({ head: { shape: dot("red"), cut: "jacket" } }); // 소품 자리의 cut 은 안 읽는다
    expect(n.wearCuts).toEqual({});
    expect(Object.keys(n.wear)).toEqual(["head"]);
  });

  it("옛 키 body 는 윗옷 자리의 전신 옷으로 받는다(윗옷이 따로 오면 그쪽이 먼저)", () => {
    const n = engine();
    n.setWear({ body: dot("teal") } as never);
    expect(Object.keys(n.wear)).toEqual(["top"]);
    expect(n.wearCuts).toEqual({ top: "full" });
    n.setWear({ body: dot("teal"), top: { shape: dot("red"), cut: "cape" } } as never);
    expect(n.wearCuts).toEqual({ top: "cape" });
    expect(n.wear.top!.parts[0]).toMatchObject({ c: "red" });
  });

  it("도형은 다시 검사한다: 망가진 것·쓸 만한 도형이 없는 것은 안 입은 것으로(기본 조약돌을 입히지 않는다). 모르는 자리는 버린다", () => {
    const n = engine();
    n.setWear({ head: { parts: [{ t: "blob" }] }, neck: "글자", top: { parts: [{ t: "circle", x: 999, y: -8, r: 6, c: "없는색" }] }, bottom: { shape: { parts: [] }, cut: "pants" }, face: dot("red"), constructor: dot("red") } as never);
    expect(Object.keys(n.wear)).toEqual(["top"]);
    expect(n.wear.top!.parts[0]).toMatchObject({ x: 16, c: "gray" }); // 칸 밖은 칸 끝으로, 모르는 색은 회색
  });

  it("돌려주는 것은 사본이다(밖에서 고쳐도 입은 것이 안 바뀐다)", () => {
    const n = engine();
    n.setWear({ head: dot("red") });
    const got = n.wear as Record<string, unknown>;
    delete got.head;
    expect(Object.keys(n.wear)).toEqual(["head"]);
  });
});
