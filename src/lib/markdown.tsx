import remarkGfm from "remark-gfm";
import { invoke } from "@tauri-apps/api/core";
import type { Components, Options } from "react-markdown";

/**
 * 채팅 마크다운 플러그인 한 곳. GFM(표·링크 등)을 쓰되 물결 하나는 취소선으로 보지 않는다 — "1~16번 (id 33~1014)" 의 물결 사이가
 * 취소선이 됐다(사용자). 취소선은 ~~두 개~~ 만
 */
export const MD_PLUGINS: Options["remarkPlugins"] = [[remarkGfm, { singleTilde: false }]];

/** 앱이 스스로 만든 그림 주소인가(data:·blob:). 밖의 주소(http·https …)는 그리지 않는다 */
export const isLocalImage = (src: unknown): src is string => typeof src === "string" && /^(data:image\/|blob:)/i.test(src.trim());

/** 링크: 앱 창 안에서 열지 않고 기본 브라우저로(http·https 만, Rust 가 다시 확인한다) */
export function ExternalLink({ href, children }: { href?: string; children?: React.ReactNode }) {
  return (
    <a
      href={href}
      onClick={(e) => {
        e.preventDefault();
        if (href) invoke("open_external_url", { url: href }).catch(() => {});
      }}
    >
      {children}
    </a>
  );
}

/**
 * 마크다운을 그리는 모든 곳(채팅 답·요약·업데이트 노트)이 같이 쓰는 링크·그림.
 * - 그림: 밖의 주소는 불러오지 않는다 — 글을 읽기만 해도 그 주소로 요청이 나가, 주소에 실린 것이 누르지 않아도 밖으로 나간다.
 *   대신 링크로 보인다(누르면 브라우저에서 열린다). 앱이 만든 그림(data:·blob:)만 그린다.
 * - 링크: 창 안에서 다른 페이지로 넘어가지 않게 가로챈다.
 */
export const MD_SAFE: Components = {
  a: ({ href, children }) => <ExternalLink href={href}>{children}</ExternalLink>,
  img: ({ src, alt }) =>
    isLocalImage(src) ? <img src={src} alt={alt ?? ""} />
      : typeof src === "string" && src ? <ExternalLink href={src}>{alt || "그림"}</ExternalLink>
      : <>{alt}</>,
};
