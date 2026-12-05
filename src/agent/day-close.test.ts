// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

/** 하루 마무리 재료와 글(docs/neko-day-close.md §2·§6·§7). 모델·DB 는 가짜 */
const h = vi.hoisted(() => ({
  rows: [] as { role: string; content: string; created_at: string }[],
  between: vi.fn(),
  done: [] as unknown[],
  open: [] as unknown[],
  events: [] as unknown[],
  settings: new Map<string, string>(),
  memories: vi.fn(async () => [{ id: 1, kind: "fact", content: "기억속사실X", created_at: "", use_count: 0 }]),
  dreams: [] as { at: string; kind: string; text: string }[],
  reply: null as unknown,
  sent: [] as unknown[],
}));
vi.mock("../api/tauri", () => ({
  conversationApi: { between: (...a: unknown[]) => { h.between(...a); return Promise.resolve(h.rows); } },
  todosApi: { listDone: async () => h.done, list: async () => h.open },
  scheduleApi: { list: async () => h.events },
  settingsApi: { get: async (k: string) => h.settings.get(k) ?? null, set: async () => {} },
  memoryApi: { list: h.memories },
  giftsApi: { add: async () => {}, patch: async () => true, remove: async () => {} },
}));
vi.mock("./neko-mind", () => ({ loadMind: async () => ({ notes: h.dreams, topics: [] }) }));
vi.mock("./llm-client", () => ({
  DEFAULT_CHAT_SYSTEM_PROMPT: "기본",
  fetchCompletionMessage: async (m: unknown, p: unknown) => { h.sent.push({ m, p }); return h.reply; },
}));

import { CHAT_MAX, dayPrompt, dayStart, gatherDay, writeDayClose } from "./day-close";
import { useNekoGifts } from "../neko/gifts";
import { useSettingsStore } from "../stores/settingsStore";

// 이 기기 시각 2026-12-05(토) 21:00 — 그날은 새벽 4시부터
const NOW = new Date(2026, 11, 5, 21, 0);
const START = new Date(2026, 11, 5, 4, 0);
const db = (d: Date) => d.toISOString().slice(0, 19).replace("T", " ");
const call = (params: Record<string, unknown>) => ({ text: "", reasoning: "", toolCalls: [{ id: "d", name: "day_close", params }] });

beforeEach(() => {
  Object.assign(h, { rows: [], done: [], open: [], events: [], dreams: [], reply: null, sent: [] });
  h.between.mockClear(); h.memories.mockClear();
  h.settings.clear();
  useNekoGifts.setState({ gifts: [], loaded: true });
  useSettingsStore.setState({ systemPrompt: null, nekoName: "유르미" } as never);
});

describe("그날", () => {
  it("새벽 4시가 경계 — 새벽 3시는 전날, 4시부터 그날", () => {
    expect(dayStart(new Date(2026, 11, 6, 3, 0))).toEqual(START);
    expect(dayStart(new Date(2026, 11, 5, 4, 0))).toEqual(START);
    expect(dayStart(NOW)).toEqual(START);
  });
});

describe("재료", () => {
  it("그날 대화(세션 가리지 않고, 앱 기록은 Rust 가 뺀다)를 한 줄씩 줄여 싣고, 넘치면 오래된 것부터 뺀다", async () => {
    h.rows = [
      { role: "user", content: "가".repeat(500), created_at: "" },
      ...Array.from({ length: 60 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: `말 ${i} ${"나".repeat(200)} [[PET_STATE:happy]]`, created_at: "" })),
    ];
    const m = await gatherDay(NOW);
    expect(h.between).toHaveBeenCalledWith(db(START), db(NOW), 400);
    expect(m.chat.join("").length).toBeLessThanOrEqual(CHAT_MAX);
    expect(m.chat[m.chat.length - 1]).toMatch(/^유르미: 말 59 나+…$/);
    expect(m.chat[m.chat.length - 1].length).toBeLessThanOrEqual("유르미: ".length + 150);
    expect(m.chat.join("\n")).not.toContain("PET_STATE");
    expect(m.chat[0]).not.toContain("가가가"); // 가장 오래된 긴 말이 먼저 빠졌다
  });

  it("끝낸 할 일은 그날 것만, 남은 할 일은 오늘·내일 마감만, 일정은 시각·제목만(메모 없이)", async () => {
    h.done = [
      { content: "보고서 보내기", status: "done", completed_at: db(new Date(2026, 11, 5, 10)) },
      { content: "어제 한 일", status: "done", completed_at: db(new Date(2026, 11, 4, 22)) },
    ];
    h.open = [
      { content: "내일 마감", status: "open", due_at: "2026-12-06" },
      { content: "다음 주", status: "open", due_at: "2026-12-12" },
      { content: "마감 없음", status: "open", due_at: null },
    ];
    h.events = [{ title: "치과", start_at: "2026-12-05 15:00:00", all_day: false, notes: "카드번호 1234" }, { title: "생일", start_at: "2026-12-05", all_day: true, notes: null }];
    const m = await gatherDay(NOW);
    expect(m.done).toEqual(["- 보고서 보내기"]);
    expect(m.due).toEqual(["- 내일 마감"]);
    expect(m.events).toEqual(["- 15:00 치과", "- 종일 생일"]);
  });

  it("네코의 하루: 혼자 놀기 이름(횟수 없이)·산책·그날 들어온 선물(채팅 그림 빼고)·꿈", async () => {
    h.settings.set("neko_activity_days", JSON.stringify({ "2026-12-05": { yarn: 7, draw: 2 }, "2026-12-04": { box: 1 } }));
    h.settings.set("neko_walk", JSON.stringify({ path: [[0, 0, new Date(2026, 11, 5, 13).getTime()], [1, 1, new Date(2026, 11, 5, 14).getTime()]], done: true }));
    useNekoGifts.setState({ gifts: [
      { id: "g1", at: new Date(2026, 11, 5, 14).toISOString(), title: "솔방울", body: "", shape: { v: 1, parts: [] } },
      { id: "g2", at: new Date(2026, 11, 5, 16).toISOString(), title: "창가 고양이", body: "", shape: { v: 1, parts: [] }, frame: true },
      { id: "pic-x", at: new Date(2026, 11, 5, 17).toISOString(), title: "사용자 사진", body: "", shape: { v: 1, parts: [] }, frame: true },
      { id: "old", at: new Date(2026, 11, 4, 12).toISOString(), title: "어제 선물", body: "", shape: { v: 1, parts: [] } },
    ], loaded: true } as never);
    h.dreams = [{ at: new Date(2026, 11, 5, 15).toISOString(), kind: "dream", text: "구름 위를 걸었다" }];
    const m = await gatherDay(NOW);
    expect(m.neko).toEqual(["- 혼자 놀기: 털실 공놀이, 그림 그리기", "- 산책을 다녀왔다", "- 가져온 선물: 솔방울", "- 그린 그림: 창가 고양이", "- 꿈: 구름 위를 걸었다"]);
    expect(m.neko.join("\n")).not.toMatch(/7|2번|사용자 사진|어제 선물/);
  });
});

describe("글", () => {
  it("사용자 쪽(대화·끝낸 일·일정)이 비면 모델을 안 부르고 그날 했다고도 안 적는다", async () => {
    h.dreams = [{ at: new Date(2026, 11, 5, 15).toISOString(), kind: "dream", text: "꿈" }];
    const before = vi.fn(async () => {});
    expect(await writeDayClose(NOW, undefined, before)).toBeNull();
    expect(h.sent).toHaveLength(0);
    expect(before).not.toHaveBeenCalled();
  });

  it("보내는 글엔 기억·속마음·게이지가 없다. 정리 아래 네코 이름의 하루 머리와 일기", async () => {
    h.rows = [{ role: "user", content: "오늘 이사했어", created_at: "" }];
    h.dreams = [{ at: new Date(2026, 11, 5, 15).toISOString(), kind: "dream", text: "구름" }];
    h.reply = call({ summary: "오늘은 이사한 날이었어.", diary: "구름 꿈을 꿨어." });
    const before = vi.fn(async () => {});
    expect(await writeDayClose(NOW, undefined, before)).toBe("오늘은 이사한 날이었어.\n\n**유르미의 하루**\n구름 꿈을 꿨어.");
    expect(before).toHaveBeenCalledTimes(1);
    expect(h.memories).not.toHaveBeenCalled();
    const sent = JSON.stringify(h.sent);
    expect(sent).not.toMatch(/기억속사실X|기운|애정|자신감|비밀/);
    expect(sent).toContain("오늘 이사했어");
  });

  it("네코 재료가 없으면 일기 칸이 없다(모델이 적어도). 툴 대신 글로 답해도 정리로", async () => {
    h.rows = [{ role: "user", content: "안녕", created_at: "" }];
    h.reply = call({ summary: "인사만 했어.", diary: "지어낸 일기" });
    expect(await writeDayClose(NOW)).toBe("인사만 했어.");
    h.reply = { text: "글로 답한 정리", reasoning: "", toolCalls: [] };
    expect(await writeDayClose(NOW)).toBe("글로 답한 정리");
  });

  it("할 것은 원칙 한 줄 — 예시 문장 없이, 날짜·요일이 실린다", () => {
    const { system, user } = dayPrompt({ chat: ["사용자: 안녕"], done: [], due: [], events: [], neko: [] }, NOW);
    expect(system).toBe("너는 고양이 유르미. day_close 툴로 답해.");
    expect(user).toContain("## 오늘\n2026-12-05 토요일");
    expect(user).toContain("## 할 것\n오늘 하루를 정리해 사용자에게 남겨. 재료에 없는 일은 지어내지 마.");
    expect(user).not.toMatch(/예:|예시/);
  });
});
