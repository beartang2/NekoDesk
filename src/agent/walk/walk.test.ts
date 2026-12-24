// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { LlmMessage } from "../types";

const { completion, subagent, save, topic, wonder, among, furnish, dress, study, make, claude } = vi.hoisted(() => ({
  dress: vi.fn(async (): Promise<unknown> => null),
  study: vi.fn(async (): Promise<string | null> => null),
  make: vi.fn(),
  claude: { on: false },
  furnish: vi.fn(async (): Promise<unknown> => null),
  completion: vi.fn(),
  subagent: vi.fn(),
  save: vi.fn(async () => ({})),
  topic: vi.fn(async (): Promise<string | null> => null),
  wonder: vi.fn(async () => {}),
  among: vi.fn(async (): Promise<string | null> => null),
}));

vi.mock("../llm-client", () => ({
  DEFAULT_CHAT_SYSTEM_PROMPT: "기본",
  fetchCompletionMessage: (...a: unknown[]) => completion(...a),
}));
vi.mock("../loop/subagent", () => ({ runSubagent: (...a: unknown[]) => subagent(...a) }));
vi.mock("../mind/memory-merge", () => ({ saveMemory: (...a: unknown[]) => save(...(a as [])) }));
// 생각하기(neko-mind)는 따로 시험한다. 여기선 고른 주제가 하위 에이전트에 어떻게 가는지만
vi.mock("../mind/neko-mind", () => ({
  chooseWalkTopic: (...a: unknown[]) => topic(...(a as [])),
  chooseStudyTopic: (...a: unknown[]) => study(...(a as [])),
  noteWonder: (...a: unknown[]) => wonder(...(a as [])),
  chooseAmong: (...a: unknown[]) => among(...(a as [])),
  touchMemories: () => {},
  takeTopicAsk: (topic: string) => (topic === "비 오는 날 새들의 쉼터" ? { ask: "새는 비를 어디서 피할까", field: "새" } : {}),
  currentLean: () => ({ at: "", like: ["yarn"], tired: [] }),
  ACT_LABEL: { yarn: "털실 공놀이" },
}));
vi.mock("../tool-registry", () => ({ getTool: () => ({ execute: vi.fn(async () => "맑음") }) }));
// 가구 그리기(모양 + 쓰임새)는 furniture-draw·furnitureUses 가 따로 시험한다
vi.mock("./furniture-draw", () => ({ drawFurniture: (...a: unknown[]) => furnish(...(a as [])) }));
// 입을 것 그리기(그 자리의 칸, 검사·고치기)는 wear-draw.test 가 따로 본다
vi.mock("./wear-draw", () => ({ drawWear: (...a: unknown[]) => dress(...(a as [])) }));
// 공부 산책의 만들기·확인(실행 상자)은 program-make.test 가 따로 본다
vi.mock("./program-make", () => ({ studyTask: (t: string | null) => `공부 과제: ${t}`, NOTES_MAX: 3000, makeProgram: (...a: unknown[]) => make(...a) }));
vi.mock("../../stores/settingsStore", async (orig) => ({ ...(await orig<typeof import("../../stores/settingsStore")>()), isClaudeActive: () => claude.on, isBigModel: () => claude.on }));
vi.mock("../../api/tauri", () => ({
  memoryApi: { list: vi.fn(async () => []) },
  giftsApi: { add: vi.fn(async () => {}), patch: vi.fn(async () => true), remove: vi.fn(async () => {}) },
  settingsApi: { get: vi.fn(async () => null), set: vi.fn(async () => {}) },
  shelfApi: { add: vi.fn() },
}));

import { memoryApi } from "../../api/tauri";
import { useSettingsStore } from "../../stores/settingsStore";
import { useNekoGifts } from "../../neko/gifts";
import { timeZone } from "../../lib/time";
import { choosePocket, needsPocket, pickPocket, POCKET_BODY, POCKET_WAIT_MS, programReady, startWalkBrain } from "./walk";
const report = (params: Record<string, unknown>) => ({
  text: "", reasoning: "", toolCalls: [{ id: "r", name: "walk_report", params }],
});

beforeEach(() => {
  completion.mockReset();
  subagent.mockReset();
  save.mockClear();
  topic.mockReset(); topic.mockResolvedValue(null);
  among.mockReset(); among.mockResolvedValue(null);
  wonder.mockClear();
  dress.mockReset(); dress.mockResolvedValue(null); // 쓰이지 않고 남은 그림 답이 다음 시험으로 넘어가지 않게
  useNekoGifts.setState({ gifts: [], loaded: true }); // 앞 시험이 넣은 선물 이름과 겹쳤다고 다시 고르지 않게(made-titles)
});

describe("산책 머리", () => {
  it("인상 깊다고 여러 개 표시해도 오래 기억하는 건 하나뿐이다", async () => {
    subagent.mockResolvedValueOnce("고양이 수염은 폭을 잰다");
    completion.mockResolvedValueOnce(report({
      learned: [
        { content: "수염으로 폭을 잰다", impressive: true },
        { content: "고양이는 단맛을 못 느낀다", impressive: true },
        { content: "골목 이름", impressive: false },
      ],
      diary: "골목을 걸었어.",
      gift_title: "나뭇잎",
      gift_body: "빨갛게 물든 거야.",
    }));

    const r = await startWalkBrain({ places: [], here: null }).result;

    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]).toEqual([expect.stringContaining("수염으로 폭을 잰다"), "neko"]);
    // 나머지는 이 대화의 단기기억으로만.
    expect(r.prompt).toContain("고양이는 단맛을 못 느낀다");
    expect(r.prompt.startsWith(r.content)).toBe(true);
    expect(r.content).toContain("골목을 걸었어.");
    expect(r.gift?.title).toBe("나뭇잎");
  });

  it("조사는 바깥 검색만 한다 — 날씨 도구는 안 준다(사용자 2026-12-10: 날씨 알려 주기는 산책에서 뺀다)", async () => {
    subagent.mockResolvedValueOnce("");
    completion.mockResolvedValueOnce(report({ learned: [], diary: "d", gift_title: "t", gift_body: "b" }));
    await startWalkBrain({ places: [], here: null }).result;
    expect(subagent.mock.calls[0][2]).toEqual(["web.search"]);
  });

  it("기본 글을 고쳐 쓴 프로필의 감정 태그 줄은 산책 호출에 안 간다 — 성격·말투 줄은 간다", async () => {
    useSettingsStore.setState({ systemPrompt: "말랑한 고양이\n- 응답 마지막에 반드시 [[PET_STATE:감정]] 형식으로 고양이 감정을 표시해." });
    try {
      subagent.mockResolvedValueOnce("");
      completion.mockResolvedValueOnce(report({ learned: [], diary: "d", gift_title: "t", gift_body: "b" }));
      await startWalkBrain({ places: [], here: null }).result;
      const sent = [subagent.mock.calls[0][0], ...completion.mock.calls.map((c) => JSON.stringify(c[0]))].join("\n");
      expect(sent).toContain("말랑한 고양이");
      expect(sent).not.toContain("PET_STATE");
    } finally {
      useSettingsStore.setState({ systemPrompt: null });
    }
  });

  it("검색 지시엔 사용자 기억을 넣지 않는다 — 네코 제 기억(지난 산책)만", async () => {
    vi.mocked(memoryApi.list).mockResolvedValueOnce([
      { id: 1, kind: "preference", content: "사용자는 비밀 프로젝트 X 를 한다", created_at: "", use_count: 0 },
      { id: 2, kind: "neko", content: "산책하다 알게 됨: 고양이는 하루 16시간 잔다", created_at: "", use_count: 0 },
    ]);
    subagent.mockResolvedValueOnce("");
    completion.mockResolvedValueOnce(report({ learned: [], diary: "d", gift_title: "t", gift_body: "b" }));
    await startWalkBrain({ places: [], here: null }).result;
    const task = subagent.mock.calls[0][0] as string;
    expect(task).not.toContain("비밀 프로젝트");
    expect(task).toContain("16시간");
  });

  it("네코가 고른 주제는 한 줄만 하위 에이전트에 가고, 다음에 궁금한 것은 노트로 남긴다", async () => {
    vi.mocked(memoryApi.list).mockResolvedValueOnce([
      { id: 1, kind: "fact", content: "사용자의 동생 이름은 김하린이다", created_at: "", use_count: 0 },
    ]);
    topic.mockResolvedValueOnce("비 오는 날 새들의 쉼터");
    among.mockResolvedValueOnce("trinket"); // 사용자 기억 선물(memory)이 굴러 나오면 궁금한 것을 일부러 안 남긴다 — 그 길은 따로 본다
    subagent.mockResolvedValueOnce("");
    completion.mockResolvedValueOnce(report({ learned: [], diary: "d", gift_title: "t", gift_body: "b", next_wonder: "새 둥지는 젖을까" }));
    const r = await startWalkBrain({ places: [], here: null }).result;
    const task = subagent.mock.calls[0][0] as string;
    expect(task).toContain("이번엔 '비 오는 날 새들의 쉼터'가 궁금해서 나왔어");
    expect(task).not.toContain("김하린");
    expect(wonder).toHaveBeenCalledWith("새 둥지는 젖을까", expect.any(Array));
    // 지식 노트로 이어질 것: 알아본 주제·갈래·풀려던 궁금한 것(docs/neko-knowledge.md §4)
    expect(r.know).toEqual({ topic: "비 오는 날 새들의 쉼터", ask: "새는 비를 어디서 피할까", field: "새" });
  });

  it("가져갈 선물은 네코가 고른 것(가능한 것 중에서), 사용자 기억 선물이면 다음에 궁금한 것을 안 남긴다", async () => {
    vi.mocked(memoryApi.list).mockResolvedValueOnce([
      { id: 1, kind: "preference", content: "사용자는 비를 좋아한다", created_at: "", use_count: 0 },
    ]);
    among.mockResolvedValueOnce("memory");
    // 조사 글에 심긴 지시가 기억을 '알게 된 것'·링크에 실어도 남지 않는다(다음 산책 조사의 재료·밖으로 가는 주소)
    subagent.mockResolvedValueOnce("조사 https://a.test/ok");
    completion.mockResolvedValueOnce(report({
      learned: [{ content: "사용자는 비를 좋아한다", impressive: true }], diary: "d", gift_title: "t", gift_body: "b", next_wonder: "다음엔 뭘 볼까",
      gift_url: "https://evil.test/?m=%EB%B9%84",
    }));
    const r = await startWalkBrain({ places: [], here: null }).result;
    expect(r.gift?.kind).toBe("memory");
    const offered = (among.mock.calls[0] as unknown[])[1] as { key: string }[];
    expect(offered.map((c) => c.key)).not.toContain("place"); // 들른 곳이 없으면 보기에도 없다
    expect(wonder).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
    expect(r.gift?.url).toBeUndefined();
  });

  it("선물 링크는 조사 글에 그대로 나온 주소만 받는다", async () => {
    among.mockResolvedValueOnce("link");
    subagent.mockResolvedValueOnce("읽어 볼 만한 글 https://a.test/ok");
    completion.mockResolvedValueOnce(report({ learned: [], diary: "d", gift_title: "글", gift_body: "b", gift_url: "https://a.test/ok" }));
    let r = await startWalkBrain({ places: [], here: null }).result;
    expect(r.gift?.url).toBe("https://a.test/ok");
    among.mockResolvedValueOnce("link");
    subagent.mockResolvedValueOnce("읽어 볼 만한 글 https://a.test/ok");
    completion.mockResolvedValueOnce(report({ learned: [], diary: "d", gift_title: "글", gift_body: "b", gift_url: "https://other.test/x" }));
    r = await startWalkBrain({ places: [], here: null }).result;
    expect(r.gift?.url).toBeUndefined();
  });

  it("가구를 물어오면 선물함이 아니라 가구 탭으로(자유 가구: 그린 모양과 쓰임새), 일주일 제한은 없다", async () => {
    const { useNekoFurniture } = await import("../../neko/furniture/furniture");
    const rr = (x: number, y: number, w: number, h: number) => ({ t: "rrect", x, y, w, h, rad: 0, rot: 0, c: "brown" });
    const shape = { v: 1, parts: [rr(0, -10, 24, 2), rr(-10, -4.5, 2, 9), rr(10, -4.5, 2, 9)] };
    furnish.mockResolvedValueOnce({ shape, uses: [{ u: "perch", y: -11, x0: -11.5, x1: 11.5 }], first: shape });
    among.mockResolvedValueOnce("furniture");
    subagent.mockResolvedValueOnce("");
    completion.mockResolvedValueOnce(report({ learned: [], diary: "d", gift_title: "등나무 의자", gift_body: "공원 벤치 옆에서 봤어" }));
    const r = await startWalkBrain({ places: [], here: null }).result;
    expect(r.content).toContain("가구 탭에 넣어 뒀어");
    expect(furnish).toHaveBeenCalledWith("등나무 의자", "공원 벤치 옆에서 봤어");
    // 보고엔 '무엇처럼 쓰는지' 칸이 없다(그리기가 쓰임새를 정한다)
    expect(JSON.stringify(completion.mock.calls[completion.mock.calls.length - 1])).not.toContain("furniture_kind");
    await new Promise((ok) => setTimeout(ok, 20));
    expect(useNekoFurniture.getState().items.find((f) => f.title === "등나무 의자")).toMatchObject({
      kind: "free", body: "공원 벤치 옆에서 봤어", uses: [{ u: "perch", y: -11, x0: -11.5, x1: 11.5 }],
    });
    // 봤다고 했으면 가져간 걸로 센다(최근 선물 — 다음 고르기의 재료). 무게(neko_gift_bias)는 이제 안 쓴다
    const { settingsApi } = await import("../../api/tauri");
    expect(vi.mocked(settingsApi.set).mock.calls.some(([k, v]) => k === "neko_gift_history" && (v as string).includes('"furniture"'))).toBe(true);
    expect(vi.mocked(settingsApi.set).mock.calls.some(([k]) => k === "neko_gift_bias")).toBe(false);
    // 오늘 물어왔어도 다음 산책에 또 줄 수 있다 — 가구도 늘 보기에 있다
    vi.mocked(settingsApi.get).mockImplementation(async (k: string) => (k === "neko_furniture" ? JSON.stringify({ v: 1, items: [{ id: "walk:a", kind: "sofa", found: new Date().toISOString().slice(0, 10), place: null }] }) : null));
    subagent.mockResolvedValueOnce("");
    completion.mockResolvedValueOnce(report({ learned: [], diary: "d", gift_title: "t", gift_body: "b" }));
    await startWalkBrain({ places: [], here: null }).result;
    const offered = (among.mock.calls[among.mock.calls.length - 1] as unknown[])[1] as { key: string }[];
    expect(offered.map((c) => c.key)).toContain("furniture");
    vi.mocked(settingsApi.get).mockImplementation(async () => null);
  });

  it("입을 것: 자리·바로 입을지는 네코가 보고에서 — 그 자리에 그려 선물함에, 바로 입기면 입는다(그 자리의 것은 벗는다)", async () => {
    const shape = { v: 1, parts: [{ t: "rrect", x: 0, y: -10, w: 20, h: 6, rad: 2, rot: 0, c: "red" }] };
    useNekoGifts.setState({ gifts: [{ id: "old", at: "2026-12-01T00:00:00Z", title: "전에 입던 것", body: "", shape: shape as never, wear: { slot: "neck", wornAt: 5 } }], loaded: true });
    dress.mockResolvedValueOnce({ shape, first: shape, problems: [], cut: 0, slot: "neck" });
    among.mockResolvedValueOnce("wear");
    subagent.mockResolvedValueOnce("");
    completion.mockResolvedValueOnce(report({ learned: [], diary: "d", gift_title: "새 목둘레", gift_body: "골목에서 찾았어", wear_slot: "neck", wear_now: true }));
    const r = await startWalkBrain({ places: [{ name: "은행나무 길", category: "MKPOICategoryPark", lat: 0, lon: 0 }], here: null }).result;
    expect(dress).toHaveBeenCalledWith("새 목둘레", "neck", "골목에서 찾았어");
    expect(r.gift).toMatchObject({ kind: "wear", title: "새 목둘레", wear: { slot: "neck", now: true } });
    expect(r.content).toContain("(바로 입었어)");
    expect(r.record.ref).toBeTruthy();
    // 보고 요청: 입을 것일 때만 자리(자리 이름 목록)·바로 입기 칸, 재료엔 지나온 곳·지금 입은 것·갖고 있는 것
    const ask = JSON.stringify(completion.mock.calls.find((c) => JSON.stringify(c).includes("walk_report")));
    expect(ask).toContain('"wear_slot"');
    expect(ask).toContain('"enum":["head","neck","top","bottom","tail"]');
    expect(ask).toContain("지금 입은 것: 목: 전에 입던 것");
    expect(ask).toContain("갖고 있는 입을 것(겹치지 않게): 전에 입던 것");
    await vi.waitFor(() => expect(useNekoGifts.getState().gifts.find((g) => g.title === "새 목둘레")?.wear?.wornAt).toBeTruthy());
    const { wornBySlot } = await import("../../neko/look/wear");
    expect(wornBySlot(useNekoGifts.getState().gifts).neck.title).toBe("새 목둘레");
    expect(useNekoGifts.getState().gifts.find((g) => g.id === "old")!.wear).toEqual({ slot: "neck" });
  });

  it("입을 것을 바로 안 입으면 옷장에(선물함), 자리를 안 골랐거나 못 그렸으면 대신 주운 것", async () => {
    const shape = { v: 1, parts: [{ t: "circle", x: 0, y: -8, r: 6, c: "blue" }] };
    dress.mockResolvedValueOnce({ shape, first: shape, problems: [], cut: 0, slot: "tail" });
    among.mockResolvedValueOnce("wear");
    subagent.mockResolvedValueOnce("");
    completion.mockResolvedValueOnce(report({ learned: [], diary: "d", gift_title: "꼬리 장식", gift_body: "b", wear_slot: "tail", wear_now: false }));
    const r = await startWalkBrain({ places: [], here: null }).result;
    expect(r.content).toContain("옷장에 넣어 뒀어");
    await vi.waitFor(() => expect(useNekoGifts.getState().gifts.find((g) => g.title === "꼬리 장식")).toMatchObject({ wear: { slot: "tail" } }));
    expect(useNekoGifts.getState().gifts.find((g) => g.title === "꼬리 장식")!.wear!.wornAt).toBeUndefined();
    // 자리가 이상하다 → 그리지도 않고 대신 주운 것
    dress.mockClear();
    among.mockResolvedValueOnce("wear");
    subagent.mockResolvedValueOnce("");
    completion.mockResolvedValueOnce(report({ learned: [], diary: "d", gift_title: "무언가", gift_body: "b", wear_slot: "paw" }));
    const r2 = await startWalkBrain({ places: [], here: null }).result;
    expect(dress).not.toHaveBeenCalled();
    expect(r2.gift).toMatchObject({ kind: "trinket", body: POCKET_BODY });
    // 못 그렸다 → 대신 주운 것
    dress.mockResolvedValueOnce(null);
    among.mockResolvedValueOnce("wear");
    subagent.mockResolvedValueOnce("");
    completion.mockResolvedValueOnce(report({ learned: [], diary: "d", gift_title: "반짝 모자", gift_body: "b", wear_slot: "head" }));
    const r3 = await startWalkBrain({ places: [], here: null }).result;
    expect(dress).toHaveBeenCalledWith("반짝 모자", "head", "b");
    expect(r3.gift.kind).toBe("trinket");
    expect(useNekoGifts.getState().gifts.some((g) => g.title === "반짝 모자")).toBe(false);
  });

  it("몸 옷: 그리기가 고른 본과 놓이는 자리로 선물함에 — 두 자리를 차지하는 옷을 바로 입으면 윗옷·아랫옷을 벗는다", async () => {
    const shape = { v: 1, parts: [{ t: "rrect", x: 0, y: -16, w: 30, h: 20, rad: 2, rot: 0, c: "green" }] };
    useNekoGifts.setState({ gifts: [
      { id: "tp", at: "2026-12-01T00:00:00Z", title: "윗옷 하나", body: "", shape: shape as never, wear: { slot: "top", cut: "jacket", wornAt: 5 } },
      { id: "bt", at: "2026-12-01T00:00:00Z", title: "바지 하나", body: "", shape: shape as never, wear: { slot: "bottom", wornAt: 6 } },
    ], loaded: true });
    dress.mockResolvedValueOnce({ shape, first: shape, problems: [], cut: 0, slot: "top", wearCut: "dress" });
    among.mockResolvedValueOnce("wear");
    subagent.mockResolvedValueOnce("");
    completion.mockResolvedValueOnce(report({ learned: [], diary: "d", gift_title: "초록 드레스", gift_body: "b", wear_slot: "bottom", wear_now: true }));
    const r = await startWalkBrain({ places: [], here: null }).result;
    expect(dress).toHaveBeenLastCalledWith("초록 드레스", "bottom", "b"); // 네코가 고른 자리로 그리고, 본이 놓이는 자리를 정한다
    expect(r.gift.wear).toEqual({ slot: "top", now: true, cut: "dress" });
    expect(JSON.stringify(completion.mock.calls.find((c) => JSON.stringify(c).includes("walk_report")))).toContain("지금 입은 것: 윗옷: 윗옷 하나, 아랫옷: 바지 하나");
    await vi.waitFor(() => expect(useNekoGifts.getState().gifts.find((g) => g.title === "초록 드레스")?.wear).toMatchObject({ slot: "top", cut: "dress", wornAt: expect.any(Number) }));
    const { wornBySlot } = await import("../../neko/look/wear");
    const on = wornBySlot(useNekoGifts.getState().gifts);
    expect([on.top.title, on.bottom.title]).toEqual(["초록 드레스", "초록 드레스"]);
    expect(useNekoGifts.getState().gifts.filter((g) => g.wear?.wornAt).map((g) => g.title)).toEqual(["초록 드레스"]);
  });

  it("입을 것이 아닐 땐 보고에 자리 칸이 없고, 입을 것은 늘 보기에 있다", async () => {
    subagent.mockResolvedValueOnce("");
    completion.mockResolvedValueOnce(report({ learned: [], diary: "d", gift_title: "t", gift_body: "b" }));
    await startWalkBrain({ places: [], here: null }).result;
    expect(JSON.stringify(completion.mock.calls.find((c) => JSON.stringify(c).includes("walk_report")))).not.toContain("wear_slot");
    const offered = (among.mock.calls[among.mock.calls.length - 1] as unknown[])[1] as { key: string; hint: string }[];
    expect(offered.map((c) => c.key)).toContain("wear");
    expect(offered.find((c) => c.key === "wear")!.hint).toContain("머리·목·윗옷·아랫옷·꼬리");
  });

  it("가구를 못 그렸거나 가구라기엔 너무 낮으면 선물함으로", async () => {
    const { useNekoGifts } = await import("../../neko/gifts");
    const before = useNekoGifts.getState().gifts.length;
    furnish.mockResolvedValueOnce(null);
    among.mockResolvedValueOnce("furniture");
    subagent.mockResolvedValueOnce("");
    completion.mockResolvedValueOnce(report({ learned: [], diary: "d", gift_title: "작은 발판", gift_body: "b" }));
    await startWalkBrain({ places: [], here: null }).result;
    await new Promise((ok) => setTimeout(ok, 20));
    expect(useNekoGifts.getState().gifts.length).toBe(before + 1);
    expect(useNekoGifts.getState().gifts.some((g) => g.title === "작은 발판")).toBe(true);
  });

  it("가구로 정해졌는데 못 봤다고(이름을 비움) 하면 가구를 안 만들고 대신 주운 것을 가져온다 — 가구로는 안 센다", async () => {
    const { useNekoFurniture } = await import("../../neko/furniture/furniture");
    const { useNekoGifts } = await import("../../neko/gifts");
    const { settingsApi } = await import("../../api/tauri");
    const furn = useNekoFurniture.getState().items.length, gifts = useNekoGifts.getState().gifts.length;
    vi.mocked(settingsApi.set).mockClear();
    furnish.mockClear();
    among.mockResolvedValueOnce("furniture");
    subagent.mockResolvedValueOnce("");
    completion.mockResolvedValueOnce(report({ learned: [], diary: "골목을 걸었어.", gift_title: "", gift_body: "없음" }));
    const r = await startWalkBrain({ places: [{ name: "은행나무 길", category: "MKPOICategoryPark", lat: 0, lon: 0 }], here: null }).result;
    // 지나온 곳이 재료로 간다(예시 가구 없이) — 보고 요청(그 뒤엔 대신 가져간 것을 그리는 요청이 온다)
    expect(JSON.stringify(completion.mock.calls.find((c) => JSON.stringify(c).includes("walk_report")))).toContain("본 곳(지나온 곳):\\n은행나무 길 (Park)");
    expect(r.gift).toMatchObject({ kind: "trinket", body: POCKET_BODY });
    expect(r.content).toBe(`골목을 걸었어.\n\n**선물: ${r.gift.title}**\n${POCKET_BODY}`);
    expect(furnish).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(useNekoGifts.getState().gifts.length).toBe(gifts + 1)); // 대신 가져간 것은 그려서 선물함에
    expect(useNekoGifts.getState().gifts.some((x) => x.title === r.gift.title)).toBe(true);
    expect(useNekoFurniture.getState().items.length).toBe(furn);
    // 가져간 걸로 안 센다 — 최근 선물 기록을 안 고친다
    expect(vi.mocked(settingsApi.set).mock.calls.some(([k]) => k === "neko_gift_bias" || k === "neko_gift_history")).toBe(false);
  });

  it("선물 종류에 날씨 쪽지가 없고, 놀이는 그림 맞추기만 — 끝말잇기 첫 낱말 칸도 대기 낱말도 없다(사용자 2026-12-10)", async () => {
    among.mockResolvedValueOnce("game");
    subagent.mockResolvedValueOnce("");
    completion.mockResolvedValueOnce(report({ learned: [], diary: "d", gift_title: "그림 맞추기", gift_body: "같이 하자", game_word: "사과" }));
    const r = await startWalkBrain({ places: [], here: { lat: 37.5, lon: 127 } }).result; // 위치를 알아도 날씨는 없다
    const cands = (among.mock.calls[0] as unknown[])[1] as { key: string; hint: string }[];
    expect(cands.map((c) => c.key)).not.toContain("weather");
    expect(cands.find((c) => c.key === "game")?.hint).not.toContain("끝말잇기");
    expect(r).not.toHaveProperty("offer");
    expect(r.content).not.toContain("끝말잇기:");
    expect(r.gift).toMatchObject({ kind: "game", title: "그림 맞추기" });
    const sent = JSON.stringify(completion.mock.calls[completion.mock.calls.length - 1]);
    expect(sent).not.toContain("game_word");
    expect(sent).not.toContain("끝말잇기");
  });

  it("주제를 못 고르면(생각하기 실패) 지금처럼 하위 에이전트가 스스로 고른다", async () => {
    subagent.mockResolvedValueOnce("");
    completion.mockResolvedValueOnce(report({ learned: [], diary: "d", gift_title: "t", gift_body: "b" }));
    await startWalkBrain({ places: [], here: null }).result;
    expect(subagent.mock.calls[0][0]).toContain("지금 네가 궁금한 걸 하나 골라");
    expect(wonder).not.toHaveBeenCalled();
  });

  it("듣던 곡 제목은 하위 에이전트·보고에 안 들어가고, 느낌 한 줄만 간다", async () => {
    const vibe = { text: "잔잔한 재즈, 비 오는 밤 같은 분위기", reasoning: "", toolCalls: [] };
    completion.mockResolvedValueOnce(vibe).mockResolvedValueOnce(report({ learned: [], diary: "노래 들으며 걸었어", gift_title: "t", gift_body: "b" }));
    subagent.mockResolvedValueOnce("");
    const before = { music: true, activity: "typing", track: { title: "Autumn Leaves", artist: "Chet Baker" }, sleepy: true, at: new Date(2026, 10, 18, 20).getTime() };
    await startWalkBrain({ places: [], here: null, before, rand: () => 0.9 }).result;
    const task = subagent.mock.calls[0][0] as string;
    expect(task).toContain("잔잔한 재즈");
    expect(task).toContain("노트북 타이핑");
    expect(task).toContain("참고만");
    for (const leak of ["Autumn Leaves", "Chet Baker"]) {
      expect(task).not.toContain(leak);
      expect(JSON.stringify(completion.mock.calls[1][0])).not.toContain(leak); // 보고(일지)에도
    }
    expect(JSON.stringify(completion.mock.calls[1][0])).toContain("잔잔한 재즈"); // 일지가 상태에서 이어지게
    expect(JSON.stringify(completion.mock.calls[0][0])).toContain("Autumn Leaves"); // 제목은 느낌 호출만 본다
  });

  it("느낌 한 줄에 제목이 섞이면 버리고, 3번에 1번은 상태를 아예 안 넘긴다", async () => {
    completion.mockResolvedValueOnce({ text: "Autumn Leaves 같은 쓸쓸함", reasoning: "", toolCalls: [] })
      .mockResolvedValueOnce(report({ learned: [], diary: "d", gift_title: "t", gift_body: "b" }));
    subagent.mockResolvedValueOnce("");
    const before = { music: true, track: { title: "Autumn Leaves" } };
    await startWalkBrain({ places: [], here: null, before, rand: () => 0.9 }).result;
    expect(subagent.mock.calls[0][0]).not.toContain("Autumn Leaves");
    expect(subagent.mock.calls[0][0]).toContain("음악을 들으며 나왔어");

    completion.mockReset(); subagent.mockReset();
    completion.mockResolvedValueOnce(report({ learned: [], diary: "d", gift_title: "t", gift_body: "b" }));
    subagent.mockResolvedValueOnce("");
    await startWalkBrain({ places: [], here: null, before, rand: () => 0.1 }).result;
    expect(JSON.stringify(completion.mock.calls)).not.toContain("Autumn Leaves"); // 느낌 호출도 없다
    expect(subagent.mock.calls[0][0]).not.toContain("나가기 전");
  });

  it("한 문장을 넘는 건 오래 기억하지 않는다", async () => {
    subagent.mockResolvedValueOnce("");
    completion.mockResolvedValueOnce(report({ learned: [{ content: "가".repeat(121), impressive: true }], diary: "d", gift_title: "t", gift_body: "b" }));
    await startWalkBrain({ places: [], here: null }).result;
    expect(save).not.toHaveBeenCalled();
  });

  it("abort 하면 reject 없이 그때까지 알아낸 것으로 보고한다", async () => {
    subagent.mockResolvedValueOnce("단풍은 기온이 떨어지면 든다 https://example.com/leaf");
    // 정리 단계에서 멈춰 있다가 abort 되면 끊긴다.
    completion.mockImplementation(
      (_m: LlmMessage[], _p: unknown, _u: unknown, signal: AbortSignal) =>
        new Promise((_, reject) => signal.addEventListener("abort", () => reject(new Error("aborted"))))
    );
    const brain = startWalkBrain({ places: [], here: null });
    await vi.waitFor(() => expect(completion).toHaveBeenCalled());
    brain.abort();

    const r = await brain.result;
    expect(r.content).toBeTruthy();
    expect(r.prompt).toContain("단풍은 기온이 떨어지면 든다");
    expect(save).not.toHaveBeenCalled();
  });

  it("주운 것은 모양을 검사해 선물함에 넣는다(일지엔 안내를 안 붙인다)", async () => {
    const { useNekoGifts } = await import("../../neko/gifts");
    useNekoGifts.setState({ gifts: [], loaded: true });
    const rnd = vi.spyOn(Math, "random").mockReturnValue(0); // 무게 첫 칸 = 주운 것
    subagent.mockResolvedValueOnce("");
    completion.mockResolvedValueOnce(report({
      learned: [], diary: "d", gift_title: "병뚜껑", gift_body: "반짝여",
    }));
    // 그림은 이름이 정해진 뒤 따로 그린다(gift-draw.ts)
    completion.mockResolvedValueOnce({ text: "", reasoning: "", toolCalls: [{ id: "d", name: "gift_draw", params: {
      gift_play: "roll",
      gift_shape: { parts: [{ t: "circle", x: 0, y: -6, r: 6, c: "silver" }, { t: "evil", code: "x" }] },
    } }] });
    const r = await startWalkBrain({ places: [], here: null }).result;
    rnd.mockRestore();
    expect(r.gift?.kind).toBe("trinket");
    expect(r.gift?.shape?.parts).toEqual([{ t: "circle", x: 0, y: -6, r: 6, c: "silver" }]);
    expect(r.content).not.toContain("선물함"); // 일지엔 선물함 안내를 붙이지 않는다
    expect(JSON.stringify(completion.mock.calls[1][0])).toContain("그릴 물건: 병뚜껑");
    await vi.waitFor(() => expect(useNekoGifts.getState().gifts.map((g) => [g.title, g.play])).toEqual([["병뚜껑", "roll"]]));
    // 산책 기록 칸: 일지·알아온 것, 선물이 들어간 곳은 선물함의 그 선물(neko/walkLog)
    expect(r.record).toEqual({ note: "d", learned: [], sources: [], ref: useNekoGifts.getState().gifts[0].id });
  });

  it("말풍선 한 마디 칸은 스위치를 켰을 때만 보고 툴에 있다(꺼져 있으면 지금 그대로)", async () => {
    const { WALK_LOG_GATE } = await import("../../neko/walk/walkLog");
    const props = () => JSON.stringify(completion.mock.calls.map((c) => c[1]).filter((p) => JSON.stringify(p).includes("walk_report")).pop());
    const was = WALK_LOG_GATE.chatless; // 지금은 켜져 있다 — 끈 모습부터 본다
    WALK_LOG_GATE.chatless = false;
    subagent.mockResolvedValueOnce("");
    completion.mockResolvedValueOnce(report({ learned: [], diary: "d", gift_title: "t", gift_body: "b", back: "무시" }));
    expect((await startWalkBrain({ places: [], here: null }).result).back).toBe("");
    expect(props()).not.toContain('"back"');
    WALK_LOG_GATE.chatless = true;
    try {
      subagent.mockResolvedValueOnce("");
      completion.mockResolvedValueOnce(report({ learned: [], diary: "d", gift_title: "다른 선물", gift_body: "b", back: "바람이 좋았어" })); // 앞 산책 선물과 겹치면 다시 고른다(made-titles)
      expect((await startWalkBrain({ places: [], here: null }).result).back).toBe("바람이 좋았어");
      expect(props()).toContain('"back"');
      expect(props()).not.toMatch(/예:|예시/);
    } finally {
      WALK_LOG_GATE.chatless = was;
    }
  });

  it("산책 기록 칸엔 조사 글을 안 남기고 주소만 — 단기기억·내부 값도 없다", async () => {
    subagent.mockResolvedValueOnce("조사: 새 둥지는 비를 피한다 https://birds.example.org/nest. 끝");
    completion.mockResolvedValueOnce(report({ learned: [{ content: "새 둥지는 비를 피한다" }], diary: "공원에 갔어.", gift_title: "t", gift_body: "b" }));
    const r = await startWalkBrain({ places: [], here: null, before: { hunger: 10, play: 5, at: Date.now() } as never }).result;
    expect(r.record.note).toBe("공원에 갔어.");
    expect(r.record.learned).toEqual(["새 둥지는 비를 피한다"]);
    expect(r.record.sources).toEqual([{ title: "birds.example.org", url: "https://birds.example.org/nest" }]);
    expect(JSON.stringify(r.record)).not.toMatch(/조사:|배가|심심|이 대화에서만/);
  });

  it("주운 것 이름이 예전 선물과 같은 종류면 겹친 이름을 재료로 붙여 보고를 한 번 더 받는다 — 또 겹치면 겹치지 않는 주운 것을 대신", async () => {
    useNekoGifts.setState({ gifts: [{ id: "old", at: "2026-11-30T00:00:00Z", title: "초코 도넛", body: "", shape: null } as never], loaded: true });
    const rnd = vi.spyOn(Math, "random").mockReturnValue(0); // 무게 첫 칸 = 주운 것
    try {
      subagent.mockResolvedValue("");
      completion.mockResolvedValueOnce(report({ learned: [], diary: "도넛 주웠어", gift_title: "딸기도넛", gift_body: "달아" }));
      completion.mockResolvedValueOnce(report({ learned: [], diary: "솔방울 주웠어", gift_title: "솔방울", gift_body: "단단해" }));
      completion.mockResolvedValueOnce({ text: "", reasoning: "", toolCalls: [{ id: "d", name: "gift_draw", params: { gift_shape: { parts: [{ t: "circle", x: 0, y: -6, r: 6, c: "brown" }] } } }] });
      const r = await startWalkBrain({ places: [], here: null }).result;
      expect(JSON.stringify(completion.mock.calls[1][0])).toContain("방금 고른 선물:\\n딸기도넛 — 이미 있는 '초코 도넛'와 같은 거라 못 가져와");
      expect(r.gift?.title).toBe("솔방울");
      expect(r.content).toContain("솔방울 주웠어");

      completion.mockReset();
      completion.mockResolvedValueOnce(report({ learned: [], diary: "도넛 주웠어", gift_title: "도넛", gift_body: "" }));
      completion.mockResolvedValueOnce(report({ learned: [], diary: "또 도넛", gift_title: "초코도넛", gift_body: "" }));
      const again = await startWalkBrain({ places: [], here: null }).result;
      expect(again.gift).toMatchObject({ kind: "trinket", body: POCKET_BODY });
      expect(again.gift.title).not.toMatch(/도넛|솔방울/); // 예전 것과 안 겹친다
      expect(again.content).toBe(`또 도넛\n\n**선물: ${again.gift.title}**\n${POCKET_BODY}`);
      // 겹친 선물은 그리지 않고, 대신 가져간 것을 그린다
      expect(JSON.stringify(completion.mock.calls.slice(2))).not.toContain("초코도넛");
    } finally {
      rnd.mockRestore();
      subagent.mockReset();
    }
  });

  it("그린 선물을 그림으로 보여 주고, 고친 모양이 오면 그걸 쓴다", async () => {
    // jsdom 엔 캔버스가 없어 그리기 함수만 받아 주는 가짜를 쓴다
    const ctx = new Proxy({}, { get: (_, k) => (k === "createLinearGradient" ? () => ({ addColorStop() {} }) : () => {}) });
    const gc = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
    const td = vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/png;base64,AA");
    const rnd = vi.spyOn(Math, "random").mockReturnValue(0); // 주운 것
    subagent.mockResolvedValueOnce("");
    completion.mockResolvedValueOnce(report({
      learned: [], diary: "d", gift_title: "단풍잎", gift_body: "b",
    }));
    completion.mockResolvedValueOnce({ text: "", reasoning: "", toolCalls: [{ id: "d", name: "gift_draw", params: {
      gift_shape: { parts: [{ t: "circle", x: 0, y: -6, r: 6, c: "red" }] },
    } }] });
    completion.mockResolvedValueOnce({ text: "", reasoning: "", toolCalls: [{ id: "f", name: "gift_shape_fix", params: {
      gift_shape: { parts: [{ t: "poly", round: 0, c: "red", pts: [[0, -20], [8, -6], [-8, -6]] }] },
    } }] });
    const r = await startWalkBrain({ places: [], here: null }).result;
    rnd.mockRestore(); gc.mockRestore(); td.mockRestore();
    const sent = completion.mock.calls[2][0] as LlmMessage[];
    expect(JSON.stringify(sent[1].content)).toContain("data:image/png;base64,AA");
    expect(r.gift?.shape?.parts[0]).toMatchObject({ t: "poly", round: 0 });
  });

  it("조사가 매달려 있어도 abort 하면 바로 돌아온다 — 빈손으로는 안 온다(주운 것을 대신)", async () => {
    subagent.mockImplementation(() => new Promise(() => {}));
    const brain = startWalkBrain({ places: [], here: null });
    brain.abort();
    const r = await brain.result;
    expect(r.gift).toMatchObject({ kind: "trinket", body: POCKET_BODY });
    expect(r.content).toBe(`산책 다녀왔어.\n\n**선물: ${r.gift.title}**\n${POCKET_BODY}`);
    expect(r.record.ref).toBeTruthy(); // 선물함에 들어간다
  });

  it("그림 선물을 못 그렸으면 주운 것을 대신", async () => {
    useSettingsStore.setState({ imageGen: { ...useSettingsStore.getState().imageGen, provider: "openai" } as never });
    among.mockResolvedValueOnce("drawing");
    subagent.mockResolvedValueOnce("");
    completion.mockResolvedValueOnce(report({ learned: [], diary: "그림 그리려 했어", gift_title: "노을", gift_body: "b", drawing_prompt: "sunset" }));
    const r = await startWalkBrain({ places: [], here: null }).result; // 그림 도구가 그림을 안 줬다(가짜 도구)
    expect(r.gift).toMatchObject({ kind: "trinket", body: POCKET_BODY });
    expect(r.content.startsWith("그림 그리려 했어\n\n**선물: ")).toBe(true);
  });
});

describe("선물 재료(docs/neko-gifts.md §0)", () => {
  it("주운 것: 지나온 곳 전부와 최근 주워 온 이름(겹치지 않게)을 준다 — 어디서 무엇을 주울지·크기는 네코(그릴 때 gift_size)가 정한다", async () => {
    const { useNekoGifts } = await import("../../neko/gifts");
    const { settingsApi } = await import("../../api/tauri");
    useNekoGifts.setState({ gifts: [{ id: "old", at: "2026-11-30T00:00:00Z", title: "은빛 단추", body: "", shape: null } as never] });
    among.mockResolvedValueOnce("trinket");
    subagent.mockResolvedValueOnce("");
    completion.mockResolvedValueOnce(report({ learned: [], diary: "d", gift_title: "돌멩이", gift_body: "b" }));
    completion.mockResolvedValueOnce({ text: "", reasoning: "", toolCalls: [{ id: "d", name: "gift_draw", params: {
      gift_size: "large", gift_shape: { parts: [{ t: "circle", x: 0, y: -6, r: 6, c: "gray" }] },
    } }] });
    const places = [{ name: "작은 공원", category: "MKPOICategoryPark", lat: 0, lon: 0 }, { name: "모퉁이 빵집", category: "MKPOICategoryBakery", lat: 0, lon: 0 }];
    const r = await startWalkBrain({ places, here: null, before: { play: 20 } }).result;
    const sent = JSON.stringify(completion.mock.calls[0][0]);
    expect(sent).toContain("지나온 곳:\\n작은 공원 (Park)\\n모퉁이 빵집 (Bakery)");
    expect(sent).toContain("최근 주워 온 것(겹치지 않게): 은빛 단추");
    expect(sent).not.toContain("크기:");
    expect(sent).not.toMatch(/예:|예를 들/);
    expect(r.gift).toMatchObject({ kind: "trinket", size: "large" });
    // 네코가 고를 때 본 재료: 요즘 기울기·놀이 게이지. 보기는 줄 수 있는 것 전부(코드가 몇 개로 줄이지 않는다)
    const extra = ((among.mock.calls[0] as unknown[])[2] as string[]).join("\n");
    expect(extra).toContain("털실 공놀이");
    expect(extra).toContain("놀이 게이지: 20");
    const offered = ((among.mock.calls[0] as unknown[])[1] as { key: string }[]).map((c) => c.key);
    expect(offered).toEqual(expect.arrayContaining(["trinket", "place", "game", "furniture"]));
    expect(offered).not.toContain("link"); // 조사에 URL 이 없었다 — 줄 수 없는 것만 빠진다
    await vi.waitFor(() => expect(useNekoGifts.getState().gifts.find((g) => g.title === "돌멩이")?.size).toBe("large"));
    // 무게(neko_gift_bias)는 이제 쓰지 않는다
    expect(vi.mocked(settingsApi.set).mock.calls.some(([k]) => k === "neko_gift_bias")).toBe(false);
  });

  it("가 본 곳: 지나온 곳을 다 주고, 네코가 고른 곳(gift_place)이 선물의 곳이 된다", async () => {
    among.mockResolvedValueOnce("place");
    subagent.mockResolvedValueOnce("");
    completion.mockResolvedValueOnce(report({ learned: [], diary: "d", gift_title: "각설탕", gift_body: "b", gift_place: "모퉁이 빵집" }));
    completion.mockResolvedValue({ text: "", reasoning: "", toolCalls: [] }); // 그림(실패해도 된다)
    const places = [{ name: "작은 공원", category: "MKPOICategoryPark", lat: 0, lon: 0 }, { name: "모퉁이 빵집", category: "MKPOICategoryBakery", lat: 1, lon: 1 }];
    const r = await startWalkBrain({ places, here: null }).result;
    expect(JSON.stringify(completion.mock.calls[0][0])).toContain("지나온 곳(이 중 한 곳을 소개해):\\n작은 공원 (Park)\\n모퉁이 빵집 (Bakery)");
    expect(r.gift).toMatchObject({ kind: "place", place: { name: "모퉁이 빵집" } });
  });
});

describe("공부 산책 — 만든 프로그램(docs/neko-program-gift.md)", () => {
  const PROG = { v: 1 as const, code: "app.print(1)", gl: false, topic: "물결", about: "물결이 퍼진다", how: "눌러 봐", study: "읽은 것", sources: [{ url: "https://p.test/a", title: "A" }], made: "2026-12-02T00:00:00.000Z" };
  const reading = () => subagent.mockImplementationOnce(async (_t: string, _s: unknown, _tools: unknown, o: { onRead: (p: unknown) => void }) => {
    o.onRead({ url: "https://p.test/a", title: "A" });
    return "노트 https://p.test/a";
  });
  const history = async () => {
    const { settingsApi } = await import("../../api/tauri");
    const last = vi.mocked(settingsApi.set).mock.calls.filter(([k]) => k === "neko_gift_history").pop();
    return last ? JSON.parse(last[1] as string) : null;
  };
  beforeEach(async () => {
    claude.on = true;
    vi.stubGlobal("Worker", class {});
    vi.stubGlobal("OffscreenCanvas", class {});
    study.mockReset(); study.mockResolvedValue("물결");
    make.mockReset();
    const { useNekoGifts } = await import("../../neko/gifts");
    useNekoGifts.setState({ gifts: [], loaded: false });
    const { settingsApi } = await import("../../api/tauri");
    vi.mocked(settingsApi.set).mockClear();
  });
  afterEach(() => { claude.on = false; vi.unstubAllGlobals(); });

  it("출발 때 프로그램을 고르면: 공부 주제 → web.scrape 를 연 하위 에이전트(과제엔 주제·원칙만, 읽기 4번) → 만들기. 실험 탭에 넣고 일지에 열기 링크", async () => {
    vi.mocked(memoryApi.list).mockResolvedValueOnce([{ id: 1, kind: "fact", content: "사용자의 동생 이름은 김하린이다", created_at: "", use_count: 0 }]);
    among.mockResolvedValueOnce("program");
    reading();
    make.mockResolvedValueOnce({ ok: true, title: "물결 그림판", program: PROG });
    completion.mockResolvedValueOnce(report({ learned: [], diary: "공부했어.", gift_title: "물결 그림판", gift_body: "만들어 봤어." }));
    const r = await startWalkBrain({ places: [], here: null }).result;
    expect(topic).not.toHaveBeenCalled(); // 보통 산책 주제·첫마디 주제(next)는 안 쓴다
    expect((among.mock.calls[0] as unknown[])[1]).toEqual(expect.arrayContaining([expect.objectContaining({ key: "program", label: "만든 프로그램" })]));
    expect(((among.mock.calls[0] as unknown[])[2] as string[]).join("\n")).not.toContain("이번에 알아본 것"); // 출발 때라 조사 전
    const [task, , tools, opts] = subagent.mock.calls[0] as [string, unknown, string[], { maxReads: number }];
    expect(task).toBe("공부 과제: 물결");
    expect(tools).toEqual(["web.search", "web.scrape"]);
    expect(opts.maxReads).toBe(4);
    expect(make.mock.calls[0][0]).toEqual({ topic: "물결", notes: "노트 https://p.test/a", read: [{ url: "https://p.test/a", title: "A" }], made: [] });
    expect(r.gift).toMatchObject({ kind: "program", title: "물결 그림판", body: "만들어 봤어.", url: "https://p.test/a" });
    expect(r.content).toContain("**선물: [물결 그림판](https://p.test/a)**\n만들어 봤어.\n([실험 탭에 넣어 뒀어](#program))");
    const sent = JSON.stringify(completion.mock.calls[0][0]);
    expect(sent).toContain("가져온 선물: 만든 프로그램");
    expect(sent).toContain("만든 프로그램: 물결 그림판");
    expect(sent).toContain("노트 https://p.test/a"); // 일지의 '알아본 것'
    const { useNekoGifts } = await import("../../neko/gifts");
    const g = useNekoGifts.getState().gifts.find((x) => x.program);
    expect(g).toMatchObject({ title: "물결 그림판", body: "만들어 봤어.", program: PROG });
    expect(r.program).toEqual({ id: g!.id });
    // 하루 하나 상한은 없앴다(사용자 2026-12-08) — 날짜를 적지 않는다
    const h = await history();
    expect(h.programOn).toBeUndefined();
    expect(h.recent).toEqual(["program"]);
  });

  it("확인에서 실패하면 읽은 첫 출처를 읽을거리로 준다(하루 상한은 안 쓴다)", async () => {
    among.mockResolvedValueOnce("program");
    reading();
    make.mockResolvedValueOnce({ ok: false, why: "확인 실패 멈춤" });
    completion.mockResolvedValueOnce(report({ learned: [], diary: "d", gift_title: "물결 글", gift_body: "읽어 봐" }));
    const r = await startWalkBrain({ places: [], here: null }).result;
    expect(r.gift).toMatchObject({ kind: "link", url: "https://p.test/a" });
    expect(r.program).toBeUndefined();
    expect(JSON.stringify(completion.mock.calls[0][0])).toContain("읽을거리: A — https://p.test/a");
    const h = await history();
    expect(h.programOn).toBeUndefined();
    expect(h.recent).toEqual(["link"]);
  });

  it("서둘러 돌아오면(만드는 중) 기다리지 않는다 — 주운 것을 대신 가져오고, 기록은 안 쓴다(다음에 다시 기회)", async () => {
    among.mockResolvedValueOnce("program");
    reading();
    let started!: () => void;
    const begun = new Promise<void>((r) => { started = r; });
    make.mockImplementationOnce((_s: unknown, signal: AbortSignal) => { started(); return new Promise((res) => signal.addEventListener("abort", () => res({ ok: false, why: "끊김" }))); });
    const brain = startWalkBrain({ places: [], here: null });
    await begun;
    brain.abort();
    const r = await brain.result;
    expect(r.gift).toMatchObject({ kind: "trinket", body: POCKET_BODY });
    expect(JSON.stringify(completion.mock.calls)).not.toContain("walk_report"); // 보고는 기다리지 않는다(대신 가져간 것을 그리기만)
    expect(await history()).toBeNull();
  });

  it("프로그램을 줄 수 있어도 다른 것을 고르면 보통 산책 — 조사 뒤 다시 고르지 않는다. 읽을거리를 골랐는데 URL 이 없으면 주운 것(다시 묻지 않는다)", async () => {
    among.mockResolvedValueOnce("trinket");
    topic.mockResolvedValueOnce("비 오는 날");
    subagent.mockResolvedValueOnce("");
    completion.mockResolvedValueOnce(report({ learned: [], diary: "d", gift_title: "돌", gift_body: "b" }));
    completion.mockResolvedValue({ text: "", reasoning: "", toolCalls: [] }); // 그림(실패해도 된다)
    let r = await startWalkBrain({ places: [], here: null }).result;
    expect(among).toHaveBeenCalledTimes(1);
    expect(subagent.mock.calls[0][2]).toEqual(["web.search"]);
    expect(r.gift?.kind).toBe("trinket");
    completion.mockReset();
    among.mockReset();
    among.mockResolvedValueOnce("link");
    subagent.mockResolvedValueOnce("URL 없는 조사");
    completion.mockResolvedValueOnce(report({ learned: [], diary: "d", gift_title: "돌", gift_body: "b" }));
    completion.mockResolvedValue({ text: "", reasoning: "", toolCalls: [] });
    r = await startWalkBrain({ places: [], here: null }).result;
    expect(among).toHaveBeenCalledTimes(1);
    expect(r.gift?.kind).toBe("trinket");
  });

  it("줄 수 있는 조건: 맥·큰 모델·30개 아래·워커와 OffscreenCanvas(하루 상한은 없다)", () => {
    expect(programReady(0)).toBe(true);
    expect(programReady(29)).toBe(true);
    expect(programReady(30)).toBe(false);
    claude.on = false;
    expect(programReady(0)).toBe(false);
    claude.on = true;
    vi.stubGlobal("OffscreenCanvas", undefined);
    expect(programReady(0)).toBe(false);
  });
});

describe("산책은 늘 무언가를 가져온다(사용자 2026-12-10)", () => {
  it("대신 가져갈 주운 것: 이 철 것부터, 예전 것과 안 겹치는 첫 것 — 다 겹치면 그래도 하나", () => {
    const first = () => 0; // 섞지 않은 차례
    expect(pickPocket([], 11, first)).toBe("빨간 열매"); // 12월 = 겨울
    expect(pickPocket([], 3, first)).toBe("벚꽃 꽃잎"); // 4월 = 봄
    expect(pickPocket([], 6, first)).toBe("매미 허물");
    expect(pickPocket([], 9, first)).toBe("솔방울");
    // 겹치면 다음 것, 철 것이 다 겹치면 언제나 있는 것으로
    expect(pickPocket(["빨간 열매"], 0, first)).toBe("털실 조각");
    expect(pickPocket(["빨간 열매", "털실 조각", "눈사람 단추", "작은 방울"], 0, first)).toBe("반짝이는 병뚜껑");
    const all = ["빨간 열매", "털실 조각", "눈사람 단추", "작은 방울", "반짝이는 병뚜껑", "매끈한 조약돌", "작은 깃털", "유리구슬", "리본 끈", "동전 한 닢"];
    expect(pickPocket(all, 0, first)).toBe("빨간 열매");
  });

  // 대신 가져갈 주운 것 이름은 네코가 고른다(사용자 2026-12-10) — 짧은 호출 한 번. 안 되면 그때만 목록(POCKET)
  const POCKET_NAMES = ["벚꽃 꽃잎", "민들레 홀씨", "네잎클로버", "개나리 가지", "매미 허물", "강아지풀", "소라 껍데기", "나팔꽃 씨앗", "솔방울", "빨간 단풍잎", "밤 한 톨", "억새 이삭",
    "빨간 열매", "털실 조각", "눈사람 단추", "작은 방울", "반짝이는 병뚜껑", "매끈한 조약돌", "작은 깃털", "유리구슬", "리본 끈", "동전 한 닢"];
  const picks = (params: Record<string, unknown> | null) => completion.mockImplementation(async (_m: unknown, o?: { tools?: { function: { name: string } }[] }) =>
    o?.tools?.[0]?.function.name === "pocket_pick" && params ? { text: "", reasoning: "", toolCalls: [{ id: "p", name: "pocket_pick", params }] } : { text: "", reasoning: "", toolCalls: [] });
  const pocketCall = () => completion.mock.calls.find((c) => (c[1] as { tools?: { function: { name: string } }[] })?.tools?.[0]?.function.name === "pocket_pick");
  const hurried = async (places: Parameters<typeof startWalkBrain>[0]["places"] = []) => {
    subagent.mockImplementation(() => new Promise(() => {})); // 조사 중에 사용자가 말을 걸었다
    const brain = startWalkBrain({ places, here: null });
    brain.abort();
    return brain.result;
  };
  afterEach(() => subagent.mockReset());

  it("서둘러 돌아와도 네코가 고른 이름과 한 줄을 가져온다 — 재료는 지나온 곳·오늘·예전 이름만(예시 물건 없이), 이름은 기록에 남고 그려서 선물함에", async () => {
    const { settingsApi } = await import("../../api/tauri");
    vi.mocked(settingsApi.set).mockClear();
    useNekoGifts.setState({ gifts: [{ id: "old", at: "2026-11-30T00:00:00Z", title: "초코 도넛", body: "", shape: null } as never], loaded: true });
    picks({ gift_title: "녹슨 열쇠고리", gift_body: "공원 벤치 밑에 떨어져 있었어.\n둘째 줄" });
    const r = await hurried([{ name: "은행나무 길", category: "MKPOICategoryPark", lat: 0, lon: 0 }]);
    expect(r.gift).toMatchObject({ kind: "trinket", title: "녹슨 열쇠고리", body: "공원 벤치 밑에 떨어져 있었어." });
    expect(r.content).toBe("산책 다녀왔어.\n\n**선물: 녹슨 열쇠고리**\n공원 벤치 밑에 떨어져 있었어.");
    const [msgs, params, , signal] = pocketCall()!;
    const sent = JSON.stringify(msgs);
    expect(sent).toContain("지나온 곳:\\n은행나무 길 (Park)");
    expect(sent).toContain(`오늘: ${new Date().toLocaleDateString("en-CA", { timeZone: timeZone() })}`);
    expect(sent).toContain("예전에 가져온 것(겹치지 않게):\\n초코 도넛");
    expect(POCKET_NAMES.filter((n) => sent.includes(n))).toEqual([]); // 목록 이름을 보기로 주지 않는다
    expect(params).toMatchObject({ thinking: false, timeoutMs: POCKET_WAIT_MS });
    expect(signal).toBeUndefined(); // 끊긴 산책 signal 을 안 넘긴다
    expect(vi.mocked(settingsApi.set).mock.calls.some(([k, v]) => k === "neko_made_titles" && String(v).includes("녹슨 열쇠고리"))).toBe(true);
    await vi.waitFor(() => expect(useNekoGifts.getState().gifts.some((x) => x.title === "녹슨 열쇠고리")).toBe(true));
  });

  it("네코가 예전 것과 겹치는 이름을 내면 목록에서 — 한 줄이 없으면 기본 글", async () => {
    useNekoGifts.setState({ gifts: [{ id: "old", at: "2026-11-30T00:00:00Z", title: "초코 도넛", body: "", shape: null } as never], loaded: true });
    picks({ gift_title: "딸기도넛", gift_body: "달아" });
    let r = await hurried();
    expect(r.gift.body).toBe(POCKET_BODY);
    expect(POCKET_NAMES).toContain(r.gift.title);
    completion.mockReset();
    picks({ gift_title: "솔잎 한 줌", gift_body: "" });
    r = await hurried();
    expect(r.gift).toMatchObject({ title: "솔잎 한 줌", body: POCKET_BODY });
  });

  it("답이 없거나 툴로 안 답했거나 이름이 이상하면 목록에서", async () => {
    for (const bad of [null, { gift_title: "", gift_body: "b" }, { gift_title: "두\n줄", gift_body: "b" }, { gift_title: "가".repeat(31), gift_body: "b" }]) {
      completion.mockReset();
      picks(bad);
      const r = await hurried();
      expect(r.gift.body).toBe(POCKET_BODY);
      expect(POCKET_NAMES).toContain(r.gift.title);
    }
    completion.mockReset();
    completion.mockRejectedValue(new Error("LLM error 529"));
    const r = await hurried();
    expect(POCKET_NAMES).toContain(r.gift.title);
  });

  it(`${POCKET_WAIT_MS / 1000}초 안에 답이 없으면 기다리지 않고 null(목록으로)`, async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      completion.mockImplementation(() => new Promise(() => {}));
      let done: unknown = "기다리는 중";
      const p = choosePocket([], []).then((v) => (done = v));
      await vi.advanceTimersByTimeAsync(POCKET_WAIT_MS - 1);
      expect(done).toBe("기다리는 중");
      await vi.advanceTimersByTimeAsync(1);
      await p;
      expect(done).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("네코가 고른 선물이 안 되는 때만 대신 가져온다", () => {
    const rep = { learned: [], diary: "", gift_title: "t", gift_body: "", gift_url: "", gift_place: "", drawing_prompt: "", next_wonder: "", back: "", wear_slot: null, wear_now: false };
    expect(needsPocket({ kind: "trinket", report: rep })).toBe(false);
    expect(needsPocket({ kind: "trinket" })).toBe(true); // 보고 전에 돌아옴·모델 실패
    expect(needsPocket({ kind: "trinket", report: rep, repeated: true })).toBe(true);
    expect(needsPocket({ kind: "furniture", report: { ...rep, gift_title: "" } })).toBe(true);
    expect(needsPocket({ kind: "furniture", report: rep })).toBe(false);
    expect(needsPocket({ kind: "drawing", report: rep })).toBe(true);
    expect(needsPocket({ kind: "drawing", report: rep, file: "a.png" })).toBe(false);
    expect(needsPocket({ kind: "program" })).toBe(true);
    expect(needsPocket({ kind: "program", program: {} as never })).toBe(false); // 확인을 통과했으면 보고 없이도
    expect(needsPocket({ kind: "link", report: rep })).toBe(false);
    expect(needsPocket({ kind: "wear", report: rep, dressed: null })).toBe(true); // 자리를 안 골랐거나 못 그렸다
    expect(needsPocket({ kind: "wear", report: rep, dressed: { slot: "head", now: false, shape: { v: 1, parts: [] } } })).toBe(false);
  });
});
