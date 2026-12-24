// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";

/** 빠른 질문 창의 화면 캡처에도 사진 첨부 안내가 한 번 뜬다(lib/photoNotice — 채팅 입력칸과 같은 글, 같은 '봤다') */
const h = vi.hoisted(() => ({ reopen: null as null | ((e: { payload: unknown }) => void) }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async (cmd: string) => (cmd === "quick_capture" ? "data:image/png;base64,AAAA" : null)) }));
vi.mock("@tauri-apps/api/event", () => ({
  listen: (_event: string, cb: (e: { payload: unknown }) => void) => { h.reopen = cb; return Promise.resolve(() => {}); },
  emitTo: vi.fn(async () => {}),
}));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({ hide: vi.fn(async () => {}) }) }));
vi.mock("../../lib/window-theme", () => ({ syncWindowTheme: () => {}, followWindowTheme: () => () => {} }));
vi.mock("../../neko/look/NekoPortrait", () => ({ NekoPortrait: () => null }));
vi.mock("../../lib/image/image", () => ({ resizeImageForLlm: vi.fn(async () => "data:image/jpeg;base64,SHOT") }));

import { QuickAsk } from "./QuickAsk";

const NOTE = "사진과 문서는 Claude 서버로 가. 민감한 정보는 가리고 보내.";
const note = (c: HTMLElement) => c.querySelector(".quick__note")?.textContent ?? null;
const captureShot = async (c: HTMLElement) => {
  fireEvent.click(c.querySelector(".quick__capture")!);
  await waitFor(() => expect(c.querySelector(".quick__thumb")).not.toBeNull());
};

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async () => ({ blob: async () => new Blob(["x"]) })));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("빠른 질문 창의 사진 첨부 안내", () => {
  it("Claude 프로필에서 화면을 처음 캡처하면 한 줄이 뜨고, 캡처를 빼면 사라진다. 다음에는 안 뜬다", async () => {
    localStorage.setItem("nekodesk_llm_url", "claude://claude-sonnet-5-5");
    const { container } = render(<QuickAsk />);
    expect(note(container)).toBeNull();
    await captureShot(container);
    expect(note(container)).toBe(NOTE);
    expect(container.querySelector(".quick__keys")).toBeNull(); // 그 한 번은 단축키 글 자리에 보인다(줄이 늘지 않는다)
    fireEvent.click(container.querySelector(".quick__chip--on")!); // 캡처 빼기
    expect(note(container)).toBeNull();
    expect(container.querySelector(".quick__keys")).not.toBeNull();

    act(() => h.reopen!({ payload: { selection: null, clipboard: null, app: null } })); // 창을 다시 연다
    await captureShot(container);
    expect(note(container)).toBeNull();
  });

  it("기기 안에서 도는 모델이면 안 뜬다", async () => {
    localStorage.setItem("nekodesk_llm_url", "http://127.0.0.1:8803");
    const { container } = render(<QuickAsk />);
    await captureShot(container);
    expect(note(container)).toBeNull();
    expect(localStorage.getItem("nekodesk_photo_notice_seen")).toBeNull();
  });
});
