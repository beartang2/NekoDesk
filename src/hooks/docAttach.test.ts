// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

/** 오피스 문서 첨부 흐름(docs/neko-office-docs.md §1.5·§5.1): 모델에 싣는 조각·기록 정책·결과 파일·저장. 서버는 안 부른다 */
vi.mock("../api/tauri", async (orig) => ({ ...(await orig<object>()), conversationApi: { save: async () => {} } }));

import { buildHistory, buildLlmContent, docAttachment, parseMeta, serializeAttachments, type AttachedFile, type ChatMessage } from "./useAgentLoop";
import { DOC_DATA_NOTE, docByName } from "../lib/docs";
import { useSettingsStore } from "../stores/settingsStore";
import type { ContentPart } from "../agent/types";

const CLAUDE = "claude://claude-sonnet-5-5", LOCAL = "http://127.0.0.1:8803";
const pdf: AttachedFile = { name: "보고서.pdf", size: 9, type: "application/pdf", content: "## 쪽 1\n첫 쪽 글\n## 쪽 2\n둘째 쪽", doc: { hash: "h1", kind: "pdf", parts: 2 } };
const xlsx: AttachedFile = { name: "표.xlsx", size: 9, type: "", content: "## 시트: 매출\n| a |", doc: { hash: "h2", kind: "xlsx", parts: 1 } };
const texts = (c: string | ContentPart[]) => (typeof c === "string" ? [c] : c.map((p) => (p.type === "text" ? p.text : "[그림]")));

beforeEach(() => useSettingsStore.setState({ llmUrl: CLAUDE }));

describe("모델에 싣는 문서 조각", () => {
  it("Claude: 문서 조각이 질문보다 앞에, 자료 표시와 이름·쪽 수, doc 표시(PDF 면 전송이 원본 블록으로 바꾼다 — 이름은 앞 줄에 따로)", () => {
    const c = buildLlmContent("요약해 줘", [pdf]) as ContentPart[];
    expect(texts(c)).toEqual(["**보고서.pdf** (PDF 2쪽)", `${DOC_DATA_NOTE}\n**보고서.pdf** (2쪽)\n## 쪽 1\n첫 쪽 글\n## 쪽 2\n둘째 쪽`, "요약해 줘"]);
    expect(c[0]).not.toHaveProperty("doc");
    expect(c[1]).toMatchObject({ doc: { hash: "h1", kind: "pdf", parts: 2 } });
  });

  it("큰 PDF(쪽수·크기가 통째로 보낼 상한을 넘음): 이름 줄에 전체 쪽수와 나머지 읽는 길, 목차가 있으면 목차(자료 표시와 함께)", () => {
    const big: AttachedFile = { ...pdf, size: 85 << 20, content: "## 목차\n- 1장 함수 (쪽 3)\n- 2장 미분 (쪽 40)\n\n## 쪽 1\n표지", doc: { hash: "h3", kind: "pdf", parts: 300 } };
    const [head, body] = buildLlmContent("풀어 줘", [big]) as ContentPart[];
    expect(texts([head])[0]).toBe(`${DOC_DATA_NOTE}\n**보고서.pdf** (PDF 300쪽 — 원본은 앞쪽 일부만 실었다. 다른 쪽은 doc.read 에 쪽 범위로)\n## 목차\n- 1장 함수 (쪽 3)\n- 2장 미분 (쪽 40)`);
    expect(body).toMatchObject({ doc: { hash: "h3", parts: 300 } });
    // 크기만 커도(쪽은 적어도) 같은 안내
    expect(texts(buildLlmContent("", [{ ...pdf, size: 36 << 20 }]))[0]).toContain("앞쪽 일부만");
    // 작은 모델은 지금처럼 글 한 조각
    useSettingsStore.setState({ llmUrl: LOCAL });
    expect(texts(buildLlmContent("", [big]))).toHaveLength(1);
  });

  it("붙일 때 못 읽은 문서: 네코에게 이름과 까닭 한 줄(바이너리 파일 안내가 아니라). 저장·동기화에도 까닭이 남는다", () => {
    const bad: AttachedFile = { name: "최솟값을_찾아서.pdf", size: 9, type: "application/pdf", content: "", docError: "암호가 걸린 PDF 라 못 읽었어." };
    const t = buildLlmContent("수학 선생님 해 줘", [bad]) as string;
    expect(t).toContain("**최솟값을_찾아서.pdf** (못 읽은 문서: 암호가 걸린 PDF 라 못 읽었어.)");
    expect(t).not.toContain("file.upload");
    expect(JSON.parse(serializeAttachments([bad])!)[0].docError).toBe("암호가 걸린 PDF 라 못 읽었어.");
  });

  it("작은 모델: doc 표시 없이 글로. 지난 차례엔 한 줄(doc.read 로 다시) — Claude 는 지난 차례도 그대로(캐시)", () => {
    useSettingsStore.setState({ llmUrl: LOCAL });
    const now = buildLlmContent("봐 줘", [xlsx]) as ContentPart[];
    expect(now[0]).not.toHaveProperty("doc");
    expect(texts(now)[0]).toContain("| a |");
    expect(texts(buildLlmContent("봐 줘", [xlsx], true))).toEqual(["**표.xlsx** (앞에서 읽음 · 시트 1개 · doc.read 로 다시 읽기)", "봐 줘"]);
    useSettingsStore.setState({ llmUrl: CLAUDE });
    expect(texts(buildLlmContent("봐 줘", [xlsx], true))[0]).toContain("| a |");
  });

  it("긴 글은 상한에서 자르고 doc.read 를 알린다. 글이 없는 문서(스캔 PDF)는 한 줄 + doc 표시", () => {
    const long = { ...pdf, content: "가".repeat(70_000) };
    const t = texts(buildLlmContent("", [long]))[1];
    expect(t.length).toBeLessThan(61_000);
    expect(t.endsWith("…나머지는 doc.read 로")).toBe(true);
    const scan = buildLlmContent("", [{ ...pdf, content: "" }]) as ContentPart[];
    expect(scan[1]).toMatchObject({ text: "**보고서.pdf** (문서 · 2쪽 · doc.read 로 읽기)", doc: { hash: "h1" } });
  });

  it("그림과 같이 붙어도 문서가 앞, 그다음 질문·그림", () => {
    const pic: AttachedFile = { name: "a.png", size: 1, type: "image/png", content: "", dataUrl: "data:image/png;base64,AAAA" };
    expect(texts(buildLlmContent("이거", [pic, pdf]))).toEqual(["**보고서.pdf** (PDF 2쪽)", expect.stringContaining("**보고서.pdf**"), "이거", "[그림]", "(파일명: a.png)"]);
  });
});

describe("기록·저장·결과 파일", () => {
  it("대화 기록을 실을 때 첨부·결과 파일의 이름 → 문서를 적어 둔다(doc.make 가 이름으로 찾는다)", () => {
    const made = docAttachment({ hash: "h9", kind: "docx", parts: 0, name: "보고서 (네코 수정).docx", size: 120 });
    const msgs: ChatMessage[] = [
      { id: "u", role: "user", content: "고쳐 줘", time: "", attachments: [pdf] },
      { id: "a", role: "assistant", content: "고쳤어", time: "", attachments: [made] },
    ];
    const h = buildHistory(msgs);
    expect(docByName("보고서.pdf")).toEqual(pdf.doc);
    expect(docByName("보고서 (네코 수정).docx")).toEqual({ hash: "h9", kind: "docx", parts: 0 });
    expect(texts(h[1].content as ContentPart[])[0]).toBe("**보고서 (네코 수정).docx** (문서 · doc.read 로 읽기)");
  });

  it("결과 파일은 카드 꼴(이름·크기·형식·doc, 글 없음)로 저장하고, 다시 읽어도 doc 이 남는다", () => {
    const made = docAttachment({ hash: "h9", kind: "xlsx", parts: 3, name: "표 (네코 수정).xlsx", size: 2048 });
    expect(made).toEqual({ name: "표 (네코 수정).xlsx", size: 2048, type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", content: "", doc: { hash: "h9", kind: "xlsx", parts: 3 } });
    const back = JSON.parse(serializeAttachments([made, pdf])!);
    expect(back.map((f: AttachedFile) => f.doc?.hash)).toEqual(["h9", "h1"]);
    expect(parseMeta(undefined)).toEqual({});
  });
});
