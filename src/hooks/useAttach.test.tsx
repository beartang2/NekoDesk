// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";

/** 입력창 첨부 칩(hooks/useAttach): 바로 칩·읽는 중·진행 막대·끝·실패, 같은 파일 두 번, 읽는 중 보내기, 취소 */
type Pend = { res: (v: unknown) => void; rej: (e: unknown) => void; progress?: (p: number) => void };
const h = vi.hoisted(() => ({
  pend: new Map<string, Pend>(),
  attach: vi.fn(),
  image: new Map<string, (v: string) => void>(),
  docNotice: "문서는 Claude 서버로 가.",
}));
vi.mock("../api/tauri", () => ({
  docApi: {
    attach: h.attach,
    has: async () => true,
  },
}));
vi.mock("../lib/image/image", () => ({
  resizeImageForLlm: (f: File) => new Promise<string>((res) => h.image.set(f.name, res)),
  splitTall: async () => null,
}));
vi.mock("../lib/image/photoNotice", () => ({
  takeDocNotice: () => { const n = h.docNotice; h.docNotice = ""; return n || null; },
  takePhotoNotice: () => null,
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}), emit: vi.fn(async () => {}), emitTo: vi.fn(async () => {}) }));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({}) }));
vi.mock("@crabnebula/tauri-plugin-drag", () => ({ startDrag: vi.fn() }));

import { useAttach } from "./useAttach";
import { Attachments } from "../components/chat/Attachments";
import { getFile } from "../agent/file-store";
import type { AttachedFile } from "./useAgentLoop";

let att!: ReturnType<typeof useAttach>;
const sent: AttachedFile[][] = [];
const notes: string[] = [];

/** 입력창과 같은 엮음: 보내기는 읽는 중이면 걸어 두고, 다 읽으면 onReady 로 다시 */
function Composer() {
  att = useAttach({ onNote: (n) => notes.push(n), onReady: () => submit() });
  function submit() {
    if (att.wait()) return;
    sent.push(att.take());
  }
  return (
    <>
      <Attachments files={att.files} onRemove={att.remove} compact />
      <button className="send" onClick={att.armed ? att.disarm : submit} />
    </>
  );
}

const pdf = (name = "문제집.pdf", lastModified = 1) => new File([new Uint8Array(30)], name, { type: "application/pdf", lastModified });
const chips = () => [...document.querySelectorAll(".att")] as HTMLElement[];
const sub = (i = 0) => chips()[i]?.querySelector(".att__sub")?.textContent;
const ref = { hash: "abc", kind: "pdf", parts: 400 };

beforeEach(() => {
  h.pend.clear();
  h.image.clear();
  h.docNotice = "문서는 Claude 서버로 가.";
  h.attach.mockReset();
  h.attach.mockImplementation((f: File, progress?: (p: number) => void) => new Promise((res, rej) => h.pend.set(f.name, { res, rej, progress })));
  sent.length = 0;
  notes.length = 0;
});
afterEach(cleanup);

describe("입력창 첨부 칩", () => {
  it("고르는 순간 칩이 생기고 '읽는 중', PDF 는 읽은 쪽만큼 막대, 다 읽으면 평소 칩으로", async () => {
    render(<Composer />);
    act(() => att.add([pdf()]));
    expect(chips()).toHaveLength(1);
    expect(chips()[0].classList.contains("att--reading")).toBe(true);
    expect(sub()).toBe("읽는 중");
    expect(chips()[0].querySelector(".att__spin")).not.toBeNull();
    expect(chips()[0].querySelector(".att__bar")).toBeNull(); // 아직 얼마나 읽었는지 모른다
    expect(att.reading).toBe(true);

    act(() => h.pend.get("문제집.pdf")!.progress!(0.42));
    const bar = chips()[0].querySelector(".att__bar") as HTMLElement;
    expect(bar.style.getPropertyValue("--p")).toBe("42%");

    await act(async () => h.pend.get("문제집.pdf")!.res({ ref, text: "## 쪽 1\n글", truncated: false, warnings: [] }));
    expect(chips()).toHaveLength(1);
    expect(chips()[0].classList.contains("att--reading")).toBe(false);
    expect(sub()).toBe("PDF · 30 B");
    expect(att.reading).toBe(false);
    expect(notes).toEqual(["문서는 Claude 서버로 가."]); // 문서 첫 안내는 다 읽은 뒤
    // 늦게 온 진행 이벤트는 다 읽은 칩을 되돌리지 않는다
    act(() => h.pend.get("문제집.pdf")!.progress!(0.9));
    expect(chips()[0].classList.contains("att--reading")).toBe(false);
  });

  it("못 읽으면 그 칩이 '못 읽음 · 까닭'", async () => {
    render(<Composer />);
    act(() => att.add([pdf("잠김.pdf")]));
    await act(async () => h.pend.get("잠김.pdf")!.rej(new Error("암호가 걸린 PDF 라 못 읽었어.")));
    expect(sub()).toBe("못 읽음 · 암호가 걸린 PDF 라 못 읽었어.");
    expect(notes).toEqual([]); // 까닭은 칩에 있다
  });

  it("그림·긴 캡처도 읽는 동안 같은 칩, 다 되면 그림", async () => {
    render(<Composer />);
    act(() => att.add([new File(["x"], "긴캡처.png", { type: "image/png" })]));
    expect(sub()).toBe("읽는 중");
    await act(async () => h.image.get("긴캡처.png")!("data:image/png;base64,AAA"));
    expect(document.querySelector(".att--image img")).not.toBeNull();
  });

  it("같은 파일을 또 붙이면(읽는 중·다 읽은 뒤·연달아) 두 번 읽지 않고 하나로 둔다", async () => {
    render(<Composer />);
    act(() => att.add([pdf(), pdf()]));
    act(() => att.add([pdf()]));
    expect(chips()).toHaveLength(1);
    expect(h.attach).toHaveBeenCalledTimes(1);
    await act(async () => h.pend.get("문제집.pdf")!.res({ ref, text: "", truncated: false, warnings: [] }));
    act(() => att.add([pdf()]));
    expect(chips()).toHaveLength(1);
    // 이름이 같아도 다른 파일(수정 시각이 다르면)은 따로
    act(() => att.add([pdf("문제집.pdf", 2)]));
    expect(chips()).toHaveLength(2);
  });

  it("읽는 중에 보내기를 누르면 다 읽은 뒤에 보낸다 — 다 읽은 파일 그대로, 칩 표시는 빼고", async () => {
    render(<Composer />);
    act(() => att.add([pdf(), new File(["메모"], "메모.txt", { type: "text/plain" })]));
    fireEvent.click(document.querySelector(".send")!);
    expect(sent).toHaveLength(0);
    expect(att.armed).toBe(true);
    await act(async () => h.pend.get("문제집.pdf")!.res({ ref, text: "## 쪽 1\n글", truncated: false, warnings: [] }));
    await waitFor(() => expect(sent).toHaveLength(1)); // 글 파일(FileReader)까지 다 읽은 뒤
    expect(sent[0].map((f) => f.name)).toEqual(["문제집.pdf", "메모.txt"]);
    expect(sent[0][0]).toEqual({ name: "문제집.pdf", content: "## 쪽 1\n글", size: 30, type: "application/pdf", doc: ref });
    expect(sent[0][1].content).toBe("메모");
    expect(chips()).toHaveLength(0);
    expect(att.armed).toBe(false);
  });

  it("기다리는 보내기를 다시 누르면 안 보낸다", async () => {
    render(<Composer />);
    act(() => att.add([pdf()]));
    fireEvent.click(document.querySelector(".send")!);
    fireEvent.click(document.querySelector(".send")!);
    expect(att.armed).toBe(false);
    await act(async () => h.pend.get("문제집.pdf")!.res({ ref, text: "", truncated: false, warnings: [] }));
    expect(sent).toHaveLength(0);
    expect(chips()).toHaveLength(1);
  });

  it("읽는 중에 ✕ 면 취소 — 늦게 온 결과는 붙지 않고, 다시 붙이면 새로 읽는다", async () => {
    render(<Composer />);
    act(() => att.add([pdf()]));
    expect(getFile("문제집.pdf")).toBeDefined();
    fireEvent.click(chips()[0].querySelector(".att__remove")!);
    expect(chips()).toHaveLength(0);
    expect(getFile("문제집.pdf")).toBeUndefined();
    await act(async () => h.pend.get("문제집.pdf")!.res({ ref, text: "", truncated: false, warnings: [] }));
    expect(chips()).toHaveLength(0);
    expect(notes).toEqual([]);
    act(() => att.add([pdf()]));
    expect(h.attach).toHaveBeenCalledTimes(2);
    expect(sub()).toBe("읽는 중");
  });

  it("문서 여럿을 같이 붙이면 칩은 바로 다 생기고, 읽기는 하나씩(폰 메모리 — 큰 PDF 둘을 동시에 열다 앱이 꺼졌다)", async () => {
    render(<Composer />);
    act(() => att.add([pdf("최솟값을_찾아서_문제집.pdf"), pdf("최솟값을_찾아서.pdf")]));
    expect(chips()).toHaveLength(2);
    expect([sub(0), sub(1)]).toEqual(["읽는 중", "읽는 중"]);
    expect(h.attach.mock.calls.map((c) => (c[0] as File).name)).toEqual(["최솟값을_찾아서_문제집.pdf"]);
    await act(async () => h.pend.get("최솟값을_찾아서_문제집.pdf")!.res({ ref, text: "가", truncated: false, warnings: [] }));
    expect(h.attach.mock.calls.map((c) => (c[0] as File).name)).toEqual(["최솟값을_찾아서_문제집.pdf", "최솟값을_찾아서.pdf"]);
    expect(sub(0)).toBe("PDF · 30 B");
    expect(sub(1)).toBe("읽는 중");
    // 못 읽어도 다음 차례로 넘어간다
    act(() => att.add([pdf("다.pdf")]));
    await act(async () => h.pend.get("최솟값을_찾아서.pdf")!.rej(new Error("암호가 걸린 PDF 라 못 읽었어.")));
    expect(h.attach).toHaveBeenCalledTimes(3);
  });

  it("차례를 기다리던 문서를 ✕ 하면 읽지 않는다. 사진은 문서를 기다리지 않는다", async () => {
    render(<Composer />);
    act(() => att.add([pdf("가.pdf"), pdf("나.pdf"), new File(["x"], "사진.png", { type: "image/png" })]));
    expect(h.image.has("사진.png")).toBe(true); // 문서를 읽는 동안에도 사진은 바로
    fireEvent.click(chips()[1].querySelector(".att__remove")!);
    await act(async () => h.pend.get("가.pdf")!.res({ ref, text: "가", truncated: false, warnings: [] }));
    expect(h.attach).toHaveBeenCalledTimes(1);
    expect(chips().map((c) => c.querySelector(".att__name")?.textContent ?? c.textContent)).toHaveLength(2);
  });

  it("읽는 중인 칩을 ✕ 해서 다 읽은 것만 남으면, 기다리던 보내기는 남은 것으로 간다", async () => {
    render(<Composer />);
    act(() => att.add([pdf("가.pdf"), pdf("나.pdf")]));
    await act(async () => h.pend.get("가.pdf")!.res({ ref, text: "가", truncated: false, warnings: [] }));
    fireEvent.click(document.querySelector(".send")!);
    expect(sent).toHaveLength(0);
    fireEvent.click(chips()[1].querySelector(".att__remove")!);
    expect(sent).toHaveLength(1);
    expect(sent[0].map((f) => f.name)).toEqual(["가.pdf"]);
  });
});
