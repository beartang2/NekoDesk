// @vitest-environment jsdom

import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, act, waitFor, within } from "@testing-library/react";

/** 선물함 선물 탭의 쪽 넘기기(사용자: 선물함도 페이징 넣어줘) — 한 쪽 = 격자 열 수 × 3줄, 이전·다음과 쪽 위치만 */
const invoke = vi.hoisted(() => vi.fn(async () => null));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ emit: vi.fn(async () => {}), listen: vi.fn(async () => () => {}) }));

import { NekoGiftPanel } from "./NekoGiftBox";
import { useNekoGifts, type NekoGift } from "./gifts";

const shape = { v: 1 as const, parts: [{ t: "circle" as const, x: 0, y: -8, r: 8, c: "red" as const }] };
/** n 개: g1(가장 오래됨) … gn(가장 새것). 화면은 최신순이라 gn 부터 */
const gifts = (n: number, from = 1): NekoGift[] => Array.from({ length: n }, (_, i) => ({ id: `g${from + i}`, at: "2026-12-01T00:00:00Z", title: `선물${from + i}`, body: "", shape }));
const titles = () => [...document.querySelectorAll(".neko-gifts__title")].map((e) => e.textContent);
const pager = () => document.querySelector(".pager");
const at = () => document.querySelector(".pager__at")?.textContent;
const btn = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;

let width = 568; // 격자 폭(css px): 기본 창 600 − 여백 32 → 5열
let resize: (() => void)[] = [];
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => width });
  globalThis.ResizeObserver = class { constructor(cb: () => void) { resize.push(cb); } observe() {} disconnect() {} } as unknown as typeof ResizeObserver;
  HTMLCanvasElement.prototype.getContext = (() => null) as never; // jsdom 엔 캔버스 그리기가 없다
});
beforeEach(() => { width = 568; resize = []; localStorage.clear(); useNekoGifts.setState({ gifts: [], loaded: true }); });
afterEach(cleanup);

describe("선물 탭 쪽 넘기기", () => {
  it("한 쪽 = 격자 열 수 × 3줄(기본 창 5열 = 15개), 최신순. 이전·다음과 '지금 / 전체'만 있고 끝에서는 그쪽 버튼이 꺼진다", () => {
    useNekoGifts.setState({ gifts: gifts(40) });
    render(<NekoGiftPanel />);
    expect(titles()).toEqual(Array.from({ length: 15 }, (_, i) => `선물${40 - i}`));
    expect(at()).toBe("1 / 3");
    expect(within(pager() as HTMLElement).getAllByRole("button")).toHaveLength(2);
    expect(btn("이전 쪽").disabled).toBe(true);
    fireEvent.click(btn("다음 쪽"));
    expect(titles()[0]).toBe("선물25");
    expect(at()).toBe("2 / 3");
    fireEvent.click(btn("다음 쪽"));
    expect(titles()).toEqual(Array.from({ length: 10 }, (_, i) => `선물${10 - i}`)); // 마지막 쪽은 남은 것만
    expect(btn("다음 쪽").disabled).toBe(true);
    fireEvent.click(btn("이전 쪽"));
    expect(at()).toBe("2 / 3");
  }, 20_000); // 첫 그리기가 부하가 클 때 5초를 넘는다

  it("쪽이 하나뿐이면 넘기기를 숨긴다(딱 한 쪽을 채워도)", () => {
    useNekoGifts.setState({ gifts: gifts(15) });
    render(<NekoGiftPanel />);
    expect(titles()).toHaveLength(15);
    expect(pager()).toBeNull();
    act(() => useNekoGifts.setState({ gifts: gifts(16) }));
    expect(pager()).not.toBeNull();
    expect(at()).toBe("1 / 2");
  });

  it("폰 폭(3열)이면 9개씩. 폭이 바뀌어 한 쪽 개수가 달라져도 보던 데가 그대로다", () => {
    width = 343; // 폰 375 − 여백 32
    useNekoGifts.setState({ gifts: gifts(40) });
    render(<NekoGiftPanel />);
    expect(titles()).toHaveLength(9);
    expect(at()).toBe("1 / 5");
    fireEvent.click(btn("다음 쪽"));
    fireEvent.click(btn("다음 쪽"));
    expect(titles()[0]).toBe("선물22"); // 19번째부터
    width = 568; // 넓어졌다: 5열 15개
    act(() => resize.forEach((f) => f()));
    expect(titles()).toHaveLength(15);
    expect(at()).toBe("2 / 3");
    expect(titles()).toContain("선물22"); // 보던 선물이 든 쪽
  });

  it("새 선물이 들어오면 첫 쪽으로 가서 맨 앞에 보인다", () => {
    useNekoGifts.setState({ gifts: gifts(40) });
    render(<NekoGiftPanel />);
    fireEvent.click(btn("다음 쪽"));
    expect(at()).toBe("2 / 3");
    act(() => useNekoGifts.setState({ gifts: [...gifts(40), ...gifts(1, 41)] }));
    expect(at()).toBe("1 / 3");
    expect(titles()[0]).toBe("선물41");
    // 자리만 바뀐 것(놓기·크기)은 쪽을 안 옮긴다
    fireEvent.click(btn("다음 쪽"));
    act(() => useNekoGifts.setState({ gifts: useNekoGifts.getState().gifts.map((g) => (g.id === "g5" ? { ...g, placed: { surface: "floor" as const, u: 0.5, at: "dock" as const } } : g)) }));
    expect(at()).toBe("2 / 3");
  });

  it("지워서 지금 쪽이 비면 마지막 쪽으로 당긴다(빈 쪽에 남지 않는다). 한 쪽으로 줄면 넘기기도 사라진다", () => {
    useNekoGifts.setState({ gifts: gifts(31) });
    render(<NekoGiftPanel />);
    fireEvent.click(btn("다음 쪽"));
    fireEvent.click(btn("다음 쪽"));
    expect(at()).toBe("3 / 3");
    expect(titles()).toEqual(["선물1"]);
    act(() => useNekoGifts.getState().remove("g1")); // 마지막 쪽의 하나를 버렸다
    expect(at()).toBe("2 / 2");
    expect(titles()).toHaveLength(15);
    act(() => useNekoGifts.setState({ gifts: gifts(10) }));
    expect(pager()).toBeNull();
    expect(titles()).toHaveLength(10);
  });

  it("쪽은 저장하지 않는다(다시 열면 첫 쪽). 탭을 오가도 그동안은 남는다", () => {
    useNekoGifts.setState({ gifts: gifts(40) });
    const first = render(<NekoGiftPanel />);
    fireEvent.click(btn("다음 쪽"));
    fireEvent.click(screen.getByText("가구"));
    expect(pager()).toBeNull(); // 가구 탭엔 넘기기가 없다
    fireEvent.click(screen.getByText("선물"));
    expect(at()).toBe("2 / 3");
    expect(Object.keys(localStorage).filter((k) => /page/i.test(k))).toEqual([]);
    first.unmount();
    localStorage.clear();
    render(<NekoGiftPanel />);
    expect(at()).toBe("1 / 3");
  });

  it("놓기·버리기 같은 칸 동작은 그대로다 — 둘째 쪽의 선물도", async () => {
    useNekoGifts.setState({ gifts: gifts(20) });
    render(<NekoGiftPanel />);
    fireEvent.click(btn("다음 쪽"));
    const cell = () => screen.getByText("선물3", { selector: ".neko-gifts__title" }).closest("li") as HTMLElement;
    fireEvent.click(within(cell()).getByRole("button", { name: "선물3 버리기" }));
    const ask = within(await screen.findByRole("alertdialog"));
    expect(ask.getByText(/선물3.*버리시겠습니까/)).toBeTruthy();
    fireEvent.click(ask.getByRole("button", { name: "버리기" }));
    await waitFor(() => expect(useNekoGifts.getState().gifts.some((g) => g.id === "g3")).toBe(false));
    expect(at()).toBe("2 / 2"); // 19개: 15 + 4
    fireEvent.click(within(screen.getByText("선물2", { selector: ".neko-gifts__title" }).closest("li") as HTMLElement).getByRole("button", { name: "놓기" }));
    expect(await screen.findByText("어디에 놓을까요?")).toBeTruthy();
  }, 20_000); // 확인 창 둘을 띄운다 — 다른 세션이 빌드 중이면 5초를 넘긴다
});

describe("크기 슬라이더 저장(사용자 2026-12-22: 바꾼 크기가 되돌아갔다)", () => {
  it("끄는 동안은 메모리만, 누름이 끝나면(pointerup) 한 번 저장 — 누름이 취소돼도(pointercancel) 그때 값으로 저장한다", () => {
    const placed = { ...gifts(1)[0], placed: { surface: "floor" as const, u: 0.5, at: "dock" as const } };
    useNekoGifts.setState({ gifts: [placed] });
    const spy = vi.spyOn(useNekoGifts.getState(), "resize");
    render(<NekoGiftPanel />);
    for (const end of ["pointerup", "pointercancel"]) {
      spy.mockClear();
      const slider = screen.getByRole("slider", { name: "선물1 크기" });
      fireEvent.pointerDown(slider);
      fireEvent.change(slider, { target: { value: end === "pointerup" ? "0.5" : "-0.5" } });
      expect(spy.mock.calls.every(([, , save]) => save === false)).toBe(true);
      act(() => { window.dispatchEvent(new Event(end)); });
      expect(spy.mock.calls.filter(([, , save]) => save === true)).toHaveLength(1);
    }
  });
});

describe("사진첩 탭(사용자 2026-12-23)", () => {
  it("폴라로이드(옛 것 포함 — id 가 photo-)는 사진첩 탭에만, 선물 탭에서는 빠진다. 사진첩에서도 놓기(걸기)는 그대로", () => {
    const photo = (id: string, title: string): NekoGift => ({ id, at: "2026-12-20T00:00:00Z", title, body: "", shape, frame: true });
    useNekoGifts.setState({ gifts: [...gifts(2), photo("photo-old1", "사진1"), photo("photo-new2", "사진2")] });
    render(<NekoGiftPanel />);
    expect(titles()).toEqual(["선물2", "선물1"]);
    fireEvent.click(screen.getByRole("radio", { name: "사진첩" }));
    expect(titles()).toEqual(["사진2", "사진1"]);
    expect(screen.getAllByRole("button", { name: "걸기" })).toHaveLength(2);
    expect(localStorage.getItem("nekodesk_giftbox_tab")).toBe("photos");
  });
});
