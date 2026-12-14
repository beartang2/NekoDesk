// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";

/** 폰: 네코가 맥 화면(마당)에 나가 있으면 폰의 지금 자리엔 네코 대신 메모 한 장, 누르면 부른다(neko/place) */
const h = vi.hoisted(() => ({ placement: "dock", inYard: true, called: 0 }));
vi.mock("./nekoHost", () => ({
  ensureNeko: () => ({ resume: () => {}, pause: () => {}, resize: () => {}, on: () => () => {} }),
  nekoCanvas: () => document.createElement("canvas"),
  nekoWallCanvas: () => document.createElement("canvas"),
  useNekoController: () => null,
}));
vi.mock("./nekoStore", () => ({
  useNekoStore: (sel: (s: object) => unknown) => sel({ stage: { placement: h.placement, dockH: 120, sidebarH: 200 }, inYard: h.inYard, setStageHeight: () => {} }),
}));
vi.mock("./place", () => ({ callBack: () => { h.called++; } }));
vi.mock("./NekoRoom", () => ({ RoomGifts: () => <div data-testid="room" /> }));
vi.mock("./WeatherWindow", () => ({ WeatherWindow: () => null }));
vi.mock("./Wallpaper", () => ({ DockWall: () => <div data-testid="dockwall" /> }));
vi.mock("./FurnitureLayer", () => ({ FurnitureLayer: ({ still }: { still?: boolean }) => <div data-testid={still ? "furniture-still" : "furniture"} /> }));
vi.mock("./gifts", () => ({ useNekoGifts: { getState: () => ({ place: () => {} }) } }));
vi.mock("./NekoAway", () => ({ NekoAway: () => <div data-testid="away" /> }));
vi.mock("../components/WalkMap", () => ({ WalkMap: () => <div data-testid="map" /> }));

import { NekoSlot } from "./NekoSlot";

afterEach(() => { cleanup(); h.called = 0; });

describe("마당에 나가 있을 때 메모", () => {
  it("거실: 벽·가구는 그대로, 고양이 무대 대신 메모 하나 — 누르면 부른다", () => {
    Object.assign(h, { placement: "dock", inYard: true });
    const { getAllByRole, getByTestId, container } = render(<NekoSlot placement="dock" onRubPet={() => {}} />);
    const memo = getAllByRole("button", { name: "네코 다시 부르기" });
    expect(memo).toHaveLength(1);
    expect(memo[0].textContent).toBe("마당에 나가 있어");
    expect(getByTestId("dockwall")).toBeTruthy();
    expect(getByTestId("furniture-still")).toBeTruthy();
    expect(container.querySelector(".neko-slot__stage")).toBeNull();
    fireEvent.click(memo[0]);
    expect(h.called).toBe(1);
  });

  it("방: 빈 방 그림에 메모. 네코가 다른 자리면 그 자리에만 메모가 있다", () => {
    Object.assign(h, { placement: "sidebar", inYard: true });
    const room = render(<NekoSlot placement="sidebar" onRubPet={() => {}} />);
    expect(room.getByTestId("room")).toBeTruthy();
    expect(room.queryAllByRole("button", { name: "네코 다시 부르기" })).toHaveLength(1);
    cleanup();
    Object.assign(h, { placement: "dock", inYard: true });
    const other = render(<NekoSlot placement="sidebar" onRubPet={() => {}} />);
    expect(other.queryByRole("button", { name: "네코 다시 부르기" })).toBeNull();
  });

  it("마당이 아니면 메모가 없고 고양이 무대가 있다. 산책 중이면 산책 그림이 먼저", () => {
    Object.assign(h, { placement: "dock", inYard: false });
    const a = render(<NekoSlot placement="dock" onRubPet={() => {}} />);
    expect(a.queryByRole("button", { name: "네코 다시 부르기" })).toBeNull();
    expect(a.container.querySelector(".neko-slot__stage")).not.toBeNull();
    cleanup();
    Object.assign(h, { placement: "dock", inYard: true });
    const b = render(<NekoSlot placement="dock" onRubPet={() => {}} away />);
    expect(b.queryByRole("button", { name: "네코 다시 부르기" })).toBeNull();
    expect(b.getByTestId("away")).toBeTruthy();
  });
});
