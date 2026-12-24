// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentTurn, LoopEvent } from "../types";

/** 네코 프로필 스스로 고치기(agent/neko-persona, 도구 neko.persona). 모델·서버는 가짜다 */
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => ({})) }));
vi.mock("../../api/tauri", () => ({
  execHistoryApi: { save: vi.fn(async () => {}) },
  conversationApi: { save: vi.fn() },
  settingsApi: { get: vi.fn(async () => null), set: vi.fn(async () => {}) },
  secretsApi: { has: vi.fn(async () => false) },
  fsApi: { check: vi.fn() },
}));
vi.mock("../../lib/events", () => ({ appEvents: { emit: vi.fn(), on: vi.fn() }, requestWordchainFirstWord: vi.fn() }));
vi.mock("../file-store", () => ({ getFile: vi.fn(), getStoredFileNames: vi.fn(() => []) }));
const DEFAULT = "기본 프로필 글\n- 기본 규칙";
let turns: AgentTurn[] = [];
vi.mock("../llm-client", () => ({
  DEFAULT_CHAT_SYSTEM_PROMPT: "기본 프로필 글\n- 기본 규칙",
  getModelContextLength: () => 64_000,
  agentContextPrefix: () => "",
  agentTurnStream: async function* () {
    yield { type: "turn" as const, turn: turns.shift() ?? { text: "끝", toolCalls: [] } };
  },
  chatStream: async function* () {
    yield { content: "", done: true };
  },
}));

import { PERSONA_MAX, nekoPersona, planPersonaEdit, similarity } from "./neko-persona";
import { useSettingsStore } from "../../stores/settingsStore";
import { getTool } from "../tool-registry";
import { setAutoApprove } from "../loop/permissions";

const MINE = "장난을 좋아한다\n- 사용자를 집사라고 부른다";

describe("고치기 계산(순수 함수)", () => {
  it("한 줄 더하기·한 줄 고치기. 지우기·여러 줄·없는 줄 고치기는 안 된다", () => {
    expect(planPersonaEdit(MINE, DEFAULT, { line: "말끝에 이모지를 하나 붙인다" })).toEqual({ next: `${MINE}\n말끝에 이모지를 하나 붙인다`, before: null, after: "말끝에 이모지를 하나 붙인다" });
    expect(planPersonaEdit(MINE, DEFAULT, { replace: "- 사용자를 집사라고 부른다", line: "- 사용자를 주인님이라고 부른다" }).next).toBe("장난을 좋아한다\n- 사용자를 주인님이라고 부른다");
    expect(() => planPersonaEdit(MINE, DEFAULT, { replace: "장난을 좋아한다", line: "" })).toThrow("지울 수 없어");
    expect(() => planPersonaEdit(MINE, DEFAULT, { line: "첫 줄\n둘째 줄" })).toThrow("한 줄");
    expect(() => planPersonaEdit(MINE, DEFAULT, { replace: "없는 줄", line: "새 줄" })).toThrow("그대로");
  });

  it("비슷한 줄이 있으면 덧붙이지 않고 그 줄을 고치라고 돌려보낸다", () => {
    expect(similarity("말랑하게 말한다", "말랑말랑하게 말한다")).toBeGreaterThan(0.6);
    expect(() => planPersonaEdit("말랑하게 말한다", DEFAULT, { line: "말랑말랑하게 말한다" })).toThrow('비슷한 줄이 이미 있어: "말랑하게 말한다"');
  });

  it("길이 상한 — 넘으면 못 더한다. 이미 긴 사용자 글도 더 길어지지만 않으면 고친다", () => {
    const long = Array.from({ length: 30 }, (_, i) => `${i}번째 줄 `.repeat(10).trim()).join("\n");
    expect(long.length).toBeGreaterThan(PERSONA_MAX);
    expect(() => planPersonaEdit(long, DEFAULT, { line: "완전히 새로운 습관 하나" })).toThrow("넘어");
    const first = long.split("\n")[0];
    expect(planPersonaEdit(long, DEFAULT, { replace: first, line: "짧게" }).next.length).toBeLessThan(long.length);
  });

  it("기본 프로필(없음·기본 글 그대로)이면 기본 글을 복사하지 않고 새 줄만", () => {
    expect(planPersonaEdit(null, DEFAULT, { line: "말랑하게 말한다" }).next).toBe("말랑하게 말한다");
    expect(planPersonaEdit(`${DEFAULT}\n`, DEFAULT, { line: "말랑하게 말한다" }).next).toBe("말랑하게 말한다");
    expect(() => planPersonaEdit(null, DEFAULT, { replace: "- 기본 규칙", line: "바꾼 규칙" })).toThrow("그대로");
  });
});

describe("혼자 하는 호출에 넣을 프로필(nekoPersona — 산책·생각하기·주제 묶기·속마음 굳히기)", () => {
  it("기본 글이면 빈 글, 기본 글을 고쳐 쓴 프로필이면 감정 태그 줄만 뺀다(감정은 채팅 답만 읽는다)", () => {
    useSettingsStore.setState({ systemPrompt: null });
    expect(nekoPersona()).toBe("");
    useSettingsStore.setState({ systemPrompt: `  ${DEFAULT}\n` });
    expect(nekoPersona()).toBe("");
    useSettingsStore.setState({ systemPrompt: `말랑한 고양이\n- 응답 마지막에 반드시 [[PET_STATE:감정]] 형식으로 고양이 감정을 표시해.\n- 사용자를 집사라고 부른다` });
    expect(nekoPersona()).toBe("말랑한 고양이\n- 사용자를 집사라고 부른다");
    useSettingsStore.setState({ systemPrompt: MINE });
    expect(nekoPersona()).toBe(MINE);
  });
});

describe("도구(루프의 승인 창)", () => {
  let n = 0;
  const call = (params: Record<string, unknown>): AgentTurn => ({ text: "", toolCalls: [{ id: `c${n++}`, name: "neko.persona", params }] });
  async function run(params: Record<string, unknown>, decision: "deny" | "allow_once" | "allow_always") {
    turns = [call(params)];
    const { runAgentLoop } = await import("../agent-loop");
    const events: LoopEvent[] = [];
    for await (const ev of runAgentLoop("앞으로 그렇게 말해", [])) {
      events.push(ev);
      if (ev.type === "confirm_needed") ev.resolve(decision);
    }
    return events;
  }
  const asked = (events: LoopEvent[]) => events.filter((e): e is Extract<LoopEvent, { type: "confirm_needed" }> => e.type === "confirm_needed");

  beforeEach(() => { useSettingsStore.getState().setSystemPrompt(MINE); setAutoApprove(false); });

  it("늘 승인 창에 바뀌는 부분을 보이고, 거절하면 아무것도 안 바뀐다", async () => {
    const ev = await run({ replace: "- 사용자를 집사라고 부른다", line: "- 사용자를 주인님이라고 부른다" }, "deny");
    expect(asked(ev)).toHaveLength(1);
    expect(asked(ev)[0]).toMatchObject({ isDangerous: true, language: "프로필 고치기" });
    expect(asked(ev)[0].code).toContain("- - 사용자를 집사라고 부른다\n+ - 사용자를 주인님이라고 부른다");
    expect(useSettingsStore.getState().systemPrompt).toBe(MINE);
  });

  it("허락하면 설정의 네코 프로필에 그대로 적힌다. 오토모드·'항상'이어도 다음에 또 묻는다", async () => {
    setAutoApprove(true);
    const ev = await run({ line: "말끝에 이모지를 하나 붙인다" }, "allow_always");
    expect(asked(ev)).toHaveLength(1);
    expect(useSettingsStore.getState().systemPrompt).toBe(`${MINE}\n말끝에 이모지를 하나 붙인다`);
    expect(asked(await run({ line: "아침엔 하품을 한다" }, "deny"))).toHaveLength(1);
    setAutoApprove(false);
  });

  it("안 되는 고치기는 묻지도 않고 오류로 돌려준다. 승인 표시 없이 직접 부르면 안 바꾼다", async () => {
    const ev = await run({ line: "장난을 좋아한다" }, "allow_once");
    expect(asked(ev)).toHaveLength(0);
    expect(ev.some((e) => e.type === "step_error" && e.step.summary.includes("비슷한 줄"))).toBe(true);
    await expect(getTool("neko.persona").execute({ line: "새 줄" })).rejects.toThrow("확인");
    expect(useSettingsStore.getState().systemPrompt).toBe(MINE);
  });
});
