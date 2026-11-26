// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { buildHistory, parseMeta, serializeMeta, type ChatMessage } from "./useAgentLoop";
import { AgentContext } from "../agent/agent-context";
import { AgentStepAccordion } from "../components/AgentStepAccordion";
import type { AgentStep } from "../agent/types";

const step = (id: number, tool: string, summary: string): AgentStep =>
  ({ id, thought: "", tool, params: {}, result: summary, summary, status: "done" });

/**
 * 네코 안에서만 쓰는 도구(neko.self·neko.look)를 쓴 답: 다음 요청엔 그 호출·결과가 실리고, 화면 도구 목록엔 안 보인다(0.1.36 —
 * 기록에서 빠져 다음 요청마다 "그때 툴을 안 불렀다" 며 제 답을 정정했다)
 */
describe("안에서만 쓰는 도구의 기록", () => {
  it("저장·다시 열기 뒤 다음 요청의 지난 호출에 실린다", () => {
    const steps = [step(1, "neko.look", "있는 곳: 방\n놓인 선물: 2개"), step(2, "todo.list", "할 일 없음")];
    const meta = parseMeta(serializeMeta({ steps }));
    const messages: ChatMessage[] = [
      { id: "u1", role: "user", content: "방에 뭐 있어?", time: "" },
      { id: "a1", role: "assistant", content: "선물 두 개 있어", time: "", steps: meta.steps },
    ];
    const sent = new AgentContext(buildHistory(messages), "다음 질문", true, 128_000, true).toMessages();
    const calls = sent.flatMap((m) => m.tool_calls ?? []).map((c) => c.function.name);
    expect(calls).toEqual(["neko.look", "todo.list"]);
    expect(sent.some((m) => m.role === "tool" && String(m.content).includes("놓인 선물: 2개"))).toBe(true);
  });

  it("화면 도구 목록엔 안 보인다 — 그것뿐이면 목록이 없다", () => {
    const { container, rerender } = render(<AgentStepAccordion steps={[step(1, "neko.self", "지금: 낮잠"), step(2, "todo.list", "할 일 없음")]} isRunning={false} />);
    expect(container.textContent).toContain("도구 1개 사용");
    rerender(<AgentStepAccordion steps={[step(1, "neko.look", "있는 곳: 방")]} isRunning={false} />);
    expect(container.textContent).toBe("");
  });
});
