// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

/** 개발자 칸 '눈사람 만들기·녹이기'(사용자 2026-12-17): 마당에서만 — 네코 있는 모니터에 바로 세우고 4분의 1씩 녹인다. 누르면 설정 창을 닫는다 */
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));
vi.mock("./nekoHost", () => ({ useNekoController: () => ({ devFly: vi.fn(), devFlyBlock: () => null, setMusicOut: vi.fn(), snap: vi.fn(), towerOk: false, decorCount: 0, furniture: [] }) }));

import { NekoDevPlay } from "./NekoDevPlay";
import { useNekoStore } from "./nekoStore";
import { breakSnowman, noteCatScreen, yardSnowman } from "./snowman";

const open = () => document.querySelectorAll("details").forEach((d) => d.setAttribute("open", ""));
afterEach(() => { cleanup(); const s = yardSnowman(); if (s) breakSnowman(s.id); useNekoStore.getState().setPlacement("sidebar"); });

describe("개발자 칸 눈사람", () => {
  it("마당: 만들기는 네코 있는 모니터에 세우고 녹이기는 4분의 1씩 녹인다 — 누를 때마다 설정 창을 닫는다", () => {
    useNekoStore.getState().setPlacement("screen");
    noteCatScreen("M");
    const close = vi.fn();
    render(<NekoDevPlay onClose={close} />);
    open();
    fireEvent.click(screen.getByRole("button", { name: "만들기" }));
    expect(yardSnowman()).toMatchObject({ screen: "M", levels: 3, m: 1 });
    fireEvent.click(screen.getByRole("button", { name: "녹이기" }));
    expect(yardSnowman()!.m).toBeCloseTo(0.75);
    expect(close).toHaveBeenCalledTimes(2);
  });

  it("마당이 아니면 두 버튼 다 못 누른다(까닭을 단다)", () => {
    useNekoStore.getState().setPlacement("sidebar");
    render(<NekoDevPlay />);
    open();
    for (const name of ["만들기", "녹이기"]) {
      const b = screen.getByRole("button", { name }) as HTMLButtonElement;
      expect(b.disabled).toBe(true);
      expect(b.title).toBe("마당에서만");
    }
  });
});
