// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { AgentStep, LoopEvent } from "../agent/types";

/**
 * 네코가 일하는 사이 보낸 말이 어떻게 되는지 본다. 모델은 부르지 않는다 —
 * 루프를 대본대로 흘려보내는 가짜로 바꾼다.
 */
const save = vi.fn(async (..._args: unknown[]) => {});
vi.mock("../api/tauri", () => ({ conversationApi: { save: (...args: unknown[]) => save(...args) }, sessionApi: { list: async () => [], read: async () => {}, put: async () => {} } }));
vi.mock("../lib/notify", () => ({ notifyIfAway: vi.fn(), toNotificationBody: (s: string) => s }));

type Take = () => unknown[];
type Script = (take: Take, signal: AbortSignal) => AsyncGenerator<LoopEvent>;
const scripts: Script[] = [];
const loopInputs: string[] = [];
const loopHistories: unknown[] = [];
vi.mock("../agent/agent-loop", () => ({
  runAgentLoop: (input: string, history: unknown, _c: unknown, signal: AbortSignal, take: Take) => {
    loopInputs.push(input);
    loopHistories.push(history);
    return scripts.shift()!(take, signal);
  },
}));

import { useAgentPool } from "./useAgentLoop";
import { useMessageStore } from "../stores/messageStore";
import { useNekoSessions } from "../neko/director/stores";

const step = (id: number): AgentStep => ({
  id, thought: "", tool: "todo.list", params: {}, result: null, summary: "할 일 없음", status: "done",
});

function gate() {
  let open!: () => void;
  const opened = new Promise<void>((resolve) => { open = resolve; });
  return { open, opened };
}

const shown = () => useMessageStore.getState().get("s").map((m) => [m.role, m.content]);

beforeEach(() => {
  scripts.length = 0;
  loopInputs.length = 0;
  loopHistories.length = 0;
  save.mockClear();
  useMessageStore.setState({ messages: {} });
});

describe("대화 기록", () => {
  it("방금 보낸 말은 기록에 다시 싣지 않는다 — 루프가 현재 요청으로 따로 싣는다", async () => {
    for (const answer of ["첫 답", "둘째 답"]) {
      scripts.push(async function* () {
        yield { type: "done", answer, steps: [] };
      });
    }
    const { result } = renderHook(() => useAgentPool());
    await act(async () => { await result.current.sendMessage("s", "첫 질문"); });
    await act(async () => { await result.current.sendMessage("s", "둘째 질문"); });

    expect(loopHistories).toEqual([
      [],
      [{ role: "user", content: "첫 질문" }, { role: "assistant", content: "첫 답" }],
    ]);
  });
});

describe("감정 태그", () => {
  it("채팅 답의 감정은 네코 표정으로 가고(꼴이 흐트러져도), 화면·저장 글에선 빠진다", async () => {
    const dispatch = vi.spyOn(useNekoSessions.getState(), "dispatch");
    const answer = "다 했어\n\n[[pet_state: Proud]";
    scripts.push(async function* () {
      yield { type: "streaming_token", token: answer };
      yield { type: "done", answer, steps: [] };
    });
    const { result } = renderHook(() => useAgentPool());
    await act(async () => { await result.current.sendMessage("s", "해 줘"); });
    expect(dispatch).toHaveBeenCalledWith("s", { type: "done", petState: "proud" });
    expect(shown()).toEqual([["user", "해 줘"], ["assistant", "다 했어"]]);
    expect(save).toHaveBeenCalledWith("s", "assistant", "다 했어", undefined, expect.any(String));
    dispatch.mockRestore();
  });
});

describe("사진을 빼고 보냈을 때", () => {
  it("그림을 못 받는 것으로 아는 서버면 답 칸의 안내로 알린다 — 본 것처럼 읽히지 않게", async () => {
    localStorage.setItem("nekodesk_llm_url", "https://llm.example.com");
    localStorage.setItem("nekodesk_no_image_servers", JSON.stringify(["https://llm.example.com"]));
    for (let i = 0; i < 2; i++) scripts.push(async function* () { yield { type: "done", answer: "응", steps: [] }; });
    const { result } = renderHook(() => useAgentPool());
    const pic = { name: "a.png", type: "image/png", size: 4, content: "", dataUrl: "data:image/png;base64,AAAA" };
    await act(async () => { await result.current.sendMessage("s", "이거 봐", [pic]); });
    await act(async () => { await result.current.sendMessage("s", "글만"); });
    const notes = useMessageStore.getState().get("s").filter((m) => m.role === "assistant").map((m) => m.notice);
    expect(notes).toEqual(["이 모델은 사진을 못 봐서 빼고 보냈어", undefined]);
    localStorage.clear();
  });
});

describe("문서 고치기 결과 파일", () => {
  it("이번 답의 도구가 만든 파일(step.outputFiles)을 답 칸의 첨부로 붙이고 저장한다(docs/neko-office-docs.md §3)", async () => {
    const made = { ...step(1), tool: "doc.make", outputFiles: [{ hash: "h9", kind: "docx" as const, parts: 0, name: "보고서 (네코 수정).docx", size: 120 }] };
    scripts.push(async function* () { yield { type: "done", answer: "고쳤어", steps: [made] }; });
    const { result } = renderHook(() => useAgentPool());
    await act(async () => { await result.current.sendMessage("s", "고쳐 줘"); });
    const m = useMessageStore.getState().get("s").find((x) => x.role === "assistant")!;
    expect(m.attachments).toEqual([{ name: "보고서 (네코 수정).docx", size: 120, type: expect.stringContaining("wordprocessingml"), content: "", doc: { hash: "h9", kind: "docx", parts: 0 } }]);
    const saved = save.mock.calls.find((c) => c[1] === "assistant")!;
    expect(JSON.parse(saved[3] as string)[0].doc).toEqual({ hash: "h9", kind: "docx", parts: 0 });
  });
});

describe("그림 제목", () => {
  it("그림을 그린 도구에 네코가 적은 제목을 그림과 같은 차례로 답 칸과 저장에 단다(없으면 빈 글)", async () => {
    const drew = (id: number, title?: string): AgentStep => ({ ...step(id), tool: "code.exec", params: title ? { code: "", title } : { code: "" }, imageDataUrl: `data:image/png;base64,${id}` });
    scripts.push(async function* () {
      yield { type: "done", answer: "다 그렸어", steps: [drew(1), { ...step(2) }, drew(3, " 창가 고양이 ")] };
    });
    const { result } = renderHook(() => useAgentPool());
    await act(async () => { await result.current.sendMessage("s", "고쳐 줘"); });
    const m = useMessageStore.getState().get("s").find((x) => x.role === "assistant")!;
    expect(m.images).toEqual(["data:image/png;base64,1", "data:image/png;base64,3"]);
    expect(m.imageTitles).toEqual(["", "창가 고양이"]);
    const meta = JSON.parse(save.mock.calls.find((c) => c[1] === "assistant")![4] as string);
    expect(meta.imageTitles).toEqual(["", "창가 고양이"]);
  });
});

describe("일하는 사이 보낸 말", () => {
  it("도구 사이에 읽히면 답 칸이 나뉜다 — 질문 뒤에 답이 온다", async () => {
    const tools = gate();
    let taken: unknown[] = [];
    scripts.push(async function* (take) {
      yield { type: "step_done", step: step(1) };
      await tools.opened; // 다음 도구가 도는 사이
      taken = take();
      yield { type: "user_interjected", stepCount: 1 };
      yield { type: "step_done", step: step(2) };
      yield { type: "streaming_token", token: "둘 다 봤어" };
      yield { type: "done", answer: "둘 다 봤어", steps: [step(1), step(2)] };
    });

    const { result } = renderHook(() => useAgentPool());
    let first!: Promise<void>;
    act(() => { first = result.current.sendMessage("s", "할 일 보여줘"); });
    await waitFor(() => expect(useMessageStore.getState().get("s")[1]?.steps).toHaveLength(1));

    await act(async () => { await result.current.sendMessage("s", "일정도 봐줘"); });
    // 새 요청으로 나가지 않고 줄만 선다. 대화에는 아직 없다.
    expect(result.current.queued("s").map((q) => q.userText)).toEqual(["일정도 봐줘"]);
    expect(loopInputs).toEqual(["할 일 보여줘"]);
    expect(shown()).toHaveLength(2);

    await act(async () => { tools.open(); await first; });

    expect(taken).toEqual(["일정도 봐줘"]);
    expect(result.current.queued("s")).toEqual([]);
    expect(shown()).toEqual([
      ["user", "할 일 보여줘"],
      ["assistant", ""],
      ["user", "일정도 봐줘"],
      ["assistant", "둘 다 봤어"],
    ]);
    const [, before, , after] = useMessageStore.getState().get("s");
    expect(before).toMatchObject({ isStreaming: false, steps: [{ id: 1 }] });
    expect(after).toMatchObject({ isStreaming: false, steps: [{ id: 2 }] });
    // 다시 열었을 때도 같은 순서여야 한다.
    expect(save.mock.calls.map((c) => [c[1], c[2]])).toEqual(shown());
    expect(loopInputs).toHaveLength(1);
  });

  it("끼울 틈 없이 답이 끝나면 다음 요청으로 나간다", async () => {
    const answer = gate();
    scripts.push(async function* () {
      await answer.opened;
      yield { type: "done", answer: "첫 답", steps: [] };
    });
    scripts.push(async function* () {
      yield { type: "done", answer: "둘째 답", steps: [] };
    });

    const { result } = renderHook(() => useAgentPool());
    let first!: Promise<void>;
    act(() => { first = result.current.sendMessage("s", "첫 질문"); });
    await act(async () => { await result.current.sendMessage("s", "나중 질문"); });
    expect(result.current.queued("s")).toHaveLength(1);

    await act(async () => { answer.open(); await first; });
    await waitFor(() => expect(shown()).toEqual([
      ["user", "첫 질문"],
      ["assistant", "첫 답"],
      ["user", "나중 질문"],
      ["assistant", "둘째 답"],
    ]));
    expect(loopInputs).toEqual(["첫 질문", "나중 질문"]);
    expect(result.current.queued("s")).toEqual([]);
    expect(result.current.isRunning("s")).toBe(false);
  });

  it("줄 선 말은 읽히기 전에 뺄 수 있다", async () => {
    const answer = gate();
    scripts.push(async function* () {
      await answer.opened;
      yield { type: "done", answer: "답", steps: [] };
    });

    const { result } = renderHook(() => useAgentPool());
    let first!: Promise<void>;
    act(() => { first = result.current.sendMessage("s", "질문"); });
    await act(async () => { await result.current.sendMessage("s", "잘못 보낸 말"); });
    act(() => result.current.cancelQueued("s", result.current.queued("s")[0].id));
    expect(result.current.queued("s")).toEqual([]);

    await act(async () => { answer.open(); await first; });
    expect(loopInputs).toEqual(["질문"]);
    expect(shown()).toEqual([["user", "질문"], ["assistant", "답"]]);
  });

  it("생각하는 중에 보내고 멈추면 기다리던 말이 바로 나간다", async () => {
    // 진짜 루프처럼 생각을 흘리다가, 멈추면(abort) 연결이 끊겨 조용히 끝난다.
    scripts.push(async function* (_take, signal) {
      yield { type: "thinking_token", token: "음…" };
      await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve()));
    });
    scripts.push(async function* () {
      yield { type: "done", answer: "새 답", steps: [] };
    });

    const { result } = renderHook(() => useAgentPool());
    let first!: Promise<void>;
    act(() => { first = result.current.sendMessage("s", "첫 질문"); });
    await act(async () => { await result.current.sendMessage("s", "기다리던 말"); });
    expect(result.current.queued("s")).toHaveLength(1);

    await act(async () => { result.current.stop("s"); await first; });
    await waitFor(() => expect(loopInputs).toEqual(["첫 질문", "기다리던 말"]));
    expect(result.current.queued("s")).toEqual([]);
    await waitFor(() => expect(shown().slice(-1)[0]).toEqual(["assistant", "새 답"]));
  });

  it("멈춘 루프가 바로 안 끝나도(도구가 도는 중 등) 기다리던 말은 멈추자마자 나간다", async () => {
    const tool = gate();
    scripts.push(async function* () {
      yield { type: "thinking_token", token: "음…" };
      await tool.opened; // 신호를 안 받는 일 — 멈춰도 이게 끝나야 루프가 끝난다
    });
    scripts.push(async function* () {
      yield { type: "done", answer: "새 답", steps: [] };
    });

    const { result } = renderHook(() => useAgentPool());
    let first!: Promise<void>;
    act(() => { first = result.current.sendMessage("s", "첫 질문"); });
    await act(async () => { await result.current.sendMessage("s", "기다리던 말"); });

    act(() => result.current.stop("s"));
    await waitFor(() => expect(loopInputs).toEqual(["첫 질문", "기다리던 말"]));
    expect(result.current.queued("s")).toEqual([]);
    await waitFor(() => expect(shown().slice(-1)[0]).toEqual(["assistant", "새 답"]));

    // 멈춘 루프가 나중에 끝나도 두 번 보내지 않는다.
    await act(async () => { tool.open(); await first; });
    expect(loopInputs).toEqual(["첫 질문", "기다리던 말"]);
  });
});

describe("답 도중 예외", () => {
  it("루프가 예외로 빠져나가도 '답하는 중'이 꺼진다", async () => {
    scripts.push(async function* () {
      yield { type: "streaming_token", token: "가다가" };
      throw new Error("끊김");
    });
    const { result } = renderHook(() => useAgentPool());
    await act(async () => { await result.current.sendMessage("s", "질문").catch(() => {}); });
    expect(result.current.isRunning("s")).toBe(false);
  });

  it("그새 새 요청이 시작됐으면 그 요청의 '답하는 중'은 안 끈다", async () => {
    const fail = gate(), keep = gate();
    scripts.push(async function* () {
      await fail.opened;
      throw new Error("끊김");
    });
    scripts.push(async function* () {
      await keep.opened;
      yield { type: "done", answer: "새 답", steps: [] };
    });
    const { result } = renderHook(() => useAgentPool());
    let first!: Promise<void>;
    act(() => { first = result.current.sendMessage("s", "첫 질문").catch(() => {}); });
    act(() => result.current.stop("s"));
    let second!: Promise<void>;
    await act(async () => { second = result.current.sendMessage("s", "새 질문"); });
    await act(async () => { fail.open(); await first; });
    expect(result.current.isRunning("s")).toBe(true);
    await act(async () => { keep.open(); await second; });
    expect(result.current.isRunning("s")).toBe(false);
  });
});
