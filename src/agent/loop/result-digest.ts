import { settingsApi } from "../../api/tauri";
import { stripLlmHints } from "./agent-context";
import { fetchCompletion } from "../llm-client";
import { claudeBrief } from "../llm/llm-transport";
import type { AgentStep } from "../types";

/**
 * 지난 도구 결과 요약(0.1.36). 오래된 결과·예산에 안 들어가는 지난 결과를 첫·끝 줄만 남겨 실으니, 모델이 안 보이는
 * 가운데를 "결과에 없었다" 로 읽고 제 답을 거두거나 해명했다. 그래서 긴 결과는 한 번 줄여 이 기기에 적어 두고(아래 표),
 * 대화 기록을 짤 때 스텝에 붙여(step.digest — useAgentLoop pastCalls) 줄여 실을 땐 그 글을 쓴다(agent-context shortResult).
 * 한 번 만든 글은 안 바뀌어 요청마다 같다(프롬프트 캐시).
 *
 * 답이 끝난 뒤 뒤에서 만든다(useAgentLoop digestAfter) — 요청 도중에 끼우면 작은 모델은 같은 서버를 쓰니 답이 몇 초씩 늦는다.
 * 줄여 싣는 건 어차피 다음 요청부터라, 답 뒤에 만들어도 늦지 않다. 원문은 저장 때 2000자로 잘리기 전의 것이다.
 */

/** 프로필별: min 자가 넘는 결과만 줄인다(짧은 건 첫·끝 줄로도 거의 다 보인다). 줄인 글은 max 자 안. input 은 보내는 원문 상한, per 는 답 하나에서 줄이는 수 */
export const DIGEST_LIMIT = {
  claude: { min: 1200, max: 800, tokens: 800, input: 40_000, per: 6 },
  local: { min: 600, max: 300, tokens: 400, input: 6_000, per: 3 },
} as const;

/** 줄이지 않는 도구: 웹 검색 정리는 이미 요약이고(통째로 저장), 스킬 문서는 늘 통째로 싣는다 */
const SKIP = new Set(["web.search", "skill.read"]);

export function needsDigest(step: AgentStep, claude: boolean): boolean {
  return !step.digest && step.status === "done" && !SKIP.has(step.tool) && stripLlmHints(step.summary ?? "").length > DIGEST_LIMIT[claude ? "claude" : "local"].min;
}

/** 줄이라는 말 — 재료(도구·호출·결과)만 주고 예시는 안 준다 */
function system(max: number): string {
  return `도구 결과를 나중에 다시 볼 수 있게 줄여 써. 결과에 있는 것만 쓰고 보태지 마. 결과에 나온 값은 바꾸지 말고 옮겨. ${max}자 안으로, 줄인 글만 써.`;
}

async function digestOne(step: AgentStep, claude: boolean, signal?: AbortSignal): Promise<string | null> {
  const lim = DIGEST_LIMIT[claude ? "claude" : "local"];
  const text = `도구: ${step.tool}\n호출: ${JSON.stringify(step.params ?? {})}\n결과:\n${stripLlmHints(step.summary).slice(0, lim.input)}`;
  const out = claude
    ? await claudeBrief(system(lim.max), text, lim.tokens, signal)
    : await fetchCompletion([{ role: "system", content: system(lim.max) }, { role: "user", content: text }], { temperature: 0.2, max_tokens: lim.tokens, thinking: false }, undefined, signal);
  return out.trim() || null;
}

/** 답 하나의 긴 결과들을 줄인다(최근 것부터 per 개, 하나씩). 실패한 건 빼고, 멈추면 그때까지 만든 것만. 스텝 id → 줄인 글 */
export async function digestSteps(steps: AgentStep[], claude: boolean, signal?: AbortSignal): Promise<Map<number, string>> {
  const made = new Map<number, string>();
  for (const s of steps.filter((x) => needsDigest(x, claude)).slice(-DIGEST_LIMIT[claude ? "claude" : "local"].per)) {
    if (signal?.aborted) break;
    const d = await digestOne(s, claude, signal).catch(() => null);
    if (d) made.set(s.id, d);
  }
  return made;
}

// ── 이 기기에 둔 요약 ─────────────────────────────────────────────────────────
// 대화 줄(meta)은 고칠 수 없다 — 동기화가 메시지를 덧붙이기만 받고 순서를 동기화 시각으로 매겨, 고치면 받는 쪽에 안 가고 순서가
// 뒤로 밀린다. 그래서 결과 글(저장되는 모양)의 해시로 찾는 표를 설정 표(암호화된 DB)에 따로 둔다. 동기화하지 않는다 —
// 다른 기기가 만든 답은 그 기기에만 요약이 있고, 여기선 줄였다는 표시를 붙여 첫·끝 줄로 싣는다.

const STORE_KEY = "result_digests";
/** 오래된 것부터 버린다 */
const STORE_MAX = 500;
let table: Map<string, string> | null = null;
let loading: Promise<void> | null = null;

/** 표를 한 번 읽어 둔다(요청 전에 — buildHistory 가 바로 찾게) */
export function loadDigests(): Promise<void> {
  return (loading ??= (async () => {
    try {
      table = new Map(JSON.parse((await settingsApi.get(STORE_KEY)) ?? "[]") as [string, string][]);
    } catch {
      table = new Map();
    }
  })());
}

/** 결과 글 하나의 열쇠: 도구 이름 + 저장되는 모양의 길이·해시(cyrb53 — 보안용 아님) */
export function resultKey(tool: string, stored: string): string {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < stored.length; i++) {
    const c = stored.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${tool}:${stored.length}:${(4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)}`;
}

export const digestFor = (key: string): string | undefined => table?.get(key);

/** 답 하나의 긴 결과를 줄여 표에 적는다. keyOf 는 스텝의 저장되는 모양으로 열쇠를 만든다 */
export async function digestAndKeep(steps: AgentStep[], claude: boolean, keyOf: (s: AgentStep) => string, signal?: AbortSignal): Promise<number> {
  await loadDigests();
  const todo = steps.filter((s) => !table!.has(keyOf(s)));
  const made = await digestSteps(todo, claude, signal);
  if (!made.size) return 0;
  for (const s of todo) {
    const d = made.get(s.id);
    if (!d) continue;
    const k = keyOf(s);
    table!.delete(k);
    table!.set(k, d);
  }
  while (table!.size > STORE_MAX) table!.delete(table!.keys().next().value!);
  await settingsApi.set(STORE_KEY, JSON.stringify([...table!]));
  return made.size;
}

/** 시험용: 표를 비운다 */
export function __resetDigests(): void {
  table = null;
  loading = null;
}
