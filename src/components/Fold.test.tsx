// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { FOLD_MS, Fold, LEAVE_MS, Swap, useLeaving, useLinger } from "./Fold";

/** 움직임이 빠진 자리에 붙이는 조각들: 내용을 언제 빼는지(움직임 자체는 CSS) */
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });
const tick = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
const last = <T,>(a: T[]) => a[a.length - 1];

describe("useLinger · Fold", () => {
  it("켜질 땐 바로, 꺼지면 접는 시간 뒤에 꺼진다. 그 사이 다시 켜면 그대로 켜져 있다", () => {
    const seen: boolean[] = [];
    function T({ on }: { on: boolean }) { seen.push(useLinger(on)); return null; }
    const r = render(<T on={false} />);
    expect(last(seen)).toBe(false);
    r.rerender(<T on />);
    expect(last(seen)).toBe(true);
    r.rerender(<T on={false} />);
    expect(last(seen)).toBe(true);
    tick(FOLD_MS - 20);
    expect(last(seen)).toBe(true);
    r.rerender(<T on />);
    tick(FOLD_MS);
    expect(last(seen)).toBe(true); // 닫히다 다시 열렸다: 안 빠진다
    r.rerender(<T on={false} />);
    tick(FOLD_MS);
    expect(last(seen)).toBe(false);
  });

  it("Fold: 접힌 내용은 DOM 에 없다. 펼치면 바로 넣고, 접으면 다 접힌 뒤 뺀다. 처음부터 펼친 것은 그대로 있다", () => {
    const r = render(<Fold open={false}><p>안</p></Fold>);
    const fold = r.container.querySelector(".ui-fold")!;
    expect(r.queryByText("안")).toBeNull();
    r.rerender(<Fold open><p>안</p></Fold>);
    expect(fold.classList.contains("ui-fold--open")).toBe(true);
    expect(r.getByText("안")).toBeTruthy();
    r.rerender(<Fold open={false}><p>안</p></Fold>);
    expect(fold.classList.contains("ui-fold--open")).toBe(false);
    expect(r.getByText("안")).toBeTruthy(); // 접히는 동안
    tick(FOLD_MS);
    expect(r.queryByText("안")).toBeNull();
    cleanup();
    expect(render(<Fold open><p>처음</p></Fold>).getByText("처음")).toBeTruthy();
  });
});

describe("useLeaving", () => {
  it("값이 없어지면 잠깐 마지막 값을 돌려주고(나가는 중), 그 뒤 비운다. 그 사이 새 값이 오면 바로 그 값", () => {
    const seen: [string | null, boolean][] = [];
    function T({ v }: { v: string | null }) { seen.push(useLeaving(v)); return null; }
    const r = render(<T v={null} />);
    expect(last(seen)).toEqual([null, false]);
    r.rerender(<T v="가" />);
    expect(last(seen)).toEqual(["가", false]);
    r.rerender(<T v={null} />);
    expect(last(seen)).toEqual(["가", true]);
    tick(LEAVE_MS - 20);
    expect(last(seen)).toEqual(["가", true]);
    r.rerender(<T v="나" />);
    expect(last(seen)).toEqual(["나", false]);
    tick(LEAVE_MS * 2);
    expect(last(seen)).toEqual(["나", false]);
    r.rerender(<T v={null} />);
    tick(LEAVE_MS);
    expect(last(seen)).toEqual([null, false]);
  });
});

describe("Swap", () => {
  it("처음엔 움직임 없이, id 가 바뀌면 새 내용이 바로 들어오며 들어오는 움직임 클래스가 붙는다", () => {
    const r = render(<Swap id="a"><p>가</p></Swap>);
    expect(r.container.querySelector(".ui-swap__in")).toBeNull();
    r.rerender(<Swap id="b"><p>나</p></Swap>);
    expect(r.queryByText("가")).toBeNull();
    expect(r.container.querySelector(".ui-swap__in")!.textContent).toBe("나");
  });
});
