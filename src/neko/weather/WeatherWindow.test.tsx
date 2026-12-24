// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";

/**
 * 날씨 창문의 그리기 흐름(폰 발열 측정 2026-12-10): 폰의 방(sidebar)은 대화 목록 장 안이라, 장이 닫혀 안 보이는 동안은
 * 그리지도 타이머를 걸지도 않는다. 열거나 끌기 시작하면 곧바로 그린다. 거실(dock)과 맥은 그대로
 */
const h = vi.hoisted(() => ({ draws: 0, dots: 0, pixel: null as string | null }));
vi.mock("./weatherNow", () => ({ useWeatherNow: () => ({ place: "", label: "", emoji: "", temp: 3, timezone: "", code: 0, is_day: true, sunrise: null, sunset: null }) }));
vi.mock("../nekoHost", () => ({ useNekoController: () => null }));
vi.mock("../nekoStore", () => ({ useNekoStore: (sel: (s: unknown) => unknown) => sel({ stage: { placement: "dock" }, appearance: {} }), pixelOf: () => h.pixel }));
vi.mock("./weatherWindowPixel", async (orig) => ({ ...(await orig<object>()), paintPixelWindow: () => { h.dots++; } }));
vi.mock("../gifts", () => ({ useNekoGifts: { getState: () => ({ gifts: [] }) }, decorItems: () => [] }));
vi.mock("../furniture/furniture", () => ({ useNekoFurniture: { getState: () => ({ items: [] }) }, holdTops: () => [] }));
vi.mock("./weatherWindowDraw", async (orig) => ({ ...(await orig<object>()), drawWindow: () => { h.draws++; } }));

import { WeatherWindow } from "./WeatherWindow";

const root = document.documentElement;
/** 속성·class 바뀜(MutationObserver)이 닿게 한 박자 */
const flush = () => act(async () => { await Promise.resolve(); });

beforeEach(() => {
  h.draws = 0; h.dots = 0; h.pixel = null;
  vi.useFakeTimers();
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 280 });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => 200 });
  globalThis.ResizeObserver = class { cb: () => void; constructor(cb: () => void) { this.cb = cb; } observe() { this.cb(); } disconnect() {} } as unknown as typeof ResizeObserver;
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(new Proxy({}, { get: () => () => {} }) as never);
});
afterEach(() => {
  cleanup(); vi.useRealTimers(); vi.restoreAllMocks();
  root.className = ""; root.removeAttribute("data-drawer"); root.removeAttribute("data-idle");
});

describe("날씨 창문 — 닫힌 대화 목록 장 속에서는 안 돈다", () => {
  it("폰의 방: 장이 닫혀 있으면 한 번도 안 그리고 타이머도 없다. 열면 곧바로 그리고 계속 돈다. 닫으면 다시 멈춘다", async () => {
    root.classList.add("phone");
    render(<WeatherWindow place="sidebar" />);
    await flush();
    expect(h.draws).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    act(() => { vi.advanceTimersByTime(120_000); });
    expect(h.draws).toBe(0);

    root.setAttribute("data-drawer", "");
    await flush();
    expect(h.draws).toBeGreaterThan(0); // 기다리지 않고 바로
    const opened = h.draws;
    expect(vi.getTimerCount()).toBe(1);
    act(() => { vi.advanceTimersByTime(660); });
    expect(h.draws).toBeGreaterThan(opened + 5); // 약 15fps 로 이어 그린다

    root.removeAttribute("data-drawer");
    await flush();
    const closed = h.draws;
    expect(vi.getTimerCount()).toBe(0);
    act(() => { vi.advanceTimersByTime(120_000); });
    expect(h.draws).toBe(closed);
  });

  it("폰의 방: 장을 끄는 동안에도 보이니 그린다", async () => {
    root.classList.add("phone");
    render(<WeatherWindow place="sidebar" />);
    await flush();
    expect(h.draws).toBe(0);
    root.classList.add("drag-drawer");
    await flush();
    expect(h.draws).toBeGreaterThan(0);
  });

  it("폰의 거실(dock)은 장과 상관없이 그대로 돈다", async () => {
    root.classList.add("phone");
    render(<WeatherWindow place="dock" />);
    await flush();
    const first = h.draws;
    expect(first).toBeGreaterThan(0);
    act(() => { vi.advanceTimersByTime(660); });
    expect(h.draws).toBeGreaterThan(first + 5);
  });

  it("맥의 방은 그대로 돈다(장이 없다)", async () => {
    render(<WeatherWindow place="sidebar" />);
    await flush();
    const first = h.draws;
    expect(first).toBeGreaterThan(0);
    act(() => { vi.advanceTimersByTime(660); });
    expect(h.draws).toBeGreaterThan(first + 5);
  });
});

describe("픽셀 모드의 창문(사용자 2026-12-22)", () => {
  it("도트 그림은 모습이 바뀔 때만 다시 만든다(맑은 날 1초 네 장 — 원래 길은 약 15장). 끄면 도트 길을 타지 않는다", async () => {
    h.pixel = "normal";
    const { unmount } = render(<WeatherWindow place="sidebar" />);
    await flush();
    expect(h.draws).toBe(0);
    expect(h.dots).toBeGreaterThan(0);
    act(() => { vi.advanceTimersByTime(3000); }); // 커튼이 다 열린 뒤
    const first = h.dots;
    act(() => { vi.advanceTimersByTime(2000); });
    expect(h.dots - first).toBeGreaterThanOrEqual(6); // 구름은 계속 흐른다
    expect(h.dots - first).toBeLessThanOrEqual(9);
    unmount();
    h.pixel = null; h.dots = 0;
    render(<WeatherWindow place="sidebar" />);
    await flush();
    act(() => { vi.advanceTimersByTime(660); });
    expect(h.dots).toBe(0);
    expect(h.draws).toBeGreaterThan(5);
  });
});
