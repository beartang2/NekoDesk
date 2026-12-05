import { conversationApi, settingsApi } from "../api/tauri";
import { dayStart, DAY_START_HOUR, localYmd, writeDayClose } from "../agent/day-close";
import { serializeMeta, type ChatMessage } from "../hooks/useAgentLoop";
import { notifyIfAway } from "../lib/notify";
import { clock } from "../lib/time";
import { budgetBlockReason } from "../stores/claudeBudget";
import { useMessageStore } from "../stores/messageStore";
import { relistSessions, useSessionStore } from "../stores/sessionStore";
import { isClaudeActive, nekoNameOf, useSettingsStore } from "../stores/settingsStore";
import { nekoWrites, useNekoApp } from "./director/stores";
import { leaderUsedAt } from "./presence";

/**
 * 하루 마무리 정리의 때와 붙이는 곳(docs/neko-day-close.md §3·§4). 매분 한 번 본다: 설정한 시각(기본 20:00)이 지났고 그날(새벽 4시
 * 경계) 아직 안 했으면 지금 대화에 앱 기록 한 칸으로 붙이고, 창을 안 보고 있으면 고정 문장 알림을 띄운다. 맥·폰 합쳐 하루 한 번 —
 * 맞추는 설정 키 day_close_done 에 그날을 부르기 전에 적고, 다른 기기가 앞이면(최근 1시간 안에 쓰임) 그 기기에 맡긴다.
 */

/** 맞추는 설정 키(마이그레이션 21): 켬·시각 / 그날 했다 */
export const SETTING_KEY = "day_close";
export const DONE_KEY = "day_close_done";
/** 대화 칸 이름(앱 기록 — 모델에게만 출처가 붙는다) */
export const DAY_CLOSE_LOG = "하루 마무리";
/** 알림 본문 — 잠금 화면에 보일 수 있어 정리 내용·대화·일정 제목을 싣지 않는다 */
export const NOTICE = "오늘 하루를 정리해 뒀어";

export interface DayCloseSetting { on: boolean; at: string }
export const DEFAULT_SETTING: DayCloseSetting = { on: true, at: "20:00" };

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
/** 사용자가 방금 앱을 만졌으면 이만큼 기다린다… */
const IDLE_MS = 60_000;
/** …다만 시각에서 이만큼 지나면 더 안 기다린다(답하는 중만 아니면) */
const WAIT_MAX_MS = 30 * 60_000;
/** 다른 기기가 앞이어도 이만큼 안 쓰였으면 이 기기가 한다 */
const LEADER_STALE_MS = 3_600_000;
/** 켠 뒤 첫 확인 — 다른 기기가 한 것(day_close_done)을 먼저 받게 */
const FIRST_CHECK_MS = 120_000;
const TICK_MS = 60_000;
/** 사용자 쪽 재료가 비었던 날 다시 보는 간격 */
const EMPTY_RETRY_MS = 10 * 60_000;

export function parseSetting(raw: string | null): DayCloseSetting {
  try {
    const v = JSON.parse(raw ?? "null") as Partial<DayCloseSetting> | null;
    return { on: typeof v?.on === "boolean" ? v.on : DEFAULT_SETTING.on, at: typeof v?.at === "string" && HHMM.test(v.at) ? v.at : DEFAULT_SETTING.at };
  } catch {
    return DEFAULT_SETTING;
  }
}

export const loadDayClose = async (): Promise<DayCloseSetting> => parseSetting(await settingsApi.get(SETTING_KEY).catch(() => null));

/** 설정에서 바꿨을 때만 적는다(고른 적 없으면 기본값 — DB 에 안 적어 다른 기기 값을 안 덮는다) */
export async function saveDayClose(v: DayCloseSetting): Promise<void> {
  await settingsApi.set(SETTING_KEY, JSON.stringify({ on: v.on, at: HHMM.test(v.at) ? v.at : DEFAULT_SETTING.at }));
}

/** 그날(dayStart)의 정리 시각. 시각이 새벽 4시 전이면 다음 날 그 시각(그날 밤) */
export function dueAt(day: Date, at: string): Date {
  const [h, m] = at.split(":").map(Number);
  const d = new Date(day);
  if (h < DAY_START_HOUR) d.setDate(d.getDate() + 1);
  d.setHours(h, m, 0, 0);
  return d;
}

export interface Moment {
  now: Date;
  setting: DayCloseSetting;
  /** day_close_done 값 */
  done: string | null;
  /** 어느 대화든 네코가 답하는 중 */
  running: boolean;
  /** 마지막으로 앱을 만진 뒤 지난 시간 */
  idleMs: number;
  claude: boolean;
  budgetBlocked: boolean;
  /** 다른 기기가 앞이면 그 기기를 마지막으로 쓴 때(ms), 아니면 null */
  leaderUsedAt: number | null;
}

/** 지금 할까: run = 한다, wait = 조금 뒤 다시 본다(답하는 중·방금 만짐), no = 안 한다(때가 아님·이미 함·막힘·다른 기기 차례) */
export function decide(m: Moment): "run" | "wait" | "no" {
  if (!m.setting.on || !m.claude || m.budgetBlocked) return "no";
  const day = dayStart(m.now), due = dueAt(day, m.setting.at);
  if (m.now < due || m.done === localYmd(day)) return "no";
  if (m.leaderUsedAt !== null && m.now.getTime() - m.leaderUsedAt < LEADER_STALE_MS) return "no";
  if (m.running) return "wait";
  if (m.idleMs < IDLE_MS && m.now.getTime() - due.getTime() < WAIT_MAX_MS) return "wait";
  return "run";
}

const running = () => Object.values(useMessageStore.getState().messages).some((list) => list.some((x) => x.isStreaming));

let busy = false;
let emptyUntil = 0;

/** 한 번 본다(매분). 하면 붙인 글을, 안 하면 null */
export async function checkDayClose(now = new Date()): Promise<string | null> {
  if (busy || now.getTime() < emptyUntil) return null;
  const [setting, done] = await Promise.all([loadDayClose(), settingsApi.get(DONE_KEY).catch(() => null)]);
  const go = decide({
    now, setting, done, running: running(), idleMs: performance.now() - useNekoApp.getState().lastActiveAt,
    claude: isClaudeActive(), budgetBlocked: !!budgetBlockReason(), leaderUsedAt: leaderUsedAt(),
  });
  if (go !== "run") return null;
  busy = true;
  try {
    const day = localYmd(dayStart(now));
    const sid = useSessionStore.getState().activeId;
    // 부르기 전에 적는다 — 실패해도 그날은 다시 안 한다(같은 실패로 비용을 거듭 쓰지 않게). 사용자 쪽이 비었으면 안 적고 나중에 다시 본다
    const text = await nekoWrites(writeDayClose(now, undefined, async () => { await settingsApi.set(DONE_KEY, day); }));
    if (text === null) {
      emptyUntil = now.getTime() + EMPTY_RETRY_MS;
      return null;
    }
    const msg: ChatMessage = { id: crypto.randomUUID(), role: "assistant", content: text, time: clock(), steps: [], isStreaming: false, byApp: DAY_CLOSE_LOG };
    useMessageStore.getState().patch(sid, (prev) => [...prev, msg]);
    void conversationApi.save(sid, "assistant", text, undefined, serializeMeta({ byApp: DAY_CLOSE_LOG })).then(relistSessions).catch(() => {});
    void notifyIfAway(nekoNameOf(useSettingsStore.getState()), NOTICE);
    return text;
  } catch {
    return null;
  } finally {
    busy = false;
  }
}

let started = false;
/** 메인 창에서 한 번(main.tsx) */
export function startDayClose(): void {
  if (started) return;
  started = true;
  setTimeout(() => {
    void checkDayClose();
    setInterval(() => void checkDayClose(), TICK_MS);
  }, FIRST_CHECK_MS);
}
