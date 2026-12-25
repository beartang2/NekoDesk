import { memoryApi } from "../../api/tauri";
import { appEvents } from "../../lib/events";

/**
 * 부탁받아 기억 지우기(도구 memory.forget, 사용자 2026-12-25). 오래 안 쓴 것을 저절로 잊는 일(neko/memoryTidy)과 달리 바로 지우고 되돌리지 못한다 —
 * 그래서 늘 묻고('항상' 없음), 확인 창에는 모델이 적은 말이 아니라 저장된 글을 보인다. id 는 memory.search 가 보여 준 것만 받는다
 */
const seen = new Map<number, string>();
export const noteSeen = (found: { id: number; content: string }[]): void => found.forEach((m) => seen.set(m.id, m.content));

const idsOf = (p: Record<string, unknown>): number[] => [...new Set((Array.isArray(p["ids"]) ? p["ids"] : []).map(Number).filter((n) => Number.isInteger(n)))];
function picked(p: Record<string, unknown>): { id: number; content: string }[] {
  const ids = idsOf(p);
  if (!ids.length) throw new Error("ids 가 없어. memory.search 로 찾아 나온 id 를 넣어");
  return ids.map((id) => {
    const content = seen.get(id);
    if (content === undefined) throw new Error(`${id}: 이 대화에서 찾아 본 기억이 아니야 — memory.search 로 먼저 찾아.`);
    return { id, content };
  });
}

export function forgetGate(p: Record<string, unknown>) {
  const items = picked(p);
  return { language: "기억 지우기", preview: items.map((m) => `- ${m.content}`).join("\n"), isDangerous: true, dangerReason: "지우면 되살릴 수 없다", ruleKey: `memory.forget:${items.map((m) => m.id).join(",")}` };
}

export async function forgetMemories(p: Record<string, unknown>): Promise<{ gone: string[]; missing: string[] }> {
  if (p["__approved"] !== true) throw new Error("확인을 받지 않아 지우지 않았어");
  const gone: string[] = [], missing: string[] = [];
  for (const m of picked(p)) { ((await memoryApi.delete(m.id)) ? gone : missing).push(m.content); seen.delete(m.id); }
  if (gone.length) appEvents.emit("syncChanged", { colls: ["memory"] });
  return { gone, missing };
}
