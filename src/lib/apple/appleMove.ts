import { emit } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import { scheduleApi, todosApi } from "../../api/tauri";
import { APPLE_CAL_CHANGED, appleCalApi, fieldsOf, loadAppleCalSettings, saveAppleCalSettings, type RawEvent } from "./appleCal";
import { loadAppleRemSettings, remApi, saveAppleRemSettings, type RawReminder } from "./appleReminders";

/**
 * 원본 하나로(docs/neko-apple-calendar.md §5.2, 사용자 결정 안 A): 앱에 있던 앞으로의 일정·열린 할 일을 애플의 '네코' 캘린더·목록으로
 * 옮긴다. 저절로 옮기지 않고 사용자가 설정에서 누를 때만(맥). 옮긴 줄은 지우지 않고 표시만 해 숨기고(db::moved), 30일 동안
 * 되돌릴 수 있다. 되돌리면 옮겨 만든 것을 지우고 표시를 푼다.
 * 사용자가 고친 것은 지우지 않는다: 옮길 때 만든 것의 지문(제목·메모·때·장소, 할 일은 내용·메모·마감·끝냄)을 옮긴 곳 id 뒤에 적어
 * 두고(`id#지문`), 되돌릴 때 지금 지문이 같은 것만 지운다. 다르거나(고침) 못 찾거나(옮김·지움) 지문이 없는(옛 기록) 것은 애플 쪽을
 * 그대로 두고 앱 줄도 숨긴 채 둔다 — 고친 쪽이 사용자의 것이고, 앱 줄을 다시 보이면 두 벌이 된다. 몇 개를 남겼는지 알린다
 */

export type MoveKind = "event" | "todo";
export const NEKO_CAL = "네코";
const DAY = 86_400_000;

interface Moved { id: number; to: string; at: number }

const pad = (n: number) => String(n).padStart(2, "0");

/** 사용자가 고칠 만한 칸의 지문(같으면 안 고친 것) */
function sig(parts: (string | number | boolean | null | undefined)[]): string {
  let h = 0x811c9dc5;
  for (const ch of JSON.stringify(parts.map((p) => p ?? null))) h = Math.imul(h ^ ch.codePointAt(0)!, 0x01000193) >>> 0;
  return h.toString(36);
}
export const eventSig = (e: Pick<RawEvent, "title" | "notes" | "start" | "end" | "all_day" | "location">) =>
  sig([e.title, e.notes.trim(), e.start, e.end, e.all_day, e.location ?? ""]);
export const reminderSig = (r: Pick<RawReminder, "title" | "notes" | "due" | "due_all_day" | "done">) =>
  sig([r.title, r.notes.trim(), r.due, r.due_all_day, r.done]);

/** 옮긴 곳 글 → 애플 id 와 지문(옛 기록엔 지문이 없다) */
function parseTo(to: string): { id: string; sig: string | null } {
  const i = to.lastIndexOf("#");
  return i < 0 ? { id: to, sig: null } : { id: to.slice(0, i), sig: to.slice(i + 1) };
}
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
        to = `${raw.id}@${raw.start}#${eventSig(raw)}`;
      } else {
        const t = item as Awaited<ReturnType<typeof todosApi.list>>[number];
        const due = t.due_at ? fieldsOf({ start_at: t.due_at }) : null;
        const raw = await remApi.add(target, { title: t.content, ...(due?.start !== undefined ? { due: due.start, due_all_day: due.all_day } : {}) });
        to = `${raw.id}#${reminderSig(raw)}`;
      }
      if (await invoke<boolean>("apple_move_mark", { kind, id: item.id, to })) moved++;
    } catch {
      failed++;
    }
  }
  void emit(APPLE_CAL_CHANGED).catch(() => {});
  return { moved, failed };
}

/** 되돌리기: 옮겨 만든 것 중 그대로인 것만 지우고 표시를 푼다. 고쳤거나 옮겼거나 지웠거나 옛 기록이면 남긴다(kept) */
export async function undoMove(kind: MoveKind): Promise<{ undone: number; kept: number }> {
  const rows = await invoke<Moved[]>("apple_moved", { kind });
  let undone = 0, kept = 0;
  for (const r of rows) {
    try {
      const { id, sig: was } = parseTo(r.to);
      if (!was || !(await unchanged(kind, id, was))) { kept++; continue; }
      if (kind === "event") {
        const at = id.lastIndexOf("@");
        await appleCalApi.remove(id.slice(0, at), Number(id.slice(at + 1)), "this");
      } else {
        await remApi.remove(id);
      }
      if (await invoke<boolean>("apple_move_unmark", { kind, id: r.id })) undone++;
    } catch {
      kept++;
    }
  }
  void emit(APPLE_CAL_CHANGED).catch(() => {});
  return { undone, kept };
}

/** 옮겨 만든 것이 그 자리에 그대로 있고 지문이 같은가(사용자가 안 고쳤나) */
async function unchanged(kind: MoveKind, id: string, was: string): Promise<boolean> {
  if (kind === "event") {
    const at = id.lastIndexOf("@");
    const eid = id.slice(0, at), start = Number(id.slice(at + 1));
    const { ids } = await loadAppleCalSettings();
    const now = (await appleCalApi.events(start - DAY, start + DAY, ids)).find((e) => e.id === eid && e.start === start);
    return !!now && eventSig(now) === was;
  }
  const { ids } = await loadAppleRemSettings();
  const now = (await remApi.list(ids, 0)).find((x) => x.id === id);
  return !!now && reminderSig(now) === was;
}
