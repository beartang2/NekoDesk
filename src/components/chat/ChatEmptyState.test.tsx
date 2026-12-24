// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import appSource from "../../App.tsx?raw";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));
vi.mock("../../neko/look/NekoPortrait", () => ({ NekoPortrait: () => null }));

import { ChatEmptyState } from "./ChatEmptyState";
import { useSettingsStore } from "../../stores/settingsStore";

const NEWS = "뉴스 기사 하나 써 줘";
const ready = { llmUrl: "claude://claude-sonnet-5-5", newsToken: true, newsSite: "https://example.com" };
const chips = (c: HTMLElement) => [...c.querySelectorAll(".empty-state__chip-label")].map((b) => b.textContent);

afterEach(cleanup);

describe("빈 대화 화면의 뉴스 버블(docs/neko-news.md §7)", () => {
  it("뉴스를 쓸 수 없으면 네 개, 쓸 수 있으면 기존 네 개 뒤에 다섯 번째로 붙고 누르면 그 말이 간다", () => {
    useSettingsStore.setState({ ...ready, newsToken: false });
    const onPick = vi.fn();
    const { container, getByText } = render(<ChatEmptyState onPick={onPick} />);
    const four = chips(container);
    expect(four).toHaveLength(4);
    expect(four).not.toContain(NEWS);

    act(() => useSettingsStore.setState(ready));
    expect(chips(container)).toEqual([...four, NEWS]);
    fireEvent.click(getByText(NEWS));
    expect(onPick).toHaveBeenCalledWith(NEWS);
  });

  it("입력창에는 뉴스 버튼이 없다", () => {
    expect(appSource).not.toContain(NEWS);
    expect(appSource).not.toContain("newsReadyOf");
  });
});
