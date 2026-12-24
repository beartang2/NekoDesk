import { describe, it, expect } from "vitest";
import { DOC_DATA_NOTE } from "../../lib/docs";
import { AgentContext, type ContextTurn } from "./agent-context";
import { estimateMessagesTokens } from "./token-estimate";
import { toMessagesRequest } from "../llm/claude-messages";
import type { AgentStep, LlmMessage } from "../types";

function step(tool: string, summary: string): AgentStep {
  return { id: 1, thought: "", tool, params: {}, result: null, summary, status: "done" };
}

function turn(tool: string, summary: string, id = "c1"): ContextTurn {
  return {
    text: "",
    calls: [{ call: { id, name: tool, params: {} }, step: step(tool, summary) }],
  };
}

function history(n: number): LlmMessage[] {
  return Array.from({ length: n }, (_, i) => ({
    role: (i % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
    content: `지난 대화 ${i} — ${"내용".repeat(20)}`,
  }));
}

describe("AgentContext 예산", () => {
  it("현재 사용자 메시지는 예산이 빠듯해도 항상 들어간다", () => {
    const ctx = new AgentContext(history(50), "지금 물어본 것", true, 2048);
    const messages = ctx.toMessages();
    expect(messages.some((m) => m.content === "지금 물어본 것")).toBe(true);
  });

  it("예산 안에서 최근 대화부터 채운다 — 오래된 것이 먼저 밀린다", () => {
    const ctx = new AgentContext(history(50), "질문", true, 4096);
    const kept = ctx.toMessages().filter((m) => typeof m.content === "string" && m.content.startsWith("지난 대화"));

    expect(kept.length).toBeGreaterThan(0);
    expect(kept.length).toBeLessThan(50);
    // 남은 것들은 뒤쪽(최근) 것이어야 한다.
    const indices = kept.map((m) => Number((m.content as string).match(/지난 대화 (\d+)/)![1]));
    expect(Math.min(...indices)).toBeGreaterThan(0);
    expect(indices).toEqual([...indices].sort((a, b) => a - b));
  });

  it("컨텍스트가 크면 더 많이 싣는다 — 고정 6개 컷이 아니다", () => {
    const small = new AgentContext(history(50), "질문", true, 4096).toMessages().length;
    const large = new AgentContext(history(50), "질문", true, 32768).toMessages().length;
    expect(large).toBeGreaterThan(small);
  });

  it("전체 추정 토큰이 예산 안에 든다", () => {
    const ctx = new AgentContext(history(100), "질문", true, 8192);
    for (let i = 0; i < 20; i++) ctx.addTurn(turn("web.search", "결과 ".repeat(200), `c${i}`));

    const used = estimateMessagesTokens(ctx.toMessages());
    expect(used).toBeLessThanOrEqual(Math.floor(8192 * 0.35));
  });

  it("최근 툴 결과는 전문, 오래된 것은 줄여 싣는다", () => {
    const ctx = new AgentContext([], "질문", true, 32768);
    // condense 임계값(200자)을 확실히 넘겨야 줄이는 동작이 드러난다.
    const long = Array.from({ length: 40 }, (_, i) => `줄 ${i} ${"내용".repeat(10)}`).join("\n");
    for (let i = 0; i < 6; i++) ctx.addTurn(turn("code.exec", long, `c${i}`));

    const toolMessages = ctx.toMessages().filter((m) => m.role === "tool");
    expect(toolMessages).toHaveLength(6);
    const oldest = toolMessages[0].content as string;
    const newest = toolMessages[toolMessages.length - 1].content as string;

    expect(newest).toContain("줄 39");
    expect(oldest).not.toContain("줄 20");
    expect(oldest).toContain("…");
  });

  it("Claude 는 오래된 툴 결과도 전문 그대로 싣는다", () => {
    const ctx = new AgentContext([], "질문", true, 32768, true);
    const long = Array.from({ length: 40 }, (_, i) => `줄 ${i} ${"내용".repeat(10)}`).join("\n");
    for (let i = 0; i < 6; i++) ctx.addTurn(turn("web.scrape", long, `c${i}`));
    const oldest = ctx.toMessages().filter((m) => m.role === "tool")[0].content as string;
    expect(oldest).toContain("줄 20");
  });

  it("스킬 문서는 오래돼도 전문 그대로 — 잘리면 모델이 다시 읽으러 간다", () => {
    const ctx = new AgentContext([], "질문", true, 32768);
    const doc = Array.from({ length: 40 }, (_, i) => `문법 ${i} ${"설명".repeat(10)}`).join("\n");
    ctx.addTurn(turn("skill.read", doc, "s0"));
    const long = Array.from({ length: 40 }, (_, i) => `줄 ${i} ${"내용".repeat(10)}`).join("\n");
    for (let i = 0; i < 5; i++) ctx.addTurn(turn("code.exec", long, `c${i}`));

    const skill = ctx.toMessages().find((m) => m.role === "tool" && String(m.content).startsWith("[skill.read"));
    expect(String(skill?.content)).toContain("문법 20");
  });

  it("예산이 넘쳐도 스킬 문서를 읽은 턴은 접지 않는다 — 접으면 같은 스킬을 계속 다시 읽는다", () => {
    // Music 스킬이 맨 처음 턴이라 가장 먼저 접혔고, 모델은 "생략됨" 만 보고 skill.read 를 13번 불렀다.
    const ctx = new AgentContext([], "질문", true, 16_000);
    const doc = Array.from({ length: 100 }, (_, i) => `문법 ${i} ${"설명".repeat(10)}`).join("\n");
    ctx.addTurn(turn("skill.read", doc, "s0"));
    for (let i = 0; i < 6; i++) ctx.addTurn(turn("code.exec", "결과 ".repeat(800), `c${i}`));

    const messages = ctx.toMessages();
    const skill = messages.find((m) => m.role === "tool" && String(m.content).startsWith("[skill.read"));
    expect(String(skill?.content)).toContain("문법 99");
    expect(messages.some((m) => String(m.content).includes("[이전 단계 생략됨]"))).toBe(true);
  });

  it("Claude 는 앞쪽을 바꾸지 않는다 — 이전에 보낸 메시지가 다음 요청의 앞부분 그대로다", () => {
    // 생각 블록과 프롬프트 캐시는 앞쪽이 한 글자라도 바뀌면 깨진다. 예산이 넘쳐도 접지 않고,
    // 대화 이력도 처음 정한 만큼만 싣는다.
    const ctx = new AgentContext(history(100), "질문", true, 8192, true);
    let before = ctx.toMessages();
    for (let i = 0; i < 8; i++) {
      ctx.addTurn({ ...turn("code.exec", "결과 ".repeat(600), `c${i}`), note: i % 2 ? "[계획]\n1. 할 일" : undefined });
      const after = ctx.toMessages();
      expect(after.slice(0, before.length)).toEqual(before);
      before = after;
    }
    expect(before.some((m) => String(m.content).includes("[이전 단계 생략됨]"))).toBe(false);
    expect(before.filter((m) => m.role === "tool").length).toBe(8);
    expect(before.filter((m) => String(m.content).endsWith("[계획]\n1. 할 일")).length).toBe(4);
  });

  describe("큰 로컬 모델(wholeResults)", () => {
    const long = Array.from({ length: 40 }, (_, i) => `줄 ${i} ${"내용".repeat(10)}`).join("\n");
    const big = (past: LlmMessage[], length: number) => new AgentContext(past, "질문", true, length, false, true);
    const tools = (m: LlmMessage[]) => m.filter((x) => x.role === "tool").map((x) => String(x.content));

    it("예산 안에서는 오래된 결과도 전문이고, 보낸 앞쪽이 바뀌지 않는다", () => {
      const ctx = big(history(6), 32768);
      let before = ctx.toMessages();
      for (let i = 0; i < 6; i++) {
        ctx.addTurn(turn("code.exec", long, `c${i}`));
        const after = ctx.toMessages();
        expect(after.slice(0, before.length)).toEqual(before);
        before = after;
      }
      expect(tools(before)).toHaveLength(6);
      expect(tools(before).every((t) => t.includes("줄 20"))).toBe(true);
    });

    it("예산을 넘으면 오래된 것부터 줄이고, 한 번 줄인 결과는 다시 바꾸지 않는다", () => {
      const ctx = big([], 16_000);
      const short = new Map<number, string>();
      let changed = 0;
      let before = ctx.toMessages();
      for (let i = 0; i < 14; i++) {
        ctx.addTurn(turn("code.exec", long, `c${i}`));
        const after = ctx.toMessages();
        expect(estimateMessagesTokens(after)).toBeLessThanOrEqual(Math.floor(16_000 * 0.35));
        if (JSON.stringify(after.slice(0, before.length)) !== JSON.stringify(before)) changed++;
        before = after;
        const sent = tools(after);
        expect(sent).toHaveLength(i + 1);
        expect(sent.slice(-3).every((t) => t.includes("줄 20"))).toBe(true);
        sent.forEach((t, k) => {
          if (short.has(k)) expect(t).toBe(short.get(k));
          else if (!t.includes("줄 20")) short.set(k, t);
        });
      }
      expect(short.size).toBeGreaterThan(0);
      expect(short.has(0)).toBe(true);
      // 넘친 뒤에도 호출마다 앞쪽을 바꾸지 않는다(한꺼번에 줄인다)
      expect(changed).toBeLessThan(short.size);
    });

    it("최근 결과 셋과 대화 이력이 함께 들어가면 이력은 밀리지 않는다 — 오래된 결과를 먼저 줄인다", () => {
      const ctx = big(history(40), 16_000);
      const head = ctx.toMessages()[0];
      for (let i = 0; i < 8; i++) {
        ctx.addTurn(turn("code.exec", long, `c${i}`));
        expect(ctx.toMessages()[0]).toEqual(head);
      }
      expect(tools(ctx.toMessages())[0]).not.toContain("줄 20"); // 이력이 아니라 결과가 줄었다
    });
  });

  it("턴이 잘리면 생략됐다고 알린다 — 조용히 사라지면 모델이 헷갈린다", () => {
    const ctx = new AgentContext([], "질문", true, 2048);
    for (let i = 0; i < 30; i++) ctx.addTurn(turn("web.search", "결과 ".repeat(300), `c${i}`));

    const notice = ctx.toMessages().find(
      (m) => typeof m.content === "string" && m.content.includes("생략됨")
    );
    expect(notice).toBeDefined();
  });

  it("작업 중에 덧붙인 말은 그 턴의 도구 결과 바로 뒤에 실린다", () => {
    const ctx = new AgentContext([], "질문", true, 32768);
    ctx.addTurn(turn("web.search", "결과 1", "a"));
    ctx.addFollowUp("아 그리고 가격도 봐줘");
    ctx.addTurn(turn("web.search", "결과 2", "b"));

    const roles = ctx.toMessages().map((m) => m.role);
    expect(roles).toEqual(["user", "assistant", "tool", "user", "assistant", "tool"]);
    expect(ctx.toMessages()[3].content).toBe("아 그리고 가격도 봐줘");
  });

  it("덧붙인 말은 그 턴이 예산에 밀려 접혀도 남는다", () => {
    const ctx = new AgentContext([], "질문", true, 2048);
    ctx.addTurn(turn("web.search", "결과 ".repeat(300), "first"));
    ctx.addFollowUp("이건 잊으면 안 돼");
    for (let i = 0; i < 30; i++) ctx.addTurn(turn("web.search", "결과 ".repeat(300), `c${i}`));

    const messages = ctx.toMessages();
    expect(messages.some((m) => m.role === "tool" && m.tool_call_id === "first")).toBe(false);
    expect(messages.some((m) => m.content === "이건 잊으면 안 돼")).toBe(true);
  });

  it("native 모드는 tool_call_id 로 결과를 짝짓는다", () => {
    const ctx = new AgentContext([], "질문", true, 32768);
    ctx.addTurn({
      text: "조회할게",
      calls: [
        { call: { id: "a", name: "todo.list", params: {} }, step: step("todo.list", "할 일 1") },
        { call: { id: "b", name: "schedule.list", params: {} }, step: step("schedule.list", "일정 1") },
      ],
    });

    const messages = ctx.toMessages();
    const assistant = messages.find((m) => m.role === "assistant")!;
    expect(assistant.tool_calls?.map((c) => c.id)).toEqual(["a", "b"]);
    expect(messages.filter((m) => m.role === "tool").map((m) => m.tool_call_id)).toEqual(["a", "b"]);
  });

  it("json 모드는 tool_calls 없이 예전 형식을 쓴다", () => {
    const ctx = new AgentContext([], "질문", false, 32768);
    ctx.addTurn(turn("todo.list", "할 일 1"));

    const messages = ctx.toMessages();
    expect(messages.find((m) => m.role === "assistant")?.tool_calls).toBeUndefined();
    expect(messages.find((m) => m.role === "tool")?.tool_call_id).toBeUndefined();
  });
});

describe("buildToolContext", () => {
  it("예산 안에서 최신 결과를 우선한다", () => {
    const ctx = new AgentContext([], "질문", true, 2048);
    for (let i = 0; i < 30; i++) ctx.addTurn(turn("web.search", `결과${i} ${"내용".repeat(50)}`, `c${i}`));

    const text = ctx.buildToolContext();
    expect(text).toContain("결과29");
    expect(text).not.toContain("결과0 ");
  });

  it("실패한 스텝은 넣지 않는다", () => {
    const ctx = new AgentContext([], "질문", true, 32768);
    const failed = step("code.exec", "터졌음");
    failed.status = "error";
    ctx.addTurn({ text: "", calls: [{ call: { id: "a", name: "code.exec", params: {} }, step: failed }] });
    expect(ctx.buildToolContext()).toBe("");
  });
});

describe("지난 답이 쓴 도구", () => {
  // 앞 답에서 검색해 놓고 다음 답에서 "실행 기록이 없다" 며 다시 검색했다 — 기록엔 답 끝 글 메모뿐이었다(0.1.26).
  const searched = (text: string): LlmMessage => ({
    role: "assistant",
    content: `${text}\n\n(도구 사용: web.search)`,
    ran: { text, calls: [{ call: { id: "past_a_0", name: "web.search", params: { query: "Java4Shell" } }, step: step("web.search", "검색 결과 3개") }] },
  });
  const q = (content: string): LlmMessage => ({ role: "user", content });

  it("이번 요청의 도구 턴과 같은 모양(호출 + 결과) 뒤에 답 글 — 글 메모는 안 싣는다", () => {
    const messages = new AgentContext([q("Java4Shell 이 뭐야?"), searched("이런 취약점이야")], "더 알려 줘", true, 32768).toMessages();
    expect(messages.map((m) => m.role)).toEqual(["user", "assistant", "tool", "assistant", "user"]);
    expect(messages[1].tool_calls).toEqual([{ id: "past_a_0", type: "function", function: { name: "web.search", arguments: '{"query":"Java4Shell"}' } }]);
    expect(messages[2]).toMatchObject({ tool_call_id: "past_a_0", content: "[web.search 결과]\n검색 결과 3개" });
    expect(messages[3].content).toBe("이런 취약점이야");
    expect(JSON.stringify(messages)).not.toContain("도구 사용");
    expect(messages.some((m) => "ran" in m)).toBe(false);
  });

  it("Claude 로는 tool_use · tool_result 블록이 되고 역할이 번갈아 간다", () => {
    const wire = new AgentContext([q("Java4Shell 이 뭐야?"), searched("이런 취약점이야")], "더 알려 줘", true, 32768, true).toMessages();
    const body = toMessagesRequest({ messages: wire }, "m", new Map([["web.search", "web_search"]])) as { messages: { role: string; content: { type: string; name?: string }[] }[] };
    expect(body.messages.map((m) => `${m.role}:${m.content.map((b) => b.type).join("+")}`))
      .toEqual(["user:text", "assistant:tool_use", "user:tool_result", "assistant:text", "user:text"]);
    expect(body.messages[1].content[0].name).toBe("web_search");
  });

  it("json 모드도 그 모드의 도구 턴 모양으로", () => {
    const messages = new AgentContext([q("Java4Shell 이 뭐야?"), searched("이런 취약점이야")], "더 알려 줘", false, 32768).toMessages();
    expect(messages.map((m) => m.role)).toEqual(["user", "assistant", "tool", "assistant", "user"]);
    expect(JSON.parse(messages[1].content as string)).toMatchObject({ tool: "web.search", params: { query: "Java4Shell" } });
  });

  it("글 없이 닫힌 칸은 뒤에 답이 있을 때만 펴고, 없으면 메모 글 그대로 — 결과가 이번 질문에 붙지 않게", () => {
    const closed = { ...searched(""), content: "(도구 사용: web.search)" };
    const tail = new AgentContext([q("찾아 줘"), closed], "응?", true, 32768).toMessages();
    expect(tail.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
    expect(tail[1].content).toBe("(도구 사용: web.search)");
    const mid = new AgentContext([q("찾아 줘"), closed, q("짧게"), { role: "assistant", content: "짧게 말하면…" }], "응?", true, 32768).toMessages();
    expect(mid.map((m) => m.role)).toEqual(["user", "assistant", "tool", "user", "assistant", "user"]);
  });

  it("결과는 다 싣고, 예산이 모자라면 첫·끝 줄로 줄여서라도 싣는다", () => {
    const rich: LlmMessage = {
      role: "assistant", content: "정리했어\n\n(도구 사용: web.search)",
      ran: { text: "정리했어", calls: [{ call: { id: "p1", name: "web.search", params: { query: "q" } }, step: step("web.search", `정리 첫 줄\n${"근거 문단 ".repeat(150)}\n출처: https://a.example`) }] },
    };
    const toolOf = (len: number) => new AgentContext([q("물음"), rich], "다음", true, len).toMessages().find((m) => m.role === "tool")?.content as string | undefined;
    expect(toolOf(32768)).toContain("근거 문단 근거 문단");
    const tight = toolOf(1500);
    expect(tight).toContain("정리 첫 줄");
    expect(tight).toContain("출처: https://a.example");
    expect(tight).not.toContain("근거 문단 근거 문단");
  });

  it("예산에 밀릴 땐 호출·결과·답 글을 한 덩이로 뺀다 — 짝 잃은 결과가 남지 않는다", () => {
    const old = searched(`옛 답 ${"내용".repeat(400)}`);
    const kept = [1024, 2048, 3072, 4096, 8192].map((len) => {
      const messages = new AgentContext([q("옛 질문"), old, ...history(6)], "질문", true, len).toMessages();
      const at = messages.findIndex((m) => m.role === "tool");
      if (at >= 0) expect(messages[at - 1].tool_calls).toBeDefined();
      expect(messages.some((m) => typeof m.content === "string" && m.content.startsWith("옛 답"))).toBe(at >= 0);
      return at >= 0;
    });
    expect(kept).toContain(true);
    expect(kept).toContain(false);
  });
});

describe("doc.read 의 PDF 쪽 묶음(docs/neko-office-docs.md §1.4)", () => {
  it("결과 머리 + 쪽 묶음 표시(doc.pages) 조각 — 전송 계층이 원본 쪽 문서 블록으로 바꾼다. 못 실으면 뽑은 글", () => {
    const ctx = new AgentContext([], "질문", true, 32768, true);
    const t = turn("doc.read", "**문제집.pdf** · 쪽 21–40 (쪽 300개 중) — 원본 쪽을 실었다");
    t.calls[0].step.pdfPages = { hash: "q", parts: 300, from: 21, to: 40, text: "## 쪽 21\n글" };
    ctx.addTurn(t);
    const tool = ctx.toMessages().find((m) => m.role === "tool")!;
    expect(tool.content).toEqual([
      { type: "text", text: "[doc.read 결과]\n**문제집.pdf** · 쪽 21–40 (쪽 300개 중) — 원본 쪽을 실었다" },
      { type: "text", text: `${DOC_DATA_NOTE}\n## 쪽 21\n글`, doc: { hash: "q", kind: "pdf", parts: 300, pages: [21, 40] } },
    ]);
  });
});
