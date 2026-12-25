import { settingsApi } from "../api/tauri";
import { heartLines, heartNow, loadHeart, untoldSecrets } from "../agent/mind/neko-heart";
import { timeZone } from "../lib/time";
import { walkEnd, walkStart, type Walk } from "../lib/walk/walk";
import { useNekoApp } from "./director/stores";
import { AWAY_PLACE, PLACE_NAME } from "./gifts";
import { useNekoStore } from "./nekoStore";
import { FEELING_TEXT, nekoFeeling } from "./feeling";
import { bornLine, todayLine } from "./specialDays";
import { bigState } from "./presence";
import { lookText } from "./look/summarize";
import { FLY_WHY, RIDE_LABEL } from "./actLabels";
import { IS_PHONE } from "../lib/platform";

/**
 * 네코가 제 상태를 안다(0.1.28, 사용자: 지금 제 모습·색을 확인할 수 있게, 하는 일을 스스로 알게).
 *
 * - 최근 행동 기록: 엔진 상태 글자(label)가 바뀔 때 시각과 함께 이 기기에만 남긴다(localStorage, 6시간). 걷기·쉬기처럼
 *   몇 초씩 오가는 것은 안 남고, MIN_MS 넘게 이어진 것만 시작·끝과 함께 남는다. 산책은 산책 기록(neko_walk)에서, 꿈은
 *   마음 노트에서 읽을 때 이어 붙인다.
 * - selfStateText: 내부 도구 neko.self 의 결과. 모습·색, 자리, 지금 하는 일, 게이지, 잠·산책, 기분, 최근 기록.
 * - recentDoings: 돌아온 사용자에게 건넬 첫마디의 재료(neko-mind restThink). 꺼낼지 말지는 네코가 정한다.
 */

const KEY = "neko_self_log";
export const SELF_LOG_MS = 6 * 3_600_000;
/** 이만큼 이어진 상태만 남긴다 — 돌아다니며 몇 초씩 바뀌는 쉬기·걷기는 기록이 아니다 */
export const MIN_MS = 20_000;
const MAX = 200;
/** 같은 상태가 이만큼 안에 다시 오면 한 줄로 잇는다 */
const JOIN_MS = 60_000;

/** fly = 날기 줄(noteFly): 상황과 지금까지 탄 것·횟수 — 이어 붙일 때 본다 */
export interface SelfEntry { at: number; end: number; label: string; fly?: { why: keyof typeof FLY_WHY; rides: string[]; n: number } }

let cur: { label: string; at: number } | null = null;

function read(): SelfEntry[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]") as SelfEntry[];
    return Array.isArray(v) ? v.filter((e) => typeof e?.label === "string" && Number.isFinite(e.at) && Number.isFinite(e.end)) : [];
  } catch {
    return [];
  }
}
function write(list: SelfEntry[]): void {
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* 기록은 덤이다 */ }
}

/** 엔진 상태 글자가 바뀌었다(감독이 엔진 label 이벤트로 부른다) */
export function noteLabel(label: string, now = Date.now()): void {
  if (cur?.label === label) return;
  if (cur && now - cur.at >= MIN_MS) {
    const list = read().filter((e) => e.end > now - SELF_LOG_MS);
    const last = list[list.length - 1];
    if (last && last.label === cur.label && cur.at - last.end < JOIN_MS) last.end = now;
    else list.push({ at: cur.at, end: now, label: cur.label });
    write(list.slice(-MAX));
  }
  cur = { label, at: now };
}

/** 한순간의 일(네코가 직접 고른 행동 — neko/nekoAct). 시작·끝이 같은 줄로 남는다 */
export function noteMoment(label: string, now = Date.now()): void {
  const list = read().filter((e) => e.end > now - SELF_LOG_MS);
  list.push({ at: now, end: now, label });
  write(list.slice(-MAX));
}

const flyLine = (f: NonNullable<SelfEntry["fly"]>) => `날기: ${FLY_WHY[f.why].did}(${f.rides.join("·")})${f.n > 1 ? ` ${f.n}번` : ""}`;

/**
 * 날았다(엔진 fly — 몇 초라 noteLabel 엔 안 남는다). 같은 상황으로 JOIN_MS 안에 또 날면 그 줄에 잇는다: 탄 것을 더하고 횟수를 센다
 * (탈것은 바로 앞 것을 빼고 고르니 연달아 던지면 탈것이 번갈아 — 탈것이 아니라 상황으로 묶는다)
 */
export function noteFly(ride: string, why: string, now = Date.now()): void {
  if (!Object.prototype.hasOwnProperty.call(FLY_WHY, why)) return;
  const w = why as keyof typeof FLY_WHY, name = RIDE_LABEL[ride] ?? ride;
  const list = read().filter((e) => e.end > now - SELF_LOG_MS);
  const last = list[list.length - 1];
  if (last?.fly?.why === w && now - last.end < JOIN_MS) {
    const f = { ...last.fly, rides: last.fly.rides.includes(name) ? last.fly.rides : [...last.fly.rides, name], n: last.fly.n + 1 };
    Object.assign(last, { end: now, fly: f, label: flyLine(f) });
  } else {
    const f = { why: w, rides: [name], n: 1 };
    list.push({ at: now, end: now, label: flyLine(f), fly: f });
  }
  write(list.slice(-MAX));
  // 맥에서 난 기억을 폰과 나눈다(폰은 날지 않는다 — 사용자 2026-12-15): 6시간 안 날기 줄 몇 개만 맞추는 설정에
  const lines: SharedFlight[] = list.filter((e) => e.fly).slice(-SHARED_MAX).map((e) => ({ at: e.at, label: e.label }));
  void settingsApi.set(FLIGHTS_KEY, JSON.stringify({ lines })).catch(() => {});
}

/** 맞추는 설정(동기화): 맥에서 난 최근 날기 줄 { lines: [{ at, label }] } — 폰의 최근 한 일에 '맥에서 …'로 붙는다 */
export const FLIGHTS_KEY = "neko_flights";
const SHARED_MAX = 8;
interface SharedFlight { at: number; label: string }

/** 폰: 맥에서 난 날기 줄(since 뒤 것만). 이상한 값은 버린다 */
async function macFlights(since: number, now: number): Promise<SharedFlight[]> {
  try {
    const v = JSON.parse((await settingsApi.get(FLIGHTS_KEY).catch(() => null)) ?? "null") as { lines?: unknown } | null;
    return (Array.isArray(v?.lines) ? v.lines : [])
      .filter((x): x is SharedFlight => typeof x?.label === "string" && x.label.startsWith("날기: ") && Number.isFinite(x?.at))
      .filter((x) => x.at > since && x.at <= now)
      .map((x) => ({ at: x.at, label: x.label.slice(0, 80) }));
  } catch {
    return [];
  }
}

/** 방금까지 하던 일(MIN_MS 넘게 이어진 것만 — 한순간의 일·몇 초짜리 걷기·날기는 아니다). 없으면 "" */
export function lastDoing(now = Date.now()): string {
  if (cur && now - cur.at >= MIN_MS) return cur.label;
  const spans = read().filter((e) => e.end > e.at && !e.fly && e.end > now - SELF_LOG_MS);
  return spans[spans.length - 1]?.label ?? "";
}

const hm = (t: number) => new Date(t).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: timeZone() });

async function lastWalk(): Promise<Walk | null> {
  try {
    const w = JSON.parse((await settingsApi.get("neko_walk").catch(() => null)) ?? "null") as Walk | null;
    return w?.path?.length ? w : null;
  } catch {
    return null;
  }
}

async function dreams(since: number): Promise<{ at: number; text: string }[]> {
  // neko-mind 는 llm-client 를 거쳐 도구 표를 불러온다 — 도구 표가 이 모듈을 부르니 고리가 안 생기게 쓸 때 불러온다
  const { loadMind } = await import("../agent/mind/neko-mind");
  const m = await loadMind().catch(() => null);
  return (m?.notes ?? []).filter((n) => n.kind === "dream").map((n) => ({ at: Date.parse(n.at), text: n.text })).filter((d) => d.at >= since);
}

/** 최근 몇 시간 한 일(오래된 것부터 한 줄씩). 지금 하는 것은 끝 시각 없이 */
export async function recentDoings(now = Date.now()): Promise<string> {
  const since = now - SELF_LOG_MS;
  const rows: { at: number; line: string }[] = read().filter((e) => e.end > since)
    .map((e) => ({ at: e.at, line: e.end === e.at || e.fly ? `- ${hm(e.at)} ${e.label}` : `- ${hm(e.at)}–${hm(e.end)} ${e.label}` })); // 날기는 처음 시각만(횟수가 줄에 있다)
  if (IS_PHONE) for (const f of await macFlights(since, now)) rows.push({ at: f.at, line: `- ${hm(f.at)} 맥에서 ${f.label}` });
  const w = await lastWalk();
  if (w && walkStart(w) > since && walkStart(w) <= now) {
    rows.push({ at: walkStart(w), line: `- ${hm(walkStart(w))}–${walkEnd(w) > now ? "" : hm(walkEnd(w))} 산책${w.done ? "" : "(아직 다녀오는 중)"}` });
  }
  for (const d of await dreams(since)) rows.push({ at: d.at, line: `- ${hm(d.at)} 꿈: ${d.text}` });
  if (cur && now - cur.at >= MIN_MS) {
    // 산책 중엔 엔진이 멈춰 cur 가 묵었다 — '지금'이 아니라 나가기 전에 하던 일(이 기기가 나갔으면 그 시각까지)
    if (bigState() !== "walk") rows.push({ at: cur.at, line: `- ${hm(cur.at)}– ${cur.label}(지금)` });
    else rows.push({ at: cur.at, line: `- ${hm(cur.at)}${w && walkStart(w) > cur.at && walkStart(w) <= now ? `–${hm(walkStart(w))}` : ""} ${cur.label}` });
  }
  return rows.sort((a, b) => a.at - b.at).map((r) => r.line).join("\n");
}

const BIG = { awake: "깨어 있음", sleep: "졸거나 자는 중", walk: "산책 중", eat: "밥 먹는 중" } as const;

/** 한 줄 만들기가 실패해도(이상한 저장 값·대리 엔진) 그 줄만 '알 수 없음'으로 — 나머지 줄은 돌려준다(0.1.32: 한 곳 오류로 통째 실패) */
async function part(make: () => string | Promise<string>, fallback = "알 수 없음"): Promise<string> {
  try { return await make(); } catch { return fallback; }
}

/** 내부 도구 neko.self 의 결과: 지금 네 모습·자리·하는 일과 최근 기록 */
export async function selfStateText(now = Date.now()): Promise<string> {
  const heart = await loadHeart().catch(() => heartNow());
  const untold = await part(() => String(untoldSecrets(heart).length), "0");
  const away = bigState() === "walk";
  return (await Promise.all([
    part(() => `모습: ${lookText(useNekoStore.getState().appearance)}`, "모습: 알 수 없음"),
    // 산책 중이면 자리 설정(방·거실·마당)은 지금 있는 곳이 아니다 — 화면도 산책이면 마당이 아니라고 본다(NekoSlot). 엔진은 멈춰서 '지금' 글자는 묵었다
    part(() => (away ? `있는 곳: ${AWAY_PLACE}` : `있는 곳: ${PLACE_NAME[useNekoStore.getState().inYard ? "screen" : useNekoStore.getState().stage.placement]}${useNekoApp.getState().screenHidden ? "(사용자가 숨겨 둠)" : ""}`), "있는 곳: 알 수 없음"),
    away ? "" : part(() => `지금: ${cur?.label ?? "알 수 없음"}`),
    part(() => `상태: ${BIG[bigState()]}`, "상태: 알 수 없음"),
    // 지금 기분(neko/feeling — 게이지로 계산, 화면엔 안 보인다). 재료만 — 어떻게 쓸지는 네코가 정한다
    part(() => `기분: ${FEELING_TEXT[nekoFeeling()]}`, "기분: 알 수 없음"),
    part(() => bornLine(new Date(now)), ""), // 제 생일과 Day 수
    part(() => todayLine(new Date(now)), ""), // 오늘이 무슨 날인지(아무 날도 아니면 줄이 없다)
    part(async () => `최근 ${SELF_LOG_MS / 3_600_000}시간 한 일:\n${(await recentDoings(now)) || "- 기록 없음"}`, "최근 한 일: 알 수 없음"),
    // 속마음(docs/neko-heart.md §5): 사건 수 많은 순 12개, 털어놓은 비밀까지. 아직 말 안 한 비밀은 수만 — 내용은 첫마디로 털어놓을 때까지 모른다
    part(() => `내 속마음:\n${heartLines(heart, { secrets: "told", max: 12 }) || "- 아직 굳은 것 없음"}`, "내 속마음: 알 수 없음"),
    untold !== "0" ? `아직 말하지 않은 비밀: ${untold}개(내용은 지금 떠오르지 않는다)` : "",
    // 저절로 하는 것(엔진이 정한다 — neko.act 에 없다): 날기. 사실만
    `저절로 하는 것: 날기 — ${IS_PHONE ? "맥에서는 " : ""}${Object.values(FLY_WHY).map((x) => x.when).join(", ")} 탈것(${Object.values(RIDE_LABEL).join("·")}) 하나를 펴고 난다.${IS_PHONE ? " 폰에서는 안 난다." : ""} neko.act 로는 못 한다`,
    // 직접 고를 수 있는 행동(neko.act) — 이 자리에서 지금 되는 것만. 도구 표와 고리가 생기지 않게 쓸 때 불러온다
    part(async () => `지금 할 수 있는 행동(neko.act): ${(await import("./nekoAct")).actOptionsText()}`, "지금 할 수 있는 행동(neko.act): 알 수 없음"),
  ])).filter(Boolean).join("\n");
}
