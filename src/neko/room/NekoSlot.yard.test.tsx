// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";

/** 폰: 네코가 맥 화면(마당)에 나가 있으면 폰의 지금 자리엔 네코 대신 메모 한 장, 누르면 부른다(neko/place) */
const h = vi.hoisted(() => ({ placement: "dock", inYard: true, called: 0, note: null as { text: string; paper: string } | null, name: "네코" }));
vi.mock("../nekoHost", () => ({
  ensureNeko: () => ({ resume: () => {}, pause: () => {}, resize: () => {}, on: () => () => {} }),
  nekoCanvas: () => document.createElement("canvas"),
  nekoWallCanvas: () => document.createElement("canvas"),
  useNekoController: () => null,
}));
vi.mock("../nekoStore", () => ({
  useNekoStore: (sel: (s: object) => unknown) => sel({ stage: { placement: h.placement, dockH: 120, sidebarH: 200 }, inYard: h.inYard, setStageHeight: () => {} }),
}));
vi.mock("../place", () => ({
  callBack: () => { h.called++; },
  NOTE_DEFAULT: { text: "마당에 나가 있어", paper: "postit" },
  useYardNote: (sel: (s: object) => unknown) => sel({ note: h.note }),
}));
vi.mock("../../stores/settingsStore", () => ({
  nekoNameOf: (s: { nekoName: string }) => s.nekoName,
  useSettingsStore: (sel: (s: object) => unknown) => sel({ nekoName: h.name }),
}));
vi.mock("./NekoRoom", () => ({ RoomGifts: () => <div data-testid="room" /> }));
vi.mock("../weather/WeatherWindow", () => ({ WeatherWindow: () => null }));
vi.mock("../weather/Wallpaper", () => ({ DockWall: () => <div data-testid="dockwall" /> }));
vi.mock("../furniture/FurnitureLayer", () => ({ FurnitureLayer: ({ still }: { still?: boolean }) => <div data-testid={still ? "furniture-still" : "furniture"} /> }));
vi.mock("../gifts", () => ({ useNekoGifts: { getState: () => ({ place: () => {} }) } }));
vi.mock("../walk/NekoAway", () => ({ NekoAway: () => <div data-testid="away" /> }));
vi.mock("../../components/WalkMap", () => ({ WalkMap: () => <div data-testid="map" /> }));

import { NekoSlot } from "./NekoSlot";

afterEach(() => { cleanup(); Object.assign(h, { called: 0, note: null, name: "네코" }); });

describe("마당에 나가 있을 때 메모", () => {
  it("거실: 벽·가구는 그대로, 고양이 무대 대신 메모 하나 — 누르면 부른다", () => {
    Object.assign(h, { placement: "dock", inYard: true });
    const { getAllByRole, getByTestId, container } = render(<NekoSlot placement="dock" onRubPet={() => {}} />);
    const memo = getAllByRole("button", { name: "네코 다시 부르기" });
    expect(memo).toHaveLength(1);
    // 맥이 쓴 메모가 없으면(옛 맥·모델 실패) 포스트잇에 기본 글
    expect(memo[0].className).toContain("neko-slot__memo--postit");
    expect(memo[0].querySelector(".neko-slot__memo-text")!.textContent).toBe("마당에 나가 있어");
    expect(memo[0].querySelector(".neko-slot__memo-sign")!.textContent).toBe("— 네코");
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

  it("종이 세 가지: 포스트잇은 '— 이름', 줄 쪽지는 글만, 편지는 끝에 '이름가' — 이름은 설정에서, 셋 다 누르면 부른다", () => {
    Object.assign(h, { placement: "dock", inYard: true, name: "콩" });
    const memo = (paper: string) => {
      cleanup();
      h.note = { text: "금방 올게", paper };
      const r = render(<NekoSlot placement="dock" onRubPet={() => {}} />);
      const b = r.getByRole("button", { name: "네코 다시 부르기" });
      expect(b.className).toContain(`neko-slot__memo--${paper}`);
      expect(b.querySelector(".neko-slot__memo-text")!.textContent).toBe("금방 올게");
      fireEvent.click(b);
      return b.querySelector(".neko-slot__memo-sign")?.textContent ?? null;
    };
    expect(memo("postit")).toBe("— 콩");
    expect(memo("lined")).toBeNull();
    expect(memo("letter")).toBe("콩이가");
    h.name = "모찌";
    expect(memo("letter")).toBe("모찌가");
    expect(h.called).toBe(4);
  });
});
