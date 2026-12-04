// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { AgentStepAccordion } from "./AgentStepAccordion";
import type { AgentStep } from "../agent/types";

const step = (id: number, thought: string): AgentStep => ({ id, thought, tool: "todo.list", params: {}, result: null, summary: "할 일 없음", status: "done" });

describe("도구 단계의 생각 줄", () => {
  it("감정 태그는 안 보인다(저장된 옛 단계도) — 태그뿐이면 줄을 안 그린다", () => {
    const { container } = render(
      <AgentStepAccordion isRunning={false} steps={[step(1, "할 일부터 볼게 [[PET_STATE:curious]]"), step(2, "[[PET_STATE:happy]]")]} />,
    );
    const lines = [...container.querySelectorAll(".step-thought")].map((p) => p.textContent);
    expect(lines).toEqual(["할 일부터 볼게"]);
  });
});
