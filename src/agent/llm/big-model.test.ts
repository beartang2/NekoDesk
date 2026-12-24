// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

/** 큰 모델 자동 판별(사용자 결정 2026-12-23): 서버가 알려 준 파라미터 수로만. 서버는 가짜 — 모델을 부르지 않는다 */
const srv = vi.hoisted(() => ({ meta: undefined as unknown, props: {} as Record<string, unknown> | null, answer: {} as unknown, sent: [] as Record<string, unknown>[], during: null as (() => void) | null }));
const claudeJson = vi.hoisted(() => vi.fn(async (..._a: unknown[]) => ({ from: "claude" })));
vi.mock("./llm-transport", () => ({
  llmFetch: async (path: string, init?: RequestInit) => {
    if (path === "/v1/models") { srv.during?.(); return new Response(JSON.stringify({ data: [{ id: "big-looking-70b", ...(srv.meta === undefined ? {} : { meta: srv.meta }) }] })); }
    if (path === "/props") return srv.props ? new Response(JSON.stringify(srv.props)) : new Response("", { status: 404 });
    srv.sent.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
    return new Response(JSON.stringify({ choices: [{ message: srv.answer }] }));
  },
  claudeJson,
  claudeCompact: async () => null,
}));

import { askJson } from "./ask-json";
import { __promptsForTest, agentMaxTokens, fetchCompletionMessage, fetchLoadedModel } from "../llm-client";
import { noteImagesRefused } from "../../lib/image/imageBlock";
import { BIG_MODEL_PARAMS, canSeeImages, isBigModel, useSettingsStore } from "../../stores/settingsStore";

const OUT = "https://llm.example.com/v1";
const judge = async (meta: unknown, props: Record<string, unknown> | null = {}) => { srv.meta = meta; srv.props = props; await fetchLoadedModel(); return isBigModel(); };

beforeEach(() => {
  localStorage.clear();
  Object.assign(srv, { meta: undefined, props: {}, answer: {}, sent: [], during: null });
  claudeJson.mockClear();
  useSettingsStore.setState({ llmUrl: OUT, modelParams: null });
});

describe("큰 모델인가", () => {
  it("4B 는 작고 27B·35B 는 크다. 기준은 20B 이상", async () => {
    expect(await judge({ n_params: 4.0e9 })).toBe(false);
    expect(await judge({ n_params: 27e9 })).toBe(true);
    expect(await judge({ n_params: 35e9 })).toBe(true);
    expect(await judge({ n_params: BIG_MODEL_PARAMS })).toBe(true);
    expect(await judge({ n_params: BIG_MODEL_PARAMS - 1 })).toBe(false);
  });

  it("목록에 없으면 /props 의 total_params 로. 둘 다 없거나 이상한 값이면 작은 모델 — 이름으로 짐작하지 않는다", async () => {
    expect(await judge(undefined, { total_params: 35e9 })).toBe(true);
    expect(await judge({ n_params: 4e9 }, { total_params: 35e9 })).toBe(false); // 목록이 먼저
    expect(await judge(undefined)).toBe(false);
    expect(await judge(null, null)).toBe(false);
    expect(await judge({ n_params: "35e9" })).toBe(false);
  });

  it("주소를 바꾸면 새 서버가 알려 줄 때까지 작은 모델. 묻는 사이 바뀌었으면 그 답은 버린다. Claude 는 늘 크다", async () => {
    expect(await judge({ n_params: 35e9 })).toBe(true);
    useSettingsStore.getState().setLlmUrl(OUT);
    expect(isBigModel()).toBe(true); // 같은 주소면 그대로
    useSettingsStore.getState().setLlmUrl("https://other.example.com");
    expect(isBigModel()).toBe(false);
    srv.during = () => useSettingsStore.getState().setLlmUrl("https://third.example.com");
    expect(await judge({ n_params: 35e9 })).toBe(false);
    useSettingsStore.setState({ llmUrl: "claude://claude-haiku-5-5", modelParams: null });
    expect(isBigModel()).toBe(true);
  });

  it("그림: 큰 모델이고 서버가 그림을 본다고 알려 줬을 때만. 거절당했으면 안 보여 준다", async () => {
    const vision = { modalities: { vision: true } };
    await judge({ n_params: 35e9 });
    expect(canSeeImages()).toBe(false); // 안 알려 줬다
    await judge({ n_params: 4e9 }, vision);
    expect(canSeeImages()).toBe(false);
    await judge({ n_params: 35e9 }, vision);
    expect(canSeeImages()).toBe(true);
    noteImagesRefused(OUT);
    expect(canSeeImages()).toBe(false);
  });
});

it("규칙: 큰 로컬 모델도 작은 모델과 같은 규칙을 받는다. 원칙 규칙은 Claude 만", () => {
  const small = __promptsForTest.system(true);
  useSettingsStore.setState({ modelParams: 35e9 });
  const rules = (p: string) => p.slice(p.lastIndexOf("규칙:"));
  expect(rules(__promptsForTest.system(true))).toBe(rules(small));
  useSettingsStore.setState({ llmUrl: "claude://claude-haiku-5-5", modelParams: null });
  expect(__promptsForTest.system(true)).toContain("일하는 방식:");
  expect(small).not.toContain("일하는 방식:");
});

it("채팅의 응답 한도: 큰 로컬 모델은 서버의 컨텍스트 크기, 작은 모델·Claude 는 설정값. 저장된 설정은 그대로", async () => {
  const saved = useSettingsStore.getState().genParams;
  await judge({ n_params: 35e9 }, { default_generation_settings: { n_ctx: 131_072 } });
  expect(agentMaxTokens()).toBe(131_072);
  await judge({ n_params: 27e9 }, { default_generation_settings: { n_ctx: 32_768 } });
  expect(agentMaxTokens()).toBe(32_768);
  await judge({ n_params: 4e9 }, { default_generation_settings: { n_ctx: 32_768 } });
  expect(agentMaxTokens()).toBe(saved.max_tokens_agent);
  useSettingsStore.setState({ llmUrl: "claude://claude-haiku-5-5", modelParams: null });
  expect(agentMaxTokens()).toBe(saved.max_tokens_agent);
  expect(useSettingsStore.getState().genParams).toEqual(saved);
});

it("혼자 하는 호출의 한도: 큰 로컬 모델이 생각할 때만 16384 까지 올린다", async () => {
  srv.answer = { content: "답" };
  const limit = async (params: object) => { await fetchCompletionMessage([{ role: "user", content: "글" }], params); return srv.sent[srv.sent.length - 1].max_tokens; };
  await judge({ n_params: 35e9 }, { default_generation_settings: { n_ctx: 131_072 } });
  expect(await limit({})).toBe(16_384);
  expect(await limit({ max_tokens: 6000 })).toBe(16_384);
  expect(await limit({ max_tokens: 24_000 })).toBe(24_000);
  expect(await limit({ max_tokens: 60, thinking: false })).toBe(60);
  expect(await limit({ max_tokens: 8, grammar: "root ::= \"a\"" })).toBe(8);
  useSettingsStore.setState({ modelParams: 4e9 });
  expect(await limit({ max_tokens: 6000 })).toBe(6000);
  useSettingsStore.setState({ llmUrl: "claude://claude-haiku-5-5", modelParams: null });
  expect(await limit({ max_tokens: 6000 })).toBe(6000);
});

describe("askJson(지식 노트의 하위 요청)", () => {
  const schema = { type: "object", properties: { a: { type: "string" } }, required: ["a"] };
  it("로컬: 같은 스키마를 인자로 받는 툴 한 번. 안 부르고 답하면 null", async () => {
    srv.answer = { tool_calls: [{ id: "1", type: "function", function: { name: "answer", arguments: '{"a":"b"}' } }] };
    expect(await askJson("시스템", "글", schema)).toEqual({ a: "b" });
    expect(srv.sent).toHaveLength(1);
    expect((srv.sent[0].tools as { function: { parameters: unknown } }[])[0].function.parameters).toEqual(schema);
    srv.answer = { content: "글로 답함" };
    expect(await askJson("시스템", "글", schema)).toBeNull();
    expect(claudeJson).not.toHaveBeenCalled();
  });
  it("Claude: 지금까지의 구조 답 그대로", async () => {
    useSettingsStore.setState({ llmUrl: "claude://claude-sonnet-5-5" });
    expect(await askJson("시스템", "글", schema)).toEqual({ from: "claude" });
    expect(claudeJson).toHaveBeenCalledWith(expect.any(String), "시스템", "글", schema, undefined);
    expect(srv.sent).toHaveLength(0);
  });
});
