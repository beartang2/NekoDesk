// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";

/** 기사 올리기 확인 창의 그림(docs/neko-news.md §12.7): 썸네일은 맨 위, 본문 그림은 글 속 그 줄 자리에, 그림 설명은 캡션 */
const invoke = vi.hoisted(() => vi.fn(async () => null));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ emit: vi.fn(async () => {}), listen: vi.fn(async () => () => {}) }));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({}) }));

import { ConfirmPreview, previewParts } from "./ConfirmPreview";

afterEach(() => { cleanup(); invoke.mockClear(); });

const CODE = ["제목", "요약", "첫 문단.\n\n![무엇이 무엇으로 이어지는지](#2)\n\n둘째 문단.\n\n![차례](#3)\n\n끝 문단.", "- 출처 https://a.example.com"].join("\n\n");
const FIGURES = { thumbnail: "VEhVTUI=", images: [{ n: 2, data: "VFdP" }, { n: 3, data: "VEhSRUU=" }] };

describe("확인 글 나누기", () => {
  it("그림 줄 자리에서 글 · 그림 · 글로 나뉜다. 그림 줄 앞뒤 빈 줄은 빠지고 글 안의 빈 줄은 그대로다", () => {
    expect(previewParts(CODE, FIGURES.images)).toEqual([
      "제목\n\n요약\n\n첫 문단.",
      { n: 2, caption: "무엇이 무엇으로 이어지는지", src: "data:image/png;base64,VFdP" },
      "둘째 문단.",
      { n: 3, caption: "차례", src: "data:image/png;base64,VEhSRUU=" },
      "끝 문단.\n\n- 출처 https://a.example.com",
    ]);
  });

  it("넘겨받지 않은 번호를 가리킨 줄, 글 줄에 붙은 그림 문법은 글 그대로 남는다", () => {
    const code = "앞\n\n![없는 그림](#9)\n\n글 속 ![붙은](#2) 것\n\n뒤";
    expect(previewParts(code, FIGURES.images)).toEqual([code]);
  });
});

describe("확인 창 본문", () => {
  it("그림이 없으면 지금과 똑같다: 글자 그대로의 pre 하나", () => {
    const { container } = render(<ConfirmPreview code={CODE} />);
    expect(container.innerHTML).toBe(`<pre class="confirm-banner__code">${CODE}</pre>`);
  });

  it("그림이 있으면 썸네일이 맨 위, 본문 그림은 그 줄 자리에, 그림 설명은 캡션으로. 그림 문법 줄과 새 글자·버튼은 없다", () => {
    const { container } = render(<ConfirmPreview code={CODE} figures={FIGURES} />);
    const box = container.firstElementChild!;
    expect([...box.children].map((e) => e.tagName)).toEqual(["IMG", "P", "FIGURE", "P", "FIGURE", "P"]);
    expect((box.children[0] as HTMLImageElement).src).toBe("data:image/png;base64,VEhVTUI=");
    expect(box.children[2].querySelector("img")!.src).toBe("data:image/png;base64,VFdP");
    expect(box.children[2].querySelector("figcaption")!.textContent).toBe("무엇이 무엇으로 이어지는지");
    expect(box.children[4].querySelector("figcaption")!.textContent).toBe("차례");
    // 보이는 글 = 원래 글에서 그림 줄이 캡션으로 바뀐 것뿐
    expect(box.textContent).toBe("제목\n\n요약\n\n첫 문단.무엇이 무엇으로 이어지는지둘째 문단.차례끝 문단.\n\n- 출처 https://a.example.com");
    expect(box.textContent).not.toContain("![");
    expect(container.querySelectorAll("button")).toHaveLength(0);
  });

  it("썸네일이 없는 글은 본문 그림만 그린다", () => {
    const { container } = render(<ConfirmPreview code={CODE} figures={{ thumbnail: null, images: [FIGURES.images[0]] }} />);
    expect(container.querySelectorAll("img")).toHaveLength(1);
    expect(container.textContent).toContain("![차례](#3)"); // 그림을 못 받은 줄은 글 그대로
  });

  it("그림을 누르면 채팅 그림과 같은 뷰어로 크게 본다", () => {
    const { container } = render(<ConfirmPreview code={CODE} figures={FIGURES} />);
    fireEvent.click(container.querySelectorAll("img")[1]);
    expect(invoke).toHaveBeenCalledWith("viewer_open", { item: { name: "뉴스 그림 2.png", dataUrl: "data:image/png;base64,VFdP" } });
  });
});
