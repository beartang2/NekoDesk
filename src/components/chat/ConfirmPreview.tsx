import { FIGURE_LINE } from "../../agent/tools/newsFigures";
import type { ConfirmFigures } from "../../agent/types";
import { openViewer } from "../viewer/Viewer";

const png = (base64: string) => `data:image/png;base64,${base64}`;

export type PreviewPart = string | { n: number; caption: string; src: string };

/**
 * 확인 글을 그림 줄 자리에서 나눈다: 글 · 그림 · 글. 넘겨받은 그림의 번호를 가리킨 줄만 그림이 되고, 나머지는 글 그대로다.
 * 그림 줄 앞뒤의 빈 줄은 뺀다(그림과 글 사이는 화면이 띄운다)
 */
export function previewParts(code: string, images: ConfirmFigures["images"]): PreviewPart[] {
  const parts: PreviewPart[] = [];
  let text: string[] = [];
  const flush = () => {
    const t = text.join("\n").replace(/^\n+|\n+$/g, "");
    if (t) parts.push(t);
    text = [];
  };
  for (const line of code.split("\n")) {
    const m = FIGURE_LINE.exec(line.trim());
    const img = m ? images.find((i) => i.n === Number(m[2])) : undefined;
    if (m && img) {
      flush();
      parts.push({ n: img.n, caption: m[1].trim(), src: png(img.data) });
    } else text.push(line);
  }
  flush();
  return parts;
}

/**
 * 확인 창의 본문. 보통은 글자 그대로(`<pre>`). 기사 올리기에 그림이 있으면(docs/neko-news.md §12.7) 올라갈 모양대로 같이 보인다:
 * 썸네일은 맨 위, 본문 그림은 글 속 그 줄 자리에, 그림 설명은 그림 밑 캡션으로. 글자·버튼은 더하지 않는다.
 * 그림을 누르면 채팅 그림과 같은 뷰어로 크게 본다(맥 뷰어 창, 폰 PhoneViewer)
 */
export function ConfirmPreview({ code, figures }: { code: string; figures?: ConfirmFigures }) {
  if (!figures) return <pre className="confirm-banner__code">{code}</pre>;
  const img = (src: string, name: string, alt: string) => (
    <img className="confirm-figure__img" src={src} alt={alt} onClick={() => openViewer({ name: `${name}.png`, dataUrl: src })} />
  );
  return (
    <div className="confirm-banner__code confirm-banner__code--figures">
      {figures.thumbnail && img(png(figures.thumbnail), "뉴스 썸네일", "썸네일")}
      {previewParts(code, figures.images).map((p, i) => typeof p === "string" ? <p key={i}>{p}</p> : (
        <figure key={i} className="confirm-figure">
          {img(p.src, `뉴스 그림 ${p.n}`, p.caption)}
          <figcaption>{p.caption}</figcaption>
        </figure>
      ))}
    </div>
  );
}
