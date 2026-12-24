// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";

/**
 * 네코가 만든 HTML 실험의 격리 보기(docs/neko-chat-files.md §2.3, 사용자 결정 2026-12-10): 앱과 다른 출처(nekoexp://)의 sandbox 틀.
 * 맥은 따로 뜨는 보기 창(neko-exp), 실험 탭의 HTML 실험은 맞추는 설정의 본문으로 연다. Rust 쪽 CSP 머리는 exp_view.rs 시험
 */
const h = vi.hoisted(() => ({
  invoke: vi.fn(async (cmd: string, ..._a: unknown[]) => (cmd === "exp_stage" ? "tok" : null) as unknown),
  emits: [] as unknown[][], handlers: new Map<string, (e: { payload: unknown }) => void>(), title: vi.fn(async (_t: string) => {}),
  body: null as string | null, viewer: vi.fn(),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: h.invoke }));
vi.mock("@tauri-apps/api/event", () => ({
  emitTo: async (...a: unknown[]) => { h.emits.push(a); },
  listen: async (ev: string, cb: (e: { payload: unknown }) => void) => { h.handlers.set(ev, cb); return () => {}; },
}));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({ setTitle: h.title }) }));
vi.mock("../api/tauri", async (orig) => ({ ...(await orig<object>()), settingsApi: { get: async () => h.body, set: async () => {} }, giftsApi: { add: async () => {}, patch: async () => {}, remove: async () => {} } }));
vi.mock("../components/viewer/Viewer", () => ({ openViewer: h.viewer }));

import { ExpFrame } from "../components/viewer/ExpFrame";
import { ExpWindow } from "../neko/ExpWindow";
import { EXP_OPEN_KEY, openHtml, parseExpOpen } from "./expView";
import { openProgram } from "../neko/program/programWindow";
import { parseProgram, useNekoGifts, type NekoGift } from "../neko/gifts";

beforeEach(() => { h.invoke.mockClear(); h.emits = []; h.handlers.clear(); h.body = null; h.viewer.mockClear(); localStorage.clear(); });
afterEach(cleanup);

describe("격리 틀", () => {
  it("다른 출처 nekoexp://localhost/<표>, sandbox 는 스크립트만(같은 출처·팝업·폼·이동 없음), srcdoc·권한 없음", () => {
    render(<ExpFrame token="a b" name="빛" />);
    const f = document.querySelector("iframe")!;
    expect(f.getAttribute("src")).toBe("nekoexp://localhost/a%20b");
    expect(f.getAttribute("sandbox")).toBe("allow-scripts");
    expect(f.hasAttribute("srcdoc") || f.hasAttribute("allow")).toBe(false);
    expect(f.getAttribute("referrerpolicy")).toBe("no-referrer");
  });
});

describe("맥 보기 창", () => {
  it("본문을 맡기고 보기 창을 띄워 알린다 — 새 창은 localStorage 로, 떠 있는 창은 알림으로 받는다", async () => {
    await openHtml("빛.html", "<p>빛</p>");
    expect(h.invoke).toHaveBeenNthCalledWith(1, "exp_stage", { html: "<p>빛</p>" });
    expect(h.invoke).toHaveBeenNthCalledWith(2, "panel_open", { kind: "neko-exp" });
    expect(h.emits).toEqual([["neko-exp", "exp-open", { token: "tok", name: "빛.html" }]]);
    expect(parseExpOpen(JSON.parse(localStorage.getItem(EXP_OPEN_KEY)!))).toEqual({ token: "tok", name: "빛.html" });
  });

  it("창은 틀 하나 — 제목은 실험 이름, 다른 실험이 오면 바꿔 단다", async () => {
    localStorage.setItem(EXP_OPEN_KEY, JSON.stringify({ token: "t1", name: "하나" }));
    render(<ExpWindow />);
    expect(document.querySelector("iframe")!.getAttribute("src")).toBe("nekoexp://localhost/t1");
    await vi.waitFor(() => expect(h.title).toHaveBeenCalledWith("하나"));
    await vi.waitFor(() => expect(h.handlers.has("exp-open")).toBe(true));
    act(() => h.handlers.get("exp-open")!({ payload: { token: "t2", name: "둘" } }));
    expect(document.querySelectorAll("iframe")).toHaveLength(1);
    expect(document.querySelector("iframe")!.getAttribute("src")).toBe("nekoexp://localhost/t2");
    act(() => h.handlers.get("exp-open")!({ payload: { token: 3 } })); // 망가진 알림은 버린다
    expect(document.querySelector("iframe")!.getAttribute("src")).toBe("nekoexp://localhost/t2");
  });
});

describe("실험 탭의 HTML 실험", () => {
  const html: NekoGift = { id: "h1", at: "2026-12-10T00:00:00Z", title: "빛", body: "", shape: { v: 1, parts: [] }, program: parseProgram({ html: true, topic: "빛" })! };

  it("칸: 코드 없이 html 만 — 옛 꼴(코드 없음)은 여전히 버린다", () => {
    expect(parseProgram({ html: true, code: "몰래", gl: true, topic: "빛" })).toMatchObject({ v: 1, html: true, code: "", gl: false, topic: "빛" });
    expect(parseProgram({ topic: "빛" })).toBeNull();
  });

  it("열면 맞추는 설정의 본문을 격리 보기로, 아직 안 왔으면 글 한 줄", async () => {
    useNekoGifts.setState({ gifts: [html], loaded: true });
    h.body = "<p>본문</p>";
    openProgram("h1");
    await vi.waitFor(() => expect(h.invoke).toHaveBeenCalledWith("exp_stage", { html: "<p>본문</p>" }));
    h.body = null;
    openProgram("h1");
    await vi.waitFor(() => expect(h.viewer).toHaveBeenCalledWith({ name: "빛", text: expect.stringContaining("아직 이 기기에 오지 않았습니다") }));
  });

  it("버리면 따로 둔 본문(proghtml:<id>)도 지운다 — 상자 실험·물건은 안 부른다", () => {
    useNekoGifts.setState({ gifts: [html, { ...html, id: "j1", program: parseProgram({ code: "app.print(1)" })! }], loaded: true });
    useNekoGifts.getState().remove("j1");
    expect(h.invoke).not.toHaveBeenCalledWith("prog_html_remove", expect.anything());
    useNekoGifts.getState().remove("h1");
    expect(h.invoke).toHaveBeenCalledWith("prog_html_remove", { id: "h1" });
  });
});
