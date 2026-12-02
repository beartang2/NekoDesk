// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Tauri 모의: 이벤트·창 테마. 듣기는 끊는 함수를 돌려준다
type Cb = (e: { payload: unknown }) => void;
const h = vi.hoisted(() => ({
  events: new Map<string, Set<(e: { payload: unknown }) => void>>(),
  themeCbs: new Set<(e: { payload: unknown }) => void>(),
  osTheme: "light" as "light" | "dark",
  setTheme: vi.fn(async (_t: string | null) => {}),
  emit: vi.fn(async (_e: string, _p: unknown) => {}),
  colors: vi.fn((_dark: boolean) => {}),
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: async (event: string, cb: Cb) => {
    const set = h.events.get(event) ?? new Set();
    set.add(cb);
    h.events.set(event, set);
    return () => set.delete(cb);
  },
  emit: h.emit,
}));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    setTheme: h.setTheme,
    theme: async () => h.osTheme,
    onThemeChanged: async (cb: Cb) => { h.themeCbs.add(cb); return () => h.themeCbs.delete(cb); },
  }),
}));
vi.mock("../theme-colors", () => ({ applyThemeColors: h.colors }));

import { followWindowTheme } from "./window-theme";
import { THEME_PREF_EVENT, useThemePref } from "./theme";

const settle = () => new Promise((r) => setTimeout(r, 0));
/** 메인 창이 설정을 바꿨다고 알린다 */
const prefChanged = async (pref: string) => { for (const cb of h.events.get(THEME_PREF_EVENT) ?? []) cb({ payload: pref }); await settle(); };
/** macOS 다크 모드가 바뀌어 창이 받는 것 */
const osChanged = async (t: "light" | "dark") => { h.osTheme = t; for (const cb of h.themeCbs) cb({ payload: t }); await settle(); };
const light = () => document.documentElement.classList.contains("light");

beforeEach(() => {
  // jsdom 엔 matchMedia 가 없다 — 웹뷰는 창 모양을 따른다
  window.matchMedia = ((q: string) => ({ matches: q.includes("dark") && h.osTheme === "dark" })) as unknown as typeof window.matchMedia;
  localStorage.setItem("nekodesk_theme", "light");
  document.documentElement.classList.add("light");
  h.osTheme = "light";
});
afterEach(() => { h.events.clear(); h.themeCbs.clear(); vi.clearAllMocks(); });

describe("따로 뜬 창은 열려 있는 동안 테마를 따라간다(사용자: 다크 모드로 바꿔도 팝업 창은 안 바뀐다)", () => {
  it("메인 창이 설정을 바꾸면 클래스·색·창 틀을 다시 칠한다", async () => {
    followWindowTheme();
    await prefChanged("dark");
    expect(light()).toBe(false);
    expect(h.colors).toHaveBeenLastCalledWith(true);
    expect(h.setTheme).toHaveBeenLastCalledWith("dark");
    await prefChanged("light");
    expect(light()).toBe(true);
    expect(h.colors).toHaveBeenLastCalledWith(false);
    expect(h.setTheme).toHaveBeenLastCalledWith("light");
  });

  it("투명한 캡처 막(nativeTitle=false)은 칠하기만 하고 창 틀은 건드리지 않는다", async () => {
    followWindowTheme(false);
    await prefChanged("dark");
    expect(light()).toBe(false);
    expect(h.setTheme).not.toHaveBeenCalled();
  });

  it("'시스템'이면 창 테마를 풀고 macOS 값을 따르고, 그 뒤 macOS 가 바뀌면 따라간다 — 박아 둔 동안엔 따르지 않는다", async () => {
    followWindowTheme();
    h.osTheme = "dark";
    await prefChanged("system");
    expect(h.setTheme).toHaveBeenLastCalledWith(null);
    expect(light()).toBe(false);
    await osChanged("light");
    expect(light()).toBe(true);
    await osChanged("dark");
    expect(light()).toBe(false);

    await prefChanged("light");
    await osChanged("dark");
    expect(light()).toBe(true);
  });

  it("창을 닫으면(돌려준 함수) 두 리스너를 다 푼다", async () => {
    const unfollow = followWindowTheme();
    await settle();
    expect(h.events.get(THEME_PREF_EVENT)?.size).toBe(1);
    expect(h.themeCbs.size).toBe(1);
    unfollow();
    await settle();
    expect(h.events.get(THEME_PREF_EVENT)?.size).toBe(0);
    expect(h.themeCbs.size).toBe(0);
  });

  it("메인 창에서 설정을 바꾸면 새 값을 알린다", () => {
    useThemePref.getState().setPref("dark");
    expect(h.emit).toHaveBeenCalledWith(THEME_PREF_EVENT, "dark");
    expect(localStorage.getItem("nekodesk_theme")).toBe("dark");
  });
});
