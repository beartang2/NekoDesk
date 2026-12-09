// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";

/** 폰에서 만든 파일 열기(docs/neko-chat-files.md §1): HTML 은 앱 안 장의 격리 틀(스크립트·바깥 연결 없음), 나머지는 기기 훑어보기 */
const h = vi.hoisted(() => ({ invoke: vi.fn(async (..._a: unknown[]) => null as unknown) }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: h.invoke }));
vi.mock("../lib/platform", async (orig) => ({ ...(await orig<object>()), IS_PHONE: true }));

import { openMade } from "./docOpen";
import { HTML_GUARD, PhoneViewer } from "./PhoneViewer";

afterEach(() => { cleanup(); h.invoke.mockClear(); });

describe("폰에서 만든 파일 열기", () => {
  it("HTML: 앱 안 장에 sandbox 틀로 — 스크립트·폼·이동이 없고 앞에 정책이 붙는다. 훑어보기는 안 부른다", async () => {
    render(<PhoneViewer />);
    await act(() => openMade("page.html", "data:text/html;base64,PHA+aGk8L3A+"));
    const frame = document.querySelector("iframe.phone-viewer__html")!;
    expect(frame.getAttribute("sandbox")).toBe("");
    expect(frame.getAttribute("srcdoc")).toBe(`${HTML_GUARD}<p>hi</p>`);
    expect(HTML_GUARD).toContain("default-src 'none'");
    expect(h.invoke).not.toHaveBeenCalled();
  });

  it("그 밖(표·글·PDF …)은 기기 훑어보기(QLPreviewController)", async () => {
    await openMade("data.csv", "data:text/csv;base64,YSxi");
    expect(h.invoke).toHaveBeenCalledWith("made_preview", { name: "data.csv", data: "data:text/csv;base64,YSxi" });
  });
});
