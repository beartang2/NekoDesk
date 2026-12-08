// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { AgentStep, LoopEvent, PermissionDecision } from "../agent/types";

/**
 * 멈춘 요청의 기록(2026-12-08): 유르미가 안 올린 기사를 "이미 올렸다"고 했다. 확인 창이 떠 있을 때 멈추면 루프는 그 호출을 거부로 끝내는데,
 * 멈춘 뒤의 사건을 버려서 그 스텝이 기록에서 빠지고 직전의 글("이제 올릴게")만 답으로 남았다 — 다음 요청에서 모델은 올린 줄 알았다.
 */
const saved = vi.hoisted(() => [] as { role: string; content: string; meta?: string }[]);
vi.mock("../api/tauri", () => ({
  conversationApi: { save: async (_s: string, role: string, content: string, _a?: string, meta?: string) => { saved.push({ role, content, meta }); } },
  sessionApi: { list: async () => [], read: async () => {}, put: async () => {} },
}));
vi.mock("../lib/notify", () => ({ notifyIfAway: vi.fn(), toNotificationBody: (s: string) => s }));

type Script = () => AsyncGenerator<LoopEvent>;
const scripts = new Map<string, Script>();
vi.mock("../agent/agent-loop", () => ({ runAgentLoop: (input: string) => scripts.get(input)!() }));

import { STOPPED_MESSAGE, buildHistory, parseMeta, summaryText, useAgentPool, type ChatMessage } from "./useAgentLoop";
import { useMessageStore } from "../stores/messageStore";
import { CANCEL_MESSAGE } from "../neko/director/session";

beforeEach(() => { scripts.clear(); saved.length = 0; useMessageStore.setState({ messages: {} }); });

const step = (over: Partial<AgentStep>): AgentStep =>
  ({ id: 1, thought: "", tool: "news.publish", params: { title: "Drupal 취약점" }, result: null, summary: "", status: "running", ...over });

/** 글을 흘리고("이제 올릴게"), 확인을 기다렸다가, 거부면 오류 스텝·허락이면 올린 스텝을 내는 루프(agent-loop 의 게이트와 같은 꼴) */
function publishes(): Script {
  return async function* () {
    yield { type: "step_start" } as LoopEvent;
    yield { type: "streaming_token", token: "검토를 넘었어. 이제 Drupal 기사를 올릴게." } as LoopEvent;
    let resolve!: (d: PermissionDecision) => void;
    const decision = new Promise<PermissionDecision>((r) => { resolve = r; });
    yield { type: "confirm_needed", language: "기사 올리기", code: "Drupal 취약점", isDangerous: true, ruleKey: "news.publish", resolve } as LoopEvent;
    const d = await decision;
    yield d === "deny"
      ? ({ type: "step_error", step: step({ status: "error", errorMessage: CANCEL_MESSAGE, summary: "사용자가 이 실행을 거부했어. 같은 명령을 다시 시도하지 마." }) } as LoopEvent)
      : ({ type: "step_done", step: step({ status: "done", summary: "올라갔다: /news/x" }) } as LoopEvent);
    yield { type: "done", answer: "올렸어", steps: [] } as LoopEvent;
  };
}

describe("멈춘 요청의 기록", () => {
  it("확인 창이 떠 있을 때 멈추면: 그 호출이 '멈춰서 실행하지 않았다'로 남고, 직전의 '올릴게' 글은 답으로 안 남는다", async () => {
    scripts.set("기사 써 줘", publishes());
    const { result } = renderHook(() => useAgentPool());
    let done!: Promise<void>;
    act(() => { done = result.current.sendMessage("s", "기사 써 줘"); });
    await waitFor(() => expect(result.current.pendingConfirm("s")).not.toBeNull());
    // 멈춤은 확인 칸을 비우는 상태 갱신 안에서 기다림을 '거부'로 푼다 — 그 갱신이 돈 뒤에 끝을 기다린다
    act(() => { result.current.stop("s"); });
    await act(async () => { await done; });

    const answer = useMessageStore.getState().get("s").find((m) => m.role === "assistant")!;
    expect(answer.content).toBe("");
    expect(answer.steps?.map((s) => [s.tool, s.status, s.summary])).toEqual([["news.publish", "error", STOPPED_MESSAGE]]);
    // 저장된 것도 같다(다시 열어도)
    const row = saved.find((r) => r.role === "assistant")!;
    expect(row.content).toBe("");
    expect(parseMeta(row.meta).steps?.[0]).toMatchObject({ tool: "news.publish", status: "error", summary: STOPPED_MESSAGE });
    // 다음 요청에 실리는 기록: 올렸다는 글이 없고, 실패가 보인다
    const next = JSON.stringify(buildHistory(useMessageStore.getState().get("s")));
    expect(next).not.toContain("올릴게");
    expect(next).toContain("news.publish 실패");
  });

  it("멈추기 전에 허락해 보내는 중이었으면, 멈춘 뒤에 끝난 실제 결과(올라갔다)를 남긴다 — 예전엔 이것도 빠졌다", async () => {
    let finish!: () => void;
    const sending = new Promise<void>((r) => { finish = r; });
    scripts.set("기사 써 줘", async function* () {
      yield { type: "step_start" } as LoopEvent;
      await sending; // 서버로 보내는 중에 멈춘다
      yield { type: "step_done", step: step({ status: "done", summary: "올라갔다: /news/x" }) } as LoopEvent;
    });
    const { result } = renderHook(() => useAgentPool());
    let done!: Promise<void>;
    act(() => { done = result.current.sendMessage("s", "기사 써 줘"); });
    await waitFor(() => expect(result.current.isRunning("s")).toBe(true));
    act(() => { result.current.stop("s"); });
    await act(async () => { finish(); await done; });
    const answer = useMessageStore.getState().get("s").find((m) => m.role === "assistant")!;
    expect(answer.steps?.map((s) => [s.status, s.summary])).toEqual([["done", "올라갔다: /news/x"]]);
  });
});

describe("밥 주기 요약에 넘기는 글", () => {
  const m = (steps: AgentStep[], content = "Drupal 기사 정리했어"): ChatMessage => ({ id: "a", role: "assistant", content, time: "", steps });

  it("도구 메모가 붙는다: 실패한 도구는 실패로, 끝나지 않은 스텝은 한 것으로 치지 않는다", () => {
    expect(summaryText(m([step({ status: "error" })]))).toBe("Drupal 기사 정리했어\n\n(도구 사용: news.publish 실패)");
    expect(summaryText(m([step({ status: "running" })]))).toContain("news.publish 실패");
    expect(summaryText(m([step({ status: "error" }), step({ status: "done" })]))).toContain("(도구 사용: news.publish)");
    expect(summaryText({ id: "u", role: "user", content: "올려 줘", time: "" })).toBe("올려 줘");
  });
});
