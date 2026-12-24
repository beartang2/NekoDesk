import { docApi } from "../../api/tauri";
import { DOC_DATA_NOTE, PDF_CHUNK_PAGES, docByName, type DocRef } from "../../lib/docs";
import { liveMessages } from "../../stores/sessionOrg";
import { isClaudeActive } from "../../stores/settingsStore";

/**
 * 도구 doc.read(docs/neko-office-docs.md §1.5): 대화에 붙은 문서의 바꾼 글(마크다운)에서 범위만 잘라 돌려준다 — 쪽(PDF)·슬라이드(파워포인트)·
 * 시트(엑셀, 이름이나 번호)·문단(워드·HWPX). 글은 이 기기에 저장된 전체 글(docApi.text), 없으면(다른 기기에서 온 대화) 첨부에 실린 글.
 * 결과는 자료라 맨 앞에 자료 표시(DOC_DATA_NOTE)를 단다.
 * Claude 의 PDF(원본이 이 기기에 있을 때)는 그 쪽 묶음의 원본을 결과에 싣는다(pdf_pages — 한 번에 PDF_CHUNK_PAGES 쪽, 8MB 까지.
 * agent-loop·agent-context 를 거쳐 전송 계층이 문서 블록으로 바꾼다). 큰 PDF 를 쪽을 넘겨 가며 읽는 길이다(docs/neko-office-docs.md §1.4).
 * 폰은 큰 PDF 를 붙일 때 앞쪽만 글로 읽어 둔다(Rust attach_pages — 메모리) — 저장된 글에 없는 쪽은 원본에서 읽는다(docApi.pdfText).
 */

/** 한 번에 돌려주는 글 상한(글자) */
export const READ_MAX = 20_000;

/** 나눔 머리(Rust office 추출기와 같은 꼴): PDF "## 쪽 n", 파워포인트 "## 슬라이드 n", 엑셀 "## 시트: 이름" */
const HEADS: Partial<Record<DocRef["kind"], RegExp>> = { pdf: /^## 쪽 (\d+)/, pptx: /^## 슬라이드 (\d+)/, xlsx: /^## 시트: (.+)$/ };
const UNIT: Record<DocRef["kind"], string> = { pdf: "쪽", pptx: "슬라이드", xlsx: "시트", docx: "문단", hwpx: "문단", hwp: "문단" };

/** "3" → [3,3], "2-5"·"2~5"·"2–5" → [2,5]. 숫자가 아니면 null */
function span(range: string): [number, number] | null {
  const m = /^\s*(\d+)\s*(?:[-~–]\s*(\d+))?\s*$/.exec(range);
  if (!m) return null;
  const a = Number(m[1]), b = Number(m[2] ?? m[1]);
  return [Math.min(a, b), Math.max(a, b)];
}

/** 글에서 범위만(순수 — 시험한다). 범위가 비면 앞에서부터. 못 찾으면 그 까닭 */
export function sliceDoc(text: string, kind: DocRef["kind"], range: string): { body: string; picked: string; total: number } {
  const unit = UNIT[kind];
  const head = HEADS[kind];
  // 나눔: 머리가 있는 형식은 머리마다, 워드·HWPX 는 빈 줄로 나눈 문단마다
  const parts: { label: string; text: string }[] = [];
  if (head) {
    for (const line of text.split("\n")) {
      const h = head.exec(line);
      if (h) parts.push({ label: h[1].trim(), text: line });
      else if (parts.length) parts[parts.length - 1].text += `\n${line}`;
      else parts.push({ label: "", text: line }); // 머리 앞 글(출처 줄 등)
    }
  } else {
    for (const p of text.split(/\n{2,}/)) if (p.trim()) parts.push({ label: String(parts.length + 1), text: p });
  }
  const real = parts.filter((p) => p.label);
  const total = head ? real.length : parts.length;
  const r = range.trim();
  if (!r) return { body: text, picked: "", total };
  const sp = span(r);
  let picked: { label: string; text: string }[];
  if (sp && kind === "xlsx") picked = real.slice(sp[0] - 1, sp[1]); // 시트 번호
  else if (sp) picked = (head ? real : parts).filter((p) => { const n = Number(p.label); return n >= sp[0] && n <= sp[1]; });
  else picked = kind === "xlsx" ? real.filter((p) => p.label.toLowerCase() === r.toLowerCase()) : [];
  if (!picked.length) return { body: "", picked: r, total };
  return { body: picked.map((p) => p.text).join(head ? "\n" : "\n\n"), picked: `${unit} ${r}`, total };
}

const norm = (s: string) => s.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();

/** 이름으로 문서 찾기: 첨부·만든 파일에 적어 둔 것(docByName), 없으면 대화들(보관한 대화 빼고)의 첨부에서. 첨부에 실린 글도 같이 */
function findDoc(name: string): { ref: DocRef; content: string } | null {
  const all = liveMessages().flatMap((m) => m.attachments ?? []).filter((f) => f.doc);
  const hit = [...all].reverse().find((f) => norm(f.name) === norm(name));
  const ref = docByName(name) ?? hit?.doc;
  return ref ? { ref, content: hit?.content ?? "" } : null;
}

/** Claude 에 원본 쪽 묶음을 싣는 결과(agent-loop 가 step.pdfPages 로 옮긴다) */
export interface PdfRead {
  text: string;
  pdf_pages: { hash: string; parts: number; from: number; to: number; text: string };
}

/** 도구 doc.read 실행 */
export async function readDoc(name: string, range = ""): Promise<string | PdfRead> {
  const found = findDoc(name);
  if (!found) {
    const atts = liveMessages().flatMap((m) => m.attachments ?? []);
    // 붙일 때 못 읽은 문서면 그 까닭을(없는 문서로 헛짚지 않게)
    const bad = [...atts].reverse().find((f) => f.docError && norm(f.name) === norm(name));
    if (bad) throw new Error(`"${bad.name}" 은 붙일 때 못 읽은 문서야 — ${bad.docError} 그래서 읽을 글이 없어`);
    const names = [...new Set(atts.filter((f) => f.doc).map((f) => f.name))];
    throw new Error(`그 이름의 문서가 대화에 없어: "${name}". 붙은 문서: ${names.join(", ") || "없음"}`);
  }
  const ref = found.ref;
  const text = await docApi.text(ref.hash).catch(() => found.content);
  const pdf = ref.kind === "pdf" && isClaudeActive() ? await pdfChunk(name, ref, text, range) : null;
  if (pdf) return pdf;
  const rest = ref.kind === "pdf" ? await unreadPages(ref, text, range) : null;
  if (!text && !rest) throw new Error(`"${name}" 의 글이 이 기기에 없어(글이 없는 문서이거나 다른 기기에서 온 대화)`);
  const s = rest ?? sliceDoc(text, ref.kind, range);
  const unit = UNIT[ref.kind];
  // PDF 의 전체 쪽 수는 원본에서 센 것(앞쪽만 읽어 둔 글은 쪽 머리가 모자라다)
  const total = ref.kind === "pdf" && ref.parts ? Math.max(ref.parts, s.total) : s.total;
  if (!s.body) throw new Error(`"${name}" 에 ${unit} ${range} 가 없어 — ${ref.kind === "xlsx" ? "시트 이름이나 번호" : `${unit} 1–${total}`}로`);
  const body = s.body.length > READ_MAX ? `${s.body.slice(0, READ_MAX)}\n…(더 있다 — 범위를 좁혀 다시 읽어)` : s.body;
  return `${DOC_DATA_NOTE}\n**${name}**${s.picked ? ` · ${s.picked}` : ""} (${unit} ${total}개 중)\n${body}${rest?.more ?? ""}`;
}

/** 저장된 글에 든 마지막 쪽 번호("## 쪽 n" 머리) */
function lastPage(text: string): number {
  let last = 0;
  for (const m of text.matchAll(/^## 쪽 (\d+)/gm)) last = Math.max(last, Number(m[1]));
  return last;
}

/**
 * 붙일 때 안 읽어 둔 쪽(폰의 큰 PDF)을 원본에서: 범위 끝이 저장된 글의 마지막 쪽을 넘고 원본이 이 기기에 있을 때만. 한 번에 20쪽 —
 * 끊었으면 다음은 어디부터인지. 아니면 null(저장된 글에서 자른다 — 문서 밖이면 거기서 까닭이 나간다)
 */
async function unreadPages(ref: DocRef, text: string, range: string): Promise<{ body: string; picked: string; total: number; more: string } | null> {
  const sp = range.trim() ? span(range) : null;
  const read = lastPage(text);
  if (!sp || sp[1] <= read || (ref.parts > 0 && read >= ref.parts)) return null;
  if (!(await docApi.has(ref.hash).catch(() => false))) return null;
  const got = await docApi.pdfText(ref.hash, sp[0], sp[1]).catch(() => null);
  if (!got || !got.text) return null;
  const end = Math.min(sp[1], got.count);
  const more = got.to < end ? `\n…(한 번에 ${got.to - got.from + 1}쪽까지라 ${got.to}쪽에서 끊었다. 다음은 ${got.to + 1}쪽부터)` : "";
  return { body: got.text, picked: got.from === got.to ? `쪽 ${got.from}` : `쪽 ${got.from}-${got.to}`, total: got.count, more };
}

/**
 * Claude 의 PDF: 원본이 이 기기에 있으면 그 쪽 묶음(범위가 없으면 앞 묶음, 길면 PDF_CHUNK_PAGES 쪽까지 — 크기가 넘치면 Rust 가 더 줄인다).
 * 원본이 없거나 범위가 문서 밖이면 null — 뽑은 글로 읽는다(범위 밖이면 거기서 까닭이 나간다)
 */
async function pdfChunk(name: string, ref: DocRef, text: string, range: string): Promise<PdfRead | null> {
  const want = range.trim() ? span(range) : [1, PDF_CHUNK_PAGES];
  if (!want || !(await docApi.has(ref.hash).catch(() => false))) return null;
  const from = Math.max(1, want[0]);
  const got = await docApi.pdfPages(ref.hash, from, Math.max(from, Math.min(want[1], from + PDF_CHUNK_PAGES - 1))).catch(() => null);
  if (!got) return null;
  const end = ref.parts ? Math.min(want[1], ref.parts) : want[1];
  const more = got.to < end ? ` — 한 번에 ${got.to - got.from + 1}쪽까지라 ${got.to}쪽에서 끊었다. 다음은 ${got.to + 1}쪽부터` : "";
  const body = text ? sliceDoc(text, "pdf", `${got.from}-${got.to}`).body : "";
  return {
    text: `**${name}** · 쪽 ${got.from}–${got.to}${ref.parts ? ` (쪽 ${ref.parts}개 중)` : ""} — 원본 쪽을 실었다${more}`,
    pdf_pages: { hash: ref.hash, parts: ref.parts, from: got.from, to: got.to, text: body.length > READ_MAX ? body.slice(0, READ_MAX) : body },
  };
}
