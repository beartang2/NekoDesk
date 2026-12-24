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

  // 사용자 2026-12-15: 필요할 때만 움직이게 — 움직일 때마다 한 번씩 더 움직이는 느낌이었다
  it("대화를 열어 늦게 읽은 말·다시 읽어 id 가 바뀐 같은 말은 떠오르지 않고, 답이 흘러나오며 다시 그려져도 같은 말풍선 그대로다", { timeout: 60000 }, async () => {
    const { ChatMessages } = await import("./App");
    const cls = (sel: string) => document.querySelectorAll(sel).length;
    const { rerender } = render(<ChatMessages messages={[] as never} isRunning={false} />);
    rerender(<ChatMessages messages={talk(4) as never} isRunning={false} />); // DB 에서 늦게 읽었다
    expect([cls(".message"), cls(".message--fresh"), cls(".message--still")]).toEqual([4, 0, 0]);

    // 질문과 답 칸이 붙고, 토큰마다 답이 새 객체로 바뀐다: 떠오르는 건 처음 한 번 — 같은 요소·같은 클래스 그대로
    const ask = [...talk(4), { id: "q", role: "user", content: "질문", time: "" }, { id: "a", role: "assistant", content: "", time: "", isStreaming: true, steps: [] }];
    rerender(<ChatMessages messages={ask as never} isRunning />);
    const bubble = () => { const all = document.querySelectorAll(".message"); return all[all.length - 1]; };
    const first = bubble(), name = first.className;
    expect(name).toContain("message--fresh");
    const grow = (patch: object) => rerender(<ChatMessages messages={[...ask.slice(0, 5), { ...ask[5], ...patch }] as never} isRunning />);
    grow({ content: "답 한 줄" });
    grow({ content: "답 한 줄\n\n둘째 줄", steps: [{ id: "s", tool: "calc", status: "done", label: "계산" }] }); // 도구 단계가 붙는다
    grow({ content: "답 끝", images: ["data:image/png;base64,AAAA"], isStreaming: false });                        // 그림이 붙고 끝난다
    expect(bubble()).toBe(first);
    expect(bubble().className).toBe(name);
    expect(cls(".message--fresh")).toBe(2);

    // 다른 기기 동기화로 다시 읽으면 id 가 새로 매겨져 다 다시 그려진다 — 움직임 없이
    rerender(<ChatMessages messages={talk(6).map((m) => ({ ...m, id: `again-${m.id}` })) as never} isRunning={false} />);
    expect([cls(".message"), cls(".message--fresh"), cls(".message--still")]).toEqual([6, 0, 6]);
  });

  it("빈 대화의 첫 질문은 떠오르고, 이미 넘쳐 굴리는 목록에 붙은 말은 목록이 실어 올린다(제 힘으로는 안 떠오른다). 출렁임은 없다", { timeout: 60000 }, async () => {
    const { ChatMessages, arrive } = await import("./components/chat/ChatMessages");
    const m = (id: string, isStreaming = false) => ({ id, role: "user", content: id, time: "", isStreaming }) as never;
    expect([...arrive(new Set(), [m("q"), m("a", true)], false)]).toEqual([["q", "fresh"], ["a", "fresh"]]);
    expect([...arrive(new Set(), [m("x"), m("y")], false)]).toEqual([]);                    // 연 순간 읽은 것
    expect([...arrive(new Set(["x"]), [m("x"), m("y")], true)]).toEqual([["y", "carried"]]); // 미끄러지는 목록
    expect([...arrive(new Set(["x"]), [m("p"), m("q")], false)]).toEqual([["p", "still"], ["q", "still"]]);
    expect([...arrive(new Set(["x"]), [m("x")], false)]).toEqual([]);

    const { rerender } = render(<ChatMessages messages={talk(4) as never} isRunning={false} />);
    const list = document.querySelector(".chat-messages") as HTMLElement;
    Object.defineProperty(list, "clientHeight", { configurable: true, value: 1000 }); // 안 넘친다
    rerender(<ChatMessages messages={talk(5) as never} isRunning={false} />);
    expect(document.querySelectorAll(".message--carried")).toHaveLength(0);
    Object.defineProperty(list, "clientHeight", { configurable: true, value: 200 });  // 넘친다
    rerender(<ChatMessages messages={talk(6) as never} isRunning={false} />);
    expect([...document.querySelectorAll(".message--carried")].map((e) => e.textContent)).toEqual([expect.stringContaining("말 5")]);

    // @ts-expect-error node 타입은 앱 tsconfig 에 없다
    const css: string = (await import("node:fs")).readFileSync("src/App.css", "utf8");
    const rule = css.slice(css.indexOf(".message--fresh {"), css.indexOf("@keyframes msg-rise"));
    expect(rule).toMatch(/animation: msg-rise \d+ms var\(--ease-standard\)/); // 넘쳤다 돌아오는 --ease-chewy 가 아니다
    expect(css).toMatch(/\.message--still \{\s*animation: none;/);
  });
});
