// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";

/** 두 창을 한 버스로: emitTo 는 듣는 쪽에 바로 닿는다 */
const bus = vi.hoisted(() => ({ on: new Map<string, Set<(e: { payload: unknown }) => void>>(), close: vi.fn(async () => {}), visible: true }));
vi.mock("@tauri-apps/api/event", () => ({
  listen: async (ev: string, f: (e: { payload: unknown }) => void) => { const s = bus.on.get(ev) ?? new Set(); bus.on.set(ev, s.add(f)); return () => { s.delete(f); }; },
  emitTo: async (_to: string, ev: string, payload?: unknown) => { bus.on.get(ev)?.forEach((f) => f({ payload })); },
}));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({ isVisible: async () => bus.visible, isMinimized: async () => false, close: bus.close }) }));

import { arrangeIn, openRoom, roomsShown, serveRooms } from "./openRooms";

let stop = () => {};
const uncover = vi.fn();
beforeEach(() => { bus.on.clear(); bus.visible = true; bus.close.mockClear(); uncover.mockClear(); });
afterEach(() => { stop(); stop = () => {}; vi.useRealTimers(); });

it("화면에 보이는 복셀 방만 답한다. 접힌 방, 사라진 방, 숨은 메인 창은 빠진다", async () => {
  stop = serveRooms(uncover); let wide = true;
  const off = openRoom("sidebar", { shown: () => wide, arrange: () => {} }), away = openRoom("dock", { shown: () => true, arrange: () => {} });
  expect(await roomsShown()).toEqual(["sidebar", "dock"]);
  away(); expect(await roomsShown()).toEqual(["sidebar"]);
  wide = false; expect(await roomsShown()).toEqual([]);
  wide = true; bus.visible = false; expect(await roomsShown()).toEqual([]);
  off();
});

it("메인 창이 답이 없으면 기다리다 빈 것으로 친다(칸 고르기로 간다)", async () => {
  vi.useFakeTimers(); const q = roomsShown(); await vi.advanceTimersByTimeAsync(400); expect(await q).toEqual([]);
});

it("부탁한 방만 옮기기로 켜고, 가린 설정을 닫고, 선물함은 닫힌다. 그새 사라진 방이면 설정은 그대로 둔다", async () => {
  stop = serveRooms(uncover); const a = vi.fn(), b = vi.fn(), off = openRoom("sidebar", { shown: () => true, arrange: a }), away = openRoom("dock", { shown: () => true, arrange: b });
  await arrangeIn("sidebar"); expect(a).toHaveBeenCalledTimes(1); expect(b).not.toHaveBeenCalled(); expect(uncover).toHaveBeenCalledTimes(1); expect(bus.close).toHaveBeenCalledTimes(1);
  away(); await arrangeIn("dock"); expect(b).not.toHaveBeenCalled(); expect(uncover).toHaveBeenCalledTimes(1); off();
});
