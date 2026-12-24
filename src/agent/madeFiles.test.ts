// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import type { AgentStep, AgentTurn, LoopEvent } from "./types";

/**
 * 코드 실행이 만든 파일(docs/neko-chat-files.md §1): 본문은 step 에만 담아 답의 카드가 되고, 모델에게는 이름만 간다.
 * 도구 설명은 출력 폴더 대신 카드를 말하고 길어지지 않는다. 백엔드·모델은 흉내
 */
const HTML = "data:text/html;base64,PHA+aGk8L3A+";
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (cmd: string) => cmd === "code_exec"
    ? { stdout: "", stderr: "", exit_code: 0, truncated: false, files: [
      { name: "page.html", mime: "text/html", size: 9, data: HTML, path: "/out/page.html" },
      { name: "big.bin", mime: "application/octet-stream", size: 2_000_000, data: "", path: "/out/big.bin" },
    ] }
    : null),
}));
vi.mock("../api/tauri", async (orig) => ({ ...(await orig<object>()), execHistoryApi: { save: vi.fn(async () => {}) } }));
vi.mock("./llm-client", () => ({
  getModelContextLength: () => 64_000,
  agentContextPrefix: () => "",
  agentTurnStream: async function* () { yield { type: "turn" as const, turn: next() }; },
  chatStream: async function* () { yield { content: "정리", done: true }; },
}));
let turn = 0;
const next = (): AgentTurn => (turn++ === 0
  ? { text: "", toolCalls: [{ id: "c0", name: "code.exec", params: { code: "open('page.html','w')", language: "python" } }] }
  : { text: "만들었어", toolCalls: [] });

import { getTool } from "./tool-registry";
import { setAutoApprove } from "./loop/permissions";

describe("만든 파일", () => {
  it("본문은 step.madeFiles 로(답 카드), 결과·요약에는 이름만 — 너무 큰 것은 경로로 알린다", async () => {
    setAutoApprove(true);
    const { runAgentLoop } = await import("./agent-loop");
    const done: AgentStep[] = [];
    for await (const ev of runAgentLoop("만들어 줘", []) as AsyncGenerator<LoopEvent>) {
      if (ev.type === "confirm_needed") ev.resolve("allow_once");
      if (ev.type === "step_done" && ev.step.tool === "code.exec") done.push(ev.step);
    }
    const [s] = done;
    expect(s.madeFiles).toEqual([{ name: "page.html", mime: "text/html", size: 9, data: HTML, path: "/out/page.html" }]);
    expect((s.result as { files: string[] }).files).toEqual(["page.html", "big.bin"]);
    expect(s.summary).toContain("만든 파일(답 밑에 카드로 붙는다): page.html");
    expect(s.summary).toContain("카드로 못 붙인 큰 파일(1MB 넘음): /out/big.bin");
    expect(JSON.stringify(s.result) + s.summary).not.toContain("base64");
  });

  it("코드 실행 설명: 출력 폴더 안내 대신 카드, 전보다 길지 않다", () => {
    const d = getTool("code.exec").description;
    expect(d).not.toMatch(/nekodesk|출력 폴더/);
    expect(d).toContain("카드로 붙는다");
    expect(d.length).toBeLessThanOrEqual(367); // 바꾸기 전 맥 설명 길이
  });
});
