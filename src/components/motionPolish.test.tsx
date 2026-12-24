// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useRef, useState } from "react";

/**
 * 움직임 다듬기(사용자 2026-12-14 — 빠진 애니메이션·어색한 움직임): 사라지는 것은 나가는 모습 동안 붙들었다가 빼고,
 * 열고 닫는 것은 높이째 움직인다. 붙드는 시간(FOLD_MS·LEAVE_MS)이 지나면 DOM 에서 빠지는지(폰 메모리) 본다
 */
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));

import { CompactSummaryBar } from "./chat/ChatBanners";
import { CommandPalette } from "./CommandPalette";
import { showPhoneViewer, PhoneViewer } from "./viewer/PhoneViewer";
import { Collapse, FoldSlot, smoothToggle, useRowsTween } from "./ui";

beforeEach(() => vi.useFakeTimers());
afterEach(() => { cleanup(); vi.useRealTimers(); });
const after = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

describe("붙들었다 빼기", () => {
  it("요약 패널: 접으면 높이째 닫히는 동안 남았다가 빠진다", () => {
    const { rerender } = render(<CompactSummaryBar summary="지난 이야기" expanded onToggle={() => {}} />);
    expect(screen.getByText("지난 이야기")).toBeTruthy();
    rerender(<CompactSummaryBar summary="지난 이야기" expanded={false} onToggle={() => {}} />);
    expect(screen.getByText("지난 이야기").closest(".ui-fold")?.classList.contains("ui-fold--open")).toBe(false);
    after(400);
    expect(screen.queryByText("지난 이야기")).toBeNull();
  });

  it("띠·입력창 칸(FoldSlot): 값이 없어져도 닫히는 동안 마지막 값을 그리고, 그 뒤 빠진다", () => {
    const { rerender } = render(<FoldSlot value={"연결 실패" as string | null}>{(m) => <p>{m}</p>}</FoldSlot>);
    expect(screen.getByText("연결 실패").closest(".ui-fold")?.classList.contains("ui-fold--open")).toBe(true);
    rerender(<FoldSlot value={null as string | null}>{(m) => <p>{m}</p>}</FoldSlot>);
    expect(screen.getByText("연결 실패").closest(".ui-fold")?.classList.contains("ui-fold--open")).toBe(false);
    after(400);
    expect(screen.queryByText("연결 실패")).toBeNull();
  });

  it("명령 팔레트: 닫으면 옅어지는 동안(--out, 누르기 안 받음) 남았다가 빠진다", () => {
    Element.prototype.scrollIntoView ??= () => {}; // jsdom 에 없다
    const { rerender } = render(<CommandPalette open onClose={() => {}} commands={[]} />);
    rerender(<CommandPalette open={false} onClose={() => {}} commands={[]} />);
    expect(document.querySelector(".cmdk__overlay--out")).toBeTruthy();
    after(200);
    expect(document.querySelector(".cmdk__overlay")).toBeNull();
  });

  it("폰 크게 보기: 닫기를 누르면 내려가며 옅어진 뒤 빠진다", () => {
    render(<PhoneViewer />);
    act(() => showPhoneViewer({ name: "메모.txt", text: "안녕" } as never));
    fireEvent.click(screen.getByRole("button", { name: "닫기" }));
    expect(screen.getByRole("dialog", { name: "메모.txt" }).classList.contains("phone-viewer--out")).toBe(true);
    after(250);
    expect(screen.queryByRole("dialog", { name: "메모.txt" })).toBeNull();
  });
});

describe("높이째 잇기", () => {
  /** jsdom 에는 높이·animate 가 없다: 펼친 줄은 40, 아니면 20 으로 재고 animate 를 받아 둔다 */
  let calls: { el: HTMLElement; frames: Keyframe[] }[];
  beforeEach(() => {
    calls = [];
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", { configurable: true, get() { return this.dataset.open ? 40 : 20; } });
    HTMLElement.prototype.animate = function (this: HTMLElement, frames: Keyframe[]) {
      calls.push({ el: this, frames });
      return { cancel() {}, onfinish: null } as unknown as Animation;
    } as never;
    Element.prototype.getAnimations = () => [];
  });
  afterEach(() => {
    delete (HTMLElement.prototype as { offsetHeight?: unknown }).offsetHeight;
    delete (HTMLElement.prototype as { animate?: unknown }).animate;
  });

  it("목록 줄(useRowsTween): 펼친 줄이 바뀌면 높이가 바뀐 줄만 바뀌기 전 높이에서 잇는다", () => {
    function Rows() {
      const [open, setOpen] = useState<string | null>(null);
      const ref = useRef<HTMLDivElement>(null);
      useRowsTween(ref, open);
      return (
        <div ref={ref}>
          {["a", "b"].map((id) => <button key={id} data-tween={id} data-open={open === id ? "1" : undefined} onClick={() => setOpen(id)}>{id}</button>)}
        </div>
      );
    }
    render(<Rows />);
    fireEvent.click(screen.getByRole("button", { name: "a" }));
    expect(calls.map((c) => [c.el.textContent, c.frames[0].height, c.frames[1].height])).toEqual([["a", "20px", "40px"]]);
    fireEvent.click(screen.getByRole("button", { name: "b" }));
    expect(calls.slice(1).map((c) => [c.el.textContent, c.frames[0].height, c.frames[1].height])).toEqual([["a", "40px", "20px"], ["b", "20px", "40px"]]);
  });

  it("<details>(smoothToggle): 열 때 바로 열고 높이를 늘리고, 닫을 때는 다 접힌 뒤 open 을 끈다", () => {
    let finish: (() => void) | null = null;
    HTMLElement.prototype.animate = function () {
      const a = { cancel() {}, set onfinish(f: () => void) { finish = f; } };
      return a as unknown as Animation;
    } as never;
    render(<details><summary onClick={smoothToggle}>비밀</summary><p>속</p></details>);
    const d = document.querySelector("details")!;
    fireEvent.click(screen.getByText("비밀"));
    expect(d.open).toBe(true);
    fireEvent.click(screen.getByText("비밀"));
    expect(d.open).toBe(true); // 접히는 중
    act(() => finish!());
    expect(d.open).toBe(false);
  });

  it("Collapse 가 열린 채 내용이 바뀌면(swap) 새 내용이 옅게 들어온다", () => {
    const { rerender } = render(<Collapse open swap="p1"><span>첫 프로필</span></Collapse>);
    rerender(<Collapse open swap="p2"><span>둘째 프로필</span></Collapse>);
    expect(screen.getByText("둘째 프로필").closest(".ui-collapse__inner")?.classList.contains("ui-collapse__inner--swap")).toBe(true);
    expect(screen.queryByText("첫 프로필")).toBeNull();
  });
});
