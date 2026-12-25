import { settingsApi } from "../api/tauri";
import { appEvents } from "../lib/events";
import { nowInZone, weekdayOf } from "../lib/time";
import { useNekoNeeds } from "./director/needsStore";

/**
 * 오늘이 무슨 날인가(사용자: 크리스마스·생일·공휴일·이벤트 날을 네코가 먼저 알게). 코드가 계산한다 — 모델 호출 없음.
 *
 * - 한국 기준: 공휴일(대체공휴일 포함)과 한국에서 흔히 챙기는 날. 날짜는 앱 시간대(lib/time nowInZone).
 * - 음력(설날·추석·부처님오신날·정월대보름)은 Intl 의 한국 음력(dangi) 달력으로 센다. 중국 음력(chinese)은 node 와 WKWebView
 *   (JavaScriptCore)가 2027·2030 설날에 서로 다른 날을 냈고 2027 은 한국 설날(2/7)과 중국 춘절(2/6)이 실제로 다르다. dangi 는
 *   2025~2035 를 두 엔진이 같게 냈다. 그 달력을 못 쓰는 엔진이면 음력 날은 건너뛴다(양력 날은 그대로).
 * - 대체공휴일: 삼일절·어린이날·부처님오신날·광복절·개천절·한글날·크리스마스가 토·일요일이거나 다른 공휴일과 겹치면, 설날·추석
 *   연휴가 일요일이거나 다른 공휴일과 겹치면 그다음 첫 평일(공휴일 아닌 날). 정부가 그때그때 정하는 임시공휴일·선거일은 모른다.
 * - 네코 생일: neko_needs 의 born 과 월·일이 같은 날, 처음 켠 그해는 빼고. 사용자 생일: 하루 한 번 기억 정리가 프로필·기억에서
 *   찾아 적는 맞추는 설정 키 user_birthday(MM-DD, 마이그레이션 20).
 * - 네코에겐 재료 한 줄로만 간다("오늘: …") — time.now·neko.self·생각하기 '지금'·산책 보고. 화면엔 새 글이 없다.
 */

const DAY_MS = 86_400_000;
const ymdOf = (t: number) => new Date(t).toISOString().slice(0, 10);
const utc = (ymd: string) => Date.parse(`${ymd}T00:00:00Z`);
const shift = (ymd: string, days: number) => ymdOf(utc(ymd) + days * DAY_MS);
const dow = (ymd: string) => new Date(utc(ymd)).getUTCDay();

/** 양력 공휴일(대체공휴일 대상 여부) */
const SOLAR_HOLIDAY: Record<string, { name: string; sub: boolean }> = {
  "01-01": { name: "신정", sub: false },
  "03-01": { name: "삼일절", sub: true },
  "05-05": { name: "어린이날", sub: true },
  "06-06": { name: "현충일", sub: false },
  "08-15": { name: "광복절", sub: true },
  "10-03": { name: "개천절", sub: true },
  "10-09": { name: "한글날", sub: true },
  "12-25": { name: "크리스마스", sub: true },
};
/** 쉬는 날은 아니지만 흔히 챙기는 날 */
const SOLAR_EVENT: Record<string, string> = {
  "02-14": "발렌타인데이", "03-14": "화이트데이", "05-08": "어버이날", "05-15": "스승의 날",
  "10-31": "할로윈", "11-11": "빼빼로데이", "12-24": "크리스마스 이브", "12-31": "한 해 마지막 날",
};

let lunarFmt: Intl.DateTimeFormat | null | undefined;
/** 한국 음력 월·일(윤달이면 null). dangi 달력을 못 쓰면 null */
export function lunarOf(ymd: string): { m: number; d: number } | null {
  if (lunarFmt === undefined) {
    try {
      const f = new Intl.DateTimeFormat("en-u-ca-dangi", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric" });
      lunarFmt = f.resolvedOptions().calendar === "dangi" ? f : null;
    } catch {
      lunarFmt = null;
    }
  }
  if (!lunarFmt) return null;
  if (lunarMemo.has(ymd)) return lunarMemo.get(ymd)!;
  const parts = lunarFmt.formatToParts(new Date(utc(ymd) + 3 * 3_600_000)); // 서울 정오
  const m = parts.find((p) => p.type === "month")?.value ?? "", d = parts.find((p) => p.type === "day")?.value ?? "";
  const out = /^\d+$/.test(m) && /^\d+$/.test(d) ? { m: Number(m), d: Number(d) } : null; // "4bis" = 윤4월
  lunarMemo.set(ymd, out);
  return out;
}
const lunarMemo = new Map<string, { m: number; d: number } | null>();
const lunarIs = (ymd: string, m: number, d: number) => { const l = lunarOf(ymd); return !!l && l.m === m && l.d === d; };

interface Holiday { name: string; sub: boolean; group?: "seol" | "chuseok" }

/** 그날의 공휴일(대체공휴일 빼고) */
function baseHolidays(ymd: string): Holiday[] {
  const out: Holiday[] = [];
  const solar = SOLAR_HOLIDAY[ymd.slice(5)];
  if (solar) out.push(solar);
  if (lunarIs(shift(ymd, 1), 1, 1)) out.push({ name: "섣달그믐(설날 연휴)", sub: true, group: "seol" });
  if (lunarIs(ymd, 1, 1)) out.push({ name: "설날", sub: true, group: "seol" });
  if (lunarIs(shift(ymd, -1), 1, 1)) out.push({ name: "설날 연휴", sub: true, group: "seol" });
  if (lunarIs(ymd, 4, 8)) out.push({ name: "부처님오신날", sub: true });
  for (const [d, name] of [[14, "추석 연휴"], [15, "추석"], [16, "추석 연휴"]] as const) if (lunarIs(ymd, 8, d)) out.push({ name, sub: true, group: "chuseok" });
  return out;
}

const yearCache = new Map<number, Map<string, string>>();
/** 그해 대체공휴일: 날짜 → 무엇을 대신하는지 */
function substitutes(year: number): Map<string, string> {
  const hit = yearCache.get(year);
  if (hit) return hit;
  const days: { ymd: string; hs: Holiday[] }[] = [];
  for (let t = Date.UTC(year, 0, 1); t < Date.UTC(year + 1, 0, 1); t += DAY_MS) {
    const ymd = ymdOf(t), hs = baseHolidays(ymd);
    if (hs.length) days.push({ ymd, hs });
  }
  const isHoliday = new Set(days.map((x) => x.ymd));
  // 대신 쉴 까닭(날짜 순): 연휴는 묶음째 한 번(일요일·겹침), 그 밖은 그날 한 번(토·일요일·겹침)
  const anchors: { after: string; of: string }[] = [];
  for (const group of ["seol", "chuseok"] as const) {
    const g = days.filter((x) => x.hs.some((h) => h.group === group));
    if (g.some((x) => dow(x.ymd) === 0 || x.hs.length > 1)) anchors.push({ after: g[g.length - 1].ymd, of: group === "seol" ? "설날" : "추석" });
  }
  for (const x of days) {
    if (x.hs.some((h) => h.group)) continue;
    const h = x.hs.find((o) => o.sub);
    if (h && (dow(x.ymd) === 0 || dow(x.ymd) === 6 || x.hs.length > 1)) anchors.push({ after: x.ymd, of: h.name });
  }
  const out = new Map<string, string>();
  for (const a of anchors.sort((p, q) => p.after.localeCompare(q.after))) {
    let d = shift(a.after, 1);
    while (dow(d) === 0 || dow(d) === 6 || isHoliday.has(d) || out.has(d)) d = shift(d, 1);
    out.set(d, a.of);
  }
  yearCache.set(year, out);
  return out;
}

/** 같은 월·일인가(2월 29일 생일은 평년엔 28일) */
function sameDay(ymd: string, md: string): boolean {
  const y = Number(ymd.slice(0, 4));
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  return ymd.slice(5) === (md === "02-29" && !leap ? "02-28" : md);
}

/** 그날 무슨 날인가(순수 함수). nekoBorn: YYYY-MM-DD, userBirthday: MM-DD */
export function specialDays(ymd: string, o: { nekoBorn?: string | null; userBirthday?: string | null } = {}): string[] {
  const out = baseHolidays(ymd).map((h) => `${h.name}(공휴일)`);
  const sub = substitutes(Number(ymd.slice(0, 4))).get(ymd);
  if (sub) out.push(`${sub} 대체공휴일`);
  const ev = SOLAR_EVENT[ymd.slice(5)];
  if (ev) out.push(ev);
  if (lunarIs(ymd, 1, 15)) out.push("정월대보름");
  if (o.nekoBorn && ymd.slice(0, 4) > o.nekoBorn.slice(0, 4) && sameDay(ymd, o.nekoBorn.slice(5))) out.push("네 생일");
  if (o.userBirthday && sameDay(ymd, o.userBirthday)) out.push("사용자 생일");
  return out;
}

// ── 사용자 생일(맞추는 설정 키) ──

export const BIRTHDAY_KEY = "user_birthday";
/** MM-DD 이고 있는 날짜인가 */
export function parseBirthday(raw: unknown): string | null {
  const s = typeof raw === "string" ? raw.trim() : "";
  const m = /^(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const d = new Date(Date.UTC(2000, Number(m[1]) - 1, Number(m[2])));
  return d.getUTCMonth() === Number(m[1]) - 1 && d.getUTCDate() === Number(m[2]) ? s : null;
}

let birthday: string | null = null;
let started = false;
/** 읽는 사이에 여기서 적었으면 읽은(옛) 값으로 덮지 않는다 */
let wrote = 0;
async function reload(): Promise<void> {
  const w = wrote;
  const v = parseBirthday(await settingsApi.get(BIRTHDAY_KEY).catch(() => null));
  if (w === wrote) birthday = v;
}
function start(): void {
  if (started) return;
  started = true;
  void reload().catch(() => {});
  appEvents.on("syncChanged", ({ colls }) => { if (colls.includes("setting")) void reload().catch(() => {}); });
}

/** 기억 정리가 찾은 생일을 적는다(다르면). 못 찾았으면 있던 값을 지우지 않는다 */
export async function saveBirthday(raw: unknown): Promise<void> {
  const b = parseBirthday(raw);
  if (!b) return;
  start();
  if (b === birthday) return;
  birthday = b;
  wrote++;
  await settingsApi.set(BIRTHDAY_KEY, b);
}

/** 태어난 날을 Day 1 로 센 오늘(앱 시간대의 자정에 넘어간다). born: YYYY-MM-DD */
export function dayOf(born: string, now = new Date()): number {
  const d = Math.round((Date.parse(`${nowInZone(now).date}T00:00:00Z`) - Date.parse(`${born.slice(0, 10)}T00:00:00Z`)) / 86_400_000);
  return Number.isFinite(d) ? Math.max(1, d + 1) : 1;
}
/** 네코에게 주는 제 생일과 Day 수 한 줄(사용자 2026-12-25). 셈은 앱이 한다 — 모델은 날짜 셈을 틀린다. 아직 모르면 "" */
export function bornLine(now = new Date()): string {
  const born = useNekoNeeds.getState().born;
  return born && /^\d{4}-\d{2}-\d{2}$/.test(born) ? `네가 태어난 날: ${born}(${weekdayOf(born)}), 오늘은 Day ${dayOf(born, now)}` : "";
}

/** 네코에게 주는 재료 한 줄. 아무 날도 아니면 "" */
export function todayLine(now = new Date()): string {
  start();
  const days = specialDays(nowInZone(now).date, { nekoBorn: useNekoNeeds.getState().born, userBirthday: birthday });
  return days.length ? `오늘: ${days.join(" · ")}` : "";
}

/** 시험 전용 */
export function __resetSpecialDays(): void { birthday = null; started = false; wrote = 0; }
