// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * 창 사이 선물 맞추기(사용자 2026-12-22: 놓은 뒤 바꾼 크기가 종종 되돌아갔다). 창마다 스토어가 따로라 모듈을 창 수만큼 따로 띄우고,
 * 이벤트는 한 버스로 늦게(flush 할 때) 건넨다 — 두 창이 거의 같이 바꾸면 서로의 알림이 엇갈린다
 */
type Listener = (e: { payload: unknown }) => void;
const bus: { ev: string; payload: unknown }[] = [];
const listeners: { ev: string; fn: Listener }[] = [];
let label = "main";
vi.mock("@tauri-apps/api/event", () => ({
  emit: async (ev: string, payload: unknown) => { bus.push({ ev, payload: JSON.parse(JSON.stringify(payload)) }); },
  listen: async (ev: string, fn: Listener) => { listeners.push({ ev, fn }); return () => {}; },
}));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({ label }) }));
vi.mock("../api/tauri", () => ({
  settingsApi: { get: vi.fn(async () => null), set: vi.fn(async () => {}) },
  giftsApi: { add: vi.fn(async () => {}), patch: vi.fn(async () => true), remove: vi.fn(async () => {}) },
}));

type Gifts = typeof import("./gifts");
type Win = { gifts: Gifts["useNekoGifts"] };

async function openWindow(name: string, start: unknown[]): Promise<Win> {
  vi.resetModules();
  label = name;
  const g = await import("./gifts"), ws = await import("./windowSync");
  g.useNekoGifts.setState({ gifts: JSON.parse(JSON.stringify(start)), loaded: true });
  ws.startNekoWindowSync();
  await Promise.resolve();
  return { gifts: g.useNekoGifts };
}
/** 쌓인 알림을 차례로 건넨다(보낸 창은 제 것을 무시한다) */
async function flush() {
  await Promise.resolve();
  while (bus.length) {
    const m = bus.shift()!;
    for (const l of listeners) if (l.ev === m.ev) l.fn({ payload: m.payload });
  }
}
const base = [
  { id: "a", at: "", title: "a", body: "", shape: { v: 1, parts: [] }, placed: { surface: "floor", u: 0.3, at: "sidebar" } },
  { id: "b", at: "", title: "b", body: "", shape: { v: 1, parts: [] }, placed: { surface: "floor", u: 0.7, at: "sidebar" } },
];
const one = (w: Win, id: string) => w.gifts.getState().gifts.find((g) => g.id === id);

afterEach(() => { bus.length = 0; listeners.length = 0; });

describe("창 사이 선물 맞추기", () => {
  it("크기 대 자리: 선물함 창이 크기를 바꾸는 순간 메인 창이 자리를 바꿔도 두 창 모두 둘 다 남는다", async () => {
    const main = await openWindow("main", base), box = await openWindow("neko-panel", base);
    box.gifts.getState().resize("a", 2, true);
    main.gifts.getState().place("a", { surface: "floor", u: 0.5 });
    await flush();
    for (const w of [main, box]) {
      expect(one(w, "a")!.scale).toBe(2);
      expect(one(w, "a")!.placed!.u).toBe(0.5);
    }
  });

  it("크기 대 갖고 놀기: 메인 창의 decorPlayed 가 크기를 덮지 않는다", async () => {
    const main = await openWindow("main", base), box = await openWindow("neko-panel", base);
    box.gifts.getState().resize("b", 0.6, true);
    main.gifts.getState().played("b", 1234);
    await flush();
    for (const w of [main, box]) {
      expect(one(w, "b")!.scale).toBe(0.6);
      expect(one(w, "b")!.lastPlayed).toBe(1234);
    }
  });

  it("원래 크기(1배)로 되돌리면 칸이 빠진 것도 건너간다", async () => {
    const main = await openWindow("main", base), box = await openWindow("neko-panel", base);
    box.gifts.getState().resize("a", 2, true);
    await flush();
    expect(one(main, "a")!.scale).toBe(2);
    box.gifts.getState().resize("a", 1, true);
    await flush();
    expect("scale" in one(main, "a")!).toBe(false);
  });

  it("넣기·빼기가 엇갈려도: 한 창이 넣고 다른 창이 다른 것을 빼면 두 창 모두 넣은 것은 있고 뺀 것은 없다", async () => {
    const main = await openWindow("main", base), box = await openWindow("neko-panel", base);
    main.gifts.getState().add({ id: "c", title: "c", body: "", shape: { v: 1, parts: [] } });
    box.gifts.getState().remove("b");
    await flush();
    for (const w of [main, box]) expect(w.gifts.getState().gifts.map((g) => g.id)).toEqual(["a", "c"]);
  });

  it("받은 창은 다시 알리지 않는다(메아리 없음)", async () => {
    await openWindow("main", base);
    const box = await openWindow("neko-panel", base);
    box.gifts.getState().resize("a", 2, true);
    await Promise.resolve();
    expect(bus).toHaveLength(1);
    await flush();
    expect(bus).toHaveLength(0);
  });
});
