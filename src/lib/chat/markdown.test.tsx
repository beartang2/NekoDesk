// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import ReactMarkdown from "react-markdown";

const h = vi.hoisted(() => ({ invoke: vi.fn(async () => null) }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: h.invoke }));

import { MD_PLUGINS, MD_SAFE, isLocalImage } from "./markdown";

afterEach(() => { cleanup(); h.invoke.mockClear(); });
const md = (text: string) => render(<ReactMarkdown remarkPlugins={MD_PLUGINS} components={MD_SAFE}>{text}</ReactMarkdown>).container;

describe("마크다운의 그림·링크(채팅 답·요약·업데이트 노트가 같이 쓴다)", () => {
  it("밖의 그림은 불러오지 않고 링크로 보인다 — 읽기만 해도 그 주소로 요청이 나가지 않게", () => {
    const c = md("본문 ![고양이](https://example.com/cat.png?q=1) 끝");
    expect(c.querySelector("img")).toBeNull();
    const a = c.querySelector("a")!;
    expect(a.textContent).toBe("고양이");
    expect(a.getAttribute("href")).toBe("https://example.com/cat.png?q=1");
    // 설명 글이 없으면 '그림'
    expect(md("![](http://example.com/x.gif)").querySelector("a")!.textContent).toBe("그림");
    // 링크 안의 그림도 마찬가지
    expect(md("[![배지](https://example.com/b.svg)](https://example.com)").querySelector("img")).toBeNull();
  });

  it("앱이 만든 그림(data:·blob:)만 그림으로 친다", () => {
    expect(isLocalImage("data:image/png;base64,AAAA")).toBe(true);
    expect(isLocalImage("blob:tauri://localhost/1234")).toBe(true);
    for (const out of ["https://example.com/a.png", "http://127.0.0.1/a.png", "//example.com/a.png", "data:text/html,<p>", "", undefined]) expect(isLocalImage(out)).toBe(false);
    const Img = MD_SAFE.img as (p: { src?: string; alt?: string }) => React.ReactElement;
    expect(render(<Img src="data:image/png;base64,AAAA" alt="그린 것" />).container.querySelector("img")!.getAttribute("src")).toBe("data:image/png;base64,AAAA");
  });

  it("링크는 창 안에서 열리지 않고 기본 브라우저로 넘긴다", () => {
    const a = md("[문서](https://example.com/doc)").querySelector("a")!;
    const ev = new MouseEvent("click", { bubbles: true, cancelable: true });
    a.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    expect(h.invoke).toHaveBeenCalledWith("open_external_url", { url: "https://example.com/doc" });
    // 그림 대신 보이는 링크도 같은 길
    fireEvent.click(md("![x](https://example.com/i.png)").querySelector("a")!);
    expect(h.invoke).toHaveBeenLastCalledWith("open_external_url", { url: "https://example.com/i.png" });
  });
});
