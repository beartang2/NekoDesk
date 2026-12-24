// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentStep, AgentTurn, LlmMessage, LoopEvent } from "./types";
import { useSettingsStore } from "../stores/settingsStore";

/** 네코가 제 모습을 그릴 때 보는 그림(neko.self portrait): 그림을 볼 수 있는 Claude 에게만, 그 도구 결과 안에, 한 대화에 한 번 */
vi.mock("../api/tauri", () => ({
  execHistoryApi: { save: vi.fn(async () => {}) }, conversationApi: { save: vi.fn() },
  settingsApi: { get: vi.fn(async () => null), set: vi.fn(async () => {}) },
  fsApi: { check: vi.fn(async (path: string) => ({ kind: "allow" as const, path })) },
}));
vi.mock("../lib/events", () => ({ appEvents: { emit: vi.fn() }, requestWordchainFirstWord: vi.fn() }));
vi.mock("./file-store", () => ({ getFile: vi.fn(), getStoredFileNames: vi.fn(() => []) }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => ({})) }));
const h = vi.hoisted(() => ({ image: "data:image/png;base64,A", raster: (u: string): string | null => u }));
vi.mock("../lib/image/image", () => ({ rasterizeForLlm: async (u: string) => h.raster(u) }));
vi.mock("../neko/selfState", () => ({ selfStateText: async () => "모습: 글\n지금: 쉬는 중" }));
vi.mock("../neko/selfPortrait", () => ({ selfPortrait: async () => ({ text: "네 모습 그림 1장. 색값: 몸 #111111", look: "모습: 글로 쓴 모습", page_images: [h.image] }) }));

let turns: AgentTurn[] = [], sent: LlmMessage[][] = [];
vi.mock("./llm-client", () => ({
  getModelContextLength: () => 64_000,
  agentContextPrefix: () => "",
  agentTurnStream: async function* (messages: LlmMessage[]) {
    sent.push(structuredClone(messages));
    yield { type: "turn" as const, turn: turns.shift() ?? { text: "끝", toolCalls: [] } };
  },
  chatStream: async function* () { yield { content: "", done: true }; },
}));
const self = (id: string, params: Record<string, unknown> = { portrait: true }): AgentTurn => ({ text: "", toolCalls: [{ id, name: "neko.self", params }] });
const images = (m: LlmMessage[]) => m.flatMap((x) => (Array.isArray(x.content) ? x.content.flatMap((p) => (p.type === "image_url" ? [`${x.role}:${p.image_url.url.slice(-1)}`] : [])) : []));
const results = (m: LlmMessage[]) => m.filter((x) => x.role === "tool").map((x) => (typeof x.content === "string" ? x.content : x.content.map((p) => (p.type === "text" ? p.text : "")).join("")));

async function run(history: LlmMessage[] = []): Promise<AgentStep[]> {
  const { runAgentLoop } = await import("./agent-loop");
  let steps: AgentStep[] = [];
  for await (const ev of runAgentLoop("해줘", history) as AsyncIterable<LoopEvent>) if (ev.type === "done") steps = ev.steps;
  return steps;
}
beforeEach(() => {
  sent = []; h.image = "data:image/png;base64,A"; h.raster = (u) => u;
  useSettingsStore.setState({ llmUrl: "claude://claude-haiku-5-5" });
});

describe("neko.self portrait", () => {
  it("그림이 그 도구 결과 안에 한 장 실리고 상태 글은 안 온다. 부르지 않으면 그림이 없다", async () => {
    turns = [self("a"), self("b", {})];
    await run();
    expect(images(sent[0])).toEqual([]);
    expect(images(sent[1])).toEqual(["tool:A"]);
    expect(results(sent[1])[0]).toContain("색값: 몸 #111111");
    expect(results(sent[1])[0]).not.toContain("지금: 쉬는 중");
    expect(images(sent[2])).toEqual(["tool:A"]); // 상태만 본 것(b)엔 안 붙는다
    expect(results(sent[2])[1]).toContain("지금: 쉬는 중");
  });

  it("같은 대화에서 다시 불러도 또 싣지 않는다(다음 요청에서도). 외형이 바뀌었으면 새 그림을 싣는다", async () => {
    turns = [self("a"), self("b")];
    const steps = await run();
    expect(images(sent[2])).toEqual(["tool:A"]);
    expect(results(sent[2])[1]).toContain("[같은 그림이 앞에 있다]");
    const history: LlmMessage[] = [{ role: "user", content: "그려 줘" }, { role: "assistant", content: "그렸어", ran: { text: "그렸어", calls: steps.slice(0, 1).map((s) => ({ call: { id: "p", name: s.tool, params: s.params ?? {} }, step: s })) } }];
    sent = []; turns = [self("c")];
    await run(history);
    expect(images(sent[1])).toEqual(["tool:A"]);
    sent = []; turns = [self("d")]; h.image = "data:image/png;base64,B";
    await run(history);
    expect(images(sent[1])).toEqual(["tool:A", "tool:B"]);
  });

  it("그림을 못 실으면 글로 쓴 모습으로 떨어진다", async () => {
    h.raster = () => null;
    turns = [self("a")];
    await run();
    expect(images(sent[1])).toEqual([]);
    expect(results(sent[1])[0]).toContain("모습: 글로 쓴 모습");
  });

  it("작은 모델은 도구 설명이 그대로고, portrait 를 넣어 불러도 글만 온다", async () => {
    const { getTool } = await import("./tool-registry");
    expect(Object.keys(getTool("neko.self").params.properties)).toEqual(["portrait"]);
    useSettingsStore.setState({ llmUrl: "http://localhost:8080" });
    expect(Object.keys(getTool("neko.self").params.properties)).toEqual([]);
    expect(await getTool("neko.self").execute({ portrait: true })).toBe("모습: 글\n지금: 쉬는 중");
  });
});
