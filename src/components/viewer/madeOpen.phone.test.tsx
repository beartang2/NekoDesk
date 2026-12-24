// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";

/** 폰에서 만든 파일 열기(docs/neko-chat-files.md §1·§2.3): HTML 은 앱 안 장의 격리 보기(nekoexp:// sandbox 틀 — 스크립트는 돌고 바깥 연결·앱 자료·Tauri 통로는 없다), 나머지는 기기 훑어보기 */
const h = vi.hoisted(() => ({ invoke: vi.fn(async (cmd: string, ..._a: unknown[]) => (cmd === "exp_stage" ? "tok" : null) as unknown) }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: h.invoke }));
vi.mock("../../lib/platform", async (orig) => ({ ...(await orig<object>()), IS_PHONE: true }));

import { openMade } from "./docOpen";
import { PhoneViewer } from "./PhoneViewer";

afterEach(() => { cleanup(); h.invoke.mockClear(); });

describe("폰에서 만든 파일 열기", () => {
  it("HTML: 본문을 맡기고 앱 안 장에 다른 출처의 sandbox 틀로 — 스크립트만 되고 같은 출처·폼·팝업·이동은 없다. 훑어보기는 안 부른다", async () => {
    render(<PhoneViewer />);
    await act(() => openMade("page.html", "data:text/html;base64,PHA+aGk8L3A+"));
    expect(h.invoke).toHaveBeenCalledWith("exp_stage", { html: "<p>hi</p>" });
    const frame = await vi.waitFor(() => document.querySelector("iframe.phone-viewer__html")!);
    expect(frame.getAttribute("src")).toBe("nekoexp://localhost/tok");
    expect(frame.getAttribute("sandbox")).toBe("allow-scripts");
    expect(frame.hasAttribute("srcdoc")).toBe(false);
    expect(h.invoke).not.toHaveBeenCalledWith("made_preview", expect.anything());
    expect(h.invoke).not.toHaveBeenCalledWith("panel_open", expect.anything()); // 폰엔 따로 뜨는 창이 없다
  });

  it("그 밖(표·글·PDF …)은 기기 훑어보기(QLPreviewController)", async () => {
    await openMade("data.csv", "data:text/csv;base64,YSxi");
    expect(h.invoke).toHaveBeenCalledWith("made_preview", { name: "data.csv", data: "data:text/csv;base64,YSxi" });
  });
});
