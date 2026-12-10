// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { REPAINT, drawerShown, useDrawerShown, useShown } from "./useShown";

const setHidden = (hidden: boolean) => {
  Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
  act(() => { document.dispatchEvent(new Event("visibilitychange")); });
};

afterEach(() => {
  vi.useRealTimers(); delete (document as { hidden?: boolean }).hidden;
  document.documentElement.className = ""; document.documentElement.removeAttribute("data-drawer");
});

describe("useShown", () => {
  it("다시 보일 때 올라가고 조금 뒤 한 번 더 — 숨을 때는 그대로", () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useShown());
    expect(result.current).toBe(0);
    setHidden(true);
    expect(result.current).toBe(0);
    setHidden(false);
    expect(result.current).toBe(1);
    act(() => { vi.advanceTimersByTime(1500); });
    expect(result.current).toBe(2);
    // 엔진이 iOS 가 그림을 버린 것을 알아챘다(띄워 둔 채로, 보이기 바뀜 없이)
    act(() => { window.dispatchEvent(new Event(REPAINT)); });
    expect(result.current).toBe(3);
  });
});

describe("대화 목록 장 안의 것이 보이나(useDrawerShown — 폰 발열 2026-12-10)", () => {
  const root = document.documentElement;
  it("맥은 늘 보인다. 폰은 장이 열려 있거나 끄는 중일 때만", () => {
    expect(drawerShown()).toBe(true);
    root.classList.add("phone");
    expect(drawerShown()).toBe(false);
    root.setAttribute("data-drawer", "");
    expect(drawerShown()).toBe(true);
    root.removeAttribute("data-drawer");
    root.classList.add("drag-drawer");
    expect(drawerShown()).toBe(true);
    root.classList.remove("drag-drawer");
    root.classList.add("drag-sheet"); // 설정 장을 끄는 것은 대화 목록과 상관없다
    expect(drawerShown()).toBe(false);
  });

  it("장을 열고 닫으면 값이 따라온다", async () => {
    root.classList.add("phone");
    const { result } = renderHook(() => useDrawerShown());
    expect(result.current).toBe(false);
    await act(async () => { root.setAttribute("data-drawer", ""); await Promise.resolve(); });
    expect(result.current).toBe(true);
    await act(async () => { root.removeAttribute("data-drawer"); await Promise.resolve(); });
    expect(result.current).toBe(false);
    await act(async () => { root.classList.add("drag-drawer"); await Promise.resolve(); });
    expect(result.current).toBe(true);
  });
});
