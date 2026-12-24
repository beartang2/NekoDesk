// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { buildHistory, parseMeta, serializeMeta, WALK_LOG, type ChatMessage } from "./useAgentLoop";
import { AgentContext } from "../agent/loop/agent-context";
import { toMessagesRequest } from "../agent/llm/claude-messages";
import type { AgentStep } from "../agent/types";

/**
 * 앱이 쓴 칸(산책 일지·아침 브리핑·끝말잇기)은 모델에게 갈 때만 출처를 단다(0.1.36). 출처 없이 네코 말로 가서, 진짜 다녀온
 * 산책·물어 온 선물을 "툴로 확인하거나 실제로 한 게 아니다" 며 거뒀다. Claude 변환에선 바로 앞 답과 한 메시지로 합쳐진다.
 */
const step: AgentStep = { id: 1, thought: "", tool: "todo.list", params: {}, result: null, summary: "할 일 없음", status: "done" };
const walkText = "산책 다녀왔어.\n\n**선물: 작은 나무 의자**\n앉기 좋아 보여서\n(가구 탭에 넣어 뒀어)";
const walkPrompt = `${walkText}\n\n[산책하며 알게 된 것 — 이 대화에서만 기억]\n- 알게 된 것`;
const chat = (walk: Partial<ChatMessage>): ChatMessage[] => [
  { id: "u", role: "user", content: "할 일 있어?", time: "" },
  { id: "a", role: "assistant", content: "할 일은 없어.", time: "", steps: [step] },
  { id: "w", role: "assistant", content: walkText, prompt: walkPrompt, time: "", steps: [], ...walk },
];

describe("앱이 쓴 칸의 출처", () => {
  it("산책 일지는 모델에게만 [앱 기록: 산책 일지] 를 단다 — 저장된 옛 일지(byApp 없음)도", () => {
    const stored = parseMeta(serializeMeta({ prompt: walkPrompt, byApp: WALK_LOG }));
    expect(stored.byApp).toBe(WALK_LOG);
    for (const walk of [{ byApp: stored.byApp }, {}]) {
      const last = buildHistory(chat(walk)).slice(-1)[0];
      expect(last.role).toBe("assistant");
      expect(last.content).toBe(`[앱 기록: 산책 일지]\n${walkPrompt}`);
    }
    expect(chat({})[2].content).toBe(walkText); // 화면 글은 그대로
  });

  it("브리핑·끝말잇기도 출처를 달고, 네코가 쓴 답엔 안 단다", () => {
    const h = buildHistory([
      { id: "b", role: "assistant", content: "오늘의 브리핑", time: "", steps: [], byApp: "아침 브리핑" },
      { id: "u", role: "user", content: "고마워", time: "" },
      { id: "a", role: "assistant", content: "천만에", time: "", steps: [] },
      { id: "g", role: "assistant", content: "사과 😸", time: "", steps: [], byApp: "끝말잇기" },
    ]);
    expect(h.map((m) => m.content)).toEqual(["[앱 기록: 아침 브리핑]\n오늘의 브리핑", "고마워", "천만에", "[앱 기록: 끝말잇기]\n사과 😸"]);
  });

  it("Claude 변환에서 앞 답과 한 메시지로 합쳐져도 일지는 제 블록 맨 앞에 출처가 있다", () => {
    const sent = new AgentContext(buildHistory(chat({ byApp: WALK_LOG })), "그 의자 어디 있어?", true, 128_000, true).toMessages();
    const req = toMessagesRequest({ messages: sent }, "claude-test") as { messages: { role: string; content: { type: string; text?: string }[] }[] };
    const merged = req.messages.find((m) => m.role === "assistant" && m.content.some((b) => b.text?.includes("작은 나무 의자")))!;
    const texts = merged.content.filter((b) => b.type === "text").map((b) => b.text!);
    expect(texts).toEqual(["할 일은 없어.", `[앱 기록: 산책 일지]\n${walkPrompt}`]);
    expect(req.messages[req.messages.length - 1]).toMatchObject({ role: "user" });
  });
});
