// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";

vi.mock("./NekoCustomizeModal", () => ({ NekoCustomize: () => null }));
vi.mock("./NekoGiftBox", () => ({ NekoGiftPanel: () => <div data-testid="gifts" /> }));
vi.mock("../components/SettingsModal", () => ({ NekoAboutPage: () => null, NekoSettingsPage: () => null }));
vi.mock("./WalkLogPage", () => ({ WalkLogPage: () => null }));
vi.mock("./DiaryPage", async () => {
  const { create } = await import("zustand");
  return { DiaryPage: () => null, useDiaryPage: create<{ day: string | null }>(() => ({ day: null })) };
});

import { PhonePanel } from "./PhonePanel";
import { usePhonePanel } from "./panel";
import { useDiaryPage } from "./DiaryPage";

afterEach(() => { cleanup(); usePhonePanel.setState({ kind: null }); document.body.querySelectorAll(".update-overlay").forEach((e) => e.remove()); });
const back = () => document.querySelector<HTMLButtonElement>(".phone-panel__back");

describe("폰 한 장의 '뒤로'", () => {
  it("선물함: 머리에 뒤로(닫기와 같은 줄, 제목 왼쪽) — 누르면 장을 닫아 연 곳(메뉴 쪽)으로", () => {
    usePhonePanel.setState({ kind: "neko-gifts" });
    render(<PhonePanel />);
    const header = document.querySelector(".phone-panel__header")!;
    expect([...header.children].map((e) => e.className)).toEqual(["phone-panel__back", "phone-panel__title", "phone-panel__close"]);
    expect(back()!.getAttribute("aria-label")).toBe("뒤로");
    fireEvent.click(back()!);
    expect(usePhonePanel.getState().kind).toBeNull();
  });

  it("선물함 안에 뜬 창(자리 고르기·버리기 확인·설명 카드)이 있으면 그것부터 닫는다(Esc) — 장은 그대로", () => {
    usePhonePanel.setState({ kind: "neko-gifts" });
    render(<PhonePanel />);
    const overlay = document.createElement("div");
    overlay.className = "update-overlay";
    document.body.appendChild(overlay);
    const esc = vi.fn();
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") esc(); }, { once: true });
    fireEvent.click(back()!);
    expect(esc).toHaveBeenCalledTimes(1);
    expect(usePhonePanel.getState().kind).toBe("neko-gifts");
  });

  it("일기는 읽는 중에만 뒤로(날짜 목록으로). 다른 장은 닫기뿐", () => {
    usePhonePanel.setState({ kind: "neko-diary" });
    useDiaryPage.setState({ day: "2026-12-08" });
    render(<PhonePanel />);
    fireEvent.click(back()!);
    expect(useDiaryPage.getState().day).toBeNull();
    expect(usePhonePanel.getState().kind).toBe("neko-diary");
    cleanup();
    for (const kind of ["neko-customize", "neko-about", "neko-walks", "neko-settings"] as const) {
      usePhonePanel.setState({ kind });
      render(<PhonePanel />);
      expect(back()).toBeNull();
      cleanup();
    }
  });
});
