// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DOOR_MS, doorTrip, setRoomNeko } from "./doorTrip";
import { useNekoApp } from "./director/stores";
import type { NekoController } from "./engine/neko-engine";

/** 문까지 가서 나가는 데 ms 가 걸리는 가짜 엔진(null 이면 끝내 못 나간다) */
function engine(ms: number | null, x = 100, seen = () => true) {
  const did: string[] = [], heard = new Set<(p: unknown) => void>(); let sent = false;
  const c = {
    stage: { cat: { x }, W: 400 }, on: (_: string, f: (p: unknown) => void) => { heard.add(f); return () => heard.delete(f); },
    leave: (s: string) => { did.push(`leave ${s}`); if (ms !== null && !sent) { sent = true; setTimeout(() => heard.forEach((f) => f(s)), ms); } }, enterFrom: (s: string) => { if (!did.includes(`enter ${s}`)) did.push(`enter ${s}`); },
  };
  setRoomNeko({ c: c as unknown as NekoController, seen }); return { did, heard };
}
beforeEach(() => { vi.useFakeTimers(); useNekoApp.setState({ chosen: null }); });
afterEach(() => { setRoomNeko(null); vi.useRealTimers(); });

it("문으로 다 나간 뒤에 자리를 옮기고 저쪽 문으로 들어온다. 그동안 감독은 기다리고, 끝나면 고르던 것으로 돌아간다", async () => {
  const e = engine(2500), was = { kind: "yarn", since: 1, until: 9e9 } as never; useNekoApp.setState({ chosen: was });
  const trip = doorTrip("dock", () => void e.did.push("go"), () => true); await vi.advanceTimersByTimeAsync(2000);
  expect(e.did).not.toContain("go"); expect(useNekoApp.getState().chosen?.kind).toBeNull();
  await vi.advanceTimersByTimeAsync(500 + DOOR_MS.settle); await trip;
  expect(e.did.filter((d, i) => e.did.indexOf(d) === i)).toEqual(["leave right", "go", "enter left"]); expect(useNekoApp.getState().chosen).toBe(was); expect(e.heard.size).toBe(0);
});
it("거실에서 방으로는 가까운 쪽 문으로 나가고 방의 오른쪽 문으로 들어온다", async () => {
  for (const [x, side] of [[100, "left"], [300, "right"]] as const) { const e = engine(10, x), trip = doorTrip("sidebar", () => {}, () => true); await vi.advanceTimersByTimeAsync(10 + DOOR_MS.settle); await trip; expect(e.did).toEqual([`leave ${side}`, "enter right"]); }
});
it("안 보이는 쪽에서는 걷지 않는다(폰의 닫힌 장): 바로 옮기고 보이는 쪽 문으로 들어온다", async () => {
  let at = "sidebar"; const e = engine(null, 100, () => at === "dock"), trip = doorTrip("dock", () => { at = "dock"; }, () => true); await vi.advanceTimersByTimeAsync(DOOR_MS.settle); await trip; expect(e.did).toEqual(["enter left"]);
  const f = engine(10, 100, () => at === "dock"), back = doorTrip("sidebar", () => { at = "sidebar"; }, () => true); await vi.advanceTimersByTimeAsync(10 + DOOR_MS.settle); await back; expect(f.did).toEqual(["leave left", "enter right"]);
});
it("끝내 못 나가도 옮기고, 그사이 다른 데로 옮겨졌으면 덮지 않는다", async () => {
  const go = vi.fn(); let trip = doorTrip("dock", go, () => true); await trip; expect(go).toHaveBeenCalledTimes(1); // 무대가 없으면 바로
  const e = engine(null); trip = doorTrip("dock", go, () => true); await vi.advanceTimersByTimeAsync(DOOR_MS.out - 1); expect(go).toHaveBeenCalledTimes(1); await vi.advanceTimersByTimeAsync(1 + DOOR_MS.settle); await trip; expect(go).toHaveBeenCalledTimes(2); expect(e.heard.size).toBe(0);
  const f = engine(10); trip = doorTrip("dock", go, () => false); await vi.advanceTimersByTimeAsync(10); await trip; expect(go).toHaveBeenCalledTimes(2); expect(f.did).toEqual(["leave right"]);
});
