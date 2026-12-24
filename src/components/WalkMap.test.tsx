// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";

const snapshot = vi.fn();
vi.mock("../api/tauri", () => ({ mapApi: { snapshot: (p: unknown) => snapshot(p) } }));
vi.mock("../lib/walk/here", () => ({ HERE_RETRY_MS: 600_000, hereOnce: () => Promise.resolve(null), useHere: () => ({ lat: 37.5, lon: 127 }) }));
vi.mock("../neko/walk/NekoWalker", () => ({ NekoWalker: () => null }));

import { WalkMap } from "./WalkMap";

afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); snapshot.mockReset(); });

describe("산책 지도(WalkMap)", () => {
  it("지도 그림을 못 받으면 30초 뒤 다시 묻는다(한 번 실패로 산책 내내 '산책 중' 그림만 보였다 — 폰 방). 그동안은 대신 그림", async () => {
    vi.useFakeTimers();
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(200);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(160);
    vi.stubGlobal("ResizeObserver", class { constructor(private f: () => void) {} observe() { this.f(); } disconnect() {} });
    snapshot.mockRejectedValueOnce(new Error("지도를 못 그렸어")).mockResolvedValue({ dataUrl: "data:image/png;base64,", metersPerPx: 2 });
    const { container, queryByTestId } = render(<WalkMap walk={null} isDark={false} fallback={<i data-testid="away" />} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(500); });
    expect(snapshot).toHaveBeenCalledTimes(1);
    expect(queryByTestId("away")).not.toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(29_000); });
    expect(snapshot).toHaveBeenCalledTimes(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(1_500); }); // 다시 물을 차례(그리기는 act 끝에)
    await act(async () => { await vi.advanceTimersByTimeAsync(500); }); // 크기 정해진 뒤 400ms
    expect(snapshot).toHaveBeenCalledTimes(2);
    expect(container.querySelector(".walk-map__img")).not.toBeNull();
    expect(queryByTestId("away")).toBeNull();
    vi.unstubAllGlobals();
  });

  it("계속 못 받으면 기다림이 두 배씩 는다(30초 → 1분 → 2분)", async () => {
    vi.useFakeTimers();
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(200);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(160);
    vi.stubGlobal("ResizeObserver", class { constructor(private f: () => void) {} observe() { this.f(); } disconnect() {} });
    snapshot.mockRejectedValue(new Error("지도 서버가 답이 없어"));
    render(<WalkMap walk={null} isDark={false} />);
    // 다시 물을 차례는 act 끝에 그려지고, 묻기는 그 뒤 400ms — 그래서 두 번에 나눠 민다
    const after = async (ms: number) => {
      await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
      await act(async () => { await vi.advanceTimersByTimeAsync(500); });
      return snapshot.mock.calls.length;
    };
    expect(await after(0)).toBe(1);
    expect(await after(29_000)).toBe(1);
    expect(await after(1_000)).toBe(2); // 30초 뒤
    expect(await after(58_000)).toBe(2);
    expect(await after(1_500)).toBe(3); // 1분 뒤
    expect(await after(118_000)).toBe(3);
    expect(await after(1_500)).toBe(4); // 2분 뒤
    vi.unstubAllGlobals();
  });

  it("대체 경로로 다녀온 산책은 집을 알아도 지도 위에 안 그린다(건물을 뚫고 다닌다) — 동심원만. 길로 다녀온 산책은 지도 위에", async () => {
    vi.useFakeTimers();
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(200);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(160);
    vi.stubGlobal("ResizeObserver", class { constructor(private f: () => void) {} observe() { this.f(); } disconnect() {} });
    snapshot.mockResolvedValue({ dataUrl: "data:image/png;base64,", metersPerPx: 5 });
    const done = (onMap: boolean) => ({ home: { lat: 37.5, lon: 127 }, onMap, places: [], done: true, path: [[0, 0, 0], [100, 50, 1000], [0, 0, 2000]] as [number, number, number][] });
    const { rerender } = render(<WalkMap walk={done(false)} isDark={false} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(snapshot).not.toHaveBeenCalled();
    expect(document.querySelector(".walk-map__img")).toBeNull();
    expect(document.querySelectorAll(".walk-map__ring")).toHaveLength(4);
    rerender(<WalkMap walk={done(true)} isDark={false} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(snapshot).toHaveBeenCalledTimes(1);
    expect(document.querySelector(".walk-map__img")).not.toBeNull();
    vi.unstubAllGlobals();
  });
});
