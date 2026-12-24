// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

/** 마당에 나가며 남기는 메모(사용자 결정 2026-12-14): 한 번 부르기, 재료는 기분과 하던 일뿐. 실제 모델은 안 부른다(목) */
const h = vi.hoisted(() => ({
  calls: [] as { messages: { role: string; content: string }[]; params: Record<string, unknown> }[],
  answer: { toolCalls: [] as { name: string; params: unknown }[], text: "" },
  doing: "창밖 새 구경",
}));
vi.mock("../llm-client", () => ({
  fetchCompletionMessage: async (messages: { role: string; content: string }[], params: Record<string, unknown>) => { h.calls.push({ messages, params }); return h.answer; },
}));
vi.mock("./neko-persona", () => ({ nekoPersona: () => "" }));
vi.mock("../../neko/feeling", () => ({ FEELING_TEXT: { content: "편안" }, nekoFeeling: () => "content" }));
vi.mock("../../neko/selfState", () => ({ lastDoing: () => h.doing }));
vi.mock("../../stores/settingsStore", () => ({ nekoNameOf: () => "콩", useSettingsStore: { getState: () => ({}) } }));
vi.mock("../../api/tauri", () => ({ settingsApi: {}, syncApi: {} }));

import { writeYardNote } from "./yard-note";

beforeEach(() => { h.calls = []; h.doing = "창밖 새 구경"; h.answer = { toolCalls: [], text: "" }; });

describe("마당 메모 쓰기", () => {
  it("한 번 부른다: 재료는 기분과 하던 일뿐, 종이 세 가지 중에서 고르게 — 생각 없이, 기한 안에", async () => {
    h.answer = { toolCalls: [{ name: "yard_note", params: { text: "금방 올게", paper: "letter" } }], text: "" };
    expect(await writeYardNote()).toEqual({ text: "금방 올게", paper: "letter" });
    expect(h.calls).toHaveLength(1);
    const { messages, params } = h.calls[0];
    expect(messages.map((m) => m.role)).toEqual(["system", "user"]);
    expect(messages[0].content).toContain("콩이야");
    expect(messages[1].content).toBe("기분: 편안\n하던 일: 창밖 새 구경");
    const tool = (params.tools as { function: { name: string; parameters: { properties: { paper: { enum: string[] } }; required: string[] } } }[])[0].function;
    expect(tool.name).toBe("yard_note");
    expect(tool.parameters.properties.paper.enum).toEqual(["postit", "lined", "letter"]);
    expect(tool.parameters.required).toEqual(["text", "paper"]);
    expect(params).toMatchObject({ thinking: false, kind: "yard-note" });
    expect(params.timeoutMs).toBeGreaterThan(0);
  });

  it("하던 일을 모르면 그 줄은 없다. 툴로 안 답했거나 글이 비면 null(부르는 쪽이 기본 메모)", async () => {
    h.doing = "";
    expect(await writeYardNote()).toBeNull();
    expect(h.calls[0].messages[1].content).toBe("기분: 편안");
    h.answer = { toolCalls: [{ name: "yard_note", params: { text: " ", paper: "postit" } }], text: "마당 간다" };
    expect(await writeYardNote()).toBeNull();
  });
});
