// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { PlanChecklist } from "./PlanChecklist";

describe("계획 체크리스트", () => {
  it("여러 줄 단계도 끝나면 표시가 붙고, 글은 줄마다 그을 인라인 글자 하나에 담긴다", () => {
    const long = "아주 긴 단계 설명이라 좁은 폰 화면에서는 여러 줄로 접혀 보이는 글";
    const { container } = render(
      <PlanChecklist open steps={[{ text: long, status: "done" }, { text: "남은 단계", status: "pending" }]} />,
    );
    const items = container.querySelectorAll(".plan-checklist__item");
    expect(items[0].classList.contains("plan-checklist__item--done")).toBe(true);
    expect(items[1].classList.contains("plan-checklist__item--done")).toBe(false);
    const line = items[0].querySelector(".plan-checklist__text > .plan-checklist__line");
    expect(line?.tagName).toBe("SPAN");
    expect(line?.textContent).toBe(long);
    // 덩어리 위에 얹던 막대는 없다(여러 줄이면 가운데 한 줄만 생겼다)
    expect(container.querySelector(".plan-checklist__rule")).toBeNull();
    expect(container.querySelector(".plan-checklist__header")?.textContent).toContain("1/2");
  });
});
