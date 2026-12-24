// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

/** 네코 일기 재료와 글(docs/neko-day-close.md §2·§6·§7). 모델·DB 는 가짜 */
const h = vi.hoisted(() => ({
  rows: [] as { role: string; content: string; created_at: string }[],
  between: vi.fn(),
  walks: [] as string[],
  notes: [] as string[],
  settings: new Map<string, string>(),
  memories: vi.fn(async () => [{ id: 1, kind: "fact", content: "기억속사실X", created_at: "", use_count: 0 }]),
  dreams: [] as { at: string; kind: string; text: string }[],
  reply: null as unknown,
  sent: [] as unknown[],
  weather: null as unknown,
  draw: vi.fn(async (..._a: unknown[]) => ({ shape: { v: 1, parts: [{ t: "circle", x: 0, y: -4, r: 4, c: "orange" }] } }) as unknown),
}));
vi.mock("../../api/tauri", () => ({
  conversationApi: { between: (...a: unknown[]) => { h.between(...a); return Promise.resolve(h.rows); } },
  walkLogApi: { list: async () => h.walks, remove: async () => {} },
  knowledgeApi: { list: async () => h.notes, remove: async () => {} },
  settingsApi: { get: async (k: string) => h.settings.get(k) ?? null, set: async () => {} },
  memoryApi: { list: h.memories },
  giftsApi: { add: async () => {}, patch: async () => true, remove: async () => {} },
}));
vi.mock("../walk/gift-draw", () => ({ drawGift: h.draw }));
vi.mock("../../neko/weather/weatherNow", () => ({ weatherNowSnapshot: () => h.weather }));
vi.mock("./neko-mind", () => ({ loadMind: async () => ({ notes: h.dreams, topics: [] }) }));
vi.mock("../llm-client", () => ({
  DEFAULT_CHAT_SYSTEM_PROMPT: "기본",
  fetchCompletionMessage: async (m: unknown, p: unknown) => { h.sent.push({ m, p }); return h.reply; },
}));

import { CHAT_MAX, dayPrompt, dayStart, gatherDay, writeDiary } from "./day-close";
import { DOODLE_MAX } from "../../neko/diary/nekoDiary";
import { useNekoGifts } from "../../neko/gifts";
import { useSettingsStore } from "../../stores/settingsStore";

// 이 기기 시각 2026-12-05(토) 21:00 — 그날은 새벽 4시부터
const NOW = new Date(2026, 11, 5, 21, 0);
const START = new Date(2026, 11, 5, 4, 0);
const db = (d: Date) => d.toISOString().slice(0, 19).replace("T", " ");
const call = (params: Record<string, unknown>) => ({ text: "", reasoning: "", toolCalls: [{ id: "d", name: "day_diary", params }] });

beforeEach(() => {
  Object.assign(h, { rows: [], walks: [], notes: [], dreams: [], reply: null, sent: [], weather: null });
  h.between.mockClear(); h.memories.mockClear(); h.draw.mockClear();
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

  it("네코의 하루: 혼자 놀기 이름(횟수 없이)·낮잠·그날 산책 기록·그날 들어온 선물(채팅 그림·산책 선물 겹침 빼고)·지식 노트·꿈", async () => {
    h.settings.set("neko_activity_days", JSON.stringify({ "2026-12-05": { yarn: 7, draw: 2 }, "2026-12-04": { box: 1 } }));
    h.settings.set("neko_memory_tidy_day", NOW.toDateString());
    const walk = (id: string, start: Date, over = {}) => JSON.stringify({ id, start: start.getTime(), end: start.getTime() + 1_800_000, path: [], places: [], note: "", learned: [], sources: [], gift: null, ...over });
    h.walks = [
      walk("w1", new Date(2026, 11, 5, 13), { places: [{ name: "공원" }], note: "바람이 셌다", learned: ["참새는 무리로 다닌다"], gift: { kind: "pickup", title: "솔방울", body: "", ref: "g1" } }),
      walk("w0", new Date(2026, 11, 4, 13), { note: "어제 산책" }),
    ];
    h.notes = [JSON.stringify({ id: "n", topic: "참새", lines: ["x"], sources: [], walks: [], past: [], created: START.toISOString(), updated: new Date(2026, 11, 5, 14).toISOString() })];
    useNekoGifts.setState({ gifts: [
      { id: "g1", at: new Date(2026, 11, 5, 14).toISOString(), title: "솔방울", body: "", shape: { v: 1, parts: [] } },
      { id: "g2", at: new Date(2026, 11, 5, 16).toISOString(), title: "창가 고양이", body: "", shape: { v: 1, parts: [] }, frame: true },
      { id: "pic-x", at: new Date(2026, 11, 5, 17).toISOString(), title: "사용자 사진", body: "", shape: { v: 1, parts: [] }, frame: true },
      { id: "old", at: new Date(2026, 11, 4, 12).toISOString(), title: "어제 선물", body: "", shape: { v: 1, parts: [] } },
    ], loaded: true } as never);
    h.dreams = [{ at: new Date(2026, 11, 5, 15).toISOString(), kind: "dream", text: "구름 위를 걸었다" }];
    const m = await gatherDay(NOW);
    expect(m.neko).toEqual([
      "- 혼자 놀기: 털실 공놀이, 그림 그리기", "- 낮잠을 잤다",
      "- 산책 13:00–13:30 · 들른 곳: 공원", "  일지: 바람이 셌다", "  알게 된 것: 참새는 무리로 다닌다", "  선물: 솔방울",
      "- 그린 그림: 창가 고양이", "- 지식 노트에 적은 주제: 참새", "- 꿈: 구름 위를 걸었다",
    ]);
    expect(m.neko.join("\n")).not.toMatch(/7|2번|사용자 사진|어제/);
  });
});

describe("글", () => {
  it("쓸 거리가 하나도 없으면 모델을 안 부르고 그날 했다고도 안 적는다", async () => {
    const before = vi.fn(async () => {});
    expect(await writeDiary(NOW, undefined, before)).toBeNull();
    expect(h.sent).toHaveLength(0);
    expect(before).not.toHaveBeenCalled();
  });

  it("그날 쪽(제목·본문)과 말풍선 한마디. 보내는 글엔 기억·속마음·게이지가 없다", async () => {
    h.rows = [{ role: "user", content: "오늘 이사했어", created_at: "" }];
    h.dreams = [{ at: new Date(2026, 11, 5, 15).toISOString(), kind: "dream", text: "구름" }];
    h.reply = call({ title: "이삿날", text: "첫 줄\n둘째 줄 [[PET_STATE:happy]]", say: "일기 썼어" });
    const before = vi.fn(async () => {});
    expect(await writeDiary(NOW, undefined, before)).toEqual({ page: { day: "2026-12-05", title: "이삿날", text: "첫 줄\n둘째 줄", at: NOW.toISOString() }, say: "일기 썼어" });
    expect(before).toHaveBeenCalledTimes(1);
    expect(h.memories).not.toHaveBeenCalled();
    const sent = JSON.stringify(h.sent);
    expect(sent).not.toMatch(/기억속사실X|기운|애정|자신감|비밀/);
    expect(sent).toContain("오늘 이사했어");
  });

  const SHAPE = { v: 1, parts: [{ t: "circle", x: 0, y: -4, r: 4, c: "orange" }] };
  it("낙서는 네코가 그리고 싶다 할 때만 — 준 이름마다 선물 그리기 길을 타고 그날 쪽에 붙는다. 못 그린 것은 빼고, 다 못 그리면 낙서 없이", async () => {
    h.rows = [{ role: "user", content: "안녕", created_at: "" }];
    h.reply = call({ text: "일기", doodles: ["낙서감", "둘째 낙서"] });
    const out = await writeDiary(NOW);
    expect(h.draw.mock.calls).toEqual([["낙서감", "", undefined], ["둘째 낙서", "", undefined]]);
    expect(out!.page.doodles).toEqual([SHAPE, SHAPE]);
    h.draw.mockResolvedValueOnce(null);
    expect((await writeDiary(NOW))!.page.doodles).toEqual([SHAPE]); // 첫째를 못 그려도 둘째는 붙는다
    h.draw.mockResolvedValue(null);
    expect((await writeDiary(NOW))!.page).not.toHaveProperty("doodles");
    h.draw.mockClear();
    for (const params of [{ text: "일기" }, { text: "일기", doodles: [] }, { text: "일기", doodles: ["  ", 3] }]) {
      h.reply = call(params);
      expect((await writeDiary(NOW))!.page).not.toHaveProperty("doodles");
    }
    expect(h.draw).not.toHaveBeenCalled();
    h.draw.mockResolvedValue({ shape: SHAPE });
  });

  it("낙서는 한도(DOODLE_MAX)까지만 그린다 — 넘는 이름은 모델을 부르지 않는다. 이름 하나로 답해도(옛 꼴) 받는다", async () => {
    h.rows = [{ role: "user", content: "안녕", created_at: "" }];
    h.reply = call({ text: "일기", doodles: ["하나", "둘", "셋", "넷", "다섯", "여섯"] });
    expect((await writeDiary(NOW))!.page.doodles).toHaveLength(DOODLE_MAX);
    expect(h.draw.mock.calls.map((c) => c[0])).toEqual(["하나", "둘", "셋", "넷"]);
    h.draw.mockClear();
    h.reply = call({ text: "일기", doodle: "옛 이름" });
    expect((await writeDiary(NOW))!.page.doodles).toEqual([SHAPE]);
    h.reply = call({ text: "일기", doodles: "글자 하나" });
    expect((await writeDiary(NOW))!.page.doodles).toEqual([SHAPE]);
    expect(h.draw.mock.calls.map((c) => c[0])).toEqual(["옛 이름", "글자 하나"]);
  });

  it("도구의 낙서 칸은 이름 목록이다 — 개수·소재를 정해 주는 글이 없다", async () => {
    h.rows = [{ role: "user", content: "안녕", created_at: "" }];
    h.reply = call({ text: "일기" });
    await writeDiary(NOW);
    const tool = (h.sent[0] as { p: { tools: { function: { parameters: { properties: Record<string, { type: string; items?: unknown; description: string }>; required: string[] } } }[] } }).p.tools[0].function.parameters;
    expect(tool.properties.doodles).toEqual({ type: "array", items: { type: "string" }, description: "일기에 낙서를 그리고 싶을 때만, 그릴 것의 짧은 이름. 안 그리면 빼" });
    expect(tool.properties).not.toHaveProperty("doodle");
    expect(tool.required).toEqual(["text"]);
    expect(JSON.stringify(h.sent)).not.toMatch(/\d+\s*개|maxItems|minItems/);
  });

  it("쓴 때의 날씨를 쪽에 같이 적는다(코드와 그때 하늘만 — 곳·기온은 안 적는다). 날씨를 모르면 칸이 없다", async () => {
    h.rows = [{ role: "user", content: "안녕", created_at: "" }];
    h.reply = call({ text: "일기" });
    expect((await writeDiary(NOW))!.page).not.toHaveProperty("weather");
    const noon = NOW.getTime() / 1000 - 9 * 3600; // 해 뜬 지 한참, 질 때도 한참 남음
    h.weather = { place: "어느 동네", label: "눈", emoji: "", temp: -3, timezone: "Asia/Seoul", code: 73, is_day: true, sunrise: noon - 5 * 3600, sunset: NOW.getTime() / 1000 + 3600 * 3 };
    const page = (await writeDiary(NOW))!.page;
    expect(page.weather).toEqual({ code: 73, light: 1, glow: 0 });
    expect(JSON.stringify(page)).not.toMatch(/어느 동네|-3|Asia/);
    // 해 뜨고 지는 때를 모르면 낮·밤만
    h.weather = { ...(h.weather as object), sunrise: null, sunset: null, is_day: false };
    expect((await writeDiary(NOW))!.page.weather).toEqual({ code: 73, light: 0, glow: 0 });
    // 코드를 모르는 날씨(-1)는 안 적는다
    h.weather = { ...(h.weather as object), code: -1 };
    expect((await writeDiary(NOW))!.page).not.toHaveProperty("weather");
    // 날씨는 모델에게 안 간다(재료가 아니다)
    expect(JSON.stringify(h.sent)).not.toMatch(/어느 동네/);
  });

  it("대화가 없어도 네코의 하루만으로 쓴다. 툴 대신 글로 답해도 본문으로", async () => {
    h.dreams = [{ at: new Date(2026, 11, 5, 15).toISOString(), kind: "dream", text: "꿈" }];
    h.reply = { text: "글로 쓴 일기", reasoning: "", toolCalls: [] };
    expect(await writeDiary(NOW)).toMatchObject({ page: { title: "", text: "글로 쓴 일기" }, say: "" });
  });

  it("할 것은 원칙 한 줄 — 예시 문장·주제 없이, 날짜·요일이 실린다", () => {
    const { system, user } = dayPrompt({ chat: ["사용자: 안녕"], neko: [] }, NOW);
    expect(system).toBe("너는 고양이 유르미. day_diary 툴로 답해.");
    expect(user).toContain("## 오늘\n2026-12-05 토요일");
    expect(user).toContain("## 할 것\n오늘 하루에 대해 네 일기를 써. 무엇을 쓸지는 네 마음. 재료에 없는 일은 지어내지 마.");
    expect(user).not.toMatch(/예:|예시/);
  });
});
