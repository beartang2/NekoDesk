// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

/**
 * 개발자 칸의 도트 렌더 스위치(사용자 결정 2026-12-17). 설정은 켜기/끄기 하나뿐(사용자 결정 2026-12-18 — 크기·윤곽선·색 보존 톤·선명 칸을 지웠다).
 * 기본 꺼짐. 맥만 — 폰엔 칸이 없다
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

beforeEach(() => { useDevTools.setState({ pixel: false }); h.phone = false; });
afterEach(cleanup);

const GONE = ["도트 크기", "작게", "보통", "크게", "윤곽선", "색 보존 톤", "선명"];

describe("도트 렌더 스위치(개발자 칸)", () => {
  it("기본은 꺼짐 — 스위치 하나뿐, 다른 칸·비용 줄이 없다", () => {
    render(<NekoDevPixel />);
    expect(screen.getByRole("switch", { name: "도트 렌더" }).getAttribute("aria-checked")).toBe("false");
    expect(useDevTools.getState().pixel).toBe(false);
    expect(screen.getAllByRole("switch")).toHaveLength(1);
    for (const l of GONE) expect(screen.queryByText(l)).toBeNull();
  });

  it("켜도 스위치는 그 하나뿐이다 — 크기·윤곽선·색 보존 톤·선명 칸이 없다", () => {
    render(<NekoDevPixel />);
    fireEvent.click(screen.getByRole("switch", { name: "도트 렌더" }));
    expect(useDevTools.getState().pixel).toBe(true);
    expect(screen.getByRole("switch", { name: "도트 렌더" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getAllByRole("switch")).toHaveLength(1);
    expect(screen.queryAllByRole("radio")).toHaveLength(0);
    for (const l of GONE) expect(screen.queryByText(l)).toBeNull();
  });

  it("다시 누르면 꺼진다", () => {
    render(<NekoDevPixel />);
    fireEvent.click(screen.getByRole("switch", { name: "도트 렌더" }));
    fireEvent.click(screen.getByRole("switch", { name: "도트 렌더" }));
    expect(useDevTools.getState().pixel).toBe(false);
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
