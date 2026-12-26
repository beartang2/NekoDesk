// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";

const store = new Map<string, string>();
// 백엔드(sync::gift_*)처럼 선물 하나씩 DB 배열에 합친다
const dbGifts = (): Record<string, unknown>[] => JSON.parse(store.get("neko_gifts") ?? "[]");
const saveDb = (l: Record<string, unknown>[]) => void store.set("neko_gifts", JSON.stringify(l));
vi.mock("../api/tauri", () => ({
  settingsApi: {
    get: vi.fn(async (k: string) => store.get(k) ?? null),
    set: vi.fn(async (k: string, v: string) => void store.set(k, v)),
  },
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

import { capGifts, cleanGiftTexts, dropSpot, freeSpot, programGifts, scaleCapped, useNekoGifts, type NekoGift } from "./gifts";
import { DEFAULT_SHAPE } from "./engine/gift-shape";

const gift = (id: string, placed?: number): NekoGift => ({
  id, at: "", title: id, body: "", shape: { v: 1, parts: [{ t: "circle", x: 0, y: -4, r: 4, c: "red" }] },
  ...(placed != null ? { placed: { surface: "floor", u: placed, at: "dock" } } : {}),
});
const dot = { parts: [{ t: "circle", x: 0, y: -4, r: 4, c: "green" }] };

beforeEach(() => {
  store.clear();
  useNekoGifts.setState({ gifts: [], loaded: false });
});

describe("선물함", () => {
  it("넘치면 놓이지 않은 것 중 오래된 것부터 뺀다", () => {
    const out = capGifts([gift("a", 0.5), gift("b"), gift("c"), gift("d")], 3);
    expect(out.map((g) => g.id)).toEqual(["a", "c", "d"]);
  });

  it("빈 자리는 이미 놓인 것들과 가장 먼 곳", () => {
    expect(freeSpot([])).toBe(0.35);
    expect(freeSpot([0.5])).toBe(0);
    expect(freeSpot([0, 1])).toBe(0.5);
  });

  it("벽에 건 자리(v)도 그대로 저장하고(액자), 빈 바닥 자리를 찾을 땐 벽 물건은 안 센다", () => {
    const s = useNekoGifts.getState();
    s.add({ id: "w", title: "나뭇잎 그림", body: "", shape: { parts: [{ t: "circle", x: 0, y: -4, r: 4, c: "green" }] }, frame: true });
    s.add({ id: "f", title: "도토리", body: "", shape: { parts: [{ t: "circle", x: 0, y: -4, r: 4, c: "brown" }] } });
    useNekoGifts.getState().place("w", { surface: "wall", u: 0.35, v: 0.6 }, "dock");
    useNekoGifts.getState().place("f", "auto", "dock");
    const [w, f] = useNekoGifts.getState().gifts;
    expect(w.placed).toEqual({ surface: "wall", u: 0.35, v: 0.6, at: "dock", t: expect.any(Number) }); // t: 놓은 때(액자 — 겹치면 나중 것이 위)
    expect(f.placed).toEqual({ surface: "floor", u: 0.35, at: "dock" }); // 벽 물건 자리는 비어 있는 셈
  });

  it("놀다 멈춘 각도(rot)를 바닥·탁자 자리와 함께 저장한다. 0·벽·이상한 값은 칸을 안 둔다", () => {
    const s = useNekoGifts.getState();
    s.add({ id: "r", title: "도토리", body: "", shape: dot });
    const at = () => useNekoGifts.getState().gifts[0].placed;
    s.place("r", { surface: "floor", u: 0.4, rot: 2.345 + 4 * Math.PI }, "dock"); // 던져 굴러가다 섬(여러 바퀴)
    expect(at()).toEqual({ surface: "floor", u: 0.4, rot: 2.35, at: "dock" });
    expect(dbGifts()[0].placed).toEqual(at()); // 저장(동기화로 다른 기기도)
    s.place("r", { surface: "furniture", u: 0.5, fid: "t", i: 0, fu: 0.3, rot: -1 });
    expect(at()).toEqual({ surface: "furniture", u: 0.5, fid: "t", i: 0, fu: 0.3, rot: -1, at: "dock" });
    s.place("r", { surface: "floor", u: 0.6 }); // 사용자가 집어 옮김: 똑바로
    expect(at()).toEqual({ surface: "floor", u: 0.6, at: "dock" });
    s.place("r", { surface: "floor", u: 0.6, rot: Number.NaN });
    expect(at()).toEqual({ surface: "floor", u: 0.6, at: "dock" });
    s.place("r", { surface: "wall", u: 0.6, v: 0.5, rot: 1 } as never, "screen"); // 마당도 액자만 건다 — 같은 가로 자리 바닥, 벽 자리 각도는 버린다
    expect(at()).toEqual({ surface: "floor", u: 0.6, at: "screen" });
  });

  it("돌린 수(r)를 방·거실의 바닥·가구 윗면 자리와 함께 저장한다. 안 주면 있던 값, 0 이면 칸을 안 둔다. 벽·마당·액자엔 없다", async () => {
    useNekoGifts.setState({ gifts: [gift("a", 0.5), { ...gift("f"), frame: true }], loaded: true });
    saveDb([gift("a", 0.5), { ...gift("f"), frame: true }] as unknown as Record<string, unknown>[]);
    const put = (id: string, ...a: unknown[]) => { (useNekoGifts.getState().place as (...x: unknown[]) => void)(id, ...a); return useNekoGifts.getState().gifts.find((g) => g.id === id)!.placed; };
    expect(put("a", { surface: "floor", u: 0.2, z: 0.4, r: 3 })).toStrictEqual({ surface: "floor", u: 0.2, z: 0.4, r: 3, at: "dock" });
    expect(put("a", { surface: "floor", u: 0.3 })).toStrictEqual({ surface: "floor", u: 0.3, z: 0.4, r: 3, at: "dock" });
    expect(put("a", { surface: "furniture", u: 0.3, fid: "base:table", i: 0, fu: 0.5, rot: 0.4 })).toMatchObject({ rot: 0.4, r: 3 });
    expect(put("a", { surface: "floor", u: 0.3, r: 9 })).toMatchObject({ r: 3 });
    expect((dbGifts().find((g) => g.id === "a")!.placed as { r?: number }).r).toBe(3);
    expect(put("a", { surface: "floor", u: 0.3, r: 0 })).not.toHaveProperty("r");
    put("a", { surface: "floor", u: 0.3, r: 5 });
    expect(put("a", { surface: "floor", u: 0.3 }, "screen")).not.toHaveProperty("r");
    expect(put("a", { surface: "wall", u: 0.3, v: 0.5, r: 5 }, "dock", undefined, true)).not.toHaveProperty("r");
    expect(put("f", { surface: "floor", u: 0.3, r: 5 }, "dock")).not.toHaveProperty("r");
  });

  it("읽을 때 이상한 돌린 수는 뺀다", async () => {
    saveDb([1, 0, 8, 1.5, "2"].map((r, i) => ({ ...gift(`g${i}`, 0.5), placed: { surface: "floor", u: 0.5, at: "dock", r } })));
    await useNekoGifts.getState().load();
    expect(useNekoGifts.getState().gifts.map((g) => g.placed?.r)).toEqual([1, undefined, undefined, undefined, undefined]);
  });

  it("크기는 small·medium·large 만 남긴다(없으면 엔진이 medium)", () => {
    const s = useNekoGifts.getState();
    s.add({ id: "s", title: "s", body: "", shape: null, size: "large" });
    s.add({ id: "t", title: "t", body: "", shape: null, size: "huge" });
    expect(useNekoGifts.getState().gifts.map((g) => g.size)).toEqual(["large", undefined]);
  });

  it("노는 방식은 아는 것만 남긴다", () => {
    const s = useNekoGifts.getState();
    s.add({ id: "a", title: "a", body: "", shape: null, play: "roll" });
    s.add({ id: "b", title: "b", body: "", shape: null, play: "dance" });
    expect(useNekoGifts.getState().gifts.map((g) => g.play)).toEqual(["roll", undefined]);
  });

  it("놓기·치우기가 저장되고, 다시 불러오면 모양을 다시 검사한다", async () => {
    const s = useNekoGifts.getState();
    s.add({ id: "x", title: "도토리", body: "", shape: { parts: [{ t: "ellipse", x: 0, y: -5, rx: 4, ry: 5, c: "brown" }] } });
    useNekoGifts.getState().place("x", "auto", "dock");
    expect(useNekoGifts.getState().gifts[0].placed).toEqual({ surface: "floor", u: 0.35, at: "dock" });
    useNekoGifts.getState().place("x", null);
    expect(useNekoGifts.getState().gifts[0].placed).toBeUndefined();

    store.set("neko_gifts", JSON.stringify([{ id: "y", at: "", title: "망가짐", body: "", shape: { parts: "x" } }]));
    useNekoGifts.setState({ gifts: [], loaded: false });
    await useNekoGifts.getState().load();
    expect(useNekoGifts.getState().gifts[0].shape.parts[0].t).toBe("ellipse"); // 조약돌
  });

  it("버리면 목록과 놓인 자리에서 빠지고, 다른 선물은 그대로다(다시 불러와도)", async () => {
    const { decorItems } = await import("./gifts");
    const s = useNekoGifts.getState();
    for (const id of ["a", "b", "c"]) s.add({ id, title: id, body: "", shape: dot });
    useNekoGifts.getState().place("a", "auto", "dock");
    useNekoGifts.getState().place("b", "auto", "dock");
    const before = useNekoGifts.getState().gifts.filter((g) => g.id !== "a");
    useNekoGifts.getState().remove("a");
    const ids = () => useNekoGifts.getState().gifts.map((g) => g.id);
    expect(ids()).toEqual(["b", "c"]);
    expect(useNekoGifts.getState().gifts).toEqual(before); // b 의 자리·c 는 그대로
    expect(decorItems(useNekoGifts.getState().gifts, "dock").map((d) => d.id)).toEqual(["b"]);
    useNekoGifts.setState({ gifts: [], loaded: false });
    await useNekoGifts.getState().load();
    expect(ids()).toEqual(["b", "c"]);
  });

  it("크기로 자리를 막지 않는다: 큰 것도 방에 놓이고, 너무 크면 그 자리에선 상한으로 그린다(저장값은 그대로)", () => {
    const s = useNekoGifts.getState();
    s.add({ id: "big", title: "big", body: "", shape: dot, size: "large" });
    useNekoGifts.getState().place("big", "auto", "sidebar");
    expect(useNekoGifts.getState().gifts[0].placed?.at).toBe("sidebar");
    useNekoGifts.getState().resize("big", 4, true);
    const g = useNekoGifts.getState().gifts[0];
    expect(g.scale).toBe(3); // 3 까지
    expect(scaleCapped(g, "sidebar")).toBe(true);  // 큰 × 3 은 방 상한(고양이 키 1.92배)을 넘는다
    expect(scaleCapped(g, "screen")).toBe(true);  // 큰 × 3(한 변 418)은 마당 고양이 키 3배(300)도 넘는다
    expect(scaleCapped({ ...g, scale: 1 }, "screen")).toBe(false);
  });

  it("배율: 0.5~3 으로 묶고 1 이면 칸을 뺀다, 끄는 동안(save=false)은 저장 안 함, 놓으면 저장", async () => {
    useNekoGifts.getState().add({ id: "a", title: "a", body: "", shape: dot });
    await new Promise((r) => setTimeout(r, 0));
    const saved = () => JSON.parse(store.get("neko_gifts") ?? "[]")[0];
    useNekoGifts.getState().resize("a", 9, false);
    expect(useNekoGifts.getState().gifts[0].scale).toBe(3);
    expect(saved().scale).toBeUndefined();
    useNekoGifts.getState().resize("a", 0.1, true);
    await new Promise((r) => setTimeout(r, 0));
    expect(saved().scale).toBe(0.5);
    useNekoGifts.getState().resize("a", 1, true);
    await new Promise((r) => setTimeout(r, 0));
    expect("scale" in useNekoGifts.getState().gifts[0]).toBe(false);
    expect("scale" in saved()).toBe(false);
    store.set("neko_gifts", JSON.stringify([{ ...saved(), scale: 99 }]));
    useNekoGifts.setState({ gifts: [], loaded: false });
    await useNekoGifts.getState().load();
    expect(useNekoGifts.getState().gifts[0].scale).toBe(3); // 손댄 저장값도 묶는다
  });

  it("다른 장소로 옮기고, 무대 안에서 끌면 장소는 그대로, 빈 자리는 장소마다 따로 센다", () => {
    const s = useNekoGifts.getState();
    s.add({ id: "a", title: "a", body: "", shape: dot, size: "small" });
    s.add({ id: "b", title: "b", body: "", shape: dot, size: "small" });
    useNekoGifts.getState().place("a", "auto", "sidebar");
    useNekoGifts.getState().place("b", "auto", "dock");
    // 방에 a 가 0.35 에 있어도 거실은 비어 있으니 b 도 0.35
    expect(useNekoGifts.getState().gifts.map((g) => g.placed)).toEqual([
      { surface: "floor", u: 0.35, at: "sidebar" }, { surface: "floor", u: 0.35, at: "dock" },
    ]);
    useNekoGifts.getState().place("a", { surface: "floor", u: 0.8 }); // 끌어 옮김: 장소 그대로
    expect(useNekoGifts.getState().gifts[0].placed).toEqual({ surface: "floor", u: 0.8, at: "sidebar" });
    useNekoGifts.getState().place("a", "auto", "dock"); // 거실로: b 와 먼 자리
    expect(useNekoGifts.getState().gifts[0].placed).toEqual({ surface: "floor", u: 1, at: "dock" });
  });

  it("장소가 생기기 전에 놓인 것은 크기가 들어가는 가장 작은 장소로 옮긴다", async () => {
    store.set("neko_gifts", JSON.stringify([
      { id: "s", at: "", title: "s", body: "", shape: dot, size: "small", placed: { surface: "floor", u: 0.2 } },
      { id: "m", at: "", title: "m", body: "", shape: dot, placed: { surface: "wall", u: 0.5, v: 0.5 } },
      { id: "l", at: "", title: "l", body: "", shape: dot, size: "large", placed: { surface: "floor", u: 0.7, at: "attic" } },
      { id: "k", at: "", title: "k", body: "", shape: dot, size: "large", placed: { surface: "floor", u: 0.1, at: "screen" } },
    ]));
    await useNekoGifts.getState().load();
    expect(useNekoGifts.getState().gifts.map((g) => g.placed?.at)).toEqual(["sidebar", "dock", "screen", "screen"]);
    expect(useNekoGifts.getState().gifts[1].placed).toEqual({ surface: "wall", u: 0.5, v: 0.5, at: "dock" }); // 벽에 걸린 것은 그대로(이제 무엇이든 건다)
  });
});

describe("선물 놀이 기록·장소별 엔진 목록", () => {
  it("갖고 논 때를 적고, 그 장소에 놓인 것만 엔진 모양으로(장소는 빼고 lastPlayed 는 넣고)", async () => {
    const { decorItems, PLAYS } = await import("./gifts");
    expect(PLAYS).toEqual(expect.arrayContaining(["scratch", "lean", "hide"]));
    const s = useNekoGifts.getState();
    s.add({ id: "a", title: "a", body: "", shape: dot, size: "small" });
    s.add({ id: "b", title: "b", body: "", shape: dot, size: "large" });
    useNekoGifts.getState().place("a", "auto", "sidebar");
    useNekoGifts.getState().place("b", "auto", "screen");
    useNekoGifts.getState().played("b", 1234);
    useNekoGifts.getState().played("nope", 1);
    const gifts = useNekoGifts.getState().gifts;
    expect(decorItems(gifts, "screen")).toEqual([
      expect.objectContaining({ id: "b", size: "large", lastPlayed: 1234, surface: "floor", u: 0.35 }),
    ]);
    expect(decorItems(gifts, "screen")[0].at).toBe("screen"); // 장소는 자리 상한(capPx)에 쓴다
    expect(decorItems(gifts, "sidebar").map((d) => d.id)).toEqual(["a"]);
    expect(decorItems(gifts, "dock")).toEqual([]);
  });
});

describe("모니터별 마당", () => {
  it("마당은 놓인 모니터를 적고, 그 모니터에 보이는 것만 엔진 모양으로(빠진 모니터·옛것은 주 모니터에)", async () => {
    const { decorItems } = await import("./gifts");
    const s = useNekoGifts.getState();
    for (const id of ["a", "b", "c", "d"]) s.add({ id, title: id, body: "", shape: dot, size: id === "d" ? "medium" : "large" });
    useNekoGifts.getState().place("a", "auto", "screen");          // 처음 놓기 + 모니터 안 줌 = 주 모니터(없음)
    useNekoGifts.getState().place("b", "auto", "screen", "L");     // 왼쪽 모니터
    useNekoGifts.getState().place("c", "auto", "screen", "GONE");  // 지금은 빠진 모니터
    useNekoGifts.getState().place("d", "auto", "dock", "L");       // 마당이 아니면 모니터는 버린다
    const g = () => useNekoGifts.getState().gifts;
    expect(g().map((x) => x.placed?.screen)).toEqual([undefined, "L", "GONE", undefined]);
    expect(g()[3].placed).toEqual({ surface: "floor", u: 0.35, at: "dock" });
    // 같은 모니터끼리만 빈 자리를 센다: a(주)·b(L)·c(GONE) 모두 첫 자리
    expect(g().slice(0, 3).map((x) => x.placed?.u)).toEqual([0.35, 0.35, 0.35]);
    const ids = (screen: string) => decorItems(g(), "screen", { id: screen, main: "M", known: ["M", "L"] }).map((x) => x.id);
    expect(ids("M")).toEqual(["a", "c"]); // 빠진 모니터의 것은 주 모니터에
    expect(ids("L")).toEqual(["b"]);
    expect(decorItems(g(), "screen").map((x) => x.id)).toEqual(["a", "b", "c"]); // 모니터를 안 주면 안 가린다
    expect(decorItems(g(), "screen", { id: "L", main: "M", known: ["M", "L"] })[0]).not.toHaveProperty("screen");
    // 끌어 옮김(모니터 안 줌): 모니터 그대로. 주 모니터에서 옮기면(주 모니터 id 를 줌) 그 id 로
    useNekoGifts.getState().place("b", { surface: "floor", u: 0.9 });
    expect(g()[1].placed).toEqual({ surface: "floor", u: 0.9, at: "screen", screen: "L" });
    useNekoGifts.getState().place("c", { surface: "floor", u: 0.2 }, undefined, "M");
    expect(g()[2].placed).toEqual({ surface: "floor", u: 0.2, at: "screen", screen: "M" });
    // 마당에서 거실로 옮기면 모니터는 버린다
    useNekoGifts.getState().place("d", "auto", "screen", "L");
    expect(g()[3].placed?.screen).toBe("L");
    useNekoGifts.getState().place("d", "auto", "dock");
    expect(g()[3].placed).not.toHaveProperty("screen");
  });
});

describe("액자", () => {
  it("'걸기'(auto)는 벽에, 같은 장소 벽에 건 것끼리 빈 자리를 찾는다", () => {
    const s = useNekoGifts.getState();
    s.add({ id: "p1", title: "튤립", body: "", shape: dot, size: "small", frame: true });
    s.add({ id: "p2", title: "우산", body: "", shape: dot, size: "small", frame: true });
    s.add({ id: "toy", title: "공", body: "", shape: dot, size: "small" });
    useNekoGifts.getState().place("p1", "auto", "sidebar");
    useNekoGifts.getState().place("toy", "auto", "sidebar");
    useNekoGifts.getState().place("p2", "auto", "sidebar");
    const [p1, p2, toy] = useNekoGifts.getState().gifts;
    expect(p1.frame).toBe(true);
    expect(p1.placed).toEqual({ surface: "wall", u: 0.35, v: 0.6, at: "sidebar", t: expect.any(Number) });
    expect(toy.placed).toEqual({ surface: "floor", u: 0.35, at: "sidebar" }); // 바닥은 따로 센다
    expect(p2.placed).toMatchObject({ surface: "wall", u: 1 });
  });

  it("마당에 걸면 화면 한가운데가 아니라 고양이 머리 조금 위에", () => {
    useNekoGifts.getState().add({ id: "p3", title: "해", body: "", shape: dot, size: "small", frame: true });
    useNekoGifts.getState().place("p3", "auto", "screen");
    expect(useNekoGifts.getState().gifts.find((g) => g.id === "p3")?.placed).toMatchObject({ surface: "wall", v: 0.13, at: "screen" });
  });
});


describe("선물함에서 끌어 놓기(0.1.26)", () => {
  const geom = { W: 400, floorY: 194, S: 0.8 };
  it("놓은 자리를 쓴다: 바닥 가까이면 바닥, 높이면 벽. 액자는 바닥 가까이 놓아도 벽 맨 아래에", () => {
    const toy = { ...gift("t"), size: "small" as const };
    const low = dropSpot(toy, "sidebar", 200, 185, geom);
    expect(low).toEqual({ surface: "floor", u: 0.5 });
    expect(dropSpot(toy, "screen", 200, 40, geom).surface).toBe("wall");
    expect(dropSpot({ ...toy, frame: true }, "sidebar", 200, 185, geom)).toEqual({ surface: "wall", u: 0.5, v: 0 });
    // 방·거실의 액자 아닌 것은 벽 자리를 줘도 place 가 같은 가로 자리 바닥으로
    useNekoGifts.getState().add({ id: "t", title: "공", body: "", shape: dot, size: "small" });
    useNekoGifts.getState().place("t", dropSpot(toy, "dock", 200, 40, geom), "dock");
    expect(useNekoGifts.getState().gifts[0].placed).toEqual({ surface: "floor", u: 0.5, at: "dock" });
  });
});

describe("선물함 저장은 하나씩", () => {
  it("다른 기기에서 막 들어온 선물을 낡은 화면이 저장해도 덮지 않는다", async () => {
    await useNekoGifts.getState().load();
    useNekoGifts.getState().add({ title: "a", body: "", shape: dot });
    await Promise.resolve();
    const a = useNekoGifts.getState().gifts[0].id;
    // 동기화가 DB 에 선물을 넣었다. 화면은 아직 모른다
    saveDb([...dbGifts(), { id: "remote", at: "", title: "받은 것", body: "", shape: dot }]);
    useNekoGifts.getState().played(a, 5);
    useNekoGifts.getState().place(a, "auto", "dock");
    useNekoGifts.getState().add({ title: "b", body: "", shape: dot });
    await new Promise((r) => setTimeout(r, 0));
    expect(dbGifts().map((g) => g.id)).toContain("remote");
    expect(dbGifts().find((g) => g.id === a)).toMatchObject({ lastPlayed: 5, placed: { at: "dock" } });
    await useNekoGifts.getState().reload();
    expect(useNekoGifts.getState().gifts.map((g) => g.title)).toEqual(["a", "받은 것", "b"]);
  });
});

describe("벽에 걸기(사용자: 거는 물건과 못 거는 물건을 나누지 않는다 — 들고 가만히 있어 링이 차면 걸린다)", () => {
  const wall = (id: string, at: "sidebar" | "dock" | "screen", frame = false): NekoGift => ({
    ...gift(id), placed: { surface: "wall", u: 0.4, v: 0.6, at }, ...(frame ? { frame: true as const } : {}),
  });
  const by = (id: string) => useNekoGifts.getState().gifts.find((g) => g.id === id)!.placed;

  it("걸기 링으로 건 것(hang)은 액자가 아니어도 벽에 걸린다. 링을 못 쓰는 길(hang 없음)은 예전처럼 액자만 벽, 나머지는 바닥", () => {
    useNekoGifts.setState({ gifts: [gift("ball", 0.2), gift("cup", 0.6), { ...gift("art", 0.3), frame: true }], loaded: true });
    useNekoGifts.getState().place("ball", { surface: "wall", u: 0.5, v: 0.5 }, undefined, undefined, true);
    expect(by("ball")).toEqual({ surface: "wall", u: 0.5, v: 0.5, at: "dock" });
    useNekoGifts.getState().place("cup", { surface: "wall", u: 0.5, v: 0.5 }); // 선물함에서 끌어 놓기·다른 모니터로 옮기기
    expect(by("cup")).toEqual({ surface: "floor", u: 0.5, at: "dock" });
    useNekoGifts.getState().place("art", { surface: "wall", u: 0.5, v: 0.5 });
    expect(by("art")).toMatchObject({ surface: "wall", u: 0.5, v: 0.5 });
    // 액자도 바닥에 놓을 수 있다(던지거나 떨어뜨린 자리)
    useNekoGifts.getState().place("art", { surface: "floor", u: 0.7 });
    expect(by("art")).toEqual({ surface: "floor", u: 0.7, at: "dock", t: expect.any(Number) });
    // '놓기'(auto): 액자는 벽, 나머지는 바닥
    useNekoGifts.getState().place("art", "auto", "sidebar");
    useNekoGifts.getState().place("ball", "auto", "sidebar");
    expect(by("art")).toMatchObject({ surface: "wall", at: "sidebar" });
    expect(by("ball")).toMatchObject({ surface: "floor", at: "sidebar" });
  });

  it("옛 버전 호환: 액자 아닌 것의 벽 자리는 바닥 자리 + 걸린 높이(hang)로 저장하고, 읽으면 벽 자리다. 액자는 예전 그대로 벽 자리", async () => {
    saveDb([gift("ball", 0.2), { ...gift("art", 0.3), frame: true }] as unknown as Record<string, unknown>[]);
    useNekoGifts.setState({ gifts: [gift("ball", 0.2), { ...gift("art", 0.3), frame: true }], loaded: true });
    useNekoGifts.getState().place("ball", { surface: "wall", u: 0.5, v: 0.25 }, undefined, undefined, true);
    useNekoGifts.getState().place("art", { surface: "wall", u: 0.6, v: 0.5 }, undefined, undefined, true);
    const db = (id: string) => dbGifts().find((g) => g.id === id)!.placed;
    expect(db("ball")).toEqual({ surface: "floor", u: 0.5, hang: 0.25, at: "dock" }); // 0.1.24~0.1.39 는 바닥 자리로 읽고 건드리지 않는다
    expect(db("art")).toEqual({ surface: "wall", u: 0.6, v: 0.5, at: "dock", t: expect.any(Number) });
    store.set("neko_gifts", JSON.stringify(dbGifts()));
    await useNekoGifts.getState().reload();
    expect(by("ball")).toEqual({ surface: "wall", u: 0.5, v: 0.25, at: "dock" });
    expect(by("art")).toEqual({ surface: "wall", u: 0.6, v: 0.5, at: "dock", t: expect.any(Number) });
    // 옛 버전 기기에서 옮기면 걸린 높이 없는 바닥 자리가 온다: 바닥이다
    saveDb([{ ...gift("ball"), placed: { surface: "floor", u: 0.8, at: "dock" } }] as unknown as Record<string, unknown>[]);
    await useNekoGifts.getState().reload();
    expect(by("ball")).toEqual({ surface: "floor", u: 0.8, at: "dock" });
    // 이상한 걸린 높이는 묶거나 버린다
    saveDb([{ ...gift("a"), placed: { surface: "floor", u: 0.1, hang: 7, at: "dock" } }, { ...gift("b"), placed: { surface: "floor", u: 0.1, hang: "x", at: "dock" } }] as unknown as Record<string, unknown>[]);
    await useNekoGifts.getState().reload();
    expect(by("a")).toMatchObject({ surface: "wall", v: 1 });
    expect(by("b")).toMatchObject({ surface: "floor" });
  });

  it("예전에 벽 자리로 저장된 액자 아닌 것(0.1.24 전 값·아주 옛 기기)은 불러와도 내리지 않는다 — 저장도 다시 쓰지 않는다", async () => {
    saveDb([wall("cup", "sidebar"), wall("pic", "dock", true), wall("yard", "screen")] as unknown as Record<string, unknown>[]);
    const before = store.get("neko_gifts");
    await useNekoGifts.getState().load();
    expect(by("cup")).toEqual({ surface: "wall", u: 0.4, v: 0.6, at: "sidebar" });
    expect(by("pic")).toMatchObject({ surface: "wall", v: 0.6 });
    expect(by("yard")).toMatchObject({ surface: "wall", at: "screen" });
    expect(store.get("neko_gifts")).toBe(before);
  });
});

describe("움직이는 물건(도형의 mv)", () => {
  it("넣고·놓고·갖고 놀고·다시 불러와도 움직임 칸이 남는다 — 자리·놀이는 그 칸만 바꾸고 모양은 다시 쓰지 않는다", async () => {
    const moving = { parts: [{ t: "circle", x: 0, y: -8, r: 6, c: "red" }, { t: "rrect", x: 0, y: -18, w: 8, h: 2, rad: 0, rot: 0, c: "blue", mv: "spin", ax: 0, ay: -18 }, { t: "dot", x: 2, y: -6, r: 1, c: "white", mv: "nope" }] };
    useNekoGifts.getState().add({ id: "m", title: "t", body: "", shape: moving });
    useNekoGifts.getState().place("m", { surface: "floor", u: 0.4 }, "dock");
    useNekoGifts.getState().played("m", 5);
    await Promise.resolve();
    const stored = () => (dbGifts()[0].shape as { parts: Record<string, unknown>[] }).parts;
    expect(stored()[1]).toMatchObject({ mv: "spin", ax: 0, ay: -18 });
    expect(stored()[2]).not.toHaveProperty("mv"); // 잘못된 움직임은 버리고 도형은 남긴다
    const { giftsApi } = await import("../api/tauri");
    for (const call of vi.mocked(giftsApi.patch).mock.calls.filter((c) => c[0] === "m")) expect(call[1]).not.toHaveProperty("shape");
    useNekoGifts.setState({ gifts: [], loaded: false });
    await useNekoGifts.getState().load();
    expect(useNekoGifts.getState().gifts[0].shape.parts[1]).toMatchObject({ mv: "spin", ax: 0, ay: -18 });
    const { decorItems } = await import("./gifts");
    expect(decorItems(useNekoGifts.getState().gifts, "dock")[0].shape.parts[1]).toMatchObject({ mv: "spin" }); // 엔진·선물 창에도 그대로
  });
});

describe("선물 글의 모델 태그(사용자: 설명 끝에 [[PET_STATE:happy]] 가 보였다)", () => {
  it("넣을 때 이름·설명의 감정·생각 태그를 떼고 끝을 다듬어 저장한다", () => {
    const { add } = useNekoGifts.getState();
    add({ id: "tag1", title: "털실 그림 [[PET_STATE:happy]]", body: "풀린 실 한 가닥 그렸어. 액자에 넣어서 줄게! [[PET_STATE:happy]]\n", shape: DEFAULT_SHAPE });
    const g = useNekoGifts.getState().gifts.find((x) => x.id === "tag1")!;
    expect(g.title).toBe("털실 그림");
    expect(g.body).toBe("풀린 실 한 가닥 그렸어. 액자에 넣어서 줄게!");
  });
  it("옛 선물은 불러올 때 고치고, 고친 것만 다시 저장한다", () => {
    const old = [
      { id: "o1", at: "2026-11-20T00:00:00Z", title: "공", body: "굴러가서 쫓게 돼서 골랐어 [[PET_STATE:happy]]", shape: DEFAULT_SHAPE },
      { id: "o2", at: "2026-11-20T00:00:00Z", title: "돌", body: "깨끗한 글", shape: DEFAULT_SHAPE },
    ];
    const { gifts, fixed } = cleanGiftTexts(old as never);
    expect(gifts.map((g) => g.body)).toEqual(["굴러가서 쫓게 돼서 골랐어", "깨끗한 글"]);
    expect(fixed.map((g) => g.id)).toEqual(["o1"]);
  });
});

describe("프로그램 선물(docs/neko-program-gift.md §7)", () => {
  const prog = (more: Record<string, unknown> = {}) => ({
    code: "app.print('x')", gl: false, topic: "주제", about: "무엇", how: "누르기", study: "공부\n한 것",
    sources: [{ url: "https://a.test/p", title: "논문" }], made: "2026-12-02T00:00:00.000Z", ...more,
  });

  it("넣으면 program 칸이 생기고 모양은 저장하지 않는다. 놓기는 무시한다", () => {
    const s = useNekoGifts.getState();
    s.add({ id: "p", title: "선물 이름", body: "네코 말", shape: dot, program: prog() });
    const [g] = useNekoGifts.getState().gifts;
    expect(g.program).toEqual({ v: 1, ...prog() });
    expect(dbGifts()[0]).not.toHaveProperty("shape");
    useNekoGifts.getState().place("p", "auto", "dock");
    expect(useNekoGifts.getState().gifts[0].placed).toBeUndefined();
  });

  it("검사: 코드가 없거나 너무 크면 넣지 않는다. 글은 자르고 출처는 http(s) 만 8개까지", () => {
    const s = useNekoGifts.getState();
    s.add({ id: "x", title: "", body: "", shape: undefined, program: prog({ code: "  " }) });
    s.add({ id: "y", title: "", body: "", shape: undefined, program: prog({ code: "a".repeat(40_001) }) });
    expect(useNekoGifts.getState().gifts).toEqual([]);
    const many = Array.from({ length: 10 }, (_, i) => ({ url: `https://s${i}.test/`, title: "t" }));
    s.add({ id: "z", title: "", body: "", shape: undefined, program: prog({
      about: "가".repeat(400), study: "나".repeat(2000), gl: "yes", made: "nope",
      sources: [{ url: "javascript:alert(1)", title: "x" }, { url: "file:///etc", title: "y" }, ...many],
    }) });
    const p = useNekoGifts.getState().gifts[0].program!;
    expect(p.about).toHaveLength(300);
    expect(p.study).toHaveLength(1200);
    expect(p.gl).toBe(false);
    expect(p.made).toBe("");
    expect(p.sources).toHaveLength(8);
    expect(p.sources[0].url).toBe("https://s0.test/");
  });

  it("목록은 프로그램만 최신순, 물건 100개 상한과 따로 센다(프로그램은 넘쳐도 안 지운다)", () => {
    const p = (id: string, at: string): NekoGift => ({ ...gift(id), at, program: { v: 1, ...prog() } });
    const list = [p("p1", "2026-12-01"), gift("a"), p("p2", "2026-12-03"), gift("b"), gift("c")];
    expect(programGifts(list).map((g) => g.id)).toEqual(["p2", "p1"]);
    expect(capGifts(list, 2).map((g) => g.id)).toEqual(["p1", "p2", "b", "c"]);
    expect(capGifts([p("p1", ""), p("p2", ""), p("p3", "")], 1)).toHaveLength(3);
  });

  it("옛 버전이 놓은 자리·모양은 읽을 때 버린다(DB 값은 그대로), 망가진 program 은 보통 선물로", async () => {
    saveDb([
      { id: "p", at: "", title: "t", body: "", placed: { surface: "floor", u: 0.5, at: "dock" }, program: prog() },
      { id: "q", at: "", title: "t", body: "", program: { code: 3 } },
    ]);
    await useNekoGifts.getState().load();
    const [p, q] = useNekoGifts.getState().gifts;
    expect(p.placed).toBeUndefined();
    expect(p.program?.code).toBe("app.print('x')");
    expect(q.program).toBeUndefined();
    expect(dbGifts()[0].placed).toEqual({ surface: "floor", u: 0.5, at: "dock" });
  });
});

describe("다시 읽기가 방금 바꾼 칸을 덮지 않는다(사용자 2026-12-22: 놓은 뒤 바꾼 크기가 되돌아갔다)", () => {
  /** 읽기(settingsApi.get)를 붙들어 두었다가 원하는 값으로 늦게 돌려준다 */
  const slowRead = async () => {
    const { settingsApi } = await import("../api/tauri");
    let give: (v: string) => void = () => {};
    (settingsApi.get as unknown as { mockImplementationOnce(f: () => Promise<string>): void }).mockImplementationOnce(() => new Promise<string>((r) => { give = r; }));
    return (v: string) => give(v);
  };
  let now = Date.now() + 1e9; // 앞 시험들이 실제 시각으로 적은 칸보다 뒤
  beforeEach(() => { now += 100_000; vi.spyOn(Date, "now").mockImplementation(() => now); });

  it("저장 전에 읽은 옛 목록이 늦게 와도 방금 바꾼 크기가 남는다", async () => {
    saveDb([gift("a", 0.3) as never]);
    await useNekoGifts.getState().load();
    const old = store.get("neko_gifts")!, give = await slowRead();
    const p = useNekoGifts.getState().reload();
    useNekoGifts.getState().resize("a", 2, true);
    give(old); await p;
    expect(useNekoGifts.getState().gifts[0].scale).toBe(2);
  });

  it("끄는 중(저장 전)인 크기는 오래 걸려도 읽은 목록이 안 덮고, 놓은 뒤 한참 지나면 다른 기기에서 온 값을 따른다", async () => {
    saveDb([gift("a", 0.3) as never]);
    await useNekoGifts.getState().load();
    useNekoGifts.getState().resize("a", 1.5, false);
    now += 60_000;
    await useNekoGifts.getState().reload();
    expect(useNekoGifts.getState().gifts[0].scale).toBe(1.5);
    useNekoGifts.getState().resize("a", 1.5, true);
    await Promise.resolve();
    now += 60_000;
    const l = dbGifts(); l[0].scale = 3; saveDb(l); // 다른 기기에서 바꿔 온 값
    await useNekoGifts.getState().reload();
    expect(useNekoGifts.getState().gifts[0].scale).toBe(3);
  });

  it("다른 칸의 진짜 변경은 반영한다: 크기를 바꾸는 중에 다른 기기가 옮긴 자리는 들어온다", async () => {
    saveDb([gift("a", 0.3) as never]);
    await useNekoGifts.getState().load();
    useNekoGifts.getState().resize("a", 2, true);
    const l = dbGifts(); (l[0].placed as { u: number }).u = 0.8; saveDb(l);
    await useNekoGifts.getState().reload();
    const g = useNekoGifts.getState().gifts[0];
    expect(g.scale).toBe(2);
    expect(g.placed!.u).toBe(0.8);
  });

  it("방금 뺀 것은 되살아나지 않고 방금 넣은(아직 DB 에 없는) 것은 남는다. 오래전 일이면 DB 대로", async () => {
    saveDb([gift("a", 0.3), gift("b", 0.6)] as never);
    await useNekoGifts.getState().load();
    const old = store.get("neko_gifts")!, give = await slowRead();
    const p = useNekoGifts.getState().reload();
    useNekoGifts.getState().remove("b");
    useNekoGifts.getState().add({ id: "c", title: "c", body: "", shape: dot });
    give(old); await p;
    expect(useNekoGifts.getState().gifts.map((g) => g.id)).toEqual(["a", "c"]);
    now += 60_000;
    saveDb([gift("a", 0.3), gift("d", 0.1)] as never); // 그 사이 다른 기기에서 c 를 빼고 d 를 넣었다
    await useNekoGifts.getState().reload();
    expect(useNekoGifts.getState().gifts.map((g) => g.id)).toEqual(["a", "d"]);
  });

  it("안 바뀐 선물은 같은 객체 그대로 — 창 사이에 바뀐 것만 오간다", async () => {
    saveDb([gift("a", 0.3), gift("b", 0.6)] as never);
    await useNekoGifts.getState().load();
    const [a0] = useNekoGifts.getState().gifts;
    const l = dbGifts(); (l[1].placed as { u: number }).u = 0.9; saveDb(l);
    now += 60_000;
    await useNekoGifts.getState().reload();
    const [a1, b1] = useNekoGifts.getState().gifts;
    expect(a1).toBe(a0);
    expect(b1.placed!.u).toBe(0.9);
  });
});
