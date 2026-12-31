// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));
import { invoke } from "@tauri-apps/api/core";
import { backFromWalk, DOOR_MS, doorTrip as trip5, leaveForWalk, setRoomNeko, setYardNeko, walkedOff } from "./doorTrip";
import type { NekoController } from "./engine/neko-engine";

/** 문까지 가서 나가는 데 ms 가 걸리는 가짜 엔진(null 이면 끝내 못 나간다) */
function engine(ms: number | null, x = 100, seen = () => true, yard = false) {
  const did: string[] = [], heard = new Set<(p: unknown) => void>(); let sent = false;
  const c = {
    stage: { cat: { x }, W: 400 }, on: (_: string, f: (p: unknown) => void) => { heard.add(f); return () => heard.delete(f); },
    leave: (s: string) => { did.push(`leave ${s}`); if (ms !== null && !sent) { sent = true; setTimeout(() => heard.forEach((f) => f(s)), ms); } }, enterFrom: (s: string) => did.push(`enter ${s}`), turnBack: () => did.push("turn"),
  };
  const stage = { c: c as unknown as NekoController, seen }; if (yard) { delete (c as { stage?: unknown }).stage; setYardNeko(stage); } else setRoomNeko(stage); return { did, heard };
}
const doorTrip = (to: "sidebar" | "dock", go: () => void, still: () => boolean) => trip5(to === "dock" ? "sidebar" : "dock", to, go, still, async () => {});
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { setRoomNeko(null); setYardNeko(null); vi.useRealTimers(); });

it("문으로 다 나간 뒤에 자리를 옮기고 저쪽 문으로 들어온다", async () => {
  const e = engine(2500);
  const trip = doorTrip("dock", () => void e.did.push("go"), () => true); await vi.advanceTimersByTimeAsync(2000);
  expect(e.did).not.toContain("go");
  await vi.advanceTimersByTimeAsync(500); await trip;
  expect(e.did.filter((d, i) => e.did.indexOf(d) === i)).toEqual(["leave right", "go", "enter left"]); expect(e.heard.size).toBe(0);
});
it("거실에서 방으로는 가까운 쪽 문으로 나가고 방의 오른쪽 문으로 들어온다", async () => {
  for (const [x, side] of [[100, "left"], [300, "right"]] as const) { const e = engine(10, x), trip = doorTrip("sidebar", () => {}, () => true); await vi.advanceTimersByTimeAsync(10); await trip; expect(e.did).toEqual([`leave ${side}`, "enter right"]); }
});
it("안 보이는 쪽에서는 걷지 않는다(폰의 닫힌 장): 바로 옮기고 보이는 쪽 문으로 들어온다", async () => {
  let at = "sidebar"; const e = engine(null, 100, () => at === "dock"), trip = doorTrip("dock", () => { at = "dock"; }, () => true); await trip; expect(e.did).toEqual(["enter left"]);
  const f = engine(10, 100, () => at === "dock"), back = doorTrip("sidebar", () => { at = "sidebar"; }, () => true); await vi.advanceTimersByTimeAsync(10); await back; expect(f.did).toEqual(["leave left", "enter right"]);
});
it("끝내 못 나가도 옮기고, 그사이 다른 데로 옮겨졌으면 덮지 않는다", async () => {
  const go = vi.fn(); let trip = doorTrip("dock", go, () => true); await trip; expect(go).toHaveBeenCalledTimes(1); // 무대가 없으면 바로
  const e = engine(null); trip = doorTrip("dock", go, () => true); await vi.advanceTimersByTimeAsync(DOOR_MS.out - 1); expect(go).toHaveBeenCalledTimes(1); await vi.advanceTimersByTimeAsync(1); await trip; expect(go).toHaveBeenCalledTimes(2); expect(e.heard.size).toBe(0);
  const f = engine(10); trip = doorTrip("dock", go, () => false); await vi.advanceTimersByTimeAsync(10); await trip; expect(go).toHaveBeenCalledTimes(2); expect(f.did).toEqual(["leave right"]);
});
it("방에서 마당으로: 가까운 문으로 나간 뒤 마당 창에 일러 두고 옮긴다. 마당에서 방으로: 마당의 문으로 나가고 방의 오른쪽 문으로 들어온다", async () => {
  const e = engine(10, 300), note = (s: string) => () => void e.did.push(s); let trip = trip5("sidebar", "screen", note("go"), () => true, async () => note("yard")()); await vi.advanceTimersByTimeAsync(10); await trip; expect(e.did).toEqual(["leave right", "yard", "go"]);
  const y = engine(10, 0, () => true, true); e.did.length = 0; trip = trip5("screen", "sidebar", note("go"), () => true, async () => {}); await vi.advanceTimersByTimeAsync(10); await trip; expect(y.did).toEqual(["leave right"]); expect(e.did).toEqual(["go", "enter right"]);
});
it("앱을 마당에서 켜서 방 무대가 아직 없어도, 무대가 서자마자 문으로 들어온다", async () => {
  engine(10, 0, () => true, true); const trip = trip5("screen", "dock", () => {}, () => true, async () => {}); await vi.advanceTimersByTimeAsync(10); await trip; expect(engine(10).did).toEqual(["enter left"]); expect(engine(10).did).toEqual([]);
});
it("산책: 문으로 나가고 나간 문으로 돌아온다. 산책 중엔 자리를 바로 옮기고, 나가다 말고 돌아오면 더 재촉하지 않는다", async () => {
  const e = engine(10, 100), walk = leaveForWalk("sidebar"); await vi.advanceTimersByTimeAsync(10); await walk; walkedOff(); expect(e.did).toEqual(["leave left"]);
  const go = vi.fn(); await doorTrip("dock", go, () => true); expect(go).toHaveBeenCalledTimes(1); expect(e.did).toEqual(["leave left"]); expect(invoke).toHaveBeenLastCalledWith("walk_log", { line: expect.stringContaining("산책 중") });
  backFromWalk("dock"); expect(e.did).toEqual(["leave left", "enter left"]);
  const slow = engine(null, 300); void leaveForWalk("dock"); await vi.advanceTimersByTimeAsync(2500); const n = slow.did.length; expect(n).toBe(3); backFromWalk("dock"); await vi.advanceTimersByTimeAsync(5000); expect(slow.did.slice(n)).toEqual(["turn"]);
  await vi.advanceTimersByTimeAsync(DOOR_MS.out); expect(invoke).not.toHaveBeenLastCalledWith("walk_log", { line: expect.stringContaining("못 나감") }); // 그만둔 것은 못 나간 것이 아니다
  const y = engine(10, 0, () => true, true), off = leaveForWalk("screen"); await vi.advanceTimersByTimeAsync(10); await off; walkedOff(); backFromWalk("screen"); expect(y.did).toEqual(["leave right"]); // 마당은 팻말을 거두며 엔진이 한다
});
