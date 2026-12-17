// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

/** 개발자 칸 '눈사람 만들기·녹이기'(사용자 2026-12-17): 마당에서만. 만들기는 바로 세우지 않고 네코가 눈덩이를 굴려 쌓게 시키고(다 쌓으면 남는다), 녹이기는 4분의 1씩. 누르면 설정 창을 닫는다 */
const ctrl = vi.hoisted(() => ({ on: () => () => {}, devFly: vi.fn(), devFlyBlock: () => null, setMusicOut: vi.fn(), snap: vi.fn(), setWeather: vi.fn(), towerOk: false, decorCount: 0, furniture: [] }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));
vi.mock("./nekoHost", () => ({ useNekoController: () => ctrl }));

import { NekoDevPlay } from "./NekoDevPlay";
import { useNekoStore } from "./nekoStore";
import { useNekoApp } from "./director/stores";
import { weatherFits } from "./engine/weather-play";
import { breakSnowman, buildSnowman, yardSnowman } from "./snowman";

const open = () => document.querySelectorAll("details").forEach((d) => d.setAttribute("open", ""));
afterEach(() => { cleanup(); const s = yardSnowman(); if (s) breakSnowman(s.id); useNekoStore.getState().setPlacement("sidebar"); useNekoApp.setState({ chosen: null }); ctrl.setWeather.mockClear(); });

describe("개발자 칸 눈사람", () => {
  it("마당: 만들기는 서 있던 눈사람을 치우고 마당 엔진에 눈사람이 되는 날씨를 넘긴 뒤 눈사람 만들기 놀이를 시킨다 — 바로 세우지 않는다", () => {
    useNekoStore.getState().setPlacement("screen");
    buildSnowman("M", { u: 0.3, levels: 2 });
    const close = vi.fn();
    render(<NekoDevPlay onClose={close} />);
    open();
    fireEvent.click(screen.getByRole("button", { name: "만들기" }));
    expect(yardSnowman()).toBeNull(); // 있던 건 치웠고 새로는 안 세운다
    expect(ctrl.setWeather).toHaveBeenCalledTimes(1);
    expect(weatherFits("snowman", ctrl.setWeather.mock.calls[0][0])).toBe(true); // 눈이 안 오는 날에도 쌓는 동안 안 접힌다
    expect(useNekoApp.getState().chosen?.kind).toBe("snowman");
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("마당: 녹이기는 4분의 1씩 녹인다 — 누르면 설정 창을 닫는다", () => {
    useNekoStore.getState().setPlacement("screen");
    buildSnowman("M", { u: 0.3, levels: 3 });
    const close = vi.fn();
    render(<NekoDevPlay onClose={close} />);
    open();
    fireEvent.click(screen.getByRole("button", { name: "녹이기" }));
    expect(yardSnowman()!.m).toBeCloseTo(0.75);
    expect(close).toHaveBeenCalledTimes(1);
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
