// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

/** 만든 파일 카드(docs/neko-chat-files.md §1): 답의 첨부로 본문과 같이 저장하고, 모델엔 이름만, 누르면 기기 훑어보기. 백엔드는 흉내 */
const h = vi.hoisted(() => ({ invoke: vi.fn(async (cmd: string, ..._a: unknown[]) => (cmd === "exp_stage" ? "tok" : null) as unknown) }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: h.invoke }));

import { buildHistory, buildLlmContent, madeAttachment, serializeAttachments, serializeMeta, type ChatMessage } from "./useAgentLoop";
import { Attachments } from "../components/chat/Attachments";
import { madeText } from "../components/viewer/docOpen";
import { madeFiles } from "../lib/sandbox/pyBox";

const HTML = "data:text/html;base64,PHA+aGk8L3A+";
const page = madeAttachment({ name: "page.html", mime: "text/html", size: 9, data: HTML, path: "/out/page.html" });
afterEach(() => { cleanup(); h.invoke.mockClear(); });

describe("저장과 모델", () => {
  it("답의 첨부로 본문(data)까지 저장한다 — 예산(그림과 같이 2MB)을 넘으면 빈 본문으로 카드만", () => {
    expect(page).toEqual({ name: "page.html", size: 9, type: "text/html", content: "", data: HTML });
    expect(JSON.parse(serializeAttachments([page])!)).toEqual([page]);
    const huge = { ...page, name: "huge.csv", data: `data:text/csv;base64,${"A".repeat(2_100_000)}` };
    expect(JSON.parse(serializeAttachments([huge, page])!).map((f: { data: string }) => f.data)).toEqual(["", HTML]);
  });

  it("저장하는 단계 기록에는 본문을 안 남긴다(madeFiles 는 답 첨부가 가져간다)", () => {
    const meta = JSON.parse(serializeMeta({ steps: [{ id: 1, thought: "", tool: "code.exec", params: {}, result: { files: ["page.html"] }, summary: "", status: "done", madeFiles: [{ name: "page.html", mime: "text/html", size: 9, data: HTML, path: "" }] }] })!);
    expect(JSON.stringify(meta)).not.toContain("base64");
  });

  it("모델에게는 이름 한 줄 — 본문·그림 조각으로 다시 싣지 않는다", () => {
    expect(buildLlmContent("", [page], true)).toBe("첨부 파일:\n\n**page.html** (네가 만든 파일 — 채팅에 카드로 붙어 있다)");
    const msgs: ChatMessage[] = [{ id: "a", role: "assistant", content: "만들었어", time: "", attachments: [page] }];
    expect(JSON.stringify(buildHistory(msgs))).not.toContain("base64");
  });
});

describe("카드", () => {
  it("문서 카드와 같은 모양, 누르면 원래 이름과 본문으로 기기 훑어보기", () => {
    const csv = madeAttachment({ name: "data.csv", mime: "text/csv", size: 3, data: "data:text/csv;base64,YSxi", path: "" });
    render(<Attachments files={[csv]} />);
    fireEvent.click(screen.getByTitle("data.csv"));
    expect(h.invoke).toHaveBeenCalledWith("made_preview", { name: "data.csv", data: "data:text/csv;base64,YSxi" });
  });

  it("HTML 카드는 훑어보기가 아니라 격리 보기 창으로(본문을 맡기고 맥 보기 창 neko-exp — 사용자 결정 2026-12-10)", async () => {
    render(<Attachments files={[page]} />);
    expect(screen.getByText("HTML · 9 B")).toBeTruthy();
    fireEvent.click(screen.getByTitle("page.html"));
    await vi.waitFor(() => expect(h.invoke).toHaveBeenCalledWith("panel_open", { kind: "neko-exp" }));
    expect(h.invoke).toHaveBeenCalledWith("exp_stage", { html: "<p>hi</p>" });
    expect(h.invoke).not.toHaveBeenCalledWith("made_preview", expect.anything());
    expect(JSON.parse(localStorage.getItem("nekodesk_exp_open")!)).toEqual({ token: "tok", name: "page.html" });
  });

  it("동기화가 본문을 비웠으면 자리만 — 누를 수 없다", () => {
    render(<Attachments files={[{ ...page, data: "" }]} />);
    expect(screen.getByText("만든 기기에서 볼 수 있습니다")).toBeTruthy();
    fireEvent.click(screen.getByTitle("page.html"));
    expect(h.invoke).not.toHaveBeenCalled();
  });

  it("훑어보기를 못 띄우면 글 파일은 글로(뷰어), 글 본문 풀기는 글 종류만", () => {
    expect(madeText(HTML)).toBe("<p>hi</p>");
    expect(madeText("data:application/zip;base64,UEsDBA==")).toBeNull();
  });
});

describe("폰 파이썬이 준 목록", () => {
  it("꼴이 맞는 것만, 종류는 이름으로, 큰 것은 빈 본문, 경로는 없다", () => {
    expect(madeFiles([["a.csv", 3, "YSxi"], ["../x", 1, "eA=="], ["b.bin", 2_000_000, null], ["c.txt", 1, "<script>"], "x"])).toEqual([
      { name: "a.csv", mime: "text/csv", size: 3, data: "data:text/csv;base64,YSxi", path: "" },
      { name: "b.bin", mime: "application/octet-stream", size: 2_000_000, data: "", path: "" },
      { name: "c.txt", mime: "text/plain", size: 1, data: "", path: "" },
    ]);
  });
});
