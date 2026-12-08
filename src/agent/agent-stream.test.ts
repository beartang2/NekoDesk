import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * agentStepStream 이 JSON 이 완성되기 전에 finalAnswer 를 흘려보내는지,
 * AbortSignal 이 실제로 fetch 까지 도달하는지 확인한다.
 *
 * llama.cpp 없이 SSE 응답을 흉내낸다.
 */

let lastInit: RequestInit | undefined;

/** OpenAI 호환 SSE 스트림을 만든다. 각 조각이 하나의 delta 청크가 된다. */
function sseResponse(pieces: string[], opts: { holdOpen?: boolean } = {}): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      for (const piece of pieces) {
        const frame = { choices: [{ delta: { content: piece }, finish_reason: null }] };
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(frame)}\n\n`));
        await new Promise((r) => setTimeout(r, 1));
      }
      if (opts.holdOpen) return; // 절대 닫지 않음 → abort 로만 끝난다
      controller.enqueue(encoder.encode("data: [DONE]\n\n"));
      controller.close();
    },
  });
  return new Response(stream, { status: 200 });
}

/** 서버가 사고 과정을 별도 필드(`reasoning_content`)로 뽑아 보내는 경우. */
function reasoningOnlySse(pieces: string[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const piece of pieces) {
        const frame = {
          choices: [{ delta: { reasoning_content: piece }, finish_reason: null }],
        };
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(frame)}\n\n`));
      }
      controller.enqueue(encoder.encode("data: [DONE]\n\n"));
      controller.close();
    },
  });
  return new Response(stream, { status: 200 });
}

beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  lastInit = undefined;
});

describe("agentStepStream", () => {
  it("JSON 이 다 오기 전에 finalAnswer 를 토큰으로 흘린다", async () => {
    const { agentStepStream } = await import("./llm-client");

    // 모델이 JSON 을 조각내어 뱉는 상황
    const pieces = [
      '{"thought":"인사',
      '한다","tool":"none"',
      ',"finalAnswer":"안녕',
      "하세요 ",
      '🐱"}',
    ];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
      lastInit = init;
      return sseResponse(pieces);
    }));

    const deltas: string[] = [];
    const thinking: string[] = [];
    let parsed: unknown;
    for await (const ev of agentStepStream([{ role: "user", content: "안녕" }], "안녕")) {
      if (ev.type === "thinking") thinking.push(ev.text);
      else if (ev.type === "delta") deltas.push(ev.text);
      else parsed = ev.parsed;
    }

    // 여러 번에 걸쳐 흘러나왔어야 한다 (한 방에 덤프된 게 아니라)
    expect(deltas.length).toBeGreaterThan(1);
    expect(deltas.join("")).toBe("안녕하세요 🐱");
    // thought 도 finalAnswer 보다 먼저 스트리밍됐어야 한다
    expect(thinking.join("")).toBe("인사한다");
    expect(parsed).toMatchObject({ tool: "none", finalAnswer: "안녕하세요 🐱" });
  });

  it("스트리밍 요청에 stream:true 와 signal 이 실린다", async () => {
    const { agentStepStream } = await import("./llm-client");
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
      lastInit = init;
      return sseResponse(['{"tool":"none","finalAnswer":"x"}']);
    }));

    const ctrl = new AbortController();
    const past = { role: "assistant" as const, content: "답", ran: { text: "답", calls: [] } };
    for await (const _ of agentStepStream([{ role: "user", content: "hi" }, past], "hi", "", undefined, ctrl.signal)) {
      // drain
    }

    expect(lastInit?.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(String(lastInit?.body)).stream).toBe(true);
    // 지난 답의 도구 기록(ran)은 AgentContext 가 펴서 쓰는 것 — 서버로는 안 간다
    expect(String(lastInit?.body)).not.toContain('"ran"');
  });

  it("stop 하면 진행 중인 fetch 가 실제로 취소된다", async () => {
    const { agentStepStream } = await import("./llm-client");

    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
      lastInit = init;
      // 절대 스스로 끝나지 않는 스트림
      return sseResponse(['{"finalAnswer":"영원히'], { holdOpen: true });
    }));

    const ctrl = new AbortController();
    const gen = agentStepStream([{ role: "user", content: "hi" }], "hi", "", undefined, ctrl.signal);

    const first = await gen.next();
    expect(first.value).toMatchObject({ type: "delta" });

    ctrl.abort();
    // signal 이 fetch 에 전달됐으므로 abort 된 상태여야 한다
    expect((lastInit?.signal as AbortSignal).aborted).toBe(true);

    // generator 를 닫으면 finally 가 돌아 reader 가 정리된다
    await gen.return(undefined as never);
  });

  it("grammar 출력이 reasoning_content 로만 와도 파싱한다", async () => {
    // `--reasoning-format` 이 none 이 아닌 서버는 grammar 로 강제한 JSON 을 통째로
    // reasoning_content 에 싣고 content 는 비운다. 이걸 못 받으면 루프가 죽는다.
    const { agentStepStream } = await import("./llm-client");
    vi.stubGlobal("fetch", vi.fn(async () =>
      reasoningOnlySse([`{"thought":"조회","tool":"todo.list",`, `"params":{}}`])
    ));

    const events = [];
    for await (const ev of agentStepStream([{ role: "user", content: "할 일" }])) {
      events.push(ev);
    }

    const parsed = events.find((e) => e.type === "parsed");
    expect(parsed).toMatchObject({ parsed: { tool: "todo.list", params: {} } });
    // 사고 과정은 "생각 중" 표시로 흘러야 한다.
    expect(events.some((e) => e.type === "thinking")).toBe(true);
  });

  it("닫히지 않은 <think> 뒤의 출력을 버리지 않는다", async () => {
    // `--reasoning-format none` 서버는 템플릿이 <think> 를 미리 넣어준다. grammar 로
    // JSON 을 강제하면 모델은 </think> 를 낼 수 없어(JSON 이 아니니까) 태그가 끝내
    // 안 닫힌다. 예전엔 그 뒤 전체를 버려서 툴 호출이 통째로 사라졌다.
    const { agentStepStream } = await import("./llm-client");
    vi.stubGlobal("fetch", vi.fn(async () =>
      sseResponse(["<think>\n", '{"thought":"조회",', '"tool":"todo.list","params":{}}'])
    ));

    const events = [];
    for await (const ev of agentStepStream([{ role: "user", content: "할 일" }])) {
      events.push(ev);
    }

    const parsed = events.find((e) => e.type === "parsed");
    expect(parsed).toMatchObject({ parsed: { tool: "todo.list" } });
  });

  it("정상적으로 닫힌 <think> 는 답변에서 빠진다", async () => {
    const { agentStepStream } = await import("./llm-client");
    vi.stubGlobal("fetch", vi.fn(async () =>
      sseResponse(["<think>고민</think>", '{"tool":"none","finalAnswer":"안녕"}'])
    ));

    const events = [];
    for await (const ev of agentStepStream([{ role: "user", content: "hi" }])) {
      events.push(ev);
    }

    const parsed = events.find((e) => e.type === "parsed");
    expect(parsed).toMatchObject({ parsed: { finalAnswer: "안녕" } });
    // 사고 과정은 답변이 아니라 thinking 으로 나가야 한다.
    const answer = events.filter((e) => e.type === "delta").map((e) => e.text).join("");
    expect(answer).not.toContain("고민");
  });

  it("<think> 태그가 청크 경계에 걸쳐도 알아본다", async () => {
    const { agentStepStream } = await import("./llm-client");
    vi.stubGlobal("fetch", vi.fn(async () =>
      sseResponse(["<thi", "nk>숨김</thi", "nk>", '{"tool":"none","finalAnswer":"끝"}'])
    ));

    const events = [];
    for await (const ev of agentStepStream([{ role: "user", content: "hi" }])) {
      events.push(ev);
    }

    expect(events.find((e) => e.type === "parsed")).toMatchObject({
      parsed: { finalAnswer: "끝" },
    });
    const answer = events.filter((e) => e.type === "delta").map((e) => e.text).join("");
    expect(answer).not.toContain("숨김");
  });
});

describe("fetchStream", () => {
  it("Claude 전송 계층이 끝에 싣는 블록 원본을 raw 로 넘긴다 — 다음 턴에 그대로 돌려보낸다", async () => {
    const { fetchStream } = await import("./llm-client");
    const raw = [{ type: "thinking", thinking: "", signature: "sig" }];
    const encoder = new TextEncoder();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(encoder.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: "야옹" }, finish_reason: "stop" }] })}\n\n`));
        c.enqueue(encoder.encode(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 }, anthropic_content: raw })}\n\n`));
        c.enqueue(encoder.encode("data: [DONE]\n\n"));
        c.close();
      },
    }), { status: 200 })));

    const chunks = [];
    for await (const ch of fetchStream([{ role: "user", content: "hi" }])) chunks.push(ch);
    expect(chunks.find((c) => c.raw)?.raw).toEqual(raw);
    expect(chunks.map((c) => c.content).join("")).toBe("야옹");
  });
});

describe("생성 속도(tok/s)", () => {
  /** 조각들 뒤에 usage 청크를 붙인 SSE. timings 를 주면 llama.cpp, 안 주면 Claude 같은 클라우드 모양 */
  function usageSse(pieces: string[], usage: Record<string, number>, timings?: Record<string, number>): Response {
    const enc = new TextEncoder();
    const frames = [
      ...pieces.map((p) => ({ choices: [{ delta: { content: p }, finish_reason: null }] })),
      { choices: [], usage, ...(timings ? { timings } : {}) },
    ];
    return new Response(frames.map((f) => `data: ${JSON.stringify(f)}\n\n`).join("") + "data: [DONE]\n\n", { status: 200 });
  }

  async function usageOf(res: Response) {
    const { fetchStream } = await import("./llm-client");
    vi.stubGlobal("fetch", vi.fn(async () => res));
    // 첫 조각 1000ms, 다음 조각마다 +500ms
    let t = 500;
    vi.spyOn(performance, "now").mockImplementation(() => (t += 500));
    const seen: unknown[][] = [];
    for await (const ch of fetchStream([{ role: "user", content: "hi" }], {}, (...a) => seen.push(a))) if (ch.done) break;
    return seen;
  }

  it("클라우드(usage 만, timings 없음)면 출력 토큰 ÷ 첫 조각~마지막 조각 시간으로 잰다", async () => {
    const { measuredTps } = await import("./agent-loop");
    const seen = await usageOf(usageSse(["야", "옹", "!"], { prompt_tokens: 10, completion_tokens: 30, total_tokens: 40 }));
    expect(seen).toEqual([[10, undefined, { tokens: 30, ms: 1000 }]]);
    expect(measuredTps({ tokens: 30, ms: 1000 })).toBe(30);
    // 여러 호출이면 토큰 합 ÷ 생성 시간 합
    expect(measuredTps({ tokens: 30 + 10, ms: 1000 + 1000 })).toBe(20);
  });

  it("못 잴 때는 재지 않는다: 조각이 한꺼번에 몰려와 구간이 짧거나, 속도가 생성 속도로 볼 수 없을 만큼 빠르면(2026-12-08 — 71090.9 tok/s)", async () => {
    const { genMeasure } = await import("./llm-client");
    expect(genMeasure(30, 1000, 2000)).toEqual({ tokens: 30, ms: 1000 });
    expect(genMeasure(1200, 1000, 1017)).toBeUndefined(); // 몰려온 조각: 17ms
    expect(genMeasure(2000, 1000, 1500)).toBeUndefined(); // 4000 tok/s
    expect(genMeasure(0, 1000, 3000)).toBeUndefined();
    expect(genMeasure(400, 1000, 2000)).toEqual({ tokens: 400, ms: 1000 });
  });

  it("Claude: 전송 계층이 잰 호출별 생성량(predicted_n·predicted_ms)을 쓰고, 도구를 여러 번 부른 답은 토큰 합 ÷ 생성 시간 합", async () => {
    const { measuredTps } = await import("./agent-loop");
    // 조각은 다 몰려왔지만(첫~끝 0초에 가깝다) 전송 계층이 잰 값이 있다
    const seen = await usageOf(usageSse(["야"], { prompt_tokens: 10, completion_tokens: 1000, total_tokens: 1010 }, { predicted_n: 1000, predicted_ms: 10_000 }));
    expect(seen).toEqual([[10, undefined, { tokens: 1000, ms: 10_000 }]]);
    // 도구 둘(생각이 긴 차례) + 마지막 답: 1000/10s, 600/7s, 300/3s → 1900/20s = 95 tok/s
    expect(measuredTps({ tokens: 1000 + 600 + 300, ms: 10_000 + 7_000 + 3_000 })).toBe(95);
  });

  it("서버가 속도를 주면(llama.cpp) 그 값만, 출력 토큰 수가 없으면 재지 않는다", async () => {
    expect(await usageOf(usageSse(["a", "b"], { prompt_tokens: 5, completion_tokens: 8, total_tokens: 13 }, { predicted_per_second: 42.5 })))
      .toEqual([[5, 42.5, undefined]]);
    expect(await usageOf(usageSse(["a", "b"], { prompt_tokens: 5, completion_tokens: 0, total_tokens: 5 })))
      .toEqual([[5, undefined, undefined]]);
  });
});
