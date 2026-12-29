// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";

/**
 * 삐짐과 기분은 맥·폰이 같이 쓴다(docs/neko-activity-mix.md §2.13): 다른 기기에서 삐지면 여기서도 삐지고, 풀리면 여기서도 나온다.
 * 앱을 다시 켜도 이어진다
 */
const h = vi.hoisted(() => {
  const on: Record<string, ((p?: unknown) => void)[]> = {};
  const state = { on, calls: [] as string[], kv: new Map<string, string>(), ctrl: null as unknown };
  state.ctrl = new Proxy({ activity: null, side: null, furniture: [], decorCount: 0 } as Record<string, unknown>, {
    get: (o, k) => {
      if (typeof k === "string" && k in o) return o[k];
      if (k === "on") return (ev: string, f: () => void) => { (on[ev] ??= []).push(f); return () => {}; };
      return (...a: unknown[]) => { state.calls.push(`${String(k)}:${String(a[0])}`); };
    },
  });
  return state;
});
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (c: string, a?: { key: string; value?: string }) => {
    if (c === "settings_get") return h.kv.get(a!.key) ?? null;
    if (c === "settings_set") h.kv.set(a!.key, a!.value!);
    return null;
  }),
}));
vi.mock("./nekoHost", () => ({ useNekoController: () => h.ctrl }));
vi.mock("../agent/walk/neko-drawing", () => ({ maybeDraw: vi.fn(async () => null) }));

import { useNekoDirector } from "./useNekoDirector";
import { useNekoApp, useNekoSessions } from "./director/stores";
import { OPEN_MS, resetNeedsSync, useNekoNeeds } from "./director/needsStore";
import { MOOD_START, type Mood } from "./director/mood";
import { START } from "./director/needs";
import { __resetFeeling, nekoFeeling } from "./feeling";
import { resetPresence, usedAtNow } from "./presence";
import { appEvents } from "../lib/events";

function Host({ play = 30 }: { play?: number }) {
  useNekoDirector({ activeId: "s1", isDark: false, needs: { hunger: 80, play }, onPet: () => {}, onWandBite: () => {} });
  return null;
}
const MIN = 60_000;
const mood = () => useNekoNeeds.getState().mood;
const last = (name: string) => h.calls.filter((c) => c.startsWith(`${name}:`)).pop();
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const using = async (n: number) => { for (let i = 0; i < n; i++) { useNekoApp.getState().markActive(); await wait(MIN); } };
/** 다른 기기가 적은 것을 받았다 */
const receive = async (m: Partial<Mood>) => {
  h.kv.set("neko_needs", JSON.stringify({ ...START, at: Date.now(), mood: { ...MOOD_START, ...m } }));
  appEvents.emit("syncChanged", { colls: ["setting"] });
  await wait(0);
};

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "performance", "Date"], now: new Date("2026-12-29T09:00:00Z") });
  await wait(1000);
  vi.spyOn(Math, "random").mockReturnValue(0.99); // 낮잠은 안 고른다
  h.calls.length = 0; h.kv.clear(); localStorage.clear();
  for (const k of Object.keys(h.on)) delete h.on[k];
  useNekoSessions.setState({ sessions: {} });
  resetNeedsSync(); __resetFeeling();
  useNekoNeeds.setState({ loaded: false, needs: { ...START }, mood: MOOD_START });
  useNekoApp.setState({ lastActiveAt: performance.now(), feeding: null, game: null, writing: 0, chosen: null, playCue: null, pomodoro: null, nap: null });
  resetPresence("mac");
});
afterEach(() => { cleanup(); resetPresence(); vi.restoreAllMocks(); vi.useRealTimers(); });

describe("삐짐과 기분을 같이 쓴다", () => {
  it("한 시간 넘게 혼자 놀면 삐지고, 세 번 달래면 풀린다. 바뀔 때마다 적는다", async () => {
    render(<Host />);
    await using(62);
    expect(mood().sulk).toMatchObject({ tries: 0 });
    expect(last("setSulk")).toBe("setSulk:true");
    expect(nekoFeeling()).toBe("sulky");
    const stored = () => JSON.parse(h.kv.get("neko_needs")!).mood as Mood;
    expect(stored().sulk).not.toBeNull();
    useNekoApp.getState().notePet();
    expect(stored().sulk?.tries).toBe(1);
    useNekoApp.getState().notePet();
    expect(last("setSulk")).toBe("setSulk:true");
    useNekoApp.getState().notePet();
    expect(last("setSulk")).toBe("setSulk:false");
    expect(stored()).toMatchObject({ sulk: null, alone: 0 });
    expect(nekoFeeling()).not.toBe("sulky");
  });

  it("다른 기기에서 삐지면 여기서도 삐지고, 거기서 풀리면 여기서도 나온다. 뒤에 있는 동안 스스로 삐지지 않는다", async () => {
    render(<Host />);
    await wait(OPEN_MS);
    resetPresence("mac", { state: "awake", at: Date.now(), used: usedAtNow() + 1000, device: "phone" });
    const t = Date.now();
    await receive({ together: t - 90 * MIN, alone: 60 * MIN, sulk: { since: t, tries: 0 }, feel: { f: "sulky", since: t } });
    expect(last("setSulk")).toBe("setSulk:true");
    expect(last("setFeeling")).toBe("setFeeling:sulky");
    await wait(MIN);
    await receive({ together: Date.now(), alone: 0, feel: { f: "lonely", since: Date.now() } });
    expect(last("setSulk")).toBe("setSulk:false");
    expect(nekoFeeling()).toBe("lonely"); // 앞 기기의 기분 그대로
    useNekoNeeds.setState({ mood: { ...mood(), alone: 70 * MIN } });
    await wait(3 * MIN);
    expect(mood().sulk).toBeNull();
  });

  it("다른 기기가 앞이면 여기 게이지로 다시 재지 않고 그 기기의 기분 그대로다", async () => {
    render(<Host />);
    await wait(OPEN_MS);
    resetPresence("mac", { state: "awake", at: Date.now(), used: usedAtNow() + 1000, device: "phone" });
    await receive({ together: Date.now(), feel: { f: "content", since: Date.now() - 10 * MIN } }); // 여기 놀이(30)로 재면 평소
    await wait(5 * MIN);
    expect(nekoFeeling()).toBe("content");
    expect(last("setFeeling")).toBe("setFeeling:content");
    resetPresence("mac"); // 이 기기를 쓰기 시작했다: 여기서 이어 잰다
    await wait(MIN);
    expect(nekoFeeling()).toBe("calm");
  });

  it("삐진 채 껐다 켜면 이어서 삐져 있고, 달래던 횟수도 남는다", async () => {
    const t = Date.now();
    h.kv.set("neko_needs", JSON.stringify({ ...START, at: t - 60 * MIN, mood: { ...MOOD_START, together: t - 200 * MIN, alone: 60 * MIN, sulk: { since: t - 70 * MIN, tries: 2 }, feel: { f: "sulky", since: t - 70 * MIN } } }));
    render(<Host />);
    await wait(0);
    expect(last("setSulk")).toBe("setSulk:true");
    expect(nekoFeeling()).toBe("sulky");
    useNekoApp.getState().notePet();
    expect(last("setSulk")).toBe("setSulk:false");
  });

  it("예전에 이 기기에만 두던 혼자 논 시간을 가져온다", async () => {
    localStorage.setItem("neko_alone_ms", String(40 * MIN));
    render(<Host />);
    await wait(0);
    expect(mood().alone).toBe(40 * MIN);
    expect(localStorage.getItem("neko_alone_ms")).toBeNull();
  });
});
