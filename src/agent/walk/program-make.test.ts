// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import type { LlmMessage } from "../types";

/** 공부 산책의 만들기·확인·고치기(모의 모델·모의 확인). 실제 상자는 맥 빌드에서 점검기로 본다 */
const { completion, check } = vi.hoisted(() => ({ completion: vi.fn(), check: vi.fn() }));
vi.mock("../llm-client", () => ({ fetchCompletionMessage: (...a: unknown[]) => completion(...a) }));
vi.mock("../../lib/sandbox/progBox", async (orig) => ({ ...(await orig<typeof import("../../lib/sandbox/progBox")>()), checkProgram: (...a: unknown[]) => check(...a) }));
vi.mock("../../api/tauri", () => ({ settingsApi: { get: vi.fn(async () => null), set: vi.fn() }, giftsApi: { add: vi.fn(), patch: vi.fn(), remove: vi.fn() } }));

import { makeProgram, pickSources, studyTask } from "./program-make";

const tool = (name: string, params: Record<string, unknown>) => ({ text: "", reasoning: "", toolCalls: [{ id: "t", name, params }] });
const READ = [{ url: "https://paper.test/a", title: "원문 A" }, { url: "https://docs.test/b", title: "문서 B" }];
const MADE = { title: "물결", about: "물결이 퍼지는 모양", how: "눌러서 물결", study: "읽은 것 정리", code: "app.print(1)", sources: ["https://docs.test/b#x", "https://evil.test/"] };
const input = { topic: "물결 방정식", notes: "노트", read: READ, made: ["별자리"] };

beforeEach(() => { completion.mockReset(); check.mockReset(); });

describe("공부 과제 글", () => {
  it("주제 한 줄 + 원칙만(네코 이름·성격·기억 없음), 주제가 없으면 스스로 고르라고", () => {
    const t = studyTask("물결 방정식");
    expect(t.split("\n")[0]).toBe("공부할 주제: 물결 방정식");
    expect(t).toContain("web.scrape 로 원문을 읽는다");
    expect(t).toContain("PDF 는 읽을 수 없다");
    expect(t).not.toMatch(/고양이|성격|기억/);
    expect(studyTask(null).split("\n")[0]).toContain("네가 골라");
  });
});

describe("만들기·확인·고치기", () => {
  it("한 번에 통과: 노트·읽은 주소·전에 만든 것만 싣고, 출처는 실제로 읽은 것만(제목은 읽은 페이지 것)", async () => {
    completion.mockResolvedValueOnce(tool("program_make", MADE));
    check.mockResolvedValueOnce({ ok: true, gl: true });
    const r = await makeProgram(input);
    expect(r.ok && r.title).toBe("물결");
    if (!r.ok) return;
    expect(r.program).toMatchObject({ v: 1, code: "app.print(1)", gl: true, topic: "물결 방정식", about: "물결이 퍼지는 모양", how: "눌러서 물결", study: "읽은 것 정리" });
    expect(r.program.sources).toEqual([{ url: "https://docs.test/b", title: "문서 B" }]);
    const [msgs, params] = completion.mock.calls[0] as [LlmMessage[], Record<string, unknown>];
    expect(msgs[0].content).toContain("app.frame(fn)"); // knowledge/program.md
    expect(msgs[1].content).toContain("공부 노트:\n노트");
    expect(msgs[1].content).toContain("- https://paper.test/a — 원문 A");
    expect(msgs[1].content).toContain("- 별자리");
    expect(params).toMatchObject({ max_tokens: 24_000, timeoutMs: 600_000 });
    expect(completion).toHaveBeenCalledTimes(1);
  });

  it("확인에서 오류면 보고(줄·앞뒤 줄·어디서)를 주고 한 번만 고친다 — 고친 것이 통과하면 그 코드", async () => {
    completion
      .mockResolvedValueOnce(tool("program_make", { ...MADE, code: "a\nb\nc" }))
      .mockResolvedValueOnce(tool("program_fix", { code: "fixed()", fixed: "b 를 고침" }));
    check
      .mockResolvedValueOnce({ ok: false, kind: "error", message: "ReferenceError: b", line: 2, during: "누르기(90,72)" })
      .mockResolvedValueOnce({ ok: true, gl: false });
    const r = await makeProgram(input);
    expect(r.ok && r.program.code).toBe("fixed()");
    const fixMsg = (completion.mock.calls[1][0] as LlmMessage[])[1].content as string;
    expect(fixMsg).toContain("종류: 예외\n메시지: ReferenceError: b\n줄: 2");
    expect(fixMsg).toContain(">2 | b");
    expect(fixMsg).toContain("어디서: 누르기(90,72)");
    expect(check.mock.calls.map((c) => c[0])).toEqual(["a\nb\nc", "fixed()"]);
  });

  it("고쳐도 안 되면 실패(두 번 고치지 않는다), 고친 답이 없어도 실패", async () => {
    completion.mockResolvedValueOnce(tool("program_make", MADE)).mockResolvedValueOnce(tool("program_fix", { code: "x", fixed: "" }));
    check.mockResolvedValue({ ok: false, kind: "hang", message: "2초 동안 답이 없다" });
    expect(await makeProgram(input)).toEqual({ ok: false, why: "확인 실패 멈춤" });
    expect(completion).toHaveBeenCalledTimes(2);
    completion.mockReset();
    completion.mockResolvedValueOnce(tool("program_make", MADE)).mockResolvedValueOnce({ text: "", reasoning: "", toolCalls: [] });
    expect(await makeProgram(input)).toEqual({ ok: false, why: "확인 실패 멈춤(고친 답 없음)" });
  });

  it("읽은 출처가 없으면 모델을 안 부른다. 코드가 비면 실패. 끊기면 실패", async () => {
    expect(await makeProgram({ ...input, read: [] })).toEqual({ ok: false, why: "실제로 읽은 출처 없음" });
    expect(completion).not.toHaveBeenCalled();
    completion.mockResolvedValueOnce(tool("program_make", { ...MADE, code: " " }));
    expect(await makeProgram(input)).toEqual({ ok: false, why: "만들기 답 없음" });
    const ac = new AbortController();
    completion.mockImplementationOnce(async () => { ac.abort(); return tool("program_make", MADE); });
    expect(await makeProgram(input, ac.signal)).toEqual({ ok: false, why: "끊김" });
    expect(check).not.toHaveBeenCalled();
  });

  it("주제를 못 골랐으면(하위 에이전트가 고름) 주제 줄 없이, 프로그램 주제는 이름으로", async () => {
    completion.mockResolvedValueOnce(tool("program_make", MADE));
    check.mockResolvedValueOnce({ ok: true, gl: false });
    const r = await makeProgram({ ...input, topic: "" });
    expect((completion.mock.calls[0][0] as LlmMessage[])[1].content).not.toContain("주제:");
    expect(r.ok && r.program.topic).toBe("물결");
  });

  it("출처: 모델이 쓴 것 중 읽은 것만, 하나도 안 맞으면 읽은 것 전부(겹친 주소는 하나, 8개까지)", () => {
    expect(pickSources(["https://nowhere.test/"], READ)).toEqual(READ);
    const many = Array.from({ length: 10 }, (_, i) => ({ url: `https://s${i}.test/`, title: "" }));
    expect(pickSources(undefined, [...many, many[0]])).toHaveLength(8);
    expect(pickSources(["https://paper.test/a", "https://paper.test/a/"], READ)).toEqual([READ[0]]);
  });
});
