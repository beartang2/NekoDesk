// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import type { AgentTurn, LlmMessage, LoopEvent } from "./types";
import { useSettingsStore } from "../stores/settingsStore";
import { CACHE } from "./llm/claude-messages";

/**
 * Claude 프로필의 루프는 Claude Code 처럼 돈다: 모델이 툴 없이 답할 때까지 이어 가고,
 * 툴 오류는 그대로 돌려준다. 힌트·잠금·실패 횟수로 끊기·반복 끊기는 작은 로컬 모델용이다.
 * 끝없이 돌면 사용자가 멈춘다 — 상한은 턴 100 하나뿐이다.
 */

vi.mock("../api/tauri", () => ({
  todosApi: { list: vi.fn(async () => { throw new Error("DB 잠김"); }) },
  execHistoryApi: { save: vi.fn(async () => {}) },
  conversationApi: { save: vi.fn() },
  settingsApi: { get: vi.fn(async () => null), set: vi.fn(async () => {}) },
  fsApi: { check: vi.fn(async (path: string) => ({ kind: "allow" as const, path })) },
}));
vi.mock("../lib/events", () => ({ appEvents: { emit: vi.fn() }, requestWordchainFirstWord: vi.fn() }));
vi.mock("./file-store", () => ({ getFile: vi.fn(), getStoredFileNames: vi.fn(() => []) }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => ({})) }));

let nextTurn: (i: number) => AgentTurn = () => ({ text: "끝", toolCalls: [] });
let turnIndex = 0;
let sent: LlmMessage[][] = [];
let given: unknown[] = [];
vi.mock("./llm-client", () => ({
  getModelContextLength: () => 64_000,
  agentContextPrefix: () => "[현재 날짜/시각: 고정]\n\n",
  agentTurnStream: async function* (messages: LlmMessage[], _input?: string, _seq?: number, memories?: string | null) {
    sent.push(messages);
    given.push(memories);
    yield { type: "turn" as const, turn: nextTurn(turnIndex++) };
  },
  chatStream: async function* () {
    yield { content: "상한에 걸려 정리했어", done: true };
  },
}));

async function run(history: LlmMessage[] = []): Promise<LoopEvent[]> {
  const { runAgentLoop } = await import("./agent-loop");
  const events: LoopEvent[] = [];
  for await (const ev of runAgentLoop("해줘", history)) events.push(ev);
  return events;
}

const call = (i: number, name: string, params: Record<string, unknown> = {}): AgentTurn => ({
  text: "",
  toolCalls: [{ id: `c${i}`, name, params }],
});

beforeEach(() => {
  turnIndex = 0;
  sent = [];
  given = [];
  useSettingsStore.setState({ llmUrl: "claude://claude-haiku-5-5", modelParams: null });
});

describe("Claude 프로필 루프", () => {
  it("같은 오류가 여러 번 나도 끊지 않고, 오류는 힌트 없이 그대로 돌려준다", async () => {
    nextTurn = (i) => (i < 6 ? call(i, "todo.list") : { text: "할 일 DB 가 잠겨 있어서 못 봤어", toolCalls: [] });

    const events = await run();
    const errors = events.filter((e) => e.type === "step_error");
    expect(errors).toHaveLength(6);
    for (const e of errors) {
      expect(e.type === "step_error" && e.step.summary).not.toMatch(/자동 힌트|반복 실패|잠겼어/);
    }
    expect(events.find((e) => e.type === "done")).toMatchObject({ answer: "할 일 DB 가 잠겨 있어서 못 봤어" });
  });

  it("같은 스킬을 또 읽으면 이미 읽었다고만 알리고, 모델이 끝낼 때까지 이어 간다", async () => {
    nextTurn = (i) => (i < 4 ? call(i, "skill.read", { name: "AppleScript/Music" }) : { text: "다 읽었어", toolCalls: [] });

    const events = await run();
    const reads = events.filter((e) => e.type === "step_done" && e.step.tool === "skill.read");
    expect(reads).toHaveLength(4);
    expect(events.find((e) => e.type === "done")).toMatchObject({ answer: "다 읽었어" });
  });

  it("매 턴 보내는 메시지는 앞쪽이 그대로다 — 시각은 현재 질문에 한 번만, 계획은 덧붙이기만", async () => {
    const history: LlmMessage[] = Array.from({ length: 60 }, (_, i) => ({
      role: i % 2 ? "assistant" : "user",
      content: `지난 대화 ${i} ${"내용".repeat(200)}`,
    }));
    nextTurn = (i) =>
      i === 0 ? call(i, "plan.set", { steps: ["보기", "고치기"] })
      : i < 5 ? call(i, "skill.read", { name: `스킬 ${i}` })
      : { text: "끝", toolCalls: [] };

    // 캐시를 고친 꼴(CACHE.on)과 꺼진 꼴(0.1.49 와 같음)을 둘 다 본다
    const shipped = CACHE.on;
    CACHE.on = false;
    await run([]);
    expect(sent[0][sent[0].length - 1]).toMatchObject({ role: "user", content: "[현재 날짜/시각: 고정]\n\n해줘" });
    turnIndex = 0;
    sent = [];
    CACHE.on = true;
    await run(history).finally(() => { CACHE.on = shipped; });
    expect(sent).toHaveLength(6);
    for (let i = 1; i < sent.length; i++) {
      expect(sent[i].slice(0, sent[i - 1].length)).toEqual(sent[i - 1]);
    }
    const prefixed = sent[5].filter((m) => String(typeof m.content === "string" ? m.content : JSON.stringify(m.content)).includes("[현재 날짜/시각"));
    expect(prefixed).toHaveLength(1);
    // 질문 조각이 먼저(끝에 캐시 지점 표시), 요청마다 바뀌는 재료는 그 뒤에 따로 — 질문 조각이 다음 질문의 대화 기록과 글자가 같다
    expect(prefixed[0]).toMatchObject({ role: "user", content: [{ type: "text", text: "해줘", cachePoint: true }, { type: "text", text: "\n\n[현재 날짜/시각: 고정]" }] });
    expect(sent[5].some((m) => m.role === "tool" && String(m.content).includes("[계획]"))).toBe(true);
  });

  it("턴 100 에서 멈춘다", async () => {
    nextTurn = (i) => call(i, "skill.read", { name: `없는 스킬 ${i}` });

    const events = await run();
    expect(turnIndex).toBe(100);
    expect(events.find((e) => e.type === "done")).toMatchObject({ answer: "상한에 걸려 정리했어" });
  });
});

describe("큰 로컬 모델 루프(isBigModel)", () => {
  const local = (modelParams: number | null) => useSettingsStore.setState({ llmUrl: "http://localhost:8080", modelParams });
  const asText = (m: LlmMessage) => (typeof m.content === "string" ? m.content : JSON.stringify(m.content));

  it("시각·기억은 질문에 한 번만 붙고 호출마다 다시 안 붙는다. 캐시 표시는 없다", async () => {
    local(35e9);
    nextTurn = (i) => (i < 4 ? call(i, "skill.read", { name: `스킬 ${i}` }) : { text: "끝", toolCalls: [] });
    await run();
    expect(sent.length).toBeGreaterThan(1);
    for (const m of sent) expect(m.filter((x) => asText(x).includes("[현재 날짜/시각"))).toHaveLength(1);
    expect(given.every((x) => x === null)).toBe(true);
    expect(JSON.stringify(sent)).not.toContain("cachePoint"); // Anthropic 캐시 표시는 Claude 만
  });

  it("이번 요청의 도구 결과는 오래돼도 전문이고 보낸 앞쪽이 그대로다. 작은 모델은 세 턴 지나면 줄인다", async () => {
    const { todosApi } = await import("../api/tauri");
    const todos = Array.from({ length: 30 }, (_, i) => ({ id: i, content: `할 일 ${i} ${"내용".repeat(8)}`, completed: false, created_at: "2026-11-05 00:00:00" }));
    for (const n of [35e9, 4e9]) {
      turnIndex = 0; sent = [];
      local(n);
      vi.mocked(todosApi.list).mockResolvedValue(todos as never);
      nextTurn = (i) => (i < 6 ? call(i, "todo.list") : { text: "끝", toolCalls: [] });
      await run().finally(() => vi.mocked(todosApi.list).mockImplementation(async () => { throw new Error("DB 잠김"); }));
      expect(sent).toHaveLength(7);
      const first = asText(sent[6].find((m) => m.role === "tool")!);
      const stable = sent.slice(1).every((m, i) => JSON.stringify(m.slice(0, sent[i].length)) === JSON.stringify(sent[i]));
      expect([first.includes("할 일 15"), stable]).toEqual(n === 35e9 ? [true, true] : [false, false]);
    }
  });

  it("길이 한도에서 잘린 호출은 실행도 확인도 안 하고 잘렸다고 돌려준다. 앞의 온전한 호출은 실행한다. 답이 잘리면 알림이 붙는다", async () => {
    const { todosApi } = await import("../api/tauri");
    vi.mocked(todosApi.list).mockResolvedValueOnce([] as never);
    local(35e9);
    nextTurn = (i) => (i === 0
      ? { text: "", cut: true, toolCalls: [{ id: "a", name: "todo.list", params: {} }, { id: "b", name: "code.exec", params: {} }] }
      : { text: "여기까지 그", toolCalls: [], cut: true });
    const events = await run();
    expect(events.some((e) => e.type === "confirm_needed")).toBe(false);
    expect(events.filter((e) => e.type === "step_done").map((e) => e.type === "step_done" && e.step.tool)).toEqual(["todo.list"]);
    const result = sent[1].find((m) => m.role === "tool" && m.tool_call_id === "b");
    expect(asText(result!)).toContain("길이 한도에서 잘려");
    expect(events.find((e) => e.type === "done")).toMatchObject({ answer: "여기까지 그", notice: "길이 한도에 닿아 여기서 잘렸어" });
  });

  it("안전장치는 큰 로컬 모델에도 남는다: 되풀이 실패와 같은 스킬 되읽기를 끊는다", async () => {
    local(35e9);
    for (const again of [(i: number) => call(i, "todo.list"), (i: number) => call(i, "skill.read", { name: "AppleScript/Music" })]) {
      turnIndex = 0;
      nextTurn = again;
      await run();
      expect(turnIndex).toBeLessThan(20);
    }
  });

  it("작은 모델(모르는 서버 포함)은 지금 그대로: 힌트를 붙이고 되풀이 실패를 끊고, 접두는 호출마다 llm-client 가 붙인다", async () => {
    for (const n of [4e9, null]) {
      turnIndex = 0; sent = []; given = [];
      local(n);
      nextTurn = (i) => call(i, "todo.list"); // 끝없이 되풀이 — 루프가 끊어야 한다
      const events = await run();
      const errors = events.filter((e) => e.type === "step_error");
      expect(turnIndex).toBeLessThan(20);
      expect(errors.some((e) => e.type === "step_error" && /자동 힌트|반복 실패|잠겼어/.test(e.step.summary ?? ""))).toBe(true);
      expect(sent.flat().some((x) => asText(x).includes("[현재 날짜/시각"))).toBe(false);
      expect(given.every((x) => typeof x === "string")).toBe(true);
    }
  });
});

describe("Claude 로 나가기 전 확인", () => {
  it("툴 결과에 주민등록번호가 있으면 묻고, 거부하면 그 값만 가려서 보낸다", async () => {
    const { todosApi } = await import("../api/tauri");
    vi.mocked(todosApi.list).mockResolvedValueOnce([
      { id: 1, content: "서류에 900101-1234567 적기", completed: false, created_at: "2026-11-05 00:00:00" },
    ] as never);
    nextTurn = (i) => (i === 0 ? call(i, "todo.list") : { text: "했어", toolCalls: [] });

    const { runAgentLoop } = await import("./agent-loop");
    const confirms: string[] = [];
    for await (const ev of runAgentLoop("해줘", [])) {
      if (ev.type === "confirm_needed") {
        confirms.push(ev.code);
        ev.resolve("deny");
      }
    }
    expect(confirms).toHaveLength(1);
    expect(confirms[0]).toContain("주민등록번호처럼 보이는 값 1개");
    const toModel = JSON.stringify(sent[1]);
    expect(toModel).not.toContain("1234567");
    expect(toModel).toContain("‹주민등록번호 가림›");
  });

  it("오류로 끝난 결과도 거친다 — stderr 에 읽은 내용이 섞여 나온다", async () => {
    const { invoke } = await import("@tauri-apps/api/core");
    vi.mocked(invoke).mockImplementation(async (cmd: string) =>
      cmd === "code_exec" ? { stdout: "", stderr: "파싱 실패: 900101-1234567", exit_code: 1 } : {});
    nextTurn = (i) => (i === 0 ? call(i, "code.exec", { language: "python", code: "print(1)" }) : { text: "했어", toolCalls: [] });
    const { runAgentLoop } = await import("./agent-loop");
    let asked = 0;
    for await (const ev of runAgentLoop("해줘", [])) {
      if (ev.type === "confirm_needed") {
        if (ev.language === "Claude 로 보내기") { asked++; ev.resolve("deny"); } else ev.resolve("allow_once");
      }
    }
    expect(asked).toBe(1);
    expect(JSON.stringify(sent[1])).not.toContain("1234567");
    vi.mocked(invoke).mockImplementation(async () => ({}));
  });
});
