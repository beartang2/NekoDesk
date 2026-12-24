// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";

/** 메뉴 묶음(docs/neko-menu.md §2·§3): 일반 / 네코 / 시스템(모델·도구·연동·권한). 항목이 설계 표의 자리에 빠짐없이 있는지, 폰의 메뉴 쪽 */
const invoke = vi.hoisted(() => vi.fn(async (cmd: string) => (cmd === "memory_list" || cmd === "exec_history_list" || cmd === "mcp_list" ? [] : null)));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}), emit: vi.fn(), emitTo: vi.fn(async () => {}) }));
vi.mock("../agent/mind/neko-brain", () => ({ loadBrain: async () => ({ regions: [] }), loadThinkLog: async () => [] }));
vi.mock("../neko/look/NekoPortrait", async (orig) => ({ ...(await orig<object>()), nekoShape: async () => { throw new Error("캔버스 없음"); } }));
vi.mock("../neko/settings/NekoDevSection", () => ({ NekoDevSection: () => null }));
const platform = vi.hoisted(() => ({ IS_PHONE: false }));
vi.mock("../lib/platform", () => platform);

import { MENU_GROUPS, MenuModal, type MenuAt } from "./MenuModal";
import { useSettingsStore } from "../stores/settingsStore";
import { usePhonePanel } from "../neko/panel";

const onAt = vi.fn(), onGifts = vi.fn();
const show = (at: MenuAt) => render(<MenuModal at={at} onAt={onAt} onGifts={onGifts} onClose={() => {}} isDark={false} />);
/** 본문 칸 제목들(머리의 묶음 이름은 뺀다) */
const titles = () => [...document.querySelectorAll(".settings-section__title")].map((h) => h.textContent);
const head = () => document.querySelector(".menu-modal__title")?.textContent;
const tabs = () => screen.queryAllByRole("tab").map((t) => t.textContent);
/** 네코 묶음의 목록 줄(이름은 고양이 이름을 따라간다) */
const NEKO_ROWS = ["나비에 대해", "나비 일기", "산책 기록", "나비 설정"];

beforeEach(() => { useSettingsStore.setState({ nekoName: "나비" }); platform.IS_PHONE = false; onAt.mockClear(); onGifts.mockClear(); localStorage.clear(); });
afterEach(cleanup);

describe("묶음마다 든 것", () => {
  it("일반: 테마·포인트 색상·사용자 프로필·날씨와 위치·오래된 대화 지우기. 탭 줄은 없다(업데이트는 시스템으로 갔다)", () => {
    show({ group: "general", tab: "model" });
    expect(head()).toBe("일반");
    expect(titles()).toEqual(["테마", "포인트 색상", "사용자 프로필", "날씨와 위치", "오래된 대화 지우기"]);
    expect(tabs()).toEqual([]);
  });

  it("네코: 목록 — '{이름}에 대해'·'{이름} 일기'·산책 기록·'{이름} 설정'. 설정 칸은 '{이름} 설정' 안에(네코 프로필·고양이·하루 마무리)", () => {
    show({ group: "neko", tab: "model" });
    expect(head()).toBe("나비"); // 묶음 이름 = 고양이 이름
    const list = within(screen.getByRole("navigation", { name: "네코" }));
    expect(list.getAllByRole("button").map((b) => b.textContent)).toEqual(NEKO_ROWS);
    expect(titles()).toEqual([]);
    expect(tabs()).toEqual([]);
    fireEvent.click(list.getByRole("button", { name: "나비 설정" }));
    expect(titles()).toEqual(["네코 프로필", "고양이", "일기"]); // 하루 마무리 켬·시각 칸(집사가 제목을 '일기'로 바꿨다)
    expect(screen.queryByText("선물함")).toBeNull();
  });

  it("시스템: 탭 넷(모델·도구·연동·권한·업데이트). 모델 = 모델 프로필·최대 응답 토큰·도구 사용 방식·자동 요약", () => {
    show({ group: "system", tab: "model" });
    expect(head()).toBe("시스템");
    expect(tabs()).toEqual(["모델", "도구", "연동", "권한·업데이트"]);
    expect(titles()).toEqual(["모델 프로필", "최대 응답 토큰", "도구 사용 방식", "자동 요약"]);
    fireEvent.mouseDown(screen.getByRole("tab", { name: "연동" }), { button: 0 });
    expect(onAt).toHaveBeenCalledWith({ group: "system", tab: "connect" });
  });

  it("시스템 › 도구: 도구·MCP 서버·항상 허용한 작업·실행 이력(탭이던 것이 여기 맨 아래로)", () => {
    show({ group: "system", tab: "tools" });
    expect(titles()).toEqual(["도구", "MCP 서버", "항상 허용한 작업", "실행 이력"]);
  });

  it("시스템 › 연동: 이미지 생성·Brave Search API·뉴스·(애플 캘린더)·동기화. 날씨와 MCP 는 다른 곳으로 갔다", () => {
    show({ group: "system", tab: "connect" });
    const t = titles();
    expect(t.slice(0, 3)).toEqual(["이미지 생성", "Brave Search API", "뉴스"]);
    expect(t[t.length - 1]).toBe("동기화");
    expect(t).not.toContain("날씨와 위치");
    expect(t).not.toContain("MCP 서버");
  });

  it("시스템 › 권한·업데이트: 업데이트(일반에서 옮겨 옴)와 권한 설정", () => {
    show({ group: "system", tab: "perm" });
    expect(titles()).toEqual(["업데이트", "권한 설정"]);
  });

  it("고양이 이름을 바꾸면 묶음 이름도 따라간다", () => {
    useSettingsStore.setState({ nekoName: "보리" });
    show({ group: "neko", tab: "model" });
    expect(head()).toBe("보리");
    expect(within(screen.getByRole("navigation", { name: "네코" })).getAllByRole("button").map((b) => b.textContent)).toEqual(["보리에 대해", "보리 일기", "산책 기록", "보리 설정"]);
  });

  it("폰의 도구 탭에는 MCP 서버가 없다(폰은 서버를 못 띄운다)", () => {
    platform.IS_PHONE = true;
    show({ group: "system", tab: "tools" });
    expect(titles()).toEqual(["도구", "항상 허용한 작업", "실행 이력"]);
  });
});

describe("폰: 장의 첫 쪽이 메뉴", () => {
  it("메뉴 쪽은 다섯 줄(일반·네코·선물함·가계부·시스템). 묶음을 누르면 그 쪽으로, 선물함은 선물함을, 가계부는 가계부 장을 연다", () => {
    platform.IS_PHONE = true;
    show({ group: null, tab: "model" });
    expect(head()).toBe("메뉴");
    const rows = within(screen.getByRole("navigation", { name: "메뉴" })).getAllByRole("button");
    expect(rows.map((r) => r.textContent)).toEqual(["일반", "나비", "선물함", "가계부", "시스템"]); // '네코' 줄은 고양이 이름
    expect(screen.queryByRole("button", { name: "메뉴로" })).toBeNull();
    fireEvent.click(rows[1]);
    expect(onAt).toHaveBeenCalledWith({ group: "neko", tab: "model" });
    fireEvent.click(rows[2]);
    expect(onGifts).toHaveBeenCalledTimes(1);
    fireEvent.click(rows[3]);
    expect(usePhonePanel.getState().kind).toBe("neko-ledger");
    expect(invoke.mock.calls.some(([c]) => c === "panel_open")).toBe(false); // 폰은 창이 아니라 한 장
    expect(onAt).toHaveBeenCalledTimes(1); // 선물함·가계부는 장 안의 쪽이 아니다
    usePhonePanel.getState().close();
  });

  it("맥의 버거 메뉴도 같은 다섯 줄 — 가계부를 고르면 가계부 창(panel_open)을 연다", () => {
    expect(MENU_GROUPS.map((g) => g.id)).toEqual(["general", "neko", "gifts", "ledger", "system"]);
    show({ group: null, tab: "model" });
    invoke.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "가계부" }));
    expect(invoke).toHaveBeenCalledWith("panel_open", { kind: "neko-ledger" });
    expect(usePhonePanel.getState().kind).toBeNull();
  });

  it("묶음 쪽에는 '메뉴로' 뒤로가 있고 누르면 메뉴 쪽으로 돌아간다. 맥에는 뒤로가 없다(제목 줄의 버거가 늘 보인다)", () => {
    platform.IS_PHONE = true;
    const phone = show({ group: "system", tab: "connect" });
    fireEvent.click(screen.getByRole("button", { name: "메뉴로" }));
    expect(onAt).toHaveBeenCalledWith({ group: null, tab: "connect" });
    phone.unmount();
    platform.IS_PHONE = false;
    show({ group: "system", tab: "connect" });
    expect(screen.queryByRole("button", { name: "메뉴로" })).toBeNull();
  });
});
