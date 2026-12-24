// @vitest-environment jsdom
import { it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, within } from "@testing-library/react";

/** 설정 › 네코 탭의 "{이름}에 대해"(docs/neko-about-page.md §1): 맥은 설정 창 안 하위 페이지, 폰은 전체 화면 한 장 */
const invoke = vi.hoisted(() => vi.fn(async (cmd: string) => (cmd === "memory_list" ? [] : null)));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}), emit: vi.fn(), emitTo: vi.fn(async () => {}) }));
vi.mock("../../agent/mind/neko-brain", () => ({ loadBrain: async () => ({ regions: [] }), loadThinkLog: async () => [] }));
vi.mock("../../neko/look/NekoPortrait", async (orig) => ({ ...(await orig<object>()), nekoShape: async () => { throw new Error("캔버스 없음"); } }));
vi.mock("../../neko/settings/NekoSettingsSection", () => ({ NekoSettingsSection: () => null }));
vi.mock("../../neko/settings/NekoDevSection", () => ({ NekoDevSection: () => null }));
const platform = vi.hoisted(() => ({ IS_PHONE: false }));
vi.mock("../../lib/platform", () => platform);

import { SettingsModal } from "./SettingsModal";
import { useSettingsStore } from "../../stores/settingsStore";
import { usePhonePanel } from "../../neko/panel";
import { PhonePanel } from "../../neko/PhonePanel";

beforeEach(() => { useSettingsStore.setState({ nekoName: "나비" }); platform.IS_PHONE = false; usePhonePanel.setState({ kind: null }); });
afterEach(cleanup);
/** 네코 묶음의 목록(사용자 2026-12-08: 네코 안을 목록으로)에서 한 줄 */
const rows = () => within(screen.getByRole("navigation", { name: "네코" })).getAllByRole("button");
const row = (name: string) => within(screen.getByRole("navigation", { name: "네코" })).getByRole("button", { name });
const titles = () => screen.queryAllByRole("heading").map((h) => h.textContent);

it("네코 묶음은 목록이다: '{이름}에 대해' 줄을 누르면 하위 페이지(머릿속·기억·생각), 뒤로 가면 목록으로", async () => {
  render(<SettingsModal asTab tab="neko" isDark={false} onClose={() => {}} />);
  expect(rows().map((r) => r.textContent)).toContain("나비에 대해");
  expect(screen.queryAllByRole("heading")).toHaveLength(0); // 목록뿐 — 설정 칸은 '{이름} 설정' 안으로 갔다
  fireEvent.click(row("나비에 대해"));
  expect(titles()).toEqual(["나비에 대해", "나비의 머릿속", "나비의 기억", "나비의 생각"]);
  expect(await screen.findByRole("button", { name: "뒤로" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "뒤로" }));
  expect(rows().map((r) => r.textContent)).toContain("나비에 대해");
  expect(titles()).not.toContain("나비의 머릿속");
});

it("폰: 줄을 누르면 설정 위 전체 화면 한 장(제목 '{이름}에 대해', 닫기)으로 뜨고 목록은 그대로다", async () => {
  platform.IS_PHONE = true;
  render(<><SettingsModal asTab tab="neko" isDark={false} onClose={() => {}} /><PhonePanel /></>);
  fireEvent.click(row("나비에 대해"));
  expect(usePhonePanel.getState().kind).toBe("neko-about");
  const sheet = screen.getByRole("dialog", { name: "나비에 대해" });
  expect(sheet.classList.contains("phone-panel")).toBe(true);
  expect(sheet.querySelector("canvas.neko-brain")).toBeTruthy();
  expect(rows().length).toBeGreaterThan(0); // 목록은 밑에 그대로
  fireEvent.click(screen.getByRole("button", { name: "닫기" }));
  expect(usePhonePanel.getState().kind).toBeNull();
  // 장은 밀려 나가는 동안(phone-panel--out) 남아 있다가 빠진다
  expect(screen.getByRole("dialog", { name: "나비에 대해" }).classList.contains("phone-panel--out")).toBe(true);
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "나비에 대해" })).toBeNull());
});

it("'{이름} 설정': 네코 프로필·고양이·하루 마무리가 이 쪽에 있다. 폰은 한 장으로 뜬다", () => {
  const mac = render(<SettingsModal asTab tab="neko" isDark={false} onClose={() => {}} />);
  fireEvent.click(row("나비 설정"));
  expect(titles()).toEqual(expect.arrayContaining(["나비 설정", "네코 프로필"]));
  expect(titles()).not.toContain("테마");
  mac.unmount();
  platform.IS_PHONE = true;
  render(<><SettingsModal asTab tab="neko" isDark={false} onClose={() => {}} /><PhonePanel /></>);
  fireEvent.click(row("나비 설정"));
  expect(usePhonePanel.getState().kind).toBe("neko-settings");
  expect(within(screen.getByRole("dialog", { name: "나비 설정" })).getByRole("heading", { name: "네코 프로필" })).toBeTruthy();
});
