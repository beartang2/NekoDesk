// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { SessionMark, runningElsewhere } from "./SessionMark";
import appSource from "../../App.tsx?raw";
import listSource from "./SessionList.tsx?raw";

afterEach(cleanup);

describe("대화 목록의 '답하는 중' 표시", () => {
  it("답하는 중인 줄엔 점 세 개(답하는 중), 새 답만 있으면 점 하나, 둘 다 아니면 없다", () => {
    const running = render(<SessionMark running unread />).getByRole("img");
    expect(running.getAttribute("aria-label")).toBe("답하는 중");
    expect(running.getAttribute("title")).toBe("답하는 중");
    expect(running.className).toBe("typing-dots");
    expect(running.children).toHaveLength(3);
    expect(running.textContent).toBe("");
    cleanup();

    const unread = render(<SessionMark running={false} unread />).getByRole("img");
    expect(unread.getAttribute("aria-label")).toBe("새 답");
    cleanup();

    expect(render(<SessionMark running={false} unread={false} />).container.innerHTML).toBe("");
  });

  it("목록은 열린 대화 줄도 걸러 내지 않고, 폰 서랍 버튼엔 다른 대화 기준으로 붙인다", () => {
    expect(listSource).toContain("<SessionMark running={isRunning(s.id)} unread={!!s.unread} />");
    expect(appSource).toContain("busyElsewhere={IS_PHONE && runningElsewhere(sessions.map((s) => s.id), activeId, pool.isRunning)}");
  });

  it("폰 서랍 버튼: 열린 대화 말고 다른 대화가 답하는 중일 때만 붙는다", () => {
    const busy = (...ids: string[]) => (id: string) => ids.includes(id);
    const ids = ["a", "b", "c"];
    expect(runningElsewhere(ids, "a", busy("b"))).toBe(true);
    expect(runningElsewhere(ids, "a", busy("a", "c"))).toBe(true);
    expect(runningElsewhere(ids, "a", busy("a"))).toBe(false);
    expect(runningElsewhere(ids, "a", busy())).toBe(false);
  });
});
