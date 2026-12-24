// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import settingsSource from "./SettingsModal.tsx?raw";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));

import { SyncedText, mergeLines } from "./SyncedText";
import { useSettingsStore } from "../../stores/settingsStore";

const DEFAULT = "기본1\n기본2";
const store = () => useSettingsStore.getState();

/** 설정의 네코 프로필처럼: 저장된 글(store)을 넘기고 저장은 store 로 */
function Field() {
  const stored = useSettingsStore((s) => s.systemPrompt);
  return <SyncedText stored={stored} fallback={DEFAULT} onSave={(v) => store().setSystemPrompt(v)} />;
}
function open(prompt: string | null) {
  act(() => store().setSystemPrompt(prompt));
  const { container, getByText } = render(<Field />);
  const box = container.querySelector("textarea")!;
  return { box, type: (v: string) => fireEvent.change(box, { target: { value: v } }), save: () => fireEvent.click(getByText("저장")) };
}
/** 유르미(neko.persona)나 다른 기기가 고친 것처럼, 창을 열어 둔 채 저장된 글을 바꾼다 */
const elsewhere = (prompt: string | null) => act(() => store().setSystemPrompt(prompt));

afterEach(() => { cleanup(); act(() => store().setSystemPrompt(null)); });

describe("설정의 네코·사용자 프로필 칸은 저장된 글을 따라간다(유르미가 고친 줄을 옛 글로 덮었다)", () => {
  it("손대지 않았으면 창을 열어 둔 채 바뀐 글이 바로 보이고, 저장해도 그 글 그대로다", () => {
    const f = open("말랑하게");
    elsewhere("말랑하게\n짧게 말한다");
    expect(f.box.value).toBe("말랑하게\n짧게 말한다");
    f.save();
    expect(store().systemPrompt).toBe("말랑하게\n짧게 말한다");
  });

  it("기본 프로필(null)이면 기본 글이 보이고, 유르미가 새 줄만 저장하면 칸도 그 줄이다 — 저장해도 기본 글로 덮지 않는다", () => {
    const f = open(null);
    expect(f.box.value).toBe(DEFAULT);
    elsewhere("새 줄");
    expect(f.box.value).toBe("새 줄");
    f.save();
    expect(store().systemPrompt).toBe("새 줄");
  });

  it("고치는 중이면 사용자 글을 덮지 않고, 저장할 때 그사이 더해진 줄을 얹는다", () => {
    const f = open("A\nB");
    f.type("A\nB 고침");
    elsewhere("A\nB\nC");
    expect(f.box.value).toBe("A\nB 고침");
    f.save();
    expect(store().systemPrompt).toBe("A\nB 고침\nC");
    expect(f.box.value).toBe("A\nB 고침\nC");
  });

  it("기본 글을 고치는 중에 유르미가 새 줄을 저장하면, 고친 기본 글에 그 줄이 붙는다", () => {
    const f = open(null);
    f.type("기본1\n기본2 고침");
    elsewhere("새 줄");
    f.save();
    expect(store().systemPrompt).toBe("기본1\n기본2 고침\n새 줄");
  });

  it("비우거나 기본 글 그대로 저장하면 기본(null), 초기화도 기본", () => {
    const f = open("A");
    f.type("  ");
    f.save();
    expect(store().systemPrompt).toBeNull();
    expect(f.box.value).toBe(DEFAULT);
    f.type(`${DEFAULT}\n`);
    f.save();
    expect(store().systemPrompt).toBeNull();
  });

  it("설정 창의 두 칸이 이 칸을 쓴다(창을 열 때 한 번만 읽지 않는다)", () => {
    expect(settingsSource).toContain("<SyncedText stored={systemPrompt} fallback={DEFAULT_CHAT_SYSTEM_PROMPT}");
    expect(settingsSource).toContain("<SyncedText stored={stored} fallback={DEFAULT_USER_PROFILE}");
    expect(settingsSource).toContain("const stored = useSettingsStore((s) => s.userProfile);");
    expect(settingsSource).not.toMatch(/localStorage\.getItem\((SYSTEM_PROMPT_KEY|USER_PROFILE_KEY)\)/);
  });
});

describe("mergeLines(고치기 시작할 때 글, 사용자 글, 지금 저장된 글)", () => {
  it("바뀐 게 없으면 사용자 글 그대로", () => {
    expect(mergeLines("A\nB", "A\nB2", "A\nB")).toBe("A\nB2");
  });
  it("저쪽이 고친 줄을 사용자가 그대로 두었으면 같은 자리에서 저쪽 줄로", () => {
    expect(mergeLines("A\nB\nC", "A2\nB\nC", "A\nY\nC")).toBe("A2\nY\nC");
  });
  it("같은 줄을 둘 다 고쳤으면 둘 다 남는다", () => {
    expect(mergeLines("A\nB", "A\nB2", "A\nY")).toBe("A\nB2\nY");
  });
  it("저쪽이 더한 줄은 끝에, 사용자가 이미 쓴 줄은 겹치지 않는다", () => {
    expect(mergeLines("A", "A\nC\n\n", "A\nC\nD")).toBe("A\nC\nD");
  });
});
