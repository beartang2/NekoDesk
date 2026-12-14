// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";

/** 대화 창이 한 번에 그리는 말풍선 수: 폰 30(메모리 — docs/neko-perf.md §5.5), 맥 60. 위로 올리면 앞을 붙이고 보던 자리는 그대로 */
const platform = vi.hoisted(() => ({ IS_PHONE: true }));
vi.mock("./lib/platform", () => platform);
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}), emit: vi.fn(async () => {}), emitTo: vi.fn(async () => {}) }));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({ label: "main", onFocusChanged: async () => () => {} }) }));

let reachTop: (() => void) | null = null;
const top = new WeakMap<Element, number>();
beforeAll(() => {
  // 맨 위 표지가 보이면 앞을 붙인다 — 그 순간을 시험이 부른다
  globalThis.IntersectionObserver = class {
    constructor(private cb: IntersectionObserverCallback) {}
    observe() { reachTop = () => this.cb([{ isIntersecting: true } as IntersectionObserverEntry], this as never); }
    disconnect() {}
  } as never;
  Element.prototype.scrollIntoView = () => {};
  // 말풍선 하나가 100px 인 셈
  Object.defineProperty(HTMLElement.prototype, "scrollHeight", { configurable: true, get() { return this.querySelectorAll(".message").length * 100; } });
  Object.defineProperty(HTMLElement.prototype, "scrollTop", { configurable: true, get() { return top.get(this) ?? 0; }, set(v: number) { top.set(this, v); } });
});
afterEach(cleanup);

const talk = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `m${i}`, role: i % 2 ? "assistant" : "user", content: `말 ${i}`, time: "" }) as const);
const shown = () => [...document.querySelectorAll(".chat-messages > .message")].map((e) => e.textContent);

describe("대화 창 크기", () => {
  it("폰: 끝에서 30개만 그리고, 위로 올리면 30개씩 앞을 붙이며 보던 자리를 지킨다", { timeout: 60000 }, async () => {
    const { ChatMessages } = await import("./App");
    render(<ChatMessages messages={talk(100) as never} isRunning={false} />);
    expect(shown()).toHaveLength(30);
    expect(shown()[0]).toContain("말 70");

    const list = document.querySelector(".chat-messages")!;
    list.scrollTop = 50;
    act(() => reachTop!());
    expect(shown()).toHaveLength(60);
    expect(shown()[0]).toContain("말 40");
    expect(list.scrollTop).toBe(50 + 3000); // 붙인 30개 높이만큼 내려 보던 말풍선이 제자리
  });

  it("맥: 60개 그대로", { timeout: 60000 }, async () => {
    vi.resetModules();
    platform.IS_PHONE = false;
    const { ChatMessages } = await import("./App");
    render(<ChatMessages messages={talk(100) as never} isRunning={false} />);
    expect(shown()).toHaveLength(60);
  });
});

// 사용자 2026-12-14: 말풍선이 올라가는 것도 부드럽고 쫀득하게
describe("새 말풍선", () => {
  it("대화를 연 뒤 붙은 말만 떠오르는 움직임(message--fresh) — 연 순간 있던 말·위로 올려 붙인 앞 말은 아니다", { timeout: 60000 }, async () => {
    const { ChatMessages } = await import("./App");
    const { rerender } = render(<ChatMessages messages={talk(4) as never} isRunning={false} />);
    const fresh = () => [...document.querySelectorAll(".message--fresh")].map((e) => e.textContent);
    expect(fresh()).toEqual([]);
    rerender(<ChatMessages messages={talk(6) as never} isRunning={false} />);
    expect(fresh()).toHaveLength(2);
    expect(fresh()[0]).toContain("말 4");
    expect(document.querySelector(".message--fresh.message--user")).not.toBeNull();
  });

  it("따라가는 중에 새 말이 붙으면 한 번에 뛰지 않고 여러 프레임에 걸쳐 바닥으로 미끄러진다", { timeout: 60000 }, async () => {
    const frames: FrameRequestCallback[] = [];
    const raf = vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb) => (frames.push(cb), frames.length));
    const { ChatMessages } = await import("./App");
    const { rerender } = render(<ChatMessages messages={talk(4) as never} isRunning={false} />);
    const list = document.querySelector(".chat-messages") as HTMLElement;
    Object.defineProperty(list, "clientHeight", { configurable: true, value: 200 });
    list.scrollTop = 200; // 바닥(4개 × 100 - 200)
    rerender(<ChatMessages messages={talk(6) as never} isRunning={false} />);
    expect(list.scrollTop).toBe(200); // 바로 뛰지 않는다
    let t = performance.now(), seen: number[] = [];
    for (let i = 0; i < 60 && frames.length; i++) { t += 16; frames.shift()!(t); seen.push(list.scrollTop); }
    expect(seen[0]).toBeGreaterThan(200);
    expect(seen[0]).toBeLessThan(400);
    expect(seen[seen.length - 1]).toBeGreaterThanOrEqual(399); // 결국 바닥(6개 × 100 - 200)
    raf.mockRestore();
  });
});

