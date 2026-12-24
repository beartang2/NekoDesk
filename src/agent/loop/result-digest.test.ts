// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  store: new Map<string, string>(),
  brief: vi.fn(async (_system: string, text: string) => `요약:${text.length}`),
  complete: vi.fn(async (..._a: unknown[]) => "작은 모델 요약"),
}));
vi.mock("../../api/tauri", () => ({
  settingsApi: {
    get: async (k: string) => m.store.get(k) ?? null,
    set: async (k: string, v: string) => void m.store.set(k, v),
  },
}));
vi.mock("../llm/llm-transport", () => ({ claudeBrief: m.brief }));
vi.mock("../llm-client", () => ({ fetchCompletion: m.complete }));

import { DIGEST_LIMIT, __resetDigests, digestAndKeep, digestFor, digestSteps, needsDigest, resultKey } from "./result-digest";
import { AgentContext, shortResult } from "./agent-context";
import { buildHistory, type ChatMessage } from "../../hooks/useAgentLoop";
import type { AgentStep } from "../types";

const step = (id: number, tool: string, summary: string, status: AgentStep["status"] = "done"): AgentStep =>
  ({ id, thought: "", tool, params: { path: "a" }, result: null, summary, status });
const lines = (n: number) => Array.from({ length: n }, (_, i) => `줄 ${i} ${"가".repeat(20)}`).join("\n");

beforeEach(() => {
  m.store.clear();
  m.brief.mockClear();
  m.complete.mockClear();
  __resetDigests();
});

describe("지난 도구 결과 요약(0.1.36)", () => {
  it("긴 결과만 줄인다 — 프로필별 문턱, 웹 검색·스킬 문서·실패는 빼고", () => {
    const local = DIGEST_LIMIT.local.min, claude = DIGEST_LIMIT.claude.min;
    expect(needsDigest(step(1, "fs.read", "가".repeat(local + 1)), false)).toBe(true);
    expect(needsDigest(step(1, "fs.read", "가".repeat(local + 1)), true)).toBe(claude < local + 1);
    expect(needsDigest(step(1, "fs.read", "가".repeat(claude + 1)), true)).toBe(true);
    expect(needsDigest(step(1, "web.search", "가".repeat(claude + 1)), true)).toBe(false);
    expect(needsDigest(step(1, "skill.read", "가".repeat(claude + 1)), true)).toBe(false);
    expect(needsDigest(step(1, "fs.read", "가".repeat(claude + 1), "error"), true)).toBe(false);
    expect(DIGEST_LIMIT.local.max).toBeLessThan(DIGEST_LIMIT.claude.max);
  });

  it("Claude 는 하위 요청(claudeBrief), 작은 모델은 생각 없이 짧게 — 재료만 주고 예시는 없다", async () => {
    const s = step(1, "fs.read", "가".repeat(3000));
    await digestSteps([s], true);
    const [system, text, tokens] = m.brief.mock.calls[0] as unknown as [string, string, number];
    expect(system).toContain(`${DIGEST_LIMIT.claude.max}자 안`);
    expect(system).not.toMatch(/예:|예를 들|"/);
    expect(text).toContain("도구: fs.read");
    expect(text).toContain("가".repeat(3000)); // 저장 때 2000자로 잘리기 전 원문
    expect(tokens).toBe(DIGEST_LIMIT.claude.tokens);

    await digestSteps([s], false);
    const [msgs, params] = m.complete.mock.calls[0] as [{ content: string }[], Record<string, unknown>];
    expect(msgs[0].content).toContain(`${DIGEST_LIMIT.local.max}자 안`);
    expect(msgs[1].content.length).toBeLessThanOrEqual(DIGEST_LIMIT.local.input + 100);
    expect(params).toMatchObject({ thinking: false, max_tokens: DIGEST_LIMIT.local.tokens });
  });

  it("결과 하나당 한 번만 — 표에 적고 다시 안 줄인다. 다시 읽어도(다른 실행) 같은 글", async () => {
    const steps = [step(1, "fs.read", "가".repeat(3000)), step(2, "todo.list", "짧음")];
    const key = (s: AgentStep) => resultKey(s.tool, s.summary);
    expect(await digestAndKeep(steps, true, key)).toBe(1);
    expect(await digestAndKeep(steps, true, key)).toBe(0);
    expect(m.brief).toHaveBeenCalledTimes(1);
    const made = digestFor(key(steps[0]));
    expect(made).toBe("요약:" + m.brief.mock.calls[0][1].length);
    __resetDigests(); // 앱을 다시 켠 셈
    await digestAndKeep([], true, key);
    expect(digestFor(key(steps[0]))).toBe(made);
  });

  it("멈추면(작은 모델에 새 요청) 남은 건 안 줄인다", async () => {
    const ctrl = new AbortController();
    m.complete.mockImplementationOnce(async () => { ctrl.abort(); return "첫 요약"; });
    const made = await digestSteps([step(1, "fs.read", lines(40)), step(2, "fs.read", lines(41))], false, ctrl.signal);
    expect([...made.values()]).toEqual(["첫 요약"]);
    expect(m.complete).toHaveBeenCalledTimes(1);
  });

  it("줄여 싣는 글: 요약이 있으면 요약이라는 표시와 함께, 없으면 첫·끝 줄에 잘렸다는 표시. 같은 결과면 늘 같은 글", () => {
    const long = step(1, "fs.read", lines(30));
    const cut = shortResult(long);
    expect(cut).toMatch(/^줄 0 .*\n…\n줄 29 .*\n\[결과 30줄 가운데 첫·끝 줄만 보인다 — 가운데 28줄에 무엇이 있었는지는 이 기록으로 알 수 없다\]$/s);
    expect(shortResult(long)).toBe(cut);
    expect(shortResult({ ...long, digest: "줄인 글" })).toBe("[결과를 줄인 글 — 여기 없는 세부도 그때 결과에는 있었다]\n줄인 글");
    expect(shortResult(step(2, "todo.list", "짧음"))).toBe("짧음");
  });

  it("예산이 모자란 다음 요청엔 지난 긴 결과가 첫·끝 줄 대신 요약으로 실린다(다시 연 대화도)", async () => {
    const full = lines(200);
    const done = step(1, "fs.read", full);
    const msgs = (s: AgentStep): ChatMessage[] => [
      { id: "u", role: "user", content: "읽어 줘", time: "" },
      { id: "a", role: "assistant", content: "읽었어", time: "", steps: [s] },
    ];
    // 방금 끝난 답(원문)으로 줄여 둔다 — 열쇠는 저장되는 모양(useAgentLoop digestKey)
    const { serializeMeta, parseMeta } = await import("../../hooks/useAgentLoop");
    const stored = parseMeta(serializeMeta({ steps: [done] })).steps![0];
    await digestAndKeep([done], false, (s) => resultKey(s.tool, s === done ? stored.summary : s.summary));

    for (const s of [done, stored]) {
      const sent = new AgentContext(buildHistory(msgs(s)), "다음", true, 4096).toMessages();
      const tool = sent.find((x) => x.role === "tool");
      expect(tool && String(tool.content)).toContain("[결과를 줄인 글 — 여기 없는 세부도 그때 결과에는 있었다]\n작은 모델 요약");
    }
  });
});
