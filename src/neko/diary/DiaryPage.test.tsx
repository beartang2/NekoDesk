// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

/** '{이름} 일기' 페이지(사용자 2026-12-08): 날짜 목록 → 한 쪽 읽기. 자료는 neko/nekoDiary */
const h = vi.hoisted(() => ({ rows: [] as string[] }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async (cmd: string) => (cmd === "diary_list" ? h.rows : null)) }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}), emit: vi.fn(async () => {}), emitTo: vi.fn(async () => {}) }));

import { DiaryPage, bodyOf, dayLabel, headline, plainLine, tapeOf, tiltOf, useDiaryPage } from "./DiaryPage";
// @ts-expect-error node 타입은 앱 tsconfig 에 없다(글꼴 파일·CSS 를 읽어 본다)
import { readFileSync } from "node:fs";
import { appEvents } from "../../lib/events";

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

  it("목록의 한 줄과 쪽 제목에는 마크다운 기호가 안 보인다. 기호만 있는 줄은 건너뛴다", () => {
    expect(plainLine("## **눈** 온 _날_")).toBe("눈 온 날");
    expect(plainLine("> - [x] ~~낮잠~~ 두 번, `츄르`")).toBe("낮잠 두 번, 츄르");
    expect(plainLine("1. [창가](https://example.org/a) 와 ![그림](x.png)")).toBe("창가 와 그림");
    // 글 속의 별·밑줄은 그대로(기호가 아니다)
    expect(plainLine("3 * 4 = 12, snake_case, <b>굵게</b>")).toBe("3 * 4 = 12, snake_case, <b>굵게</b>");
    expect(headline({ day: "2026-12-07", title: "# **눈 온 날**", text: "글", at: "" })).toBe("눈 온 날");
    expect(headline({ day: "2026-12-07", title: "", text: "---\n\n### 오늘은 *눈*이 왔어\n둘째 줄", at: "" })).toBe("오늘은 눈이 왔어");
    expect(headline({ day: "2026-12-07", title: "", text: "***", at: "" })).toBe("");
  });

  it("본문 맨 앞의 마크다운 제목이 쪽 제목과 같으면 한 번만 보인다", () => {
    expect(bodyOf({ day: "", title: "눈 온 날", text: "# 눈 온 날\n\n창밖을 봤어.", at: "" })).toBe("창밖을 봤어.");
    expect(bodyOf({ day: "", title: "눈 온 날", text: "## 다른 제목\n글", at: "" })).toBe("## 다른 제목\n글");
    expect(bodyOf({ day: "", title: "", text: "  # 제목\n글 ", at: "" })).toBe("# 제목\n글");
    expect(bodyOf({ day: "", title: "눈 온 날", text: "눈 온 날\n글", at: "" })).toBe("눈 온 날\n글");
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
    expect([...document.querySelectorAll(".diary__text p")].map((p) => p.textContent)).toEqual(["창밖을 한참 봤어.", "낮잠은 두 번."]);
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

  const open = async (text: string, title = "") => {
    put(JSON.stringify({ day: "2026-12-08", title, text, at: "" }));
    render(<DiaryPage />);
    await waitFor(() => expect(lines()).toHaveLength(1));
    fireEvent.click(document.querySelector(".diary__row")!);
    return document.querySelector(".diary__text")!;
  };

  it("일기 글의 마크다운을 그린다 — 기호는 안 보이고 제목·굵게·기울임·목록·인용이 요소가 된다", async () => {
    const text = await open([
      "# 눈 온 날", "", "## 아침", "창밖을 **한참** 봤어. *조용했어*. ~~추웠어~~", "둘째 줄", "",
      "- 낮잠 두 번", "- 츄르 하나", "", "1. 첫째", "2. 둘째", "", "> 눈은 소리가 없다", "", "---", "", "- [x] 창가", "- [ ] 산책", "",
      "| 때 | 한 일 |", "| --- | --- |", "| 낮 | 낮잠 |",
    ].join("\n"), "눈 온 날");
    // 쪽 제목과 같은 맨 앞 제목은 한 번만, 글 안의 제목은 쪽 제목(h3) 아래 h4
    expect(screen.getAllByRole("heading").map((x) => [x.tagName, x.textContent])).toEqual([["H3", "눈 온 날"], ["H4", "아침"]]);
    expect(text.querySelector(".diary__h > span")!.textContent).toBe("아침"); // 형광펜 줄을 긋는 칸
    expect(text.querySelector("strong")!.textContent).toBe("한참");
    expect(text.querySelector("em")!.textContent).toBe("조용했어");
    expect(text.querySelector("del")!.textContent).toBe("추웠어");
    expect(text.querySelector("p")!.textContent).toBe("창밖을 한참 봤어. 조용했어. 추웠어\n둘째 줄"); // 줄바꿈은 살린다(CSS pre-wrap)
    expect([...text.querySelectorAll("ul:not(.contains-task-list) > li")].map((x) => x.textContent)).toEqual(["낮잠 두 번", "츄르 하나"]);
    expect([...text.querySelectorAll("ol > li")].map((x) => x.textContent)).toEqual(["첫째", "둘째"]);
    expect(text.querySelector("blockquote")!.textContent!.trim()).toBe("눈은 소리가 없다");
    expect(text.querySelector("hr")).toBeTruthy();
    // 할 일 표시는 누르는 칸이 아니라 글자로
    expect(text.querySelector("input")).toBeNull();
    expect([...text.querySelectorAll(".contains-task-list > li")].map((x) => x.textContent)).toEqual(["☑ 창가", "☐ 산책"]);
    expect(text.querySelectorAll("td")).toHaveLength(2);
    expect(text.textContent).not.toMatch(/[#*~>|]|- \[|---/);
  });

  it("링크·그림·HTML 은 그리지 않는다 — 글자로만. 밖으로 나가는 주소가 요소에 안 실린다", async () => {
    const text = await open("[창가](https://example.org/a) 에서 ![눈 그림](https://example.org/b.png) 을 봤어. https://example.org/c\n\n<img src=x onerror=alert(1)> <b>굵게</b> <script>alert(1)</script>", "<b>굵게</b>");
    expect(document.querySelector(".diary a, .diary img, .diary b, .diary script, .diary [href], .diary [src]")).toBeNull();
    expect(screen.getByRole("heading").textContent).toBe("<b>굵게</b>");
    expect(text.querySelectorAll("p")[0].textContent).toBe("창가 에서 눈 그림 을 봤어. https://example.org/c");
    expect(text.querySelectorAll("p")[1].textContent).toBe("<img src=x onerror=alert(1)> <b>굵게</b> <script>alert(1)</script>");
  });

  it("깨진 마크다운도 글이 사라지지 않는다(닫지 않은 굵게·코드 칸·기호만 있는 줄). 망가진 쪽은 건너뛴다", async () => {
    put(page("2026-12-08", "", "**닫지 않은 굵게\n\n#\n\n> \n\n```\n닫지 않은 코드 칸\n[닫지 않은 링크](https://example.org"), "{깨진 글", JSON.stringify({ day: "2026-12-07", text: "   " }));
    render(<DiaryPage />);
    await waitFor(() => expect(lines()).toEqual(["닫지 않은 굵게"]));
    fireEvent.click(document.querySelector(".diary__row")!);
    const text = document.querySelector(".diary__text")!;
    expect(text.textContent).toContain("**닫지 않은 굵게");
    expect(text.querySelector("pre")!.textContent).toContain("닫지 않은 코드 칸\n[닫지 않은 링크](https://example.org");
    expect(document.querySelector(".diary a, .diary img")).toBeNull();
  });

  it("줄 맞춤: 글의 모든 덩이는 여백이 0 이거나 줄 하나(--rule)다 — 글씨 크기가 달라도 줄 높이는 종이 줄 그대로", () => {
    const css = readFileSync("src/neko/diary/DiaryPage.css", "utf8");
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => /\.diary__(text|h|title)\b/.test(m[1]));
    const decl = (name: string) => rules.flatMap((m) => [...m[2].matchAll(new RegExp(`(?:^|;|\\s)${name}:\\s*([^;]+)`, "g"))].map((d) => d[1].trim()));
    // 세로 여백·높이는 0 아니면 var(--rule) 뿐
    expect(new Set([...decl("margin"), ...decl("margin-top"), ...decl("margin-bottom")])).toEqual(new Set(["0", "var(--rule)"]));
    expect(new Set(decl("height"))).toEqual(new Set(["var(--rule)"]));
    expect(new Set(decl("line-height"))).toEqual(new Set(["var(--rule)"]));
    // 위아래 안쪽 여백·테두리를 주는 덩이가 없다(인용은 왼쪽만, 코드·표는 0)
    expect(decl("padding").every((v) => /^0(\s|$)/.test(v))).toBe(true);
    expect(decl("padding-top").concat(decl("padding-bottom"), decl("border-top"), decl("border-bottom"))).toEqual([]);
    expect(css).toMatch(/\.diary__text :where\(p, ul, ol, blockquote, pre, hr, table\) \{ margin: 0; \}/);
  });

  it("읽는 쪽은 일기장 종이다. 낙서가 있는 날은 낙서를 그리고(네코 그림체 — 선물과 같은 그리기, 옛 쪽의 doodle 하나도 그대로), 없는 날은 발자국 도장이 그 자리를 채운다", async () => {
    const doodle = { v: 1, parts: [{ t: "circle", x: 0, y: -8, r: 8, c: "orange" }] };
    put(JSON.stringify({ day: "2026-12-08", title: "낙서한 날", text: "그렸어", at: "", doodle }), page("2026-12-07", "글만 쓴 날"));
    HTMLCanvasElement.prototype.getContext = (() => null) as never; // jsdom 엔 캔버스 그리기가 없다
    render(<DiaryPage />);
    await waitFor(() => expect(lines()).toHaveLength(2));
    fireEvent.click(screen.getByRole("button", { name: /낙서한 날/ }));
    const paper = () => document.querySelector(".diary__paper")!;
    expect(paper().querySelector(".diary__doodle canvas")).toBeTruthy();
    expect(paper().querySelector(".diary__doodles, .diary__weather")).toBeNull(); // 하나면 아래 줄이 없고, 옛 쪽엔 날씨 그림도 없다
    expect(paper().classList.contains("diary__paper--doodle")).toBe(true); // 도장은 뺀다(한 쪽에 꾸밈 하나)
    fireEvent.click(screen.getByRole("button", { name: "다음 쪽" }));
    expect(paper().querySelector(".diary__doodle")).toBeNull();
    expect(paper().classList.contains("diary__paper--doodle")).toBe(false);
    expect(paper().querySelectorAll("button")).toHaveLength(0); // 꾸밈에 글자·버튼이 없다
    // 종이 기울기·테이프 색은 날짜로 정해져 다시 열어도 같다
    expect(paper().getAttribute("data-tilt")).toBe(tiltOf("2026-12-07"));
    expect(paper().getAttribute("data-tape")).toBe(tapeOf("2026-12-07"));
  });

  const dot = (c: string) => ({ v: 1, parts: [{ t: "circle", x: 0, y: -8, r: 8, c }] });
  const openDay = async (more: Record<string, unknown>) => {
    HTMLCanvasElement.prototype.getContext = (() => null) as never;
    put(JSON.stringify({ day: "2026-12-08", title: "제목", text: "글", at: "", ...more }));
    render(<DiaryPage />);
    await waitFor(() => expect(lines()).toHaveLength(1));
    fireEvent.click(document.querySelector(".diary__row")!);
    return document.querySelector(".diary__paper")!;
  };

  it("낙서 여러 개: 첫 낙서는 오른쪽 위(글이 돌아 흐름), 더 그린 것은 글 아래 한 줄에 — 글 칸 밖이라 글과 안 겹친다. 한도를 넘는 것은 안 그린다", async () => {
    const paper = await openDay({ doodles: Array.from({ length: 7 }, () => dot("orange")) });
    expect(paper.querySelectorAll(".diary__doodle canvas")).toHaveLength(1);
    expect(paper.querySelectorAll(".diary__doodles canvas")).toHaveLength(3); // 한도 4 = 위 하나 + 아래 셋
    expect(paper.querySelector(".diary__text canvas")).toBeNull();
    // 차례: 낙서(위) → 제목 → 글 → 낙서 줄
    expect([...paper.children].map((c) => c.className)).toEqual(["diary__doodle", "diary__title", "diary__text", "diary__doodles"]);
    expect(paper.classList.contains("diary__paper--doodle")).toBe(true);
    expect(paper.querySelector(".diary__doodles")!.getAttribute("aria-hidden")).toBe("true");
  });

  it("낙서 둘이면 위 하나·아래 하나, 0개면 낙서 칸이 없다", async () => {
    const two = await openDay({ doodles: [dot("orange"), dot("pink")] });
    expect(two.querySelectorAll(".diary__doodle canvas")).toHaveLength(1);
    expect(two.querySelectorAll(".diary__doodles canvas")).toHaveLength(1);
    cleanup(); useDiaryPage.setState({ day: null });
    const none = await openDay({ doodles: [] });
    expect(none.querySelector(".diary__doodle, .diary__doodles")).toBeNull();
    expect(none.classList.contains("diary__paper--doodle")).toBe(false);
  });

  it("쓴 때의 날씨가 있으면 쪽 맨 위에 날씨 그림 하나(글자 없이, 읽기 도구에는 날씨 이름). 날씨를 모르는 날은 칸이 없다", async () => {
    const snow = await openDay({ weather: { code: 73, light: 0.2, glow: 0 } });
    const pic = snow.querySelector(".diary__weather canvas")!;
    expect(pic.getAttribute("role")).toBe("img");
    expect(pic.getAttribute("aria-label")).toBe("눈");
    expect(snow.querySelector(".diary__weather")!.textContent).toBe("");
    expect(snow.firstElementChild!.className).toBe("diary__weather"); // 제목보다 위
    cleanup(); useDiaryPage.setState({ day: null });
    // 낙서와 같이: 낙서(오른쪽으로 띄움) 다음, 제목 앞
    const both = await openDay({ weather: { code: 0, light: 1, glow: 0 }, doodles: [dot("orange")] });
    expect([...both.children].map((c) => c.className)).toEqual(["diary__doodle", "diary__weather", "diary__title", "diary__text"]);
    expect(both.querySelector(".diary__weather canvas")!.getAttribute("aria-label")).toBe("맑음");
    cleanup(); useDiaryPage.setState({ day: null });
    for (const weather of [undefined, { code: -1, light: 1, glow: 0 }, "맑음"]) {
      const paper = await openDay({ weather });
      expect(paper.querySelector(".diary__weather")).toBeNull();
      expect(paper.firstElementChild!.className).toBe("diary__title"); // 자리도 안 비운다
      cleanup(); useDiaryPage.setState({ day: null });
    }
  });

  it("날씨 그림은 날씨 창과 같은 장면을 그린다(멈춘 한 장 — 쓴 때의 하늘 밝기 그대로)", async () => {
    const calls: unknown[][] = [];
    const g = new Proxy({}, { get: (_t, k) => (k === "createLinearGradient" ? () => ({ addColorStop() {} }) : (...a: unknown[]) => { calls.push([k, ...a]); }), set: () => true });
    put(JSON.stringify({ day: "2026-12-08", title: "", text: "글", at: "", weather: { code: 95, light: 0.3, glow: 0.6 } }));
    HTMLCanvasElement.prototype.getContext = (() => g) as never;
    render(<DiaryPage />);
    await waitFor(() => expect(lines()).toHaveLength(1));
    fireEvent.click(document.querySelector(".diary__row")!);
    const canvas = document.querySelector(".diary__weather canvas") as HTMLCanvasElement;
    expect(canvas.getAttribute("aria-label")).toBe("천둥");
    expect([canvas.style.width, canvas.style.height]).toEqual(["104px", "68px"]);
    // 하늘을 그림 크기만큼 칠했다(scene 의 첫 칠)
    expect(calls.find((c) => c[0] === "fillRect")).toEqual(["fillRect", 0, 0, 104, 68]);
    HTMLCanvasElement.prototype.getContext = (() => null) as never;
  });

  it("날씨 그림·낙서 줄도 종이 줄에 맞는다: 자리 높이는 줄 셋, 위 여백은 줄 하나", () => {
    const css = readFileSync("src/neko/diary/DiaryPage.css", "utf8");
    expect(css).toMatch(/\.diary__weather \{[^}]*height: calc\(var\(--rule\) \* 3\);/);
    expect(css).toMatch(/\.diary__doodles > span \{[^}]*height: calc\(var\(--rule\) \* 3\);/);
    expect(css).toMatch(/\.diary__doodles \{[^}]*clear: both;[^}]*flex-wrap: wrap;[^}]*margin-top: var\(--rule\);/);
    // 그림 높이 + 테두리가 자리(맥 줄 28 × 3)보다 작다
    expect(68 + 3 * 2).toBeLessThan(28 * 3);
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
    const css = readFileSync("src/neko/diary/DiaryPage.css", "utf8");
    expect(css).toContain('url("/fonts/GamjaFlower-Regular.woff2")');
    expect(css).toMatch(/font-display:\s*swap/);
    expect(css.match(/"Neko Diary"/g)).toHaveLength(2); // 정의 한 번 + 일기 종이 한 곳
  });
});
