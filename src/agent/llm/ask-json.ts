import { WEB_SEARCH_MODEL } from "../../lib/claude-models";
import { isClaudeActive } from "../../stores/settingsStore";
import { fetchCompletionMessage } from "../llm-client";
import { claudeJson } from "./llm-transport";
import type { OpenAiToolSchema } from "../types";

/**
 * 대화와 따로 가는 하위 요청 하나를 정해진 모양으로 받는다(지식 노트). Claude 면 Haiku 구조 답(claudeJson), 로컬 큰 모델이면 같은
 * 스키마를 인자로 받는 툴 한 번(본문에 그 JSON 을 써도 받는다). 둘 다 아니면 null
 */
export async function askJson(system: string, text: string, schema: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {
  if (isClaudeActive()) return claudeJson(WEB_SEARCH_MODEL, system, text, schema, signal);
  const tool = { type: "function", function: { name: "answer", description: "답을 낸다", parameters: schema } } as unknown as OpenAiToolSchema;
  const turn = await fetchCompletionMessage([{ role: "system", content: system }, { role: "user", content: text }], { tools: [tool] }, undefined, signal);
  return (turn.cut ? null : turn.toolCalls.find((c) => c.name === "answer")?.params) ?? jsonIn(turn.text, schema);
}

/** 툴 대신 본문에 쓴 JSON(생각을 켠 로컬 모델이 26번 중 3번 — 2026-12-23). 객체이고 필수 칸이 다 있을 때만, 아니면 null */
function jsonIn(text: string, schema: Record<string, unknown>): unknown {
  try {
    const v = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) as unknown;
    const required = (schema.required ?? []) as string[];
    return v && typeof v === "object" && required.every((k) => k in v) ? v : null;
  } catch {
    return null;
  }
}
