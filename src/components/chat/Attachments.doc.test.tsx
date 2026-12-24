// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

/** 오피스 문서 카드(docs/neko-office-docs.md §10.3): 누르면 기기 훑어보기, HWPX 는 글 보기, 원본이 없으면 자리 표시, 맥은 끌어내기 */
const h = vi.hoisted(() => ({ has: true, previewFails: false, calls: [] as { cmd: string; args?: Record<string, unknown> }[], startDrag: vi.fn(async () => {}) }));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
    h.calls.push({ cmd, args });
    if (cmd === "doc_has") return h.has;
    if (cmd === "doc_text") return "## 쪽 1\n문서 글";
    if (cmd === "doc_path") return "/앱 데이터/docs/abc.docx";
    if (cmd === "doc_preview" && h.previewFails) throw new Error("미리보기 창을 못 띄웠다");
    return null;
  }),
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}), emit: vi.fn(async () => {}), emitTo: vi.fn(async () => {}) }));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({}) }));
vi.mock("@crabnebula/tauri-plugin-drag", () => ({ startDrag: h.startDrag }));
const platform = vi.hoisted(() => ({ IS_PHONE: false }));
vi.mock("../../lib/platform", () => platform);

import { Attachments } from "./Attachments";
import type { AttachedFile } from "../../hooks/useAgentLoop";

const file = (name: string, kind: "pdf" | "docx" | "xlsx" | "pptx" | "hwpx" = "docx"): AttachedFile =>
  ({ name, content: "", size: 20_480, type: "application/octet-stream", doc: { hash: "abc", kind, parts: 3 } });
const card = () => document.querySelector(".att--file") as HTMLElement;
const sent = (cmd: string) => h.calls.filter((c) => c.cmd === cmd);

beforeEach(() => { h.has = true; h.calls.length = 0; h.startDrag.mockClear(); platform.IS_PHONE = false; h.previewFails = false; HTMLCanvasElement.prototype.getContext = (() => null) as never; });
afterEach(cleanup);

describe("오피스 문서 카드", () => {
  it("모양은 파일 카드 그대로: 이름(네코가 고친 결과 파일 이름도 그대로)과 종류·크기. 새 글자·단추가 없다", async () => {
    render(<Attachments files={[file("보고서 (네코 수정).docx")]} />);
    await waitFor(() => expect(sent("doc_has")).toHaveLength(1));
    expect(card().querySelector(".att__name")!.textContent).toBe("보고서 (네코 수정).docx");
    expect(card().querySelector(".att__sub")!.textContent).toBe("DOCX · 20 KB");
    expect(card().querySelectorAll("button")).toHaveLength(0);
    expect(card().classList.contains("att--away")).toBe(false);
  });

  it("누르면 기기 훑어보기를 연다(저장·공유는 그 창에서)", async () => {
    render(<Attachments files={[file("표.xlsx", "xlsx")]} />);
    await waitFor(() => expect(sent("doc_has")).toHaveLength(1));
    fireEvent.click(card());
    await waitFor(() => expect(sent("doc_preview").map((c) => c.args)).toEqual([{ hash: "abc", name: "표.xlsx" }]));
    expect(sent("viewer_open")).toHaveLength(0);
  });

  it("HWPX 는 훑어보기가 못 열어 바꿔 둔 글을 뷰어로 보인다. 훑어보기를 못 띄울 때도 같은 글 보기로 대신한다", async () => {
    const hwpx = render(<Attachments files={[file("공문.hwpx", "hwpx")]} />);
    fireEvent.click(card());
    await waitFor(() => expect(sent("viewer_open")).toHaveLength(1));
    expect(sent("viewer_open")[0].args).toEqual({ item: { name: "공문.hwpx", text: "## 쪽 1\n문서 글" } });
    expect(sent("doc_preview")).toHaveLength(0);
    hwpx.unmount();
    h.calls.length = 0;
    h.previewFails = true;
    render(<Attachments files={[file("발표.pptx", "pptx")]} />);
    fireEvent.click(card());
    await waitFor(() => expect(sent("viewer_open")).toHaveLength(1));
    hwpx.unmount();
  });

  it("원본이 이 기기에 없으면 자리 표시만 — 눌러도 끌어도 아무 일이 없다", async () => {
    h.has = false;
    render(<Attachments files={[file("보고서.docx")]} />);
    await screen.findByText("만든 기기에서 볼 수 있습니다");
    expect(card().classList.contains("att--away")).toBe(true);
    expect(card().querySelector(".att__name")!.textContent).toBe("보고서.docx");
    expect(card().getAttribute("draggable")).toBeNull();
    fireEvent.click(card());
    await Promise.resolve();
    expect(sent("doc_preview")).toHaveLength(0);
    expect(sent("viewer_open")).toHaveLength(0);
  });

  it("맥: 카드를 끌어내면 원본 파일이 나간다. 폰은 끌어내기가 없다", async () => {
    const mac = render(<Attachments files={[file("보고서.docx")]} />);
    await waitFor(() => expect(sent("doc_has")).toHaveLength(1));
    fireEvent.dragStart(card());
    await waitFor(() => expect(h.startDrag).toHaveBeenCalledTimes(1));
    expect((h.startDrag.mock.calls[0] as unknown as [{ item: string[] }])[0].item).toEqual(["/앱 데이터/docs/abc.docx"]);
    mac.unmount();
    platform.IS_PHONE = true;
    render(<Attachments files={[file("보고서.docx")]} />);
    expect(card().getAttribute("draggable")).toBeNull();
  });

  it("입력칸의 카드에는 지우기 단추가 그대로 붙고, 지우기를 눌러도 문서가 열리지 않는다", async () => {
    const onRemove = vi.fn();
    render(<Attachments files={[file("보고서.docx")]} onRemove={onRemove} compact />);
    fireEvent.click(screen.getByRole("button", { name: "첨부 제거" }));
    expect(onRemove).toHaveBeenCalledWith(0);
    await Promise.resolve();
    expect(sent("doc_preview")).toHaveLength(0);
  });

  it("문서가 아닌 첨부는 지금 그대로다(문서 명령을 부르지 않는다)", () => {
    render(<Attachments files={[{ name: "메모.txt", content: "글", size: 10, type: "text/plain" }]} />);
    fireEvent.click(card());
    expect(sent("doc_has")).toHaveLength(0);
    expect(sent("viewer_open")[0].args).toEqual({ item: { name: "메모.txt", text: "글" } });
  });

  it("붙일 때 못 읽은 문서: 칩에 '못 읽음'과 까닭(크기 대신), 누르면 글 보기", () => {
    const bad: AttachedFile = { name: "최솟값을_찾아서.pdf", content: "", size: 36 << 20, type: "application/pdf", docError: "암호가 걸린 PDF 라 못 읽었어." };
    render(<Attachments files={[bad]} />);
    const sub = card().querySelector(".att__sub")!;
    expect(sub.textContent).toBe("못 읽음 · 암호가 걸린 PDF 라 못 읽었어.");
    expect(sub.classList.contains("att__sub--bad")).toBe(true);
    expect(card().title).toBe("최솟값을_찾아서.pdf — 못 읽음: 암호가 걸린 PDF 라 못 읽었어.");
    expect(sent("doc_has")).toHaveLength(0);
  });
});
