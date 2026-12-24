// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

/** 입력창의 생각 깊이: Claude 프로필일 때만 아이콘(옆에 글자 없음), 누르면 이름 붙은 점 다섯. 안 골랐으면 모델 기본값 점, 고르면 이 기기에 기억한다 */
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));

import { EffortPicker } from "./EffortPicker";
import { useEffort } from "../../lib/effort";
import { useSettingsStore } from "../../stores/settingsStore";

const dots = () => screen.getAllByRole("radio");
const checked = () => dots().find((d) => d.getAttribute("aria-checked") === "true")?.textContent;
const lit = () => dots().filter((d) => d.classList.contains("effort__dot--on")).length;

beforeEach(() => {
  localStorage.clear();
  useEffort.setState({ effort: null });
});
afterEach(cleanup);

describe("생각 깊이", () => {
  it("로컬 모델이면 안 보인다", () => {
    useSettingsStore.getState().setLlmUrl("http://localhost:8080");
    render(<EffortPicker />);
    expect(screen.queryByRole("button", { name: "생각 깊이" })).toBeNull();
  });

  it("안 골랐으면 그 모델의 기본값 점(Haiku·Opus medium, Sonnet high), 고르면 기억하고 그 점까지 찬다", () => {
    vi.useFakeTimers();
    useSettingsStore.getState().setLlmUrl("claude://claude-haiku-5-5");
    const { rerender } = render(<EffortPicker />);
    fireEvent.click(screen.getByRole("button", { name: "생각 깊이" }));
    // 점마다 밑에 단계 이름이 글자로 있다(사용자 2026-12-09)
    expect(dots().map((d) => d.textContent)).toEqual(["low", "medium", "high", "xhigh", "max"]);
    expect([checked(), lit()]).toEqual(["medium", 2]);
    expect(localStorage.getItem("nekodesk_effort")).toBeNull();
    useSettingsStore.getState().setLlmUrl("claude://claude-sonnet-5-5");
    rerender(<EffortPicker />);
    expect([checked(), lit()]).toEqual(["high", 3]);
    fireEvent.click(screen.getByRole("radio", { name: "max" }));
    expect([checked(), lit()]).toEqual(["max", 5]);
    expect(localStorage.getItem("nekodesk_effort")).toBe("max");
    fireEvent.keyDown(document, { key: "Escape" });
    // 닫히면 옅어지는 동안(LEAVE_MS) 그려 두고 누르기는 안 받다가 빠진다
    expect(screen.getByRole("radiogroup").classList.contains("effort--out")).toBe(true);
    act(() => { vi.advanceTimersByTime(200); });
    expect(screen.queryByRole("radiogroup")).toBeNull();
    const icon = screen.getByRole("button", { name: "생각 깊이" });
    expect(icon.getAttribute("title")).toBe("생각 깊이 · max");
    expect(icon.textContent).toBe("");
    vi.useRealTimers();
  });

  it("좁은 화면에서 넓은 칸이 왼쪽으로 넘치면 화면 안으로 당긴다", () => {
    useSettingsStore.getState().setLlmUrl("claude://claude-haiku-5-5");
    const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains("composer__auto")) return { top: 600, right: 225 } as DOMRect;
      const right = parseFloat(this.style.right);
      return { left: window.innerWidth - right - 264 } as DOMRect; // 칸 폭 264
    });
    Object.defineProperty(window, "innerWidth", { value: 320, configurable: true });
    render(<EffortPicker />);
    fireEvent.click(screen.getByRole("button", { name: "생각 깊이" }));
    expect(screen.getByRole("radiogroup").style.right).toBe("48px"); // 320 - 8 - 264
    rect.mockRestore();
  });
});
