// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ sent: [] as string[], heard: {} as Record<string, () => void> }));
vi.mock("@tauri-apps/api/event", () => ({ emitTo: vi.fn(async (_to: string, ev: string, p: string) => { h.sent.push(`${ev}:${p}`); }), listen: vi.fn(async (ev: string, f: () => void) => { h.heard[ev] = f; return () => { delete h.heard[ev]; }; }) }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));
vi.mock("../api/tauri", () => ({ settingsApi: { get: async () => null, set: async () => {} }, syncApi: { status: async () => ({}) } }));
import { useDevTools } from "./devTools";
import { moveNeko, yardReady } from "./morph";
import { useNekoApp } from "./director/stores";
import { useNekoStore } from "./nekoStore";
import { gathers, setRoomBurst } from "./room/voxelRoomOn";

const at = () => useNekoStore.getState().stage.placement;
beforeEach(() => { vi.useFakeTimers(); h.sent = []; h.heard = {}; useDevTools.setState({ voxel: true }); useNekoStore.getState().setPlacement("sidebar", false); });
afterEach(() => { setRoomBurst(null); vi.useRealTimers(); });

it("마당으로: 방에서 다 흩어진 뒤에 자리를 옮기고, 마당이 준비되면 모이라고 한다", async () => {
  let done: () => void = () => {}; const burst = vi.fn(() => new Promise<void>((ok) => { done = ok; })); setRoomBurst(burst);
  const go = moveNeko("screen"); await vi.advanceTimersByTimeAsync(500); expect(burst).toHaveBeenCalledWith("out"); expect(at()).toBe("sidebar");
  done(); await go; expect(at()).toBe("screen"); expect(h.sent).toEqual(["neko-screen-morph:arm"]);
  yardReady(); yardReady(); await vi.advanceTimersByTimeAsync(1); expect(h.sent.slice(1)).toEqual(["neko-screen-morph:in", "neko-screen-morph:none"]);
});
it("돌아올 때: 마당에서 흩어졌다는 답을 받고 옮기며, 방은 모이기로 시작한다", async () => {
  useNekoStore.getState().setPlacement("screen", false); const go = moveNeko("dock"); await vi.advanceTimersByTimeAsync(300); expect(h.sent).toEqual(["neko-screen-morph:out"]); expect(at()).toBe("screen");
  h.heard["neko-screen-morphed"](); await vi.advanceTimersByTimeAsync(1); await go; expect(at()).toBe("dock"); expect(gathers()).toBe(true);
});
it("답이 없어도 네코가 갇히지 않고, 그사이 다른 데로 옮겨졌으면 덮지 않는다", async () => {
  setRoomBurst(() => new Promise(() => {})); let go = moveNeko("screen"); await vi.advanceTimersByTimeAsync(4200); await go; expect(at()).toBe("screen");
  useNekoStore.getState().setPlacement("sidebar", false); go = moveNeko("screen"); await vi.advanceTimersByTimeAsync(300); useNekoStore.getState().setPlacement("dock", false); await vi.advanceTimersByTimeAsync(4200); await go; expect(at()).toBe("dock");
});
it("방 무대가 아직 없으면(고양이 문을 세울 데가 없다) 바로 옮긴다. 복셀을 껐으면 흩어지는 대신 마당 창에 문으로 나오라고 한 번만 이른다", async () => {
  const burst = vi.fn(async () => {}); setRoomBurst(burst); await moveNeko("dock"); expect(at()).toBe("dock"); useDevTools.setState({ voxel: false }); await moveNeko("screen"); expect(at()).toBe("screen"); yardReady(); yardReady(); expect(burst).not.toHaveBeenCalled(); expect(h.sent).toEqual(["neko-screen-morph:arm", "neko-screen-morph:door"]);
});
it("변신하는 사이 또 누르면: 같은 곳은 하던 대로 잇고, 다른 곳은 마친 뒤에 간다", async () => {
  let done: () => void = () => {}; const burst = vi.fn(() => new Promise<void>((ok) => { done = ok; })); setRoomBurst(burst);
  const a = moveNeko("screen"); await vi.advanceTimersByTimeAsync(100); const b = moveNeko("screen"); await vi.advanceTimersByTimeAsync(100); expect(at()).toBe("sidebar"); expect(burst).toHaveBeenCalledTimes(1);
  const c = moveNeko("dock"); await vi.advanceTimersByTimeAsync(100); expect(at()).toBe("sidebar"); done(); await a; await b; expect(["screen"]).toContain(at());
  await vi.advanceTimersByTimeAsync(4300); await c; expect(at()).toBe("dock"); expect(useNekoApp.getState().chosen).toBeNull();
});
