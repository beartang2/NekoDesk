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
vi.mock("../agent/mind/neko-mind", () => ({
  think: h.think,
  leaksFact: h.leak,
  loadMind: vi.fn(async () => ({})),
  mindMaterial: vi.fn(() => ["재료"]),
  recentInterests: vi.fn(async () => []),
}));
vi.mock("../agent/walk/gift-draw", () => ({ drawGift: h.draw }));

import { GIFT_COLORS, drawShape, setShapeAccent, shapeBounds, validateShape } from "./engine/gift-shape";
import { decorItems, useNekoGifts, type NekoGift } from "./gifts";
import { appEvents } from "../lib/events";
import { BOX_ID, HAT_ID, TREE_ID, TREE_STEPS, isHop, __resetXmasSpots, arrivalOn, boxGiftId, boxIdOf, clearMade, getSeason, isOpening, markMade, moveXmas, onSeason, pendingIds, seasonOf, setArrival, setOpenStage, setOpening, setSeason, setTreeK, xmasBringing, xmasDecor, xmasTap, xmasU, xmasWear, type Season } from "./xmasDay";
import { refreshXmas, setXmasDev } from "./xmasClock";
import { openXmasBox } from "./xmasBox";
import { BOX, BOX_K, BOX_OPEN, BOX_POP, BOX_UNTIE, HAT, TREE, TREE_ORNAMENTS, still, treeUpTo } from "./xmasShapes";
import { useNekoStore } from "./nekoStore";
import { decorAt, decorDims, decorK } from "./engine/decor-draw";
import { setStageK, stageS } from "./engine/stage-scale";

/**
 * 크리스마스 꾸미기(사용자 결정 2026-12-17): 12/20~25 산타 모자·작은 트리, 12/24 선물 상자(누르면 네코가 고른 선물). 아무것도 저장하지 않는다
 */
const OFF: Season = { hat: false, tree: false, box: false, year: 0 };
const pebble = { v: 1, parts: [{ t: "circle", x: 0, y: -4, r: 4, c: "gray" }] };
const gift = (id: string): NekoGift => ({ id, at: "", title: id, body: "", shape: validateShape(pebble) });

beforeEach(() => {
  store.clear();
  setOpenStage(0); setArrival(false); clearMade(); setTreeK(Infinity); __resetXmasSpots();
  setXmasDev(null); // 먼저: 실제 날짜로 다시 본다(refreshXmas) — 12/20~25 에 돌리면 때가 켜진다
  setSeason(OFF); // 그 뒤에 끈다(시험은 오늘 날짜와 상관없이 '때가 아님'에서 시작한다)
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

  it("여는 중엔 리본이 풀렸다가(바로) 뚜껑이 열린 모습(고르는 동안). 못 골라도 닫힌 모습으로 돌아온다", async () => {
    setSeason(seasonOf("2026-12-24"));
    expect(xmasDecor([], "dock").find((d) => d.id === BOX_ID)!.shape).toBe(BOX);
    let release: () => void = () => {};
    h.think.mockImplementation(() => new Promise((ok) => { release = () => ok(null); }));
    const open = openXmasBox();
    expect(isOpening()).toBe(true);
    expect(xmasDecor([], "dock").find((d) => d.id === BOX_ID)!.shape).toBe(BOX_UNTIE);
    await vi.waitFor(() => expect(xmasDecor([], "dock").find((d) => d.id === BOX_ID)!.shape).toBe(BOX_OPEN));
    release();
    expect(await open).toBe(false);
    expect(isOpening()).toBe(false);
    expect(xmasDecor([], "dock").find((d) => d.id === BOX_ID)!.shape).toBe(BOX);
  });

  it("누르면 리본이 풀리고(1) 뚜껑이 솟았다(2) 비스듬히 열린다(3) — 중간 모습을 건너뛰지 않는다", () => {
    setSeason(seasonOf("2026-12-24"));
    const shapeAt = (n: 0 | 1 | 2 | 3) => { setOpenStage(n); return xmasDecor([], "dock").find((d) => d.id === BOX_ID)!.shape; };
    expect([shapeAt(0), shapeAt(1), shapeAt(2), shapeAt(3)]).toEqual([BOX, BOX_UNTIE, BOX_POP, BOX_OPEN]);
  });
});

describe("산타 모자(입은 것의 머리 칸)", () => {
  it("12/20~25 엔 쓰던 머리 물건을 덮어 모자를 쓰고, 다른 자리는 그대로. 때가 아니면 손대지 않는다", () => {
    const worn = { head: validateShape(pebble), neck: validateShape(pebble), tail: null };
    expect(xmasWear(worn)).toBe(worn);
    setSeason(seasonOf("2026-12-21"));
    const w = xmasWear(worn);
    expect(w.head).toEqual({ shape: HAT, fx: true }); // fx: 쓸 때 툭 얹히고 걸음 따라 달랑·벗으면 쏙(엔진)
    expect(w.neck).toBe(worn.neck);
    expect(w.tail).toBeNull();
    expect(worn.head).not.toEqual({ shape: HAT, fx: true }); // 선물함의 것은 그대로(26일에 돌아온다)
    expect(xmasWear({}).head).toEqual({ shape: HAT, fx: true });
  });
});

describe("그림 크기는 단계가 바뀌어도 같다(별이 달려도 트리 몸이, 뚜껑이 솟아도 상자 몸이 줄지 않는다)", () => {
  /** 그릴 배율은 칸의 긴 변에 맞춘다(decorDims) — 이 값이 같으면 몸이 같은 크기로 그려진다 */
  const side = (s: Parameters<typeof validateShape>[0]) => { const b = shapeBounds(validateShape(s)); return Math.max(b.w, b.h); };
  it("트리: 맨 트리 → 장식 → 별까지 긴 변이 같다", () => {
    const all = [treeUpTo(0), ...Array.from({ length: TREE_ORNAMENTS.length + 1 }, (_, k) => treeUpTo(k + 1)), TREE];
    for (const s of all) expect(side(s)).toBeCloseTo(side(TREE), 6);
  });
  it("상자: 닫힘·풀림·뚜껑 솟음·열림이 같고, 닫힌 상자는 칸 맞춤 전 크기(BOX_K 배율)로 돌아온다", () => {
    for (const s of [BOX, BOX_UNTIE, BOX_POP, BOX_OPEN]) expect(side(s)).toBeCloseTo(side(BOX), 6);
    expect(BOX_K).toBeGreaterThan(1);
    const { fit: _f, ...old } = BOX;
    expect(side(BOX) / BOX_K).toBeCloseTo(side(old as never), 4); // 닫힌 상자가 예전 긴 변과 같은 크기로 그려진다
  });
  it("호스트가 상자에 BOX_K 배율을 준다", () => {
    setSeason(seasonOf("2026-12-24"));
    expect(decorItems([], "dock").find((d) => d.id === BOX_ID)).toMatchObject({ scale: BOX_K });
  });
});

describe("포인트 색 \"accent\"", () => {
  it("도형 검사를 지나가고(모델 색 목록엔 없다), 그릴 때 지금 포인트 색으로 칠한다", () => {
    expect(GIFT_COLORS).not.toContain("accent");
    for (const s of [TREE, BOX, BOX_OPEN]) {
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

  it("산타 모자는 포인트 색을 바꿔도 늘 같은 빨강이다(사용자 2026-12-22) — 트리는 따라 바뀐다", () => {
    const paints = (s: typeof HAT, accent: string) => {
      const out: string[] = [];
      const ctx = new Proxy({} as Record<string, unknown>, {
        get: (t, k: string) => k in t ? t[k] : /Gradient$/.test(k) ? () => ({ addColorStop: (_: number, c: string) => void out.push(c) }) : () => ({}),
        set: (t, k: string, v) => { if (typeof v === "string") out.push(v); t[k] = v; return true; },
      }) as unknown as CanvasRenderingContext2D;
      setShapeAccent(accent);
      drawShape(ctx, validateShape(s), 0, 0, 1, 0);
      return out.join("|");
    };
    const accents = ["#5b9bd5", "#7fbf6a", "#8b5cf6"], hats = accents.map((a) => paints(HAT, a));
    expect(new Set(hats).size).toBe(1);
    expect(hats[0]).toContain("rgb(204,34,48)"); // 검사(validateShape)에서 회색으로 떨어지지 않는다
    expect(GIFT_COLORS).not.toContain("santa");
    expect(new Set(accents.map((a) => paints(TREE, a))).size).toBe(3);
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

describe("처음 자리", () => {
  afterEach(() => setStageK(1));
  it("방·거실 어느 폭에서나 트리·24일 상자·장난감 바구니(낚싯대까지)가 서로 안 겹치고 무대 안에 있다", () => {
    setSeason(seasonOf("2026-12-24"));
    for (const [k, at, W, H] of [[1, "sidebar", 160, 200], [1, "sidebar", 220, 200], [1, "sidebar", 300, 240], [0.7, "sidebar", 320, 200], [1, "dock", 400, 170], [1, "dock", 800, 120], [1, "dock", 1200, 240], [0.7, "dock", 375, 300], [0.7, "dock", 800, 375]] as const) {
      setStageK(k);
      const S = stageS(W, H - 6, at), g = { W, floorY: H - 6, S };
      const spans = xmasDecor([], at).map((d) => {
        const shape = validateShape(d.shape), { w, h } = decorDims(shape, decorK(shape, d.size, d.scale, at, g).k, S), x = decorAt({ surface: "floor", u: d.u, at }, h, g, w)[0];
        return [x - w / 2, x + w / 2];
      });
      spans.push([W - 80 * S, W]); // 바구니(가운데 W − 46·S)와 왼쪽으로 기운 막대·깃털
      spans.sort((a, b) => a[0] - b[0]);
      expect(spans).toHaveLength(3);
      expect(spans[0][0], `${at} ${W}`).toBeGreaterThanOrEqual(0);
      for (let i = 1; i < 3; i++) expect(spans[i][0], `${at} ${W} ${i}`).toBeGreaterThanOrEqual(spans[i - 1][1]);
    }
  });
});

describe("끌어서 옮기기(선물함에 없는 물건 — 자리를 이 기기에 기억)", () => {
  beforeEach(() => { setSeason(seasonOf("2026-12-24")); useNekoStore.setState((s) => ({ stage: { ...s.stage, placement: "dock" } })); });

  it("처음 자리에서 끌어 옮기면 그 자리가 장소마다 따로 남고(바닥 위 가로 자리만), 선물함의 place 가 이 물건을 옮긴다", () => {
    const first = xmasU(TREE_ID, "dock");
    useNekoGifts.getState().place(TREE_ID, { surface: "wall", u: 0.31, v: 0.5 }); // 벽 자리여도 u 만 쓴다
    expect(xmasU(TREE_ID, "dock")).toBe(0.31);
    expect(xmasU(TREE_ID, "sidebar")).not.toBe(0.31); // 장소마다 따로
    expect(xmasDecor([], "dock").find((d) => d.id === TREE_ID)).toMatchObject({ u: 0.31, surface: "floor" });
    moveXmas(BOX_ID, "screen", 7); // 범위 밖은 묶는다
    expect(xmasU(BOX_ID, "screen")).toBe(1);
    expect(first).not.toBe(0.31);
    expect(JSON.parse(localStorage.getItem("neko_xmas_spots") ?? "{}")["2026:xmas:tree@dock"]).toBe(0.31);
    useNekoGifts.getState().place(TREE_ID, null); // '정리' 는 없다 — 아무 일 없다
    expect(xmasU(TREE_ID, "dock")).toBe(0.31);
    expect(useNekoGifts.getState().gifts).toEqual([]); // 선물함엔 안 들어간다
  });

  it("해가 바뀌면 처음 자리부터", () => {
    moveXmas(TREE_ID, "dock", 0.2);
    setSeason(seasonOf("2027-12-24"));
    expect(xmasU(TREE_ID, "dock")).not.toBe(0.2);
  });

  it("상자 선물은 상자가 있던 자리(옮긴 자리)에 놓인다", async () => {
    h.think.mockResolvedValue({ pick: "작은 양말", why: "", extra: { say: "메리 크리스마스" } });
    h.draw.mockResolvedValue({ shape: validateShape(pebble), play: "roll", size: "small" });
    moveXmas(BOX_ID, "dock", 0.42);
    expect(await openXmasBox()).toBe(true);
    expect(useNekoGifts.getState().gifts[0].placed).toMatchObject({ at: "dock", surface: "floor", u: 0.42 });
  });
});

describe("마당의 모니터 — 선물처럼 모니터에 붙고 모니터별로 자리를 기억한다(사용자 2026-12-21)", () => {
  const scr = (id: string, known = ["m1", "m2"]) => ({ id, main: "m1", known });
  beforeEach(() => { setSeason(seasonOf("2026-12-24")); __resetXmasSpots(); useNekoStore.setState((s) => ({ stage: { ...s.stage, placement: "screen" } })); });
  afterEach(() => { __resetXmasSpots(); });
  const at = (id: string, pick: ReturnType<typeof scr>) => xmasDecor([], "screen", pick).find((d) => d.id === id);

  it("한 번도 안 옮겼으면 지금처럼 주 모니터의 기본 자리에만 보인다", () => {
    expect(at(TREE_ID, scr("m1"))).toMatchObject({ u: 0.92, at: "screen" });
    expect(at(TREE_ID, scr("m2"))).toBeUndefined();
    expect(at(BOX_ID, scr("m2"))).toBeUndefined();
  });

  it("끌어서 다른 모니터에 놓으면 거기서 보이고(주 모니터에선 사라진다), 놓은 자리(u)가 그 모니터 것으로 남는다. 물건마다 따로", () => {
    useNekoGifts.getState().place(TREE_ID, { surface: "floor", u: 0.3 }, "screen", "m2");
    expect(at(TREE_ID, scr("m2"))).toMatchObject({ u: 0.3 });
    expect(at(TREE_ID, scr("m1"))).toBeUndefined();
    expect(at(BOX_ID, scr("m1"))).toBeDefined(); // 상자는 안 옮겼다
    expect(JSON.parse(localStorage.getItem("neko_xmas_spots") ?? "{}")["2026:xmas:tree@screen:m2"]).toBe(0.3);
    expect(JSON.parse(localStorage.getItem("neko_xmas_home") ?? "{}")["2026:xmas:tree"]).toBe("m2");
    // 같은 모니터 안에서 다시 옮기면 그 모니터의 자리만 바뀐다
    useNekoGifts.getState().place(TREE_ID, { surface: "wall", u: 0.6, v: 0.5 }, "screen", "m2");
    expect(at(TREE_ID, scr("m2"))).toMatchObject({ u: 0.6 });
    // 주 모니터로 되돌리면 주 모니터 기본 자리(옮긴 적 없다)에, m2 의 자리는 기억해 둔다
    useNekoGifts.getState().place(TREE_ID, { surface: "floor", u: 0.45 }, "screen", "m1");
    expect(at(TREE_ID, scr("m1"))).toMatchObject({ u: 0.45 });
    expect(at(TREE_ID, scr("m2"))).toBeUndefined();
    expect(xmasU(TREE_ID, "screen", { id: "m2", main: "m1" })).toBe(0.6);
  });

  it("예전 저장값(모니터를 안 가리던 `…@screen`)은 주 모니터 자리로 읽어 이어 쓴다 — 옮긴 적 있는 사용자 자리가 사라지지 않는다. 다른 모니터엔 안 쓴다", () => {
    moveXmas(TREE_ID, "screen", 0.4); // 모니터를 안 주면 예전 키
    expect(JSON.parse(localStorage.getItem("neko_xmas_spots") ?? "{}")["2026:xmas:tree@screen"]).toBe(0.4);
    expect(at(TREE_ID, scr("m1"))).toMatchObject({ u: 0.4 });
    expect(xmasU(TREE_ID, "screen", { id: "m2", main: "m1" })).toBe(0.92);
    moveXmas(TREE_ID, "screen", 0.1, "m1"); // 새 키가 이긴다
    expect(at(TREE_ID, scr("m1"))).toMatchObject({ u: 0.1 });
  });

  it("놓인 모니터가 빠져 있으면 주 모니터에 보이고(자리는 그 모니터 것 그대로 두지 않고 주 모니터 자리), 다시 꽂으면 제자리로 돌아간다 — 선물과 같다", () => {
    moveXmas(TREE_ID, "screen", 0.3, "m2");
    expect(at(TREE_ID, scr("m1", ["m1"]))).toMatchObject({ u: 0.92 });
    expect(at(TREE_ID, scr("m2", ["m1"]))).toBeUndefined();
    expect(at(TREE_ID, scr("m2"))).toMatchObject({ u: 0.3 });
    expect(at(TREE_ID, scr("m1"))).toBeUndefined();
  });

  it("모니터를 모르면(화면 목록 전) 예전처럼 모니터를 안 가린다. 방·거실은 모니터 얘기가 없다", () => {
    expect(xmasDecor([], "screen").map((d) => d.id)).toEqual([TREE_ID, BOX_ID]);
    moveXmas(TREE_ID, "dock", 0.2, "m2"); // 방·거실에 모니터를 줘도 안 본다
    expect(xmasU(TREE_ID, "dock")).toBe(0.2);
    expect(JSON.parse(localStorage.getItem("neko_xmas_home") ?? "{}")["2026:xmas:tree"]).toBeUndefined();
  });

  it("옮기면 보는 쪽에 알린다(바뀜 표가 달라지고 구독이 불린다)", () => {
    const f = vi.fn();
    const off = onSeason(f);
    moveXmas(BOX_ID, "screen", 0.5, "m2");
    expect(f).toHaveBeenCalledTimes(1);
    off();
  });

  it("상자 선물은 상자가 옮겨 놓인 모니터에서 나온다(안 옮겼으면 모니터를 안 적는다 — 주 모니터)", async () => {
    h.think.mockResolvedValue({ pick: "작은 양말", why: "", extra: { say: "메리 크리스마스" } });
    h.draw.mockResolvedValue({ shape: validateShape(pebble), play: "roll", size: "small" });
    moveXmas(BOX_ID, "screen", 0.42, "m2");
    expect(await openXmasBox()).toBe(true);
    expect(useNekoGifts.getState().gifts[0].placed).toMatchObject({ at: "screen", surface: "floor", u: 0.42, screen: "m2" });
  });
});

describe("생기는 연출(처음 생길 때 네코가 가져와 놓는다)", () => {
  beforeEach(() => { setSeason(seasonOf("2026-12-24")); });

  it("꺼 둔 곳(기본)에선 처음부터 보이고, 켜면 이 기기에서 만들어졌다고 적히기 전까지 엔진에만 bring 으로 넘어간다(트리 → 상자 차례)", () => {
    expect(arrivalOn()).toBe(false);
    expect(xmasDecor([], "dock").map((d) => d.id)).toEqual([TREE_ID, BOX_ID]);
    expect(xmasBringing([], "dock")).toEqual([]);
    setArrival(true);
    expect(xmasDecor([], "dock")).toEqual([]); // 선물 창·빈 방엔 안 보인다
    const b = xmasBringing([], "dock");
    expect(b.map((d) => d.id)).toEqual([TREE_ID, BOX_ID]);
    expect(b.every((d) => d.bring === true)).toBe(true);
    expect(b[0].shape).toEqual(treeUpTo(0)); // 맨 트리로 놓인 뒤 장식을 단다
    expect(pendingIds([])).toEqual([HAT_ID, TREE_ID, BOX_ID]); // 모자 → 트리 → 상자
    markMade(HAT_ID);
    markMade(TREE_ID);
    expect(pendingIds([])).toEqual([BOX_ID]);
    expect(xmasDecor([], "dock").map((d) => d.id)).toEqual([TREE_ID]);
    markMade(BOX_ID);
    expect(pendingIds([])).toEqual([]);
    expect(xmasBringing([], "dock")).toEqual([]);
    expect(JSON.parse(localStorage.getItem("neko_xmas_made") ?? "[]")).toEqual(["2026:xmas:hat", "2026:xmas:tree", "2026:xmas:box"]); // 이 기기에 기억(해마다 한 번)
    clearMade(); // 개발자 칸 '생기는 연출'
    expect(pendingIds([])).toEqual([HAT_ID, TREE_ID, BOX_ID]);
  });

  it("그해 상자 선물이 있으면 상자는 안 만든다. 트리는 장식을 하나씩 달아 간다", () => {
    setArrival(true);
    expect(pendingIds([{ id: boxGiftId(2026) }])).toEqual([HAT_ID, TREE_ID]);
    markMade(HAT_ID);
    markMade(TREE_ID);
    expect(TREE_STEPS).toBe(TREE_ORNAMENTS.length + 1);
    const partsAt = (k: number) => { setTreeK(k); return xmasDecor([], "dock").find((d) => d.id === TREE_ID)!.shape.parts.length; };
    const counts = [0, 1, 3, TREE_ORNAMENTS.length, TREE_STEPS].map(partsAt);
    for (let i = 1; i < counts.length; i++) expect(counts[i]).toBeGreaterThan(counts[i - 1]);
    expect(partsAt(Infinity)).toBe(TREE.parts.length); // 다 단 모습
  });

  it("반짝·살랑은 도형 데이터(mv)다 — 움직임 줄이기·폰은 still() 로 멈춘다", () => {
    const moving = (s: { parts: object[] }) => s.parts.filter((p) => "mv" in p).length;
    expect(moving(TREE)).toBeGreaterThan(8); // 매달린 방울(끈+방울)·별·반짝이
    expect(moving(BOX)).toBeGreaterThan(3);
    expect(moving(still(TREE))).toBe(0);
    expect(still(TREE).parts.length).toBe(TREE.parts.length);
    expect(JSON.stringify(validateShape(TREE))).toContain('"mv":"swing"'); // 도형 검사를 지나도 남는다
  });
});

describe("모자 만들기·개발자 표시·상자 선물의 튀어 오름", () => {
  it("연출을 켜면 모자도 처음엔 안 쓴 채(엔진이 입은 것이 바뀌어야 툭 얹는다)이고, 만들어졌다고 적히면 쓴다", () => {
    setSeason(seasonOf("2026-12-22"));
    setArrival(true);
    expect(xmasWear({}).head).toBeUndefined();
    markMade(HAT_ID);
    expect(xmasWear({}).head).toEqual({ shape: HAT, fx: true });
  });

  it("개발자 칸이 본 것은 따로 적어 진짜 12/20·24 연출을 쓰지 않는다", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-22T03:00:00Z"));
    setArrival(true);
    setXmasDev("tree");
    markMade(TREE_ID);
    expect(JSON.parse(localStorage.getItem("neko_xmas_made") ?? "[]")).toEqual(["dev:2026:xmas:tree"]);
    setXmasDev(null); // 날짜대로: 진짜 12/22
    expect(pendingIds([])).toEqual([HAT_ID, TREE_ID]);
    setXmasDev("tree");
    clearMade(); // 개발자 '생기는 연출 다시' 는 개발자 표시만 지운다
    markMade(TREE_ID);
    setXmasDev(null);
    markMade(HAT_ID);
    expect(pendingIds([])).toEqual([TREE_ID]);
  });

  it("상자에서 나온 선물은 잠깐 hop(위로 튀어 올랐다 떨어진다)이고 그 뒤엔 보통 선물이다", async () => {
    setSeason(seasonOf("2026-12-24"));
    useNekoStore.setState((st) => ({ stage: { ...st.stage, placement: "dock" } }));
    h.think.mockResolvedValue({ pick: "작은 양말", why: "", extra: { say: "메리 크리스마스" } });
    h.draw.mockResolvedValue({ shape: validateShape(pebble), play: "roll", size: "small" });
    expect(await openXmasBox()).toBe(true);
    const id = boxGiftId(2026);
    expect(isHop(id)).toBe(true);
    expect(decorItems(useNekoGifts.getState().gifts, "dock").find((d) => d.id === id)).toMatchObject({ hop: true });
    await vi.waitFor(() => expect(isHop(id)).toBe(false), { timeout: 5000 });
    expect(decorItems(useNekoGifts.getState().gifts, "dock").find((d) => d.id === id)).not.toHaveProperty("hop");
  });
});
