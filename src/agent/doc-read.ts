import { docApi } from "../api/tauri";
import { DOC_DATA_NOTE, docByName, type DocRef } from "../lib/docs";
import { useMessageStore } from "../stores/messageStore";

/**
 * 도구 doc.read(docs/neko-office-docs.md §1.5): 대화에 붙은 문서의 바꾼 글(마크다운)에서 범위만 잘라 돌려준다 — 쪽(PDF)·슬라이드(파워포인트)·
 * 시트(엑셀, 이름이나 번호)·문단(워드·HWPX). 글은 이 기기에 저장된 전체 글(docApi.text), 없으면(다른 기기에서 온 대화) 첨부에 실린 글.
 * 결과는 자료라 맨 앞에 자료 표시(DOC_DATA_NOTE)를 단다.
 */

/** 한 번에 돌려주는 글 상한(글자) */
export const READ_MAX = 20_000;

/** 나눔 머리(Rust office 추출기와 같은 꼴): PDF "## 쪽 n", 파워포인트 "## 슬라이드 n", 엑셀 "## 시트: 이름" */
const HEADS: Partial<Record<DocRef["kind"], RegExp>> = { pdf: /^## 쪽 (\d+)/, pptx: /^## 슬라이드 (\d+)/, xlsx: /^## 시트: (.+)$/ };
const UNIT: Record<DocRef["kind"], string> = { pdf: "쪽", pptx: "슬라이드", xlsx: "시트", docx: "문단", hwpx: "문단" };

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
  return { body: picked.map((p) => p.text).join(kind === "docx" || kind === "hwpx" ? "\n\n" : "\n"), picked: `${unit} ${r}`, total };
}

/** 이름으로 문서 찾기: 첨부·만든 파일에 적어 둔 것(docByName), 없으면 대화들의 첨부에서. 첨부에 실린 글도 같이 */
function findDoc(name: string): { ref: DocRef; content: string } | null {
  const norm = (s: string) => s.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();
  const all = Object.values(useMessageStore.getState().messages).flat().flatMap((m) => m.attachments ?? []).filter((f) => f.doc);
  const hit = [...all].reverse().find((f) => norm(f.name) === norm(name));
  const ref = docByName(name) ?? hit?.doc;
  return ref ? { ref, content: hit?.content ?? "" } : null;
}

/** 도구 doc.read 실행 */
export async function readDoc(name: string, range = ""): Promise<string> {
  const found = findDoc(name);
  if (!found) {
    const names = [...new Set(Object.values(useMessageStore.getState().messages).flat().flatMap((m) => m.attachments ?? []).filter((f) => f.doc).map((f) => f.name))];
    throw new Error(`그 이름의 문서가 대화에 없어: "${name}". 붙은 문서: ${names.join(", ") || "없음"}`);
  }
  const text = await docApi.text(found.ref.hash).catch(() => found.content);
  if (!text) throw new Error(`"${name}" 의 글이 이 기기에 없어(글이 없는 문서이거나 다른 기기에서 온 대화)`);
  const s = sliceDoc(text, found.ref.kind, range);
  const unit = UNIT[found.ref.kind];
  if (!s.body) throw new Error(`"${name}" 에 ${unit} ${range} 가 없어 — ${found.ref.kind === "xlsx" ? "시트 이름이나 번호" : `${unit} 1–${s.total}`}로`);
  const body = s.body.length > READ_MAX ? `${s.body.slice(0, READ_MAX)}\n…(더 있다 — 범위를 좁혀 다시 읽어)` : s.body;
  return `${DOC_DATA_NOTE}\n**${name}**${s.picked ? ` · ${s.picked}` : ""} (${unit} ${s.total}개 중)\n${body}`;
}
