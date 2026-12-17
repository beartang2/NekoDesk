// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const store = new Map<string, string>();
vi.mock("../api/tauri", () => ({
  settingsApi: { get: vi.fn(async (k: string) => store.get(k) ?? null), set: vi.fn(async (k: string, v: string) => void store.set(k, v)) },
  giftsApi: { add: vi.fn(async () => {}), patch: vi.fn(async () => true), remove: vi.fn(async () => {}) },
  memoryApi: { list: vi.fn(async () => []) },
}));
const h = vi.hoisted(() => ({
  leak: vi.fn((_t: string, _m: unknown) => false),
  think: vi.fn(async (): Promise<{ pick: string; why: string; extra?: Record<string, unknown> } | null> => null),
  draw: vi.fn(async (): Promise<{ shape: unknown; play?: string; size?: string } | null> => null),
}));
vi.mock("../agent/neko-mind", () => ({
  think: h.think,
  leaksFact: h.leak,
  loadMind: vi.fn(async () => ({})),
  mindMaterial: vi.fn(() => ["재료"]),
  recentInterests: vi.fn(async () => []),
}));
vi.mock("../agent/gift-draw", () => ({ drawGift: h.draw }));

import { GIFT_COLORS, drawShape, setShapeAccent, validateShape } from "./engine/gift-shape";
import { decorItems, useNekoGifts, type NekoGift } from "./gifts";
import { appEvents } from "../lib/events";
import { BOX_ID, TREE_ID, boxGiftId, boxIdOf, getSeason, isOpening, onSeason, seasonOf, setOpening, setSeason, xmasDecor, xmasTap, xmasWear, type Season } from "./xmasDay";
import { refreshXmas, setXmasDev } from "./xmasClock";
import { openXmasBox } from "./xmasBox";
import { BOX, BOX_OPEN, HAT, TREE } from "./xmasShapes";
import { useNekoStore } from "./nekoStore";

/**
 * 크리스마스 꾸미기(사용자 결정 2026-12-17): 12/20~25 산타 모자·작은 트리, 12/24 선물 상자(누르면 네코가 고른 선물). 아무것도 저장하지 않는다
 */
const OFF: Season = { hat: false, tree: false, box: false, year: 0 };
const pebble = { v: 1, parts: [{ t: "circle", x: 0, y: -4, r: 4, c: "gray" }] };
const gift = (id: string): NekoGift => ({ id, at: "", title: id, body: "", shape: validateShape(pebble) });

beforeEach(() => {
  store.clear();
  setOpening(false);
  setSeason(OFF);
  setXmasDev(null);
  useNekoGifts.setState({ gifts: [], loaded: false });
  h.leak.mockReset().mockReturnValue(false);
  h.think.mockReset().mockResolvedValue(null);
  h.draw.mockReset().mockResolvedValue(null);
});
afterEach(() => { vi.useRealTimers(); });

describe("때(앱 시간대 날짜)", () => {
  it("12/19 는 없고 20~25 은 모자·트리, 상자는 24 일뿐, 26 은 다시 없다", () => {
    expect(seasonOf("2026-12-19")).toEqual({ hat: false, tree: false, box: false, year: 2026 });
    expect(seasonOf("2026-12-20")).toEqual({ hat: true, tree: true, box: false, year: 2026 });
    expect(seasonOf("2026-12-23")).toMatchObject({ hat: true, tree: true, box: false });
    expect(seasonOf("2026-12-24")).toMatchObject({ hat: true, tree: true, box: true });
    expect(seasonOf("2026-12-25")).toMatchObject({ hat: true, tree: true, box: false });
    expect(seasonOf("2026-12-26")).toMatchObject({ hat: false, tree: false, box: false });
    expect(seasonOf("2026-11-24")).toMatchObject({ hat: false, tree: false, box: false });
    expect(seasonOf("2027-12-24")).toMatchObject({ box: true, year: 2027 });
  });

  it("refreshXmas 는 지금 날짜에 맞추고, 개발자 칸이 정하면 날짜와 상관없이 본다('실제'로 돌아온다)", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-17T03:00:00Z"));
    refreshXmas();
    expect(getSeason()).toMatchObject({ hat: false, tree: false, box: false });
    setXmasDev("tree");
    expect(getSeason()).toMatchObject({ hat: true, tree: true, box: false, year: 2026 });
    setXmasDev("box");
    expect(getSeason()).toMatchObject({ hat: true, tree: true, box: true });
    setXmasDev(null);
    expect(getSeason()).toMatchObject({ hat: false, tree: false, box: false });
    vi.setSystemTime(new Date("2026-12-24T03:00:00Z"));
    refreshXmas();
    expect(getSeason()).toMatchObject({ hat: true, tree: true, box: true });
  });

  it("바뀔 때만 알린다", () => {
    const fn = vi.fn();
    const off = onSeason(fn);
    setSeason(seasonOf("2026-12-22"));
    setSeason(seasonOf("2026-12-22"));
    expect(fn).toHaveBeenCalledTimes(1);
    off();
  });
});

describe("트리·상자(선물 목록에 얹는 가상 물건)", () => {
  it("때가 아니면 선물만. 때면 선물 뒤에 트리(12/20~25), 상자(24일)가 바닥에 놓인다", () => {
    const gifts = [{ ...gift("a"), placed: { surface: "floor" as const, u: 0.3, at: "dock" as const } }];
    expect(decorItems(gifts, "dock").map((d) => d.id)).toEqual(["a"]);
    setSeason(seasonOf("2026-12-22"));
    expect(decorItems(gifts, "dock").map((d) => d.id)).toEqual(["a", TREE_ID]);
    setSeason(seasonOf("2026-12-24"));
    const items = decorItems(gifts, "dock");
    expect(items.map((d) => d.id)).toEqual(["a", TREE_ID, BOX_ID]);
    for (const d of items.slice(1)) expect(d).toMatchObject({ surface: "floor", at: "dock" });
    expect(items.find((d) => d.id === TREE_ID)).toMatchObject({ play: "bat", shape: TREE });
  });

  it("방·거실·마당 어디서나 놓인다. 마당은 주 모니터에만", () => {
    setSeason(seasonOf("2026-12-24"));
    for (const at of ["sidebar", "dock", "screen"] as const) expect(xmasDecor([], at).map((d) => d.id)).toEqual([TREE_ID, BOX_ID]);
    expect(xmasDecor([], "screen", { id: "m1", main: "m1" })).toHaveLength(2);
    expect(xmasDecor([], "screen", { id: "m2", main: "m1" })).toEqual([]);
  });

  it("그해 상자 선물이 있으면 상자는 없다(다른 기기가 먼저 열었어도). 다른 해 것은 상관없다", () => {
    setSeason(seasonOf("2026-12-24"));
    expect(xmasDecor([{ id: boxGiftId(2025) }], "dock").map((d) => d.id)).toEqual([TREE_ID, BOX_ID]);
    expect(xmasDecor([{ id: boxGiftId(2026) }], "dock").map((d) => d.id)).toEqual([TREE_ID]);
  });

  it("여는 중엔 뚜껑이 열린 모습", () => {
    setSeason(seasonOf("2026-12-24"));
    expect(xmasDecor([], "dock").find((d) => d.id === BOX_ID)!.shape).toBe(BOX);
    h.think.mockImplementation(() => new Promise(() => {}));
    void openXmasBox();
    expect(isOpening()).toBe(true);
    expect(xmasDecor([], "dock").find((d) => d.id === BOX_ID)!.shape).toBe(BOX_OPEN);
  });
});

describe("산타 모자(입은 것의 머리 칸)", () => {
  it("12/20~25 엔 쓰던 머리 물건을 덮어 모자를 쓰고, 다른 자리는 그대로. 때가 아니면 손대지 않는다", () => {
    const worn = { head: validateShape(pebble), neck: validateShape(pebble), tail: null };
    expect(xmasWear(worn)).toBe(worn);
    setSeason(seasonOf("2026-12-21"));
    const w = xmasWear(worn);
    expect(w.head).toBe(HAT);
    expect(w.neck).toBe(worn.neck);
    expect(w.tail).toBeNull();
    expect(worn.head).not.toBe(HAT); // 선물함의 것은 그대로(26일에 돌아온다)
    expect(xmasWear({}).head).toBe(HAT);
  });
});

describe("포인트 색 \"accent\"", () => {
  it("도형 검사를 지나가고(모델 색 목록엔 없다), 그릴 때 지금 포인트 색으로 칠한다", () => {
    expect(GIFT_COLORS).not.toContain("accent");
    for (const s of [HAT, TREE, BOX, BOX_OPEN]) {
      const v = validateShape(s);
      expect(v.parts.length).toBe(s.parts.length);
      expect(JSON.stringify(v)).toContain("accent");
    }
    const stops: string[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (t, k: string) => k in t ? t[k] : k === "createLinearGradient" || k === "createRadialGradient" ? () => ({ addColorStop: (_: number, c: string) => void stops.push(c) }) : () => ({}),
      set: (t, k: string, v) => { t[k] = v; return true; },
    }) as unknown as CanvasRenderingContext2D;
    setShapeAccent("#102030");
    drawShape(ctx, validateShape({ v: 1, parts: [{ t: "rrect", x: 0, y: -8, w: 10, h: 10, rad: 1, rot: 0, c: "accent" }] }), 0, 0, 1, 0);
    expect(stops).toContain("rgb(16,32,48)");
    stops.length = 0;
    setShapeAccent("#e86a92");
    drawShape(ctx, validateShape({ v: 1, parts: [{ t: "rrect", x: 0, y: -8, w: 10, h: 10, rad: 1, rot: 0, c: "accent" }] }), 0, 0, 1, 0);
    expect(stops).toContain("rgb(232,106,146)");
  });

  it("색 형식이 아닌 값은 무시한다", () => {
    setShapeAccent("#e86a92");
    setShapeAccent("red");
    setShapeAccent("");
    const stops: string[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (t, k: string) => k in t ? t[k] : k === "createLinearGradient" ? () => ({ addColorStop: (_: number, c: string) => void stops.push(c) }) : () => ({}),
      set: (t, k: string, v) => { t[k] = v; return true; },
    }) as unknown as CanvasRenderingContext2D;
    drawShape(ctx, validateShape({ v: 1, parts: [{ t: "rrect", x: 0, y: -8, w: 10, h: 10, rad: 1, rot: 0, c: "accent" }] }), 0, 0, 1, 0);
    expect(stops).toContain("rgb(232,106,146)");
  });
});

describe("24일 상자 열기(모델은 대역)", () => {
  const ok = () => {
    h.think.mockResolvedValue({ pick: "작은 양말", why: "", extra: { say: "메리 크리스마스" } });
    h.draw.mockResolvedValue({ shape: validateShape(pebble), play: "roll", size: "small" });
  };
  beforeEach(() => {
    setSeason(seasonOf("2026-12-24"));
    useNekoStore.setState((s) => ({ stage: { ...s.stage, placement: "dock" } }));
  });

  it("네코가 골라 그리면 선물함에 한 번 넣고 그 자리에 놓는다. 상자는 사라지고 건네는 말을 한다", async () => {
    ok();
    const said: string[] = [];
    const off = appEvents.on("nekoSays", (t) => said.push(t));
    expect(await openXmasBox()).toBe(true);
    off();
    const g = useNekoGifts.getState().gifts;
    expect(g).toHaveLength(1);
    expect(g[0]).toMatchObject({ id: boxGiftId(2026), title: "작은 양말", body: "메리 크리스마스", play: "roll", size: "small", placed: { at: "dock", surface: "floor" } });
    expect(decorItems(g, "dock").map((d) => d.id)).toEqual([boxGiftId(2026), TREE_ID]); // 상자는 없고 선물이 있다
    expect(said).toEqual(["메리 크리스마스"]);
    expect(isOpening()).toBe(false);
    expect(await openXmasBox()).toBe(false); // 이미 열렸다
    expect(h.think).toHaveBeenCalledTimes(1);
  });

  it("못 고르거나 못 그리면 아무것도 안 넣고 상자가 닫힌 채 남는다(다시 누르면 다시)", async () => {
    expect(await openXmasBox()).toBe(false);
    expect(isOpening()).toBe(false);
    h.think.mockResolvedValue({ pick: "작은 양말", why: "" });
    expect(await openXmasBox()).toBe(false); // 그림이 안 나왔다
    h.think.mockRejectedValueOnce(new Error("끊김"));
    expect(await openXmasBox()).toBe(false);
    expect(useNekoGifts.getState().gifts).toEqual([]);
    expect(decorItems([], "dock").map((d) => d.id)).toContain(BOX_ID);
    ok();
    expect(await openXmasBox()).toBe(true); // 다시
  });

  it("여는 중에 또 눌러도 한 번만 부른다. 상자가 없는 날·이미 열린 해엔 부르지 않는다", async () => {
    ok();
    xmasTap(BOX_ID);
    xmasTap(BOX_ID);
    xmasTap(TREE_ID); // 트리는 눌러도 아무 일 없다
    await vi.waitFor(() => expect(useNekoGifts.getState().gifts).toHaveLength(1));
    expect(h.think).toHaveBeenCalledTimes(1);
    useNekoGifts.setState({ gifts: [] });
    useNekoGifts.setState({ gifts: [gift(boxGiftId(2026))] });
    h.think.mockClear();
    expect(await openXmasBox()).toBe(false);
    setSeason(seasonOf("2026-12-23"));
    useNekoGifts.setState({ gifts: [] });
    expect(await openXmasBox()).toBe(false);
    expect(h.think).not.toHaveBeenCalled();
  });

  it("고르는 동안 다른 기기가 먼저 열었으면(같은 번호의 선물이 생겼다) 또 넣지 않는다", async () => {
    ok();
    h.draw.mockImplementation(async () => { useNekoGifts.setState({ gifts: [gift(boxGiftId(2026))] }); return { shape: validateShape(pebble), play: "roll", size: "small" }; });
    expect(await openXmasBox()).toBe(false);
    expect(useNekoGifts.getState().gifts).toHaveLength(1);
  });

  it("사용자 사실을 담은 이름·예전에 만든 이름은 버리고(상자는 남는다), 만든 이름은 기록에 남긴다", async () => {
    ok();
    h.leak.mockReturnValue(true);
    expect(await openXmasBox()).toBe(false);
    expect(h.leak).toHaveBeenCalledWith("작은 양말", expect.anything());
    h.leak.mockReturnValue(false);
    useNekoGifts.setState({ gifts: [gift("작은 양말")] }); // 선물함에 이미 같은 이름이 있다
    expect(await openXmasBox()).toBe(false);
    useNekoGifts.setState({ gifts: [] });
    expect(await openXmasBox()).toBe(true);
    await vi.waitFor(() => expect(store.get("neko_made_titles") ?? "").toContain("작은 양말"));
  });

  it("개발자 칸에서 연 것은 따로 적는다 — 진짜 24일 상자는 그대로 남는다", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-24T03:00:00Z"));
    ok();
    setXmasDev("box");
    expect(boxIdOf(getSeason())).toBe("xmas-box-dev");
    expect(await openXmasBox()).toBe(true);
    expect(useNekoGifts.getState().gifts.map((g) => g.id)).toEqual(["xmas-box-dev"]);
    expect(xmasDecor(useNekoGifts.getState().gifts, "dock").map((d) => d.id)).toEqual([TREE_ID]); // 보는 중엔 상자가 사라진다
    setXmasDev(null); // 날짜대로: 진짜 24일
    expect(xmasDecor(useNekoGifts.getState().gifts, "dock").map((d) => d.id)).toEqual([TREE_ID, BOX_ID]);
    h.think.mockResolvedValue({ pick: "구름 모양 쿠션", why: "", extra: { say: "메리 크리스마스" } });
    expect(await openXmasBox()).toBe(true); // 진짜 상자도 열 수 있다
    expect(useNekoGifts.getState().gifts.map((g) => g.id)).toEqual(["xmas-box-dev", "xmas-box-2026"]);
  });
});
