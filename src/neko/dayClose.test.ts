// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

/** 네코 일기의 때·한 번·저장·말풍선·알림(docs/neko-day-close.md §3·§4). 모델·DB 는 가짜 */
const h = vi.hoisted(() => ({
  settings: new Map<string, string>(),
  write: vi.fn(),
  notify: vi.fn(async () => {}),
  claude: true,
  leader: null as number | null,
}));
vi.mock("../api/tauri", () => ({
  settingsApi: { get: async (k: string) => h.settings.get(k) ?? null, set: async (k: string, v: string) => void h.settings.set(k, v) },
  diaryApi: { list: async () => [...h.settings].filter(([k]) => k.startsWith("diary:")).map(([, v]) => v) },
}));
vi.mock("../agent/day-close", async (orig) => ({ ...(await orig<typeof import("../agent/day-close")>()), writeDiary: h.write }));
vi.mock("../lib/notify", () => ({ notifyIfAway: h.notify }));
vi.mock("../stores/claudeBudget", () => ({ budgetBlockReason: () => null }));
vi.mock("../stores/settingsStore", async (orig) => ({ ...(await orig<typeof import("../stores/settingsStore")>()), isClaudeActive: () => h.claude }));
vi.mock("./presence", () => ({ leaderUsedAt: () => h.leader }));
vi.mock("./director/stores", () => ({ nekoWrites: (p: Promise<unknown>) => p, useNekoApp: { getState: () => ({ lastActiveAt: -1e9 }) } }));

import { checkDayClose, decide, DEFAULT_SETTING, dueAt, NOTICE, parseSetting, type Moment } from "./dayClose";
import { useMessageStore } from "../stores/messageStore";
import { appEvents } from "../lib/events";
import { listDiary } from "./nekoDiary";

const at = (d: number, hh: number, mm = 0) => new Date(2026, 11, d, hh, mm);
const base: Moment = { now: at(5, 20, 0), setting: DEFAULT_SETTING, done: null, running: false, idleMs: 600_000, claude: true, budgetBlocked: false, leaderUsedAt: null };

beforeEach(() => {
  h.settings.clear();
  h.write.mockReset();
  h.notify.mockClear();
  h.claude = true;
  h.leader = null;
  useMessageStore.setState({ messages: {} });
});

describe("설정", () => {
  it("고른 적 없으면 켬·20:00. 이상한 값은 기본으로", () => {
    expect(parseSetting(null)).toEqual({ on: true, at: "20:00" });
    expect(parseSetting('{"on":false,"at":"21:30"}')).toEqual({ on: false, at: "21:30" });
    expect(parseSetting('{"on":"yes","at":"25:00"}')).toEqual({ on: true, at: "20:00" });
    expect(parseSetting("{broken")).toEqual(DEFAULT_SETTING);
  });
  it("시각이 새벽 4시 전이면 그날 밤(다음 날 그 시각)", () => {
    expect(dueAt(at(5, 4), "20:00")).toEqual(at(5, 20));
    expect(dueAt(at(5, 4), "01:30")).toEqual(at(6, 1, 30));
  });
});

describe("때", () => {
  it("시각 전엔 안 하고, 지나면 한다. 그 시각에 꺼져 있었으면 밤 10시에 열어도, 새벽 3시에 열어도 그날 것으로", () => {
    expect(decide({ ...base, now: at(5, 19, 59) })).toBe("no");
    expect(decide(base)).toBe("run");
    expect(decide({ ...base, now: at(5, 22) })).toBe("run");
    expect(decide({ ...base, now: at(6, 3), done: null })).toBe("run");
    expect(decide({ ...base, now: at(6, 3), done: "2026-12-05" })).toBe("no"); // 새벽 3시는 전날
    expect(decide({ ...base, now: at(6, 4, 1), done: "2026-12-05" })).toBe("no"); // 새벽 4시가 지나면 새날, 아직 시각 전
  });
  it("그날 이미 했으면(맥·폰 맞추는 키) 안 한다", () => {
    expect(decide({ ...base, done: "2026-12-05" })).toBe("no");
    expect(decide({ ...base, done: "2026-12-04" })).toBe("run");
  });
  it("답하는 중이면 기다리고, 방금 만졌으면 기다리되 30분이 지나면 붙인다", () => {
    expect(decide({ ...base, running: true })).toBe("wait");
    expect(decide({ ...base, idleMs: 5_000 })).toBe("wait");
    expect(decide({ ...base, idleMs: 5_000, now: at(5, 20, 31) })).toBe("run");
    expect(decide({ ...base, idleMs: 5_000, now: at(5, 20, 31), running: true })).toBe("wait");
  });
  it("꺼 둠·작은 모델·예산 다 씀이면 안 한다", () => {
    expect(decide({ ...base, setting: { on: false, at: "20:00" } })).toBe("no");
    expect(decide({ ...base, claude: false })).toBe("no");
    expect(decide({ ...base, budgetBlocked: true })).toBe("no");
  });
  it("다른 기기가 앞이면 그 기기에 맡기고, 앞 기기가 1시간 넘게 안 쓰였으면 이 기기가 한다", () => {
    expect(decide({ ...base, leaderUsedAt: at(5, 19, 30).getTime() })).toBe("no");
    expect(decide({ ...base, leaderUsedAt: at(5, 18, 59).getTime() })).toBe("run");
  });
});

describe("쓰기", () => {
  it("일기장에 그날 쪽으로 적고(대화엔 안 붙는다), 말풍선 한마디, 고정 문장 알림. 부르기 전에 그날을 적어 두 번 안 한다", async () => {
    const page = { day: "2026-12-05", title: "t", text: "오늘 일기", at: "" };
    h.write.mockImplementation(async (_n: Date, _s: unknown, before: () => Promise<void>) => { await before(); return { page, say: "다 썼어" }; });
    const said: string[] = [];
    const off = appEvents.on("nekoSays", (t) => said.push(t));
    const changed = vi.fn();
    const off2 = appEvents.on("diaryChanged", changed);
    expect(await checkDayClose(at(5, 20, 1))).toEqual(page);
    off(); off2();
    expect(h.settings.get("day_close_done")).toBe("2026-12-05");
    expect(JSON.parse(h.settings.get("diary:2026-12-05")!)).toEqual(page);
    expect(useMessageStore.getState().messages).toEqual({});
    expect(said).toEqual(["다 썼어"]);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(h.notify).toHaveBeenCalledWith(expect.any(String), NOTICE);
    expect(NOTICE).toBe("오늘 일기를 썼어");

    expect(await checkDayClose(at(5, 21))).toBeNull();
    expect(h.write).toHaveBeenCalledTimes(1);
  });

  it("쓸 거리가 없는 날은 안 적고 10분 뒤 다시 본다. 꺼 두면 부르지도 않는다", async () => {
    h.write.mockResolvedValue(null);
    expect(await checkDayClose(at(6, 20, 1))).toBeNull();
    expect(h.settings.get("day_close_done")).toBeUndefined();
    expect(await checkDayClose(at(6, 20, 5))).toBeNull();
    expect(h.write).toHaveBeenCalledTimes(1);
    expect(await checkDayClose(at(6, 20, 12))).toBeNull();
    expect(h.write).toHaveBeenCalledTimes(2);

    h.settings.set("day_close", '{"on":false,"at":"20:00"}');
    h.write.mockClear();
    await checkDayClose(at(7, 21));
    expect(h.write).not.toHaveBeenCalled();
  });
});

describe("일기장", () => {
  it("최근 날부터, 이상한 쪽은 버린다", async () => {
    h.settings.set("diary:2026-12-04", JSON.stringify({ day: "2026-12-04", title: "", text: "어제", at: "" }));
    h.settings.set("diary:2026-12-05", JSON.stringify({ day: "2026-12-05", title: "t", text: "오늘", at: "" }));
    h.settings.set("diary:bad", "{");
    h.settings.set("diary:2026-12-06", JSON.stringify({ day: "2026-12-06", text: " " }));
    h.settings.set("diary:2026-12-03", JSON.stringify({ day: "2026-12-03", title: "", text: "낙서 망가짐", at: "", doodle: { parts: [{ t: "blob" }] } }));
    h.settings.set("diary:2026-12-02", JSON.stringify({ day: "2026-12-02", title: "", text: "낙서", at: "", doodle: { parts: [{ t: "circle", x: 0, y: -4, r: 4, c: "orange" }] } }));
    const all = await listDiary();
    expect(all.map((p) => p.text)).toEqual(["오늘", "어제", "낙서 망가짐", "낙서"]);
    expect(all[2]).not.toHaveProperty("doodle");
    expect(all[3].doodle?.parts).toHaveLength(1);
  });
});
