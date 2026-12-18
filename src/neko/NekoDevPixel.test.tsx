// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

/**
 * 개발자 칸의 도트 렌더 스위치(사용자 결정 2026-12-17). 기본 꺼짐, 켜면 크기 3단계·윤곽선 스위치(기본 켬 — 위·왼쪽 안쪽, 아래·오른쪽 바깥)·토글 둘(색 보존 톤·선명, 기본 꺼짐)과 프레임당 비용(층 합계 포함)이 보인다.
 * 맥만 — 폰엔 칸이 없다
 */
const h = vi.hoisted(() => ({
  handlers: {} as Record<string, (r: unknown) => void>,
  ctrl: { on: vi.fn((ev: string, fn: (r: unknown) => void) => { h.handlers[ev] = fn; return () => {}; }) },
  phone: false,
}));
vi.mock("./nekoHost", () => ({ useNekoController: () => h.ctrl }));
vi.mock("../lib/platform", async (orig) => ({ ...(await orig<Record<string, unknown>>()), get IS_PHONE() { return h.phone; } }));

import { NekoDevPixel } from "./NekoDevPixel";
import { useDevTools } from "./devTools";

beforeEach(() => { useDevTools.setState({ pixel: null }); h.phone = false; });
afterEach(cleanup);

describe("도트 렌더 스위치(개발자 칸)", () => {
  it("기본은 꺼짐 — 스위치 하나뿐, 다른 칸·비용 줄이 없다", () => {
    render(<NekoDevPixel />);
    expect(screen.getByRole("switch", { name: "도트 렌더" }).getAttribute("aria-checked")).toBe("false");
    expect(useDevTools.getState().pixel).toBeNull();
    expect(screen.queryByText("도트 크기")).toBeNull();
    expect(screen.queryByText("격자 맞춤")).toBeNull();
    for (const l of ["색 보존 톤", "선명"]) expect(screen.queryByText(l)).toBeNull(); // 도트 렌더가 켜졌을 때만 보인다
  });

  it("켜면 보통 크기·윤곽선 켬으로 시작하고, 칸마다 바꾼다 — 윤곽선은 스위치 하나(안쪽·바깥 칸 없음), 톤 3단·격자 맞춤·팔레트 스냅 칸도 없다", () => {
    render(<NekoDevPixel />);
    fireEvent.click(screen.getByRole("switch", { name: "도트 렌더" }));
    expect(useDevTools.getState().pixel).toEqual({ dot: 1, outline: true }); // 윤곽선 기본은 켬(중간)
    expect(screen.getByRole("switch", { name: "윤곽선" }).getAttribute("aria-checked")).toBe("true");
    for (const l of ["안쪽", "바깥", "중간", "톤 3단", "격자 맞춤", "팔레트 스냅"]) expect(screen.queryByText(l)).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "작게" }));
    expect(useDevTools.getState().pixel?.dot).toBe(0);
    fireEvent.click(screen.getByRole("radio", { name: "크게" }));
    expect(useDevTools.getState().pixel?.dot).toBe(2);
    fireEvent.click(screen.getByRole("switch", { name: "윤곽선" }));
    expect(useDevTools.getState().pixel?.outline).toBe(false);
    expect(screen.getByRole("switch", { name: "윤곽선" }).getAttribute("aria-checked")).toBe("false");
    fireEvent.click(screen.getByRole("switch", { name: "윤곽선" }));
    expect(useDevTools.getState().pixel?.outline).toBe(true);
  });

  it("토글 둘(색 보존 톤·선명)은 기본 꺼짐이고, 칸마다 켠다(서로 따로)", () => {
    render(<NekoDevPixel />);
    fireEvent.click(screen.getByRole("switch", { name: "도트 렌더" }));
    for (const l of ["색 보존 톤", "선명"]) expect(screen.getByRole("switch", { name: l }).getAttribute("aria-checked")).toBe("false");
    fireEvent.click(screen.getByRole("switch", { name: "선명" }));
    expect(useDevTools.getState().pixel).toMatchObject({ sharp: true });
    expect(useDevTools.getState().pixel?.keep).toBeFalsy();
    fireEvent.click(screen.getByRole("switch", { name: "색 보존 톤" }));
    expect(useDevTools.getState().pixel).toMatchObject({ keep: true, sharp: true });
  });

  it("끄면 null 로 돌아가 칸이 사라진다", () => {
    render(<NekoDevPixel />);
    fireEvent.click(screen.getByRole("switch", { name: "도트 렌더" }));
    fireEvent.click(screen.getByRole("switch", { name: "도트 렌더" }));
    expect(useDevTools.getState().pixel).toBeNull();
    expect(screen.queryByText("도트 크기")).toBeNull();
  });

  it("엔진이 알린 프레임당 비용을 보이고, 끄면 지운다", () => {
    render(<NekoDevPixel />);
    fireEvent.click(screen.getByRole("switch", { name: "도트 렌더" }));
    act(() => h.handlers.pixelCost({ draw: 0.123, pass: 0.456, w: 192, h: 141, layers: 0.789 }));
    expect(screen.getByText("프레임당 그리기 0.12ms + 도트 변환 0.46ms · 192×141칸 · 층 합계 0.79ms")).toBeTruthy();
    fireEvent.click(screen.getByRole("switch", { name: "도트 렌더" }));
    expect(screen.queryByText(/프레임당/)).toBeNull();
  });

  it("폰엔 아무것도 그리지 않는다", () => {
    h.phone = true;
    const { container } = render(<NekoDevPixel />);
    expect(container.innerHTML).toBe("");
  });
});
