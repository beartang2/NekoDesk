// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";

const platform = vi.hoisted(() => ({ IS_PHONE: false }));
vi.mock("../lib/platform", () => platform);

import { AgentStepAccordion } from "./AgentStepAccordion";
import type { AgentStep } from "../agent/types";

const step = (id: number, thought: string, o: Partial<AgentStep> = {}): AgentStep =>
  ({ id, thought, tool: "todo.list", params: {}, result: null, summary: "할 일 없음", status: "done", ...o });
const glyphs = (c: HTMLElement) => [...c.querySelectorAll(".step-glyph")] as HTMLElement[];

beforeEach(() => {
  platform.IS_PHONE = false;
  // 실패 줄의 진행 막대 멈춤·흔들기(jsdom 에 없다)
  (globalThis as { DOMMatrix?: unknown }).DOMMatrix ??= class { a = 0; };
  Element.prototype.animate ??= (() => ({ cancel() {} })) as never;
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("도구 단계의 생각 줄", () => {
  it("감정 태그는 안 보인다(저장된 옛 단계도) — 태그뿐이면 줄을 안 그린다", () => {
    const { container } = render(
      <AgentStepAccordion isRunning={false} steps={[step(1, "할 일부터 볼게 [[PET_STATE:curious]]"), step(2, "[[PET_STATE:happy]]")]} />,
    );
    const lines = [...container.querySelectorAll(".step-thought")].map((p) => p.textContent);
    expect(lines).toEqual(["할 일부터 볼게"]);
  });
});

// 폰 메모리(docs/neko-perf.md §5.5): 끝난 줄은 글리프 하나, 접힌 몸통은 DOM 에 없음, 폰 지난 답은 머리줄만
describe("도구 기록 줄 가볍게", () => {
  it("끝난 줄은 지금 상태 글리프 하나만 — 숨은 회전·X·굴리기 없음", () => {
    const { container } = render(<AgentStepAccordion isRunning={false} steps={[step(1, ""), step(2, "", { status: "error", errorMessage: "안 됨" })]} />);
    const g = glyphs(container);
    expect(g.map((e) => e.className)).toEqual(["step-glyph step-glyph--done", "step-glyph step-glyph--error"]);
    expect(container.querySelector(".step-spinner")).toBeNull();
    expect(g.every((e) => !e.hasAttribute("data-roll"))).toBe(true);
  });

  it("실행 중엔 회전 하나, 끝나는 순간 회전이 굴러 나가고 체크가 굴러 들어온 뒤 체크 하나만 남는다", () => {
    vi.useFakeTimers();
    const run = [step(1, "", { status: "running" })];
    const { container, rerender } = render(<AgentStepAccordion isRunning steps={run} />);
    expect(glyphs(container)).toHaveLength(1);
    expect(container.querySelector(".step-spinner")).not.toBeNull();

    rerender(<AgentStepAccordion isRunning steps={[step(1, "", { status: "done" })]} />);
    const [out, inn] = glyphs(container);
    expect(out.dataset.state).toBe("out");
    expect(out.querySelector(".step-spinner")).not.toBeNull();
    expect(inn.dataset.state).toBe("in");
    expect(inn.dataset.roll).toBeTruthy();
    expect(inn.classList.contains("step-glyph--done")).toBe(true);

    act(() => vi.advanceTimersByTime(300));
    expect(glyphs(container)).toHaveLength(1);
    expect(container.querySelector(".step-spinner")).toBeNull();
    expect(glyphs(container)[0].hasAttribute("data-roll")).toBe(false);
  });

  it("접힌 단계 몸통(파라미터·결과)은 DOM 에 없고, 펼치면 들어오고, 다 접힌 뒤 빠진다", () => {
    vi.useFakeTimers();
    const s = step(1, "", { tool: "web.search", params: { query: "날씨", limit: 3 }, result: "아주 긴 결과 ".repeat(50) });
    const { container } = render(<AgentStepAccordion isRunning={false} steps={[s]} />);
    const inner = container.querySelector(".step-body__inner")!;
    expect(inner.childElementCount).toBe(0);

    fireEvent.click(container.querySelector(".step-row")!);
    expect(container.querySelector(".step-body--open")).not.toBeNull();
    expect(inner.querySelector(".step-result")!.textContent).toContain("아주 긴 결과");
    expect(inner.querySelector(".step-params")).not.toBeNull();

    fireEvent.click(container.querySelector(".step-row")!);
    expect(container.querySelector(".step-body--open")).toBeNull();
    expect(inner.querySelector(".step-result")).not.toBeNull(); // 접는 모습 동안은 남는다
    act(() => vi.advanceTimersByTime(400));
    expect(inner.childElementCount).toBe(0);
  });

  it("모두 펼치기도 몸통을 그때 넣는다", () => {
    const { container } = render(<AgentStepAccordion isRunning={false} steps={[step(1, "", { result: "가" }), step(2, "", { result: "나" })]} />);
    expect(container.querySelectorAll(".step-result")).toHaveLength(0);
    fireEvent.click(container.querySelector(".step-accordion__toggle-all")!);
    expect(container.querySelectorAll(".step-result")).toHaveLength(2);
  });

  it("맥: 지난 답도 지금처럼 줄이 다 보인다", () => {
    const { container } = render(<AgentStepAccordion isRunning={false} steps={[step(1, ""), step(2, "")]} />);
    expect(container.querySelectorAll(".step-row")).toHaveLength(2);
    expect(container.querySelector(".step-accordion__head--fold")).toBeNull();
  });

  it("폰: 지난 답은 머리줄('도구 N개 사용 · 실패')만, 누르면 줄을 그린다", () => {
    platform.IS_PHONE = true;
    const { container } = render(<AgentStepAccordion isRunning={false} steps={[step(1, "생각"), step(2, "", { status: "error" })]} />);
    expect(container.querySelectorAll(".step-row")).toHaveLength(0);
    expect(container.querySelector(".step-thought")).toBeNull();
    expect(container.querySelector(".step-accordion__toggle-all")).toBeNull();
    const head = container.querySelector(".step-accordion__head--fold") as HTMLButtonElement;
    expect(head.textContent).toBe("도구 2개 사용 · 실패 1");
    expect(head.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(head);
    expect(container.querySelectorAll(".step-row")).toHaveLength(2);
    expect(container.querySelector(".step-accordion__toggle-all")).not.toBeNull();
    expect(container.querySelector(".step-accordion__head--fold")).toBeNull();
  });

  it("폰: 지금 답하는 중인 답은 지금처럼 줄이 보이고, 끝나도 접히지 않는다", () => {
    platform.IS_PHONE = true;
    const { container, rerender } = render(<AgentStepAccordion isRunning steps={[step(1, "", { status: "running" })]} />);
    expect(container.querySelectorAll(".step-row")).toHaveLength(1);
    expect(container.querySelector(".step-accordion__title")!.textContent).toBe("도구 사용 중");
    rerender(<AgentStepAccordion isRunning={false} steps={[step(1, "")]} />);
    expect(container.querySelectorAll(".step-row")).toHaveLength(1);
    expect(container.querySelector(".step-accordion__head--fold")).toBeNull();
  });
});
