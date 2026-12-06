import { emit } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import { scheduleApi, todosApi } from "../api/tauri";
import { APPLE_CAL_CHANGED, appleCalApi, fieldsOf, loadAppleCalSettings, saveAppleCalSettings } from "./appleCal";
import { loadAppleRemSettings, remApi, saveAppleRemSettings } from "./appleReminders";

/**
 * 원본 하나로(docs/neko-apple-calendar.md §5.2, 사용자 결정 안 A): 앱에 있던 앞으로의 일정·열린 할 일을 애플의 '네코' 캘린더·목록으로
 * 옮긴다. 저절로 옮기지 않고 사용자가 설정에서 누를 때만(맥). 옮긴 줄은 지우지 않고 표시만 해 숨기고(db::moved), 30일 동안
 * 되돌릴 수 있다. 되돌리면 옮겨 만든 것을 지우고 표시를 푼다 — 그사이 캘린더 앱에서 다른 때로 옮긴 일정은 지우지 않고 남긴다
 */

export type MoveKind = "event" | "todo";
export const NEKO_CAL = "네코";
const DAY = 86_400_000;

interface Moved { id: number; to: string; at: number }

const pad = (n: number) => String(n).padStart(2, "0");
const today = (now: number) => { const d = new Date(now); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

/** 옮길 것: 앞으로의 일정(끝 — 없으면 시작 — 이 오늘 이후), 열린 할 일 */
async function movable(kind: MoveKind, now: number) {
  if (kind === "todo") return todosApi.list();
  const t = today(now);
  return (await scheduleApi.list("all")).filter((e) => (e.end_at ?? e.start_at).slice(0, 10) >= t);
}

export async function movableCount(kind: MoveKind, now = Date.now()): Promise<number> {
  return (await movable(kind, now).catch(() => [])).length;
}

/** 옮긴 줄(되돌릴 수 있는 것)과 되돌리기가 남은 날 */
export async function movedInfo(kind: MoveKind, now = Date.now()): Promise<{ n: number; daysLeft: number }> {
  const rows = await invoke<Moved[]>("apple_moved", { kind }).catch(() => []);
  if (!rows.length) return { n: 0, daysLeft: 0 };
  const first = Math.min(...rows.map((r) => r.at));
  return { n: rows.length, daysLeft: Math.max(0, Math.ceil((first + 30 * DAY - now) / DAY)) };
}

/** '네코' 캘린더·목록(없으면 만든다)을 고른 것에 넣는다 — 옮긴 것이 화면에 보이게 */
async function nekoTarget(kind: MoveKind): Promise<string> {
  const id = await invoke<string>("apple_cal_ensure", { title: NEKO_CAL, reminders: kind === "todo" });
  if (kind === "event") {
    const s = await loadAppleCalSettings();
    if (!s.ids.includes(id)) await saveAppleCalSettings(s.on, [...s.ids, id]);
  } else {
    const s = await loadAppleRemSettings();
    if (!s.ids.includes(id)) await saveAppleRemSettings(s.on, [...s.ids, id]);
  }
  return id;
}

/** 옮기기. 하나가 실패해도 나머지는 옮기고 수를 센다 */
export async function moveToApple(kind: MoveKind, now = Date.now()): Promise<{ moved: number; failed: number }> {
  const target = await nekoTarget(kind);
  let moved = 0, failed = 0;
  for (const item of await movable(kind, now)) {
    try {
      let to: string;
      if (kind === "event") {
        const e = item as Awaited<ReturnType<typeof scheduleApi.list>>[number];
        const raw = await appleCalApi.add(target, fieldsOf({ title: e.title, start_at: e.start_at, end_at: e.end_at ?? undefined, memo: e.notes ?? undefined }));
        to = `${raw.id}@${raw.start}`;
      } else {
        const t = item as Awaited<ReturnType<typeof todosApi.list>>[number];
        const due = t.due_at ? fieldsOf({ start_at: t.due_at }) : null;
        const raw = await remApi.add(target, { title: t.content, ...(due?.start !== undefined ? { due: due.start, due_all_day: due.all_day } : {}) });
        to = raw.id;
      }
      if (await invoke<boolean>("apple_move_mark", { kind, id: item.id, to })) moved++;
    } catch {
      failed++;
    }
  }
  void emit(APPLE_CAL_CHANGED).catch(() => {});
  return { moved, failed };
}

/** 되돌리기: 옮겨 만든 것을 지우고 표시를 푼다. 캘린더 앱에서 다른 때로 옮긴 일정은 남긴다(kept) */
export async function undoMove(kind: MoveKind): Promise<{ undone: number; kept: number }> {
  const rows = await invoke<Moved[]>("apple_moved", { kind });
  let undone = 0, kept = 0;
  for (const r of rows) {
    try {
      if (kind === "event") {
        const at = r.to.lastIndexOf("@");
        const eid = r.to.slice(0, at), start = Number(r.to.slice(at + 1));
        // 그 회차가 그 자리에 그대로면 지운다. 없으면(사용자가 옮겼거나 지웠다) 지우지 않는다 — 옮겼으면 남기고 표시도 둔다
        const removed = await appleCalApi.remove(eid, start, "this").then(() => true, () => false);
        if (!removed && (await stillElsewhere(eid, start))) { kept++; continue; }
      } else {
        await remApi.remove(r.to).catch(() => {}); // 이미 지웠으면 그대로 되돌린다
      }
      if (await invoke<boolean>("apple_move_unmark", { kind, id: r.id })) undone++;
    } catch {
      kept++;
    }
  }
  void emit(APPLE_CAL_CHANGED).catch(() => {});
  return { undone, kept };
}

/** 그 일정이 다른 때로 옮겨져 아직 있나(앞뒤 60일, 고른 캘린더 안) */
async function stillElsewhere(eid: string, start: number): Promise<boolean> {
  const { ids } = await loadAppleCalSettings();
  const found = await appleCalApi.events(start - 60 * DAY, start + 60 * DAY, ids).catch(() => []);
  return found.some((e) => e.id === eid);
}
