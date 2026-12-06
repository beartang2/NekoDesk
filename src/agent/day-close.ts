import { conversationApi, scheduleApi, settingsApi, todosApi } from "../api/tauri";
import { withAppleEvents } from "../lib/appleCal";
import { fetchCompletionMessage } from "./llm-client";
import { nekoPersona } from "./neko-persona";
import { loadMind } from "./neko-mind";
import { ACT_LABEL } from "../neko/actLabels";
import { useNekoGifts } from "../neko/gifts";
import { todayLine } from "../neko/specialDays";
import { cleanShownText } from "../lib/replyTags";
import { parseDbTime, timeZone } from "../lib/time";
import { walkStart, type Walk } from "../lib/walk";
import { nekoNameOf, useSettingsStore } from "../stores/settingsStore";
import type { OpenAiToolSchema } from "./types";

/**
 * 하루 마무리 정리(docs/neko-day-close.md): 그날의 대화·끝낸 할 일·일정과 네코 자신의 하루를 모아 네코가 몇 줄로 묶는다.
 * 재료는 오늘 일어난 것만 — 기억·속마음·비밀·게이지·도구 결과는 안 싣는다(§6). 때와 붙이는 곳은 neko/dayClose.
 */

/** 하루의 경계: 새벽 4시. 자정을 넘겨도 그날이다 */
export const DAY_START_HOUR = 4;
/** 대화 재료의 상한(글자). 넘치면 오래된 것부터 뺀다 */
export const CHAT_MAX = 4000;
const USER_LINE = 200, NEKO_LINE = 150;

/** now 가 속한 날의 시작(새벽 4시, 이 기기 시각) */
export function dayStart(now: Date): Date {
  const d = new Date(now);
  if (d.getHours() < DAY_START_HOUR) d.setDate(d.getDate() - 1);
  d.setHours(DAY_START_HOUR, 0, 0, 0);
  return d;
}
/** 이 기기 날짜 YYYY-MM-DD */
export const localYmd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
/** DB 시각 꼴(UTC "YYYY-MM-DD HH:MM:SS") */
const dbTime = (d: Date) => d.toISOString().slice(0, 19).replace("T", " ");
const clip = (s: string, n: number) => {
  const t = cleanShownText(s).replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

export interface DayMaterial {
  chat: string[];
  done: string[];
  due: string[];
  events: string[];
  /** 네코 자신의 하루(이름·한 줄씩 — 횟수·게이지 없이) */
  neko: string[];
}

/** 일정 재료는 여기서만 읽는다 — 애플 캘린더가 붙으면 여기를 바꾼다(§2.3). 시각·제목만, 메모는 안 싣는다 */
async function todayEvents(): Promise<string[]> {
  // 애플 캘린더를 연결했으면 고른 캘린더의 오늘 일정도(제목·시각만 — 메모는 안 싣는다, 하루 마무리 쪽 결정)
  const list = await withAppleEvents(await scheduleApi.list("today").catch(() => []), "today");
  return list.map((e) => `- ${[e.all_day ? "종일" : /[T ](\d{2}:\d{2})/.exec(e.start_at)?.[1], e.title].filter(Boolean).join(" ")}`);
}

/** 네코의 하루: 오늘 고른 혼자 놀기(이름만), 산책, 그날 선물함에 들어온 것(채팅 그림·사진 액자는 빼고), 그날 꾼 꿈 */
async function nekoDay(start: Date): Promise<string[]> {
  const out: string[] = [];
  try {
    const days = JSON.parse((await settingsApi.get("neko_activity_days").catch(() => null)) ?? "{}") as Record<string, Record<string, number>>;
    const today = start.toLocaleDateString("en-CA", { timeZone: timeZone() }); // 혼자 놀기 기록의 날짜 꼴(neko-mind noteActivity)
    const acts = Object.keys(days?.[today] ?? {}).map((k) => ACT_LABEL[k]).filter(Boolean);
    if (acts.length) out.push(`- 혼자 놀기: ${acts.join(", ")}`);
  } catch { /* 기록이 이상하면 뺀다 */ }
  try {
    const w = JSON.parse((await settingsApi.get("neko_walk").catch(() => null)) ?? "null") as Walk | null;
    if (w?.path?.length && w.done && walkStart(w) >= start.getTime()) out.push("- 산책을 다녀왔다");
  } catch { /* 기록이 이상하면 뺀다 */ }
  for (const g of useNekoGifts.getState().gifts) {
    if (g.id.startsWith("pic-") || Date.parse(g.at) < start.getTime() || !g.title) continue;
    out.push(`- ${g.program ? "만든 프로그램" : g.frame ? "그린 그림" : "가져온 선물"}: ${g.title}`);
  }
  const mind = await loadMind().catch(() => null);
  for (const n of (mind?.notes ?? []).filter((x) => x.kind === "dream" && Date.parse(x.at) >= start.getTime()).slice(-3)) out.push(`- 꿈: ${clip(n.text, 80)}`);
  return out;
}

/** 그날 재료 모으기(모델은 안 부른다) */
export async function gatherDay(now = new Date()): Promise<DayMaterial> {
  const start = dayStart(now);
  const name = nekoNameOf(useSettingsStore.getState());
  const rows = await conversationApi.between(dbTime(start), dbTime(now), 400).catch(() => []);
  const chat: string[] = [];
  let size = 0;
  for (const r of [...rows].reverse()) {
    const line = r.role === "user" ? `사용자: ${clip(r.content, USER_LINE)}` : `${name}: ${clip(r.content, NEKO_LINE)}`;
    if (size + line.length > CHAT_MAX) break;
    size += line.length;
    chat.unshift(line);
  }
  const ymd = (d: Date) => localYmd(d);
  const tomorrow = new Date(start);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const [doneList, openList] = await Promise.all([todosApi.listDone().catch(() => []), todosApi.list().catch(() => [])]);
  const done = doneList.filter((t) => t.completed_at && parseDbTime(t.completed_at).getTime() >= start.getTime()).slice(0, 20).map((t) => `- ${t.content}`);
  const due = openList.filter((t) => t.status === "open" && t.due_at && [ymd(start), ymd(tomorrow)].includes(t.due_at.slice(0, 10))).slice(0, 10).map((t) => `- ${t.content}`);
  const [events, neko] = await Promise.all([todayEvents(), nekoDay(start)]);
  return { chat, done, due, events, neko };
}

/** 사용자 쪽(대화·끝낸 할 일·일정)이 하나도 없으면 부르지 않는다 — 네코 일기만 매일 붙으면 시끄럽다 */
export const emptyDay = (m: DayMaterial) => !m.chat.length && !m.done.length && !m.events.length;

const DAY_TOOL = {
  type: "function",
  function: {
    name: "day_close",
    description: "오늘 하루 정리",
    parameters: {
      type: "object",
      properties: {
        summary: { type: "string", description: "사용자의 오늘 하루를 몇 줄로. 재료에 있는 것만, 내일 이어질 것이 있으면 한 줄" },
        diary: { type: "string", description: "네가 오늘 한 일을 짧은 일기처럼 네 말투로. '네 하루' 재료가 없으면 비워" },
      },
      required: ["summary"],
    },
  },
} as OpenAiToolSchema;

const section = (title: string, lines: string[]) => (lines.length ? `## ${title}\n${lines.join("\n")}` : "");

/** 모델에게 보낼 글(재료 + 할 것). 시험이 보낸 글을 본다 */
export function dayPrompt(m: DayMaterial, now = new Date()): { system: string; user: string } {
  const name = nekoNameOf(useSettingsStore.getState()), me = nekoPersona();
  const start = dayStart(now);
  return {
    system: [`너는 고양이 ${name}. day_close 툴로 답해.`, me && `네 성격과 말투:\n${me}`].filter(Boolean).join("\n\n"),
    user: [
      `## 오늘\n${localYmd(start)} ${start.toLocaleDateString("ko-KR", { weekday: "long" })}${todayLine(start) ? `\n${todayLine(start)}` : ""}`,
      section("오늘 대화", m.chat),
      section("끝낸 할 일", m.done),
      section("오늘·내일 마감인 할 일", m.due),
      section("오늘 일정", m.events),
      section("네 하루", m.neko),
      "## 할 것\n오늘 하루를 정리해 사용자에게 남겨. 재료에 없는 일은 지어내지 마.",
    ].filter(Boolean).join("\n\n"),
  };
}

/** 정리 글 하나. 사용자 쪽이 비었거나 답이 없으면 null. beforeCall = 모델을 부르기 직전(재료가 있을 때만) — 그날 했다고 적는 자리 */
export async function writeDayClose(now = new Date(), signal?: AbortSignal, beforeCall?: () => Promise<void>): Promise<string | null> {
  const m = await gatherDay(now);
  if (emptyDay(m)) return null;
  await beforeCall?.();
  const { system, user } = dayPrompt(m, now);
  const turn = await fetchCompletionMessage(
    [{ role: "system", content: system }, { role: "user", content: user }],
    { tools: [DAY_TOOL], max_tokens: 800 },
    undefined,
    signal,
  );
  const p = turn.toolCalls.find((c) => c.name === "day_close")?.params;
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const summary = str(p?.summary) || turn.text.trim();
  const diary = m.neko.length ? str(p?.diary) : "";
  if (!summary) return null;
  return diary ? `${summary}\n\n**${nekoNameOf(useSettingsStore.getState())}의 하루**\n${diary}` : summary;
}
