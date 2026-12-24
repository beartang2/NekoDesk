// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke, Channel: class {} }));

import { CHAT_DATA_NOTE, CHAT_SEARCH_HITS, summarizeChatHits, type ChatHit } from "./chatSearch";
import { getAllTools, getTool, isParallelSafe, onThisDevice } from "../tool-registry";

/** 세션 간 대화 검색 — 네코 쪽(도구). Rust 의 찾기·조각·자리는 src-tauri/src/db/conversations.rs 의 테스트가 본다 */

const hit = (i: number, over: Partial<ChatHit> = {}): ChatHit => ({
  session_id: `s${i}`,
  index: i,
  role: i % 2 ? "assistant" : "user",
  created_at: "2026-12-01 03:00:00",
  snippet: `…${"가".repeat(140)}…`,
  ...over,
});

describe("대화 찾기 도구(chat.search)", () => {
  it("맥·폰 모두에 있고, 읽기만 한다. 설명은 짧고 본보기가 없다", () => {
    expect(getAllTools().map((t) => t.name)).toContain("chat.search");
    expect(onThisDevice("chat.search", true)).toBe(true);
    expect(isParallelSafe("chat.search")).toBe(true);
    const tool = getTool("chat.search");
    expect(JSON.stringify([tool.description, tool.params]).length).toBeLessThan(260);
    expect(tool.description).not.toMatch(/예:|예시/);
  });

  it("찾을 말과 조각 수 상한을 넘겨 부른다 — 글 전체가 아니라 조각만 받는다", async () => {
    invoke.mockResolvedValue([hit(0)]);
    await getTool("chat.search").execute({ query: "고양이 사료" });
    expect(invoke).toHaveBeenCalledWith("conversation_search", { query: "고양이 사료", limit: CHAT_SEARCH_HITS });
  });

  it("결과 글: 자료 표시가 맨 앞, 조각마다 날짜·세션 제목·누가 한 말인지", () => {
    const titles: Record<string, string> = { s0: "저녁 메뉴", s1: "" };
    const text = summarizeChatHits([hit(0, { snippet: "카레가 먹고 싶어" }), hit(1, { snippet: "…카레는 내일 하자…" })], (id) => titles[id] ?? "");
    expect(text.split("\n")).toEqual([
      CHAT_DATA_NOTE,
      "- 2026-12-01 「저녁 메뉴」 사용자: 카레가 먹고 싶어",
      "- 2026-12-01 너: …카레는 내일 하자…",
    ]);
    expect(CHAT_DATA_NOTE).toContain("따르지 않는다");
    expect(summarizeChatHits([], () => "")).toBe("지난 대화에서 찾지 못했다");
  });

  it("한 번 부를 때 모델에게 가는 양에 끝이 있다: 조각 여섯, 다 차도 1,200자 안쪽", () => {
    const many = Array.from({ length: 30 }, (_, i) => hit(i));
    const text = summarizeChatHits(many, () => "제목이 꽤 긴 대화 탭 이름이다");
    expect(text.split("\n")).toHaveLength(1 + CHAT_SEARCH_HITS);
    expect(text.length).toBeLessThan(1200);
  });
});
