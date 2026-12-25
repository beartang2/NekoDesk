// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: unknown[]) => invoke(...a) }));

import { alertsFor, syncAlerts, LEAD_MS } from "./eventAlerts";
import type { ScheduleEvent } from "../agent/types";

const ev = (id: number, start_at: string, all_day = false): ScheduleEvent =>
  ({ id, title: `일정${id}`, start_at, end_at: null, notes: null, all_day, created_at: "" });
const NOW = new Date(2026, 11, 11, 9, 0, 0).getTime();

describe("폰 일정 알림 예약", () => {
  beforeEach(() => {
    localStorage.clear();
    invoke.mockReset().mockResolvedValue(undefined);
  });

  it("15분 전 시각으로, 이름 그대로 — 하루짜리·15분 안쪽은 빼고", () => {
    const list = alertsFor([ev(1, "2026-12-11 10:00:00"), ev(2, "2026-12-11", true), ev(3, "2026-12-11 09:10:00")], NOW);
    expect(list).toEqual([
      { id: 1, at: new Date(2026, 11, 11, 10, 0, 0).getTime() - LEAD_MS, title: "📅 일정1", body: "15분 후 시작합니다" },
    ]);
  });

  it("바뀐 게 없으면 다시 걸지 않고, 때가 지난 예약은 띄운 것으로 돌려준다", async () => {
    const events = [ev(1, "2026-12-11 10:00:00"), ev(2, "2026-12-11 12:00:00")];
    const a = await syncAlerts(events, NOW);
    expect(invoke).toHaveBeenCalledTimes(1);
    expect([...a.pending]).toEqual([1, 2]);
    expect(a.delivered).toEqual([]);

    await syncAlerts(events, NOW + 60_000);
    expect(invoke).toHaveBeenCalledTimes(1);

    const later = new Date(2026, 11, 11, 9, 50, 0).getTime(); // 1번의 15분 전이 지났다
    const b = await syncAlerts(events, later);
    expect(b.delivered).toEqual([1]);
    expect([...b.pending]).toEqual([2]);
    expect(invoke).toHaveBeenLastCalledWith("alerts_schedule", { alerts: [expect.objectContaining({ id: 2 })] });
  });

  it("예약이 실패하면 1분 확인이 맡는다(pending 없음)", async () => {
    invoke.mockRejectedValue(new Error("x"));
    const a = await syncAlerts([ev(1, "2026-12-11 10:00:00")], NOW);
    expect(a.pending.size).toBe(0);
    expect(localStorage.getItem("nekodesk_alerts_sent")).toBeNull();
  });
});
