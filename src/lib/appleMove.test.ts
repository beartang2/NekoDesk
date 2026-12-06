// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

/** 원본 하나로 옮기기·되돌리기(5단계): EventKit·DB 는 가짜(invoke) */
const h = vi.hoisted(() => ({
  db: new Map<string, string>(),
  args: [] as [string, Record<string, unknown>][],
  events: [] as unknown[],
  todos: [] as unknown[],
  moved: [] as unknown[],
  failRemove: false,
  appleEvents: [] as unknown[],
}));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: async (cmd: string, args: Record<string, unknown> = {}) => {
    h.args.push([cmd, args]);
    switch (cmd) {
      case "schedule_list": return h.events;
      case "todo_list": return h.todos;
      case "apple_cal_ensure": return args.reminders ? "neko-list" : "neko-cal";
      case "apple_cal_add": return { id: `e-${(args.fields as { title: string }).title}`, start: 111, cal: "neko-cal", title: "", end: 0, all_day: false, notes: "", recurring: false, invited: false };
      case "apple_rem_add": return { id: `r-${(args.fields as { title: string }).title}` };
      case "apple_move_mark": return true;
      case "apple_move_unmark": return true;
      case "apple_moved": return h.moved;
      case "apple_cal_remove": if (h.failRemove) throw new Error("그 일정을 못 찾았어"); return null;
      case "apple_cal_events": return h.appleEvents;
      default: return null;
    }
  },
}));
vi.mock("@tauri-apps/api/event", () => ({ emit: async () => {} }));
vi.mock("../api/tauri", async (orig) => ({
  ...(await orig<object>()),
  settingsApi: { get: async (k: string) => h.db.get(k) ?? null, set: async (k: string, v: string) => void h.db.set(k, v) },
}));

import { movableCount, movedInfo, moveToApple, undoMove } from "./appleMove";

const T = Date.UTC(2026, 11, 6, 12);
const ev = (id: number, title: string, start_at: string, end_at: string | null = null) => ({ id, title, start_at, end_at, notes: null, all_day: false, created_at: "" });
const calls = (cmd: string) => h.args.filter(([c]) => c === cmd).map(([, a]) => a);

beforeEach(() => {
  h.db.clear(); h.args = []; h.moved = []; h.failRemove = false; h.appleEvents = [];
  h.events = [ev(1, "지난 일", "2026-12-01"), ev(2, "여행", "2026-12-04", "2026-12-08"), ev(3, "치과", "2026-12-10T15:00")];
  h.todos = [{ id: 7, content: "우유", status: "open", priority: null, due_at: "2026-12-09", created_at: "", completed_at: null }];
});

describe("옮기기", () => {
  it("앞으로의 일정(끝이 오늘 이후)만 '네코' 캘린더로 옮기고 표시한다 — 그 캘린더를 고른 것에 넣는다", async () => {
    expect(await movableCount("event", T)).toBe(2);
    expect(await moveToApple("event", T)).toEqual({ moved: 2, failed: 0 });
    expect(calls("apple_cal_add").map((a) => [a.cal, (a.fields as { title: string }).title])).toEqual([["neko-cal", "여행"], ["neko-cal", "치과"]]);
    expect(calls("apple_move_mark")).toEqual([{ kind: "event", id: 2, to: "e-여행@111" }, { kind: "event", id: 3, to: "e-치과@111" }]);
    expect(JSON.parse(h.db.get("apple_cal_ids")!)).toEqual(["neko-cal"]);
  });

  it("열린 할 일은 '네코' 목록으로(마감은 날짜만이면 종일)", async () => {
    expect(await moveToApple("todo", T)).toEqual({ moved: 1, failed: 0 });
    const add = calls("apple_rem_add")[0] as { list: string; fields: { title: string; due_all_day: boolean } };
    expect([add.list, add.fields.title, add.fields.due_all_day]).toEqual(["neko-list", "우유", true]);
    expect(calls("apple_move_mark")).toEqual([{ kind: "todo", id: 7, to: "r-우유" }]);
  });
});

describe("되돌리기", () => {
  it("그 자리에 그대로면 지우고 표시를 푼다. 캘린더에서 다른 때로 옮긴 것은 남긴다", async () => {
    h.moved = [{ id: 2, to: "e-여행@111", at: T }];
    expect(await undoMove("event")).toEqual({ undone: 1, kept: 0 });
    expect(calls("apple_cal_remove")).toEqual([{ id: "e-여행", start: 111, span: "this" }]);
    expect(calls("apple_move_unmark")).toEqual([{ kind: "event", id: 2 }]);
    h.args = []; h.failRemove = true; h.appleEvents = [{ id: "e-여행", start: 999 }];
    expect(await undoMove("event")).toEqual({ undone: 0, kept: 1 });
    expect(calls("apple_move_unmark")).toEqual([]);
  });

  it("되돌리기가 남은 날: 처음 옮긴 때부터 30일", async () => {
    h.moved = [{ id: 2, to: "x@1", at: T - 3 * 86_400_000 }];
    expect(await movedInfo("event", T)).toEqual({ n: 1, daysLeft: 27 });
    h.moved = [];
    expect(await movedInfo("event", T)).toEqual({ n: 0, daysLeft: 0 });
  });
});
