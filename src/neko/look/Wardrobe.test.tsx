// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
// @ts-expect-error node 타입은 앱 tsconfig 에 없다
import { readFileSync } from "node:fs";

/** 옷장(꾸미기의 한 단계)과 입을 것 미리보기 그림·선물함의 입을 것 칸(docs/neko-wear-look.md). 스토어는 진짜, Tauri 는 가짜 */
const invoke = vi.hoisted(() => vi.fn(async () => null));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ emit: vi.fn(async () => {}), listen: vi.fn(async () => () => {}) }));

import { Wardrobe } from "./Wardrobe";
import { drawWearThumb } from "./WearThumb";
import { NekoGiftPanel } from "../NekoGiftBox";
import { useNekoGifts, type NekoGift } from "../gifts";
import { wornBySlot } from "./wear";
import { WEAR_BODY_OUTLINE } from "../engine/wear-frame";
import { GARMENT_BOX, composeGarment } from "../engine/wear-cut";

const shape = { v: 1 as const, parts: [{ t: "rrect" as const, x: 0, y: -16, w: 32, h: 32, rad: 0, rot: 0, c: "teal" as const }] };
const wear = (id: string, title: string, slot: string, wornAt?: number): NekoGift =>
  ({ id, at: `2026-12-0${id.slice(1)}T00:00:00Z`, title, body: "", shape, wear: { slot, ...(wornAt ? { wornAt } : {}) } }) as NekoGift;
const plain: NekoGift = { id: "g9", at: "2026-12-09T00:00:00Z", title: "조약돌", body: "", shape } as NekoGift;
const chip = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;
const worn = () => Object.fromEntries(Object.entries(wornBySlot(useNekoGifts.getState().gifts)).map(([k, g]) => [k, g.id]));

beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 568 });
  globalThis.ResizeObserver = class { observe() {} disconnect() {} } as unknown as typeof ResizeObserver;
  HTMLCanvasElement.prototype.getContext = (() => null) as never; // jsdom 엔 캔버스 그리기가 없다
});
beforeEach(() => { localStorage.clear(); useNekoGifts.setState({ gifts: [], loaded: true }); });
afterEach(cleanup);

describe("옷장", () => {
  it("입을 것이 없으면 한 줄만", () => {
    useNekoGifts.setState({ gifts: [plain] });
    render(<Wardrobe />);
    expect(screen.getByText("아직 입을 것이 없습니다.")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("자리마다 한 줄(머리·목·윗옷·아랫옷·꼬리 차례), 입을 것이 있는 자리만. 입은 것은 눌린 칸이다", () => {
    useNekoGifts.setState({ gifts: [plain, wear("w5", "다섯", "bottom"), wear("w1", "하나", "head", 5), wear("w2", "둘", "head"), wear("w3", "셋", "top"), wear("w4", "모르는 자리", "wing")] });
    render(<Wardrobe />);
    expect([...document.querySelectorAll("legend")].map((e) => e.textContent)).toEqual(["머리", "윗옷", "아랫옷"]);
    const head = screen.getByRole("group", { name: "머리에 입을 것" });
    expect(within(head).getAllByRole("button").map((b) => [b.textContent, b.getAttribute("aria-pressed")])).toEqual([["둘", "false"], ["하나", "true"]]);
    expect(chip("셋").getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByText("조약돌")).toBeNull();       // 보통 선물은 옷장에 없다
    expect(screen.queryByText("모르는 자리")).toBeNull();  // 모르는 자리의 것은 안 보인다
    expect(document.querySelectorAll("canvas")).toHaveLength(4); // 칸마다 미리보기 그림 하나
  });

  it("누르면 입고(그 자리의 다른 것은 벗는다), 입은 것을 다시 누르면 벗는다 — 자리마다 하나. 따로 벗기기 단추는 없다", () => {
    useNekoGifts.setState({ gifts: [wear("w1", "하나", "head", 5), wear("w2", "둘", "head"), wear("w3", "셋", "top")] });
    render(<Wardrobe />);
    fireEvent.click(chip("둘"));
    expect(worn()).toEqual({ head: "w2" });
    expect(chip("둘").getAttribute("aria-pressed")).toBe("true");
    expect(chip("하나").getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(chip("셋"));
    expect(worn()).toEqual({ head: "w2", top: "w3" }); // 다른 자리는 그대로
    fireEvent.click(chip("둘"));
    expect(worn()).toEqual({ top: "w3" });
    expect(screen.getAllByRole("button")).toHaveLength(3); // 입을 것 칸 셋뿐
    expect(document.body.textContent).not.toMatch(/벗기기|입히기/);
  });

  it("다른 창·네코가 입히면(스토어가 바뀌면) 옷장도 따라온다", () => {
    useNekoGifts.setState({ gifts: [wear("w1", "하나", "head")] });
    render(<Wardrobe />);
    expect(chip("하나").getAttribute("aria-pressed")).toBe("false");
    act(() => useNekoGifts.setState({ gifts: [wear("w1", "하나", "head", 9)] }));
    expect(chip("하나").getAttribute("aria-pressed")).toBe("true");
  });

  it("넘침 없음: 칸은 옆으로 이어지다 줄을 바꾸고, 긴 이름은 칸 안에서 줄인다(CSS)", () => {
    const css = readFileSync("src/neko/look/NekoCustomizeModal.css", "utf8") as string;
    expect(css).toMatch(/\.neko-cz__chips \{[^}]*flex-wrap: wrap;/);
    expect(css).toMatch(/\.neko-cz__chip--wear \{ max-width: 96px; \}/);
    expect(css).toMatch(/\.neko-cz__chip--wear span \{ max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; \}/);
    useNekoGifts.setState({ gifts: [wear("w1", "아주아주 긴 이름을 가진 머리에 쓰는 것", "head")] });
    render(<Wardrobe />);
    const b = chip("아주아주 긴 이름을 가진 머리에 쓰는 것");
    expect(b.className).toContain("neko-cz__chip--wear");
    expect(b.getAttribute("title")).toBe("아주아주 긴 이름을 가진 머리에 쓰는 것"); // 줄여도 올려 두면 다 보인다
  });

  it("꾸미기 단계에 '옷장'이 있고, 미리보기 고양이도 입은 것을 입는다(자리마다 도형 또는 null 을 통째로)", () => {
    const cz = readFileSync("src/neko/look/NekoCustomizeModal.tsx", "utf8") as string;
    expect(cz).toMatch(/\{ key: "wear", icon: Shirt, title: "옷장", desc: "[^"]+" \},\n  \{ key: "finish"/); // 마지막 단계(확인) 바로 앞
    expect(cz).toContain('{STEPS[step].key === "wear" && <Wardrobe />}');
    expect(cz).toContain("preview?.setWear(Object.fromEntries(WEAR_SLOTS.map((s) => [s, worn[s]?.shape ?? null])));");
  });
});

describe("입을 것 미리보기 그림", () => {
  const recorder = () => {
    const log: string[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (t, k: string) => k in t ? t[k] : /Gradient$/.test(k) ? () => ({ addColorStop() {} }) : k === "getTransform" ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) : (...a: unknown[]) => { log.push(`${k}(${a.map((v) => (typeof v === "number" ? Math.round(v * 10) / 10 : "")).join(",")})`); },
      set: (t, k: string, v) => { t[k] = v; return true; },
    });
    return { ctx: ctx as unknown as CanvasRenderingContext2D, log };
  };

  it("옷은 옅은 고양이 몸(몸통과 네 다리) 위에 입혀 그린다 — 몸통 외곽을 그리고 다리 넷을 긋는다", () => {
    for (const slot of ["top", "bottom"] as const) {
      const { ctx, log } = recorder();
      drawWearThumb(ctx, slot, shape, 100, slot === "top" ? "jacket" : "pants");
      expect(log.filter((c) => c.startsWith("bezierCurveTo")).length).toBeGreaterThanOrEqual(WEAR_BODY_OUTLINE.segs.length);
      expect(log.filter((c) => c.startsWith("stroke")).length).toBeGreaterThanOrEqual(4);
      expect(log.some((c) => c.startsWith("fill"))).toBe(true);
    }
  });

  it("옷 그림은 엔진과 같은 것이다(본대로 구운 몸 위·자락) — 본마다 자락과 소매가 다르다", () => {
    // 그림판을 흉내 낸다: 무엇을 만들었는지만 본다
    const ctx = () => new Proxy({} as Record<string, unknown>, { get: (t, k: string) => k in t ? t[k] : /Gradient$/.test(k) ? () => ({ addColorStop() {} }) : k === "getImageData" ? () => ({ data: new Uint8ClampedArray(4).fill(200) }) : () => {}, set: (t, k: string, v) => { t[k] = v; return true; } });
    const make = (w: number, h: number) => ({ width: w, height: h, getContext: ctx }) as unknown as HTMLCanvasElement;
    const G = (cut: string) => composeGarment(shape, cut, 1, make)!;
    for (const cut of ["cape", "dress", "free"]) expect(G(cut).over).toBeTruthy();
    for (const cut of ["full", "top", "jacket", "pants"]) expect(G(cut).over).toBeNull();
    expect(G("pants").legs.map((l) => !!l)).toEqual([true, false, true, false]);
    expect(G("jacket").legs.map((l) => !!l)).toEqual([false, true, false, true]);
    expect(G("full").box).toEqual(GARMENT_BOX);
    expect(G("모르는 본").legs.map((l) => l?.reach)).toEqual([0.6, 0.6, 0.6, 0.6]); // 모르는 본은 전신 옷
    expect(composeGarment(shape, "top", 1, () => ({ width: 1, height: 1, getContext: () => null }) as never)).toBeNull(); // 그림판을 못 얻으면 없음
  });

  it("소품(머리·목·꼬리)은 모양 그대로 칸 가운데에 — 몸은 안 그린다", () => {
    for (const slot of ["head", "neck", "tail"] as const) {
      const { ctx, log } = recorder();
      drawWearThumb(ctx, slot, shape, 100);
      expect(log.some((c) => c.startsWith("bezierCurveTo"))).toBe(false);
      expect(log.some((c) => c.startsWith("fill"))).toBe(true);
    }
  });

  it("몸통 외곽은 엔진의 몸통(BODY_PTS)과 같은 숫자다", () => {
    const engine = readFileSync("src/neko/engine/neko-engine.js", "utf8") as string;
    const at = engine.indexOf("const BODY_PTS = sampleBez("), block = engine.slice(at, engine.indexOf("], 8);", at)).replace(/\s+/g, "");
    expect(block).toContain(`sampleBez(${JSON.stringify(WEAR_BODY_OUTLINE.start)},${JSON.stringify(WEAR_BODY_OUTLINE.segs).slice(0, -1)}`);
  });
});

describe("선물함의 입을 것 칸", () => {
  it("입을 것은 놓기 대신 입히기·벗기기 단추 하나, 끌어 놓기가 없다. 보통 선물은 그대로 놓기", () => {
    useNekoGifts.setState({ gifts: [plain, wear("w1", "하나", "head", 5), wear("w2", "둘", "head")] });
    render(<NekoGiftPanel />);
    const item = (title: string) => screen.getByText(title).closest("li") as HTMLElement;
    expect(within(item("하나")).getByRole("button", { name: "벗기기" })).toBeTruthy();
    expect(within(item("둘")).getByRole("button", { name: "입히기" })).toBeTruthy();
    expect(within(item("조약돌")).getByRole("button", { name: "놓기" })).toBeTruthy();
    for (const t of ["하나", "둘"]) {
      expect(within(item(t)).queryByRole("button", { name: /놓기|옮기기|걸기|치우기/ })).toBeNull();
      expect(item(t).className).not.toContain("neko-gifts__item--drag");
    }
    expect(item("조약돌").className).toContain("neko-gifts__item--drag");
    expect(item("하나").getAttribute("title")).toContain("입고 있음");
    expect(item("둘").getAttribute("title")).not.toContain("입고 있음");

    fireEvent.click(within(item("둘")).getByRole("button", { name: "입히기" }));
    expect(worn()).toEqual({ head: "w2" });
    expect(within(item("하나")).getByRole("button", { name: "입히기" })).toBeTruthy(); // 같은 자리의 다른 것은 벗었다
    fireEvent.click(within(item("둘")).getByRole("button", { name: "벗기기" }));
    expect(worn()).toEqual({});
  });
});
