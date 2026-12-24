// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import type { AgentTurn, LlmMessage } from "../types";

// vi.mock 은 파일 맨 위로 끌어올려지므로 팩토리 안에서 쓸 값은 vi.hoisted 로 만든다.
const { completion, todoAdd } = vi.hoisted(() => ({
  completion: vi.fn(),
  todoAdd: vi.fn(async () => ({ id: 1 })),
}));

vi.mock("../llm-client", () => ({
  fetchCompletionMessage: (...a: unknown[]) => completion(...(a as [LlmMessage[], unknown])),
}));
vi.mock("../../api/tauri", () => ({
  todosApi: { list: vi.fn(async () => []), listDone: vi.fn(), add: todoAdd, complete: vi.fn() },
  scheduleApi: { list: vi.fn(async () => []), add: vi.fn(), delete: vi.fn() },
  execHistoryApi: { save: vi.fn() },
  fsApi: {},
  memoryApi: {},
}));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (cmd: string, a?: { url?: string }) => cmd === "web_scrape"
    ? { title: `제목 ${a?.url}`, content: a?.url?.includes("empty") ? "" : "본문", images: [] }
    : [{ title: "결과", url: "https://x", snippet: "요약" }]),
}));
vi.mock("../../lib/events", () => ({ appEvents: { emit: vi.fn() }, requestWordchainFirstWord: vi.fn() }));
vi.mock("../file-store", () => ({ getFile: vi.fn(), getStoredFileNames: vi.fn(() => []) }));

import { runSubagent } from "./subagent";

const turn = (text: string, toolCalls: AgentTurn["toolCalls"] = []) => ({
  text, reasoning: "", toolCalls,
});

beforeEach(() => { completion.mockReset(); todoAdd.mockClear(); });

describe("조사 하위 에이전트", () => {
  it("툴 없이 답하면 그게 결과다", async () => {
    completion.mockResolvedValueOnce(turn("아무것도 못 찾았어"));
    expect(await runSubagent("뭔가 조사해")).toBe("아무것도 못 찾았어");
  });

  it("조회 툴 결과를 다시 모델에게 넘기고 요약을 돌려준다", async () => {
    completion
      .mockResolvedValueOnce(turn("", [{ id: "a", name: "web.search", params: { query: "x" } }]))
      .mockResolvedValueOnce(turn("요약: 결과 하나 찾음"));

    expect(await runSubagent("검색해줘")).toBe("요약: 결과 하나 찾음");

    // 두 번째 호출에 tool 결과가 실려 있어야 한다.
    const second = completion.mock.calls[1][0] as LlmMessage[];
    const toolMsg = second.find((m) => m.role === "tool");
    expect(toolMsg?.content).toContain("요약");
    expect(toolMsg?.tool_call_id).toBe("a");
  });

  it("쓰기 툴은 실행하지 않고 이유를 돌려준다", async () => {
    completion
      .mockResolvedValueOnce(turn("", [{ id: "a", name: "todo.add", params: { content: "x" } }]))
      .mockResolvedValueOnce(turn("알겠어, 조회만 할게"));

    await runSubagent("할 일 추가해");

    expect(todoAdd, "쓰기 툴이 실제로 실행됐다").not.toHaveBeenCalled();
    const second = completion.mock.calls[1][0] as LlmMessage[];
    expect(second.find((m) => m.role === "tool")?.content).toContain("조회만 가능해");
  });

  it("모델에게 조회 툴만 보여준다 — 재귀도 이걸로 막힌다", async () => {
    completion.mockResolvedValueOnce(turn("끝"));
    await runSubagent("x");

    const tools = (completion.mock.calls[0][1] as { tools: Array<{ function: { name: string } }> }).tools;
    const names = tools.map((t) => t.function.name);
    expect(names).toContain("web.search");
    expect(names).not.toContain("todo.add");
    expect(names).not.toContain("code.exec");
    expect(names, "하위 에이전트가 또 위임할 수 있으면 무한 재귀다").not.toContain("agent.delegate");
  });

  it("only 를 주면 그 툴만 보여주고, 밖의 툴은 실행하지 않는다", async () => {
    completion
      .mockResolvedValueOnce(turn("", [{ id: "a", name: "todo.list", params: {} }]))
      .mockResolvedValueOnce(turn("끝"));
    await runSubagent("산책", undefined, ["web.search", "weather.get"]);

    const tools = (completion.mock.calls[0][1] as { tools: Array<{ function: { name: string } }> }).tools;
    expect(tools.map((t) => t.function.name).sort()).toEqual(["weather.get", "web.search"]);
    const second = completion.mock.calls[1][0] as LlmMessage[];
    expect(second.find((m) => m.role === "tool")?.content).toContain("쓸 수 없는 툴");
  });

  it("상한에 닿으면 툴을 빼앗아 요약을 강제한다", async () => {
    // 계속 툴만 부르는 모델.
    completion.mockResolvedValue(
      turn("", [{ id: "a", name: "web.search", params: { query: "x" } }])
    );
    const out = await runSubagent("끝없이 검색해");

    const last = completion.mock.calls[completion.mock.calls.length - 1][1] as { tools?: unknown };
    expect(last.tools, "마지막 호출에도 툴을 줬다").toBeUndefined();
    expect(out).toContain("상한");
  });

  it("도구 호출 문법만 쓴 글은 요약으로 돌려주지 않는다", async () => {
    const written = "<tool_call>\n<function=web.scrape>\n<parameter=url>\nhttps://a.test\n</parameter>\n</function>\n</tool_call>";
    completion.mockResolvedValueOnce(turn(written + written));
    expect(await runSubagent("공부해")).toBe("조사했지만 쓸 만한 결과가 없었어.");
    completion.mockResolvedValueOnce(turn(`요약: 하나 찾음\n${written}`));
    expect(await runSubagent("공부해")).toContain("요약: 하나 찾음");
  });

  it("툴이 던져도 하위 에이전트는 계속 돈다", async () => {
    const { invoke } = await import("@tauri-apps/api/core");
    vi.mocked(invoke).mockRejectedValueOnce(new Error("네트워크 끊김"));
    completion
      .mockResolvedValueOnce(turn("", [{ id: "a", name: "web.search", params: { query: "x" } }]))
      .mockResolvedValueOnce(turn("검색이 안 됐어"));

    expect(await runSubagent("검색")).toBe("검색이 안 됐어");
    const second = completion.mock.calls[1][0] as LlmMessage[];
    expect(second.find((m) => m.role === "tool")?.content).toContain("오류");
  });

  it("Claude 프로필이면 물을 화면이 없으니 개인정보는 가려서 넘긴다", async () => {
    const { useSettingsStore } = await import("../../stores/settingsStore");
    useSettingsStore.setState({ llmUrl: "claude://claude-haiku-5-5" });
    const { todosApi } = await import("../../api/tauri");
    vi.mocked(todosApi.list).mockResolvedValueOnce([
      { id: 1, content: "서류에 900101-1234567 적기", completed: false, created_at: "2026-11-05 00:00:00" },
    ] as never);
    completion
      .mockResolvedValueOnce(turn("", [{ id: "a", name: "todo.list", params: {} }]))
      .mockResolvedValueOnce(turn("찾았어"));

    await runSubagent("검색");
    const tool = (completion.mock.calls[1][0] as LlmMessage[]).find((m) => m.role === "tool");
    expect(tool?.content).not.toContain("1234567");
    expect(tool?.content).toContain("‹주민등록번호 가림›");
    useSettingsStore.setState({ llmUrl: "http://localhost:8803" });
  });

  it("읽기 상한(maxReads): 넘는 web.scrape 는 실행하지 않고 정리하라고 돌려준다. 본문을 실제로 읽어 온 페이지만 onRead 로 알린다", async () => {
    const scrape = (id: string, url: string) => ({ id, name: "web.scrape", params: { url } });
    completion
      .mockResolvedValueOnce(turn("", [scrape("a", "https://a.test/1"), scrape("b", "https://b.test/empty")]))
      .mockResolvedValueOnce(turn("", [scrape("c", "https://c.test/2"), scrape("d", "https://d.test/3")]))
      .mockResolvedValueOnce(turn("노트"));
    const read: { url: string; title: string }[] = [];
    expect(await runSubagent("공부해", undefined, ["web.search", "web.scrape"], { maxReads: 3, onRead: (p) => read.push(p) })).toBe("노트");
    expect(read).toEqual([{ url: "https://a.test/1", title: "제목 https://a.test/1" }, { url: "https://c.test/2", title: "제목 https://c.test/2" }]);
    const third = completion.mock.calls[2][0] as LlmMessage[];
    expect(third.find((m) => m.role === "tool" && m.tool_call_id === "d")?.content).toContain("읽기 상한에 닿았어");
    expect(third.find((m) => m.role === "tool" && m.tool_call_id === "c")?.content).toContain("본문");
  });
});
