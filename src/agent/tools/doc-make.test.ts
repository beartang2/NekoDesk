// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke, Channel: class { onmessage: (e: unknown) => void = () => {}; } }));

import { docMake, docMakePreview, outputFileIds, resultName } from "./doc-make";
import { DOC_MAKE_GATE, getAllTools, getTool } from "../tool-registry";
import { rememberDoc } from "../../lib/docs";
import { useSettingsStore } from "../../stores/settingsStore";
import { useClaudeBudget } from "../../stores/claudeBudget";
import { claudeUrl } from "../../lib/claude-models";

const local = useSettingsStore.getState().llmUrl;
const HASH = "a".repeat(64);

const reply = (content: unknown[], stop_reason = "end_turn", container?: string) => ({
  id: "m1", type: "message", role: "assistant", model: "claude-sonnet-5-5", content, stop_reason,
  usage: { input_tokens: 20_000, output_tokens: 3_000 },
  ...(container ? { container: { id: container, expires_at: "2026-12-06T12:00:00Z" } } : {}),
});
const ran = (...fileIds: string[]) => ({
  type: "bash_code_execution_tool_result", tool_use_id: "srvtoolu_1",
  content: { type: "bash_code_execution_result", stdout: "", stderr: "", return_code: 0, content: fileIds.map((file_id) => ({ type: "bash_code_execution_output", file_id })) },
});

/** Rust 흉내: claude_proxy 는 차례로 답하고, 파일 명령은 기록만 한다 */
function backend(answers: unknown[]) {
  const sent: Record<string, unknown>[] = [];
  invoke.mockImplementation(async (cmd: string, args: Record<string, unknown>) => {
    if (cmd === "claude_proxy") {
      sent.push(JSON.parse(args.body as string));
      const body = answers.shift() ?? { type: "error", error: { message: "no more" } };
      const ch = args.onEvent as { onmessage: (e: unknown) => void };
      queueMicrotask(() => {
        ch.onmessage({ event: "head", data: { status: 200, headers: [["content-type", "application/json"]] } });
        ch.onmessage({ event: "chunk", data: { text: JSON.stringify(body) } });
        ch.onmessage({ event: "end" });
      });
      return;
    }
    if (cmd === "claude_files_cleanup") return 0;
    if (cmd === "claude_file_upload") return `file_up${(args.hash as string).slice(0, 1)}`;
    if (cmd === "claude_file_download") return { hash: "b".repeat(64), kind: "docx", parts: 0, name: "report_v2.docx", size: 1234 };
    return undefined;
  });
  return sent;
}
const calls = (cmd: string) => invoke.mock.calls.filter(([c]) => c === cmd).map(([, a]) => a);

beforeEach(() => {
  invoke.mockReset();
  useSettingsStore.setState({ llmUrl: claudeUrl("claude-opus-5-5") });
  useClaudeBudget.setState({ usage: { ...useClaudeBudget.getState().usage, spentUsd: 0, requests: 0 } });
  rememberDoc("보고서.docx", { hash: HASH, kind: "docx", parts: 0 });
});
afterEach(() => useSettingsStore.setState({ llmUrl: local }));

describe("doc.make", () => {
  it("원본을 올리고, pause_turn 이면 같은 컨테이너로 이어 보내고, 만든 파일을 받아 '(네코 수정)' 이름으로 돌려주고, 올린 것·만든 것을 지운다", async () => {
    const sent = backend([reply([ran("file_out1")], "pause_turn", "container_1"), reply([{ type: "text", text: "표에 합계 열을 더했어." }])]);
    const r = await docMake({ task: "표에 합계 열을 더해 줘", files: ["보고서.docx"], format: "docx" });

    expect(calls("claude_file_upload")).toEqual([{ hash: HASH, name: "보고서.docx", asText: false }]);
    expect(sent[0].model).toBe("claude-sonnet-5-5");
    expect(sent[0].container).toEqual({ skills: [{ type: "anthropic", skill_id: "docx", version: "latest" }] });
    expect(sent[0].tools).toEqual([{ type: "code_execution_20260521", name: "code_execution" }]);
    const first = (sent[0].messages as { content: { type: string; file_id?: string }[] }[])[0].content;
    expect(first[0]).toEqual({ type: "container_upload", file_id: "file_upa" });
    expect(String(sent[0].system)).toContain("자료");
    // 이어 보내기: 같은 컨테이너, 같은 스킬, 멈춘 답을 그대로 붙인다
    expect(sent[1].container).toEqual({ id: "container_1", skills: [{ type: "anthropic", skill_id: "docx", version: "latest" }] });
    expect((sent[1].messages as unknown[]).length).toBe(2);

    expect(calls("claude_file_remember")).toEqual([{ id: "file_out1" }]);
    expect(calls("claude_file_download")).toEqual([{ id: "file_out1" }]);
    expect(r.files).toEqual([{ hash: "b".repeat(64), kind: "docx", parts: 0, name: "보고서 (네코 수정).docx", size: 1234 }]);
    expect(r.summary).toBe("표에 합계 열을 더했어.");
    expect(calls("claude_file_delete").map((a) => a!.id).sort()).toEqual(["file_out1", "file_upa"]);
    expect(useClaudeBudget.getState().usage.requests).toBe(1);
    expect(useClaudeBudget.getState().usage.spentUsd).toBeGreaterThan(0);
  });

  it("한글(HWPX)은 바꾼 글을 올려 Word 로 만들고, 그렇다고 알린다", async () => {
    rememberDoc("계획서.hwpx", { hash: "c".repeat(64), kind: "hwpx", parts: 1 });
    backend([reply([ran("file_out2"), { type: "text", text: "Word 로 옮겼어." }])]);
    const r = await docMake({ task: "오타를 고쳐 줘", files: ["계획서.hwpx"], format: "docx" });
    expect(calls("claude_file_upload")).toEqual([{ hash: "c".repeat(64), name: "계획서.hwpx", asText: true }]);
    expect(r.files[0].name).toBe("계획서 (네코 수정).docx");
    expect(r.notes.join(" ")).toContain("Word");
  });

  it("거절·결과 없음은 사용자에게 보일 한 줄로 실패하고, 그래도 올린 것은 지운다", async () => {
    backend([reply([], "refusal")]);
    await expect(docMake({ task: "x", files: ["보고서.docx"], format: "docx" })).rejects.toThrow("거절");
    expect(calls("claude_file_delete")).toEqual([{ id: "file_upa" }]);
    invoke.mockReset();
    backend([reply([{ type: "text", text: "다 했어" }])]);
    await expect(docMake({ task: "x", files: [], format: "xlsx" })).rejects.toThrow("결과 파일");
  });

  it("없는 첨부·Claude 가 아닌 프로필은 보내지 않는다", async () => {
    backend([]);
    await expect(docMake({ task: "x", files: ["없는.docx"], format: "docx" })).rejects.toThrow("없어");
    useSettingsStore.setState({ llmUrl: local });
    await expect(docMake({ task: "x", files: [], format: "docx" })).rejects.toThrow("Claude 프로필");
    expect(calls("claude_proxy")).toEqual([]);
    expect(calls("claude_file_upload")).toEqual([]);
  });

  it("도구: 스위치(만든 파일을 답에 붙이는 길이 붙어 켬)가 켜지고 Claude 프로필일 때만 보이고, 확인받지 않으면 보내지 않는다", async () => {
    expect(DOC_MAKE_GATE.on).toBe(true);
    DOC_MAKE_GATE.on = false;
    expect(getAllTools().some((t) => t.name === "doc.make")).toBe(false);
    DOC_MAKE_GATE.on = true;
    expect(getAllTools().some((t) => t.name === "doc.make")).toBe(true);
    useSettingsStore.setState({ llmUrl: local });
    expect(getAllTools().some((t) => t.name === "doc.make")).toBe(false);
    useSettingsStore.setState({ llmUrl: claudeUrl("claude-opus-5-5") });
    await expect(getTool("doc.make").execute({ task: "x", files: [], format: "docx" })).rejects.toThrow("확인");
    expect(invoke).not.toHaveBeenCalled();
  });

  it("이름 규칙·만든 파일 id 모으기·확인 창 글", () => {
    const taken = new Set<string>();
    expect(resultName("out.xlsx", ["가계부.xlsx"], undefined, taken)).toBe("가계부 (네코 수정).xlsx");
    expect(resultName("out.xlsx", ["가계부.xlsx"], undefined, taken)).toBe("가계부 (네코 수정 2).xlsx");
    expect(resultName("deck.pptx", [], "발표: 1/2", new Set())).toBe("발표_ 1_2.pptx");
    expect(resultName("deck.pptx", [], undefined, new Set())).toBe("deck.pptx");
    expect(outputFileIds([ran("f1", "f2"), ran("f2"), { type: "text", text: "x" }] as never)).toEqual(["f1", "f2"]);
    const preview = docMakePreview({ task: "합계 열 추가", files: ["보고서.docx"], format: "docx" });
    expect(preview).toContain("보고서.docx");
    expect(preview).toContain("30일");
  });
});
