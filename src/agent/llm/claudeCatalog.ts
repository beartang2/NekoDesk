import { useSyncExternalStore } from "react";
import type Anthropic from "@anthropic-ai/sdk";
import { EFFORTS, availableModels, onModelsChanged, setDiscoveredModels, type ClaudeModel, type DiscoveredModel } from "../../lib/claude-models";
import { claudeClient } from "./claude-sdk";

/**
 * 이 키로 쓸 수 있는 Claude 모델을 Models API(GET /v1/models)에서 받아 온다. 새 모델이 나오면 앱을 안 고쳐도 설정에 뜬다.
 * 네코의 대화 요청은 적응형 생각(thinking adaptive)으로 짜여 있어, 그걸 안 받는 옛 모델과 곧 없어질 모델(deprecated)은 뺀다.
 */
export function toDiscovered(list: Anthropic.ModelInfo[]): DiscoveredModel[] {
  return list
    .filter((m) => m.lifecycle === "active" && m.capabilities?.thinking?.types?.adaptive?.supported)
    .map((m) => ({
      id: m.id,
      name: m.display_name,
      line: m.line,
      createdAt: m.created_at,
      maxInput: m.max_input_tokens,
      maxOutput: m.max_tokens,
      efforts: m.capabilities?.effort?.supported ? EFFORTS.filter((e) => m.capabilities?.effort?.[e]?.supported) : [],
    }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
}

/** 받아서 목록을 바꾼다. 못 받으면 던지고, 있던 목록은 그대로 둔다. 값이 안 드는 호출이다 */
export async function refreshClaudeModels(): Promise<void> {
  // 한 쪽에 다 온다(상한 1000). Rust 중계는 이 물음 꼴만 연다
  const page = await claudeClient().models.list({ limit: 1000 });
  setDiscoveredModels(toDiscovered(page.data));
}

export function useClaudeModels(): readonly ClaudeModel[] {
  return useSyncExternalStore(onModelsChanged, availableModels);
}
