// @vitest-environment jsdom

import { describe, it, expect, vi, afterEach } from "vitest";
import { render, fireEvent, act, cleanup } from "@testing-library/react";

const invoke = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("../../api/tauri", () => ({ todosApi: {}, scheduleApi: {} }));

import { PomodoroCard } from "./RightPanel";
import { appEvents } from "../../lib/events";
import { useNekoApp } from "../../neko/director/stores";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("커스텀 타이머", () => {
  it("정한 분이 지나면 네코가 알리고, 같은 시간으로 다시 준비된다", () => {
    vi.useFakeTimers();
    const spoken: string[] = [];
    const off = appEvents.on("timerDone", (t) => spoken.push(t));
    const { getByLabelText, getByTitle, getByText } = render(<PomodoroCard />);

    // 25분 → 5분 → 커스텀
    fireEvent.click(getByTitle("모드 전환"));
    fireEvent.click(getByTitle("모드 전환"));
    fireEvent.change(getByLabelText("타이머 분"), { target: { value: "1" } });
    fireEvent.click(getByText("▶"));

    act(() => vi.advanceTimersByTime(59_000));
    expect(spoken).toHaveLength(0);

    act(() => vi.advanceTimersByTime(1_500));
    expect(spoken).toEqual(["⏰ 1분 타이머 끝! 시간 다 됐어요."]);
    expect(invoke).toHaveBeenCalledWith("notify_user", { title: "네코", body: spoken[0], sound: true });
    // 다시 시작 전 상태 — 시간 자리가 분 입력으로 돌아온다.
    expect((getByLabelText("타이머 분") as HTMLInputElement).value).toBe("1");
    off();
  });
});

describe("네코에게 알린다(사용자 2026-12-17)", () => {
  it("▶ 면 focus, ⏸·↺ 면 없음, 집중이 끝나면 쉬는 시간, 휴식 ▶ 도 쉬는 시간", () => {
    vi.useFakeTimers();
    const phase = () => useNekoApp.getState().pomodoro?.phase ?? null;
    const { getByText, getByTitle } = render(<PomodoroCard />);
    expect(phase()).toBeNull();
    fireEvent.click(getByText("▶"));
    expect(phase()).toBe("focus");
    fireEvent.click(getByText("⏸"));
    expect(phase()).toBeNull();
    fireEvent.click(getByText("▶"));
    act(() => vi.advanceTimersByTime(25 * 60_000 + 500));
    expect(useNekoApp.getState().pomodoro).toMatchObject({ phase: "break", n: 1 });
    const since = useNekoApp.getState().pomodoro!.since;
    fireEvent.click(getByText("▶")); // 휴식 시작: 이어지는 쉬는 시간(다시 조르지 않는다)
    expect(useNekoApp.getState().pomodoro).toMatchObject({ phase: "break", since });
    fireEvent.click(getByTitle("리셋"));
    expect(phase()).toBeNull();
  });
});
