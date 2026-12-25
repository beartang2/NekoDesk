/**
 * 폰 일정 알림 — 앱이 꺼져 있어도 일정 15분 전에 알림이 오게, 다가오는 일정(7일 안, 20개까지 — schedule_list week)을
 * iOS 에 예약해 둔다(사용자 결정 2026-12-11). 글은 맥의 일정 알림과 같다(이름 그대로).
 * 앱이 열려 있는 동안의 1분 확인(App.tsx)은 예약해 둔 일정을 건너뛰고, 예약한 때가 지난 것은 iOS 가 띄웠으니
 * 알린 것으로 친다 — 같은 알림이 두 번 오지 않게. 하루짜리(all_day)는 맥처럼 알리지 않는다.
 */
import { invoke } from "@tauri-apps/api/core";
import type { ScheduleEvent } from "../agent/types";
import { parseEventDate } from "../components/rightpanel/RightPanel";

export const LEAD_MS = 15 * 60_000;
const SENT_KEY = "nekodesk_alerts_sent";

export type Alert = { id: number; at: number; title: string; body: string };

export function alertsFor(events: ScheduleEvent[], now: number): Alert[] {
  return events.flatMap((ev) => {
    if (ev.all_day) return [];
    const at = parseEventDate(ev.start_at).getTime() - LEAD_MS;
    return at > now ? [{ id: ev.id, at, title: `📅 ${ev.title}`, body: "15분 후 시작합니다" }] : [];
  });
}

function readSent(): Alert[] {
  try {
    const v = JSON.parse(localStorage.getItem(SENT_KEY) ?? "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

/**
 * 예약을 지금 일정에 맞춘다(바뀐 게 있을 때만 다시 건다). `pending`: 예약해 둔 일정 — 1분 확인이 건너뛴다.
 * `delivered`: 지난번 예약 중 때가 지난 것 — iOS 가 띄웠다. 예약이 실패하면 둘 다 비어 1분 확인이 맡는다
 */
export async function syncAlerts(events: ScheduleEvent[], now: number): Promise<{ pending: Set<number>; delivered: number[] }> {
  const prev = readSent();
  const delivered = prev.filter((a) => a.at <= now).map((a) => a.id);
  const next = alertsFor(events, now);
  const json = JSON.stringify(next);
  if (json !== JSON.stringify(prev)) {
    try {
      await invoke("alerts_schedule", { alerts: next });
    } catch {
      localStorage.removeItem(SENT_KEY);
      return { pending: new Set(), delivered };
    }
    localStorage.setItem(SENT_KEY, json);
  }
  return { pending: new Set(next.map((a) => a.id)), delivered };
}
