// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

/** 도구 doc.read(docs/neko-office-docs.md §1.5): 범위 자르기, 이 기기 글 → 없으면 첨부 글 */
const h = vi.hoisted(() => ({ text: new Map<string, string>() }));
vi.mock("../api/tauri", () => ({ docApi: { text: async (hash: string) => { if (!h.text.has(hash)) throw new Error("없음"); return h.text.get(hash)!; } } }));

import { readDoc, sliceDoc } from "./doc-read";
import { DOC_DATA_NOTE } from "../lib/docs";
import { useMessageStore } from "../stores/messageStore";

const PDF = "출처: 보고서.pdf\n## 쪽 1\n하나\n## 쪽 2\n둘\n## 쪽 3\n셋";
beforeEach(() => {
  h.text.clear();
  useMessageStore.setState({ messages: { s: [{ id: "u", role: "user", content: "", time: "", attachments: [
    { name: "보고서.pdf", size: 1, type: "", content: "첨부에 실린 글", doc: { hash: "p", kind: "pdf", parts: 3 } },
    { name: "표.xlsx", size: 1, type: "", content: "## 시트: 매출\n| 1 |\n## 시트: 비용\n| 2 |", doc: { hash: "x", kind: "xlsx", parts: 2 } },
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
    await expect(readDoc("없는.docx")).rejects.toThrow('붙은 문서: 보고서.pdf, 표.xlsx');
  });
});
