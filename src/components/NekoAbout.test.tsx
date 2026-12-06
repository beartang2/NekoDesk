// @vitest-environment jsdom
import { it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";

/** 설정 › 네코 탭의 "{이름}에 대해"(docs/neko-about-page.md §1): 맥은 설정 창 안 하위 페이지, 폰은 전체 화면 한 장 */
const invoke = vi.hoisted(() => vi.fn(async (cmd: string) => (cmd === "memory_list" ? [] : null)));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}), emit: vi.fn(), emitTo: vi.fn(async () => {}) }));
vi.mock("../agent/neko-brain", () => ({ loadBrain: async () => ({ regions: [] }), loadThinkLog: async () => [] }));
vi.mock("../neko/NekoPortrait", async (orig) => ({ ...(await orig<object>()), nekoShape: async () => { throw new Error("캔버스 없음"); } }));
vi.mock("../neko/NekoSettingsSection", () => ({ NekoSettingsSection: () => null }));
vi.mock("../neko/NekoDevSection", () => ({ NekoDevSection: () => null }));
const platform = vi.hoisted(() => ({ IS_PHONE: false }));
vi.mock("../lib/platform", () => platform);

import { SettingsModal } from "./SettingsModal";
import { useSettingsStore } from "../stores/settingsStore";
import { usePhonePanel } from "../neko/panel";
import { PhonePanel } from "../neko/PhonePanel";

beforeEach(() => { useSettingsStore.setState({ nekoName: "나비" }); platform.IS_PHONE = false; usePhonePanel.setState({ kind: null }); });
afterEach(cleanup);
/** '{이름}에 대해' 줄의 열기(그 아래 산책 기록 줄에도 열기가 있다) */
const aboutOpen = () => within(screen.getByRole("heading", { name: "나비에 대해" }).parentElement!).getByRole("button", { name: "열기" });

it("네코 탭: 프로필 밑에 '{이름}에 대해' 한 줄 — 기억·생각 칸은 탭에 없고, 열면 하위 페이지, 뒤로 가면 탭으로", async () => {
  render(<SettingsModal asTab tab="neko" isDark={false} onClose={() => {}} />);
  const titles = () => screen.getAllByRole("heading").map((h) => h.textContent);
  expect(titles()).toContain("나비에 대해");
  // 네코 묶음(docs/neko-menu.md §3.2): 네코 프로필 → 고양이 → 하루 마무리 → {이름}에 대해. 테마 같은 앱 설정은 일반 묶음으로 갔다
  expect(titles().indexOf("나비에 대해")).toBeGreaterThan(titles().indexOf("네코 프로필"));
  expect(titles()).not.toContain("테마");
  expect(titles()).not.toContain("나비의 기억");
  fireEvent.click(aboutOpen());
  expect(titles()).toEqual(["나비에 대해", "나비의 머릿속", "나비의 기억", "나비의 생각"]);
  expect(await screen.findByRole("button", { name: "뒤로" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "뒤로" }));
  expect(titles()).toContain("네코 프로필");
  expect(titles()).not.toContain("나비의 머릿속");
});

it("폰: 열면 설정 위 전체 화면 한 장(제목 '{이름}에 대해', 닫기)으로 뜨고 탭은 그대로다", () => {
  platform.IS_PHONE = true;
  render(<><SettingsModal asTab tab="neko" isDark={false} onClose={() => {}} /><PhonePanel /></>);
  fireEvent.click(aboutOpen());
  expect(usePhonePanel.getState().kind).toBe("neko-about");
  const sheet = screen.getByRole("dialog", { name: "나비에 대해" });
  expect(sheet.classList.contains("phone-panel")).toBe(true);
  expect(sheet.querySelector("canvas.neko-brain")).toBeTruthy();
  expect(screen.getByRole("heading", { name: "네코 프로필" })).toBeTruthy(); // 탭은 밑에 그대로
  fireEvent.click(screen.getByRole("button", { name: "닫기" }));
  expect(screen.queryByRole("dialog", { name: "나비에 대해" })).toBeNull();
});
