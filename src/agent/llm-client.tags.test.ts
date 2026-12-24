// @vitest-environment jsdom
// 도구 표가 settingsStore(→ localStorage)를 불러온다
import { beforeEach, describe, expect, it, vi } from "vitest";

/** 혼자 하는 호출의 출구(fetchCompletionMessage)에서 생각·감정 태그를 뗀다. 서버는 가짜 — 모델을 부르지 않는다 */
const wire = vi.hoisted(() => ({ message: {} as Record<string, unknown> }));
vi.mock("./llm/llm-transport", () => ({
  llmFetch: async () => new Response(JSON.stringify({ choices: [{ message: wire.message, finish_reason: "stop" }] })),
  claudeCompact: async () => null,
}));

import { agentStep, fetchCompletion, fetchCompletionMessage } from "./llm-client";

/** 사용자가 채팅에서 본 산책 일지 그대로(2026-12) */
const SEEN = "오늘은 그림자 가장자리가 왜 흐린지 알아왔어 🐾 태양이 점이 아니라 보름달만 한 원반이라서 그렇대! 회절 얘기는 아직 확실하지 않아서 더 따져봐야겠어 😺";
const call = (name: string, params: unknown) => ({ id: "c", type: "function", function: { name, arguments: JSON.stringify(params) } });

beforeEach(() => { wire.message = {}; });

describe("혼자 하는 호출의 답에서 태그 떼기", () => {
  it("산책 보고(walk_report) 툴 인자 — 일지·배운 것·선물 글 어디에 붙어도", async () => {
    wire.message = {
      content: "",
      tool_calls: [call("walk_report", {
        diary: `${SEEN}\n[[PET_STATE:proud]]`,
        learned: [{ content: "그림자 반그림자는 태양 원반 때문 [[PET_STATE:curious]]", impressive: true }],
        gift_title: "[pet_state: happy] 조약돌",
        next_wonder: "회절은 얼마나 클까\n\n[[PET_STATE:curious]",
      })],
    };
    const r = await fetchCompletionMessage([{ role: "user", content: "보고해" }]);
    expect(r.toolCalls[0].params).toEqual({
      diary: SEEN,
      learned: [{ content: "그림자 반그림자는 태양 원반 때문", impressive: true }],
      gift_title: "조약돌",
      next_wonder: "회절은 얼마나 클까",
    });
  });

  it("툴 대신 글로 답해도(일지로 쓰인다). 생각 블록과 템플릿이 열어 둔 생각(닫는 태그만)도", async () => {
    wire.message = { content: `<think>뭐라고 쓸까</think>\n${SEEN}\n\n[[PET_STATE:proud]]\n` };
    expect(await fetchCompletion([{ role: "user", content: "x" }])).toBe(SEEN);
    wire.message = { content: `일지를 짧게 써야지\n</think>\n\n${SEEN} [[PET_STATE:proud]]` };
    expect((await fetchCompletionMessage([{ role: "user", content: "x" }])).text).toBe(SEEN);
  });

  it("태그 없는 인자는 그대로 — 만든 프로그램 코드의 <think> 글자도 안 건드린다", async () => {
    const code = "const s = '<think>'; // 끝 공백  \n";
    wire.message = { content: "", tool_calls: [call("program_make", { code, n: 3, ok: true })] };
    expect((await fetchCompletionMessage([{ role: "user", content: "x" }])).toolCalls[0].params).toEqual({ code, n: 3, ok: true });
  });

  it("채팅의 비스트리밍 폴백(agentStep)은 감정 태그를 남긴다 — 감정 반응은 채팅 쪽이 읽고 뗀다", async () => {
    wire.message = { content: JSON.stringify({ thought: "", tool: "none", params: {}, finalAnswer: "다 했어 [[PET_STATE:proud]]" }) };
    expect((await agentStep([{ role: "user", content: "x" }])).finalAnswer).toBe("다 했어 [[PET_STATE:proud]]");
  });
});
