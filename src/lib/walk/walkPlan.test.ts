// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 산책 길 정하기(lib/walkPlan). 폰 산책이 지도 길을 안 따라가고 대체 경로로 빠졌다(사용자 2026-12-09 — 로그에 '장소가 하나도
 * 없어'). 폰은 앱이 앞에 있을 때 미리 정해 두고 떠날 때 쓴다. 장소가 없으면 집 둘레를 길로 잇는다
 */
const h = vi.hoisted(() => ({
  places: [] as { name: string; category: string; lat: number; lon: number }[],
  routeFails: false,
  placesCalls: 0,
  routeCalls: 0,
  home: { lat: 37.5, lon: 127 } as { lat: number; lon: number } | null,
  logs: [] as string[],
}));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (cmd: string, args?: { line?: string }) => { if (cmd === "walk_log") h.logs.push(args!.line!); }),
}));
vi.mock("../../api/tauri", () => ({
  mapApi: {
    places: async () => { h.placesCalls++; return h.places; },
    walkRoute: async ({ from, to }: { from: [number, number]; to: [number, number] }) => {
      h.routeCalls++;
      if (h.routeFails) throw new Error("길 없음");
      return [from, [(from[0] + to[0]) / 2 + 0.0001, (from[1] + to[1]) / 2], to];
    },
  },
}));
vi.mock("./here", () => ({ hereOnce: async () => h.home, hereFrom: () => "정확한 위치" }));

import { PREP_MAX_MS, planRoute, planWalk, prepareWalk, resetWalkPrep } from "./walkPlan";
import { toLatLon } from "./walk";

const home = { lat: 37.5, lon: 127 };
const place = (name: string, e: number, n: number) => { const [lat, lon] = toLatLon(home, [e, n]); return { name, category: "MKPOICategoryCafe", lat, lon }; };
const PLACES = [place("공원", 300, 100), place("카페", 350, 200), place("도서관", 200, 400)];
const setHidden = (v: boolean) => Object.defineProperty(document, "hidden", { value: v, configurable: true });

beforeEach(() => {
  resetWalkPrep();
  Object.assign(h, { places: PLACES, routeFails: false, placesCalls: 0, routeCalls: 0, home: { ...home }, logs: [] });
  setHidden(false);
});
afterEach(() => vi.useRealTimers());

describe("길 정하기(planRoute)", () => {
  it("근처 장소가 있으면 들를 곳을 골라 걷기 길로 잇는다", async () => {
    const p = await planRoute(home, () => 0.3);
    expect(p.how).toBe("장소");
    expect(p.stops.length).toBeGreaterThanOrEqual(2);
    expect(p.legs).toHaveLength(p.stops.length + 1);
  });

  it("장소가 하나도 없으면 집 둘레 점들을 걷기 길로 잇는다(건물을 뚫지 않게)", async () => {
    h.places = [];
    const p = await planRoute(home, () => 0.3);
    expect(p.how).toBe("둘레 길");
    expect(p.stops).toEqual([]);
    expect(p.legs!.length).toBeGreaterThanOrEqual(3);
  });

  it("길을 하나도 못 찾을 때만 대체 경로(legs null)", async () => {
    h.routeFails = true;
    const p = await planRoute(home, () => 0.3);
    expect(p).toMatchObject({ how: "대체 경로", legs: null });
    expect(p.found).toHaveLength(3); // 찾은 곳은 머리의 재료로 남는다
  });
});

describe("폰: 앱이 앞에 있을 때 미리 정해 두고 떠날 때 쓴다", () => {
  it("앞에서 정해 둔 길을 뒤에서 떠날 때 그대로 쓴다 — 떠날 때는 지도에 안 묻는다. 로그엔 출처·앞뒤만(좌표 없음)", async () => {
    await prepareWalk();
    expect(h.placesCalls).toBe(1);
    setHidden(true);
    const { home: at, plan } = await planWalk();
    expect(h.placesCalls).toBe(1);
    expect(at).toEqual(home);
    expect(plan.how).toBe("장소");
    expect(h.logs[0]).toMatch(/^산책 준비\(앱 앞\): 집=정확한 위치 · 장소 3곳 → 장소/);
    expect(h.logs[1]).toMatch(/^산책 출발\(앱 뒤\): 미리 정한 길\(0분 전\) · 집=정확한 위치/);
    expect(h.logs.join("\n")).not.toMatch(/\d+\.\d{3,}/);
  });

  it("뒤에 있을 땐 준비하지 않는다", async () => {
    setHidden(true);
    await prepareWalk();
    expect(h.placesCalls).toBe(0);
  });

  it("다시 앞에 와도 안 쓴 길이 있고 집이 그대로면 새로 받지 않는다. 집이 옮겨졌으면 새로 받는다", async () => {
    await prepareWalk();
    h.home = { lat: home.lat + 0.0005, lon: home.lon }; // 55m
    await prepareWalk();
    expect(h.placesCalls).toBe(1);
    h.home = { lat: home.lat + 0.005, lon: home.lon }; // 550m
    await prepareWalk();
    expect(h.placesCalls).toBe(2);
  });

  it("한 번 쓴 길은 다음 앞에 올 때 새로 받는다. 그 전에 또 떠나면 그 집에서 다시 정해 보고, 길을 못 이으면 미리 정한 길을 한 번 더", async () => {
    await prepareWalk();
    const first = (await planWalk()).plan;
    setHidden(true);
    h.routeFails = true;
    const again = await planWalk();
    expect(h.placesCalls).toBe(2); // 다시 정해 봤다
    expect(again.plan).toBe(first);
    expect(h.logs.slice(-1)[0]).toContain("미리 정한 길(0분 전)을 한 번 더");
    setHidden(false);
    h.routeFails = false;
    await prepareWalk();
    expect(h.placesCalls).toBe(3);
  });

  it("오래된 길(12시간 넘음)은 안 쓰고 떠날 때 새로 정한다. 길을 못 이은 준비는 두지 않는다", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    await prepareWalk();
    vi.setSystemTime(Date.now() + PREP_MAX_MS + 1);
    await planWalk();
    expect(h.placesCalls).toBe(2);
    expect(h.logs.slice(-1)[0]).not.toContain("미리 정한 길");
    resetWalkPrep();
    h.routeFails = true;
    await prepareWalk();
    expect(h.logs.slice(-1)[0]).toContain("대체 경로");
    h.routeFails = false;
    await planWalk();
    expect(h.logs.slice(-1)[0]).not.toContain("미리 정한 길");
  });

  it("집 위치를 모르면 대체 경로", async () => {
    h.home = null;
    expect(await planWalk()).toMatchObject({ home: null, plan: { legs: null, how: "대체 경로" } });
    expect(h.logs.slice(-1)[0]).toContain("집 위치 없음");
  });
});
