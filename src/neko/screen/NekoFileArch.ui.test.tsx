// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { NekoFileArch, archLayout } from "./NekoFileArch";

/** 아치가 머리를 따라가고(transform 만), 닫을 땐 머리 속으로 들어간 뒤 알린다(사용자 2026-12-08). 엔진·Rust 없이 */
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

const items = [{ name: "a.txt", path: "/a", dir: false, icon: "data:," }, { name: "b", path: "/b", dir: true, icon: "data:," }];

describe("꺼내기 아치", () => {
  /** 프레임을 손으로 돌린다(시각 ms 를 넘겨 스프링이 그만큼 움직인다) */
  function frameClock() {
    const frames: FrameRequestCallback[] = [];
    let t = 0;
    vi.spyOn(performance, "now").mockImplementation(() => t);
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => { frames.push(cb); return frames.length; });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
    return (n = 1) => { for (let k = 0; k < n; k++) { t += 16; act(() => frames.splice(0).forEach((f) => f(t))); } };
  }
  const view = () => ({ w: window.innerWidth, h: window.innerHeight });
  const cellAt = (el: HTMLElement) => ({ x: parseFloat(el.style.getPropertyValue("--x")), y: parseFloat(el.style.getPropertyValue("--y")) });

  it("열린 동안 매 프레임 머리를 따라간다 — 상자는 머리 가운데(transform), 칸은 archLayout 자리(--x·--y)", () => {
    const tick = frameClock();
    let head = { x: 400, y: 500, r: 30 };
    const { container } = render(<NekoFileArch items={items} getHead={() => head} onClosed={() => {}} onDragOut={() => {}} />);
    const box = container.querySelector<HTMLElement>(".neko-arch")!, cells = [...container.querySelectorAll<HTMLElement>("[data-neko-arch-hit]")];
    expect(box.style.transform).toBe("translate(400px, 500px)");
    expect(cells.map(cellAt)).toEqual(archLayout(head, 2, view())); // 첫 그림부터 제자리
    head = { x: 520, y: 480, r: 30 };
    tick();
    expect(box.style.transform).toBe("translate(520px, 480px)");
    expect(cells.map(cellAt)).toEqual(archLayout(head, 2, view())); // 가운데에선 모양이 그대로라 칸은 안 움직인다
    expect(box.style.left).toBe("");
  });

  it("벽에 다가가면 칸이 스프링처럼 서서히 새 자리로 접히고, 멀어지면 다시 펴진다", () => {
    const tick = frameClock();
    let head = { x: 500, y: 500, r: 30 };
    const { container } = render(<NekoFileArch items={items} getHead={() => head} onClosed={() => {}} onDragOut={() => {}} />);
    const cell = container.querySelectorAll<HTMLElement>("[data-neko-arch-hit]")[0];
    const from = cellAt(cell);
    head = { x: 40, y: 500, r: 30 };
    const to = archLayout(head, 2, view())[0];
    expect(to.x).toBeGreaterThan(from.x + 40); // 왼벽: 왼쪽 칸이 오른쪽으로 밀린다
    tick();
    const first = cellAt(cell);
    expect(first.x).toBeGreaterThan(from.x);
    expect(first.x).toBeLessThan(to.x); // 한 번에 안 튄다
    tick(60);
    expect(cellAt(cell)).toEqual(to);
    head = { x: 500, y: 500, r: 30 };
    tick(60);
    expect(cellAt(cell)).toEqual(from);
  });

  it("다 펼친 뒤엔 칸 전환을 끄고(settled — 스프링만), 닫으면 푼다", () => {
    vi.useFakeTimers();
    const el = (closing: boolean) => <NekoFileArch items={items} getHead={() => ({ x: 400, y: 500, r: 30 })} closing={closing} onClosed={() => {}} onDragOut={() => {}} />;
    const { container, rerender } = render(el(false));
    act(() => { vi.advanceTimersByTime(50); });
    act(() => { vi.advanceTimersByTime(800); });
    expect(container.querySelector(".neko-arch")!.className).toBe("neko-arch neko-arch--open neko-arch--settled");
    rerender(el(true));
    expect(container.querySelector(".neko-arch")!.className).toBe("neko-arch neko-arch--closing");
  });

  it("닫으면 머리 속으로 드는 꼴(closing)이 되고 끝나면 onClosed — 그새 다시 열면 안 치운다", () => {
    vi.useFakeTimers();
    const closed = vi.fn();
    const el = (closing: boolean) => <NekoFileArch items={items} getHead={() => ({ x: 400, y: 500, r: 30 })} closing={closing} onClosed={closed} onDragOut={() => {}} />;
    const { container, rerender } = render(el(false));
    rerender(el(true));
    expect(container.querySelector(".neko-arch")!.className).toBe("neko-arch neko-arch--closing");
    act(() => { vi.advanceTimersByTime(300); });
    rerender(el(false));
    act(() => { vi.advanceTimersByTime(1000); });
    expect(closed).not.toHaveBeenCalled();
    rerender(el(true));
    act(() => { vi.advanceTimersByTime(520); });
    expect(closed).toHaveBeenCalledTimes(1);
  });
});
