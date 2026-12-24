import { memoryApi, settingsApi } from "../../api/tauri";
import { timeZone } from "../../lib/time";
import { followState } from "../../neko/presence";
import { autoBlockReason } from "../../stores/claudeBudget";
import { isBigModel, isClaudeActive, nekoNameOf, useSettingsStore } from "../../stores/settingsStore";
import { loadFoldLog } from "./heart-fold";
import { fetchCompletionMessage } from "../llm-client";
import { nekoPersona } from "./neko-persona";
import { loadTidyLog, type TidyMerge } from "./memory-tidy";
import { clipLine, LINE_ASK } from "./neko-heart";
import { leaksFact, loadMind, type MindNote, type NekoMind } from "./neko-mind";
import { listKnowledge, type KnowNote } from "./knowledge-notes";
import type { Memory, OpenAiToolSchema } from "../types";

/**
 * 네코의 머릿속(docs/neko-about-page.md §3). 산책 탐구 주제(neko_mind.topics)와 최근 노트를 큰 주제 영역으로 나눠 설정의
 * "{이름}에 대해" 페이지 그림에 넘긴다.
 *
 * - 묶기는 쉴 때 생각 정리(neko/memoryTidy.ts)의 마지막 차례, 큰 모델일 때 하루 한 번. 굳히기(heart_fold)와 따로 부른다 —
 *   굳히기는 로컬 프로필에서도, 새 노트가 있을 때만 돌고, 하나가 실패해도 나머지는 돌아야 한다. 재료와 할 것만 준다(예시 없음).
 * - 묶은 것은 맞추는 설정 키 neko_brain(마이그레이션 18)에 둔다. neko_mind·neko_heart2 에 칸을 더하지 않은 까닭: 0.1.35 는 그 값을
 *   아는 칸만으로 다시 써(산책·굳히기 때마다) 모르는 칸이 사라진다. 옛 버전은 모르는 키를 받으면 버린다.
 * - 비중은 코드가 센다(buildBrain). 묶은 뒤 새로 생긴 주제는 같은 갈래(field) 영역에, 없으면 "새로 떠오른 것". 한 번도 묶지 않았으면
 *   (로컬 프로필만 쓴 경우 포함) 갈래끼리 묶는다. 다른 기기가 묶은 값이 있으면 로컬 프로필 기기도 그것을 보인다 — 맥·폰이 같은 그림
 * - 첫 묶기는 쉴 때를 기다리지 않는다(neko/memoryTidy.ts firstBrain): 갈래는 주제마다 따로 붙어 갈래 그림이 잘게 쪼개진다
 */

export const BRAIN_KEY = "neko_brain";
/** 이 기기에서 마지막으로 묶어 본 날(맞추지 않는다 — 실패해도 오늘은 다시 안 한다) */
const DAY_KEY = "neko_brain_day";
const LOG_KEY = "neko_brain_log";
const LOG_MAX = 30;
const REGIONS_MAX = 6;
const NAME_MAX = 12;
/** 알아본 한 번의 무게가 반이 되는 날 수 */
const HALF_LIFE = 14;
/** 관련 노트 하나의 무게(알아본 한 번에 견줘) */
const NOTE_SHARE = 0.5;
/** 이보다 작은 영역은 "그 밖" 으로 합친다(그림에 너무 가는 조각이 안 생기게) */
const SMALL = 0.06;
const GROUP_MS = 30_000;
const DAY_MS = 86_400_000;
export const OTHER_NAME = "그 밖";
export const NEW_NAME = "새로 떠오른 것";

export interface BrainRegion {
  /** 같은 이름이면 같은 id(색이 날마다 바뀌지 않게) */
  id: string;
  name: string;
  /** 0~1, 합 1 */
  weight: number;
  /** 요즘 생각 한 줄(모델이 묶었을 때만) */
  line?: string;
  topics: { topic: string; times: number; last: string }[];
  /** 관련 최근 노트, 최근 것부터 */
  notes: MindNote[];
  /** 이 영역의 지식 노트, 최근 고친 것부터(docs/neko-knowledge.md §7) */
  knowledge: KnowNote[];
  kind: "grouped" | "field" | "new" | "other";
}
export interface Brain { at?: string; regions: BrainRegion[] }

/** 저장 모양: 영역마다 이름·한 줄·주제 글·노트 시각(at)·지식 노트 id. seen = 묶을 때 보인 주제(그 뒤에 생긴 것을 가린다) */
export interface BrainGroup { name: string; line?: string; topics: string[]; notes: string[]; know?: string[] }
export interface StoredBrain { at: string; day: string; groups: BrainGroup[]; seen: string[] }

const ymd = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: timeZone() });
const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

export function parseBrain(raw: string | null): StoredBrain | null {
  let p: unknown;
  try { p = raw ? JSON.parse(raw) : null; } catch { return null; }
  const o = (p && typeof p === "object" ? p : {}) as Record<string, unknown>;
  const at = typeof o.at === "string" && !Number.isNaN(Date.parse(o.at)) ? o.at : "";
  const day = typeof o.day === "string" ? o.day : "";
  const groups = (Array.isArray(o.groups) ? o.groups : []).flatMap((g): BrainGroup[] => {
    const r = (g ?? {}) as Record<string, unknown>;
    const name = typeof r.name === "string" ? r.name : "";
    const know = strs(r.know);
    return name ? [{ name, topics: strs(r.topics), notes: strs(r.notes), ...(know.length ? { know } : {}), ...(typeof r.line === "string" && r.line ? { line: r.line } : {}) }] : [];
  });
  return at && day ? { at, day, groups, seen: strs(o.seen) } : null;
}

const loadStored = async () => parseBrain(await settingsApi.get(BRAIN_KEY).catch(() => null));

// ── 비중·영역(코드가 계산) ────────────────────────────────────────────────────

/** 알아본 한 번 = 2^(−지난 날/14), 관련 노트 하나 = 그 절반. 오래된 것도 0 은 아니다 */
const decay = (days: number) => 2 ** (-Math.max(0, days) / HALF_LIFE);

/**
 * 저장된 묶음(없으면 갈래) + 지금 주제·노트 → 화면에 넘기는 머릿속(순수 함수 — 시험한다). 영역 순서는 무거운 것부터, 새로 떠오른 것,
 * 그 밖. 주제가 하나도 없으면 빈 뇌
 */
export function buildBrain(mind: NekoMind, stored: StoredBrain | null, now = new Date(), know: KnowNote[] = []): Brain {
  if (!mind.topics.length && !know.length) return { regions: [] };
  const today = Date.parse(ymd(now));
  const topicW = (at: string[]) => at.reduce((s, d) => s + decay((today - Date.parse(d)) / DAY_MS), 0);
  const noteW = (n: MindNote) => NOTE_SHARE * decay((now.getTime() - Date.parse(n.at)) / DAY_MS);
  // 지식 노트 한 장: 알게 된 줄이 많을수록 조금 더(한 줄 = 노트 한 줄의 무게), 오래 안 고치면 가볍게
  const knowW = (k: KnowNote) => NOTE_SHARE * Math.max(1, k.lines.length) * decay((now.getTime() - Date.parse(k.updated || k.created)) / DAY_MS);

  type Draft = { name: string; kind: BrainRegion["kind"]; line?: string; topics: NekoMind["topics"]; notes: MindNote[]; know: KnowNote[]; fields: Set<string> };
  const drafts: Draft[] = [];
  const draft = (name: string, kind: Draft["kind"], line?: string) => {
    const d: Draft = { name, kind, ...(line ? { line } : {}), topics: [], notes: [], know: [], fields: new Set() };
    drafts.push(d);
    return d;
  };
  const add = (d: Draft, t: NekoMind["topics"][number]) => { d.topics.push(t); if (t.field) d.fields.add(t.field); };
  const placed = new Set<string>();
  const groups = stored?.groups ?? [];

  if (groups.length) {
    for (const g of groups) {
      const d = draft(g.name, "grouped", g.line);
      for (const t of mind.topics) if (g.topics.includes(t.topic) && !placed.has(t.topic)) { add(d, t); placed.add(t.topic); }
      d.notes = mind.notes.filter((n) => g.notes.includes(n.at));
      for (const k of know) if (g.know?.includes(k.id) && !placed.has(`k:${k.id}`)) { d.know.push(k); placed.add(`k:${k.id}`); }
    }
    // 묶은 뒤 생긴 주제는 같은 갈래 영역에, 없으면 새로 떠오른 것. 묶을 때 있었는데 모델이 안 넣은 것은 그 밖
    const seen = new Set(stored!.seen);
    for (const t of mind.topics.filter((x) => !placed.has(x.topic))) {
      const home = t.field ? drafts.find((d) => d.kind === "grouped" && d.fields.has(t.field!)) : undefined;
      const kind = home ? null : seen.has(t.topic) ? "other" : "new";
      add(home ?? drafts.find((d) => d.kind === kind) ?? draft(kind === "new" ? NEW_NAME : OTHER_NAME, kind!), t);
    }
    // 묶은 뒤 쓴 노트(기기끼리 시계가 어긋나 묶음에 든 것은 빼고)
    const grouped = new Set(groups.flatMap((g) => g.notes));
    const fresh = mind.notes.filter((n) => n.at > stored!.at && !grouped.has(n.at));
    if (fresh.length) (drafts.find((d) => d.kind === "new") ?? draft(NEW_NAME, "new")).notes.push(...fresh);
    // 묶은 뒤 생긴(또는 안 넣은) 지식 노트: 같은 갈래 영역에, 없으면 묶은 뒤 생긴 것은 새로 떠오른 것, 아니면 그 밖
    for (const k of know.filter((x) => !placed.has(`k:${x.id}`))) {
      const home = k.field ? drafts.find((d) => d.kind === "grouped" && d.fields.has(k.field!)) : undefined;
      const kind = home ? null : k.created > stored!.at ? "new" : "other";
      (home ?? drafts.find((d) => d.kind === kind) ?? draft(kind === "new" ? NEW_NAME : OTHER_NAME, kind!)).know.push(k);
    }
  } else {
    // 한 번도 안 묶었으면 갈래끼리. 갈래가 없는 옛 주제는 그 밖
    for (const t of mind.topics) {
      const kind = t.field ? "field" : "other";
      const name = t.field ?? OTHER_NAME;
      add(drafts.find((d) => d.kind === kind && d.name === name) ?? draft(name, kind), t);
    }
    for (const k of know) {
      const kind = k.field ? "field" : "other";
      const name = k.field ?? OTHER_NAME;
      (drafts.find((d) => d.kind === kind && d.name === name) ?? draft(name, kind)).know.push(k);
    }
  }

  const raw = (d: Draft) => d.topics.reduce((s, t) => s + topicW(t.at), 0) + d.notes.reduce((s, n) => s + noteW(n), 0) + d.know.reduce((s, k) => s + knowW(k), 0);
  const has = (d: Draft) => d.topics.length || d.notes.length || d.know.length;
  let live = drafts.filter(has).map((d) => ({ d, w: raw(d) }));
  const total = live.reduce((s, x) => s + x.w, 0) || 1;
  // 여섯을 넘는 영역은 가벼운 것부터 그 밖으로. 모델이 묶었을 땐 작은 영역도 — 갈래는 주제마다 따로 붙어 거의 다 작다(폰에서
  // 같은 갈래가 여러 번 나온 하나만 남고 나머지가 그 밖으로 접혔다, 0.1.36). 갈래로 묶을 땐 무거운 여섯은 남긴다
  const named = live.filter((x) => x.d.kind === "grouped" || x.d.kind === "field").sort((a, b) => b.w - a.w);
  const fold = new Set(named.filter((x, i) => i >= REGIONS_MAX || (groups.length > 0 && x.w / total < SMALL)).map((x) => x.d));
  for (const x of live.filter((y) => y.d.kind === "new" && y.w / total < SMALL)) fold.add(x.d);
  if (fold.size) {
    const other = live.find((x) => x.d.kind === "other")?.d ?? draft(OTHER_NAME, "other");
    for (const d of fold) { other.topics.push(...d.topics); other.notes.push(...d.notes); other.know.push(...d.know); }
    live = drafts.filter((d) => !fold.has(d) && has(d)).map((d) => ({ d, w: raw(d) }));
  }
  const rank = { grouped: 0, field: 0, new: 1, other: 2 } as const;
  live.sort((a, b) => rank[a.d.kind] - rank[b.d.kind] || b.w - a.w);
  const sum = live.reduce((s, x) => s + x.w, 0) || 1;
  return {
    ...(groups.length ? { at: stored!.at } : {}),
    regions: live.map(({ d, w }) => ({
      id: d.kind === "new" || d.kind === "other" ? d.kind : `n:${d.name}`,
      name: d.name,
      weight: w / sum,
      ...(d.line ? { line: d.line } : {}),
      topics: d.topics.map((t) => ({ topic: t.topic, times: t.at.length, last: [...t.at].sort().pop()! })).sort((a, b) => b.last.localeCompare(a.last)),
      notes: [...new Set(d.notes)].sort((a, b) => b.at.localeCompare(a.at)),
      knowledge: [...new Set(d.know)].sort((a, b) => b.updated.localeCompare(a.updated)),
      kind: d.kind,
    })),
  };
}

/** 설정 페이지 그림(디자이너 화면이 부른다) */
export async function loadBrain(now = new Date()): Promise<Brain> {
  const [mind, stored, know] = await Promise.all([loadMind(), loadStored(), listKnowledge().catch((): KnowNote[] => [])]);
  return buildBrain(mind, stored, now, know);
}

// ── 묶기(쉴 때, 큰 모델) ────────────────────────────────────────────────

const GROUP_TOOL = {
  type: "function",
  function: {
    name: "brain_group",
    description: "탐구 주제와 노트를 큰 주제 영역으로 묶는다",
    parameters: {
      type: "object",
      properties: {
        regions: {
          type: "array",
          description: `큰 주제 영역(${REGIONS_MAX}개까지)`,
          items: {
            type: "object",
            properties: {
              name: { type: "string", description: `짧은 이름(${NAME_MAX}자 안)` },
              topics: { type: "array", items: { type: "string" }, description: "속한 탐구 주제(목록의 글 그대로)" },
              notes: { type: "array", items: { type: "integer" }, description: "관련 노트 번호" },
              know: { type: "array", items: { type: "integer" }, description: "속한 지식 노트 번호" },
              line: { type: "string", description: `요즘 이 주제에 대해 하는 생각 한 줄(${LINE_ASK}자 안)` },
            },
            required: ["name", "topics"],
          },
        },
      },
      required: ["regions"],
    },
  },
} as OpenAiToolSchema;

/**
 * 모델이 낸 영역을 검사한다(순수 함수): 이름이 비었거나 사용자 사실 조각이면 그 영역을 버리고, 한 줄이 사실 조각이면 한 줄만 버린다.
 * 목록 줄의 갈래까지 옮긴 주제("주제 [갈래]")는 갈래를 떼고 본다. 목록에 없는 주제 글·없는 노트 번호는 버리고(주제·노트마다 한 영역), 주제가 하나도 안 남은 영역·같은 이름은 버린다. 여섯 개까지
 */
export function checkGroups(raw: unknown, mind: NekoMind, memories: Memory[], know: KnowNote[] = []): BrainGroup[] {
  const topics = new Set(mind.topics.map((t) => t.topic));
  const used = new Set<string>(), usedNotes = new Set<number>(), usedKnow = new Set<number>();
  const out: BrainGroup[] = [];
  for (const item of Array.isArray(raw) ? raw : []) {
    const r = (item ?? {}) as Record<string, unknown>;
    const name = clipLine(r.name, NAME_MAX);
    if (!name || leaksFact(name, memories) || out.some((g) => g.name === name)) continue;
    const mine = [...new Set(strs(r.topics).map((t) => t.trim()).map((t) => (topics.has(t) ? t : t.replace(/\s*\[[^\]]*\]$/, ""))))].filter((t) => topics.has(t) && !used.has(t));
    const kn = [...new Set((Array.isArray(r.know) ? r.know : []).map(Number))].filter((i) => Number.isInteger(i) && i >= 1 && i <= know.length && !usedKnow.has(i));
    if (!mine.length && !kn.length) continue;
    mine.forEach((t) => used.add(t));
    kn.forEach((i) => usedKnow.add(i));
    const nums = [...new Set((Array.isArray(r.notes) ? r.notes : []).map(Number))].filter((i) => Number.isInteger(i) && i >= 1 && i <= mind.notes.length && !usedNotes.has(i));
    nums.forEach((i) => usedNotes.add(i));
    const notes = nums.map((i) => mind.notes[i - 1].at);
    const line = clipLine(r.line);
    out.push({ name, topics: mine, notes, ...(kn.length ? { know: kn.map((i) => know[i - 1].id) } : {}), ...(line && !leaksFact(line, memories) ? { line } : {}) });
    if (out.length >= REGIONS_MAX) break;
  }
  return out;
}

const md = (d: string) => { const [, m, day] = d.split("-"); return `${Number(m)}/${Number(day)}`; };
const KIND_NAME: Record<MindNote["kind"], string> = { wonder: "궁금", want: "하고 싶음", dream: "꿈" };

/**
 * 묶기 한 번. 새로 묶었으면 저장한 값, 아니면 null(막혔거나 오늘 했거나 실패 — 전 묶음은 그대로). first = 아직 한 번도 안 묶었을 때만.
 * 한 번도 안 묶었으면 다른 기기가 앞이어도 묶는다(그 기기가 옛 버전이면 아무도 안 묶는다). 기기마다 하루 한 번만 해 본다
 */
export async function groupBrain(signal?: AbortSignal, o: { first?: boolean } = {}): Promise<StoredBrain | null> {
  const day = ymd(new Date());
  if (!isBigModel() || (isClaudeActive() && autoBlockReason())) return null;
  const prev = await loadStored();
  if (prev && (o.first || followState() !== null)) return null;
  if (prev?.day === day || (await settingsApi.get(DAY_KEY).catch(() => null)) === day) return null;
  const mind = await loadMind();
  const know = await listKnowledge().catch((): KnowNote[] => []);
  if (!mind.topics.length && !know.length) return null;
  // 하루 한 번만 해 본다(실패해도 — 같은 실패로 매번 비용을 쓰지 않게)
  await settingsApi.set(DAY_KEY, day).catch(() => {});
  const memories = await memoryApi.list().catch((): Memory[] => []);
  const name = nekoNameOf(useSettingsStore.getState());
  const me = nekoPersona();
  const material = [
    `## 탐구 주제(갈래 — 알아본 횟수, 마지막 날)\n${mind.topics.map((t) => `- ${t.topic}${t.field ? ` [${t.field}]` : ""} — ${t.at.length}번, ${md([...t.at].sort().pop()!)}`).join("\n")}`,
    mind.notes.length ? `## 노트(번호)\n${mind.notes.map((n, i) => `${i + 1}. ${n.at.slice(0, 10)} ${KIND_NAME[n.kind]}: ${n.text}`).join("\n")}` : "",
    know.length ? `## 지식 노트(번호 — 주제 [갈래])\n${know.map((k, i) => `${i + 1}. ${k.topic}${k.field ? ` [${k.field}]` : ""}`).join("\n")}` : "",
    `## 할 것\n위 탐구 주제·노트·지식 노트를 큰 주제 영역 ${REGIONS_MAX}개 안으로 묶어. 영역마다 짧은 이름, 속한 탐구 주제(목록의 글 그대로), 관련 노트 번호, 속한 지식 노트 번호, 요즘 이 주제에 대해 하는 생각 한 줄. 어느 영역에도 안 맞는 노트는 넣지 마.`,
  ].filter(Boolean);
  const ctrl = new AbortController(), stop = () => ctrl.abort(), timer = setTimeout(stop, GROUP_MS);
  signal?.addEventListener("abort", stop, { once: true });
  try {
    const turn = await fetchCompletionMessage(
      [
        { role: "system", content: [`너는 고양이 ${name}. brain_group 툴로 답해.`, me && `네 성격과 말투:\n${me}`].filter(Boolean).join("\n\n") },
        { role: "user", content: material.join("\n\n") },
      ],
      { tools: [GROUP_TOOL] },
      undefined,
      ctrl.signal,
    );
    if (ctrl.signal.aborted) return null;
    const groups = checkGroups(turn.toolCalls.find((c) => c.name === "brain_group")?.params?.regions, mind, memories, know);
    if (!groups.length) return null;
    const out: StoredBrain = { at: new Date().toISOString(), day, groups, seen: mind.topics.map((t) => t.topic) };
    await settingsApi.set(BRAIN_KEY, JSON.stringify(out));
    const was = new Set(prev?.groups.map((g) => g.name)), now = new Set(groups.map((g) => g.name));
    const rec: BrainRecord = { at: out.at, regions: groups.map((g) => g.name), added: [...now].filter((n) => !was.has(n)), removed: [...was].filter((n) => !now.has(n)) };
    try {
      localStorage.setItem(LOG_KEY, JSON.stringify([rec, ...brainLog()].slice(0, LOG_MAX)));
    } catch { /* 기록은 덤 */ }
    return out;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
  }
}

// ── 생각 정리 기록(기억 정리 + 굳히기 + 묶기, 하루 한 칸) ──────────────────────

/** 이 기기의 묶기 기록: 묶은 영역 이름, 전 묶음에 견줘 새로 생긴·빠진 이름 */
export interface BrainRecord { at: string; regions: string[]; added: string[]; removed: string[] }
function brainLog(): BrainRecord[] {
  try {
    const v = JSON.parse(localStorage.getItem(LOG_KEY) ?? "[]") as unknown;
    return Array.isArray(v) ? (v as BrainRecord[]) : [];
  } catch {
    return [];
  }
}

/** 하루 한 칸. 기억: 합침·지움. 생각(속마음): 더함·고침·지움·다시 맞음 수·기억으로 옮김. 머릿속: 그날 마지막 묶기 */
export interface ThinkDay {
  day: string;
  merges: TidyMerge[];
  drops: string[];
  add: string[];
  revise: { from: string; to: string }[];
  drop: string[];
  keep: number;
  remember: string[];
  brain?: BrainRecord;
}

/** 기억 정리 기록(loadTidyLog)·굳히기 기록(foldLog)·묶기 기록을 이 기기의 날짜로 합친다. 최근 날이 앞. 저장 형식은 그대로 */
export async function loadThinkLog(): Promise<ThinkDay[]> {
  const days = new Map<string, ThinkDay>();
  const at = (iso: string) => {
    const day = ymd(new Date(iso));
    let d = days.get(day);
    if (!d) days.set(day, (d = { day, merges: [], drops: [], add: [], revise: [], drop: [], keep: 0, remember: [] }));
    return d;
  };
  for (const r of await loadTidyLog()) { const d = at(r.at); d.merges.push(...(r.merges ?? [])); d.drops.push(...(r.drops ?? [])); }
  for (const r of await loadFoldLog()) {
    const d = at(r.at);
    d.add.push(...(r.add ?? [])); d.revise.push(...(r.revise ?? [])); d.drop.push(...(r.drop ?? [])); d.remember.push(...(r.remember ?? []));
    d.keep += r.keep ?? 0;
  }
  for (const r of brainLog()) { const d = at(r.at); if (!d.brain || d.brain.at < r.at) d.brain = r; }
  return [...days.values()].sort((a, b) => b.day.localeCompare(a.day));
}
