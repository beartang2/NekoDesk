// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";

/**
 * 낮잠(docs/neko-activity-mix.md §2.12): 사용자가 앞에 있어도 졸린 때면 혼자 놀 거리 대신 낮잠을 고른다. 만지거나 말을 걸면 깨고,
 * 그냥 앱을 쓰는 것으로는 안 깬다
 */
const h = vi.hoisted(() => {
  const on: Record<string, ((p?: unknown) => void)[]> = {};
  return {
    on,
    calls: [] as string[],
    ctrl: new Proxy({ activity: null, side: null, furniture: [], decorCount: 0 } as Record<string, unknown>, {
      get: (o, k) => {
        if (typeof k === "string" && k in o) return o[k];
        if (k === "on") return (ev: string, f: () => void) => { (on[ev] ??= []).push(f); return () => {}; };
        return (...a: unknown[]) => { if (k === "setPose" || k === "act") h.calls.push(`${String(k)}:${String(a[0])}`); };
      },
    }),
  };
});
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));
vi.mock("./nekoHost", () => ({ useNekoController: () => h.ctrl }));
vi.mock("../agent/walk/neko-drawing", () => ({ maybeDraw: vi.fn(async () => null) }));

import { useNekoDirector } from "./useNekoDirector";
import { useNekoApp, useNekoSessions } from "./director/stores";
import { SLEEPY_MS } from "./director/derive";
import { useNekoNeeds } from "./director/needsStore";
import { NAP_QUIET_MS } from "./director/rhythm";
import { START } from "./director/needs";
import { resetPresence, setGone, usedAtNow } from "./presence";
import { walkWish } from "../lib/walk/walk";
import { setTimeZone } from "../lib/time";

function Host({ hunger = 80 }: { hunger?: number }) {
  useNekoDirector({ activeId: "s1", isDark: false, needs: { hunger, play: 80 }, onPet: () => {}, onWandBite: () => {} });
  return null;
}

const MIN = 60_000;
const nap = () => useNekoApp.getState().nap;
/** 사용자가 앱을 계속 쓰는 채로(1분마다 클릭) n 분 */
const using = async (n: number) => {
  for (let i = 0; i < n; i++) { useNekoApp.getState().markActive(); await vi.advanceTimersByTimeAsync(MIN); }
};
/** 졸 때까지 앱을 쓴다 */
const untilNap = async () => { for (let i = 0; i < 20 && !nap(); i++) await using(1); expect(nap()).not.toBeNull(); };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "performance", "Date"], now: new Date("2026-12-29T05:00:00Z") });
  setTimeZone("Asia/Seoul"); // 낮 2시
  vi.spyOn(Math, "random").mockReturnValue(0); // 확률이 0 이 아니면 고른다
  h.calls.length = 0;
  for (const k of Object.keys(h.on)) delete h.on[k];
  useNekoSessions.setState({ sessions: {} });
  useNekoNeeds.setState({ needs: { ...START, energy: 40 } });
  useNekoApp.setState({ lastActiveAt: performance.now(), feeding: null, game: null, writing: 0, chosen: null, playCue: null, pomodoro: null, nap: null });
  resetPresence("mac");
});
afterEach(() => {
  cleanup();
  walkWish.ask = null;
  setTimeZone(undefined);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("낮잠", () => {
  it("앱을 쓰는 중이어도 자고, 자는 동안 앱을 눌러도 안 깬다. 산책·혼자 놀기는 안 고르고 기운이 찬다", async () => {
    const ask = vi.fn(async () => false);
    walkWish.ask = ask;
    render(<Host />);
    await untilNap();
    ask.mockClear();
    const before = useNekoNeeds.getState().needs.energy;
    h.calls.length = 0;
    await using(10);
    expect(nap()).not.toBeNull();
    expect(h.calls).toEqual(["setPose:lie"]); // 식빵 → 눕기 한 번뿐
    expect(ask).not.toHaveBeenCalled();
    expect(useNekoNeeds.getState().needs.energy).toBeGreaterThan(before + 4);
  });

  it("막 켰거나 방금 같이 있었으면 한동안 안 잔다", async () => {
    render(<Host />);
    await using(NAP_QUIET_MS / MIN - 1);
    useNekoApp.getState().notePet();
    await using(NAP_QUIET_MS / MIN - 1);
    expect(nap()).toBeNull();
    await untilNap();
  });

  it.each<[string, () => void]>([
    ["쓰다듬으면", () => useNekoApp.getState().notePet()],
    ["집어 들면", () => h.on.grab.forEach((f) => f())],
    ["장난감을 집으면", () => h.on.hold.forEach((f) => f(true))],
    ["말을 걸면", () => useNekoSessions.getState().dispatch("s1", { type: "run_start" })],
    ["놀아 주면", () => useNekoApp.getState().play()],
    ["밥을 주면", () => useNekoApp.getState().setFeeding(true)],
  ])("%s 깬다", async (_, wake) => {
    render(<Host />);
    await untilNap();
    wake();
    expect(nap()).toBeNull();
  });

  it("한참 자면 저절로 깨고(기지개), 깨자마자 또 자지는 않는다", async () => {
    render(<Host />);
    await untilNap();
    h.calls.length = 0;
    await using(21);
    expect(h.calls).toContain("act:stretch");
    vi.mocked(Math.random).mockReturnValue(0.99);
    await using(3);
    expect(nap()).toBeNull();
  });

  it("자는 사이 사용자가 자리를 비우면 돌아올 때까지 자고, 돌아오면 깬다", async () => {
    render(<Host />);
    await untilNap();
    h.calls.length = 0;
    await vi.advanceTimersByTimeAsync(90 * MIN);
    expect(h.calls).toEqual(["setPose:lie"]);
    useNekoApp.getState().markActive();
    expect(nap()).toBeNull();
    expect(h.calls).toContain("act:stretch");
  });

  it("자리를 비운 지 막 5분을 넘겼을 때 다 자도 누운 채 이어 잔다(식빵으로 갔다 다시 눕지 않는다)", async () => {
    render(<Host />);
    await untilNap();
    const since = nap()!.since;
    const left = since + 14.5 * MIN - performance.now();
    await using(Math.floor(left / MIN));
    await vi.advanceTimersByTimeAsync(left % MIN);
    useNekoApp.getState().markActive(); // 여기서 자리를 비운다 — 다 자는 20분째엔 비운 지 5분 반
    h.calls.length = 0;
    await vi.advanceTimersByTimeAsync(15 * MIN);
    expect(h.calls).toEqual([]);
  });

  it("배고파 기다리는 중·산책 중에는 안 고른다", async () => {
    render(<Host hunger={20} />);
    await using(20);
    expect(nap()).toBeNull();
    cleanup();
    setGone(true);
    render(<Host />);
    await using(20);
    expect(nap()).toBeNull();
  });

  it("다른 기기가 앞이면 스스로 자지 않고, 그 기기의 낮잠을 따라 잔다", async () => {
    const phone = (state: "awake" | "sleep") => resetPresence("mac", { state, at: Date.now(), used: usedAtNow() + 60 * MIN, device: "phone" });
    phone("awake");
    render(<Host />);
    await vi.advanceTimersByTimeAsync(20 * MIN);
    expect(nap()).toBeNull();
    expect(h.calls).not.toContain("setPose:lie");
    phone("sleep"); // 폰을 쓰는 중에 네코가 잠들었다
    useNekoApp.getState().setOutside({ ...useNekoApp.getState().outside, music: true });
    await vi.advanceTimersByTimeAsync(2 * MIN);
    expect(h.calls).toContain("setPose:lie");
  });

  it("기운이 가득하면 안 잔다", async () => {
    useNekoNeeds.setState({ needs: { ...START, energy: 100 } });
    render(<Host />);
    const full = setInterval(() => useNekoNeeds.setState({ needs: { ...START, energy: 100 } }), 1000);
    await using(20);
    clearInterval(full);
    expect(nap()).toBeNull();
  });
});

describe("낮잠과 자리 비움", () => {
  it("자리를 비워 조는 때는 그대로 5분", async () => {
    vi.mocked(Math.random).mockReturnValue(0.99);
    render(<Host />);
    await vi.advanceTimersByTimeAsync(SLEEPY_MS - 1000);
    expect(h.calls).not.toContain("setPose:loaf");
    await vi.advanceTimersByTimeAsync(2000);
    expect(h.calls).toContain("setPose:loaf");
    expect(nap()).toBeNull();
  });
});
