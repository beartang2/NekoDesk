// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";

/**
 * 산책을 고르는 때(사용자 결정 2026-12-14): 감독이 혼자 놀 거리를 고르는 순간, 네코가 깨어 있고 할 게 없을 때만 산책을 묻는다
 * (lib/walk walkWish — 낮·쿨타임·오늘 남은 횟수와 확률은 App 이 잰다). 졸 때(낮잠)는 묻지 않고, 산책을 고르면 혼자 놀기를 안 고른다
 */
const h = vi.hoisted(() => ({
  pick: vi.fn(() => "groom"),
  // 엔진 대역: 아는 칸 말고는 아무것도 안 하는 함수
  ctrl: new Proxy({ activity: null, side: null, furniture: [], decorCount: 0 } as Record<string, unknown>, {
    get: (o, k) => (typeof k === "string" && k in o ? o[k] : k === "on" ? () => () => {} : () => {}),
  }),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));
vi.mock("./nekoHost", () => ({ useNekoController: () => h.ctrl }));
vi.mock("./director/needs", async (orig) => ({ ...(await orig<typeof import("./director/needs")>()), pickByNeeds: h.pick }));

import { useNekoDirector } from "./useNekoDirector";
import { useNekoApp, useNekoSessions } from "./director/stores";
import { SLEEPY_MS } from "./director/derive";
import { walkWish } from "../lib/walk/walk";

function Host() {
  useNekoDirector({ activeId: "s1", isDark: false, needs: { hunger: 80, play: 80 }, onPet: () => {}, onWandBite: () => {} });
  return null;
}

/** 혼자 놀기를 고르는 때가 한 번 올 만큼(기다림 45초–2분) */
const PICK = 125_000;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "performance", "Date"] });
  localStorage.clear();
  h.pick.mockClear();
  useNekoSessions.setState({ sessions: {} });
  useNekoApp.setState({ lastActiveAt: performance.now(), feeding: null, game: null, writing: 0, chosen: null, playCue: null, pomodoro: null });
});
afterEach(() => {
  cleanup();
  walkWish.ask = null;
  vi.useRealTimers();
});

describe("산책을 고르는 때", () => {
  it("깨어 있고 할 게 없으면 묻는다 — 안 나가면 혼자 놀 거리를 고르고, 나가면 고르지 않는다", async () => {
    const ask = vi.fn(async () => false);
    walkWish.ask = ask;
    render(<Host />);
    await vi.advanceTimersByTimeAsync(PICK);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(h.pick).toHaveBeenCalledTimes(1);
    cleanup();
    h.pick.mockClear();
    ask.mockResolvedValue(true);
    useNekoApp.setState({ lastActiveAt: performance.now() });
    render(<Host />);
    await vi.advanceTimersByTimeAsync(PICK);
    expect(ask.mock.calls.length).toBeGreaterThanOrEqual(2); // 나가기로 했으면 다음 고르는 때가 또 온다(그땐 App 이 나가 있어 안 고른다)
    expect(h.pick).not.toHaveBeenCalled();
  });

  it("졸 때(낮잠)는 산책을 묻지 않는다", async () => {
    const ask = vi.fn(async () => true);
    walkWish.ask = ask;
    useNekoApp.setState({ lastActiveAt: performance.now() - SLEEPY_MS - 1 });
    render(<Host />);
    await vi.advanceTimersByTimeAsync(PICK);
    expect(ask).not.toHaveBeenCalled();
  });

  it("답하는 중·네코가 고른 활동(심부름 포함) 중·밥 먹는 중이면 묻지 않는다", async () => {
    const ask = vi.fn(async () => true);
    walkWish.ask = ask;
    const busy: (() => void)[] = [
      () => useNekoSessions.setState({ sessions: { s1: { ...useNekoSessions.getState().get("s1"), phase: "thinking" } } }),
      () => useNekoApp.setState({ chosen: { kind: null, since: performance.now(), until: performance.now() + 10 * 60_000 } }),
      () => useNekoApp.setState({ feeding: { since: performance.now() } }),
      () => useNekoApp.setState({ pomodoro: { phase: "focus", since: performance.now(), n: 0 } }), // 뽀모도로 집중 중
    ];
    for (const make of busy) {
      useNekoSessions.setState({ sessions: {} });
      useNekoApp.setState({ lastActiveAt: performance.now(), feeding: null, chosen: null });
      make();
      render(<Host />);
      await vi.advanceTimersByTimeAsync(PICK);
      cleanup();
    }
    expect(ask).not.toHaveBeenCalled();
  });

  it("묻는 사이 답이 시작되면 혼자 놀 거리도 고르지 않는다", async () => {
    walkWish.ask = async () => {
      useNekoSessions.setState({ sessions: { s1: { ...useNekoSessions.getState().get("s1"), phase: "thinking" } } });
      return false;
    };
    render(<Host />);
    await vi.advanceTimersByTimeAsync(PICK);
    expect(h.pick).not.toHaveBeenCalled();
  });
});
