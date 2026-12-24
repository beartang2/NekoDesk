// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";

const h = vi.hoisted(() => ({
  emits: [] as { payload: unknown; done: () => void }[],
  hide: vi.fn(async () => {}),
  reopen: null as null | ((e: { payload: unknown }) => void),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));
vi.mock("@tauri-apps/api/event", () => ({
  listen: (_event: string, cb: (e: { payload: unknown }) => void) => { h.reopen = cb; return Promise.resolve(() => {}); },
  // 캡처가 실리면 보내기가 길다 — 끝내기 전까지 붙잡아 둔다
  emitTo: (_to: string, _event: string, payload: unknown) => new Promise<void>((done) => h.emits.push({ payload, done: () => done() })),
}));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({ hide: h.hide }) }));
vi.mock("../../lib/window-theme", () => ({ syncWindowTheme: () => {}, followWindowTheme: () => () => {} }));
vi.mock("../../neko/look/NekoPortrait", () => ({ NekoPortrait: () => null }));

import { QuickAsk } from "./QuickAsk";

afterEach(() => { cleanup(); h.emits.length = 0; h.hide.mockClear(); });

describe("빠른 질문 창은 한 번 보내면 한 번만 간다(사용자: 한 번 보냈는데 ⚡ 대화 3개)", () => {
  it("보내는 동안 엔터를 꾹 누르거나 버튼을 같이 눌러도 한 번, 창이 다시 열리면 또 보낼 수 있다", async () => {
    const { container } = render(<QuickAsk />);
    const input = container.querySelector(".quick__input")!;
    fireEvent.change(input, { target: { value: "이거 뭐야" } });
    for (let i = 0; i < 3; i++) fireEvent.keyDown(input, { key: "Enter" }); // 꾹 누름(반복 입력)
    fireEvent.click(container.querySelector(".quick__send")!);
    expect(h.emits).toHaveLength(1);
    expect((h.emits[0].payload as { text: string }).text).toBe("이거 뭐야");

    await act(async () => h.emits[0].done());
    expect(h.hide).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(input, { key: "Enter" }); // 숨는 사이 들어온 엔터
    expect(h.emits).toHaveLength(1);

    act(() => h.reopen!({ payload: { selection: null, clipboard: null, app: null } })); // ⌃⇧N 으로 다시 연다
    fireEvent.change(input, { target: { value: "다음 질문" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(h.emits).toHaveLength(2);
  });
});
