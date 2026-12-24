// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

/** 원본 하나로 옮기기·되돌리기(5단계): EventKit·DB 는 가짜(invoke). 사용자가 고친 것은 되돌릴 때 지우지 않는다 */
const h = vi.hoisted(() => ({
  db: new Map<string, string>(),
  args: [] as [string, Record<string, unknown>][],
  events: [] as unknown[],
  todos: [] as unknown[],
  moved: [] as unknown[],
  appleEvents: [] as Record<string, unknown>[],
  reminders: [] as Record<string, unknown>[],
}));
const rawEvent = (title: string, extra: Record<string, unknown> = {}) =>
  ({ id: `e-${title}`, cal: "neko-cal", title, start: 111, end: 222, all_day: false, notes: "", recurring: false, invited: false, location: "", ...extra });
const rawRem = (title: string, extra: Record<string, unknown> = {}) =>
  ({ id: `r-${title}`, list: "neko-list", title, notes: "", due: null, due_all_day: false, done: false, done_at: null, ...extra });
vi.mock("@tauri-apps/api/core", () => ({
  invoke: async (cmd: string, args: Record<string, unknown> = {}) => {
    h.args.push([cmd, args]);
    switch (cmd) {
      case "schedule_list": return h.events;
      case "todo_list": return h.todos;
      case "apple_cal_ensure": return args.reminders ? "neko-list" : "neko-cal";
      case "apple_cal_add": return rawEvent((args.fields as { title: string }).title);
      case "apple_rem_add": return rawRem((args.fields as { title: string }).title);
      case "apple_move_mark": return true;
      case "apple_move_unmark": return true;
      case "apple_moved": return h.moved;
      case "apple_cal_events": return h.appleEvents;
      case "apple_rem_list": return h.reminders;
      default: return null;
    }
  },
}));
vi.mock("@tauri-apps/api/event", () => ({ emit: async () => {} }));
vi.mock("../../api/tauri", async (orig) => ({
  ...(await orig<object>()),
  settingsApi: { get: async (k: string) => h.db.get(k) ?? null, set: async (k: string, v: string) => void h.db.set(k, v) },
}));

import { eventSig, movableCount, movedInfo, moveToApple, reminderSig, undoMove } from "./appleMove";

const T = Date.UTC(2026, 11, 6, 12);
const ev = (id: number, title: string, start_at: string, end_at: string | null = null) => ({ id, title, start_at, end_at, notes: null, all_day: false, created_at: "" });
const calls = (cmd: string) => h.args.filter(([c]) => c === cmd).map(([, a]) => a);

beforeEach(() => {
  h.db.clear(); h.args = []; h.moved = []; h.appleEvents = []; h.reminders = [];
  h.events = [ev(1, "지난 일", "2026-12-01"), ev(2, "여행", "2026-12-04", "2026-12-08"), ev(3, "치과", "2026-12-10T15:00")];
  h.todos = [{ id: 7, content: "우유", status: "open", priority: null, due_at: "2026-12-09", created_at: "", completed_at: null }];
});

describe("옮기기", () => {
  it("앞으로의 일정만 '네코' 캘린더로 옮기고, 만든 것의 지문을 옮긴 곳 id 뒤에 적는다", async () => {
    expect(await movableCount("event", T)).toBe(2);
    expect(await moveToApple("event", T)).toEqual({ moved: 2, failed: 0 });
    expect(calls("apple_cal_add").map((a) => [a.cal, (a.fields as { title: string }).title])).toEqual([["neko-cal", "여행"], ["neko-cal", "치과"]]);
    expect(calls("apple_move_mark")).toEqual([
      { kind: "event", id: 2, to: `e-여행@111#${eventSig(rawEvent("여행"))}` },
      { kind: "event", id: 3, to: `e-치과@111#${eventSig(rawEvent("치과"))}` },
    ]);
    expect(JSON.parse(h.db.get("apple_cal_ids")!)).toEqual(["neko-cal"]);
  });

  it("열린 할 일은 '네코' 목록으로(마감은 날짜만이면 종일)", async () => {
    expect(await moveToApple("todo", T)).toEqual({ moved: 1, failed: 0 });
    const add = calls("apple_rem_add")[0] as { list: string; fields: { title: string; due_all_day: boolean } };
    expect([add.list, add.fields.title, add.fields.due_all_day]).toEqual(["neko-list", "우유", true]);
    expect(calls("apple_move_mark")).toEqual([{ kind: "todo", id: 7, to: `r-우유#${reminderSig(rawRem("우유"))}` }]);
  });
});

describe("되돌리기: 그대로인 것만 지우고, 사용자가 고친 것은 남긴다", () => {
  const moved = (id: number, title: string) => ({ id, to: `e-${title}@111#${eventSig(rawEvent(title))}`, at: T });

  it("일정 — 그대로·제목 고침·메모 고침·장소 고침·다른 때로 옮김·옛 기록(지문 없음)", async () => {
    h.moved = [moved(1, "그대로"), moved(2, "제목"), moved(3, "메모"), moved(4, "장소"), moved(5, "옮김"), { id: 6, to: "e-옛것@111", at: T }];
    h.appleEvents = [
      rawEvent("그대로"),
      { ...rawEvent("제목"), title: "제목(고침)" },
      rawEvent("메모", { notes: "주차권 챙기기" }),
      rawEvent("장소", { location: "새 장소" }),
      rawEvent("옮김", { start: 999 }),
      rawEvent("옛것"),
    ];
    expect(await undoMove("event")).toEqual({ undone: 1, kept: 5 });
    expect(calls("apple_cal_remove")).toEqual([{ id: "e-그대로", start: 111, span: "this" }]);
    expect(calls("apple_move_unmark")).toEqual([{ kind: "event", id: 1 }]); // 남긴 것은 앱 줄도 숨긴 채(두 벌이 안 되게)
  });

  it("할 일 — 그대로·내용 고침·메모 고침·끝냄·옛 기록", async () => {
    const m = (id: number, title: string) => ({ id, to: `r-${title}#${reminderSig(rawRem(title))}`, at: T });
    h.moved = [m(1, "그대로"), m(2, "내용"), m(3, "메모"), m(4, "끝냄"), { id: 5, to: "r-옛것", at: T }];
    h.reminders = [rawRem("그대로"), { ...rawRem("내용"), title: "내용(고침)" }, rawRem("메모", { notes: "두 통" }), rawRem("끝냄", { done: true, done_at: 5 }), rawRem("옛것")];
    expect(await undoMove("todo")).toEqual({ undone: 1, kept: 4 });
    expect(calls("apple_rem_remove")).toEqual([{ id: "r-그대로" }]);
    expect(calls("apple_move_unmark")).toEqual([{ kind: "todo", id: 1 }]);
  });

  it("되돌리기가 남은 날: 처음 옮긴 때부터 30일", async () => {
    h.moved = [{ id: 2, to: "x@1", at: T - 3 * 86_400_000 }];
    expect(await movedInfo("event", T)).toEqual({ n: 1, daysLeft: 27 });
    h.moved = [];
    expect(await movedInfo("event", T)).toEqual({ n: 0, daysLeft: 0 });
  });
});
