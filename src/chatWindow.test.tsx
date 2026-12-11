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
