// @vitest-environment jsdom

import { it, expect, beforeEach, afterEach, vi } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent, cleanup, waitFor, within } from "@testing-library/react";

const store = vi.hoisted(() => ({ value: null as string | null }));
const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ emit: vi.fn(async () => {}), listen: vi.fn(async () => () => {}) }));
/** 메인 창에 보이는 복셀 방(room/openRooms). 비면 전처럼 칸을 고른다 */
const rooms = vi.hoisted(() => ({ shown: [] as string[], arrange: vi.fn(async () => {}) }));
vi.mock("./room/openRooms", () => ({ roomsShown: async () => rooms.shown, arrangeIn: rooms.arrange }));

import { FurnitureTab } from "./FurnitureTab";
import { PlacePicker, type PlaceAsk } from "./PlacePicker";
import { useNekoFurniture } from "./furniture/furniture";
import { useNekoStore } from "./nekoStore";

afterEach(cleanup);
beforeEach(() => {
  store.value = null; rooms.shown = []; rooms.arrange.mockClear();
  invoke.mockReset();
  invoke.mockImplementation(async (cmd: string, args?: { key?: string; value?: string }) => {
    if (cmd === "settings_get") return args?.key === "neko_furniture" ? store.value : null;
    if (cmd === "settings_set" && args?.key === "neko_furniture") { store.value = args.value ?? null; return null; }
    return null;
  });
  useNekoFurniture.setState({ loaded: false });
  // canvas 2d 가 없는 jsdom: 그림은 건너뛴다
  HTMLCanvasElement.prototype.getContext = (() => null) as never;
});

/** 가구 탭 + 자리 고르기 창(선물함 창이 하는 것처럼) */
function Harness() {
  const [ask, setAsk] = useState<PlaceAsk | null>(null);
  return (<><FurnitureTab onDrop={() => {}} onAsk={setAsk} /><PlacePicker ask={ask} onClose={() => setAsk(null)} /></>);
}
const cell = (name: string) => screen.getByText(name, { selector: ".neko-gifts__title" }).closest("li")!;
const btn = (name: string, label: string) => within(cell(name)).getByRole("button", { name: label });
/** 놓기·옮기기를 누르고 자리 고르기 창을 기다린다 */
const ask = async (name: string, label: string) => { fireEvent.click(btn(name, label)); await screen.findByText(label === "놓기" ? "어디에 놓을까요?" : "어디로 옮길까요?"); };
const choice = (place: string) => screen.getByRole("button", { name: new RegExp(`^${place}`) }) as HTMLButtonElement;

const at = (id: string) => useNekoFurniture.getState().items.find((f) => f.id === id)!.place;
const slot = (n: number) => screen.getByRole("button", { name: new RegExp(`^왼쪽에서 ${n}번째 칸`) }) as HTMLButtonElement;

it("놓기 → 어디에 놓을까요?(자리) → 어느 칸에 놓을까요?(칸). 찬 칸·꽉 찬 자리는 흐리게 못 고른다", async () => {
  useNekoStore.setState((s) => ({ stage: { ...s.stage, placement: "screen" } })); // 네코가 마당에 있어도 고를 수 있다
  render(<Harness />);
  for (const n of ["조명", "캣타워", "캣휠", "소파", "상자"]) expect(cell(n)).toBeTruthy();
  await ask("소파", "놓기");
  expect(screen.getByText("어디에 놓을까요?")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /^마당/ })).toBeNull(); // 가구는 마당에 안 놓는다
  fireEvent.click(choice("방"));
  expect(screen.getByText("어느 칸에 놓을까요?")).toBeTruthy();
  expect(document.querySelectorAll(".slot-pick__slot")).toHaveLength(2); // 방 2칸
  fireEvent.click(slot(2));
  await waitFor(() => expect(at("base:sofa")).toEqual({ at: "sidebar", slot: 1 }));
  expect(btn("소파", "치우기")).toBeTruthy();

  // 소파가 있는 칸은 못 고른다
  await ask("상자", "놓기");
  fireEvent.click(choice("방"));
  expect(slot(2).disabled).toBe(true);
  expect(slot(2).getAttribute("aria-label")).toContain("소파 있음");
  fireEvent.click(slot(1));
  await waitFor(() => expect(at("base:box")).toEqual({ at: "sidebar", slot: 0 }));

  // 방 2/2: 조명은 방을 못 고르고 거실은 된다
  await ask("조명", "놓기");
  expect(choice("방").disabled).toBe(true);
  expect(choice("방").textContent).toContain("2/2 꽉 참");
  expect(choice("거실").disabled).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "취소" }));
  await waitFor(() => expect(screen.queryByText("어디에 놓을까요?")).toBeNull());

  // 옮기기: 방엔 빈 칸이 없어 막히고, 거실 → 뒤로 → 거실 → 4번째 칸
  await ask("소파", "옮기기");
  expect(screen.getByText("어디로 옮길까요?")).toBeTruthy();
  expect(choice("방").disabled).toBe(true);
  expect(choice("방").textContent).toContain("놓여 있음");
  fireEvent.click(choice("거실"));
  expect(screen.getByText("어느 칸으로 옮길까요?")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "뒤로" }));
  expect(screen.getByText("어디로 옮길까요?")).toBeTruthy();
  fireEvent.click(choice("거실"));
  fireEvent.click(slot(4));
  await waitFor(() => expect(at("base:sofa")).toEqual({ at: "dock", slot: 3 }));

  // 같은 자리 안에서 칸 옮기기: 지금 칸은 '지금 자리'로 막는다
  await ask("소파", "옮기기");
  expect(choice("거실").disabled).toBe(false);
  fireEvent.click(choice("거실"));
  expect(slot(4).disabled).toBe(true);
  expect(slot(4).textContent).toBe("지금 자리");
  fireEvent.click(slot(1));
  await waitFor(() => expect(at("base:sofa")).toEqual({ at: "dock", slot: 0 }));

  fireEvent.click(btn("상자", "치우기"));
  await waitFor(() => expect(btn("상자", "놓기")).toBeTruthy());
  await ask("조명", "놓기");
  expect(choice("방").disabled).toBe(false);
});

it("그 방이 복셀로 보이면 칸을 안 묻고 빈자리에 놓은 뒤 그 방에서 자리를 잡는다(사용자 2026-12-30). 안 보이는 방은 전처럼 칸을 고른다", async () => {
  rooms.shown = ["sidebar"];
  store.value = JSON.stringify({ v: 1, items: [{ id: "base:lamp", kind: "lamp", place: { at: "sidebar", slot: 0 } }] });
  render(<Harness />);
  await waitFor(() => expect(at("base:lamp")).toEqual({ at: "sidebar", slot: 0 }));
  await ask("소파", "놓기"); fireEvent.click(choice("방"));
  await waitFor(() => expect(rooms.arrange).toHaveBeenCalledWith("sidebar"));
  expect(at("base:sofa")).toEqual({ at: "sidebar", slot: 1 });
  expect(screen.queryByText("어느 칸에 놓을까요?")).toBeNull();

  // 방 2/2: 새 가구는 못 놓지만(개수 제한 그대로), 이미 있는 것은 옮기러 갈 수 있다 — 자리는 그대로
  await waitFor(() => expect(btn("소파", "옮기기")).toBeTruthy());
  await ask("상자", "놓기"); expect(choice("방").disabled).toBe(true); fireEvent.click(screen.getByRole("button", { name: "취소" }));
  await waitFor(() => expect(screen.queryByText("어디에 놓을까요?")).toBeNull());
  rooms.arrange.mockClear(); await ask("소파", "옮기기"); expect(choice("방").disabled).toBe(false); fireEvent.click(choice("방"));
  await waitFor(() => expect(rooms.arrange).toHaveBeenCalledWith("sidebar"));
  expect(at("base:sofa")).toEqual({ at: "sidebar", slot: 1 });

  rooms.arrange.mockClear(); await waitFor(() => expect(screen.queryByText("어디로 옮길까요?")).toBeNull());
  await ask("상자", "놓기"); fireEvent.click(choice("거실")); expect(screen.getByText("어느 칸에 놓을까요?")).toBeTruthy(); fireEvent.click(slot(3));
  await waitFor(() => expect(at("base:box")).toEqual({ at: "dock", slot: 2 })); expect(rooms.arrange).not.toHaveBeenCalled();
});

it("기본 가구는 버리기가 없다", () => {
  render(<Harness />);
  expect(document.querySelectorAll(".neko-gifts__drop")).toHaveLength(0);
});

const FOUND = { id: "walk:a1", kind: "box", title: "등나무 의자", body: "골목 끝에서 물어 온 의자. 앉으면 삐걱거린다.", found: "2026-11-30", place: { at: "dock", slot: 1 } };

it("가구 그림을 누르면 상세 카드: 설명 전체·물어 온 날·놓인 곳, 닫기. 기본 가구는 이름과 '기본 가구'만", async () => {
  store.value = JSON.stringify({ v: 1, items: [FOUND] });
  render(<Harness />);
  await waitFor(() => expect(cell("등나무 의자")).toBeTruthy());
  fireEvent.click(btn("등나무 의자", "등나무 의자 설명 보기"));
  const card = within(screen.getByRole("dialog", { name: "등나무 의자" }));
  expect(card.getByText(FOUND.body)).toBeTruthy();
  expect(card.getByText("2026-11-30에 물어 옴 · 거실에 놓여 있음")).toBeTruthy();
  expect(card.getByRole("button", { name: "버리기" })).toBeTruthy();
  fireEvent.click(card.getByRole("button", { name: "닫기" }));
  // 카드는 옅어지며 나가는 동안(ui-leaving) 남아 있다가 빠진다
  expect(document.querySelector(".gift-info")!.classList.contains("ui-leaving")).toBe(true);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

  fireEvent.click(btn("소파", "소파 설명 보기"));
  const base = within(screen.getByRole("dialog", { name: "소파" }));
  expect(base.getByText("기본 가구")).toBeTruthy();
  expect(base.queryByRole("button", { name: "버리기" })).toBeNull();
  expect(document.querySelector(".gift-info__body")).toBeNull();
  fireEvent.keyDown(window, { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

it("상세 카드의 버리기 → 선물함의 확인 창 → 버리면 가구가 빠진다", async () => {
  store.value = JSON.stringify({ v: 1, items: [FOUND] });
  localStorage.setItem("nekodesk_giftbox_tab", "furniture");
  const { NekoGiftPanel } = await import("./NekoGiftBox");
  render(<NekoGiftPanel />);
  await waitFor(() => expect(cell("등나무 의자")).toBeTruthy());
  fireEvent.click(btn("등나무 의자", "등나무 의자 설명 보기"));
  fireEvent.click(within(screen.getByRole("dialog", { name: "등나무 의자" })).getByRole("button", { name: "버리기" }));
  const ask = within(await screen.findByRole("alertdialog"));
  expect(ask.getByText("'등나무 의자'를 버리시겠습니까?")).toBeTruthy();
  await waitFor(() => expect(document.querySelector(".gift-info")).toBeNull()); // 카드는 닫히고(옅어진 뒤) 확인 창만
  fireEvent.click(ask.getByRole("button", { name: "버리기" }));
  await waitFor(() => expect(useNekoFurniture.getState().items.some((f) => f.id === "walk:a1")).toBe(false));
});
