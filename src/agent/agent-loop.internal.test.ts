import { describe, it, expect, vi, beforeEach } from "vitest";
import type { AgentTurn, LlmMessage, LoopEvent } from "./types";

/**
 * 안에서만 쓰는 도구(neko.self): 이벤트(채팅 도구 표시·네코 동작)엔 안 나온다(0.1.28). 끝 스텝(저장·대화 기록)엔 남는다 —
 * 빼니 다음 요청에서 그 결과로 쓴 답을 도구 없이 지어낸 말로 보고 매번 정정했다(0.1.36). 화면 목록은 AgentStepAccordion 이 거른다
 */

vi.mock("../api/tauri", () => ({
  todosApi: { list: vi.fn(async () => []), listDone: vi.fn(), add: vi.fn(), complete: vi.fn() },
  scheduleApi: { list: vi.fn(async () => []), add: vi.fn(), delete: vi.fn() },
  execHistoryApi: { save: vi.fn(async () => {}) },
  conversationApi: { save: vi.fn() },
  settingsApi: { get: vi.fn(async () => null), set: vi.fn(async () => {}) },
  fsApi: { check: vi.fn(async (path: string) => ({ kind: "allow" as const, path })) },
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => ({})) }));
vi.mock("../lib/events", () => ({ appEvents: { emit: vi.fn() }, requestWordchainFirstWord: vi.fn() }));
vi.mock("./file-store", () => ({ getFile: vi.fn(), getStoredFileNames: vi.fn(() => []) }));
vi.mock("../neko/selfState", () => ({ selfStateText: async () => "모습: 치즈\n지금: 캣휠 달리는 중" }));

const sub = vi.hoisted(() => vi.fn(async () => "조사 결과"));
vi.mock("./loop/subagent", () => ({ runSubagent: sub }));

let turns: AgentTurn[] = [];
let sent: LlmMessage[][] = [];
vi.mock("./llm-client", () => ({
  getModelContextLength: () => 32768,
  agentTurnStream: async function* (messages: LlmMessage[]) {
    sent.push(messages);
    yield { type: "turn" as const, turn: turns.shift() ?? { text: "끝", toolCalls: [] } };
  },
  chatStream: async function* () {
    yield { content: "", done: true };
  },
}));

beforeEach(() => {
  sent = [];
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
});

describe("neko.self", () => {
  it("이벤트 없이 돌고 결과는 다음 모델 호출에 — 끝 스텝엔 남는다. 같이 부른 다른 도구는 그대로 보인다", async () => {
    turns = [
      { text: "", toolCalls: [{ id: "s1", name: "neko.self", params: {} }, { id: "t1", name: "todo.list", params: {} }] },
      { text: "캣휠 타고 있었어", toolCalls: [] },
    ];
    const { runAgentLoop } = await import("./agent-loop");
    const events: LoopEvent[] = [];
    for await (const ev of runAgentLoop("너 뭐 해?", [])) events.push(ev);

    const tools = events.flatMap((e) => (e.type === "tool_start" ? [e.tool] : e.type === "step_done" || e.type === "step_error" ? [e.step.tool] : []));
    expect(tools).not.toContain("neko.self");
    expect(tools).toContain("todo.list");
    const done = events.find((e) => e.type === "done");
    expect(done?.type === "done" && done.steps.map((s) => s.tool)).toEqual(["neko.self", "todo.list"]);
    expect(done?.type === "done" && done.steps[0].summary).toContain("캣휠 달리는 중");
    expect(JSON.stringify(sent[1])).toContain("캣휠 달리는 중");
  });
});

/** 점검에서 나온 것(2026-12-25): 실패해도 답이 멈추지 않고, 조회는 앞의 바꾸기보다 먼저 읽지 않는다 */
describe("도구가 실패하거나 섞여 와도", () => {
  const run = async (q: string) => { const { runAgentLoop } = await import("./agent-loop"), out: LoopEvent[] = []; for await (const ev of runAgentLoop(q, [])) out.push(ev); return out; };

  it("맡긴 조사가 터지면 까닭을 모델에 돌려주고 답까지 간다", async () => {
    sub.mockRejectedValueOnce(new Error("요청이 너무 많아(429)"));
    turns = [{ text: "", toolCalls: [{ id: "d1", name: "agent.delegate", params: { task: "조사해줘" } }] }, { text: "지금은 조사를 못 했어", toolCalls: [] }];
    const events = await run("조사 맡겨줘"), err = events.find((e) => e.type === "step_error");
    expect(err?.type === "step_error" && err.step.summary).toContain("429"); expect(events[events.length - 1].type).toBe("done"); expect(JSON.stringify(sent[1])).toContain("429");
  });

  it("완료하고 목록 둘: 완료가 끝난 뒤에 목록을 읽는다", async () => {
    const { todosApi, scheduleApi } = await import("../api/tauri"), order: string[] = [];
    vi.mocked(todosApi.complete).mockImplementation(async () => { await new Promise((ok) => setTimeout(ok, 5)); order.push("완료"); return true; });
    vi.mocked(todosApi.list).mockImplementation(async () => { order.push("할 일"); return []; }); vi.mocked(scheduleApi.list).mockImplementation(async () => { order.push("일정"); return []; });
    turns = [{ text: "", toolCalls: [{ id: "a", name: "todo.complete", params: { id: 1 } }, { id: "b", name: "todo.list", params: {} }, { id: "c", name: "schedule.list", params: { range: "all" } }] }, { text: "됐어", toolCalls: [] }];
    await run("1번 완료하고 목록 보여줘"); const from = order.indexOf("완료"); expect(from).toBeGreaterThanOrEqual(0); expect(order.slice(from + 1)).toEqual(expect.arrayContaining(["할 일", "일정"]));
  });
});
