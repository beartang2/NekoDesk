// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

/** 머릿속(docs/neko-about-page.md §3): 묶기 검사·비중·대체 묶기·하루 한 번·생각 정리 기록 */
const h = vi.hoisted(() => ({
  set: new Map<string, string>(),
  mems: [] as unknown[],
  reply: null as unknown,
  sent: "" as string,
  calls: 0,
  follow: null as string | null,
}));
vi.mock("../../api/tauri", () => ({
  settingsApi: { get: async (k: string) => h.set.get(k) ?? null, set: async (k: string, v: string) => void h.set.set(k, v) },
  memoryApi: { list: async () => h.mems, touch: async () => {}, save: async () => null },
  syncApi: { status: async () => ({}) },
}));
vi.mock("../llm-client", () => ({
  DEFAULT_CHAT_SYSTEM_PROMPT: "기본",
  fetchCompletion: async () => "",
  fetchCompletionMessage: async (m: unknown) => { h.calls++; h.sent = JSON.stringify(m); return h.reply; },
}));
vi.mock("../../stores/claudeBudget", () => ({ budgetBlockReason: () => null, autoBlockReason: () => null }));
vi.mock("../../neko/presence", () => ({ followState: () => h.follow, bigState: () => "idle" }));

import { buildBrain, checkGroups, groupBrain, loadBrain, loadThinkLog, NEW_NAME, OTHER_NAME, parseBrain, type StoredBrain } from "./neko-brain";
import { parseMind, type MindNote, type MindTopic } from "./neko-mind";
import { useSettingsStore } from "../../stores/settingsStore";
import type { Memory } from "../types";

const NOW = new Date("2026-11-29T12:00:00Z");
const mem = (id: number, kind: string, content: string): Memory => ({ id, kind, content, created_at: "2026-11-20 00:00:00", use_count: 0 });
const FACTS = [mem(1, "fact", "사용자의 동생 이름은 김하린이다")];
const topic = (t: string, at: string[], field?: string): MindTopic => ({ topic: t, at, ...(field ? { field } : {}) });
const note = (at: string, text: string): MindNote => ({ at, kind: "wonder", text });
const mind = (topics: MindTopic[], notes: MindNote[] = []) => ({ v: 1 as const, topics, notes });
const sum = (ws: number[]) => ws.reduce((s, w) => s + w, 0);

beforeEach(() => {
  h.set.clear(); h.mems = FACTS; h.reply = null; h.sent = ""; h.calls = 0; h.follow = null;
  localStorage.clear();
  useSettingsStore.setState({ llmUrl: "claude://claude-sonnet-5-5" });
});

describe("묶기 검사(checkGroups)", () => {
  const m = mind([topic("별자리", ["2026-11-28"]), topic("달의 모양", ["2026-11-27"]), topic("빵 굽기", ["2026-11-26"])],
    [note("2026-11-27T01:00:00Z", "달은 왜 차고 기울까"), note("2026-11-28T01:00:00Z", "오븐 온도")]);
  it("목록에 없는 주제 글은 버리고, 남는 주제가 없는 영역·사실 조각 이름·같은 이름은 버린다. 사실 조각 한 줄은 한 줄만 뺀다", () => {
    const g = checkGroups([
      { name: "하늘", topics: ["별자리", " 달의 모양 ", "없는 주제"], notes: [1, 9, 1], line: "밤하늘이 좋아" },
      { name: "지어낸 것", topics: ["없는 주제"] },
      { name: "김하린 놀이", topics: ["빵 굽기"] },
      { name: "하늘", topics: ["빵 굽기"] },
      { name: "부엌", topics: ["빵 굽기", "별자리"], notes: [1, 2], line: "동생 이름은 김하린" },
    ], m, FACTS);
    expect(g).toEqual([
      { name: "하늘", topics: ["별자리", "달의 모양"], notes: ["2026-11-27T01:00:00Z"], line: "밤하늘이 좋아" },
      { name: "부엌", topics: ["빵 굽기"], notes: ["2026-11-28T01:00:00Z"] },
    ]);
  });
  it("여섯 개까지", () => {
    const many = mind(Array.from({ length: 9 }, (_, i) => topic(`주제 ${i}`, ["2026-11-28"])));
    expect(checkGroups(many.topics.map((t, i) => ({ name: `영역 ${i}`, topics: [t.topic] })), many, [])).toHaveLength(6);
  });

  it("목록 줄의 갈래까지 옮겨 적은 주제도 알아본다. 이름에 대괄호가 든 주제는 그대로", () => {
    const m = mind([topic("고래의 잠", ["2026-11-20"], "동물"), topic("별 [2]", ["2026-11-21"])]);
    expect(checkGroups([{ name: "바다", topics: ["고래의 잠 [동물]"] }, { name: "하늘", topics: ["별 [2]"] }], m, []).map((g) => g.topics)).toEqual([["고래의 잠"], ["별 [2]"]]);
  });
});

describe("비중과 새로 생긴 것(buildBrain)", () => {
  const stored = (groups: StoredBrain["groups"], seen: string[], at = "2026-11-28T03:00:00Z"): StoredBrain => ({ at, day: "2026-11-28", groups, seen });

  it("비중은 알아본 횟수(최근일수록 무겁게) + 노트 절반, 합 1. 아주 작은 영역은 그 밖으로. id 는 이름으로 늘 같다", () => {
    const m = mind([topic("별자리", ["2026-11-29", "2026-11-28", "2026-11-27"]), topic("빵 굽기", ["2026-11-29"]), topic("옛 놀이", ["2026-08-01"])],
      [note("2026-11-29T01:00:00Z", "오븐 온도")]);
    const b = buildBrain(m, stored([
      { name: "하늘", topics: ["별자리"], notes: [], line: "밤하늘" },
      { name: "부엌", topics: ["빵 굽기"], notes: ["2026-11-29T01:00:00Z"] },
      { name: "옛날", topics: ["옛 놀이"], notes: [] },
    ], ["별자리", "빵 굽기", "옛 놀이"]), NOW);
    expect(b.at).toBe("2026-11-28T03:00:00Z");
    expect(b.regions.map((r) => [r.id, r.kind])).toEqual([["n:하늘", "grouped"], ["n:부엌", "grouped"], ["other", "other"]]);
    expect(sum(b.regions.map((r) => r.weight))).toBeCloseTo(1);
    const [sky, kitchen] = b.regions;
    expect(sky.weight / kitchen.weight).toBeCloseTo((1 + 2 ** (-1 / 14) + 2 ** (-2 / 14)) / (1 + 0.5 * 2 ** (-0.458 / 14)), 1);
    expect(sky.line).toBe("밤하늘");
    expect(sky.topics[0]).toEqual({ topic: "별자리", times: 3, last: "2026-11-29" });
    expect(b.regions[2]).toMatchObject({ name: OTHER_NAME, topics: [{ topic: "옛 놀이" }] });
  });

  it("묶은 뒤 생긴 주제는 같은 갈래 영역에, 없으면 새로 떠오른 것. 묶을 때 있었는데 안 넣은 것은 그 밖. 새 노트도 새로 떠오른 것", () => {
    const m = mind([
      topic("별자리", ["2026-11-27"], "천문"), topic("빵 굽기", ["2026-11-27"], "요리"), topic("안 넣은 것", ["2026-11-27"]),
      topic("혜성", ["2026-11-29"], "천문"), topic("거미줄", ["2026-11-29"], "곤충"),
    ], [note("2026-11-27T01:00:00Z", "묶을 때 있던 노트"), note("2026-11-29T01:00:00Z", "새 노트")]);
    const b = buildBrain(m, stored([
      { name: "하늘", topics: ["별자리"], notes: [] }, { name: "부엌", topics: ["빵 굽기"], notes: [] },
    ], ["별자리", "빵 굽기", "안 넣은 것"]), NOW);
    const by = (id: string) => b.regions.find((r) => r.id === id)!;
    expect(by("n:하늘").topics.map((t) => t.topic)).toEqual(["혜성", "별자리"]);
    expect(by("new")).toMatchObject({ name: NEW_NAME, kind: "new", topics: [{ topic: "거미줄" }], notes: [{ text: "새 노트" }] });
    expect(by("other").topics.map((t) => t.topic)).toEqual(["안 넣은 것"]);
    expect(b.regions.flatMap((r) => r.notes).map((n) => n.text)).toEqual(["새 노트"]); // 모델이 안 넣은 옛 노트는 영역 밖
  });

  it("한 번도 안 묶었으면 갈래끼리(갈래 없는 옛 주제는 그 밖), 여섯 갈래를 넘으면 가벼운 것부터 그 밖. 주제가 없으면 빈 뇌", () => {
    const b = buildBrain(mind([topic("별자리", ["2026-11-29"], "천문"), topic("혜성", ["2026-11-28"], "천문"), topic("옛 주제", ["2026-11-28"])]), null, NOW);
    expect(b.at).toBeUndefined();
    expect(b.regions.map((r) => [r.id, r.name, r.kind, r.topics.length])).toEqual([["n:천문", "천문", "field", 2], ["other", OTHER_NAME, "other", 1]]);
    expect(b.regions.every((r) => r.line === undefined)).toBe(true);

    const eight = buildBrain(mind(Array.from({ length: 8 }, (_, i) => topic(`주제 ${i}`, Array(8 - i).fill(0).map((_, k) => `2026-11-${String(29 - k).padStart(2, "0")}`), `갈래 ${i}`))), null, NOW);
    expect(eight.regions.filter((r) => r.kind === "field")).toHaveLength(6);
    expect(eight.regions[eight.regions.length - 1]).toMatchObject({ kind: "other", topics: [{ topic: "주제 6" }, { topic: "주제 7" }] });
    expect(sum(eight.regions.map((r) => r.weight))).toBeCloseTo(1);

    expect(buildBrain(mind([], [note("2026-11-29T01:00:00Z", "노트만")]), null, NOW)).toEqual({ regions: [] });
  });

  it("갈래가 주제마다 다 달라도(작은 조각들) 무거운 여섯은 영역으로 남고 나머지만 그 밖 — 하나만 남고 다 접히지 않는다", () => {
    const topics = Array.from({ length: 14 }, (_, i) => topic(`주제 ${i}`, [`2026-11-${String(29 - i).padStart(2, "0")}`], `갈래 ${i}`));
    const b = buildBrain(mind([...topics, topic("식물", ["2026-11-29", "2026-11-28", "2026-11-27"], "식물-계절"), topic("옛 주제", ["2026-11-20"])]), null, NOW);
    expect(b.regions.map((r) => r.kind)).toEqual(["field", "field", "field", "field", "field", "field", "other"]);
    expect(b.regions.map((r) => r.name).slice(0, 3)).toEqual(["식물-계절", "갈래 0", "갈래 1"]);
    expect(b.regions[6].topics).toHaveLength(16 - 6);
    expect(sum(b.regions.map((r) => r.weight))).toBeCloseTo(1);
  });

  it("저장된 값이 망가졌거나 모르면 한 번도 안 묶은 것으로 읽는다", () => {
    expect(parseBrain("{망가짐")).toBeNull();
    expect(parseBrain(JSON.stringify({ groups: [] }))).toBeNull();
    expect(parseBrain(JSON.stringify({ at: "2026-11-28T03:00:00Z", day: "2026-11-28", groups: [{ name: "하늘", topics: ["별자리", 3] }, { topics: [] }], future: 1 })))
      .toEqual({ at: "2026-11-28T03:00:00Z", day: "2026-11-28", groups: [{ name: "하늘", topics: ["별자리"], notes: [] }], seen: [] });
  });
});

describe("지식 노트 묶기(docs/neko-knowledge.md §7)", () => {
  const kn = (id: string, topic: string, field?: string, created = "2026-11-25T00:00:00Z") =>
    ({ id, topic, ...(field ? { field } : {}), lines: ["알게 된 것"], sources: [], walks: [], past: [], created, updated: created });
  const stored: StoredBrain = { at: "2026-11-26T00:00:00Z", day: "2026-11-26", seen: ["별의 색"], groups: [{ name: "우주", topics: ["별의 색"], notes: [], know: ["k1"] }] };

  it("묶음에 넣은 노트는 그 영역에, 묶은 뒤 생긴 것은 같은 갈래 영역 또는 새로 떠오른 것, 묶을 때 있었는데 안 넣은 것은 그 밖", () => {
    const m = mind([topic("별의 색", ["2026-11-25"], "천문")]);
    const b = buildBrain(m, stored, NOW, [kn("k1", "별빛"), kn("k2", "행성 고리", "천문", "2026-11-27T00:00:00Z"), kn("k3", "해파리", "바다", "2026-11-27T00:00:00Z"), kn("k4", "옛 노트", undefined, "2026-11-20T00:00:00Z")]);
    const of = (name: string) => b.regions.find((r) => r.name === name)?.knowledge.map((k) => k.id);
    expect(of("우주")).toEqual(expect.arrayContaining(["k1", "k2"]));
    expect(of(NEW_NAME)).toEqual(["k3"]);
    expect(of(OTHER_NAME)).toEqual(["k4"]);
    expect(sum(b.regions.map((r) => r.weight))).toBeCloseTo(1);
  });

  it("한 번도 안 묶었으면 노트도 갈래끼리. 탐구 주제가 없어도 노트가 있으면 그림이 있다", () => {
    const b = buildBrain(mind([]), null, NOW, [kn("k1", "해파리", "바다"), kn("k2", "고래", "바다")]);
    expect(b.regions.map((r) => [r.name, r.knowledge.length])).toEqual([["바다", 2]]);
    expect(buildBrain(mind([]), null, NOW, []).regions).toEqual([]);
  });

  it("묶기 검사: 지식 노트 번호를 id 로, 없는 번호·두 번 쓴 번호는 버리고, 노트만 있는 영역도 남는다", () => {
    const know = [kn("k1", "별빛"), kn("k2", "해파리")];
    const g = checkGroups([{ name: "우주", topics: [], know: [1, 9] }, { name: "바다", topics: [], know: [2, 1] }], mind([]), FACTS, know);
    expect(g).toEqual([{ name: "우주", topics: [], notes: [], know: ["k1"] }, { name: "바다", topics: [], notes: [], know: ["k2"] }]);
  });
});

describe("묶기(groupBrain)", () => {
  const seed = () => h.set.set("neko_mind", JSON.stringify(mind([topic("별자리", ["2026-11-28"], "천문"), topic("빵 굽기", ["2026-11-27"])], [note("2026-11-27T01:00:00Z", "달은 왜 차고 기울까")])));

  it("로컬 프로필이면 모델을 안 부르고 갈래로 보인다", async () => {
    seed();
    useSettingsStore.setState({ llmUrl: "http://localhost:8080" });
    expect(await groupBrain()).toBeNull();
    expect(h.calls).toBe(0);
    expect((await loadBrain()).regions.map((r) => r.kind)).toEqual(["field", "other"]);
  });

  it("Claude 면 재료(주제·번호 붙은 노트)와 할 것만 주고, 사용자 사실·예시는 없다. 묶은 값을 맞추는 키에 두고, 하루 한 번", async () => {
    seed();
    h.reply = { text: "", toolCalls: [{ name: "brain_group", params: { regions: [{ name: "하늘", topics: ["별자리"], notes: [1], line: "밤이 길어" }] } }] };
    const out = await groupBrain();
    expect(out).toMatchObject({ groups: [{ name: "하늘", topics: ["별자리"], notes: ["2026-11-27T01:00:00Z"], line: "밤이 길어" }], seen: ["별자리", "빵 굽기"] });
    expect(h.sent).toContain("별자리 [천문]");
    expect(h.sent).toContain("1. 2026-11-27 궁금: 달은 왜 차고 기울까");
    expect(h.sent).not.toContain("김하린");
    expect(h.sent).not.toMatch(/예:|예를 들/);
    expect(parseBrain(h.set.get("neko_brain")!)).toEqual(out);
    const b = await loadBrain();
    expect(b.regions.map((r) => r.id)).toEqual(["n:하늘", "other"]);

    expect(await groupBrain()).toBeNull(); // 같은 날 두 번째는 안 부른다
    expect(h.calls).toBe(1);
  });

  it("한 번도 안 묶었으면 다른 기기가 앞이어도 묶는다(그 기기가 옛 버전일 수 있다). 묶은 뒤엔 앞 기기에 맡기고, 첫 묶기만(first)은 다시 안 한다", async () => {
    seed();
    h.follow = "awake";
    h.reply = { text: "", toolCalls: [{ name: "brain_group", params: { regions: [{ name: "하늘", topics: ["별자리"] }] } }] };
    expect(await groupBrain(undefined, { first: true })).toMatchObject({ groups: [{ name: "하늘" }] });
    h.set.delete("neko_brain_day"); // 다음 날인 셈(묶은 날은 맞춘 값에도 있으니 그것도 옛날로)
    h.set.set("neko_brain", h.set.get("neko_brain")!.replace(/"day":"[^"]+"/, '"day":"2026-01-01"'));
    expect(await groupBrain()).toBeNull();
    expect(await groupBrain(undefined, { first: true })).toBeNull();
    expect(h.calls).toBe(1);
    h.follow = null;
    expect(await groupBrain()).not.toBeNull();
    expect(h.calls).toBe(2);
  });

  it("모델이 못 묶으면 전 묶음은 그대로, 오늘은 다시 안 한다", async () => {
    seed();
    const prev = { at: "2026-11-20T03:00:00Z", day: "2026-11-20", groups: [{ name: "하늘", topics: ["별자리"], notes: [] }], seen: ["별자리"] };
    h.set.set("neko_brain", JSON.stringify(prev));
    h.reply = { text: "", toolCalls: [{ name: "brain_group", params: { regions: [{ name: "엉뚱", topics: ["없는 주제"] }] } }] };
    expect(await groupBrain()).toBeNull();
    expect(JSON.parse(h.set.get("neko_brain")!)).toEqual(prev);
    expect(await groupBrain()).toBeNull();
    expect(h.calls).toBe(1);
  });
});

describe("생각 정리 기록(loadThinkLog)", () => {
  it("옛 버전이 localStorage 에 둔 굳히기 기록(속마음 글)은 DB 로 옮기고 지운다 — 다시 읽어도 그대로", async () => {
    localStorage.setItem("neko_heart_log", JSON.stringify([{ at: "2026-11-29T02:05:00Z", add: ["창가"], revise: [], drop: [], keep: 0 }]));
    h.set.set("neko_heart_log", JSON.stringify([{ at: "2026-11-30T02:05:00Z", add: ["새 줄"], revise: [], drop: [], keep: 0 }]));
    const first = await loadThinkLog();
    expect(localStorage.getItem("neko_heart_log")).toBeNull();
    expect(JSON.parse(h.set.get("neko_heart_log")!).map((r: { at: string }) => r.at)).toEqual(["2026-11-30T02:05:00Z", "2026-11-29T02:05:00Z"]);
    expect(await loadThinkLog()).toEqual(first);
  });

  it("기억 정리·속마음 굳히기·묶기 기록을 날짜로 합쳐 하루 한 칸, 최근 날이 앞", async () => {
    h.set.set("neko_memory_tidy_log", JSON.stringify([
      { at: "2026-11-29T02:00:00Z", merges: [{ from: ["a", "b"], to: "ab" }], drops: ["일정"] },
      { at: "2026-11-27T02:00:00Z", merges: [] },
    ]));
    localStorage.setItem("neko_heart_log", JSON.stringify([
      { at: "2026-11-29T02:05:00Z", add: ["창가"], revise: [{ from: "x", to: "y" }], drop: [], keep: 2, remember: ["사실"] },
      { at: "2026-11-28T02:05:00Z", add: [], revise: [], drop: ["옛 줄"], keep: 1 },
    ]));
    localStorage.setItem("neko_brain_log", JSON.stringify([
      { at: "2026-11-29T02:10:00Z", regions: ["하늘", "부엌"], added: ["부엌"], removed: ["옛날"] },
      { at: "2026-11-29T01:00:00Z", regions: ["하늘"], added: [], removed: [] },
    ]));
    const log = await loadThinkLog();
    expect(log.map((d) => d.day)).toEqual(["2026-11-29", "2026-11-28", "2026-11-27"]);
    expect(log[0]).toEqual({
      day: "2026-11-29", merges: [{ from: ["a", "b"], to: "ab" }], drops: ["일정"],
      add: ["창가"], revise: [{ from: "x", to: "y" }], drop: [], keep: 2, remember: ["사실"],
      brain: { at: "2026-11-29T02:10:00Z", regions: ["하늘", "부엌"], added: ["부엌"], removed: ["옛날"] },
    });
    expect(log[1]).toMatchObject({ drop: ["옛 줄"], keep: 1, merges: [] });
    expect(log[1].brain).toBeUndefined();
  });

  it("묶기가 기록을 남긴다 — 전 묶음에 견줘 새로 생긴·빠진 이름", async () => {
    h.set.set("neko_mind", JSON.stringify(mind([topic("별자리", ["2026-11-28"]), topic("빵 굽기", ["2026-11-27"])])));
    h.set.set("neko_brain", JSON.stringify({ at: "2026-11-20T03:00:00Z", day: "2026-11-20", groups: [{ name: "옛날", topics: ["별자리"], notes: [] }], seen: [] }));
    h.reply = { text: "", toolCalls: [{ name: "brain_group", params: { regions: [{ name: "하늘", topics: ["별자리"] }, { name: "부엌", topics: ["빵 굽기"] }] } }] };
    await groupBrain();
    const [day] = await loadThinkLog();
    expect(day.brain).toMatchObject({ regions: ["하늘", "부엌"], added: ["하늘", "부엌"], removed: ["옛날"] });
  });
});

// parseMind 가 neko_brain 칸을 모른다 — 옛 버전처럼 neko_mind 를 다시 써도 묶음은 따로 있다
it("묶음은 neko_mind 밖에 있다", () => {
  expect(Object.keys(parseMind(JSON.stringify({ v: 1, notes: [], topics: [], brain: {} })))).not.toContain("brain");
});
