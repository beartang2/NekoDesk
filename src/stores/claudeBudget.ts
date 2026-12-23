import { create } from "zustand";
import { estimateCostUsd } from "../lib/claude-models";

/**
 * Claude 사용액 장부와 월 예산.
 *
 * Max 요금제의 API 크레딧은 달력의 1일이 아니라 **결제일**마다 새로 들어오고 남은 건
 * 이월되지 않는다. 그래서 장부도 사용자가 정한 "갱신일"에 0 으로 돌아간다.
 *
 * Console 에도 지출 한도가 있지만 두 겹으로 둔다. 같은 조직의 다른 키(다른 사이트)와
 * 잔액을 나눠 쓰고, Console 의 조직 한도는 매달 1일에 초기화돼서 크레딧 갱신일과 어긋날
 * 수 있다. 네코 몫은 네코가 스스로 세다가 넘기 전에 멈춘다.
 *
 * 금액은 응답의 usage(prompt/completion 토큰)로 계산한 추정치다. 정확한 청구액은
 * Console 의 Cost 페이지가 기준이다.
 */

export interface ClaudeUsage {
  /** 이 장부가 세기 시작한 날(로컬 날짜, YYYY-MM-DD). */
  periodStart: string;
  spentUsd: number;
  inputTokens: number;
  outputTokens: number;
  requests: number;
  /** 캐시를 세기 시작한 뒤 보낸 프롬프트 토큰(적중률의 분모). 그 전에 시작한 주기의 장부엔 없다 */
  cachePromptTokens?: number;
  /** 그 가운데 캐시에서 읽은 토큰 */
  cacheReadTokens?: number;
  /** 캐시로 아낀 금액: 읽기로 덜 낸 값 − 쓰기에 더 낸 값. 쓰기만 하고 못 읽으면 음수다 */
  savedUsd?: number;
}

/** 이번 주기의 캐시 적중률(0~1): 캐시에서 읽은 토큰 / 보낸 프롬프트 토큰. 센 것이 없으면 null */
export const cacheHitRate = (u: ClaudeUsage): number | null => (u.cachePromptTokens ? (u.cacheReadTokens ?? 0) / u.cachePromptTokens : null);

export interface ClaudeBudgetSettings {
  /** 이번 주기에 네코가 쓸 수 있는 금액. 0 이하면 제한 없음. */
  budgetUsd: number;
  /** 크레딧이 새로 들어오는 날(1~28). 29~31일 결제는 28로 친다 — 2월에도 매달 오는 날이어야 한다. */
  resetDay: number;
}

export const DEFAULT_BUDGET: ClaudeBudgetSettings = { budgetUsd: 80, resetDay: 1 };

const USAGE_KEY = "nekodesk_claude_usage";
const SETTINGS_KEY = "nekodesk_claude_budget";

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

export function clampResetDay(day: number): number {
  if (!Number.isFinite(day)) return 1;
  return Math.min(28, Math.max(1, Math.round(day)));
}

/** `now` 가 속한 주기의 시작일. 갱신일 전이면 지난달 갱신일부터다. */
export function periodStartFor(now: Date, resetDay: number): string {
  const day = clampResetDay(resetDay);
  let y = now.getFullYear();
  let m = now.getMonth(); // 0-based
  if (now.getDate() < day) {
    m -= 1;
    if (m < 0) { m = 11; y -= 1; }
  }
  return `${y}-${pad(m + 1)}-${pad(day)}`;
}

/** 다음 갱신일(로컬 날짜). 화면에 "N일 남음" 을 띄울 때 쓴다. */
export function nextResetFor(now: Date, resetDay: number): string {
  const [y, m] = periodStartFor(now, resetDay).split("-").map(Number);
  const next = new Date(y, m, clampResetDay(resetDay)); // m 은 1-based 라 그대로 넣으면 다음 달
  return `${next.getFullYear()}-${pad(next.getMonth() + 1)}-${pad(next.getDate())}`;
}

function emptyUsage(periodStart: string): ClaudeUsage {
  return { periodStart, spentUsd: 0, inputTokens: 0, outputTokens: 0, requests: 0 };
}

function loadSettings(): ClaudeBudgetSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<ClaudeBudgetSettings>) : {};
    return {
      budgetUsd: typeof parsed.budgetUsd === "number" ? parsed.budgetUsd : DEFAULT_BUDGET.budgetUsd,
      resetDay: clampResetDay(parsed.resetDay ?? DEFAULT_BUDGET.resetDay),
    };
  } catch {
    return { ...DEFAULT_BUDGET };
  }
}

function loadUsage(): ClaudeUsage | null {
  try {
    const raw = localStorage.getItem(USAGE_KEY);
    return raw ? (JSON.parse(raw) as ClaudeUsage) : null;
  } catch {
    return null;
  }
}

/** 장부가 지난 주기 것이면 새 주기로 넘긴다. */
export function rollover(usage: ClaudeUsage | null, now: Date, resetDay: number): ClaudeUsage {
  const start = periodStartFor(now, resetDay);
  return usage && usage.periodStart === start ? usage : emptyUsage(start);
}

interface ClaudeBudgetStore {
  settings: ClaudeBudgetSettings;
  usage: ClaudeUsage;
  setSettings: (s: Partial<ClaudeBudgetSettings>) => void;
  /**
   * 응답 하나가 끝날 때 부른다. extraUsd 는 토큰 밖의 요금(웹 검색 횟수값)과 캐시 쓰기·읽기의 값 차이.
   * cache: 그 응답이 캐시에서 읽은 토큰과 캐시로 아낀 금액(agent/llm-transport recordUsage 가 넘긴다).
   */
  record: (model: string, promptTokens: number, completionTokens: number, extraUsd?: number, cache?: { read: number; savedUsd: number }) => void;
  /** 화면을 다시 그리기 전에 주기가 바뀌었는지 확인한다(앱을 며칠 켜둔 경우). */
  refresh: () => void;
}

const initialSettings = loadSettings();

export const useClaudeBudget = create<ClaudeBudgetStore>((set, get) => ({
  settings: initialSettings,
  usage: rollover(loadUsage(), new Date(), initialSettings.resetDay),

  setSettings: (patch) => {
    const settings = {
      ...get().settings,
      ...patch,
      resetDay: clampResetDay(patch.resetDay ?? get().settings.resetDay),
    };
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    // 갱신일을 바꾸면 지금 주기도 바뀔 수 있다. 같은 주기면 지금까지 쓴 건 그대로 둔다.
    const usage = rollover(get().usage, new Date(), settings.resetDay);
    localStorage.setItem(USAGE_KEY, JSON.stringify(usage));
    set({ settings, usage });
  },

  record: (model, promptTokens, completionTokens, extraUsd = 0, cache) => {
    const base = rollover(get().usage, new Date(), get().settings.resetDay);
    const usage: ClaudeUsage = {
      ...base,
      spentUsd: base.spentUsd + estimateCostUsd(model, promptTokens, completionTokens) + extraUsd,
      inputTokens: base.inputTokens + promptTokens,
      outputTokens: base.outputTokens + completionTokens,
      requests: base.requests + 1,
      ...(cache
        ? {
            cachePromptTokens: (base.cachePromptTokens ?? 0) + promptTokens,
            cacheReadTokens: (base.cacheReadTokens ?? 0) + cache.read,
            savedUsd: (base.savedUsd ?? 0) + cache.savedUsd,
          }
        : {}),
    };
    localStorage.setItem(USAGE_KEY, JSON.stringify(usage));
    set({ usage });
  },

  refresh: () => {
    const usage = rollover(get().usage, new Date(), get().settings.resetDay);
    if (usage !== get().usage) {
      localStorage.setItem(USAGE_KEY, JSON.stringify(usage));
      set({ usage });
    }
  },
}));

// ── 월 지출 한도 멈춤과 자동 호출 쉬기 ─────────────────────────────────────────
//
// Console 의 조직 월 지출 한도에 닿으면 API 가 429(rate_limit_error, error.details.error_code
// = "enforced_spend_limit_reached")로 막는다. 풀리는 때까지 네코가 스스로 하는 호출을 멈춘다(사용자 말은 늘 보내 본다 —
// 그사이 한도를 올렸을 수 있다). 호출이 하나라도 되면 바로 푼다(agent/claude-sdk 의 전송 자리 한 곳에서 적고 푼다).

const PAUSE_KEY = "nekodesk_claude_spend_pause";
/** 앱 예산의 이만큼을 쓰면 네코가 스스로 하는 호출만 쉰다(사용자가 시킨 일은 100% 까지) */
export const AUTO_SHARE = 0.85;
/** 읽은 날짜·적어 둔 값이 이보다 멀면 믿지 않는다(잘못 읽어 오래 막히지 않게) */
const PAUSE_MAX_MS = 40 * 86_400_000;
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/** 월 지출 한도 오류인가(본문 JSON 이나 메시지). 일시적인 429(분당 한도)와 가른다 */
export function isSpendLimit(text: string): boolean {
  return /enforced_spend_limit_reached|specified API usage limits/i.test(text);
}

/** 다음 달 1일 00:00 UTC — 월 지출 한도가 새로 시작하는 때. 오류에서 날짜를 못 읽으면 이때까지로 본다 */
export function nextMonthUtc(now: number): number {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
}

/**
 * 오류 글에서 다시 쓸 수 있는 때(ms)를 읽는다. 문구가 정해진 게 아니라(공식 문서에 없다) 흔한 두 꼴만 본다:
 * `2027-01-01T00:00:00Z`·`2027-01-01 at 00:00 UTC` 와 `January 1, 2027 at 12:00 AM UTC`. 시간대가 없으면 UTC 로 본다. 못 읽으면 null
 */
export function resumeAtOf(text: string, now: number): number | null {
  let t = NaN;
  const iso = /(\d{4}-\d{2}-\d{2})(?:(?:T|\s+(?:at\s+)?)(\d{1,2}:\d{2}(?::\d{2})?))?\s*(Z|UTC|GMT|[+-]\d{2}:?\d{2})?/i.exec(text);
  if (iso) {
    const [, day, time = "00:00", zone = "Z"] = iso;
    const z = /^[+-]/.test(zone) ? zone.replace(/^([+-]\d{2}):?(\d{2})$/, "$1:$2") : "Z";
    t = Date.parse(`${day}T${time.length === 4 ? `0${time}` : time}${z}`);
  } else {
    const m = new RegExp(`(${MONTHS.join("|")})\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})(?:,?\\s+(?:at\\s+)?(\\d{1,2}):(\\d{2})\\s*(am|pm)?)?`, "i").exec(text);
    if (m) {
      let h = Number(m[4] ?? 0);
      if (m[6]) h = (h % 12) + (m[6].toLowerCase() === "pm" ? 12 : 0);
      t = Date.UTC(Number(m[3]), MONTHS.indexOf(m[1].toLowerCase()), Number(m[2]), h, Number(m[5] ?? 0));
    }
  }
  return Number.isFinite(t) && t - now <= PAUSE_MAX_MS ? t : null;
}

/** 월 지출 한도 오류를 받았다: 풀리는 때까지 멈춤을 적는다(앱을 다시 켜도 남는다). 적은 때를 돌려준다 */
export function noteSpendLimit(text: string, now = Date.now()): number {
  const until = resumeAtOf(text, now) ?? nextMonthUtc(now);
  try { localStorage.setItem(PAUSE_KEY, String(until)); } catch { /* 이번 실행 동안만 모른다 */ }
  return until;
}

/** Claude 호출이 됐다: 멈춤을 푼다 */
export function clearSpendPause(): void {
  try { localStorage.removeItem(PAUSE_KEY); } catch { /* 없음 */ }
}

/** 멈춤이 걸려 있으면 풀리는 때(ms), 아니면 null. 지났거나 이상한 값이면 없는 것으로 본다 */
export function spendPauseUntil(now = Date.now()): number | null {
  let v = NaN;
  try { v = Number(localStorage.getItem(PAUSE_KEY) ?? NaN); } catch { /* 없음 */ }
  return Number.isFinite(v) && v > now && v - now <= PAUSE_MAX_MS ? v : null;
}

/** 사용자의 현지 시각으로(예: 1월 1일 (금) 오전 9:00) */
function whenText(at: number): string {
  return new Date(at).toLocaleString("ko-KR", { month: "long", day: "numeric", weekday: "short", hour: "numeric", minute: "2-digit" });
}

/** 월 지출 한도 오류를 사용자에게 알리는 말. 날짜를 못 읽었으면 한도가 새로 시작하는 때(다음 달 1일 0시 UTC)로 어림한다 */
export function spendLimitMessage(text: string, now = Date.now()): string {
  const read = resumeAtOf(text, now);
  const when = whenText(read ?? nextMonthUtc(now));
  return `Claude 월 지출 한도(Console 의 조직 한도)에 닿아 막혔어. ${read ? `${when}에` : `한도가 새로 시작하는 ${when}쯤`} 다시 풀려. ` +
    "Console 의 Limits 에서 한도를 올리면 바로 다시 쓸 수 있어. 그때까지 네코가 스스로 하는 일은 쉬고, 말을 걸면 그때마다 다시 보내 볼게.";
}

/**
 * 네코가 스스로 하는 호출(산책·생각·그림·쉴 때 정리·일기·꿈)을 새로 시작해도 되나. 안 되면 까닭, 되면 null.
 * 월 지출 한도로 멈췄거나, 앱 예산의 85% 를 썼으면 쉰다. 사용자가 시킨 일은 이걸 보지 않는다(budgetBlockReason — 100%).
 * 이미 시작한 일은 끊지 않는다 — 시작할 때만 부른다.
 */
export function autoBlockReason(now = Date.now()): string | null {
  const until = spendPauseUntil(now);
  if (until) return `Claude 월 지출 한도로 ${whenText(until)}까지 쉬는 중`;
  useClaudeBudget.getState().refresh();
  const { settings, usage } = useClaudeBudget.getState();
  if (settings.budgetUsd > 0 && usage.spentUsd >= settings.budgetUsd * AUTO_SHARE) {
    return `이번 주기 Claude 예산의 ${Math.round(AUTO_SHARE * 100)}% 를 써서 스스로 하는 일은 쉬는 중`;
  }
  return null;
}

/** 예산을 다 썼으면 그 이유를 담은 메시지, 아니면 null. 요청을 보내기 직전에 부른다. */
export function budgetBlockReason(): string | null {
  const store = useClaudeBudget.getState();
  store.refresh();
  const { settings, usage } = useClaudeBudget.getState();
  if (settings.budgetUsd <= 0 || usage.spentUsd < settings.budgetUsd) return null;
  const next = nextResetFor(new Date(), settings.resetDay);
  return `이번 주기 Claude 예산 $${settings.budgetUsd} 를 다 썼어($${usage.spentUsd.toFixed(2)}). ` +
    `${next} 에 다시 쓸 수 있어. 급하면 메뉴 → 시스템 → 모델 프로필에서 예산을 늘리거나 로컬 모델로 바꿔줘.`;
}
