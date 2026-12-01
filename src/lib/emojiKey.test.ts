// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { emojiKey } from "./emojiKey";

const FIELDS = 'textarea, input:not([type="checkbox"])';
const key = (init: KeyboardEventInit) => new KeyboardEvent("keydown", { cancelable: true, ...init });

function page(html: string) {
  document.body.innerHTML = html;
}

afterEach(() => page(""));

describe("emojiKey", () => {
  it("글 쓰는 칸에 커서가 있으면 그 칸을 그대로 두고 띄운다", () => {
    page('<input id="title"><textarea class="composer__input"></textarea>');
    const title = document.getElementById("title")!;
    title.focus();
    const open = vi.fn();
    const e = key({ key: "e", metaKey: true });
    emojiKey(e, FIELDS, open);
    expect(document.activeElement).toBe(title);
    expect(open).toHaveBeenCalledOnce();
    expect(e.defaultPrevented).toBe(true);
  });

  it("contenteditable 칸도 그대로 둔다", () => {
    page('<div id="note" contenteditable="true" tabindex="0"></div><textarea class="composer__input"></textarea>');
    const note = document.getElementById("note")!;
    note.focus();
    emojiKey(key({ key: "e", metaKey: true }), FIELDS, vi.fn());
    expect(document.activeElement).toBe(note);
  });

  it("커서가 없으면 채팅 입력칸에 먼저 놓고 띄운다", () => {
    page('<input type="checkbox" id="box"><textarea class="composer__input"></textarea>');
    const composer = document.querySelector(".composer__input");
    for (const start of [null, document.getElementById("box")]) {
      (document.activeElement as HTMLElement | null)?.blur();
      start?.focus();
      const open = vi.fn(() => expect(document.activeElement).toBe(composer));
      emojiKey(key({ key: "E", metaKey: true }), FIELDS, open);
      expect(open).toHaveBeenCalledOnce();
    }
  });

  it("채팅 입력칸이 없는 창에서도 띄운다", () => {
    const open = vi.fn();
    emojiKey(key({ key: "e", metaKey: true }), FIELDS, open);
    expect(open).toHaveBeenCalledOnce();
  });

  it("⌘E 가 아니면 아무것도 안 한다", () => {
    page('<textarea class="composer__input"></textarea>');
    const open = vi.fn();
    for (const init of [{ key: "e" }, { key: "k", metaKey: true }, { key: "e", metaKey: true, shiftKey: true }, { key: "e", metaKey: true, ctrlKey: true }, { key: "e", metaKey: true, altKey: true }]) {
      const e = key(init);
      emojiKey(e, FIELDS, open);
      expect(e.defaultPrevented).toBe(false);
    }
    expect(open).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(document.body);
  });
});
