import { memoryApi, settingsApi } from "../../api/tauri";
import { timeZone } from "../../lib/time";
import { followState } from "../../neko/presence";
import { findUrls, httpSources, listWalkLog, type WalkRecord } from "../../neko/walk/walkLog";
import { autoBlockReason } from "../../stores/claudeBudget";
import { isBigModel, isClaudeActive } from "../../stores/settingsStore";
import { growNote, listKnowledge, saveNote, type KnowNote } from "./knowledge-notes";
import { askJson } from "../llm/ask-json";
import { leaksFact, loadMind, updateMind } from "./neko-mind";
import { runSubagent } from "../loop/subagent";
import type { Memory, ToolName } from "../types";

/**
 * 지식 노트가 자라는 길(docs/neko-knowledge.md §4·§6·§8): 산책 보고 뒤, 낮잠 조사, 첫 노트. 노트를 고치는 일은 knowledge-notes 가 한다.
 * 풀린 궁금한 것은 neko_mind 의 노트(wonder)에서 뺀다. 사용자 사실은 노트에 안 싣는다(leaksFact).
 */

const leaksWith = (memories: Memory[]) => (t: string) => leaksFact(t, memories);

/** 풀린 궁금한 것을 목록에서 뺀다(같은 글의 wonder) */
async function resolveWonder(text: string): Promise<void> {
  await updateMind((m) => ({ ...m, notes: m.notes.filter((n) => !(n.kind === "wonder" && n.text === text)) }));
}

/** 산책에서 알게 된 것으로 그 주제의 노트를 자라게 하고, 산책이 풀려던 궁금한 것을 뺀다(App — 산책 기록을 적은 뒤) */
export async function growFromWalk(rec: WalkRecord, know: { topic: string; field?: string; ask?: string } | undefined): Promise<KnowNote | null> {
  if (!know?.topic || !rec.learned.length) return null;
  const memories = await memoryApi.list().catch((): Memory[] => []);
  const note = await growNote({ topic: know.topic, field: know.field, learned: rec.learned, sources: rec.sources, walk: rec.id, asked: know.ask, leaks: leaksWith(memories) });
  if (note && know.ask) await resolveWonder(know.ask).catch(() => {});
  return note;
}

// ── 낮잠 조사(§6) ─────────────────────────────────────────────────────────────

/** 못 푼 궁금한 것이 이만큼을 넘게 쌓였을 때만(사용자 결정) */
export const RESEARCH_OVER = 5;
/** 조사했는데 못 푼 것은 이만큼 지나서 다시 */
const RETRY_MS = 7 * 86_400_000;
/** 이 기기에서 마지막으로 조사해 본 날(맞추지 않는다 — 실패해도 그날은 다시 안 한다) */
const DAY_KEY = "neko_research_day";
/** 궁금한 것 → 마지막으로 조사해 답을 받은 때(ms, 이 기기). 알게 된 게 없다는 답도 답이다 */
const TRIED_KEY = "neko_research_tried";
/** 하위 에이전트 도구: 웹 검색만(기억·파일·주소 열기 없음) */
const RESEARCH_TOOLS: ToolName[] = ["web.search"];
const ymd = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: timeZone() });

/** 조사할 궁금한 것: 다섯 개를 넘게 쌓였으면 가장 오래된 것(이레 안에 조사해 본 것은 건너뛴다). 없으면 null */
export function pickWonder(wonders: { at: string; text: string }[], tried: Record<string, number>, now = Date.now()): string | null {
  if (wonders.length <= RESEARCH_OVER) return null;
  const old = [...wonders].sort((a, b) => a.at.localeCompare(b.at)).find((w) => !(now - (tried[w.text] ?? 0) < RETRY_MS));
  return old?.text ?? null;
}

const STRUCT_SCHEMA = {
  type: "object",
  properties: { learned: { type: "array", items: { type: "string" } } },
  required: ["learned"],
  additionalProperties: false,
};

/**
 * 낮잠 때 하루 한 번(neko/memoryTidy — 묶기 다음): 못 푼 궁금한 것이 다섯 개를 넘으면 가장 오래된 하나를 격리된 하위 에이전트(웹 검색만,
 * 궁금한 것 한 줄만 — 기억·성격 글 없음)로 조사해 노트에 넣고 목록에서 뺀다. 큰 모델·(Claude 면)예산·이 기기가 앞일 때만. 했으면 노트, 아니면 null
 */
export async function researchWonder(signal?: AbortSignal, now = new Date()): Promise<KnowNote | null> {
  if (!isBigModel() || (isClaudeActive() && autoBlockReason()) || followState() !== null) return null;
  const day = ymd(now);
  if ((await settingsApi.get(DAY_KEY).catch(() => null)) === day) return null;
  const mind = await loadMind();
  const memories = await memoryApi.list().catch((): Memory[] => []);
  const leaks = leaksWith(memories);
  const wonders = mind.notes.filter((n) => n.kind === "wonder" && !leaks(n.text));
  let tried: Record<string, number> = {};
  try { tried = JSON.parse((await settingsApi.get(TRIED_KEY).catch(() => null)) ?? "{}") ?? {}; } catch { tried = {}; }
  const ask = pickWonder(wonders, tried, now.getTime());
  if (!ask) return null;
  // 부르기 전에 적는다 — 실패해도 그날은 다시 안 한다
  await settingsApi.set(DAY_KEY, day).catch(() => {});
  const findings = await runSubagent(`이 궁금증을 검색해 알아보고, 알게 된 사실을 출처와 함께 짧게 알려줘.\n궁금한 것: ${ask}`, signal, RESEARCH_TOOLS).catch(() => "");
  if (!findings || signal?.aborted) return null;
  // 조사 글에서 알게 된 사실 줄만 뽑는다(askJson 구조 답). 조사 글은 노트에 안 남긴다
  const r = (await askJson("조사 글에서 알게 된 사실을 한 문장씩 뽑는다. 정해진 JSON 꼴로만 답한다.",
    `## 궁금한 것\n${ask}\n\n## 조사 글\n${findings.slice(0, 4000)}\n\n## 할 것\n조사 글이 궁금한 것에 답한 사실만 한 문장씩, 나중에 따로 읽어도 뜻이 통하게. 답이 없으면 빈 배열.`,
    STRUCT_SCHEMA, signal).catch(() => null)) as { learned?: unknown } | null;
  if (!r) return null; // 답을 못 얻었으면 이레 표시 없이 — 다음 날 다시 고를 수 있다
  const keep = Object.fromEntries(Object.entries({ ...tried, [ask]: now.getTime() }).filter(([, t]) => now.getTime() - t < RETRY_MS));
  await settingsApi.set(TRIED_KEY, JSON.stringify(keep)).catch(() => {});
  const learned = Array.isArray(r.learned) ? r.learned.filter((x): x is string => typeof x === "string" && !!x.trim()) : [];
  if (!learned.length) return null;
  const note = await growNote({ topic: ask, learned, sources: findUrls(findings), asked: ask, leaks }, signal, now);
  if (note) await resolveWonder(ask).catch(() => {});
  return note;
}

// ── 첫 노트(§8) ───────────────────────────────────────────────────────────────

const SEED_SCHEMA = {
  type: "object",
  properties: {
    notes: {
      type: "array",
      items: {
        type: "object",
        properties: { topic: { type: "string" }, field: { type: "string" }, lines: { type: "array", items: { type: "string" } }, walks: { type: "array", items: { type: "string" } } },
        required: ["topic", "field", "lines", "walks"],
        additionalProperties: false,
      },
    },
  },
  required: ["notes"],
  additionalProperties: false,
};

/**
 * 노트가 한 장도 없으면 쌓인 산책 기록의 알게 된 것으로 첫 노트를 만든다(사용자 결정) — 모델 한 번(askJson)으로 주제별로 묶는다. 큰 모델일 때만.
 * 켠 뒤 동기화를 기다렸다가 부른다(다른 기기가 이미 만들었으면 노트가 있다). 만든 장 수
 */
export async function seedFromWalks(signal?: AbortSignal, now = new Date()): Promise<number> {
  if (!isBigModel() || (isClaudeActive() && autoBlockReason())) return 0;
  if ((await listKnowledge()).length) return 0;
  const recs = (await listWalkLog()).filter((r) => r.learned.length).slice(0, 30);
  if (!recs.length) return 0;
  const memories = await memoryApi.list().catch((): Memory[] => []);
  const leaks = leaksWith(memories);
  const input = recs.map((r) => `### 산책 ${r.id}\n${r.learned.map((l) => `- ${l}`).join("\n")}`).join("\n\n");
  const out = (await askJson("산책에서 알게 된 것들을 주제별 지식 노트로 묶는다. 정해진 JSON 꼴로만 답한다.",
    `${input}\n\n## 할 것\n같은 주제의 줄을 한 노트로 묶어. 노트마다 짧은 주제 이름(40자 안), 갈래 한두 낱말, 알게 된 것 줄(8개까지, 같은 말은 하나로), 그 줄이 나온 산책 번호.`,
    SEED_SCHEMA, signal).catch(() => null)) as { notes?: { topic: string; field: string; lines: string[]; walks: string[] }[] } | null;
  let made = 0;
  for (const n of out?.notes ?? []) {
    if (signal?.aborted || (await listKnowledge()).length >= 100) break;
    const walks = (n.walks ?? []).filter((w) => recs.some((r) => r.id === w));
    const sources = walks.flatMap((w) => recs.find((r) => r.id === w)?.sources ?? []);
    const lines = (n.lines ?? []).filter((l) => typeof l === "string" && l.trim() && !leaks(l));
    if (!n.topic || leaks(n.topic) || !lines.length) continue;
    // 묶는 일은 이미 한 번 했다 — 고치기 모델을 또 부르지 않고 그대로 적는다
    const at = now.toISOString();
    await saveNote({
      id: crypto.randomUUID().slice(0, 12), topic: n.topic.slice(0, 40), ...(n.field && !leaks(n.field) ? { field: n.field.slice(0, 12) } : {}),
      lines: lines.slice(0, 8).map((l) => l.slice(0, 120)), sources: httpSources(sources).slice(0, 6), walks: walks.slice(-5), past: [], created: at, updated: at,
    });
    made++;
  }
  return made;
}
