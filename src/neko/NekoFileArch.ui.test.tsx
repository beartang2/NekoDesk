// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { NekoFileArch, archOrigin, archSpots } from "./NekoFileArch";

/** 아치가 머리를 따라가고(transform 만), 닫을 땐 머리 속으로 들어간 뒤 알린다(사용자 2026-12-08). 엔진·Rust 없이 */
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

const items = [{ name: "a.txt", path: "/a", dir: false, icon: "data:," }, { name: "b", path: "/b", dir: true, icon: "data:," }];

describe("꺼내기 아치", () => {
  it("열린 동안 매 프레임 머리를 따라간다 — 상자 transform 과 머리까지의 차이(--fx·--fy)만 바꾼다", () => {
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => { frames.push(cb); return frames.length; });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
    let head = { x: 400, y: 500, r: 30 };
    const { container } = render(<NekoFileArch items={items} getHead={() => head} onClosed={() => {}} onDragOut={() => {}} />);
    const box = container.querySelector<HTMLElement>(".neko-arch")!;
    const at = (h: typeof head) => archOrigin(h, archSpots(2), { w: window.innerWidth, h: window.innerHeight });
    expect(box.style.transform).toBe(`translate(${at(head).x}px, ${at(head).y}px)`);
    head = { x: 520, y: 480, r: 30 };
    act(() => frames.splice(0).forEach((f) => f(0)));
    const o = at(head);
    expect(box.style.transform).toBe(`translate(${o.x}px, ${o.y}px)`);
    expect([box.style.getPropertyValue("--fx"), box.style.getPropertyValue("--fy")]).toEqual([`${head.x - o.x}px`, `${head.y - o.y}px`]);
    expect(box.style.left).toBe("");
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
