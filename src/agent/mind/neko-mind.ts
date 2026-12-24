import { memoryApi, settingsApi } from "../../api/tauri";
import { fetchCompletion, fetchCompletionMessage } from "../llm-client";
import { nekoPersona } from "./neko-persona";
import { useSessionStore } from "../../stores/sessionStore";
import { isArchived } from "../../stores/sessionOrg";
import { weatherNowSnapshot } from "../../neko/weather/weatherNow";
import { isClaudeActive, nekoNameOf, useSettingsStore } from "../../stores/settingsStore";
import { autoBlockReason, budgetBlockReason } from "../../stores/claudeBudget";
import { timeZone } from "../../lib/time";
import { useNekoNeeds } from "../../neko/director/needsStore";
import { SOLO_KEYS } from "../../neko/director/needs";
import { recentDoings } from "../../neko/selfState";
import { todayLine } from "../../neko/specialDays";
import { noteSaid } from "../../neko/said";
import { ACT_LABEL } from "../../neko/actLabels";
import { dropMoments, moments, type Moment } from "../../neko/moments";
import { clipLine, heartLines, heartNow, LINE_ASK, LINE_MAX, loadHeart, markTold, unfolded, untoldSecrets } from "./neko-heart";
import type { NekoActivity } from "../../neko/engine/neko-engine";
import type { Memory, OpenAiToolSchema } from "../types";
import { listKnowledge } from "./knowledge-notes";

/**
 * 네코의 마음(설계 docs/neko-mind.md). 네코가 자기 손으로 쓰는 짧은 노트와, 느린 선택이 같이 쓰는 생각하기 한 단계.
 *
 * - 노트는 동기화되는 설정 키 neko_mind 한 값이다(맥·폰 같이, 옛 버전은 모르는 키라 버린다). memories 표가 아니라서 채팅 회상에
 *   떠오르지 않고, 웹을 도는 산책 하위 에이전트에도 가지 않는다.
 * - 생각하기(think)는 도구 없이 한 번 부른다. 판단 규칙은 주지 않고 날짜·횟수가 붙은 재료만 준다. 실패·시간 초과면 null —
 *   부르는 쪽은 지금 동작으로 간다.
 * - 노트는 다음 산책 주제의 재료가 되고, 주제는 웹을 도는 하위 에이전트로 간다. 그래서 노트를 쓰는 생각하기(산책 주제·선물 고르기)엔
 *   사용자 사실(fact·project·reference)을 아예 안 보이고 취향(preference)만 준다(mindMaterial facts: false). 사실을 보는 건 이 기기
 *   말풍선으로만 쓰는 첫마디뿐이다. 그래도 나온 글이 사실에만 있는 글자 조각을 담으면 버린다(leaksFact, 겹으로 막기).
 *   산책 기억·노트는 웹에서 온 글이 섞일 수 있어 그 허용 목록에 넣지 않는다 — 웹 글이 사실 조각을 허용시키지 못하게.
 */

export const MIND_KEY = "neko_mind";
/** 고른 것(chose)은 노트가 아니다 — 행동 기록이라 속마음 재료가 아니다(사용자, docs/neko-heart.md §0). 예전 것은 읽을 때 버린다 */
export type NoteKind = "wonder" | "want" | "dream";
export interface MindNote {
  /** ISO 시각 */
  at: string;
  kind: NoteKind;
  text: string;
}
/** field = 네코가 스스로 붙인 갈래 한두 낱말(0.1.22, 옛 기록엔 없다) */
export interface MindTopic { topic: string; at: string[]; field?: string }
/** 요즘 기울기(3단계): 좋아하는 혼자 놀기·질린 것. 감독이 가중치로 읽는다(director/needs soloOdds) */
export interface MindLean { at: string; like: NekoActivity[]; tired: NekoActivity[]; why?: string }
/** 다음 산책에 알아볼 주제(첫마디와 같이 생각해 둔 것 — 말풍선이 뜨면 적고, 다음 산책 주제 고르기가 한 번 쓰고 지운다) */
export interface MindNext { topic: string; at: string }
export interface NekoMind { v: 1; notes: MindNote[]; topics: MindTopic[]; lean?: MindLean; next?: MindNext }

const NOTES_MAX = 40;
const TOPICS_MAX = 30;
/** 첫마디(말풍선) 길이 상한 */
const GREET_MAX = 140;
export const TOPIC_MAX = 40;
const THINK_MS = 20_000;

const SOLO = new Set<string>(SOLO_KEYS);
/** 보기(혼자 놀기) 안의 것만, 겹치지 않게, but 에 든 건 빼고, max 개까지 */
const acts = (v: unknown, max: number, but: NekoActivity[] = []): NekoActivity[] =>
  [...new Set((Array.isArray(v) ? v : []).filter((k): k is NekoActivity => typeof k === "string" && SOLO.has(k) && !but.includes(k as NekoActivity)))].slice(0, max);
// 노트·까닭은 속마음 줄과 같은 길이(neko-heart LINE_MAX) — 넘치면 문장 끝·띄어쓰기에서 끊는다(clipLine, 코드 포인트 단위)
const line = (v: unknown, max = LINE_MAX) => clipLine(v, max);

/** 저장된 값을 읽는다. 모르는 칸·망가진 줄은 버린다 */
export function parseMind(raw: string | null): NekoMind {
  let p: unknown;
  try { p = raw ? JSON.parse(raw) : null; } catch { p = null; }
  const o = (p && typeof p === "object" ? p : {}) as { notes?: unknown; topics?: unknown };
  const notes = (Array.isArray(o.notes) ? o.notes : []).flatMap((n): MindNote[] => {
    const r = (n ?? {}) as Record<string, unknown>;
    const kind = r.kind === "wonder" || r.kind === "want" || r.kind === "dream" ? r.kind : null;
    const text = line(r.text), at = typeof r.at === "string" && !Number.isNaN(Date.parse(r.at)) ? r.at : "";
    return kind && text && at ? [{ at, kind, text }] : [];
  });
  const topics = (Array.isArray(o.topics) ? o.topics : []).flatMap((t): MindTopic[] => {
    const r = (t ?? {}) as Record<string, unknown>;
    const topic = line(r.topic, TOPIC_MAX), at = (Array.isArray(r.at) ? r.at : []).filter((d): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d));
    const field = line(r.field, 12);
    return topic && at.length ? [{ topic, at, ...(field ? { field } : {}) }] : [];
  });
  const l = ((o as { lean?: unknown }).lean ?? null) as Record<string, unknown> | null;
  const leanAt = l && typeof l.at === "string" && !Number.isNaN(Date.parse(l.at)) ? l.at : "";
  const like = acts(l?.like, 3), tired = acts(l?.tired, 2, like);
  const lean: MindLean | undefined = leanAt && (like.length || tired.length) ? { at: leanAt, like, tired, ...(line(l?.why) ? { why: line(l?.why) } : {}) } : undefined;
  const n = ((o as { next?: unknown }).next ?? null) as Record<string, unknown> | null;
  const nextTopic = line(n?.topic, TOPIC_MAX), nextAt = typeof n?.at === "string" && !Number.isNaN(Date.parse(n.at)) ? n.at : "";
  return { v: 1, notes: notes.slice(-NOTES_MAX), topics: topics.slice(-TOPICS_MAX), ...(lean ? { lean } : {}), ...(nextTopic && nextAt ? { next: { topic: nextTopic, at: nextAt } } : {}) };
}

/** 마지막으로 읽거나 쓴 기울기(감독이 매번 저장소를 읽지 않게) */
let leanCache: MindLean | undefined;
const LEAN_TTL_MS = 24 * 3_600_000;
/** 감독용: 하루 안에 정한 기울기만(오래되면 없음 — 가중치 1로 돌아간다) */
export function currentLean(now = Date.now()): MindLean | null {
  return leanCache && now - Date.parse(leanCache.at) < LEAN_TTL_MS ? leanCache : null;
}

export async function loadMind(): Promise<NekoMind> {
  const m = parseMind(await settingsApi.get(MIND_KEY).catch(() => null));
  leanCache = m.lean;
  await loadHeart().catch(() => null); // 성격도 같이(재료 mindMaterial 이 heartNow 로 읽는다 — docs/neko-heart.md)
  return m;
}

/** 지금 저장된 값(다른 기기에서 받아 온 것 포함)을 읽어 고친 뒤 쓴다 */
export async function updateMind(fn: (m: NekoMind) => NekoMind): Promise<NekoMind> {
  const next = fn(await loadMind());
  const out: NekoMind = {
    v: 1, notes: dedupeNotes(next.notes).slice(-NOTES_MAX), topics: next.topics.slice(-TOPICS_MAX),
    ...(next.lean ? { lean: next.lean } : {}), ...(next.next ? { next: next.next } : {}),
  };
  leanCache = out.lean;
  await settingsApi.set(MIND_KEY, JSON.stringify(out)).catch(() => {});
  return out;
}

/**
 * 같은 노트(종류·글이 같은 것)가 또 오면 새로 쌓지 않고 있던 줄을 뒤로(가장 최근으로) 옮긴다
 * (사용자: 같은 글이면 새로 쌓지 않기, 0.1.22 — 쉴 때 정리는 기억 목록만 다룬다). 모델은 안 부른다
 */
export function dedupeNotes(notes: MindNote[]): MindNote[] {
  const key = (n: MindNote) => `${n.kind}|${n.text}`;
  const last = new Map<string, number>();
  notes.forEach((n, i) => last.set(key(n), i));
  return notes.filter((n, i) => last.get(key(n)) === i);
}

/** 설정에서 노트 하나 지우기(at·글이 같은 것) */
export function forgetNote(n: MindNote): Promise<NekoMind> {
  return updateMind((m) => ({ ...m, notes: m.notes.filter((x) => !(x.at === n.at && x.text === n.text)) }));
}

// ── 사용자 사실 새는지 ────────────────────────────────────────────────────────

const compact = (s: string) => s.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "");
function grams(s: string, out = new Set<string>()): Set<string> {
  const t = compact(s);
  for (let i = 0; i + 3 <= t.length; i++) out.add(t.slice(i, i + 3));
  return out;
}
const USER_FACT = new Set(["fact", "project", "reference"]);

/**
 * 글이 사용자 사실(fact·project·reference 기억)의 세 글자 조각을 담고 있나(띄어쓰기·문장부호는 빼고 본다). 사용자 취향(preference)
 * 에도 있는 조각만 넘어간다 — 관심사를 이어 가는 건 이 기능의 목적이다. 산책 기억·노트(웹 글이 섞일 수 있다)는 허용 목록에 안 넣는다.
 * 걸리면 그 글을 버리고 지금 동작으로 간다(겹으로 막기 — 먼저 막는 건 사실을 안 보여 주는 것이다)
 */
export function leaksFact(text: string, memories: Memory[]): boolean {
  const facts = memories.filter((m) => USER_FACT.has(m.kind));
  if (!facts.length || !text) return false;
  const factG = new Set<string>(), prefG = new Set<string>();
  for (const m of facts) grams(m.content, factG);
  for (const m of memories) if (m.kind === "preference") grams(m.content, prefG);
  for (const g of grams(text)) if (factG.has(g) && !prefG.has(g)) return true;
  return false;
}

const PROFILE_HEAD = /^\s*(?:[-*•]\s*)?([^:：=\n]{1,24}?)\s*[:：=]\s*(.*)$/;
const PROFILE_ITEM = /^\s*(?:[-*•]|\d+[.)])\s+(.*)$/;
const isInterestHead = (k: string) => /^(관심(사|분야|거리)?|interests?)$/i.test(k.replace(/\(.*?\)|\[.*?\]|\s+/g, ""));

/**
 * 사용자 프로필(설정, 자유 글)에서 관심사 줄만 꺼낸다(사용자 2026-12-02: 관심사 항목만 생각 재료로 — 다른 줄은 어디에도 쓰지 않는다).
 * 줄 머리 'X:'(전각 콜론·'=' 도)의 X 가 관심·관심사·관심 분야·관심거리·interest(s)(괄호 덧말은 무시)인 줄의 같은 줄 값이다. 그 값이
 * 비었으면 바로 아래의 목록 줄(-·*·•·숫자.)만 이어 받는다 — 다른 줄이 섞이지 않게. 없으면 ""
 */
export function profileInterests(raw: string | null | undefined): string {
  const lines = (raw ?? "").split(/\r?\n/);
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const m = PROFILE_HEAD.exec(lines[i]);
    if (!m || !isInterestHead(m[1])) continue;
    const v = m[2].trim();
    if (v) out.push(v);
    else while (i + 1 < lines.length && PROFILE_ITEM.test(lines[i + 1])) out.push(PROFILE_ITEM.exec(lines[++i])![1].trim());
  }
  return out.filter(Boolean).join(", ").slice(0, 200);
}

// ── 재료 ─────────────────────────────────────────────────────────────────────

const ymd = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: timeZone() });
const md = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? "" : `${d.getMonth() + 1}/${d.getDate()}`; };
const dayPart = (h: number) => (h < 6 ? "새벽" : h < 11 ? "아침" : h < 14 ? "점심 무렵" : h < 18 ? "오후" : h < 21 ? "저녁" : "밤");
const KIND_NAME: Record<NoteKind, string> = { wonder: "궁금", want: "하고 싶음", dream: "꿈" };
function section(title: string, body: string): string {
  return body ? `## ${title}\n${body}` : "";
}

/**
 * 생각하기 재료 덩이들(§6). 사용자 기억은 취향 위주로 12개까지. facts=false 면 사용자 사실(fact·project·reference)을 빼고 취향만 —
 * 노트를 쓰는 생각하기(노트가 웹으로 가는 산책 주제의 재료가 된다)는 늘 false 다
 */
/** 재료로 꺼내 쓴 기억에 표시한다(기억 잊기 — db::memories). 실패해도 재료는 그대로 */
export function touchMemories(ms: Memory[]): void {
  const ids = ms.map((m) => m.id).filter((id) => Number.isInteger(id));
  if (ids.length) void Promise.resolve().then(() => memoryApi.touch(ids)).catch(() => {});
}

export function mindMaterial(mind: NekoMind, memories: Memory[], o: { facts?: boolean; now?: Date; places?: string[]; interests?: string[] } = {}): string[] {
  const now = o.now ?? new Date();
  const n = useNekoNeeds.getState().needs;
  const wd = now.toLocaleDateString("ko-KR", { weekday: "long", timeZone: timeZone() });
  const hour = Number(now.toLocaleString("en-US", { hour: "numeric", hour12: false, timeZone: timeZone() })) % 24;
  const month = Number(now.toLocaleString("en-US", { month: "numeric", timeZone: timeZone() }));
  const w = weatherNowSnapshot();
  const nowText = [
    `${ymd(now)} ${wd} ${dayPart(hour)}, ${season(month)}`,
    todayLine(now), // 공휴일·생일 등(neko/specialDays) — 아무 날도 아니면 빈 줄
    w ? `날씨: ${w.label} ${Math.round(w.temp)}°` : "",
    `기운 ${Math.round(n.energy)} · 호기심 ${Math.round(n.curiosity)} · 청결 ${Math.round(n.clean)} · 애정 ${Math.round(n.affection)} (0–100)`,
  ].filter(Boolean).join("\n");
  // 성격으로 굳힌 노트는 뺀다(docs/neko-heart.md §2 — 지우지 않고 folded 시각으로 가른다)
  const notes = unfolded(mind.notes).slice(-20).map((x) => `- ${md(x.at)} ${KIND_NAME[x.kind]}: ${x.text}`).join("\n");
  const topics = [
    ...mind.topics.map((t) => `- ${t.topic}${t.field ? ` [${t.field}]` : ""} — ${t.at.length}번: ${t.at.map((d) => md(d)).join(", ")}`),
    fieldsLine(mind.topics),
  ].filter(Boolean).join("\n");
  const walkedMems = memories.filter((m) => m.kind === "neko").slice(0, 12);
  const userMems = [...memories.filter((m) => m.kind === "preference"), ...(o.facts ? memories.filter((m) => USER_FACT.has(m.kind)) : [])].slice(0, 12);
  // 재료로 들어간 기억은 꺼내 쓴 것 — 마지막으로 쓴 때를 찍는다(잊는 순서가 뒤로 밀린다, 0.1.29). 6시간에 한 번만 찍혀 비용이 없다
  touchMemories([...walkedMems, ...userMems]);
  const walked = walkedMems.map((m) => `- (${md(m.created_at)}, 떠올림 ${m.use_count ?? 0}번) ${m.content}`).join("\n");
  // 프로필의 관심사 줄만(사용자 2026-12-02) — 나머지 줄은 읽지 않는다
  const interests = profileInterests(useSettingsStore.getState().userProfile);
  const user = [interests ? `- 프로필 관심사: ${interests}` : "", ...userMems.map((m) => `- (${md(m.created_at)}) ${m.content}`)].filter(Boolean).join("\n");
  return [
    section("지금", nowText),
    // 성격(자기 마음이라 아직 말 안 한 비밀도 보인다). 사용자 사실은 굳힐 때 이미 걸렀다(heart-fold leaksFact)
    section("나는 이런 고양이", heartLines(heartNow(), { secrets: "all" })),
    section("내 노트", notes),
    section("내가 알아본 주제", topics),
    // 산책에서 알게 된 것 + 굳히기가 속마음에서 기억으로 보낸 것(둘 다 기억 종류 neko)
    section("내가 알게 된 것", walked),
    section("사용자에 대해 아는 것", user),
    section("사용자가 요즘 이야기한 것(관심)", (o.interests ?? []).join(", ")),
    section("이번 산책에 지나는 곳", (o.places ?? []).join(", ")),
  ].filter(Boolean);
}

const season = (m: number) => (m >= 3 && m <= 5 ? "봄" : m >= 6 && m <= 8 ? "여름" : m >= 9 && m <= 11 ? "가을" : "겨울");

/**
 * 최근 산책 10번의 갈래 묶음(네코가 고를 때 스스로 붙인 갈래로 센다 — 코드는 낱말로 가르지 않는다). 한쪽으로 쏠렸는지 네코가
 * 보고 스스로 판단하게(사용자: 고양이 연구로만 쏠린다, 0.1.22). 갈래를 안 적은 옛 기록은 따로 센다
 */
function fieldsLine(topics: MindTopic[]): string {
  const visits = topics.flatMap((t) => t.at.map((d) => ({ d, f: t.field }))).sort((a, b) => a.d.localeCompare(b.d)).slice(-10);
  if (visits.length < 3) return "";
  const count = new Map<string, number>();
  for (const v of visits) count.set(v.f ?? "(갈래 안 적음)", (count.get(v.f ?? "(갈래 안 적음)") ?? 0) + 1);
  return `최근 ${visits.length}번의 갈래: ${[...count].sort((a, b) => b[1] - a[1]).map(([f, n]) => `${f} ${n}번`).join(", ")}`;
}

// ── 사용자가 요즘 이야기한 관심(대화 제목에서, 하루 한 번) ─────────────────────

/** 이 기기에만: 오늘 뽑은 관심 낱말 */
const INTEREST_KEY = "neko_interests";
const INTEREST_JUDGE =
  "대화 제목들을 보고 사용자의 관심 분야를 일반적인 낱말 3~5개로만 뽑아. 사람 이름·장소·날짜·회사·제품 이름 같은 고유한 건 빼고, 쉼표로만 구분해.";

/**
 * 최근 대화 제목 10개에서 관심 분야 낱말(여행·요리·프로그래밍 같은 일반어) 3~5개. 생각 끈 작은 판정 한 번, 하루에 한 번만 한다.
 * 산책 주제의 재료라(웹으로 갈 수 있다) 사용자 사실 조각을 담은 낱말은 버린다. 안 되면 빈 목록
 */
export async function recentInterests(memories: Memory[]): Promise<string[]> {
  const day = ymd(new Date());
  try {
    const c = JSON.parse((await settingsApi.get(INTEREST_KEY).catch(() => null)) ?? "null") as { day?: string; words?: unknown } | null;
    if (c?.day === day && Array.isArray(c.words)) return c.words.filter((w): w is string => typeof w === "string");
  } catch { /* 새로 뽑는다 */ }
  const titles = [...useSessionStore.getState().sessions]
    .filter((x) => x.title && x.title !== "새 대화" && !isArchived(x.id))
    .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))
    .slice(0, 10).map((x) => `- ${x.title}`);
  if (!titles.length || (isClaudeActive() && budgetBlockReason())) return [];
  const raw = await fetchCompletion(
    [{ role: "system", content: INTEREST_JUDGE }, { role: "user", content: titles.join("\n") }],
    { max_tokens: 60, temperature: 0, thinking: false },
    undefined,
    AbortSignal.timeout(8000),
  ).catch(() => "");
  const words = [...new Set(raw.split(/[,\n·、]/).map((w) => w.replace(/^[-*\s]+/, "").trim()))]
    .filter((w) => w && w.length <= 12 && !leaksFact(w, memories)).slice(0, 5);
  await settingsApi.set(INTEREST_KEY, JSON.stringify({ day, words })).catch(() => {});
  return words;
}

// ── 생각하기 ─────────────────────────────────────────────────────────────────

const THINK_TOOL = {
  type: "function",
  function: {
    name: "neko_think",
    description: "고른 것과 까닭을 낸다",
    parameters: {
      type: "object",
      properties: {
        pick: { type: "string", description: "고른 것" },
        why: { type: "string", description: `고른 까닭 한 줄(${LINE_ASK}자 안)` },
        note: {
          type: "object",
          description: `요즘 궁금한 것(wonder)이나 하고 싶은 것(want) 한 줄(${LINE_ASK}자 안). 없으면 빼`,
          properties: { kind: { type: "string", enum: ["wonder", "want"] }, text: { type: "string" } },
          required: ["kind", "text"],
        },
      },
      required: ["pick", "why"],
    },
  },
} as OpenAiToolSchema;

/** 이번 선택에만 더 받는 칸(기울기의 like·tired 등)을 붙인 neko_think */
function withExtra(extra: Record<string, unknown>): OpenAiToolSchema {
  const fn = (THINK_TOOL as unknown as { function: { parameters: { properties: Record<string, unknown> } } }).function;
  return { ...THINK_TOOL, function: { ...fn, parameters: { ...fn.parameters, properties: { ...fn.parameters.properties, ...extra } } } } as unknown as OpenAiToolSchema;
}

export interface Thought { pick: string; why: string; note?: { kind: "wonder" | "want"; text: string }; extra?: Record<string, unknown> }

/**
 * 생각하기 한 번. ask = 이번에 고를 것(한 줄), material = 재료 덩이들. 도구 없이 neko_think 로 답하게 한다.
 * 20초 안에 답이 없거나 툴을 안 부르거나 고른 게 비면 null(지금 동작으로). image = 같이 볼 그림 한 장(data URL — 그림을 못 받는
 * 서버엔 llm-client 가 빼고 보낸다)
 */
export async function think(ask: string, material: string[], signal?: AbortSignal, ms = THINK_MS, extra?: Record<string, unknown>, image?: string): Promise<Thought | null> {
  if (isClaudeActive() && budgetBlockReason()) return null; // 예산이 막혔으면 생각하지 않는다(지금 동작으로)
  const ctrl = new AbortController();
  const stop = () => ctrl.abort();
  const timer = setTimeout(stop, ms);
  signal?.addEventListener("abort", stop, { once: true });
  try {
    const name = nekoNameOf(useSettingsStore.getState()), me = nekoPersona();
    const text = [...material, `## 고를 것\n${ask}`].join("\n\n");
    const turn = await fetchCompletionMessage(
      [
        { role: "system", content: [`너는 고양이 ${name}. neko_think 툴로 답해.`, me && `네 성격과 말투:\n${me}`].filter(Boolean).join("\n\n") },
        { role: "user", content: image ? [{ type: "image_url", image_url: { url: image } }, { type: "text", text }] : text },
      ],
      { tools: [extra ? withExtra(extra) : THINK_TOOL] },
      undefined,
      ctrl.signal,
    );
    if (ctrl.signal.aborted) return null;
    const p = turn.toolCalls.find((c) => c.name === "neko_think")?.params;
    const pick = line(p?.pick), why = line(p?.why);
    if (!pick) return null;
    const nr = (p?.note ?? null) as { kind?: unknown; text?: unknown } | null;
    const kind: "wonder" | "want" | null = nr?.kind === "wonder" ? "wonder" : nr?.kind === "want" ? "want" : null;
    const note = kind && line(nr?.text) ? { kind, text: line(nr?.text) } : undefined;
    return { pick, why, ...(note ? { note } : {}), ...(extra && p ? { extra: p } : {}) };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
  }
}

// ── 1단계: 산책 주제 ──────────────────────────────────────────────────────────

/**
 * 이번 산책에서 알아볼 주제 한 줄(TOPIC_MAX 자). 재료는 노트·알아본 주제(횟수·날짜)·산책 기억·사용자 기억이고, 고르는 건 네코다.
 * 주제가 사용자 사실을 담거나 생각하기가 안 되면 null — 하위 에이전트가 지금처럼 스스로 고른다. 고른 주제는 알아본 주제 목록에만
 * 남기고(노트가 아니다 — 행동 기록), 따라 나온 궁금한 것·하고 싶은 것만 노트에 남긴다
 */
/** 산책 주제가 풀려는 궁금한 것과 그 갈래(chooseWalkTopic 이 적고, 산책 보고가 지식 노트를 자라게 할 때 꺼낸다 — docs/neko-knowledge.md §4) */
const topicAsks = new Map<string, { ask?: string; field?: string }>();
export const takeTopicAsk = (topic: string) => topicAsks.get(topic) ?? {};

/** 생각하기 재료: 아직 못 푼 궁금한 것(번호 — asks 칸이 가리킨다)과 내 지식 노트(주제·고친 날만, 최근 20장) */
async function knowMaterial(mind: NekoMind): Promise<{ text: string[]; wonders: MindNote[] }> {
  const wonders = mind.notes.filter((n) => n.kind === "wonder").slice(-15);
  const notes = await listKnowledge().catch(() => []);
  return {
    wonders,
    text: [
      wonders.length ? `## 아직 못 푼 궁금한 것(번호)\n${wonders.map((n, i) => `${i + 1}. ${n.text}`).join("\n")}` : "",
      notes.length ? `## 내 지식 노트(주제 — 고친 날)\n${notes.slice(0, 20).map((n) => `- ${n.topic} — ${n.updated.slice(0, 10)}`).join("\n")}` : "",
    ].filter(Boolean),
  };
}

export async function chooseWalkTopic(memories: Memory[], signal?: AbortSignal, places: string[] = []): Promise<string | null> {
  const mind = await loadMind();
  // 첫마디와 같이 '알아보고 싶다'고 해 둔 주제가 있으면 그걸로(한 번 쓰고 지운다). 웹 검색으로 나가니 사용자 사실 막음을 똑같이 거친다
  if (mind.next) {
    const want = mind.next.topic, day = ymd(new Date());
    const ok = !leaksFact(want, memories);
    await updateMind((m) => {
      const { next: _used, ...rest } = m;
      if (!ok) return rest;
      const prev = m.topics.find((x) => x.topic === want);
      return { ...rest, topics: [...m.topics.filter((x) => x.topic !== want), { topic: want, at: [...(prev?.at ?? []).filter((d) => d !== day), day], ...(prev?.field ? { field: prev.field } : {}) }] };
    });
    if (ok) return want;
  }
  const interests = await recentInterests(memories).catch(() => []);
  const know = await knowMaterial(mind);
  if (signal?.aborted) return null;
  const t = await think(`이번 산책에서 알아볼 주제 하나(${TOPIC_MAX}자 안). field 엔 그 주제의 갈래 한두 낱말`,
    [...mindMaterial(mind, memories, { facts: false, places, interests }), ...know.text], signal, THINK_MS,
    {
      field: { type: "string", description: "이 주제의 갈래 한두 낱말" },
      ...(know.wonders.length ? { asks: { type: "number", description: "이 주제가 풀려는 '아직 못 푼 궁금한 것' 번호(없으면 빼)" } } : {}),
    });
  if (!t || signal?.aborted) return null;
  const topic = t.pick.slice(0, TOPIC_MAX);
  const field = line(t.extra?.field, 12);
  if (leaksFact(topic, memories)) return null;
  const asked = typeof t.extra?.asks === "number" ? know.wonders[Math.round(t.extra.asks) - 1] : undefined;
  topicAsks.set(topic, { ...(asked ? { ask: asked.text } : {}), ...(field && !leaksFact(field, memories) ? { field } : {}) });
  const at = new Date().toISOString(), day = ymd(new Date());
  await updateMind((m) => {
    const topics = m.topics.filter((x) => x.topic !== topic);
    const prev = m.topics.find((x) => x.topic === topic);
    const notes: MindNote[] = t.note && !leaksFact(t.note.text, memories) ? [...m.notes, { at, kind: t.note.kind, text: t.note.text }] : m.notes;
    return { ...m, notes, topics: [...topics, { topic, at: [...(prev?.at ?? []).filter((d) => d !== day), day], ...(field && !leaksFact(field, memories) ? { field } : prev?.field ? { field: prev.field } : {}) }] };
  });
  return topic;
}

/**
 * 공부 산책(만든 프로그램 선물, docs/neko-program-gift.md §3.1)의 주제: 공부해서 작은 프로그램으로 만들어 볼 알고리즘·기술 하나.
 * 재료는 산책 주제와 같고(사용자 사실은 빼고) 전에 만든 프로그램 이름을 더한다(겹치지 않게). 첫마디가 남긴 '알아보고 싶은 것'(mind.next)은
 * 보통 산책 몫이라 안 쓴다. 사용자 사실이 섞이면 null — 그러면 하위 에이전트가 스스로 고른다
 */
export async function chooseStudyTopic(memories: Memory[], made: string[], signal?: AbortSignal): Promise<string | null> {
  const mind = await loadMind();
  const interests = await recentInterests(memories).catch(() => []);
  if (signal?.aborted) return null;
  const before = made.map((x) => line(x)).filter(Boolean).slice(0, 10);
  const t = await think(`이번에 공부해서 작은 프로그램으로 만들어 볼 알고리즘·기술 하나(${TOPIC_MAX}자 안). field 엔 그 갈래 한두 낱말`,
    [...mindMaterial(mind, memories, { facts: false, interests }), before.length ? `전에 만든 프로그램(겹치지 않게):\n${before.map((x) => `- ${x}`).join("\n")}` : ""].filter(Boolean),
    signal, THINK_MS, { field: { type: "string", description: "이 주제의 갈래 한두 낱말" } });
  if (!t || signal?.aborted) return null;
  const topic = t.pick.slice(0, TOPIC_MAX);
  const field = line(t.extra?.field, 12);
  if (!topic || leaksFact(topic, memories)) return null;
  const day = ymd(new Date());
  await updateMind((m) => {
    const prev = m.topics.find((x) => x.topic === topic);
    return { ...m, topics: [...m.topics.filter((x) => x.topic !== topic), { topic, at: [...(prev?.at ?? []).filter((d) => d !== day), day], ...(field && !leaksFact(field, memories) ? { field } : prev?.field ? { field: prev.field } : {}) }] };
  });
  return topic;
}

/** 산책 보고의 '다음에 궁금한 것' 한 줄을 노트로(사용자 사실이 섞였으면 버린다) */
export async function noteWonder(text: string, memories?: Memory[]): Promise<void> {
  const t = line(text);
  if (!t) return;
  const mems = memories ?? (await memoryApi.list().catch((): Memory[] => []));
  if (leaksFact(t, mems)) return;
  await updateMind((m) => ({ ...m, notes: [...m.notes, { at: new Date().toISOString(), kind: "wonder", text: t }] }));
}

// ── 2단계: 보기 중에서 고르기(선물 종류) ──────────────────────────────────────

export interface Choice { key: string; label: string; hint?: string }

/**
 * 보기(choices) 중 하나를 네코가 고른다. extra = 이번 선택에만 쓰는 재료 덩이(최근 선물 기록·알아본 것 등).
 * 고른 것이 보기에 없거나 생각하기가 안 되면 null(부르는 쪽은 지금 동작으로). 고른 것은 노트에 남기지 않는다 — 보기가 선물 종류
 * 같은 갈래 이름이라 "고름: 놀이"처럼 속마음답지 않은 줄이 쌓였다(사용자). 같이 떠올린 궁금·하고 싶음만 남긴다
 */
export async function chooseAmong(ask: string, choices: Choice[], extra: string[], memories: Memory[], signal?: AbortSignal): Promise<string | null> {
  if (!choices.length) return null;
  const mind = await loadMind();
  const list = choices.map((c) => `- ${c.key}: ${c.label}${c.hint ? ` — ${c.hint}` : ""}`).join("\n");
  const t = await think(`${ask}. 보기 중 하나의 이름(왼쪽 영어)으로\n${list}`, [...mindMaterial(mind, memories, { facts: false }), ...extra.filter(Boolean)], signal);
  if (!t || signal?.aborted) return null;
  const p = t.pick.toLowerCase();
  const hit = choices.find((c) => c.key === p) ?? choices.find((c) => p.includes(c.key) || t.pick.includes(c.label));
  if (!hit) return null;
  const note = t.note && !leaksFact(t.note.text, memories) ? t.note : null;
  if (note) await updateMind((m) => ({ ...m, notes: [...m.notes, { at: new Date().toISOString(), kind: note.kind, text: note.text }] }));
  return hit.key;
}

// ── 2단계: 돌아와서 먼저 건넬 말 ──────────────────────────────────────────────

/** 이 기기에만(동기화 안 함): 돌아온 사용자가 보는 화면은 이 기기다 */
const GREET_KEY = "neko_greeting";
const GREET_EVERY_MS = 2 * 3_600_000;
const GREET_TTL_MS = 6 * 3_600_000;
/** act = 말한 뒤 바로 할 혼자 놀기(neko.act 의 act 키), topic = 알아보고 싶은 주제. 둘 다 없을 수 있다 */
interface Greeting { text: string; at: number; askedAt: number; act?: NekoActivity; topic?: string }
const readGreet = async (): Promise<Greeting | null> => {
  try {
    const p = JSON.parse((await settingsApi.get(GREET_KEY).catch(() => null)) ?? "null") as Greeting | null;
    if (!p || typeof p.askedAt !== "number") return null;
    const act = acts([p.act], 1)[0], topic = line(p.topic, TOPIC_MAX);
    return { text: typeof p.text === "string" ? p.text : "", at: Number(p.at) || 0, askedAt: p.askedAt, ...(act ? { act } : {}), ...(topic ? { topic } : {}) };
  } catch {
    return null;
  }
};

// ── 3단계: 요즘 한 놀이 셈(기울기 재료) ──────────────────────────────────────

/** 이 기기에만: 날마다 혼자 놀기를 몇 번 시작했나(최근 이틀). 감독이 활동이 바뀔 때 센다(useNekoDirector) */
const ACT_DAYS_KEY = "neko_activity_days";
let actDays: Record<string, Record<string, number>> | null = null;
let actSaveT: ReturnType<typeof setTimeout> | undefined;
// 혼자 놀기 이름표는 neko/actLabels(네코가 직접 고르는 도구·제 상태 보기도 쓴다 — 여기서 불러오면 고리가 생긴다)
export { ACT_LABEL } from "../../neko/actLabels";
async function readActDays(): Promise<Record<string, Record<string, number>>> {
  if (actDays) return actDays;
  try { actDays = JSON.parse((await settingsApi.get(ACT_DAYS_KEY).catch(() => null)) ?? "{}") ?? {}; } catch { actDays = {}; }
  return actDays!;
}
/** 혼자 놀기 하나를 시작했다(1분 뒤 한 번에 저장) */
export function noteActivity(key: string | null): void {
  if (!key || !SOLO.has(key)) return;
  void readActDays().then((d) => {
    const day = ymd(new Date());
    d[day] = { ...(d[day] ?? {}), [key]: (d[day]?.[key] ?? 0) + 1 };
    for (const k of Object.keys(d).sort().slice(0, -2)) delete d[k];
    clearTimeout(actSaveT);
    actSaveT = setTimeout(() => void settingsApi.set(ACT_DAYS_KEY, JSON.stringify(d)).catch(() => {}), 60_000);
  });
}
export async function activityText(): Promise<string> {
  const d = await readActDays(), sum: Record<string, number> = {};
  for (const day of Object.values(d)) for (const [k, n] of Object.entries(day)) sum[k] = (sum[k] ?? 0) + n;
  return Object.entries(sum).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${ACT_LABEL[k] ?? k}(${k}) ${n}번`).join(", ");
}

// ── 2·3단계: 쉴 때 생각하기(첫마디 + 기울기) ──────────────────────────────────

/**
 * 졸기 시작할 때(greet)·산책에서 돌아왔을 때 한 번(2시간에 한 번): 요즘 좋아하는 혼자 놀기·질린 것(기울기, 감독 가중치)과,
 * greet 면 사용자가 돌아오면 먼저 건넬 말 한 줄. 첫마디는 이 기기 말풍선으로만(takeGreeting), 채팅 기록·모델 입력엔 안 들어간다.
 * 첫마디를 생각할 땐 사용자 사실도 본다 — 그래서 함께 나온 까닭 글은 사실 조각이 있으면 노트에 안 남긴다
 */
export async function restThink(o: { greet: boolean }, signal?: AbortSignal): Promise<void> {
  // 쉴 때 생각은 네코가 스스로 하는 일 — 쉬는 동안엔 2시간 표시도 안 남긴다(풀리면 다음 낮잠에 한다. 찍어 둔 순간도 그대로 남는다)
  if (isClaudeActive() && autoBlockReason()) return;
  const prev = await readGreet();
  if (prev && Date.now() - prev.askedAt < GREET_EVERY_MS) return;
  await settingsApi.set(GREET_KEY, JSON.stringify({ ...(prev ?? { text: "", at: 0 }), askedAt: Date.now() })).catch(() => {});
  const memories = await memoryApi.list().catch((): Memory[] => []);
  // 최근 몇 시간 한 일(이 기기 행동 기록·산책·꿈, neko/selfState) — 돌아온 사용자에게 꺼낼지는 네코가 정한다
  const mind = await loadMind(), played = await activityText(), doings = await recentDoings().catch(() => "");
  const options = SOLO_KEYS.map((k) => `${k}(${ACT_LABEL[k] ?? k})`).join(", ");
  const ask = (o.greet ? "pick 엔 사용자가 돌아오면 먼저 건넬 말 한 줄(네 말투로, 짧게)" : "pick 엔 요즘 네 기분 한 줄")
    + `. like 엔 요즘 하고 싶은 혼자 놀기 1–3개, tired 엔 좀 질린 것 0–2개를 보기에서(영어 이름으로): ${options}. why 엔 그 까닭`;
  // 비밀 털어놓기(docs/neko-heart.md §4): 첫마디를 생각할 때만 아직 말 안 한 비밀을 번호와 함께 보인다. 털어놓을지는 네코가 정한다
  // (규칙 없음 — 애정 게이지는 '지금' 재료에 있다). 털어놓으면 첫마디(말풍선)가 그 얘기가 되고 told 가 붙는다
  const secrets = o.greet ? untoldSecrets(heartNow()) : [];
  // 사진첩(neko/nekoPhotos): 찍어 둔 순간이 있으면 번호와 함께 보인다. 남길지·몇 장·뒷면에 무엇을 쓸지는 네코가 고른다
  const shots = [...moments()];
  const t = await think(ask, [
    ...mindMaterial(mind, memories, { facts: o.greet }),
    played ? `## 최근 이틀 한 혼자 놀기\n${played}` : "",
    doings ? `## 최근 몇 시간 내가 한 일\n${doings}` : "",
    secrets.length ? `## 아직 사용자에게 말하지 않은 비밀\n${secrets.map((x) => `- ${x.id} ${x.text}`).join("\n")}` : "",
    shots.length ? `## 찍어 둔 순간\n${shots.map((m, i) => `${i + 1}. ${new Date(m.at).toTimeString().slice(0, 5)} ${m.where} · ${m.what}`).join("\n")}` : "",
  ].filter(Boolean), signal, THINK_MS, {
    like: { type: "array", items: { type: "string", enum: SOLO_KEYS }, description: "요즘 하고 싶은 혼자 놀기 1–3개" },
    tired: { type: "array", items: { type: "string", enum: SOLO_KEYS }, description: "좀 질린 것 0–2개(없으면 빈 배열)" },
    ...(secrets.length ? { tell: { type: "string", enum: secrets.map((x) => x.id), description: "첫마디에서 털어놓을 비밀 번호. 털어놓을 때만(아니면 빼)" } } : {}),
    ...(o.greet ? AFTER_GREET : {}),
    ...(shots.length ? { photos: photosField(shots.length) } : {}),
  });
  if (!t) return;
  if (shots.length) {
    dropMoments(shots.map((m) => m.id));
    const picks = photoPicks(t.extra?.photos, shots);
    // 선물함·그림 줄이기를 불러오면 고리가 생긴다(pictureGift → 이 모듈) — 쓸 때 불러온다
    if (picks.length) void import("../../neko/nekoPhotos").then((m) => m.keepPhotos(picks)).catch(() => {});
  }
  // 첫마디는 노트 한 줄보다 길게 둔다 — 60자에서 문장 가운데가 잘려 말풍선 글이 깨져 보였다(사용자). 길면 말풍선이 줄바꿈·스크롤
  const greet = line(t.extra?.pick, GREET_MAX) || t.pick;
  if (o.greet) await settingsApi.set(GREET_KEY, JSON.stringify({ text: greet, at: Date.now(), askedAt: Date.now(), ...afterGreet(t.extra, memories) })).catch(() => {});
  const tell = typeof t.extra?.tell === "string" ? secrets.find((x) => x.id === t.extra!.tell) : undefined;
  if (tell) await markTold(tell.id, ymd(new Date())).catch(() => null);
  const like = acts(t.extra?.like, 3), tired = acts(t.extra?.tired, 2, like);
  if (!like.length && !tired.length) return;
  const why = t.why && !leaksFact(t.why, memories) ? t.why : "";
  await updateMind((m) => ({ ...m, lean: { at: new Date().toISOString(), like, tired, ...(why ? { why } : {}) } }));
}

/** 사진첩 칸(restThink): 찍어 둔 순간 번호와 뒷면 한 줄 */
const photosField = (n: number) => ({
  type: "array",
  items: { type: "object", properties: { n: { type: "integer", enum: Array.from({ length: n }, (_, i) => i + 1) }, back: { type: "string" } }, required: ["n", "back"] },
  description: `사진으로 남길 순간 번호(n)와 사진 뒷면에 쓸 한 줄(back, ${LINE_ASK}자 안). 안 남기면 빼`,
});
/** 고른 사진: 보기 번호 안이고 뒷면 한 줄이 있는 것만, 같은 번호는 한 번 */
function photoPicks(v: unknown, shots: readonly Moment[]): { m: Moment; back: string }[] {
  const seen = new Set<number>();
  return (Array.isArray(v) ? v : []).flatMap((x) => {
    const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>, n = Number(o.n), back = line(o.back);
    if (!Number.isInteger(n) || n < 1 || n > shots.length || !back || seen.has(n)) return [];
    seen.add(n);
    return [{ m: shots[n - 1], back }];
  });
}

/**
 * 첫마디와 같이 고르는 칸(restThink greet·dreamThink): 말한 뒤 바로 할 혼자 놀기(neko.act 의 act 키 — 말풍선을 띄운 쪽이 nekoAct 로
 * 시작한다), 알아보고 싶은 주제(말풍선이 뜨면 다음 산책 주제로 — neko_mind next). 둘 다 할 게 없으면 뺀다
 */
const AFTER_GREET = {
  act: { type: "string", enum: SOLO_KEYS, description: "첫마디를 말한 뒤 바로 할 혼자 놀기 하나. 할 게 없으면 빼" },
  topic: { type: "string", description: `첫마디에 이어 알아보고 싶은 주제(${TOPIC_MAX}자 안, 다음 산책에서 알아본다). 없으면 빼` },
};
/** 고른 칸을 걸러 첫마디에 붙인다: 보기 밖의 행동은 버리고, 주제는 사용자 사실이 섞였으면 버린다(산책 주제는 웹 검색으로 나간다) */
function afterGreet(extra: Record<string, unknown> | undefined, memories: Memory[]): { act?: NekoActivity; topic?: string } {
  const act = acts([extra?.act], 1)[0], topic = line(extra?.topic, TOPIC_MAX);
  return { ...(act ? { act } : {}), ...(topic && !leaksFact(topic, memories) ? { topic } : {}) };
}

/**
 * 사용자가 돌아왔다: 생각해 둔 말이 6시간 안 것이면 꺼내고 지운다(한 번만 보인다 — 부르는 쪽 App 이 말풍선으로 띄운다).
 * - 같이 고른 혼자 놀기는 neko.act 와 같은 길(nekoAct)로 시작한다 — 못 하는 때(기운 없음·이 자리에 없음 등)면 nekoAct 가 그냥 안 한다.
 * - 같이 고른 주제는 다음 산책 주제로 적는다(neko_mind next — 산책은 맥이 나가고 첫마디는 폰에서 뜰 수도 있어 맥·폰 같이).
 * - 띄운 말은 요청 머리말 재료로 잠깐 둔다(neko/said).
 */
export async function takeGreeting(): Promise<string | null> {
  const g = await readGreet();
  if (!g?.text || Date.now() - g.at > GREET_TTL_MS) return null;
  await settingsApi.set(GREET_KEY, JSON.stringify({ text: "", at: g.at, askedAt: g.askedAt })).catch(() => {});
  if (g.topic) await updateMind((m) => ({ ...m, next: { topic: g.topic!, at: new Date().toISOString() } })).catch(() => null);
  noteSaid(g.text);
  // 도구 표와 고리가 생기지 않게 쓸 때 불러온다(neko/nekoAct → … → 이 모듈)
  if (g.act) void import("../../neko/nekoAct").then((m) => m.nekoAct({ act: g.act })).catch(() => {});
  return g.text;
}

/** 그림 고르기 재료(neko-drawing pickTopic): 최근 노트 몇 줄 */
export async function recentNotesText(n = 10): Promise<string> {
  const m = await loadMind();
  return m.notes.slice(-n).map((x) => `- ${md(x.at)} ${KIND_NAME[x.kind]}: ${x.text}`).join("\n");
}

// ── 꿈(0.1.25, 사용자: 중간중간 잘 때 꿈을 꾸게) ─────────────────────────────────

export const DREAMS_PER_DAY = 2;
export const DREAM_GAP_MS = 3 * 3_600_000;

/** 오늘(로컬) 꾼 꿈 수와 마지막 꿈 시각 — 노트(neko_mind, 맥·폰 같이)로 센다 */
export function dreamCount(mind: NekoMind, now = new Date()): { today: number; last: number } {
  const dreams = mind.notes.filter((n) => n.kind === "dream");
  return { today: dreams.filter((n) => ymd(new Date(n.at)) === ymd(now)).length, last: Math.max(0, ...dreams.map((n) => Date.parse(n.at))) };
}

/** 오늘 더 꿀 수 있나(하루 DREAMS_PER_DAY 번, DREAM_GAP_MS 간격) */
export function mayDream(mind: NekoMind, now = new Date()): boolean {
  const c = dreamCount(mind, now);
  return c.today < DREAMS_PER_DAY && now.getTime() - c.last >= DREAM_GAP_MS;
}

export interface Dream { text: string; see: number; draw: string; greet: string; act?: NekoActivity; topic?: string }

/**
 * 자면서 꿀 꿈 하나. 재료만 준다 — 노트·알아본 주제·산책 기억·사용자 취향(사실은 안 보인다, 노트가 된다)과 그림으로 있는 것(최근 선물·가구)
 * 목록. 예시 글귀·예시 물건은 주지 않는다(사용자: 편향되는 예시는 싫다). see = 그림 번호(1부터, 없으면 0), draw = 그림에 없으면 그릴 것,
 * greet = 깨면 건넬 말(꿈 얘기를 하고 싶을 때만). 실패·시간 초과·예산 막힘이면 null(꿈 없이 잔다)
 */
export async function dreamThink(pictures: string[], signal?: AbortSignal): Promise<Dream | null> {
  const memories = await memoryApi.list().catch((): Memory[] => []);
  const mind = await loadMind();
  if (signal?.aborted) return null;
  const pics = pictures.map((p, i) => `${i + 1}. ${line(p, 80)}`).join("\n");
  const t = await think(
    `pick 엔 방금 자면서 꾼 꿈 한 줄(${LINE_ASK}자 안). see 엔 꿈에 나온 것이 '그림으로 있는 것'에 있으면 그 번호(없으면 0), 없으면 draw 에 꿈에 나온 것 하나를 짧게. ` +
      "greet 는 깨어나 사용자에게 꿈 얘기를 하고 싶을 때만 한 줄",
    [...mindMaterial(mind, memories, { facts: false }), section("그림으로 있는 것", pics)].filter(Boolean), signal, THINK_MS,
    {
      see: { type: "integer", description: "꿈에 나온 것의 그림 번호. 없으면 0" },
      draw: { type: "string", description: "그림 번호에 없을 때 꿈에 나온 것(짧게). 있으면 빼" },
      greet: { type: "string", description: "깨어나 먼저 건넬 말 한 줄. 꿈 얘기를 하고 싶지 않으면 빼" },
      ...AFTER_GREET,
    });
  if (!t || signal?.aborted || leaksFact(t.pick, memories)) return null;
  const n = Number(t.extra?.see), see = Number.isInteger(n) && n >= 1 && n <= pictures.length ? n : 0;
  const draw = line(t.extra?.draw, 30), greet = line(t.extra?.greet, GREET_MAX);
  const okGreet = greet && !leaksFact(greet, memories) ? greet : "";
  return { text: t.pick, see, draw: draw && !leaksFact(draw, memories) ? draw : "", greet: okGreet, ...(okGreet ? afterGreet(t.extra, memories) : {}) };
}

/** 꿈을 꿨다: 노트에 '꿈' 한 줄, 깨서 할 말이 있으면 첫마디로(이 기기 말풍선 — takeGreeting) */
export async function noteDream(d: Dream): Promise<void> {
  const at = new Date().toISOString();
  await updateMind((m) => ({ ...m, notes: [...m.notes, { at, kind: "dream", text: d.text }] }));
  if (!d.greet) return;
  const prev = await readGreet();
  await settingsApi.set(GREET_KEY, JSON.stringify({
    text: d.greet, at: Date.now(), askedAt: prev?.askedAt ?? Date.now(), ...(d.act ? { act: d.act } : {}), ...(d.topic ? { topic: d.topic } : {}),
  })).catch(() => {});
}
