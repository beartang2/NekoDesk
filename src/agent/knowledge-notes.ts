import { knowledgeApi, settingsApi } from "../api/tauri";
import { WEB_SEARCH_MODEL } from "../lib/claude-models";
import { budgetBlockReason } from "../stores/claudeBudget";
import { isClaudeActive } from "../stores/settingsStore";
import { claudeJson } from "./llm-transport";
import { similarity } from "./neko-persona";
import { httpSources } from "../neko/walkLog";

/**
 * 지식 노트(docs/neko-knowledge.md): 궁금증을 풀어 굳힌 것을 주제별 한 장으로. 한 장 = 맞추는 설정 키 하나(`know:<id>`) — 맥·폰이
 * 같이 보고 서버로는 암호문으로 한 장씩. 알게 될 때마다 그 장을 고쳐 쌓는다: 더하거나(add) 고칠 뿐(fix) 지우는 길은 없고, 고친 옛 글과
 * 넘쳐 밀려난 줄은 past 로 간다(§5). 사용자 사실은 부르는 쪽이 넘긴 leaks 로 거른다(neko-mind leaksFact — 고리가 생기지 않게 넘겨받는다).
 */

export interface KnowSource { title: string; url: string }
export interface KnowPast { at: string; before: string; after?: string; why: string }
export interface KnowNote {
  id: string;
  topic: string;
  field?: string;
  /** 알게 된 것 — 지금 맞다고 아는 것 */
  lines: string[];
  sources: KnowSource[];
  /** 이 노트가 푼 궁금증(마지막 것) */
  asked?: string;
  /** 이 노트를 자라게 한 산책 기록 id */
  walks: string[];
  /** 고친 줄의 옛 글·밀려난 줄 — 화면엔 안 보이고 고칠 때 재료로 */
  past: KnowPast[];
  created: string;
  updated: string;
}

export const KNOW_MAX = 100;
export const LINES_MAX = 8;
const LINE_MAX = 120, TOPIC_MAX = 40, FIELD_MAX = 12, SOURCES_MAX = 6, PAST_MAX = 10, WALKS_MAX = 5;
/** 이만큼 겹치면 같은 줄 */
const SAME_LINE = 0.75;
/** 이만큼 겹치면 같은 주제 */
const SAME_TOPIC = 0.6;
export const knowKey = (id: string) => `know:${id}`;

const clip = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

export function parseNote(raw: string): KnowNote | null {
  let v: Record<string, unknown>;
  try { v = JSON.parse(raw) as Record<string, unknown>; } catch { return null; }
  const id = clip(v?.id, 40), topic = clip(v?.topic, TOPIC_MAX);
  if (!id || !topic) return null;
  const field = clip(v.field, FIELD_MAX), asked = clip(v.asked, LINE_MAX);
  const past = (Array.isArray(v.past) ? v.past : []).flatMap((p): KnowPast[] => {
    const r = (p ?? {}) as Record<string, unknown>;
    const before = clip(r.before, LINE_MAX), after = clip(r.after, LINE_MAX), at = typeof r.at === "string" ? r.at : "";
    return before && at ? [{ at, before, ...(after ? { after } : {}), why: clip(r.why, 60) || "고침" }] : [];
  });
  return {
    id, topic, ...(field ? { field } : {}),
    lines: strs(v.lines).map((l) => clip(l, LINE_MAX)).filter(Boolean).slice(0, LINES_MAX),
    sources: httpSources(Array.isArray(v.sources) ? (v.sources as KnowSource[]) : []).slice(0, SOURCES_MAX),
    ...(asked ? { asked } : {}),
    walks: strs(v.walks).slice(-WALKS_MAX),
    past: past.slice(-PAST_MAX),
    created: typeof v.created === "string" ? v.created : "",
    updated: typeof v.updated === "string" ? v.updated : "",
  };
}

/** 지식 노트 전부, 최근 고친 순 */
export async function listKnowledge(): Promise<KnowNote[]> {
  const raw = await knowledgeApi.list().catch((): string[] => []);
  return raw.map(parseNote).filter((n): n is KnowNote => n !== null).sort((a, b) => b.updated.localeCompare(a.updated));
}

/** 한 장을 적고, 상한을 넘으면 가장 오래 안 고친 장부터 지운다(지움도 다른 기기로) */
export async function saveNote(n: KnowNote): Promise<void> {
  await settingsApi.set(knowKey(n.id), JSON.stringify(n));
  for (const old of (await listKnowledge()).slice(KNOW_MAX)) await knowledgeApi.remove(knowKey(old.id)).catch(() => {});
}

/** 같거나 거의 같은 주제의 장(이름 꼴로만 견준다) */
export function findNote(notes: KnowNote[], topic: string): KnowNote | null {
  const t = norm(topic);
  if (!t) return null;
  return notes.find((n) => norm(n.topic) === t) ?? notes.find((n) => similarity(norm(n.topic), t) >= SAME_TOPIC) ?? null;
}

export interface KnowOps { add: string[]; fix: { n: number; text: string; why: string }[] }

/** 고치기를 적용한다(순수 — §5). fix 는 옛 글을 past 로, add 는 같은 줄을 거르고 뒤에, 넘치면 오래된 줄을 past 로 밀어낸다 */
export function applyOps(note: KnowNote, ops: KnowOps, now = new Date()): KnowNote {
  const at = now.toISOString();
  const lines = [...note.lines], past = [...note.past];
  const same = (a: string, b: string) => norm(a) === norm(b) || similarity(norm(a), norm(b)) >= SAME_LINE;
  for (const f of ops.fix) {
    const i = Math.round(f.n) - 1, text = clip(f.text, LINE_MAX);
    if (i < 0 || i >= lines.length || !text || text === lines[i]) continue;
    past.push({ at, before: lines[i], after: text, why: clip(f.why, 60) || "고침" });
    lines[i] = text;
  }
  for (const a of ops.add) {
    const t = clip(a, LINE_MAX);
    if (t && !lines.some((l) => same(l, t))) lines.push(t);
  }
  while (lines.length > LINES_MAX) past.push({ at, before: lines.shift()!, why: "밀림" });
  return { ...note, lines, past: past.slice(-PAST_MAX), updated: at };
}

const OPS_SCHEMA = {
  type: "object",
  properties: {
    topic: { type: "string" },
    field: { type: "string" },
    add: { type: "array", items: { type: "string" } },
    fix: {
      type: "array",
      items: { type: "object", properties: { n: { type: "integer" }, text: { type: "string" }, why: { type: "string" } }, required: ["n", "text", "why"], additionalProperties: false },
    },
  },
  required: ["topic", "field", "add", "fix"],
  additionalProperties: false,
};

const OPS_SYSTEM = "너는 고양이가 쓰는 지식 노트 한 장을 고친다. 정해진 JSON 꼴로만 답한다.";

/** 모델에게 줄 글: 지금 노트(번호)·고친 기록·새로 알아본 것·할 것(원칙만, 예시 없음) */
export function opsInput(note: KnowNote | null, learned: string[], topic: string): string {
  return [
    `## 주제\n${note?.topic ?? topic}`,
    note?.lines.length ? `## 지금 노트(번호)\n${note.lines.map((l, i) => `${i + 1}. ${l}`).join("\n")}` : "## 지금 노트\n(새 노트)",
    note?.past.length ? `## 고친 기록\n${note.past.slice(-5).map((p) => `- ${p.before}${p.after ? ` → ${p.after}` : ""} (${p.why})`).join("\n")}` : "",
    `## 새로 알아본 것\n${learned.map((l) => `- ${l}`).join("\n")}`,
    `## 할 것\n이미 있는 줄과 같은 말은 add 에 넣지 마. 새 사실이 어떤 줄과 어긋나면 그 줄을 fix 로 고쳐(번호·고친 글·까닭) — 줄을 지우지는 마. 줄은 ${LINES_MAX}개까지, 넘치면 비슷한 줄을 합쳐 fix 해. topic 엔 이 노트의 짧은 주제 이름(${TOPIC_MAX}자 안), field 엔 갈래 한두 낱말.`,
  ].filter(Boolean).join("\n\n");
}

/** 고치기 답: Claude 면 Haiku 하위 요청(구조 답), 작은 모델·예산을 다 썼거나 실패하면 모델 없이 add 만 */
async function askOps(note: KnowNote | null, learned: string[], topic: string, signal?: AbortSignal): Promise<KnowOps & { topic?: string; field?: string }> {
  if (isClaudeActive() && !budgetBlockReason()) {
    try {
      const r = (await claudeJson(WEB_SEARCH_MODEL, OPS_SYSTEM, opsInput(note, learned, topic), OPS_SCHEMA, signal)) as Partial<KnowOps & { topic: string; field: string }> | null;
      if (r && Array.isArray(r.add) && Array.isArray(r.fix)) return { add: strs(r.add), fix: r.fix.filter((f) => f && Number.isFinite(f.n)), topic: clip(r.topic, TOPIC_MAX), field: clip(r.field, FIELD_MAX) };
    } catch { /* 모델 없이 */ }
  }
  return { add: learned, fix: [] };
}

export interface Grow {
  /** 주제(산책 주제·궁금한 것) */
  topic: string;
  field?: string;
  /** 새로 알게 된 것 */
  learned: string[];
  sources?: { title?: string; url: string }[];
  /** 자라게 한 산책 기록 id */
  walk?: string;
  /** 이 일로 푼 궁금증 */
  asked?: string;
  /** 사용자 사실이 섞였나(neko-mind leaksFact) — 섞인 주제·줄은 버린다 */
  leaks: (text: string) => boolean;
}

/** 노트 한 장을 자라게 한다(없으면 새 장). 알게 된 줄이 하나도 안 늘었으면(같은 말뿐·전부 걸러짐) null */
export async function growNote(g: Grow, signal?: AbortSignal, now = new Date()): Promise<KnowNote | null> {
  const learned = g.learned.map((l) => clip(l, LINE_MAX)).filter((l) => l && !g.leaks(l));
  if (!learned.length || g.leaks(g.topic)) return null;
  const notes = await listKnowledge();
  const prev = findNote(notes, g.topic);
  const ops = await askOps(prev, learned, g.topic, signal);
  const at = now.toISOString();
  const topic = prev?.topic ?? (ops.topic && !g.leaks(ops.topic) ? ops.topic : clip(g.topic, TOPIC_MAX));
  const field = prev?.field ?? (g.field || (ops.field && !g.leaks(ops.field) ? ops.field : ""));
  const base: KnowNote = prev ?? { id: crypto.randomUUID().slice(0, 12), topic, ...(field ? { field } : {}), lines: [], sources: [], walks: [], past: [], created: at, updated: at };
  const safe: KnowOps = { add: ops.add.filter((l) => !g.leaks(l)), fix: ops.fix.filter((f) => !g.leaks(f.text)) };
  const next = applyOps(base, safe, now);
  if (prev && next.lines.join("\n") === prev.lines.join("\n")) return null;
  if (!next.lines.length) return null;
  const note: KnowNote = {
    ...next,
    sources: httpSources([...(g.sources ?? []), ...next.sources]).slice(0, SOURCES_MAX),
    walks: g.walk ? [...next.walks.filter((w) => w !== g.walk), g.walk].slice(-WALKS_MAX) : next.walks,
    ...(g.asked && !g.leaks(g.asked) ? { asked: clip(g.asked, LINE_MAX) } : {}),
  };
  await saveNote(note);
  return note;
}

/** 읽기 도구 neko.know 의 글: 주제로 찾으면 그 장(줄·출처·고친 날·산책 기록 링크), 없으면 장 이름 목록 */
export function knowText(notes: KnowNote[], query = ""): string {
  if (!notes.length) return "지식 노트가 아직 없어.";
  const q = query.trim();
  const day = (iso: string) => iso.slice(0, 10);
  if (!q) return notes.slice(0, 40).map((n) => `- ${n.topic}(${day(n.updated)}, ${n.lines.length}줄)`).join("\n");
  const hit = findNote(notes, q) ?? notes.find((n) => norm(n.topic).includes(norm(q)) || n.lines.some((l) => norm(l).includes(norm(q))));
  if (!hit) return `"${q}" 노트는 없어. 있는 노트:\n${notes.slice(0, 20).map((n) => `- ${n.topic}`).join("\n")}`;
  return [
    `${hit.topic}(고친 날 ${day(hit.updated)})`,
    hit.lines.map((l) => `- ${l}`).join("\n"),
    hit.sources.length ? `출처:\n${hit.sources.map((s) => `- ${s.title} ${s.url}`).join("\n")}` : "",
    hit.walks.length ? `산책 기록: ${hit.walks.map((w) => `#walk:${w}`).join(" ")}` : "",
  ].filter(Boolean).join("\n");
}
