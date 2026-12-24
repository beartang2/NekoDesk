import { expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ turn: { text: "", toolCalls: [] as unknown[], cut: false } }));
vi.mock("../llm-client", () => ({ fetchCompletionMessage: async () => h.turn }));
vi.mock("./llm-transport", () => ({ claudeJson: async () => null }));
vi.mock("../../stores/settingsStore", () => ({ isClaudeActive: () => false }));

import { askJson } from "./ask-json";

const SCHEMA = { type: "object", properties: { learned: { type: "array" } }, required: ["learned"] };
const ask = (text: string, toolCalls: unknown[] = [], cut = false) => { h.turn = { text, toolCalls, cut }; return askJson("s", "t", SCHEMA); };

it("툴 인자를 받고, 툴 대신 본문에 쓴 JSON 도 받는다. 꼴이 안 맞거나 잘린 것은 null", async () => {
  expect(await ask("", [{ id: "a", name: "answer", params: { learned: ["가"] } }])).toEqual({ learned: ["가"] });
  expect(await ask("", [{ id: "a", name: "answer", params: {} }], true)).toBeNull(); // 한도에서 잘린 인자
  expect(await ask('{"learned":["나"]}')).toEqual({ learned: ["나"] });
  expect(await ask('```json\n{"learned":["다"]}\n```')).toEqual({ learned: ["다"] });
  for (const bad of ["", "모르겠어", '{"topic":"x"}', '{"learned":["라"', "[1]"]) expect(await ask(bad)).toBeNull();
});
