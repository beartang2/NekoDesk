// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { usePixel } from "./usePixel";
import { useDevTools } from "./devTools";

/** 엔진 밖 층(창문·가구·선물 정지 그림)이 개발자 칸의 도트 렌더 스위치를 따라 읽는 훅(사용자 지시 2026-12-17) */
afterEach(() => { cleanup(); useDevTools.setState({ pixel: null }); vi.unstubAllGlobals(); });

describe("usePixel", () => {
  it("꺼져 있으면 null — 층은 옛 길 그대로", () => {
    useDevTools.setState({ pixel: null });
    expect(renderHook(() => usePixel()).result.current).toBeNull();
  });

  it("켜면 설정과 이 배율의 도트 한 칸(기기 픽셀의 정수배)을 준다", () => {
    vi.stubGlobal("devicePixelRatio", 2);
    useDevTools.setState({ pixel: { dot: 1, sharp: true } });
    const { result } = renderHook(() => usePixel());
    expect(result.current?.p).toMatchObject({ dot: 1, sharp: true });
    expect(result.current?.dot).toBe(3); // 보통 3 CSS px = 레티나 6 기기 픽셀
  });

  it("스위치를 끄고 켜면 따라 바뀐다", () => {
    const { result } = renderHook(() => usePixel());
    expect(result.current).toBeNull();
    act(() => useDevTools.setState({ pixel: { dot: 0 } }));
    expect(result.current?.dot).toBe(2);
    act(() => useDevTools.setState({ pixel: null }));
    expect(result.current).toBeNull();
  });

  it("화면 배율이 바뀌면(다른 모니터로 옮김) 도트 한 칸도 다시 정한다", () => {
    const listeners: (() => void)[] = [];
    vi.stubGlobal("matchMedia", () => ({ addEventListener: (_: string, f: () => void) => listeners.push(f), removeEventListener() {} }));
    vi.stubGlobal("devicePixelRatio", 2);
    useDevTools.setState({ pixel: { dot: 1 } });
    const { result } = renderHook(() => usePixel());
    expect(result.current?.dot).toBe(3);
    vi.stubGlobal("devicePixelRatio", 1.5);
    act(() => listeners[listeners.length - 1]?.());
    expect(result.current?.dot).toBeCloseTo(10 / 3); // 1.5배에선 3 → 4.5 기기 픽셀을 5 로 올려 정수배(5/1.5)
  });
});
