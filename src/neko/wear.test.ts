// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

/** 입을 것(docs/neko-wear.md): 선물 하나 = 입을 것 하나, 자리마다 하나, 선물 하나씩 저장·동기화. 백엔드는 sync::gift_* 처럼 흉내 */
const store = new Map<string, string>();
const dbGifts = (): Record<string, unknown>[] => JSON.parse(store.get("neko_gifts") ?? "[]");
const saveDb = (l: Record<string, unknown>[]) => void store.set("neko_gifts", JSON.stringify(l));
vi.mock("../api/tauri", () => ({
  settingsApi: { get: vi.fn(async (k: string) => store.get(k) ?? null), set: vi.fn(async (k: string, v: string) => void store.set(k, v)) },
  giftsApi: {
    add: vi.fn(async (g: { id: string }) => saveDb([...dbGifts().filter((x) => x.id !== g.id), g])),
    patch: vi.fn(async (id: string, p: Record<string, unknown>) => {
      const l = dbGifts(), g = l.find((x) => x.id === id);
      if (!g) return false;
      for (const [k, v] of Object.entries(p)) { if (v === null) delete g[k]; else g[k] = v; }
      saveDb(l);
      return true;
    }),
    remove: vi.fn(async (ids: string[]) => saveDb(dbGifts().filter((x) => !ids.includes(x.id as string)))),
  },
}));

import { capGifts, parseWear, useNekoGifts, type NekoGift } from "./gifts";
import { putOn, takeOff, wearItems, wornBySlot } from "./wear";

const SHAPE = { v: 1, parts: [{ t: "circle", x: 0, y: -4, r: 4, c: "red" }] };
const add = (id: string, slot: string, at = "2026-12-11T00:00:00Z") => useNekoGifts.getState().add({ id, at, title: id, body: "", shape: SHAPE, wear: { slot } });
const worn = () => Object.fromEntries(Object.entries(wornBySlot(useNekoGifts.getState().gifts)).map(([k, g]) => [k, g.id]));
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => { store.clear(); useNekoGifts.setState({ gifts: [], loaded: true }); });

describe("입을 것 자료", () => {
  it("넣으면 선물 하나로 저장되고(놀이·크기·자리 없음), 무대에 놓이지 않는다", async () => {
    useNekoGifts.getState().add({ id: "w1", title: "모자", body: "", shape: SHAPE, play: "roll", size: "large", placed: { surface: "floor", u: 0.5, at: "sidebar" }, wear: { slot: "head" } } as never);
    await flush();
    expect(dbGifts()).toEqual([expect.objectContaining({ id: "w1", wear: { slot: "head" } })]);
    expect(dbGifts()[0]).not.toHaveProperty("placed");
    expect(dbGifts()[0]).not.toHaveProperty("play");
    useNekoGifts.getState().place("w1", "auto", "sidebar");
    expect(useNekoGifts.getState().gifts[0].placed).toBeUndefined();
  });

  it("읽을 때: 자리 이름이 없으면 보통 선물, 옛 버전이 놓은 자리는 버린다, 입은 때는 숫자만", async () => {
    saveDb([
      { id: "a", at: "", title: "a", body: "", shape: SHAPE, wear: { slot: " neck ", wornAt: 5 }, placed: { surface: "floor", u: 0.2, at: "dock" } },
      { id: "b", at: "", title: "b", body: "", shape: SHAPE, wear: { slot: "" } },
      { id: "c", at: "", title: "c", body: "", shape: SHAPE, wear: { slot: "tail", wornAt: "어제" } },
    ]);
    useNekoGifts.setState({ gifts: [], loaded: false });
    await useNekoGifts.getState().load();
    const [a, b, c] = useNekoGifts.getState().gifts;
    expect(a).toMatchObject({ wear: { slot: "neck", wornAt: 5 } });
    expect(a.placed).toBeUndefined();
    expect(b.wear).toBeUndefined();
    expect(c.wear).toEqual({ slot: "tail" });
    expect(parseWear({ slot: "x".repeat(40) })!.slot).toHaveLength(24);
  });

  it("입을 것 목록은 최신순", () => {
    add("old", "head", "2026-12-01T00:00:00Z");
    add("new", "neck", "2026-12-10T00:00:00Z");
    useNekoGifts.getState().add({ id: "toy", title: "공", body: "", shape: SHAPE });
    expect(wearItems(useNekoGifts.getState().gifts).map((g) => g.id)).toEqual(["new", "old"]);
  });
});

describe("입히기·벗기기", () => {
  it("자리마다 하나 — 입히면 같은 자리의 다른 것은 벗긴다(값도), 다른 자리는 그대로", async () => {
    add("h1", "head"); add("h2", "head"); add("n1", "neck");
    putOn("h1", 100); putOn("n1", 110);
    expect(worn()).toEqual({ head: "h1", neck: "n1" });
    putOn("h2", 120);
    expect(worn()).toEqual({ head: "h2", neck: "n1" });
    await flush();
    expect(dbGifts().find((g) => g.id === "h1")!.wear).toEqual({ slot: "head" });
    expect(dbGifts().find((g) => g.id === "h2")!.wear).toEqual({ slot: "head", wornAt: 120 });
    takeOff("head");
    expect(worn()).toEqual({ neck: "n1" });
    putOn("없는 것");
    putOn("n1", 130);
    expect(worn()).toEqual({ neck: "n1" });
  });

  it("두 기기가 따로 같은 자리에 입혔으면(동기화로 둘 다 입은 때가 있음) 가장 늦게 입은 것 하나", () => {
    useNekoGifts.setState({ gifts: [
      { id: "a", at: "", title: "a", body: "", shape: SHAPE as never, wear: { slot: "head", wornAt: 300 } },
      { id: "b", at: "", title: "b", body: "", shape: SHAPE as never, wear: { slot: "head", wornAt: 500 } },
    ] });
    expect(worn()).toEqual({ head: "b" });
  });

  it("선물이 넘쳐도 입은 것은 안 뺀다", () => {
    const mk = (id: string, w?: number): NekoGift => ({ id, at: "", title: id, body: "", shape: SHAPE as never, ...(w !== undefined ? { wear: { slot: "head", ...(w ? { wornAt: w } : {}) } } : {}) });
    const out = capGifts([mk("worn", 1), mk("plain"), mk("unworn", 0)], 1);
    expect(out.map((g) => g.id)).toEqual(["worn"]);
  });
});
