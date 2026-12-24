// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

/** 도구 doc.read(docs/neko-office-docs.md §1.5): 범위 자르기, 이 기기 글 → 없으면 첨부 글 */
const h = vi.hoisted(() => ({ text: new Map<string, string>(), has: false, pages: [] as [number, number][], fit: 99, read: [] as [number, number][] }));
vi.mock("../../api/tauri", () => ({
  docApi: {
    text: async (hash: string) => { if (!h.text.has(hash)) throw new Error("없음"); return h.text.get(hash)!; },
    has: async () => h.has,
    // 가짜 PDFKit: 300쪽 문서, 한 묶음엔 h.fit 쪽까지만 들어간다(바이트 상한)
    pdfPages: async (_hash: string, from: number, to: number) => {
      h.pages.push([from, to]);
      if (from > 300) throw new Error("쪽 범위가 문서 밖이야(1–300쪽).");
      return { from, to: Math.min(to, 300, from + h.fit - 1) };
    },
    // 가짜 PDFKit 의 쪽 글(Rust doc_pdf_text): 300쪽, 한 번에 20쪽까지
    pdfText: async (_hash: string, from: number, to: number) => {
      h.read.push([from, to]);
      if (from > 300) throw new Error("쪽 범위가 문서 밖이야(1–300쪽).");
      const end = Math.min(to, 300, from + 19);
      const text = Array.from({ length: end - from + 1 }, (_, i) => `## 쪽 ${from + i}\n원본 ${from + i}`).join("\n\n");
      return { count: 300, from, to: end, text };
    },
  },
}));

import { readDoc, sliceDoc } from "./doc-read";
import { DOC_DATA_NOTE } from "../../lib/docs";
import { useMessageStore } from "../../stores/messageStore";
import { useSettingsStore } from "../../stores/settingsStore";

const PDF = "출처: 보고서.pdf\n## 쪽 1\n하나\n## 쪽 2\n둘\n## 쪽 3\n셋";
beforeEach(() => {
  h.text.clear();
  Object.assign(h, { has: false, pages: [], fit: 99, read: [] });
  useSettingsStore.setState({ llmUrl: "http://127.0.0.1:8803" });
  useMessageStore.setState({ messages: { s: [{ id: "u", role: "user", content: "", time: "", attachments: [
    { name: "보고서.pdf", size: 1, type: "", content: "첨부에 실린 글", doc: { hash: "p", kind: "pdf", parts: 3 } },
    { name: "표.xlsx", size: 1, type: "", content: "## 시트: 매출\n| 1 |\n## 시트: 비용\n| 2 |", doc: { hash: "x", kind: "xlsx", parts: 2 } },
    { name: "문제집.pdf", size: 85 << 20, type: "", content: "", doc: { hash: "q", kind: "pdf", parts: 300 } },
    { name: "최솟값을_찾아서.pdf", size: 1, type: "", content: "", docError: "암호가 걸린 PDF 라 못 읽었어." },
  ] }] } });
});

describe("범위 자르기", () => {
  it("쪽·슬라이드 번호와 범위, 시트는 이름이나 번호, 워드·HWPX 는 문단 번호", () => {
    expect(sliceDoc(PDF, "pdf", "2")).toEqual({ body: "## 쪽 2\n둘", picked: "쪽 2", total: 3 });
    expect(sliceDoc(PDF, "pdf", "2-3").body).toBe("## 쪽 2\n둘\n## 쪽 3\n셋");
    const sheets = "## 시트: 매출\n| 1 |\n## 시트: 비용\n| 2 |";
    expect(sliceDoc(sheets, "xlsx", "비용").body).toBe("## 시트: 비용\n| 2 |");
    expect(sliceDoc(sheets, "xlsx", "1").body).toBe("## 시트: 매출\n| 1 |");
    expect(sliceDoc("첫 문단\n\n둘째 문단\n\n셋째", "docx", "2~3")).toEqual({ body: "둘째 문단\n\n셋째", picked: "문단 2~3", total: 3 });
    expect(sliceDoc(PDF, "pdf", "9").body).toBe("");
    expect(sliceDoc(PDF, "pdf", "").body).toBe(PDF);
  });
});

describe("읽기", () => {
  it("이 기기 글에서 범위를 읽고 맨 앞에 자료 표시", async () => {
    h.text.set("p", PDF);
    expect(await readDoc("보고서.pdf", "3")).toBe(`${DOC_DATA_NOTE}\n**보고서.pdf** · 쪽 3 (쪽 3개 중)\n## 쪽 3\n셋`);
  });
  it("원본이 없는 기기(다른 기기에서 온 대화)는 첨부에 실린 글로. 없는 범위·없는 문서는 까닭과 함께", async () => {
    expect(await readDoc("표.xlsx", "비용")).toContain("## 시트: 비용\n| 2 |");
    await expect(readDoc("표.xlsx", "이익")).rejects.toThrow("시트 이름이나 번호로");
    await expect(readDoc("없는.docx")).rejects.toThrow('붙은 문서: 보고서.pdf, 표.xlsx, 문제집.pdf');
  });
  it("붙일 때 못 읽은 문서는 '없다' 대신 그 까닭", async () => {
    await expect(readDoc("최솟값을_찾아서.pdf")).rejects.toThrow("붙일 때 못 읽은 문서야 — 암호가 걸린 PDF 라 못 읽었어.");
  });
  it("한글(HWP)은 문단 번호로", () => {
    expect(sliceDoc("가\n\n나\n\n다", "hwp", "2-3").body).toBe("나\n\n다");
  });
});

describe("큰 PDF 를 쪽을 넘겨 가며(Claude, 원본이 이 기기에 있을 때)", () => {
  const big = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => `## 쪽 ${from + i}\n글 ${from + i}`).join("\n");
  beforeEach(() => {
    useSettingsStore.setState({ llmUrl: "claude://claude-sonnet-5-5" });
    h.has = true;
    h.text.set("q", big(1, 300));
  });

  it("범위의 원본 쪽 묶음을 싣는다 — 머리 한 줄 + pdf_pages(못 실으면 갈 뽑은 글)", async () => {
    const r = await readDoc("문제집.pdf", "41-45");
    expect(r).toEqual({
      text: "**문제집.pdf** · 쪽 41–45 (쪽 300개 중) — 원본 쪽을 실었다",
      pdf_pages: { hash: "q", parts: 300, from: 41, to: 45, text: big(41, 45) },
    });
  });

  it("한 번에 20쪽까지, 바이트 상한으로 더 줄면 어디서 끊었고 다음은 어디부터인지", async () => {
    expect(((await readDoc("문제집.pdf", "1-100")) as { text: string }).text).toBe("**문제집.pdf** · 쪽 1–20 (쪽 300개 중) — 원본 쪽을 실었다 — 한 번에 20쪽까지라 20쪽에서 끊었다. 다음은 21쪽부터");
    expect(h.pages[h.pages.length - 1]).toEqual([1, 20]);
    h.fit = 7;
    expect(((await readDoc("문제집.pdf", "")) as { text: string }).text).toContain("쪽 1–7 (쪽 300개 중) — 원본 쪽을 실었다 — 한 번에 7쪽까지라 7쪽에서 끊었다. 다음은 8쪽부터");
    // 문서 끝을 넘는 범위는 끝에서 멈춘다(더 읽을 쪽이 없으면 다음 안내도 없다)
    expect(((await readDoc("문제집.pdf", "295-320")) as { text: string }).text).toBe("**문제집.pdf** · 쪽 295–300 (쪽 300개 중) — 원본 쪽을 실었다");
  });

  it("문서 밖 범위·원본 없음·작은 모델은 뽑은 글로(까닭이 그대로 나간다)", async () => {
    await expect(readDoc("문제집.pdf", "301")).rejects.toThrow("쪽 1–300로");
    h.has = false;
    expect(typeof (await readDoc("문제집.pdf", "2"))).toBe("string");
    h.has = true;
    useSettingsStore.setState({ llmUrl: "http://127.0.0.1:8803" });
    expect(await readDoc("문제집.pdf", "2")).toBe(`${DOC_DATA_NOTE}\n**문제집.pdf** · 쪽 2 (쪽 300개 중)\n## 쪽 2\n글 2`);
  });
});

describe("폰: 큰 PDF 를 붙일 때 앞쪽만 글로 읽어 둔 것(작은 모델 — Rust attach_pages)", () => {
  const front = "## 목차\n- 1장 (쪽 1)\n\n(붙일 때 앞 40쪽만 글로 읽어 뒀다 — 전체 300쪽. 다른 쪽은 doc.read 에 쪽 범위로)\n\n" +
    Array.from({ length: 40 }, (_, i) => `## 쪽 ${i + 1}\n글 ${i + 1}`).join("\n\n");
  beforeEach(() => {
    h.has = true;
    h.text.set("q", front);
  });

  it("읽어 둔 쪽은 저장된 글에서, 전체 쪽 수는 원본 쪽 수로", async () => {
    // 저장된 글은 쪽을 빈 줄로 잇는다(Rust 와 같은 꼴) — 자른 쪽 끝에 줄바꿈이 하나 남는다
    expect(await readDoc("문제집.pdf", "3")).toBe(`${DOC_DATA_NOTE}\n**문제집.pdf** · 쪽 3 (쪽 300개 중)\n## 쪽 3\n글 3\n`);
    expect(h.read).toEqual([]);
  });

  it("안 읽어 둔 쪽은 원본에서 — 걸쳐 있으면 범위 전체를, 한 번에 20쪽까지라 끊으면 다음은 어디부터인지", async () => {
    expect(await readDoc("문제집.pdf", "120-121")).toBe(`${DOC_DATA_NOTE}\n**문제집.pdf** · 쪽 120-121 (쪽 300개 중)\n## 쪽 120\n원본 120\n\n## 쪽 121\n원본 121`);
    expect(await readDoc("문제집.pdf", "38-42")).toContain("## 쪽 38\n원본 38");
    const cut = await readDoc("문제집.pdf", "41-100");
    expect(cut).toContain("· 쪽 41-60 (쪽 300개 중)");
    expect(cut).toMatch(/…\(한 번에 20쪽까지라 60쪽에서 끊었다\. 다음은 61쪽부터\)$/);
    expect(h.read).toEqual([[120, 121], [38, 42], [41, 100]]);
  });

  it("문서 밖 범위·원본이 없는 기기는 저장된 글로(까닭은 전체 쪽 수로)", async () => {
    await expect(readDoc("문제집.pdf", "301")).rejects.toThrow("쪽 1–300로");
    h.has = false;
    await expect(readDoc("문제집.pdf", "120")).rejects.toThrow("쪽 1–300로");
  });
});
