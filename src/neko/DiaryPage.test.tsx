// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

/** '{이름} 일기' 페이지(사용자 2026-12-08): 날짜 목록 → 한 쪽 읽기. 자료는 neko/nekoDiary */
const h = vi.hoisted(() => ({ rows: [] as string[] }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async (cmd: string) => (cmd === "diary_list" ? h.rows : null)) }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}), emit: vi.fn(async () => {}), emitTo: vi.fn(async () => {}) }));

import { DiaryPage, dayLabel, headline, tapeOf, tiltOf, useDiaryPage } from "./DiaryPage";
// @ts-expect-error node 타입은 앱 tsconfig 에 없다(글꼴 파일·CSS 를 읽어 본다)
import { readFileSync } from "node:fs";
import { appEvents } from "../lib/events";

const page = (day: string, title: string, text = `${day} 의 글\n둘째 줄`) => JSON.stringify({ day, title, text, at: `${day}T13:00:00Z` });
const put = (...rows: string[]) => { h.rows = rows; };
const lines = () => [...document.querySelectorAll(".diary__line")].map((e) => e.textContent);
const at = () => document.querySelector(".pager__at")?.textContent;

beforeEach(() => { h.rows = []; useDiaryPage.setState({ day: null }); });
afterEach(cleanup);

describe("날짜와 제목", () => {
  it("날짜는 월·일·요일로, 올해가 아니면 해도 적는다", () => {
    const now = new Date("2026-12-08T09:00:00");
    expect(dayLabel("2026-12-07", now)).toMatch(/12월 7일/);
    expect(dayLabel("2026-12-07", now)).not.toMatch(/2026/);
    expect(dayLabel("2025-12-31", now)).toMatch(/2025년 12월 31일/);
    expect(dayLabel("엉뚱한 값", now)).toBe("엉뚱한 값");
  });

  it("목록의 한 줄은 제목, 제목이 비면 글의 첫 줄", () => {
    expect(headline({ day: "2026-12-07", title: " 눈 온 날 ", text: "글", at: "" })).toBe("눈 온 날");
    expect(headline({ day: "2026-12-07", title: "", text: "\n첫 줄이야\n둘째 줄", at: "" })).toBe("첫 줄이야");
  });
});

describe("일기 페이지", () => {
  it("날짜 목록: 최근 날부터, 줄마다 날짜와 한 줄. 누르면 그 날을 읽고, 밖의 '뒤로'(펼친 날 비우기)로 목록에 돌아온다", async () => {
    put(page("2026-12-06", "어제의 어제"), page("2026-12-08", "눈 온 날", "창밖을 한참 봤어.\n\n낮잠은 두 번."), page("2026-12-07", ""));
    render(<DiaryPage />);
    await waitFor(() => expect(lines()).toEqual(["눈 온 날", "2026-12-07 의 글", "어제의 어제"]));
    expect(document.querySelector(".pager")).toBeNull(); // 한 쪽이면 넘기기가 없다
    fireEvent.click(screen.getByRole("button", { name: /눈 온 날/ }));
    expect(useDiaryPage.getState().day).toBe("2026-12-08");
    expect(screen.getByRole("heading", { name: "눈 온 날" })).toBeTruthy();
    expect(document.querySelector(".diary__text")!.textContent).toBe("창밖을 한참 봤어.\n\n낮잠은 두 번.");
    expect(at()).toBe("1 / 3");
    act(() => useDiaryPage.setState({ day: null })); // 맥 하위 페이지·폰 한 장의 '뒤로'
    expect(lines()).toHaveLength(3);
  });

  it("읽는 쪽에서 앞뒤 날로 넘긴다(다음 = 더 예전). 제목이 없는 날은 글만", async () => {
    put(page("2026-12-08", "오늘"), page("2026-12-07", ""), page("2026-12-06", "그제"));
    render(<DiaryPage />);
    await waitFor(() => expect(lines()).toHaveLength(3));
    fireEvent.click(screen.getByRole("button", { name: /오늘/ }));
    fireEvent.click(screen.getByRole("button", { name: "다음 쪽" }));
    expect(useDiaryPage.getState().day).toBe("2026-12-07");
    expect(screen.queryByRole("heading")).toBeNull();
    expect(document.querySelector(".diary__text")!.textContent).toContain("2026-12-07 의 글");
    expect(at()).toBe("2 / 3");
    fireEvent.click(screen.getByRole("button", { name: "이전 쪽" }));
    expect(useDiaryPage.getState().day).toBe("2026-12-08");
  });

  it("목록은 여덟 줄씩 넘긴다", async () => {
    put(...Array.from({ length: 20 }, (_, i) => page(`2026-11-${String(i + 1).padStart(2, "0")}`, `일기 ${i + 1}`)));
    render(<DiaryPage />);
    await waitFor(() => expect(lines()).toHaveLength(8));
    expect(lines()[0]).toBe("일기 20");
    expect(at()).toBe("1 / 3");
    fireEvent.click(screen.getByRole("button", { name: "다음 쪽" }));
    expect(lines()[0]).toBe("일기 12");
  });

  it("글은 글자 그대로 그린다(태그·마크다운이 요소가 되지 않는다). 망가진 쪽은 건너뛴다", async () => {
    put(page("2026-12-08", "<b>굵게</b>", "<img src=x onerror=alert(1)> **별**"), "{깨진 글", JSON.stringify({ day: "2026-12-07", text: "   " }));
    render(<DiaryPage />);
    await waitFor(() => expect(lines()).toEqual(["<b>굵게</b>"]));
    fireEvent.click(document.querySelector(".diary__row")!);
    expect(document.querySelector(".diary img, .diary b, .diary strong")).toBeNull();
    expect(document.querySelector(".diary__text")!.textContent).toBe("<img src=x onerror=alert(1)> **별**");
  });

  it("읽는 쪽은 일기장 종이다. 낙서가 있는 날은 낙서를 그리고(네코 그림체 — 선물과 같은 그리기), 없는 날은 발자국 도장이 그 자리를 채운다", async () => {
    const doodle = { v: 1, parts: [{ t: "circle", x: 0, y: -8, r: 8, c: "orange" }] };
    put(JSON.stringify({ day: "2026-12-08", title: "낙서한 날", text: "그렸어", at: "", doodle }), page("2026-12-07", "글만 쓴 날"));
    HTMLCanvasElement.prototype.getContext = (() => null) as never; // jsdom 엔 캔버스 그리기가 없다
    render(<DiaryPage />);
    await waitFor(() => expect(lines()).toHaveLength(2));
    fireEvent.click(screen.getByRole("button", { name: /낙서한 날/ }));
    const paper = () => document.querySelector(".diary__paper")!;
    expect(paper().querySelector(".diary__doodle canvas")).toBeTruthy();
    expect(paper().classList.contains("diary__paper--doodle")).toBe(true); // 도장은 뺀다(한 쪽에 꾸밈 하나)
    fireEvent.click(screen.getByRole("button", { name: "다음 쪽" }));
    expect(paper().querySelector(".diary__doodle")).toBeNull();
    expect(paper().classList.contains("diary__paper--doodle")).toBe(false);
    expect(paper().querySelectorAll("button")).toHaveLength(0); // 꾸밈에 글자·버튼이 없다
    // 종이 기울기·테이프 색은 날짜로 정해져 다시 열어도 같다
    expect(paper().getAttribute("data-tilt")).toBe(tiltOf("2026-12-07"));
    expect(paper().getAttribute("data-tape")).toBe(tapeOf("2026-12-07"));
  });

  it("일기가 없으면 한 줄만. 새로 쓰이면(이 기기·다른 기기) 다시 읽는다. 페이지를 떠나면 펼친 날을 비운다", async () => {
    const view = render(<DiaryPage />);
    expect(await screen.findByText("아직 일기가 없습니다.")).toBeTruthy();
    put(page("2026-12-08", "첫 일기"));
    act(() => appEvents.emit("diaryChanged"));
    await waitFor(() => expect(lines()).toEqual(["첫 일기"]));
    put(page("2026-12-08", "첫 일기"), page("2026-12-09", "둘째"));
    act(() => appEvents.emit("syncChanged", { colls: ["setting"] }));
    await waitFor(() => expect(lines()).toEqual(["둘째", "첫 일기"]));
    fireEvent.click(screen.getByRole("button", { name: /둘째/ }));
    view.unmount();
    expect(useDiaryPage.getState().day).toBeNull();
  });
});

describe("일기 손글씨 글꼴", () => {
  it("글꼴 파일(woff2)과 라이선스가 앱에 같이 묶이고, 일기 종이에만 쓰며 쓸 때 불린다(swap)", () => {
    const font = readFileSync("public/fonts/GamjaFlower-Regular.woff2");
    expect(font.subarray(0, 4).toString("latin1")).toBe("wOF2");
    expect(font.length).toBeLessThan(1_000_000); // 앱 크기가 느는 만큼(약 0.9MB)
    expect(readFileSync("public/fonts/GamjaFlower-OFL.txt", "utf8")).toContain("SIL Open Font License, Version 1.1");
    const css = readFileSync("src/neko/DiaryPage.css", "utf8");
    expect(css).toContain('url("/fonts/GamjaFlower-Regular.woff2")');
    expect(css).toMatch(/font-display:\s*swap/);
    expect(css.match(/"Neko Diary"/g)).toHaveLength(2); // 정의 한 번 + 일기 종이 한 곳
  });
});
