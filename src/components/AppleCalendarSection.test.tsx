// @vitest-environment jsdom

import { it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("../lib/platform", () => ({ IS_PHONE: false }));
vi.mock("../lib/appleMove", () => ({ NEKO_CAL: "네코", movableCount: async () => 0, movedInfo: async () => ({ n: 0, daysLeft: 0 }), moveToApple: vi.fn(), undoMove: vi.fn() }));

const h = vi.hoisted(() => ({
  cal: { on: true, ids: ["a1"] as string[] },
  access: "full",
  saveCal: vi.fn(async (..._a: unknown[]) => {}),
  calendars: [] as { id: string; title: string; color: string; account: string; writable: boolean }[],
}));
vi.mock("../lib/appleCal", () => ({
  appleCalApi: {
    status: async () => h.access,
    request: async () => h.access,
    calendars: async (reminders: boolean) => (reminders ? [] : h.calendars),
  },
  loadAppleCalSettings: async () => h.cal,
  loadAppleTarget: async () => null,
  saveAppleCalSettings: h.saveCal,
  saveAppleTarget: vi.fn(async () => {}),
}));
vi.mock("../lib/appleReminders", () => ({
  loadAppleRemSettings: async () => ({ on: false, ids: [], target: null }),
  saveAppleRemSettings: vi.fn(async () => {}),
}));

import { AppleCalendarSection, chipInk } from "./AppleCalendarSection";

const OPEN_KEY = "nekodesk_apple_open";
const chip = (name: string) => screen.getByRole("button", { name });
const head = (account: string) => screen.getByRole("button", { name: new RegExp(`^${account}`) });

afterEach(cleanup);
beforeEach(() => {
  localStorage.clear();
  h.saveCal.mockClear();
  h.access = "full";
  h.cal = { on: true, ids: ["a1"] };
  h.calendars = [
    { id: "a1", title: "집", color: "#ffcc00", account: "iCloud", writable: true },
    { id: "a2", title: "회사", color: "#1d3a8a", account: "iCloud", writable: true },
    { id: "a3", title: "색 없는 목록", color: "", account: "iCloud", writable: true },
    { id: "b1", title: "공휴일", color: "#34c759", account: "구독", writable: false },
  ];
});

it("채운 칩 글자색: 밝은 색엔 어두운 글자, 어두운 색엔 흰 글자, 못 읽는 색은 기본", () => {
  expect(chipInk("#ffcc00")).toBe("#111");
  expect(chipInk("#FFFFFF")).toBe("#111");
  expect(chipInk("#1d3a8a")).toBe("#fff");
  expect(chipInk("#000000")).toBe("#fff");
  expect(chipInk("")).toBeUndefined();
  expect(chipInk("red")).toBeUndefined();
});

it("기본 체크박스 대신 목록 색 칩 — 고른 칩만 눌린 상태, 색과 글자색이 칩에 실린다", async () => {
  render(<AppleCalendarSection />);
  const picked = await screen.findByRole("button", { name: "집" });
  expect(document.querySelector('input[type="checkbox"]')).toBeNull();
  expect(picked.getAttribute("aria-pressed")).toBe("true");
  expect(picked.style.getPropertyValue("--chip")).toBe("#ffcc00");
  expect(picked.style.getPropertyValue("--chip-ink")).toBe("#111");
  expect(chip("회사").getAttribute("aria-pressed")).toBe("false");
  expect(chip("회사").style.getPropertyValue("--chip-ink")).toBe("#fff");
  // 색이 없는 목록은 칩에 색을 안 싣는다(CSS 기본 = 강조색)
  expect(chip("색 없는 목록").style.getPropertyValue("--chip")).toBe("");
});

it("칩을 누르면 고르고, 다시 누르면 뺀다 — 머리줄의 고른 개수/전체가 따라온다", async () => {
  render(<AppleCalendarSection />);
  await screen.findByRole("button", { name: "집" });
  expect(within(head("iCloud")).getByText("1/3")).toBeTruthy();
  fireEvent.click(chip("회사"));
  expect(h.saveCal).toHaveBeenLastCalledWith(true, ["a1", "a2"]);
  expect(chip("회사").getAttribute("aria-pressed")).toBe("true");
  expect(within(head("iCloud")).getByText("2/3")).toBeTruthy();
  fireEvent.click(chip("집"));
  expect(h.saveCal).toHaveBeenLastCalledWith(true, ["a2"]);
  expect(within(head("iCloud")).getByText("1/3")).toBeTruthy();
});

it("처음에는 고른 목록이 있는 계정만 펼친다. 다 빼도 저절로 접히지 않는다", async () => {
  render(<AppleCalendarSection />);
  await screen.findByRole("button", { name: "집" });
  expect(head("iCloud").getAttribute("aria-expanded")).toBe("true");
  expect(head("구독").getAttribute("aria-expanded")).toBe("false");
  expect(within(head("구독")).getByText("0/1")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "공휴일" })).toBeNull();
  fireEvent.click(chip("집"));
  expect(chip("집").getAttribute("aria-pressed")).toBe("false");
  expect(head("iCloud").getAttribute("aria-expanded")).toBe("true");
});

it("접고 편 것은 이 기기에만 남고(localStorage), 다시 열면 그대로다 — 미리 알림과 따로", async () => {
  const first = render(<AppleCalendarSection />);
  await screen.findByRole("button", { name: "집" });
  fireEvent.click(head("구독"));
  expect(chip("공휴일")).toBeTruthy();
  fireEvent.click(head("iCloud"));
  expect(screen.queryByRole("button", { name: "집" })).toBeNull();
  expect(JSON.parse(localStorage.getItem(OPEN_KEY)!)).toEqual({ "cal:구독": true, "cal:iCloud": false });
  expect(invoke).not.toHaveBeenCalled();
  first.unmount();

  render(<AppleCalendarSection />);
  await screen.findByRole("button", { name: "공휴일" });
  expect(head("iCloud").getAttribute("aria-expanded")).toBe("false");
  expect(screen.queryByRole("button", { name: "집" })).toBeNull();
});

it("깨진 접힘 값은 없는 것으로 — 고른 목록이 있는 계정만 펼친다", async () => {
  localStorage.setItem(OPEN_KEY, "{깨짐");
  render(<AppleCalendarSection />);
  await screen.findByRole("button", { name: "집" });
  expect(head("구독").getAttribute("aria-expanded")).toBe("false");
});

it("계정 이름이 없는 묶음은 머리줄 없이 칩만 보인다", async () => {
  h.calendars = [{ id: "a1", title: "집", color: "#ffcc00", account: "", writable: true }];
  render(<AppleCalendarSection />);
  await screen.findByRole("button", { name: "집" });
  expect(document.querySelector(".apple-acct__head")).toBeNull();
});

it("'연결'은 스위치 — 끄면 저장하고 칩이 사라진다", async () => {
  render(<AppleCalendarSection />);
  await screen.findByRole("button", { name: "집" });
  const sw = screen.getByRole("switch", { name: "애플 캘린더 연결" });
  expect(sw.getAttribute("aria-checked")).toBe("true");
  expect(screen.getByRole("switch", { name: "미리 알림 연결" }).getAttribute("aria-checked")).toBe("false");
  fireEvent.click(sw);
  await vi.waitFor(() => expect(h.saveCal).toHaveBeenLastCalledWith(false, ["a1"]));
  expect(screen.queryByRole("button", { name: "집" })).toBeNull();
});

it("꺼진 것을 켜면 권한을 묻고, 허용되면 칩이 나온다", async () => {
  h.cal = { on: false, ids: [] };
  render(<AppleCalendarSection />);
  const sw = await screen.findByRole("switch", { name: "애플 캘린더 연결" });
  expect(document.querySelector(".apple-acct")).toBeNull();
  fireEvent.click(sw);
  // 고른 것이 없으니(처음 연결) 계정을 다 펼친다 — 무엇을 고를지 보이게
  expect((await screen.findByRole("button", { name: /^iCloud/ })).getAttribute("aria-expanded")).toBe("true");
  expect(head("구독").getAttribute("aria-expanded")).toBe("true");
  expect(chip("공휴일").getAttribute("aria-pressed")).toBe("false");
  expect(h.saveCal).toHaveBeenLastCalledWith(true, []);
});

it("고른 것이 없으면 다 펼치고, 하나 고른 뒤 다시 열면 고른 계정만 펼친다. 접어 둔 계정은 고른 것이 없어도 접힌 채", async () => {
  h.cal = { on: true, ids: [] };
  const first = render(<AppleCalendarSection />);
  await screen.findByRole("button", { name: "공휴일" });
  expect(head("iCloud").getAttribute("aria-expanded")).toBe("true");
  expect(head("구독").getAttribute("aria-expanded")).toBe("true");
  fireEvent.click(chip("집"));
  // 고르는 중에는 안 접힌다
  expect(head("구독").getAttribute("aria-expanded")).toBe("true");
  expect(localStorage.getItem(OPEN_KEY)).toBeNull();
  first.unmount();

  h.cal = { on: true, ids: ["a1"] };
  const second = render(<AppleCalendarSection />);
  await screen.findByRole("button", { name: "집" });
  expect(head("iCloud").getAttribute("aria-expanded")).toBe("true");
  expect(head("구독").getAttribute("aria-expanded")).toBe("false");
  second.unmount();

  h.cal = { on: true, ids: [] };
  localStorage.setItem(OPEN_KEY, JSON.stringify({ "cal:구독": false }));
  render(<AppleCalendarSection />);
  await screen.findByRole("button", { name: "집" });
  expect(head("iCloud").getAttribute("aria-expanded")).toBe("true");
  expect(head("구독").getAttribute("aria-expanded")).toBe("false");
});
