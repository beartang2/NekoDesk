// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { Profiler, useRef, type MutableRefObject } from "react";
import { render, act, fireEvent } from "@testing-library/react";
import { ScrollBottomButton } from "./ScrollBottomButton";
// @ts-expect-error node 타입은 앱 tsconfig 에 없다(vitest 는 node 에서 돈다). vitest 에선 css 를 ?raw 로 읽으면 빈 글자다
import { readFileSync } from "node:fs";

/** 목록(무거운 쪽) 옆에 버튼. 버튼 보이기는 bind 로 — 목록·부모는 다시 그리지 않아야 한다 */
function Chat({ onList, onBtn, out, onClick }: { onList: () => void; onBtn: () => void; out: { bind?: MutableRefObject<(s: boolean) => void> }; onClick: () => void }) {
  const bind = useRef<(s: boolean) => void>(() => {});
  out.bind = bind;
  return (<>
    <Profiler id="list" onRender={onList}><div className="chat-messages" /></Profiler>
    <Profiler id="btn" onRender={onBtn}><ScrollBottomButton bind={bind} onClick={onClick} /></Profiler>
  </>);
}

describe("맨 아래로 버튼(사용자: 버튼이 뜰 때 스크롤이 살짝 버벅인다)", () => {
  it("보이고 숨는 건 버튼만 다시 그린다 — 목록은 그대로, 같은 값을 스크롤마다 알려도 다시 그리지 않는다", () => {
    const onList = vi.fn(), onBtn = vi.fn(), onClick = vi.fn(), out: { bind?: MutableRefObject<(s: boolean) => void> } = {};
    const { container } = render(<Chat onList={onList} onBtn={onBtn} out={out} onClick={onClick} />);
    const list0 = onList.mock.calls.length, btn0 = onBtn.mock.calls.length;
    act(() => out.bind!.current(true));
    const btn = container.querySelector(".chat-scroll-btn")!;
    expect(btn).not.toBeNull();
    expect(btn.hasAttribute("data-leaving")).toBe(false);
    const btn1 = onBtn.mock.calls.length;
    for (let i = 0; i < 30; i++) act(() => out.bind!.current(true)); // 스크롤마다 같은 값
    expect(onBtn.mock.calls.length).toBe(btn1);
    fireEvent.click(btn);
    expect(onClick).toHaveBeenCalledTimes(1);
    act(() => out.bind!.current(false));
    expect(container.querySelector(".chat-scroll-btn")!.hasAttribute("data-leaving")).toBe(true); // 퇴장 애니메이션 동안 붙어 있다
    // jsdom 엔 AnimationEvent 가 없어 React 가 접두 붙은 이름으로 듣는다 — 둘 다 보낸다
    act(() => { for (const t of ["animationend", "webkitAnimationEnd"]) container.querySelector(".chat-scroll-btn")?.dispatchEvent(new Event(t, { bubbles: true })); });
    expect(container.querySelector(".chat-scroll-btn")).toBeNull();
    expect(onList.mock.calls.length).toBe(list0); // 목록은 한 번도 다시 그리지 않았다
    expect(onBtn.mock.calls.length).toBeGreaterThan(btn0);
  });
});

describe("맨 아래로 버튼은 목록 자리를 차지하지 않는다(사용자: 버튼이 나타났다 사라질 때 텍스트가 움직인다)", () => {
  it("채팅 칸 자식에게 relative 를 주는 규칙에 지지 않고 absolute 로 목록 위에 뜬다 — 맥·폰", () => {
    // App.css 에서 채팅 칸·목록·버튼 규칙만 jsdom 에 넣는다(나머지 최신 문법은 jsdom 이 못 읽는다). jsdom 은 구체성을 따진다
    const css: string = readFileSync("src/App.css", "utf8");
    const rules = (css.replace(/\/\*[\s\S]*?\*\//g, "").match(/(^|\n)[^@{}\n][^{}]*\{[^{}]*\}/g) ?? [])
      .filter((r) => /chat-area|chat-scroll-btn|chat-messages/.test(r.split("{")[0]));
    const style = document.createElement("style");
    style.textContent = rules.join("\n");
    document.head.append(style);
    const area = document.createElement("div");
    area.className = "chat-area";
    const list = document.createElement("div");
    list.className = "chat-messages";
    const btn = document.createElement("button");
    btn.className = "chat-scroll-btn";
    area.append(list, btn);
    document.body.append(area);
    try {
      for (const phone of [false, true]) {
        document.documentElement.classList.toggle("phone", phone);
        expect(getComputedStyle(btn).position).toBe("absolute");
        expect(getComputedStyle(btn).zIndex).toBe("2"); // 목록(1) 위
        expect(getComputedStyle(list).zIndex).toBe("1");
      }
    } finally {
      document.documentElement.classList.remove("phone");
      area.remove();
      style.remove();
    }
  });
});
