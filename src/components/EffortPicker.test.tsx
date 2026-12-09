// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

/** 입력창의 생각 깊이: Claude 프로필일 때만 아이콘, 누르면 점 다섯. 안 골랐으면 모델 기본값 점, 고르면 이 기기에 기억한다 */
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));

import { EffortPicker } from "./EffortPicker";
import { useEffort } from "../lib/effort";
import { useSettingsStore } from "../stores/settingsStore";

const dots = () => screen.getAllByRole("radio");
const checked = () => dots().find((d) => d.getAttribute("aria-checked") === "true")?.getAttribute("aria-label");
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
    useSettingsStore.getState().setLlmUrl("claude://claude-haiku-5-5");
    const { rerender } = render(<EffortPicker />);
    fireEvent.click(screen.getByRole("button", { name: "생각 깊이" }));
    expect(dots().map((d) => d.getAttribute("aria-label"))).toEqual(["low", "medium", "high", "xhigh", "max"]);
    expect([checked(), lit()]).toEqual(["medium", 2]);
    expect(localStorage.getItem("nekodesk_effort")).toBeNull();
    useSettingsStore.getState().setLlmUrl("claude://claude-sonnet-5-5");
    rerender(<EffortPicker />);
    expect([checked(), lit()]).toEqual(["high", 3]);
    fireEvent.click(screen.getByRole("radio", { name: "max" }));
    expect([checked(), lit()]).toEqual(["max", 5]);
    expect(localStorage.getItem("nekodesk_effort")).toBe("max");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("radiogroup")).toBeNull();
    expect(screen.getByRole("button", { name: "생각 깊이" }).getAttribute("title")).toBe("생각 깊이 · max");
  });
});
