// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { CACHE, toMessagesRequest, type CacheMode } from "./claude-messages";
import { AgentContext } from "./agent-context";
import { buildHistory, parseMeta, serializeMeta, type ChatMessage } from "../hooks/useAgentLoop";
import type { AgentStep, LlmMessage } from "./types";

/**
 * 프롬프트 캐시의 고정 규칙(docs/claude-cache.md §5.5). 캐시는 앞 요청과 글자가 같은 데까지만 읽힌다 — 요청을 조립하는 코드가
 * 앞쪽을 건드리면 오류 없이 값만 오른다. 여기서는 요청 본문만 본다(모델을 부르지 않는다).
 */

type Json = Record<string, unknown>;
type Wire = { role: string; content: Json[] };

const SYSTEM: LlmMessage = { role: "system", content: "너는 고양이 어시스턴트야. 규칙…" };
const TOOLS = ["todo.list", "web.search", "skill.read"].map((name) => ({
  type: "function",
  function: { name, description: `${name} 설명`, parameters: { type: "object", properties: { q: { type: "string" } } } },
}));
const NAMES = new Map(TOOLS.map((t) => [t.function.name, t.function.name.replace(".", "_")]));

const request = (messages: LlmMessage[], cache: CacheMode = "chat") => toMessagesRequest({ messages: [SYSTEM, ...messages], tools: TOOLS }, "claude-sonnet-5-5", NAMES, cache);
/** 메시지를 블록 줄로 편다 — 같은 역할이 이어져 한 메시지로 합쳐져도 블록 단위로 견준다(캐시도 블록 단위다) */
const blocks = (req: Json) => (req.messages as Wire[]).flatMap((m) => m.content.map((b) => `${m.role}:${JSON.stringify(b)}`));
/** 요청에 찍힌 캐시 지점의 수명들(차례대로: 도구 → system → 메시지 → 맨 위 자동) */
function marks(req: Json): string[] {
  const out: string[] = [];
  const see = (b: Json) => {
    const c = b.cache_control as { ttl?: string } | undefined;
    if (c) out.push(c.ttl ?? "5m");
  };
  for (const t of (req.tools ?? []) as Json[]) see(t);
  for (const s of (req.system ?? []) as Json[]) see(s);
  for (const m of req.messages as Wire[]) for (const b of m.content) see(b);
  see(req);
  return out;
}

const step = (id: number, tool: string, summary: string): AgentStep =>
  ({ id, thought: "", tool, params: { q: "찾을 말" }, result: null, summary, status: "done" });
const turn = (i: number, tool: string, summary: string) => ({
  text: `${i}번째로 볼게`,
  calls: [{ call: { id: `toolu_${i}`, name: tool, params: { q: "찾을 말" } }, step: step(i, tool, summary) }],
  raw: [{ type: "thinking", thinking: "생각", signature: `sig${i}` }, { type: "text", text: `${i}번째로 볼게` }, { type: "tool_use", id: `toolu_${i}`, name: tool.replace(".", "_"), input: { q: "찾을 말" } }],
});

/** 도구를 쓴 지난 답과 긴 결과가 든 대화 */
const conversation = (): ChatMessage[] => [
  { id: "u1", role: "user", content: "첫 질문", time: "" },
  { id: "a1", role: "assistant", content: "첫 답", time: "", steps: [step(1, "web.search", `검색 정리 ${"가".repeat(3000)}`), step(2, "todo.list", `할 일 ${"나".repeat(3000)}`)] },
  { id: "u2", role: "user", content: "둘째 질문", time: "" },
  { id: "a2", role: "assistant", content: "둘째 답", time: "" },
];

afterEach(() => {
  CACHE.systemTtl = "1h";
});

describe("요청 조립은 결정적이다", () => {
  it("같은 입력으로 두 번 조립하면 본문이 글자 그대로 같다", () => {
    const messages = () => new AgentContext(buildHistory(conversation()), "[지금] 12시\n\n셋째 질문", true, 64_000, true).toMessages();
    expect(JSON.stringify(request(messages()))).toBe(JSON.stringify(request(messages())));
  });

  it("저장했다 다시 연 대화의 요청이 방금 끝난 대화의 요청과 같다", () => {
    const live = conversation();
    const reopened = live.map((m) => {
      const meta = parseMeta(serializeMeta({ steps: m.steps }));
      return { ...m, steps: meta.steps };
    });
    const req = (msgs: ChatMessage[]) => request(new AgentContext(buildHistory(msgs), "셋째 질문", true, 64_000, true).toMessages());
    expect(JSON.stringify(req(reopened))).toBe(JSON.stringify(req(live)));
  });
});

describe("도구 고리는 덧붙이기만 한다", () => {
  it("요청 k 의 블록이 요청 k+1 의 접두다 — Claude 가 돌려준 블록(생각 포함)도 그대로", () => {
    const ctx = new AgentContext(buildHistory(conversation()), "[지금] 12시\n\n셋째 질문", true, 64_000, true);
    const sent = [blocks(request(ctx.toMessages()))];
    for (let i = 1; i <= 4; i++) {
      ctx.addTurn(turn(i, i % 2 ? "web.search" : "skill.read", `결과 ${i} ${"다".repeat(500)}`));
      if (i === 2) ctx.addFollowUp("끼어든 말");
      sent.push(blocks(request(ctx.toMessages())));
    }
    for (let k = 1; k < sent.length; k++) {
      expect(sent[k].length).toBeGreaterThan(sent[k - 1].length);
      expect(sent[k].slice(0, sent[k - 1].length)).toEqual(sent[k - 1]);
    }
    expect(sent[4].filter((b) => b.includes('"signature":"sig')).length).toBe(4);
  });
});

describe("캐시 표시", () => {
  const body = () => new AgentContext(buildHistory(conversation()), "셋째 질문", true, 64_000, true).toMessages();

  it("채팅: system·도구 지점은 1시간, 대화 끝의 자동 지점은 5분 — 긴 수명이 앞이고 4개를 넘지 않는다", () => {
    const req = request(body(), "chat");
    expect(marks(req)).toEqual(["1h", "5m"]);
    expect((req.system as Json[])[0].cache_control).toEqual({ type: "ephemeral", ttl: "1h" });
    expect(req.cache_control).toEqual({ type: "ephemeral" });
  });

  it("되돌리는 곳은 하나다: CACHE.systemTtl 을 5m 로 두면 예전 요청과 같다", () => {
    CACHE.systemTtl = "5m";
    expect(JSON.stringify(request(body(), "chat"))).toBe(JSON.stringify(request(body(), "loop")));
    expect(marks(request(body(), "chat"))).toEqual(["5m", "5m"]);
  });

  it("고리를 도는 다른 호출(하위 에이전트)은 둘 다 5분", () => {
    expect(marks(request(body(), "loop"))).toEqual(["5m", "5m"]);
  });

  it("한 번만 부르는 호출엔 캐시 표시가 없다 — 그 밖의 본문은 같다", () => {
    const none = request(body(), "none");
    expect(JSON.stringify(none)).not.toContain("cache_control");
    const { cache_control: _top, system, ...rest } = request(body(), "loop");
    const { system: plainSystem, ...plain } = none;
    expect(plain).toEqual(rest);
    expect((plainSystem as Json[])[0].text).toBe((system as Json[])[0].text);
  });
});
