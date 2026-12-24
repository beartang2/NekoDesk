// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";

const platform = vi.hoisted(() => ({ IS_PHONE: false }));
vi.mock("../../lib/platform", () => platform);

import { AgentStepAccordion } from "./AgentStepAccordion";
import type { AgentStep } from "../../agent/types";

const step = (id: number, thought: string, o: Partial<AgentStep> = {}): AgentStep =>
  ({ id, thought, tool: "todo.list", params: {}, result: null, summary: "할 일 없음", status: "done", ...o });
const glyphs = (c: HTMLElement) => [...c.querySelectorAll(".step-glyph")] as HTMLElement[];
/** 지난 답 기록을 그리고 머리줄을 눌러 편다(지난 답은 머리줄만으로 그려진다) */
const renderPast = (steps: AgentStep[]) => {
  const r = render(<AgentStepAccordion isRunning={false} steps={steps} />);
  fireEvent.click(r.container.querySelector(".step-accordion__head--fold")!);
  return r;
};

beforeEach(() => {
  platform.IS_PHONE = false;
  // 실패 줄의 진행 막대 멈춤·흔들기(jsdom 에 없다)
  (globalThis as { DOMMatrix?: unknown }).DOMMatrix ??= class { a = 0; };
  Element.prototype.animate ??= (() => ({ cancel() {} })) as never;
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("도구 단계의 생각 줄", () => {
  it("감정 태그는 안 보인다(저장된 옛 단계도) — 태그뿐이면 줄을 안 그린다", () => {
    const { container } = renderPast([step(1, "할 일부터 볼게 [[PET_STATE:curious]]"), step(2, "[[PET_STATE:happy]]")]);
    const lines = [...container.querySelectorAll(".step-thought")].map((p) => p.textContent);
    expect(lines).toEqual(["할 일부터 볼게"]);
  });
});

// 폰 메모리(docs/neko-perf.md §5.5): 끝난 줄은 글리프 하나, 접힌 몸통은 DOM 에 없음, 지난 답은 머리줄만(맥도)
describe("도구 기록 줄 가볍게", () => {
  it("끝난 줄은 지금 상태 글리프 하나만 — 숨은 회전·X·굴리기 없음", () => {
    const { container } = renderPast([step(1, ""), step(2, "", { status: "error", errorMessage: "안 됨" })]);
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
    const { container } = renderPast([s]);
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


  // 맥도 폰처럼 접는다(사용자 결정 2026-12-11)
  it.each([["맥", false], ["폰", true]])("%s: 지난 답은 머리줄('도구 N개 사용 · 실패')만, 누르면 줄을 그리고 다시 누르면 접는다(접는 모습 뒤 줄이 빠진다)", (_, phone) => {
    vi.useFakeTimers();
    platform.IS_PHONE = phone;
    const { container } = render(<AgentStepAccordion isRunning={false} steps={[step(1, "생각"), step(2, "", { status: "error" })]} />);
    expect(container.querySelectorAll(".step-row")).toHaveLength(0);
    expect(container.querySelector(".step-thought")).toBeNull();
    const head = container.querySelector(".step-accordion__head--fold") as HTMLButtonElement;
    expect(head.textContent).toBe("도구 2개 사용 · 실패 1");
    expect(head.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(head);
    expect(container.querySelectorAll(".step-row")).toHaveLength(2);
    expect(head.getAttribute("aria-expanded")).toBe("true");

    expect(container.querySelector(".step-accordion__body--open")).not.toBeNull();

    fireEvent.click(head);
    expect(head.getAttribute("aria-expanded")).toBe("false");
    expect(container.querySelector(".step-accordion__body--open")).toBeNull();
    expect(container.querySelectorAll(".step-row")).toHaveLength(2); // 접는 모습 동안은 남는다
    act(() => vi.advanceTimersByTime(400));
    expect(container.querySelectorAll(".step-row")).toHaveLength(0);
  });

  it.each([["맥", false], ["폰", true]])("%s: 답하는 중인 답은 줄이 보이고, 끝나도 접히지 않는다 — 머리줄을 누르면 접힌다", (_, phone) => {
    vi.useFakeTimers();
    platform.IS_PHONE = phone;
    const { container, rerender } = render(<AgentStepAccordion isRunning steps={[step(1, "", { status: "running" })]} />);
    expect(container.querySelectorAll(".step-row")).toHaveLength(1);
    expect(container.querySelector(".step-accordion__title")!.textContent).toBe("도구 사용 중");
    // 답하는 중에도 같은 머리줄 단추 — 눌리지만 않는다(끝날 때 글자가 안 움직이게)
    const head = container.querySelector(".step-accordion__head--fold") as HTMLButtonElement;
    expect(head.disabled).toBe(true);
    rerender(<AgentStepAccordion isRunning={false} steps={[step(1, "")]} />);
    expect(container.querySelector(".step-accordion__head--fold")).toBe(head);
    expect(head.disabled).toBe(false);
    expect(container.querySelectorAll(".step-row")).toHaveLength(1);
    expect(head.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(head);
    act(() => vi.advanceTimersByTime(400));
    expect(container.querySelectorAll(".step-row")).toHaveLength(0);
    fireEvent.click(head);
    expect(container.querySelectorAll(".step-row")).toHaveLength(1);
  });

  it("목록을 접으면 그 안에서 펼친 줄도 접힌다 — 다시 펴도 줄은 접힌 채", () => {
    const { container } = render(<AgentStepAccordion isRunning={false} steps={[step(1, "", { result: "가" })]} />);
    const head = container.querySelector(".step-accordion__head--fold") as HTMLButtonElement;
    fireEvent.click(head);
    fireEvent.click(container.querySelector(".step-row")!);
    expect(container.querySelectorAll(".step-item--open")).toHaveLength(1);
    fireEvent.click(head);
    fireEvent.click(head);
    expect(container.querySelectorAll(".step-item--open")).toHaveLength(0);
  });
});

// 사용자 결정 2026-12-11: 대화 하나에서 펼친 것은 하나(여러 개 펼쳐도 한 번에 못 본다)
describe("한 번에 하나만 펼친다", () => {
  const open = (c: HTMLElement) => [...c.querySelectorAll(".step-item--open .step-row__label")].map((e) => e.textContent);
  /** 한 대화의 답 둘 — 둘째는 답하는 중에 그린 목록(펼친 채) */
  const two = (running = false) => render(
    <>
      <div data-answer="1"><AgentStepAccordion isRunning={false} steps={[step(1, "", { result: "가" }), step(2, "", { tool: "web.search", result: "나" })]} /></div>
      <div data-answer="2"><AgentStepAccordion isRunning steps={[step(1, "", { tool: "fs.read", result: "다", status: running ? "running" : "done" })]} /></div>
    </>,
  );
  const answer = (c: HTMLElement, n: number) => c.querySelector(`[data-answer="${n}"]`) as HTMLElement;
  /** 첫째 답(지난 답) 목록을 편다 */
  const unfoldFirst = (c: HTMLElement) => fireEvent.click(answer(c, 1).querySelector(".step-accordion__head--fold")!);

  it("둘째 줄을 펴면 첫째가 접히고, 다른 답의 줄을 펴도 접힌다 — 모두 펼치기 단추는 없다", () => {
    vi.useFakeTimers();
    const { container } = two();
    unfoldFirst(container);
    expect(container.querySelector(".step-accordion__toggle-all")).toBeNull();
    expect(container.textContent).not.toMatch(/모두/);
    const rows = () => [...container.querySelectorAll(".step-row")] as HTMLElement[];
    fireEvent.click(rows()[0]);
    expect(open(container)).toEqual(["할 일 확인"]);
    fireEvent.click(rows()[1]);
    expect(open(container)).toEqual(["웹 검색"]);
    fireEvent.click(rows()[2]); // 다른 답
    expect(open(container)).toEqual(["파일 읽기"]);
    // 접힌 몸통은 접는 모습 뒤 DOM 에서 빠진다(그대로)
    act(() => vi.advanceTimersByTime(400));
    expect([...container.querySelectorAll(".step-result")].map((e) => e.textContent)).toEqual(["다"]);
    fireEvent.click(rows()[2]);
    expect(open(container)).toEqual([]);
  });

  it("대화를 바꾸면(새로 그리면) 펼친 것이 없다", () => {
    const first = two();
    unfoldFirst(first.container);
    fireEvent.click(first.container.querySelector(".step-row")!);
    expect(open(first.container)).toHaveLength(1);
    first.unmount();
    const { container } = two();
    expect(open(container)).toEqual([]);
  });

  it("폰: 지난 답 머리줄 둘째를 펴면 첫째가 접힌다. 답하는 중인 답의 목록은 안 접힌다", () => {
    vi.useFakeTimers();
    platform.IS_PHONE = true;
    const { container } = render(
      <>
        <div data-answer="1"><AgentStepAccordion isRunning={false} steps={[step(1, "")]} /></div>
        <div data-answer="2"><AgentStepAccordion isRunning={false} steps={[step(1, ""), step(2, "")]} /></div>
        <div data-answer="3"><AgentStepAccordion isRunning steps={[step(1, "", { status: "running" })]} /></div>
      </>,
    );
    const rows = (n: number) => answer(container, n).querySelectorAll(".step-row").length;
    const head = (n: number) => answer(container, n).querySelector(".step-accordion__head--fold") as HTMLElement;
    expect([rows(1), rows(2), rows(3)]).toEqual([0, 0, 1]);
    fireEvent.click(head(1));
    expect([rows(1), rows(2), rows(3)]).toEqual([1, 0, 1]);
    fireEvent.click(head(2));
    act(() => vi.advanceTimersByTime(400)); // 첫째는 접는 모습 뒤 줄이 빠진다
    expect([rows(1), rows(2), rows(3)]).toEqual([0, 2, 1]);
    expect(head(1).getAttribute("aria-expanded")).toBe("false");
  });
});
