// @vitest-environment jsdom

import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, within } from "@testing-library/react";

/** 선물함 실험 탭(docs/neko-program-gift.md §8.1): 목록·쪽 넘기기·상세, 실행은 맥에서만 */
const invoke = vi.hoisted(() => vi.fn(async () => null));
const phone = vi.hoisted(() => ({ on: false }));
const openProgram = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ emit: vi.fn(async () => {}), listen: vi.fn(async () => () => {}) }));
vi.mock("../lib/platform", async (orig) => ({ ...(await orig<Record<string, unknown>>()), get IS_PHONE() { return phone.on; } }));
vi.mock("./program/programWindow", () => ({ openProgram }));

import { NekoGiftPanel } from "./NekoGiftBox";
import { useNekoGifts, type GiftProgram, type NekoGift } from "./gifts";

const shape = { v: 1 as const, parts: [{ t: "circle" as const, x: 0, y: -8, r: 8, c: "red" as const }] };
const program = (over: Partial<GiftProgram> = {}): GiftProgram => ({
  v: 1, code: "app.frame(() => {})", gl: false, topic: "주제", about: "무엇인지 글", how: "조작 글", study: "공부한 글\n둘째 줄",
  sources: [{ url: "https://a.example/paper", title: "논문 제목" }, { url: "https://b.example/x?y=1", title: "" }], made: "2026-12-02T00:00:00Z", ...over,
});
/** n 개: p1(가장 오래됨) … pn(가장 새것) */
const programs = (n: number): NekoGift[] => Array.from({ length: n }, (_, i) => ({
  id: `p${i + 1}`, at: new Date(Date.UTC(2026, 10, 1 + i)).toISOString(), title: `실험${i + 1}`, body: `네코 글${i + 1}`, shape, program: program(),
}));
const gift: NekoGift = { id: "g1", at: "2026-12-01T00:00:00Z", title: "돌멩이", body: "", shape };
const titles = () => [...document.querySelectorAll(".neko-progs__title")].map((e) => e.textContent);
const at = () => document.querySelector(".pager__at")?.textContent;
const tab = (name: string) => fireEvent.click(screen.getByRole("radio", { name }));
/** 칸을 눌러 상세를 연다 */
const peek = (title: string) => fireEvent.click(screen.getByText(title, { selector: ".neko-progs__title" }));
const card = () => screen.getByRole("dialog");

let width = 568; // 격자 폭(css px): 기본 창 600 − 여백 32 → 3열
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => width });
  globalThis.ResizeObserver = class { observe() {} disconnect() {} } as unknown as typeof ResizeObserver;
  HTMLCanvasElement.prototype.getContext = (() => null) as never; // jsdom 엔 캔버스 그리기가 없다
});
beforeEach(() => { width = 568; phone.on = false; invoke.mockClear(); openProgram.mockClear(); localStorage.clear(); useNekoGifts.setState({ gifts: [], loaded: true }); });
afterEach(cleanup);

describe("실험 탭", () => {
  it("탭은 선물 · 사진첩 · 가구 · 실험 순서. 프로그램은 실험 탭에만 보이고 선물·사진첩 탭에서는 빠진다. 고른 탭을 기억한다", () => {
    useNekoGifts.setState({ gifts: [gift, ...programs(1)] });
    const first = render(<NekoGiftPanel />);
    expect(screen.getAllByRole("radio").map((b) => b.textContent)).toEqual(["선물", "사진첩", "가구", "실험"]);
    expect([...document.querySelectorAll(".neko-gifts__title")].map((e) => e.textContent)).toEqual(["돌멩이"]);
    expect(screen.getByText(/^선물 1개/)).toBeTruthy(); // 개수도 물건만 센다
    tab("사진첩");
    expect([...document.querySelectorAll(".neko-gifts__title, .neko-progs__title")]).toHaveLength(0); // 사진첩에도 안 나온다
    tab("실험");
    expect(titles()).toEqual(["실험1"]);
    expect(screen.queryByText("돌멩이")).toBeNull();
    expect(document.querySelector(".neko-progs__body")?.textContent).toBe("네코 글1");
    first.unmount();
    render(<NekoGiftPanel />);
    expect(titles()).toEqual(["실험1"]);
  });

  it("쪽 넘기기: 한 쪽 = 열 수 × 3줄(기본 창 3열 9개, 폰 2열 6개), 최신순. 한 쪽이면 숨긴다", () => {
    localStorage.setItem("nekodesk_giftbox_tab", "programs");
    useNekoGifts.setState({ gifts: programs(30) });
    const mac = render(<NekoGiftPanel />);
    expect(titles()).toEqual(Array.from({ length: 9 }, (_, i) => `실험${30 - i}`));
    expect(at()).toBe("1 / 4");
    fireEvent.click(screen.getByRole("button", { name: "다음 쪽" }));
    expect(titles()[0]).toBe("실험21");
    mac.unmount();
    width = 343; // 폰 375 − 여백 32
    const ph = render(<NekoGiftPanel />);
    expect(titles()).toHaveLength(6);
    expect(at()).toBe("1 / 5");
    ph.unmount();
    useNekoGifts.setState({ gifts: programs(6) });
    render(<NekoGiftPanel />);
    expect(document.querySelector(".pager")).toBeNull();
  });

  it("칸을 누르면 상세: 네코 글·무엇인지·조작·공부한 것·출처. 출처는 기본 브라우저로 열고, 이름이 비면 호스트를 보인다", async () => {
    localStorage.setItem("nekodesk_giftbox_tab", "programs");
    useNekoGifts.setState({ gifts: programs(1) });
    render(<NekoGiftPanel />);
    peek("실험1");
    const c = within(card());
    for (const t of ["네코 글1", "무엇인지 글", "조작 글"]) expect(c.getByText(t)).toBeTruthy();
    expect(c.getByText(/공부한 글\s+둘째 줄/)).toBeTruthy();
    expect(c.getAllByRole("link").map((a) => a.textContent)).toEqual(["논문 제목", "b.example"]);
    fireEvent.click(c.getByRole("link", { name: "b.example" }));
    expect(invoke).toHaveBeenCalledWith("open_external_url", { url: "https://b.example/x?y=1" });
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull()); // 옅어지며 나간 뒤 빠진다
  });

  it("글은 글자로만 그린다(태그가 섞여도 요소가 되지 않는다). http(s) 아닌 출처는 링크가 아니다", () => {
    localStorage.setItem("nekodesk_giftbox_tab", "programs");
    useNekoGifts.setState({ gifts: [{ ...programs(1)[0], program: program({ study: "<img src=x onerror=alert(1)>", sources: [{ url: "javascript:alert(1)", title: "나쁜 것" }] }) }] });
    render(<NekoGiftPanel />);
    peek("실험1");
    expect(card().querySelector("img")).toBeNull();
    expect(within(card()).getByText("<img src=x onerror=alert(1)>")).toBeTruthy();
    expect(within(card()).queryByRole("link")).toBeNull();
    expect(within(card()).getByText("나쁜 것")).toBeTruthy();
  });

  it("맥: 상세의 실행이 그 id 로 실행 창을 연다", () => {
    localStorage.setItem("nekodesk_giftbox_tab", "programs");
    useNekoGifts.setState({ gifts: programs(2) });
    render(<NekoGiftPanel />);
    peek("실험2");
    fireEvent.click(within(card()).getByRole("button", { name: "실행" }));
    expect(openProgram).toHaveBeenCalledWith("p2");
  });

  it("폰: 보기만 — 실행 버튼도 조작 글도 없다. 공부한 것·출처는 보인다", () => {
    phone.on = true;
    localStorage.setItem("nekodesk_giftbox_tab", "programs");
    useNekoGifts.setState({ gifts: programs(1) });
    render(<NekoGiftPanel />);
    peek("실험1");
    expect(within(card()).queryByRole("button", { name: "실행" })).toBeNull();
    expect(within(card()).queryByText("조작 글")).toBeNull();
    expect(within(card()).getByText("무엇인지 글")).toBeTruthy();
    expect(within(card()).getAllByRole("link")).toHaveLength(2);
  });

  it("폰: 채팅에서 만든 HTML 실험은 실행(격리 보기)과 조작 글이 있다 — 사용자 결정 2026-12-10", () => {
    phone.on = true;
    localStorage.setItem("nekodesk_giftbox_tab", "programs");
    useNekoGifts.setState({ gifts: [{ ...programs(1)[0], program: program({ code: "", html: true, sources: [] }) }] });
    render(<NekoGiftPanel />);
    peek("실험1");
    expect(within(card()).getByText("조작 글")).toBeTruthy();
    fireEvent.click(within(card()).getByRole("button", { name: "실행" }));
    expect(openProgram).toHaveBeenCalledWith("p1");
  });

  it("상세의 버리기: 다시 묻고, 버리면 목록에서 빠진다", async () => {
    localStorage.setItem("nekodesk_giftbox_tab", "programs");
    useNekoGifts.setState({ gifts: programs(2) });
    render(<NekoGiftPanel />);
    peek("실험2");
    fireEvent.click(within(card()).getByRole("button", { name: "버리기" }));
    const ask = await screen.findByRole("alertdialog");
    expect(ask.textContent).toMatch(/실험2.*버리시겠습니까/);
    expect(titles()).toEqual(["실험2", "실험1"]); // 아직 안 버렸다
    fireEvent.click(within(ask).getByRole("button", { name: "버리기" }));
    await waitFor(() => expect(titles()).toEqual(["실험1"]));
  }, 20_000);
});
