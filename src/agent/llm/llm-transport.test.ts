// @vitest-environment jsdom

import { it, expect, beforeEach, vi, describe } from "vitest";

/** Rust 쪽 claude_proxy 를 흉내 낸다. 테스트마다 어떤 사건을 흘릴지 정한다. */
type Ev = { event: string; data?: unknown };
const script = vi.hoisted(() => ({ events: [] as Ev[], hasKey: true }));
const invoke = vi.hoisted(() => vi.fn());
const platform = vi.hoisted(() => ({ phone: false }));
vi.mock("../../lib/platform", async (orig) => ({ ...(await orig<object>()), get IS_PHONE() { return platform.phone; } }));

vi.mock("@tauri-apps/api/core", () => {
  class Channel<T> {
    onmessage: (ev: T) => void = () => {};
  }
  return { invoke, Channel };
});

import { setDiscoveredModels } from "../../lib/claude-models";
import { claudeBrief, claudeCompact, claudeJson, claudeToolNames, claudeWebSearch, explainClaudeError, isPlainHttp, llmFetch } from "./llm-transport";
import { CACHE } from "./claude-messages";
import { useSettingsStore } from "../../stores/settingsStore";
import { cacheHitRate, useClaudeBudget } from "../../stores/claudeBudget";

beforeEach(() => {
  localStorage.clear();
  platform.phone = false;
  script.events = [];
  script.hasKey = true;
  invoke.mockReset();
  invoke.mockImplementation(async (cmd: string, args: Record<string, unknown>) => {
    if (cmd === "secret_has") return script.hasKey;
    if (cmd === "claude_proxy") {
      const ch = args.onEvent as { onmessage: (e: Ev) => void };
      // 실제 채널처럼 커맨드가 돌아온 뒤에 사건이 도착한다.
      queueMicrotask(() => script.events.forEach((e) => ch.onmessage(e)));
      return undefined;
    }
    return undefined;
  });
  useSettingsStore.getState().setLlmUrl("claude://claude-haiku-5-5");
  useClaudeBudget.getState().setSettings({ budgetUsd: 80, resetDay: 1 });
  useClaudeBudget.setState((s) => ({ usage: { ...s.usage, spentUsd: 0, requests: 0, inputTokens: 0, outputTokens: 0, cachePromptTokens: 0, cacheReadTokens: 0, savedUsd: 0 } }));
});

describe("claudeToolNames", () => {
  it("점이 든 툴 이름을 Claude 가 받는 이름으로 바꾼다 — 원래 있던 이름과 겹치지 않게", () => {
    const fn = (name: string) => ({ type: "function", function: { name, parameters: {} } });
    const map = claudeToolNames({ tools: [fn("todo.list"), fn("fs.read"), fn("fs_read")], messages: [] });
    expect(Object.fromEntries(map)).toEqual({ "todo.list": "todo_list", "fs.read": "fs_read_2" });
  });
});

describe("explainClaudeError", () => {
  it("크레딧 소진은 결제일을 기다리면 된다고 알려준다", () => {
    const raw = '{"error":{"message":"Your credit balance is too low to access the Anthropic API."}}';
    expect(explainClaudeError(400, raw)).toMatch(/크레딧이 바닥났어/);
  });
  it("월 지출 한도(429 + enforced_spend_limit_reached)는 분당 한도와 다른 안내다", () => {
    const raw = '{"type":"rate_limit_error","message":"You have reached your specified API usage limits.","details":{"error_code":"enforced_spend_limit_reached"}}';
    expect(explainClaudeError(429, raw)).toMatch(/월 지출 한도/);
    expect(explainClaudeError(429, '{"type":"rate_limit_error","message":"per-minute rate limit"}')).toMatch(/너무 잦아서/);
  });
  it("401 은 키 문제다", () => {
    expect(explainClaudeError(401, "invalid x-api-key")).toMatch(/키가 맞지 않아/);
  });
  it("모르는 오류는 원문을 그대로 보인다", () => {
    expect(explainClaudeError(400, "messages: bad")).toBe("messages: bad");
  });
});

/** Messages API 의 SSE 한 사건. */
const sse = (data: Record<string, unknown>) => ({ event: "chunk", data: { text: `event: ${data.type}\ndata: ${JSON.stringify(data)}\n\n` } });
const start = (usage: Record<string, number> = { input_tokens: 10 }) => sse({ type: "message_start", message: { usage } });
const stop = (reason = "end_turn", output = 5) => [
  sse({ type: "message_delta", delta: { stop_reason: reason }, usage: { output_tokens: output } }),
  sse({ type: "message_stop" }),
];

describe("llmFetch (Claude 프로필)", () => {
  it("Messages 스트림을 OpenAI 모양으로 바꿔 돌려주고, 캐시를 반영해 사용액을 적는다", async () => {
    script.events = [
      { event: "head", data: { status: 200, headers: [["content-type", "text/event-stream"]] } },
      start({ input_tokens: 10_000, cache_creation_input_tokens: 0, cache_read_input_tokens: 90_000 }),
      sse({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }),
      sse({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "야옹" } }),
      sse({ type: "content_block_stop", index: 0 }),
      ...stop("end_turn", 1000),
      { event: "end" },
    ];
    const res = await llmFetch("/v1/chat/completions", {
      method: "POST",
      body: JSON.stringify({ messages: [{ role: "system", content: "고양이" }, { role: "user", content: "hi" }], stream: true, temperature: 0.3 }),
    });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('"content":"야옹"');
    expect(text).toContain('"prompt_tokens":100000');
    // 생성량(출력 토큰·생성 시간)을 llama.cpp 와 같은 칸에 싣는다 — 부르는 쪽이 호출마다 짝지어 합한다
    expect(text).toMatch(/"timings":\{"predicted_n":1000,"predicted_ms":\d+\}/);
    expect(text).toContain("data: [DONE]");

    const sent = JSON.parse((invoke.mock.calls.find((c) => c[0] === "claude_proxy")![1] as { body: string }).body);
    expect(sent.model).toBe("claude-haiku-5-5");
    expect(sent.temperature).toBeUndefined();
    expect(sent.system[0].text).toBe("고양이");
    expect(sent.messages).toEqual([{ role: "user", content: [{ type: "text", text: "hi" }] }]);

    // 0.1/0.5 요율: 입력 10K 0.001 + 캐시 읽기 90K × 0.1배 0.0009 + 출력 1K 0.0005
    const u = useClaudeBudget.getState().usage;
    expect(u.requests).toBe(1);
    expect(u.spentUsd).toBeCloseTo(0.0024, 6);
  });

  it("캐시 측정: 호출 종류별로 네 칸을 적는다 — 채팅은 앞 요청과의 사이까지, 이름 없는 호출은 도구 이름으로(내용은 안 남는다)", async () => {
    const reply = (usage: Record<string, number>) => [
      { event: "head", data: { status: 200, headers: [["content-type", "text/event-stream"]] } },
      start(usage),
      ...stop("end_turn", 7),
      { event: "end" },
    ];
    const send = async (body: Record<string, unknown>, kind?: string) =>
      (await llmFetch("/v1/chat/completions", { method: "POST", body: JSON.stringify(body) }, undefined, kind)).text();
    const tool = (name: string) => ({ type: "function", function: { name, parameters: { type: "object", properties: {} } } });
    const q1 = [{ role: "system", content: "규칙" }, { role: "user", content: "[지금] 12시\n\n비밀 이야기" }];

    // 스위치가 꺼져 있으면(CACHE.on = false) 예전처럼 모든 호출에 같은 표시: system 5분 + 자동(0.1.49 와 같은 본문)
    const shipped = CACHE.on;
    CACHE.on = false;
    script.events = reply({ input_tokens: 800 });
    await send({ messages: [{ role: "system", content: "산책" }, { role: "user", content: "보고" }], tools: [tool("walk_report")] });
    const off = JSON.parse((invoke.mock.calls.find((x) => x[0] === "claude_proxy")![1] as { body: string }).body);
    expect(off.system).toEqual([{ type: "text", text: "산책", cache_control: { type: "ephemeral" } }]);
    expect(off.cache_control).toEqual({ type: "ephemeral" });
    invoke.mockClear();
    localStorage.removeItem("nekodesk_cache_stats");
    CACHE.on = true;

    script.events = reply({ input_tokens: 30, cache_creation_input_tokens: 4000, cache_read_input_tokens: 0 });
    await send({ messages: q1, tools: [tool("time.now"), tool("todo.add")] }, "chat");
    script.events = reply({ input_tokens: 12, cache_creation_input_tokens: 90, cache_read_input_tokens: 4030 });
    await send({ messages: [...q1, { role: "assistant", content: "응" }, { role: "user", content: "둘째" }], tools: [tool("time.now"), tool("todo.add")] }, "chat");
    script.events = reply({ input_tokens: 800 });
    await send({ messages: [{ role: "system", content: "산책" }, { role: "user", content: "보고" }], tools: [tool("walk_report")] });
    script.events = reply({ input_tokens: 40 });
    await send({ messages: [{ role: "user", content: "판정" }] });

    const stored = localStorage.getItem("nekodesk_cache_stats")!;
    expect(Object.values(JSON.parse(stored) as Record<string, unknown>)[0]).toEqual({
      "chat.first.cold.-|claude-haiku-5-5": [1, 30, 4000, 0, 7, 0],
      "chat.first.ap.5m|claude-haiku-5-5": [1, 12, 90, 4030, 7, 1],
      "tool:walk_report|claude-haiku-5-5": [1, 800, 0, 0, 7, 0],
      "plain|claude-haiku-5-5": [1, 40, 0, 0, 7, 0],
    });
    expect(stored).not.toMatch(/비밀|규칙|둘째|산책|판정/);
    // 종류 이름은 요청에 안 실린다
    const bodies = invoke.mock.calls.filter((x) => x[0] === "claude_proxy").map((c) => (c[1] as { body: string }).body);
    for (const b of bodies) expect(b).not.toContain("kind");
    // 채팅은 system·도구 1시간 + 자동 5분. 한 번짜리 호출도 표시는 단다(system 5분 + 자동) — 표시 없는 입력은 Console 비율을 깎는다
    const chat = JSON.parse(bodies[0]);
    expect(chat.system[0].cache_control).toEqual({ type: "ephemeral", ttl: "1h" });
    expect(chat.cache_control).toEqual({ type: "ephemeral" });
    const once = JSON.parse(bodies[2]);
    expect(once.system[0].cache_control).toEqual({ type: "ephemeral" });
    expect(once.cache_control).toEqual({ type: "ephemeral" });
    expect(JSON.parse(bodies[3]).cache_control).toEqual({ type: "ephemeral" });
    CACHE.on = shipped;
  });

  it("PDF 첨부: 이 기기에 원본이 있으면 문서 블록으로 나가고, 없으면 바꾼 글 그대로 나간다 — 표시가 없는 요청은 원본을 읽지 않는다", async () => {
    const ok = [
      { event: "head", data: { status: 200, headers: [["content-type", "text/event-stream"]] } },
      start(),
      ...stop(),
      { event: "end" },
    ];
    const base = invoke.getMockImplementation()!;
    invoke.mockImplementation(async (cmd: string, args: Record<string, unknown>) => {
      if (cmd === "doc_base64") {
        if (args.hash === "없음") throw new Error("원본 없음");
        return `B64-${String(args.hash)}`;
      }
      return base(cmd, args);
    });
    const ask = async (hash: string) => {
      invoke.mockClear();
      script.events = ok;
      const content = [{ type: "text", text: "[자료] 뽑은 글", doc: { hash, kind: "pdf", parts: 3 } }, { type: "text", text: "요약해 줘" }];
      await (await llmFetch("/v1/chat/completions", { method: "POST", body: JSON.stringify({ messages: [{ role: "user", content }] }) }, undefined, "chat")).text();
      return JSON.parse((invoke.mock.calls.find((c) => c[0] === "claude_proxy")![1] as { body: string }).body).messages[0].content as Record<string, unknown>[];
    };
    const sent = await ask("abc");
    expect(sent.map((b) => b.type)).toEqual(["text", "document", "text"]);
    expect(sent[0].text).toContain("자료다");
    expect(sent[1].source).toEqual({ type: "base64", media_type: "application/pdf", data: "B64-abc" });
    expect(JSON.stringify(sent)).not.toContain("뽑은 글");
    expect((await ask("없음")).map((b) => [b.type, b.text])).toEqual([["text", "[자료] 뽑은 글"], ["text", "요약해 줘"]]);
    // 표시가 없는 요청
    invoke.mockClear();
    script.events = ok;
    await (await llmFetch("/v1/chat/completions", { method: "POST", body: JSON.stringify({ messages: [{ role: "user", content: "안녕" }] }) })).text();
    expect(invoke.mock.calls.some((c) => c[0] === "doc_base64")).toBe(false);
  });

  it("사용액: 캐시 읽기는 모델의 배수로(Sonnet 5.5 는 0.05배), 1시간 수명으로 쓴 몫은 2배로 친다", async () => {
    useSettingsStore.getState().setLlmUrl("claude://claude-sonnet-5-5");
    script.events = [
      { event: "head", data: { status: 200, headers: [["content-type", "text/event-stream"]] } },
      sse({ type: "message_start", message: { usage: { input_tokens: 1000, cache_creation_input_tokens: 10_000, cache_read_input_tokens: 100_000, cache_creation: { ephemeral_5m_input_tokens: 2000, ephemeral_1h_input_tokens: 8000 } } } }),
      ...stop("end_turn", 0),
      { event: "end" },
    ];
    await (await llmFetch("/v1/chat/completions", { method: "POST", body: JSON.stringify({ messages: [{ role: "user", content: "hi" }] }) }, undefined, "chat")).text();
    // $2/MTok: 입력 1K 0.002 + 5분 쓰기 2K×1.25 0.005 + 1시간 쓰기 8K×2 0.032 + 읽기 100K×0.05 0.010
    expect(useClaudeBudget.getState().usage.spentUsd).toBeCloseTo(0.049, 6);
    // 장부의 캐시 칸: 프롬프트 111K 가운데 100K 를 읽었고, 읽기로 0.190 덜 내고 쓰기에 0.001+0.016 더 냈다
    const u = useClaudeBudget.getState().usage;
    expect([u.cachePromptTokens, u.cacheReadTokens]).toEqual([111_000, 100_000]);
    expect(cacheHitRate(u)).toBeCloseTo(100 / 111, 6);
    expect(u.savedUsd).toBeCloseTo(0.173, 6);
  });

  it("스트림을 원하지 않은 호출엔 끝난 응답을 OpenAI JSON 한 덩이로 준다", async () => {
    script.events = [
      { event: "head", data: { status: 200, headers: [["content-type", "text/event-stream"]] } },
      start(),
      sse({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }),
      sse({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "끝" } }),
      ...stop(),
      { event: "end" },
    ];
    const res = await llmFetch("/v1/chat/completions", { method: "POST", body: JSON.stringify({ messages: [] }) });
    const json = await res.json();
    expect(json.choices[0].message.content).toBe("끝");
    expect(json.choices[0].finish_reason).toBe("stop");
  });

  it("스트림 안에서 온 오류(과부하)는 읽는 쪽에 오류로 올린다", async () => {
    script.events = [
      { event: "head", data: { status: 200, headers: [["content-type", "text/event-stream"]] } },
      start(),
      sse({ type: "error", error: { type: "overloaded_error", message: "Overloaded" } }),
      { event: "end" },
    ];
    const res = await llmFetch("/v1/chat/completions", { method: "POST", body: '{"stream":true}' });
    await expect(res.text()).rejects.toThrow(/Overloaded/);
  });

  it("오류 응답은 사람이 읽을 말로 바꿔 같은 상태코드로 돌려준다", async () => {
    script.events = [
      { event: "head", data: { status: 400, headers: [["content-type", "application/json"]] } },
      { event: "chunk", data: { text: '{"error":{"message":"Your credit balance is too low"}}' } },
      { event: "end" },
    ];
    const res = await llmFetch("/v1/chat/completions", { method: "POST", body: "{}" });
    expect(res.status).toBe(400);
    expect(await res.text()).toMatch(/크레딧이 바닥났어/);
  });

  it("나가기 전에 툴 결과·사용자 글의 비밀을 가리고, Claude 가 돌려준 블록 원본은 건드리지 않는다", async () => {
    script.events = [{ event: "head", data: { status: 200, headers: [["content-type", "text/event-stream"]] } }, start(), ...stop("end_turn"), { event: "end" }];
    const raw = [{ type: "text", text: "키는 sk-ant-api03-abcdefghijklmnopqrstuvwxyz" }];
    await (await llmFetch("/v1/chat/completions", {
      method: "POST",
      body: JSON.stringify({
        stream: true,
        messages: [
          { role: "user", content: [{ type: "text", text: "이거 봐 ghp_abcdefghijklmnopqrstuvwxyz0123456789" }] },
          { role: "assistant", content: "", anthropic_content: raw },
          { role: "tool", tool_call_id: "c1", content: "API_TOKEN=supersecretvalue" },
        ],
      }),
    })).text();
    const body = invoke.mock.calls.find(([cmd]) => cmd === "claude_proxy")![1].body as string;
    expect(body).not.toContain("ghp_abcdefghij");
    expect(body).not.toContain("supersecretvalue");
    expect(JSON.parse(body).messages[1].content).toEqual(raw);
  });

  it("툴 이름을 바꿔 보내고, 돌아온 호출은 원래 이름으로 받는다", async () => {
    script.events = [
      { event: "head", data: { status: 200, headers: [["content-type", "text/event-stream"]] } },
      start(),
      sse({ type: "content_block_start", index: 0, content_block: { type: "tool_use", id: "c1", name: "todo_add", input: {} } }),
      sse({ type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: '{"content":"우유"}' } }),
      sse({ type: "content_block_stop", index: 0 }),
      ...stop("tool_use"),
      { event: "end" },
    ];
    const res = await llmFetch("/v1/chat/completions", {
      method: "POST",
      body: JSON.stringify({ stream: true, messages: [], tools: [{ type: "function", function: { name: "todo.add", parameters: {} } }] }),
    });
    const text = await res.text();
    expect(text).toContain('"name":"todo.add"');
    expect(text).toContain('"finish_reason":"tool_calls"');
    const sent = JSON.parse(invoke.mock.calls.find(([cmd]) => cmd === "claude_proxy")![1].body);
    expect(sent.tools[0].name).toBe("todo_add");
  });

  it("키가 없으면 Rust 가 인증 오류로 답하고, 재시도 없이 그 안내를 돌려준다", async () => {
    script.events = [
      { event: "head", data: { status: 401, headers: [["content-type", "application/json"]] } },
      { event: "chunk", data: { text: '{"type":"error","error":{"type":"authentication_error","message":"Claude API 키가 없어."}}' } },
      { event: "end" },
    ];
    const res = await llmFetch("/v1/chat/completions", { method: "POST", body: "{}" });
    expect(res.status).toBe(401);
    expect(await res.text()).toMatch(/키가/);
    expect(invoke.mock.calls.filter(([cmd]) => cmd === "claude_proxy")).toHaveLength(1);
  });

  it("SDK 가 보낸 요청은 가짜 키와 beta 헤더를 달고 Rust 로 간다", async () => {
    script.events = [{ event: "head", data: { status: 200, headers: [["content-type", "text/event-stream"]] } }, start(), ...stop(), { event: "end" }];
    await (await llmFetch("/v1/chat/completions", { method: "POST", body: '{"stream":true}' })).text();
    const args = invoke.mock.calls.find(([cmd]) => cmd === "claude_proxy")![1] as { path: string; headers: Record<string, string> };
    expect(args.path).toBe("/v1/messages");
    expect(args.headers["anthropic-beta"]).toContain("thinking-binding-controls-2026-08-01");
    // 키 자리엔 가짜가 들어간다. Rust 가 이 헤더를 버리고 키체인의 키를 붙인다.
    expect(args.headers.authorization).toBe("Bearer set-by-rust-proxy");
  });

  it("예산을 다 썼으면 보내지도 않는다", async () => {
    useClaudeBudget.setState((s) => ({ usage: { ...s.usage, spentUsd: 80 } }));
    await expect(llmFetch("/v1/chat/completions", { method: "POST", body: "{}" })).rejects.toThrow(/예산/);
    expect(invoke).not.toHaveBeenCalledWith("claude_proxy", expect.anything());
  });

  it("멈추면 Rust 쪽 요청도 끊는다", async () => {
    script.events = [{ event: "head", data: { status: 200, headers: [["content-type", "text/event-stream"]] } }];
    const ctl = new AbortController();
    const res = await llmFetch("/v1/chat/completions", { method: "POST", body: '{"stream":true}', signal: ctl.signal });
    const reading = res.text();
    ctl.abort();
    await expect(reading).rejects.toThrow();
    expect(invoke).toHaveBeenCalledWith("claude_cancel", expect.objectContaining({ id: expect.any(String) }));
  });

  it("2분 동안 아무 사건도 안 오면 끊는다 — 사건이 오는 동안은 오래 생각해도 안 끊는다", async () => {
    vi.useFakeTimers();
    try {
      script.events = [{ event: "head", data: { status: 200, headers: [["content-type", "text/event-stream"]] } }];
      const res = await llmFetch("/v1/chat/completions", { method: "POST", body: '{"stream":true}' });
      const reading = expect(res.text()).rejects.toThrow(/끊겼어/);
      await vi.advanceTimersByTimeAsync(119_000);
      expect(invoke).not.toHaveBeenCalledWith("claude_cancel", expect.anything());
      await vi.advanceTimersByTimeAsync(2_000);
      await reading;
      expect(invoke).toHaveBeenCalledWith("claude_cancel", expect.anything());
    } finally {
      vi.useRealTimers();
    }
  });

  it("모델 목록은 키가 있을 때만 살아 있다고 답한다 — 연결 표시가 이걸로 켜진다", async () => {
    const ok = await llmFetch("/v1/models");
    expect((await ok.json()).data[0].id).toBe("claude-haiku-5-5");
    script.hasKey = false;
    expect((await llmFetch("/v1/models")).status).toBe(503);
  });

  it("서버 요약은 compaction 을 달고 보내, 요약 글을 꺼내고 사용량은 iterations 에서 센다", async () => {
    const json = (body: unknown) => [
      { event: "head", data: { status: 200, headers: [["content-type", "application/json"]] } },
      { event: "chunk", data: { text: JSON.stringify(body) } },
      { event: "end" },
    ];
    script.events = json({
      id: "m", type: "message", role: "assistant", model: "claude-haiku-5-5",
      content: [{ type: "compaction", content: "요약: 고양이 얘기", signature: "sig" }],
      stop_reason: "compaction",
      usage: { input_tokens: 0, output_tokens: 0, iterations: [{ type: "compaction", input_tokens: 2000, output_tokens: 300, cache_read_input_tokens: 10_000 }] },
    });
    const summary = await claudeCompact("claude-haiku-5-5", [
      { role: "user", content: "키는 sk-ant-api03-abcdefghijklmnopqrstuvwxyz" },
      { role: "assistant", content: "알았어" },
    ]);
    expect(summary).toBe("요약: 고양이 얘기");
    const args = invoke.mock.calls.find(([cmd]) => cmd === "claude_proxy")![1] as { body: string; headers: Record<string, string> };
    const sent = JSON.parse(args.body);
    expect(sent.compaction).toEqual({ type: "summarize" });
    expect(args.headers["anthropic-beta"]).toContain("compact-2026-09-04");
    expect(args.body).not.toContain("abcdefghij");
    expect(useClaudeBudget.getState().usage.requests).toBe(1);
    // 요약 호출이 캐시에서 읽은 것도 센다: 프롬프트 2K+10K, Haiku 5.5 값(입력 $0.10·읽기 0.1배·출력 $0.50)
    expect(useClaudeBudget.getState().usage.inputTokens).toBe(12_000);
    expect(useClaudeBudget.getState().usage.spentUsd).toBeCloseTo(0.0002 + 0.0001 + 0.00015, 7);

    script.events = json({
      id: "m", type: "message", role: "assistant", model: "claude-haiku-5-5", content: [], stop_reason: "refusal",
      usage: { input_tokens: 0, output_tokens: 0, iterations: [] },
    });
    expect(await claudeCompact("claude-haiku-5-5", [{ role: "user", content: "a" }])).toBeNull();
  });

  describe("따로 가는 호출의 캐시 표시(docs/claude-cache.md §5.4) — Console 비율은 표시 없는 입력만큼 깎인다", () => {
    const json = (body: unknown) => [
      { event: "head", data: { status: 200, headers: [["content-type", "application/json"]] } },
      { event: "chunk", data: { text: JSON.stringify(body) } },
      { event: "end" },
    ];
    const message = (content: unknown[], usage: Record<string, unknown>, stop = "end_turn") => json({ id: "m", type: "message", role: "assistant", model: "claude-haiku-5-5", content, stop_reason: stop, usage });
    const bodies = () => invoke.mock.calls.filter(([cmd]) => cmd === "claude_proxy").map((c) => JSON.parse((c[1] as { body: string }).body));
    const stats = () => Object.values(JSON.parse(localStorage.getItem("nekodesk_cache_stats") ?? "{}") as Record<string, Record<string, number[]>>)[0] ?? {};
    let shipped = false;
    beforeEach(() => { shipped = CACHE.on; });
    const restore = () => { CACHE.on = shipped; };

    it("꺼져 있으면 예전 요청 그대로다: 웹 검색·줄이기·검토에 표시가 없다", async () => {
      CACHE.on = false;
      script.events = message([{ type: "text", text: "줄인 글" }], { input_tokens: 900, output_tokens: 30 });
      await claudeBrief("줄여", "긴 글", 200);
      script.events = message([{ type: "text", text: "{}" }], { input_tokens: 900, output_tokens: 30 });
      await claudeJson("claude-sonnet-5-5", "검토해", "초안과 출처", { type: "object" });
      script.events = message([{ type: "text", text: "정리" }], { input_tokens: 900, output_tokens: 30, server_tool_use: { web_search_requests: 1 } });
      await claudeWebSearch("고양이", "2026-12-06");
      for (const b of bodies()) expect(JSON.stringify(b)).not.toContain("cache_control");
      expect(bodies()[1].messages[0].content).toBe("초안과 출처");
      restore();
    });

    it("웹 검색: 맨 위 자동 지점을 달아, 서버가 여러 번 찾는 동안과 이어 보낼 때 앞서 읽은 결과를 캐시에서 읽는다 — 읽고 쓴 몫이 장부와 측정에 든다", async () => {
      CACHE.on = true;
      script.events = message([{ type: "text", text: "정리" }], { input_tokens: 400, cache_creation_input_tokens: 9000, cache_read_input_tokens: 18_000, output_tokens: 500, server_tool_use: { web_search_requests: 2 } });
      const out = await claudeWebSearch("고양이 사료", "2026-12-06");
      expect(out.answer).toBe("정리");
      expect(bodies()[0].cache_control).toEqual({ type: "ephemeral" });
      expect(stats()["search|claude-haiku-5-5"]).toEqual([1, 400, 9000, 18_000, 500, 1]);
      // $0.1/MTok: 입력 400 + 쓰기 9000×1.25 + 읽기 18000×0.1 = 13,450 → 0.001345, 출력 500×0.5 = 0.00025, 검색 2번
      const u = useClaudeBudget.getState().usage;
      expect(u.inputTokens).toBe(27_400);
      expect(u.spentUsd).toBeCloseTo(0.001345 + 0.00025 + 2 * 0.01, 5);
      restore();
    });

    it("검토: 출처(head)를 앞에 따로 두고 그 끝에 지점을, 요청 맨 위에 자동 지점을 — 다시 검토할 때 출처를 읽는다", async () => {
      CACHE.on = true;
      script.events = message([{ type: "text", text: "{\"pass\":true}" }], { input_tokens: 20, cache_creation_input_tokens: 3000, cache_read_input_tokens: 40_000, output_tokens: 80 });
      const r = await claudeJson("claude-sonnet-5-5", "검토해", "<draft>초안</draft>", { type: "object" }, undefined, [], "<source n=\"1\">원문</source>");
      expect(r).toEqual({ pass: true });
      const b = bodies()[0];
      expect(b.messages[0].content).toEqual([
        { type: "text", text: "<source n=\"1\">원문</source>", cache_control: { type: "ephemeral" } },
        { type: "text", text: "<draft>초안</draft>" },
      ]);
      expect(b.cache_control).toEqual({ type: "ephemeral" });
      expect(stats()["review|claude-sonnet-5-5"]).toEqual([1, 20, 3000, 40_000, 80, 1]);
      restore();
    });

    it("줄이기: 표시를 단다(다시 읽힐 일은 없다 — 비율용, 작은 모델)", async () => {
      CACHE.on = true;
      script.events = message([{ type: "text", text: "줄인 글" }], { input_tokens: 5, cache_creation_input_tokens: 2000, output_tokens: 60 });
      expect(await claudeBrief("줄여", "긴 글", 200)).toBe("줄인 글");
      expect(bodies()[0].cache_control).toEqual({ type: "ephemeral" });
      expect(stats()["digest|claude-haiku-5-5"]).toEqual([1, 5, 2000, 0, 60, 0]);
      restore();
    });
  });

  it("/props 는 모델 기본 창을, 설정에서 고르면 그 값을 알려준다 — 선택지에 없는 값은 무시한다", async () => {
    const nCtx = async (model: string) =>
      (await (await llmFetch("/props", {}, `claude://${model}`)).json()).n_ctx;
    expect(await nCtx("claude-haiku-5-5")).toBe(64_000);
    expect(await nCtx("claude-sonnet-5-5")).toBe(64_000);
    expect(await nCtx("claude-opus-5-5")).toBe(32_000);
    expect(await nCtx("claude-unknown")).toBe(32_000);
    useSettingsStore.getState().setClaudeContext("claude-opus-5-5", 128_000);
    expect(await nCtx("claude-opus-5-5")).toBe(128_000);
    // Haiku 는 10만 토큰을 넘으면 5배 요금이라 128K 를 열지 않는다.
    useSettingsStore.getState().setClaudeContext("claude-haiku-5-5", 128_000);
    expect(await nCtx("claude-haiku-5-5")).toBe(64_000);
  });
});

it("로컬 주소면 그냥 fetch 한다", async () => {
  const fetchMock = vi.fn().mockResolvedValue(new Response("{}"));
  vi.stubGlobal("fetch", fetchMock);
  await llmFetch("/v1/models", {}, "http://127.0.0.1:8803");
  expect(fetchMock).toHaveBeenCalledWith("http://127.0.0.1:8803/v1/models", {});
  vi.unstubAllGlobals();
});

describe("평문 http 막기", () => {
  it("맥 안·Tailscale 은 http 여도 괜찮고, 같은 와이파이의 다른 기기는 막는다", () => {
    for (const ok of ["http://localhost:8803", "http://127.0.0.1:8080", "http://[::1]:8080", "http://100.101.2.3:8080",
      "http://box.tail1234.ts.net:8080", "https://192.168.0.10:8080", "claude://claude-haiku-5-5"]) {
      expect(isPlainHttp(ok), ok).toBe(false);
    }
    for (const bad of ["http://192.168.0.10:8080", "http://10.0.0.2", "http://my-server.local:8080", "http://100.20.1.1"]) {
      expect(isPlainHttp(bad), bad).toBe(true);
    }
  });

  it("평문 http 주소로는 요청을 내보내지 않는다", async () => {
    const spy = vi.spyOn(globalThis, "fetch");
    await expect(llmFetch("/v1/models", {}, "http://192.168.0.10:8080")).rejects.toThrow(/보내지 않았어/);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  /** 외부 프로필의 '암호화 없이 보내기'(맥만). 프로필은 localStorage 에만 있다 */
  const profiles = (list: { url: string; allowPlainHttp?: boolean; config?: object | null }[]) =>
    localStorage.setItem("nekodesk_model_profiles", JSON.stringify({
      activeId: "p0", profiles: list.map((p, i) => ({ id: `p${i}`, name: `p${i}`, config: null, ...p })),
    }));
  const LAN = "http://192.168.0.10:8080";

  it("그 주소의 외부 프로필이 켰으면 보낸다 — 활성 주소 길도, base 를 주는 길도", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}"));
    vi.stubGlobal("fetch", fetchMock);
    profiles([{ url: LAN, allowPlainHttp: true }]);
    await llmFetch("/v1/models", {}, LAN);
    useSettingsStore.getState().setLlmUrl(LAN);
    await llmFetch("/v1/chat/completions", { method: "POST" });
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual([`${LAN}/v1/models`, `${LAN}/v1/chat/completions`]);
    vi.unstubAllGlobals();
  });

  it("스위치가 꺼졌거나 없으면, 다른 주소의 프로필이 켰어도 막는다", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}"));
    vi.stubGlobal("fetch", fetchMock);
    for (const list of [
      [{ url: LAN }],
      [{ url: LAN, allowPlainHttp: false }],
      [{ url: "http://192.168.0.99:8080", allowPlainHttp: true }, { url: LAN }],
      // 관리형 프로필에는 스위치가 없다 — 값이 있어도 보지 않는다
      [{ url: LAN, allowPlainHttp: true, config: { model: "m.gguf", host: "192.168.0.10", port: 8080 } }],
    ]) {
      profiles(list);
      await expect(llmFetch("/v1/models", {}, LAN)).rejects.toThrow(/보내지 않았어/);
    }
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("폰에서는 켜 둔 값이 있어도 막는다", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}"));
    vi.stubGlobal("fetch", fetchMock);
    platform.phone = true;
    profiles([{ url: LAN, allowPlainHttp: true }]);
    await expect(llmFetch("/v1/models", {}, LAN)).rejects.toThrow(/보내지 않았어/);
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("loopback·Tailscale·https 는 스위치 없이 지금처럼 간다", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}"));
    vi.stubGlobal("fetch", fetchMock);
    for (const base of ["http://127.0.0.1:8803", "http://100.101.2.3:8080", "http://box.tail1234.ts.net:8080", "https://192.168.0.10:8080"]) {
      await llmFetch("/v1/models", {}, base);
    }
    expect(fetchMock).toHaveBeenCalledTimes(4);
    vi.unstubAllGlobals();
  });
});

describe("생각 깊이(effort, lib/effort) — 대화에만, 고른 적이 있을 때만", () => {
  const streamReply = () => [{ event: "head", data: { status: 200, headers: [["content-type", "text/event-stream"]] } }, start(), ...stop(), { event: "end" }];
  const jsonReply = () => [
    { event: "head", data: { status: 200, headers: [["content-type", "application/json"]] } },
    { event: "chunk", data: { text: JSON.stringify({ id: "m", type: "message", role: "assistant", model: "claude-sonnet-5-5", content: [{ type: "text", text: "{}" }], stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 } }) } },
    { event: "end" },
  ];
  const sent = () => invoke.mock.calls.filter(([cmd]) => cmd === "claude_proxy").map((c) => JSON.parse((c[1] as { body: string }).body) as Record<string, unknown>);
  const chat = async (kind?: string) => {
    script.events = streamReply();
    await (await llmFetch("/v1/chat/completions", { method: "POST", body: JSON.stringify({ messages: [{ role: "user", content: "hi" }] }) }, undefined, kind)).text();
  };

  it("안 골랐으면 대화에도 안 싣는다(모델 기본값)", async () => {
    await chat("chat");
    expect(sent()[0].output_config).toBeUndefined();
  });

  it("고르면 대화 요청에만 싣고, 뒤에서 도는 호출과 구조화 출력(format)은 그대로다", async () => {
    localStorage.setItem("nekodesk_effort", "xhigh");
    await chat("chat");
    await chat();
    await chat("news-review");
    script.events = jsonReply();
    await claudeJson("claude-sonnet-5-5", "검토해", "초안", { type: "object" });
    const [talk, once, news, review] = sent();
    expect(talk.output_config).toEqual({ effort: "xhigh" });
    expect(once.output_config).toBeUndefined();
    expect(news.output_config).toBeUndefined();
    expect(review.output_config).toEqual({ format: { type: "json_schema", schema: { type: "object" } } });
  });

  it("모델이 안 받는 단계를 골라 두었으면 안 싣는다(400 이 난다)", async () => {
    setDiscoveredModels([{ id: "claude-haiku-5-5", name: "Claude Haiku 5.5", line: "haiku", createdAt: "", maxInput: 1_000_000, maxOutput: 128_000, efforts: ["low", "medium", "high"] }]);
    localStorage.setItem("nekodesk_effort", "xhigh");
    await chat("chat");
    localStorage.setItem("nekodesk_effort", "low");
    await chat("chat");
    expect(sent().map((b) => b.output_config)).toEqual([undefined, { effort: "low" }]);
  });

  it("스키마에 끝내 못 맞춘 답(schema_enforcement_failed)은 읽지 않고 던진다", async () => {
    script.events = jsonReply().map((e) => (e.event === "chunk" ? { ...e, data: { text: (e.data as { text: string }).text.replace("end_turn", "schema_enforcement_failed") } } : e));
    await expect(claudeJson("claude-opus-5-6", "검토해", "초안", { type: "object" })).rejects.toThrow(/정해진 꼴/);
  });

  it("모르는 값이 적혀 있으면 안 고른 것으로 친다", async () => {
    localStorage.setItem("nekodesk_effort", "turbo");
    await chat("chat");
    expect(sent()[0].output_config).toBeUndefined();
  });
});
