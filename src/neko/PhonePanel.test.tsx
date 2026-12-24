// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";

vi.mock("./look/NekoCustomizeModal", () => ({ NekoCustomize: () => null }));
vi.mock("./NekoGiftBox", () => ({ NekoGiftPanel: () => <div data-testid="gifts" /> }));
vi.mock("../components/settings/SettingsModal", () => ({ NekoAboutPage: () => null, NekoSettingsPage: () => null }));
vi.mock("./walk/WalkLogPage", () => ({ WalkLogPage: () => null }));
vi.mock("../components/Ledger", () => ({ LedgerPage: () => <main className="ledger" data-testid="ledger" /> }));
vi.mock("./diary/DiaryPage", async () => {
  const { create } = await import("zustand");
  return { DiaryPage: () => null, useDiaryPage: create<{ day: string | null }>(() => ({ day: null })) };
});

import { PhonePanel } from "./PhonePanel";
import { openPhonePanel, usePhonePanel } from "./panel";
import { useDiaryPage } from "./diary/DiaryPage";
import { bindPanels } from "../lib/phone";

afterEach(() => {
  cleanup();
  usePhonePanel.setState({ kind: null, stack: [] });
  useDiaryPage.setState({ day: null });
  document.body.querySelectorAll(".update-overlay").forEach((e) => e.remove());
});
const back = () => document.querySelector<HTMLButtonElement>(".phone-panel__back")!;
const kind = () => usePhonePanel.getState().kind;
const KINDS = ["neko-gifts", "neko-customize", "neko-ledger", "neko-about", "neko-diary", "neko-walks", "neko-settings"] as const;

describe("폰 한 장의 '뒤로'(모든 장)", () => {
  it("모든 장의 머리: 뒤로·제목·닫기 — 메뉴 쪽에서 열었으면 뒤로가 장을 닫아 메뉴 쪽으로", () => {
    for (const k of KINDS) {
      openPhonePanel(k);
      render(<PhonePanel />);
      const header = document.querySelector(".phone-panel__header")!;
      expect([...header.children].map((e) => e.className)).toEqual(["phone-panel__back", "phone-panel__title", "phone-panel__close"]);
      expect(back().getAttribute("aria-label")).toBe("뒤로");
      fireEvent.click(back());
      expect(kind()).toBeNull();
      cleanup();
    }
  });

  it("장 안에서 연 장은 뒤로가 연 장으로 돌아간다({이름} 설정 → 꾸미기, {이름}에 대해 → 산책 기록 → 선물함)", () => {
    openPhonePanel("neko-settings");
    openPhonePanel("neko-customize");
    render(<PhonePanel />);
    fireEvent.click(back());
    expect(kind()).toBe("neko-settings");
    fireEvent.click(back());
    expect(kind()).toBeNull();
    cleanup();
    openPhonePanel("neko-about");
    openPhonePanel("neko-walks");
    openPhonePanel("neko-gifts");
    render(<PhonePanel />);
    fireEvent.click(back());
    expect(kind()).toBe("neko-walks");
  });

  it("가계부 장: 제목 '가계부'에 본문(LedgerPage). 메뉴에서 열었으면 뒤로는 장만 닫고(메뉴는 그대로), X 는 장과 메뉴를 다 닫는다", () => {
    const setSheet = vi.fn();
    const unbind = bindPanels(() => ({ sheetOpen: true, setSheet }));
    openPhonePanel("neko-ledger");
    render(<PhonePanel />);
    expect(document.querySelector(".phone-panel__title")?.textContent).toBe("가계부");
    expect(document.querySelector(".phone-panel__body > .ledger")).not.toBeNull();
    fireEvent.click(back());
    expect(kind()).toBeNull();
    expect(setSheet).not.toHaveBeenCalled();
    cleanup();
    openPhonePanel("neko-ledger");
    render(<PhonePanel />);
    fireEvent.click(document.querySelector<HTMLButtonElement>(".phone-panel__close")!);
    expect(kind()).toBeNull();
    expect(setSheet).toHaveBeenCalledWith(false);
    unbind();
  });

  it("닫기(X)는 어디서 연 장이든 장과 메뉴를 다 닫는다(stack 도 비운다). 뒤로는 메뉴를 안 닫는다", () => {
    const setSheet = vi.fn();
    const unbind = bindPanels(() => ({ sheetOpen: true, setSheet }));
    const close = () => fireEvent.click(document.querySelector<HTMLButtonElement>(".phone-panel__close")!);
    openPhonePanel("neko-about");
    openPhonePanel("neko-walks");
    openPhonePanel("neko-gifts");
    render(<PhonePanel />);
    fireEvent.click(back());
    expect(setSheet).not.toHaveBeenCalled();
    close();
    expect(usePhonePanel.getState()).toMatchObject({ kind: null, stack: [] });
    expect(setSheet).toHaveBeenCalledWith(false);
    cleanup();
    setSheet.mockClear();
    openPhonePanel("neko-diary"); // 메뉴에서 바로 연 장
    render(<PhonePanel />);
    close();
    expect(kind()).toBeNull();
    expect(setSheet).toHaveBeenCalledWith(false);
    unbind();
  });

  it("쌓인 장으로 다시 가면 그 위는 버린다(되돌아간 것) — 끝없이 쌓이지 않는다", () => {
    openPhonePanel("neko-about");
    openPhonePanel("neko-walks");
    openPhonePanel("neko-about");
    expect(usePhonePanel.getState()).toMatchObject({ kind: "neko-about", stack: [] });
  });

  it("장 안에 뜬 창(대화 상자·설명 카드·고르기 칸)이 있으면 그것부터 닫는다(Esc) — 장은 그대로", () => {
    openPhonePanel("neko-gifts");
    render(<PhonePanel />);
    const overlay = document.createElement("div");
    overlay.className = "update-overlay";
    document.body.appendChild(overlay);
    const esc = vi.fn();
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") esc(); }, { once: true });
    fireEvent.click(back());
    expect(esc).toHaveBeenCalledTimes(1);
    expect(kind()).toBe("neko-gifts");
  });

  it("일기는 읽는 중엔 뒤로가 날짜 목록으로(지금 그대로), 목록에서는 연 곳으로", () => {
    openPhonePanel("neko-diary");
    useDiaryPage.setState({ day: "2026-12-08" });
    render(<PhonePanel />);
    fireEvent.click(back());
    expect(useDiaryPage.getState().day).toBeNull();
    expect(kind()).toBe("neko-diary");
    fireEvent.click(back());
    expect(kind()).toBeNull();
  });
});
