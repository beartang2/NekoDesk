import { startDrag } from "@crabnebula/tauri-plugin-drag";
import { docApi, madeApi } from "../api/tauri";
import type { DocRef } from "../lib/docs";
import { IS_PHONE } from "../lib/platform";
import { openViewer } from "./Viewer";

/**
 * 오피스 문서 카드를 눌렀을 때(docs/neko-office-docs.md §10.3 의 카드·미리보기): 기기 훑어보기로 연다(맥 QLPreviewPanel, 폰
 * QLPreviewController). 저장·공유는 그 창의 단추라 앱에는 단추를 더하지 않는다.
 * - HWPX 는 훑어보기가 못 연다 — 바꿔 둔 글을 지금 뷰어의 글 보기로 보인다.
 * - 훑어보기를 못 띄우면 같은 글 보기로 대신한다(조용히 — 미용사와 정함). 글도 없으면 아무 일도 안 한다.
 */
export async function openDoc(name: string, doc: DocRef): Promise<void> {
  const asText = async () => openViewer({ name, text: await docApi.text(doc.hash) });
  if (doc.kind === "hwpx" || doc.kind === "hwp") return asText().catch(() => {});
  await docApi.preview(doc.hash, name).catch(() => asText().catch(() => {}));
}

/** data URL 의 글 본문(글 종류일 때만). 아니면 null */
export function madeText(data: string): string | null {
  const m = /^data:([^;,]+);base64,(.*)$/s.exec(data);
  if (!m || !/^(text\/|application\/(json|xml))/.test(m[1])) return null;
  try {
    return new TextDecoder().decode(Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0)));
  } catch {
    return null;
  }
}

/**
 * 네코가 코드로 만든 파일 카드(docs/neko-chat-files.md): 본문을 원래 이름으로 풀어 기기 훑어보기로 연다(맥 qlmanage — 앱 밖 프로세스,
 * 폰 QLPreviewController). 폰의 HTML 은 앱 안 장의 격리 틀로(스크립트·바깥 연결 없음, 앱과 다른 출처 — PhoneViewer HTML_GUARD).
 * 훑어보기를 못 띄우면 글 파일은 지금 뷰어의 글 보기로(글자로만), 아니면 조용히
 */
export async function openMade(name: string, data: string): Promise<void> {
  if (IS_PHONE && /^data:text\/html[;,]/.test(data)) {
    const html = madeText(data);
    if (html !== null) return openViewer({ name, html });
  }
  await madeApi.preview(name, data).catch(() => {
    const text = madeText(data);
    if (text !== null) openViewer({ name, text });
  });
}

let icon: string | null = null;
/** 끌어낼 때 커서에 붙는 그림(임시 보관함과 같은 문서 그림) */
function dragIcon(): string {
  if (icon) return icon;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.font = "48px system-ui";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("📄", 32, 36);
  }
  return (icon = canvas.toDataURL("image/png"));
}

/** 맥: 카드를 끌어내면 원본 파일이 나간다(Finder·다른 앱에 놓기). 원본이 이 기기에 없으면 아무 일도 안 한다 */
export async function dragDocOut(doc: DocRef): Promise<void> {
  const path = await docApi.path(doc.hash).catch(() => null);
  if (path) await startDrag({ item: [path], icon: dragIcon() }).catch(() => {});
}
