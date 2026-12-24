import { conversationApi, settingsApi } from "../../api/tauri";
import { drawGift } from "../walk/gift-draw";
import { fetchCompletionMessage } from "../llm-client";
import { listKnowledge } from "./knowledge-notes";
import { nekoPersona } from "./neko-persona";
import { loadMind } from "./neko-mind";
import { ACT_LABEL } from "../../neko/actLabels";
import { DEFAULT_SHAPE } from "../../neko/engine/gift-shape";
import { useNekoGifts } from "../../neko/gifts";
import { DOODLE_MAX, diaryWeather, type DiaryPage } from "../../neko/diary/nekoDiary";
import { weatherNowSnapshot } from "../../neko/weather/weatherNow";
import { todayLine } from "../../neko/specialDays";
import { listWalkLog } from "../../neko/walk/walkLog";
import { cleanShownText } from "../../lib/replyTags";
import { timeZone } from "../../lib/time";
import { nekoNameOf, useSettingsStore } from "../../stores/settingsStore";
import type { OpenAiToolSchema } from "../types";

/**
 * 네코 일기(docs/neko-day-close.md): 그날 사용자와 나눈 대화와 네코 자신의 하루(놀이·낮잠·산책·선물·알게 된 것·꿈)를 모아 네코가 일기 한 쪽을
 * 쓴다. 무엇을 쓸지는 네코 마음 — 예시 없이 원칙만. 재료는 오늘 일어난 것만 — 기억·속마음·비밀·게이지·도구 결과는 안 싣는다(§6).
 * 때와 저장은 neko/dayClose·neko/nekoDiary.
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
  /** 네코 자신의 하루(이름·한 줄씩 — 횟수·게이지 없이) */
  neko: string[];
}

const hm = (ms: number) => new Date(ms).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false });

/** 네코의 하루: 혼자 놀기(이름만), 낮잠, 산책 기록(때·들른 곳·일지·알게 된 것·선물), 그날 선물함에 들어온 것(채팅 그림·사진 액자 빼고), 지식 노트, 꿈 */
async function nekoDay(start: Date, now: Date): Promise<string[]> {
  const out: string[] = [];
  const t0 = start.getTime();
  try {
    const days = JSON.parse((await settingsApi.get("neko_activity_days").catch(() => null)) ?? "{}") as Record<string, Record<string, number>>;
    const today = start.toLocaleDateString("en-CA", { timeZone: timeZone() }); // 혼자 놀기 기록의 날짜 꼴(neko-mind noteActivity)
    const acts = Object.keys(days?.[today] ?? {}).map((k) => ACT_LABEL[k]).filter(Boolean);
    if (acts.length) out.push(`- 혼자 놀기: ${acts.join(", ")}`);
  } catch { /* 기록이 이상하면 뺀다 */ }
  // 낮잠 때 하는 기억 정리를 그날 했으면 낮잠을 잤다(neko/memoryTidy — 이 기기 날짜 꼴)
  const tidy = await settingsApi.get("neko_memory_tidy_day").catch(() => null);
  if (tidy && [start, now].some((d) => d.toDateString() === tidy)) out.push("- 낮잠을 잤다");
  const walks = (await listWalkLog()).filter((r) => r.start >= t0 && r.start <= now.getTime()).reverse();
  for (const r of walks) {
    out.push(`- 산책 ${hm(r.start)}–${hm(r.end)}${r.places.length ? ` · 들른 곳: ${r.places.map((p) => p.name).join(", ")}` : ""}`);
    if (r.note) out.push(`  일지: ${clip(r.note, 300)}`);
    for (const l of r.learned.slice(0, 5)) out.push(`  알게 된 것: ${clip(l, 120)}`);
    if (r.gift?.title) out.push(`  선물: ${r.gift.title}`);
  }
  const walkGifts = new Set(walks.map((r) => r.gift?.ref).filter(Boolean));
  for (const g of useNekoGifts.getState().gifts) {
    if (g.id.startsWith("pic-") || walkGifts.has(g.id) || Date.parse(g.at) < t0 || !g.title) continue;
    out.push(`- ${g.program ? "만든 프로그램" : g.frame ? "그린 그림" : "가져온 선물"}: ${g.title}`);
  }
  const notes = (await listKnowledge().catch(() => [])).filter((n) => Date.parse(n.updated) >= t0);
  if (notes.length) out.push(`- 지식 노트에 적은 주제: ${notes.slice(0, 5).map((n) => n.topic).join(", ")}`);
  const mind = await loadMind().catch(() => null);
  for (const n of (mind?.notes ?? []).filter((x) => x.kind === "dream" && Date.parse(x.at) >= t0).slice(-3)) out.push(`- 꿈: ${clip(n.text, 80)}`);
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
  return { chat, neko: await nekoDay(start, now) };
}

/** 쓸 거리가 하나도 없으면 부르지 않는다 */
export const emptyDay = (m: DayMaterial) => !m.chat.length && !m.neko.length;

const DIARY_TOOL = {
  type: "function",
  function: {
    name: "day_diary",
    description: "오늘 일기 한 쪽",
    parameters: {
      type: "object",
      properties: {
        title: { type: "string", description: "이 쪽의 짧은 제목" },
        text: { type: "string", description: "일기 본문" },
        say: { type: "string", description: "다 쓰고 사용자에게 말풍선으로 건네는 짧은 한마디" },
        doodles: { type: "array", items: { type: "string" }, description: "일기에 낙서를 그리고 싶을 때만, 그릴 것의 짧은 이름. 안 그리면 빼" },
      },
      required: ["text"],
    },
  },
} as OpenAiToolSchema;

const section = (title: string, lines: string[]) => (lines.length ? `## ${title}\n${lines.join("\n")}` : "");

/** 모델에게 보낼 글(재료 + 할 것). 시험이 보낸 글을 본다 */
export function dayPrompt(m: DayMaterial, now = new Date()): { system: string; user: string } {
  const name = nekoNameOf(useSettingsStore.getState()), me = nekoPersona();
  const start = dayStart(now);
  return {
    system: [`너는 고양이 ${name}. day_diary 툴로 답해.`, me && `네 성격과 말투:\n${me}`].filter(Boolean).join("\n\n"),
    user: [
      `## 오늘\n${localYmd(start)} ${start.toLocaleDateString("ko-KR", { weekday: "long" })}${todayLine(start) ? `\n${todayLine(start)}` : ""}`,
      section("오늘 사용자와 나눈 대화", m.chat),
      section("네 하루", m.neko),
      "## 할 것\n오늘 하루에 대해 네 일기를 써. 무엇을 쓸지는 네 마음. 재료에 없는 일은 지어내지 마.",
    ].filter(Boolean).join("\n\n"),
  };
}

/** 일기 한 쪽(그리고 싶다 했으면 낙서들 — 선물 그리기 길, 낙서마다 모델 두 번 더, DOODLE_MAX 개까지. 쓴 때의 날씨도 같이)과 말풍선 한마디. 쓸 거리가 없거나 답이 없으면 null. beforeCall = 모델을 부르기 직전(재료가 있을 때만) — 그날 했다고 적는 자리 */
export async function writeDiary(now = new Date(), signal?: AbortSignal, beforeCall?: () => Promise<void>): Promise<{ page: DiaryPage; say: string } | null> {
  const m = await gatherDay(now);
  if (emptyDay(m)) return null;
  await beforeCall?.();
  const { system, user } = dayPrompt(m, now);
  const turn = await fetchCompletionMessage(
    [{ role: "system", content: system }, { role: "user", content: user }],
    { tools: [DIARY_TOOL], max_tokens: 1200 },
    undefined,
    signal,
  );
  const p = turn.toolCalls.find((c) => c.name === "day_diary")?.params;
  const str = (v: unknown) => (typeof v === "string" ? cleanShownText(v).trim() : "");
  const text = str(p?.text) || cleanShownText(turn.text).trim();
  if (!text) return null;
  const page: DiaryPage = { day: localYmd(dayStart(now)), title: str(p?.title).slice(0, 40), text, at: now.toISOString() };
  // 쓴 때의 날씨(창문이 받아 둔 것 — 날씨를 모르면 뺀다)
  const weather = diaryWeather(weatherNowSnapshot(), now);
  if (weather) page.weather = weather;
  // 낙서: 몇 개 그릴지는 네코가 고른다(한도만 자른다). 이름 하나로 답해도(옛 꼴) 받는다
  const names = (Array.isArray(p?.doodles) ? p.doodles : [p?.doodles ?? p?.doodle]).map((n) => str(n).slice(0, 30)).filter(Boolean).slice(0, DOODLE_MAX);
  const doodles = [];
  for (const name of names) {
    if (signal?.aborted) break;
    const d = await drawGift(name, "", signal).catch(() => null);
    if (d && d.shape !== DEFAULT_SHAPE) doodles.push(d.shape); // 검사가 주는 기본 조약돌은 낙서가 아니다
  }
  if (doodles.length) page.doodles = doodles;
  return { page, say: str(p?.say).slice(0, 80) };
}
