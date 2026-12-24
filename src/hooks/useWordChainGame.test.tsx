// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderHook } from "@testing-library/react";

/**
 * 게임 흐름 테스트. 두음법칙 자체는 lib/hangul 이 덮고, 여기서는 그 규칙이 실제
 * 게임에서 어떻게 쓰이는지(턴 전환, 되돌리기, 승패)를 본다.
 *
 * 고양이가 낼 단어는 시나리오마다 정해준다 — 모델을 부르지 않는다.
 */
const catReply = vi.fn();
vi.mock("../agent/games/word-chain", () => ({
  wordChainReply: (...args: unknown[]) => catReply(...args),
}));

import { useWordChainGame } from "./useWordChainGame";

const setup = () => renderHook(() => useWordChainGame(vi.fn()));

beforeEach(() => catReply.mockReset());

describe("끝말잇기 흐름", () => {
  it("두음법칙으로 이어받은 단어를 받아준다 — 예전엔 거부했다", async () => {
    catReply.mockResolvedValueOnce("안녕").mockResolvedValueOnce("어부");
    const { result } = setup();
    await act(async () => { await result.current.startGame(); });

    let outcome;
    await act(async () => { outcome = await result.current.submitWord("영어"); });

    expect(outcome).toMatchObject({ type: "cat_word", catWord: "어부" });
    expect(result.current.usedWords).toEqual(["안녕", "영어", "어부"]);
    expect(result.current.lastChar).toBe("부");
    expect(result.current.phase).toBe("user_turn");
  });

  it("ㄹ 이 ㄴ 으로 바뀌는 것도 받아준다 (라→나)", async () => {
    catReply.mockResolvedValueOnce("신라").mockResolvedValueOnce("비누");
    const { result } = setup();
    await act(async () => { await result.current.startGame(); });

    let outcome;
    await act(async () => { outcome = await result.current.submitWord("나비"); });
    expect(outcome).toMatchObject({ type: "cat_word" });
  });

  it("두음법칙이 아닌 변환은 거부하고, 안내는 실제 정답을 가리킨다", async () => {
    catReply.mockResolvedValueOnce("가루");
    const { result } = setup();
    await act(async () => { await result.current.startGame(); });

    let outcome!: { type: string; error?: string };
    await act(async () => {
      outcome = (await result.current.submitWord("우유")) as typeof outcome;
    });

    expect(outcome.type).toBe("invalid_start");
    expect(outcome.error).toContain("누"); // 루→누 가 맞는 변환
    expect(outcome.error).not.toContain("우유");
  });

  it("안내한 글자로 내면 반드시 통과한다", async () => {
    // 예전에는 "나도 가능" 이라 해놓고 "나비" 를 거부했다.
    catReply.mockResolvedValueOnce("신라");
    const { result } = setup();
    await act(async () => { await result.current.startGame(); });

    let rejected!: { error?: string };
    await act(async () => {
      rejected = (await result.current.submitWord("가방")) as typeof rejected;
    });
    const suggested = rejected.error!.match(/두음법칙: "(.)"/)![1];

    catReply.mockResolvedValueOnce("비누");
    let outcome;
    await act(async () => { outcome = await result.current.submitWord(suggested + "비"); });
    expect(outcome).toMatchObject({ type: "cat_word" });
  });

  it("이미 나온 단어는 거부한다", async () => {
    // 중복 검사에 닿으려면 이어받기 조건은 통과해야 한다 — 나비 → 비누 → 누나 →
    // 다시 나비. 시작 글자는 맞지만 이미 쓴 단어다.
    catReply.mockResolvedValueOnce("나비").mockResolvedValueOnce("누나");
    const { result } = setup();
    await act(async () => { await result.current.startGame(); });
    await act(async () => { await result.current.submitWord("비누"); });

    let outcome;
    await act(async () => { outcome = await result.current.submitWord("나비"); });
    expect(outcome).toMatchObject({ type: "duplicate" });
  });

  it("고양이가 못 이으면 진다", async () => {
    catReply.mockResolvedValueOnce("안녕").mockResolvedValueOnce("");
    const { result } = setup();
    await act(async () => { await result.current.startGame(); });

    let outcome;
    await act(async () => { outcome = await result.current.submitWord("영어"); });

    expect(outcome).toMatchObject({ type: "cat_failed", neededChar: "어" });
    expect(result.current.phase).toBe("done");
  });

  it("reset 하면 처음 상태로 돌아간다", async () => {
    catReply.mockResolvedValueOnce("안녕");
    const { result } = setup();
    await act(async () => { await result.current.startGame(); });
    act(() => result.current.reset());

    expect(result.current.phase).toBe("idle");
    expect(result.current.usedWords).toEqual([]);
    expect(result.current.lastChar).toBe("");
    expect(result.current.turnCount).toBe(0);
  });

  it("한 글자 단어는 훅이 직접 거부한다", async () => {
    // 예전에는 UI 정규식만 막았다. 훅을 직접 부르는 경로에는 규칙이 없었다.
    catReply.mockResolvedValueOnce("안녕");
    const { result } = setup();
    await act(async () => { await result.current.startGame(); });

    let outcome!: { type: string; error?: string };
    await act(async () => {
      outcome = (await result.current.submitWord("영")) as typeof outcome;
    });

    expect(outcome.type).toBe("invalid_word");
    expect(outcome.error).toContain("두 글자");
    expect(result.current.usedWords).toEqual(["안녕"]);
  });

  it("한글이 아닌 입력도 훅이 거부한다", async () => {
    catReply.mockResolvedValueOnce("안녕");
    const { result } = setup();
    await act(async () => { await result.current.startGame(); });

    let outcome!: { type: string; error?: string };
    await act(async () => {
      outcome = (await result.current.submitWord("hello")) as typeof outcome;
    });

    expect(outcome.type).toBe("invalid_word");
    expect(outcome.error).toContain("한글");
  });
});

describe("산책 선물 첫 낱말로 이어 하기(continueFrom, 0.1.32)", () => {
  it("선물 낱말을 네코 첫 수로 놓고, 같은 차례에 사용자 답을 그 낱말 기준으로 판정한다 — 모델은 첫 낱말을 안 떠올린다", async () => {
    catReply.mockResolvedValueOnce("자두");
    const { result } = setup();
    let outcome;
    await act(async () => { outcome = await result.current.submitWord("과자", result.current.continueFrom("사과")); });
    expect(outcome).toMatchObject({ type: "cat_word", catWord: "자두" });
    expect(catReply).toHaveBeenCalledTimes(1);
    expect(catReply).toHaveBeenCalledWith("자", ["사과", "과자"]);
    expect(result.current.usedWords).toEqual(["사과", "과자", "자두"]);
    expect(result.current.phase).toBe("user_turn");
  });
  it("이어지지 않는 답은 그 낱말 기준으로 틀렸다고 한다", async () => {
    const { result } = setup();
    let outcome;
    await act(async () => { outcome = await result.current.submitWord("바다", result.current.continueFrom("사과")); });
    expect(outcome).toMatchObject({ type: "invalid_start" });
    expect(result.current.lastChar).toBe("과");
  });
});

