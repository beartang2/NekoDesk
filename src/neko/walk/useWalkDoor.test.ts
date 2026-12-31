// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const d = vi.hoisted(() => ({ calls: [] as string[], out: () => {} }));
vi.mock("../doorTrip", () => ({ leaveForWalk: (at: string) => { d.calls.push(`leave ${at}`); return new Promise<void>((ok) => { d.out = ok; }); }, backFromWalk: (at: string) => d.calls.push(`back ${at}`), walkedOff: () => d.calls.push("off") }));
vi.mock("../nekoStore", () => ({ useNekoStore: { getState: () => ({ stage: { placement: "dock" } }) } }));
import { BOOT_MS, LATE_MS, useWalkDoor } from "./useWalkDoor";

const start = (gone: boolean, since: number | null = null) => renderHook(({ g }) => useWalkDoor(g, since), { initialProps: { g: gone } });
beforeEach(() => { d.calls = []; vi.spyOn(performance, "now").mockReturnValue(BOOT_MS + 1); });
afterEach(() => vi.restoreAllMocks());

it("문으로 다 나간 뒤에 없어지고, 돌아오면 문으로 불러들이며 바로 보인다", async () => {
  const h = start(false); h.rerender({ g: true }); expect(h.result.current).toBe(false); await act(async () => d.out()); expect(h.result.current).toBe(true);
  h.rerender({ g: false }); expect(h.result.current).toBe(false); expect(d.calls).toEqual(["leave dock", "off", "back dock"]);
});
it("나가는 도중에 돌아오면 없어지지 않는다", async () => {
  const h = start(false); h.rerender({ g: true }); h.rerender({ g: false }); await act(async () => d.out()); expect(h.result.current).toBe(false); expect(d.calls).toEqual(["leave dock", "back dock"]);
});
it("앱을 켜자마자 산책 중인 것을 알았으면 나가는 모습 없이 바로 없다", async () => {
  vi.spyOn(performance, "now").mockReturnValue(3000); const h = start(false); await act(async () => h.rerender({ g: true })); expect(h.result.current).toBe(true); expect(d.calls).toEqual(["off"]);
});
it("한참 전에 나간 것을 이제야 알았으면(잠들었다 깸) 바로 없고, 막 나간 것이면 문으로 나간다", async () => {
  const old = start(false, Date.now() - LATE_MS - 1000); await act(async () => old.rerender({ g: true })); expect(old.result.current).toBe(true); expect(d.calls).toEqual(["off"]);
  d.calls = []; const h = start(false, Date.now() - 5000); await act(async () => h.rerender({ g: true })); expect(h.result.current).toBe(false); expect(d.calls).toEqual(["leave dock"]);
});
