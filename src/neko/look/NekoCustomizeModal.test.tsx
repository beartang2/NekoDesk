// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

/** 꾸미기 창의 삼색 추가 색(사용자 2026-12-15). 스토어는 진짜, Tauri·미리보기 엔진은 가짜 */
const invoke = vi.hoisted(() => vi.fn(async () => null));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ emit: vi.fn(async () => {}), listen: vi.fn(async () => () => {}) }));
vi.mock("../engine/neko-engine", () => ({
  createNeko: () => new Proxy({}, { get: () => () => {} }),
}));

import { NekoCustomize } from "./NekoCustomizeModal";
import { DEFAULT_APPEARANCE, useNekoStore } from "../nekoStore";

beforeEach(() => useNekoStore.setState({ appearance: { ...DEFAULT_APPEARANCE } }));
afterEach(cleanup);

const extra = () => screen.queryByRole("radiogroup", { name: "삼색 추가 색" });

describe("무늬 단계: 삼색 추가 색", () => {
  it("삼색일 때만 보이고, 처음은 자동. 고른 털·직접 고른 색이 외형에 들어간다", async () => {
    render(<NekoCustomize onClose={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: /무늬/ }));
    expect(extra()).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "삼색" }));
    const g = extra()!;
    expect(within(g).getByRole("radio", { name: "자동" }).getAttribute("aria-checked")).toBe("true");

    fireEvent.click(within(g).getByRole("radio", { name: "까망" }));
    expect(useNekoStore.getState().appearance.alt).toBe("black");

    fireEvent.change(screen.getByLabelText("삼색 추가 색 직접 고르기(RGB)"), { target: { value: "#3366cc" } });
    expect(useNekoStore.getState().appearance).toMatchObject({ alt: "custom", altColor: "#3366cc", coat: "cream" }); // 털 색은 그대로
    const hex = screen.getByLabelText("삼색 추가 색 RGB 값(#rrggbb)");
    fireEvent.change(hex, { target: { value: "112233" } });
    fireEvent.blur(hex);
    expect(useNekoStore.getState().appearance.altColor).toBe("#112233");

    fireEvent.click(within(extra()!).getByRole("radio", { name: "자동" }));
    expect(useNekoStore.getState().appearance.alt).toBe("auto");

    fireEvent.click(screen.getByRole("button", { name: "삼색" })); // 끄면 접히고 빠진다
    await waitFor(() => expect(extra()).toBeNull());
  }, 20_000); // 역할로 찾기가 무거워 전체 실행 부하에선 5초를 넘긴다

  it("눈 단계: 눈 모양은 셋, 처음은 동그란 눈. 고르면 외형에 들어가고 색 칩도 그 모양이 된다(사용자 2026-12-30)", () => {
    render(<NekoCustomize onClose={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "눈" }));
    const g = screen.getByRole("radiogroup", { name: "눈 모양" }), iris = () => screen.getByRole("radio", { name: "노랑" }).querySelector("path")!.getAttribute("d");
    expect(within(g).getAllByRole("radio").map((r) => [r.textContent, r.getAttribute("aria-checked")])).toEqual([["동그란 눈", "true"], ["올라간 눈", "false"], ["시크한 눈", "false"]]);
    const round = iris();
    fireEvent.click(within(g).getByRole("radio", { name: "시크한 눈" }));
    expect(useNekoStore.getState().appearance).toMatchObject({ eyeShape: "chic", eye: "yellow" });
    expect(iris()).not.toBe(round);
  }, 20_000);

  it("눈 색: 기본 넷 + 직접 고르기(털 색과 같은 창·hex 칸). 직접 고르면 칩이 그 색 눈이 되고, 기본을 다시 고르면 돌아간다(사용자 2026-12-18)", () => {
    render(<NekoCustomize onClose={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "눈" }));
    const g = screen.getByRole("radiogroup", { name: "눈 색" });
    expect(within(g).getAllByRole("radio").map((r) => r.textContent)).toEqual(["노랑", "하양", "연두", "파랑"]); // 기본 넷(자동 칩 없음)
    expect(within(g).getByRole("radio", { name: "노랑" }).getAttribute("aria-checked")).toBe("true"); // 기본은 노랑
    expect(screen.queryByLabelText("눈 색 RGB 값(#rrggbb)")).toBeNull();
    fireEvent.click(within(g).getByRole("radio", { name: "파랑" }));
    expect(useNekoStore.getState().appearance.eye).toBe("blue");
    // 직접 고르기: 시스템 색 창 — 눈만 바뀌고 털 색은 그대로
    const picker = screen.getByLabelText("눈 색 직접 고르기(RGB)") as HTMLInputElement;
    expect(picker.value).toBe("#8ec5ec"); // 창은 지금 눈 색에서 시작한다
    fireEvent.change(picker, { target: { value: "#7a3fb5" } });
    expect(useNekoStore.getState().appearance).toMatchObject({ eye: "custom", eyeColor: "#7a3fb5", coat: "cream" });
    expect(picker.closest("label")!.className).toContain("is-selected");
    expect(picker.closest("label")!.querySelector("svg path")!.getAttribute("fill")).toBe("#7a3fb5"); // 칩 미리보기도 그 색 눈
    const hex = screen.getByLabelText("눈 색 RGB 값(#rrggbb)");
    fireEvent.change(hex, { target: { value: "223344" } });
    fireEvent.blur(hex);
    expect(useNekoStore.getState().appearance.eyeColor).toBe("#223344");
    fireEvent.change(hex, { target: { value: "zzz" } }); // 망가진 값은 받지 않고 되돌린다
    fireEvent.blur(hex);
    expect(useNekoStore.getState().appearance.eyeColor).toBe("#223344");
    expect((hex as HTMLInputElement).value).toBe("#223344");
    fireEvent.click(within(screen.getByRole("radiogroup", { name: "눈 색" })).getByRole("radio", { name: "연두" }));
    expect(useNekoStore.getState().appearance).toMatchObject({ eye: "green", eyeColor: "#223344" });
    expect(screen.queryByLabelText("눈 색 RGB 값(#rrggbb)")).toBeNull();
  }, 20_000);

  it("털 색 단계는 그대로(자동 칩 없음, 직접 고르기는 털 색으로)", () => {
    render(<NekoCustomize onClose={() => {}} />);
    const g = screen.getByRole("radiogroup", { name: "털 색" });
    expect(within(g).queryByRole("radio", { name: "자동" })).toBeNull();
    fireEvent.change(screen.getByLabelText("털 색 직접 고르기(RGB)"), { target: { value: "#5b8fd9" } });
    expect(useNekoStore.getState().appearance).toMatchObject({ coat: "custom", color: "#5b8fd9", alt: "auto" });
  });
});
