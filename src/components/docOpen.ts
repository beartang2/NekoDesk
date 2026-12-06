import { startDrag } from "@crabnebula/tauri-plugin-drag";
import { docApi } from "../api/tauri";
import type { DocRef } from "../lib/docs";
import { openViewer } from "./Viewer";

/**
 * 오피스 문서 카드를 눌렀을 때(docs/neko-office-docs.md §10.3 의 카드·미리보기): 기기 훑어보기로 연다(맥 QLPreviewPanel, 폰
 * QLPreviewController). 저장·공유는 그 창의 단추라 앱에는 단추를 더하지 않는다.
 * - HWPX 는 훑어보기가 못 연다 — 바꿔 둔 글을 지금 뷰어의 글 보기로 보인다.
 * - 훑어보기를 못 띄우면(명령이 아직 없는 빌드 포함) 같은 글 보기로 대신한다. 글도 없으면 아무 일도 안 한다.
 */
export async function openDoc(name: string, doc: DocRef): Promise<void> {
  const asText = async () => openViewer({ name, text: await docApi.text(doc.hash) });
  if (doc.kind === "hwpx") return asText().catch(() => {});
  // 훑어보기 명령(docApi.preview)은 미용사가 붙인다 — 붙기 전 빌드에서는 없으니 있는지 보고 부른다
  const preview = (docApi as typeof docApi & { preview?: (hash: string, name: string) => Promise<void> }).preview;
  try {
    if (!preview) throw new Error("훑어보기 명령이 없다");
    await preview(doc.hash, name);
  } catch {
    await asText().catch(() => {});
  }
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
