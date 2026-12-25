// @vitest-environment jsdom
// 도구 표가 settingsStore(→ localStorage)를 불러온다
import { afterEach, describe, expect, it, vi } from "vitest";
import { dayWithRel, nowInZone, setTimeZone } from "../lib/time";
import { getTool } from "./tool-registry";
import { DEFAULT_CHAT_SYSTEM_PROMPT, __promptsForTest, agentContextPrefix, agentStepStream } from "./llm-client";
import { __resetFeeling, stepFeeling } from "../neko/feeling";
import { noteSaid, SAID_MS } from "../neko/said";
import { useNekoNeeds } from "../neko/director/needsStore";

/** 날짜·시각 도구(0.1.32)와 요청 머리말의 지금 시각·기분(2026-12-02, 0.1.32 의 '메시지마다 시각을 붙이지 않음'을 거뒀다) */
const AT = new Date("2026-11-24T05:30:00Z"); // 서울 14:30(화), 뉴욕 00:30(화)

afterEach(() => { setTimeZone(undefined); __resetFeeling(); noteSaid(""); vi.unstubAllGlobals(); });

describe("time.now", () => {
  it("날씨 위치의 시간대로 날짜·요일·시각과 시간대 이름을 돌려준다", () => {
    setTimeZone("Asia/Seoul");
    expect(nowInZone(AT)).toEqual({ date: "2026-11-24", weekday: "화", time: "14:30", zone: "Asia/Seoul" });
    setTimeZone("America/Los_Angeles");
    expect(nowInZone(AT)).toEqual({ date: "2026-11-23", weekday: "월", time: "21:30", zone: "America/Los_Angeles" });
  });
  it("도구 결과는 한 줄(특별한 날이면 '오늘: …' 한 줄 더)", async () => {
    setTimeZone("Asia/Seoul");
    const t = getTool("time.now");
    const out = t.summarize(await t.execute({}));
    expect(out).toMatch(/^\d{4}-\d{2}-\d{2}\([일월화수목금토]\) \d{2}:\d{2}, 시간대 Asia\/Seoul(\n오늘: .+)?$/);
  });
  it("일정·할 일 결과의 날짜엔 요일과 오늘 기준 말이 붙는다(날짜를 잘못 셌으면 바로 보이게)", () => {
    setTimeZone("Asia/Seoul");
    expect(dayWithRel("2026-11-24", AT)).toBe("2026-11-24(화), 오늘");
    expect(dayWithRel("2026-11-25T14:00:00", AT)).toBe("2026-11-25(수) 14:00, 내일");
    expect(dayWithRel("2026-11-30", AT)).toBe("2026-11-30(월), 6일 뒤");
    expect(dayWithRel("2024-11-25", AT)).toBe("2024-11-25(월), 729일 전");
    expect(dayWithRel("다음 주", AT)).toBe("다음 주");
  });
});

describe("요청 머리말: 지금 시각·특별한 날·기분(재료 한 줄씩, 지시 없이)", () => {
  const calm = { hunger: 50, play: 50, energy: 60, affection: 50, confidence: 50, aloneMs: 0, sulk: false, playedAgoMs: Infinity };
  it("지금 시각 한 줄. 기분이 평소(calm)면 기분 줄은 없다", () => {
    setTimeZone("Asia/Seoul");
    stepFeeling(calm);
    expect(agentContextPrefix("안녕", "", AT)).toBe("[지금] 2026-11-24(화) 14:30\n\n");
    expect(agentContextPrefix("안녕", "- [fact] 고양이를 키운다", AT)).toBe("[지금] 2026-11-24(화) 14:30\n\n[예전에 기억해둔 것 — 참고만 해]\n- [fact] 고양이를 키운다\n\n");
  });
  it("제 생일을 알면 태어난 날과 Day 수가 한 줄 붙는다(언제 물어도 답하게)", () => {
    setTimeZone("Asia/Seoul");
    stepFeeling(calm);
    useNekoNeeds.setState({ born: "2026-03-30" });
    try { expect(agentContextPrefix("안녕", "", AT)).toBe("[지금] 2026-11-24(화) 14:30\n네가 태어난 날: 2026-03-30(월), 오늘은 Day 240\n\n"); } finally { useNekoNeeds.setState({ born: null }); }
  });
  it("평소가 아니면 기분 줄, 특별한 날이면 '오늘: …' 줄", () => {
    setTimeZone("Asia/Seoul");
    stepFeeling({ ...calm, play: 10 });
    expect(agentContextPrefix("안녕", "", new Date("2026-12-25T02:00:00Z"))).toBe("[지금] 2026-12-25(금) 11:00\n오늘: 크리스마스(공휴일)\n지금 네 기분: 외로움·심심함\n\n");
  });
  it("방금 말풍선으로 먼저 건넨 첫마디는 30분 동안 한 줄(첫마디는 채팅 기록에 없다)", () => {
    setTimeZone("Asia/Seoul");
    noteSaid("털이 엉망이라 세수부터 할게", AT.getTime());
    expect(agentContextPrefix("응?", "", new Date(AT.getTime() + 60_000))).toBe("[지금] 2026-11-24(화) 14:31\n[네가 먼저 건넨 말 14:30] 털이 엉망이라 세수부터 할게\n\n");
    expect(agentContextPrefix("응?", "", new Date(AT.getTime() + SAID_MS))).not.toContain("먼저 건넨 말");
  });
  it("로컬 모델: 이번 호출의 마지막 질문 사본에만 붙고, 지난 질문엔 안 쌓인다", async () => {
    setTimeZone("Asia/Seoul");
    let body: { messages: { role: string; content: string }[] } | undefined;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init: RequestInit) => {
      body = JSON.parse(String(init.body));
      const enc = new TextEncoder();
      return new Response(new ReadableStream({ start(c) {
        c.enqueue(enc.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: '{"tool":"none","finalAnswer":"응"}' }, finish_reason: null }] })}\n\n`));
        c.enqueue(enc.encode("data: [DONE]\n\n"));
        c.close();
      } }), { status: 200 });
    }));
    const history = [{ role: "user" as const, content: "어제 질문" }, { role: "assistant" as const, content: "어제 답" }, { role: "user" as const, content: "지금 질문" }];
    for await (const _ of agentStepStream(history, "지금 질문")) { /* drain */ }
    const users = body!.messages.filter((m) => m.role === "user").map((m) => m.content);
    expect(users[0]).toBe("어제 질문");
    expect(users[users.length - 1]).toMatch(/^\[지금\] \d{4}-\d{2}-\d{2}\([일월화수목금토]\) \d{2}:\d{2}(\n오늘: .+)?\n\n지금 질문$/);
    expect(history[2].content).toBe("지금 질문"); // 넘긴 기록은 그대로
  });
  it("규칙은 한 줄씩: 에이전트(로컬·Claude 공통 말투 규칙)와 채팅 프롬프트", () => {
    for (const native of [true, false]) {
      const sys = __promptsForTest.system(native);
      expect(sys.match(/time\.now 로 확인해\. 확인 못 하면 모른다고 해/g)).toHaveLength(1);
      expect(sys).not.toMatch(/현재 날짜\/시각/);
    }
    expect(DEFAULT_CHAT_SYSTEM_PROMPT.match(/time\.now 로 확인해/g)).toHaveLength(1);
  });
});
