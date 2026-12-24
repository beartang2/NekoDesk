import { startDrag } from "@crabnebula/tauri-plugin-drag";
import { docApi, madeApi } from "../../api/tauri";
import type { DocRef } from "../../lib/docs";
import { openHtml } from "../../lib/expView";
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
 * 네코가 코드로 만든 파일 카드(docs/neko-chat-files.md): HTML 은 격리 보기로(lib/expView — 스크립트는 돌고 바깥 연결·앱 자료·Tauri 통로는
 * 없다, 맥은 따로 뜨는 창·폰은 앱 안의 장). 그 밖의 파일은 원래 이름으로 풀어 기기 훑어보기로(맥 qlmanage — 앱 밖 프로세스, 폰
 * QLPreviewController). 훑어보기를 못 띄우면 글 파일은 지금 뷰어의 글 보기로(글자로만), 아니면 조용히
 */
export async function openMade(name: string, data: string): Promise<void> {
  if (/^data:text\/html[;,]/.test(data)) {
    const html = madeText(data);
    if (html !== null) return openHtml(name, html).catch(() => openViewer({ name, text: html }));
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
