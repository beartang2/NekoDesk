// @vitest-environment jsdom

import { stillAll, stir } from "../engine/stir";
import { describe, it, expect, vi, afterEach, beforeAll, beforeEach } from "vitest";
import { render, fireEvent, cleanup, act } from "@testing-library/react";

/** 빈 방의 선물(RoomGifts): 엔진 없이도 끌어 옮기고, 우클릭·꾹 누르기로 '정리' 메뉴 자리를 알린다(폰은 방이 늘 이 그림) */
const h = vi.hoisted(() => ({
  place: vi.fn(),
  drag: null as { x: number; bottom: number; fly?: boolean } | null, // 마지막으로 그린 끄는·나는 물건

  gifts: [{ id: "g", title: "", body: "", at: "", size: "medium", shape: { v: 1, parts: [{ t: "circle", x: 0, y: -8, r: 8, c: "gray" }] }, placed: { at: "sidebar", surface: "floor", u: 0.5 } }],
}));
vi.mock("../gifts", () => ({
  useNekoGifts: Object.assign((sel: (s: unknown) => unknown) => sel({ gifts: h.gifts }), { getState: () => ({ place: h.place }) }),
  decorItems: (gs: typeof h.gifts, at: string) => gs.filter((g) => g.placed.at === at).map((g) => ({ ...g.placed, id: g.id, shape: g.shape, size: g.size, at, ...((g as { frame?: true }).frame ? { frame: true } : {}) })),
}));
vi.mock("../weather/WeatherWindow", () => ({ WeatherWindow: () => null }));
vi.mock("../engine/decor-draw", async (orig) => ({ ...(await orig<object>()), drawDecor: (_c: unknown, _i: unknown, o: { drag: typeof h.drag }) => { h.drag = o.drag; } })); // jsdom 엔 캔버스 그리기가 없다

import { RoomGifts } from "./NekoRoom";
import { decorM } from "../engine/decor-draw";
import { holdTops, useNekoFurniture } from "../furniture/furniture";
import { stageS } from "../engine/stage-scale";

/** 방 280×200 에서 물건 가운데 x 의 바닥 비율 자리 */
const uOf = (x: number) => { const m = decorM(stageS(280, 194, "sidebar")); return (x - m) / (280 - 2 * m); };

beforeAll(() => {
  // 방 280×200: 바닥 194, S 0.66(방 배율 0.82) → 가운데(u 0.5) 선물은 x 140, 바닥 194, 높이 약 64
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 280 });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => 200 });
  globalThis.ResizeObserver = class { cb: () => void; constructor(cb: () => void) { this.cb = cb; } observe() { this.cb(); } disconnect() {} } as unknown as typeof ResizeObserver;
  // jsdom 에 PointerEvent 가 없어 fireEvent 가 pointerId·pointerType 을 못 싣는다
  globalThis.PointerEvent = class extends MouseEvent {
    pointerId: number; pointerType: string;
    constructor(type: string, init: PointerEventInit = {}) { super(type, init); this.pointerId = init.pointerId ?? 1; this.pointerType = init.pointerType ?? "mouse"; }
  } as unknown as typeof PointerEvent;
});
afterEach(() => { cleanup(); h.place.mockClear(); vi.useRealTimers(); vi.restoreAllMocks(); });
/** 시계(performance.now): 끌다 멈춰 놓기·던지기는 놓기 전에 손이 멈춰 있던 시간으로 가른다 */
let clock = 0;
beforeEach(() => { clock = 1000; vi.spyOn(performance, "now").mockImplementation(() => clock); });

const ON = { clientX: 140, clientY: 160 };

describe("빈 방의 선물(RoomGifts)", () => {
  it("벽에 건 선물 캔버스 → 가구(children) → 나머지 선물 캔버스 순으로 겹친다(사용자: 가구 위에 액자가 걸리지 않게)", () => {
    const { container } = render(<RoomGifts isDark={false}><i data-mid="" /></RoomGifts>);
    expect([...container.children].map((e) => e.getAttribute("class") ?? e.tagName)).toEqual(["neko-room__gifts neko-room__gifts--wall", "I", "neko-room__gifts"]);
  });
  it("폰: 대화 목록 장이 닫혀 방이 안 보이면 움직이는 선물을 계속 그리지 않는다(rAF 없음). 열면 다시 돈다(폰 발열 2026-12-10). 건드리지 않은 것은 늘 가만히 있다", async () => {
    const still = h.gifts;
    h.gifts = [{ ...still[0], shape: { v: 1, parts: [{ t: "circle", x: 0, y: -8, r: 8, c: "gray", mv: "bob" } as never] } }];
    const root = document.documentElement, raf = vi.spyOn(window, "requestAnimationFrame").mockReturnValue(1);
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
    try {
      render(<RoomGifts isDark={false} />); expect(raf).not.toHaveBeenCalled(); cleanup(); // 안 건드렸다
      stir(h.gifts[0].id); root.classList.add("phone");
      render(<RoomGifts isDark={false} />);
      expect(raf).not.toHaveBeenCalled();
      await act(async () => { root.setAttribute("data-drawer", ""); await Promise.resolve(); });
      expect(raf).toHaveBeenCalledTimes(1);
      await act(async () => { root.removeAttribute("data-drawer"); await Promise.resolve(); });
      expect(window.cancelAnimationFrame).toHaveBeenCalled(); // 닫으면 끈다
      expect(raf).toHaveBeenCalledTimes(1);
      cleanup(); raf.mockClear();
      root.classList.remove("phone");
      render(<RoomGifts isDark={false} />);
      expect(raf).toHaveBeenCalledTimes(1);
    } finally { stillAll(); h.gifts = still; root.classList.remove("phone"); root.removeAttribute("data-drawer"); }
  });
  it("마우스로 끌어 놓으면 그 자리를 선물함에 적고, 움직이지 않고 떼면 그대로", () => {
    const cv = render(<RoomGifts isDark={false} />).container.querySelector("canvas:not(.neko-room__gifts--wall)")!;
    fireEvent.pointerDown(cv, { ...ON, button: 0, pointerId: 1, pointerType: "mouse" });
    expect(document.documentElement.dataset.holding).toBe("1"); // 잡은 동안 폰 가장자리 손짓을 막는다(lib/phone.ts)
    fireEvent.pointerMove(cv, { clientX: 60, clientY: 160, pointerId: 1, pointerType: "mouse" });
    clock += 200; // 옮기고 잠깐 멈췄다 놓는다(던지지 않는다)
    fireEvent.pointerUp(cv, { clientX: 60, clientY: 160, pointerId: 1, pointerType: "mouse" });
    expect(document.documentElement.dataset.holding).toBeUndefined();
    expect(h.place).toHaveBeenCalledTimes(1);
    expect(h.place.mock.calls[0][0]).toBe("g");
    expect(h.place.mock.calls[0][1]).toMatchObject({ surface: "floor" });
    expect(h.place.mock.calls[0][1].u).toBeLessThan(0.5);
    expect(h.place.mock.calls[0][1].rot).toBeUndefined(); // 집어 옮기면 똑바로(각도 없음 = 0)
    fireEvent.pointerDown(cv, { ...ON, button: 0, pointerId: 2, pointerType: "mouse" });
    fireEvent.pointerUp(cv, { ...ON, pointerId: 2, pointerType: "mouse" });
    expect(h.place).toHaveBeenCalledTimes(1);
  });

  it("터치로 꾹 누르면(0.5초) 끌기를 접고 '정리' 메뉴 자리를 알린다. 움직이면 그냥 끌기", () => {
    vi.useFakeTimers();
    const onMenu = vi.fn();
    const cv = render(<RoomGifts isDark={false} onMenu={onMenu} />).container.querySelector("canvas:not(.neko-room__gifts--wall)")!;
    fireEvent.pointerDown(cv, { ...ON, button: 0, pointerId: 3, pointerType: "touch" });
    act(() => { vi.advanceTimersByTime(520); });
    expect(onMenu).toHaveBeenCalledWith(expect.objectContaining({ id: "g" }));
    expect(document.documentElement.dataset.holding).toBeUndefined(); // 메뉴가 뜨면 잡기는 끝
    fireEvent.pointerUp(cv, { ...ON, pointerId: 3, pointerType: "touch" });
    expect(h.place).not.toHaveBeenCalled();

    onMenu.mockClear();
    fireEvent.pointerDown(cv, { ...ON, button: 0, pointerId: 4, pointerType: "touch" });
    fireEvent.pointerMove(cv, { clientX: 200, clientY: 160, pointerId: 4, pointerType: "touch" });
    act(() => { vi.advanceTimersByTime(600); }); clock += 600;
    fireEvent.pointerUp(cv, { clientX: 200, clientY: 160, pointerId: 4, pointerType: "touch" });
    expect(onMenu).not.toHaveBeenCalled();
    expect(h.place.mock.calls[0][1].u).toBeGreaterThan(0.5);
  });

  it("우클릭은 선물 위에서만 메뉴(기본 메뉴를 막는다), 빈 데선 아무것도 안 한다", () => {
    const onMenu = vi.fn();
    const cv = render(<RoomGifts isDark={false} onMenu={onMenu} />).container.querySelector("canvas:not(.neko-room__gifts--wall)")!;
    expect(fireEvent.contextMenu(cv, ON)).toBe(false); // preventDefault
    expect(onMenu).toHaveBeenCalledTimes(1);
    expect(fireEvent.contextMenu(cv, { clientX: 10, clientY: 20 })).toBe(true);
    fireEvent.pointerDown(cv, { clientX: 10, clientY: 20, button: 0, pointerId: 5, pointerType: "touch" });
    fireEvent.pointerUp(cv, { clientX: 10, clientY: 20, pointerId: 5, pointerType: "touch" });
    expect(onMenu).toHaveBeenCalledTimes(1);
    expect(h.place).not.toHaveBeenCalled();
  });

  it("액자 아닌 물건을 벽 쪽으로 끌어 놓으면 떨어져 바닥에 놓인다(0.1.24)", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame", "performance"] });
    const cv = render(<RoomGifts isDark={false} />).container.querySelector("canvas:not(.neko-room__gifts--wall)")!;
    fireEvent.pointerDown(cv, { ...ON, button: 0, pointerId: 6, pointerType: "mouse" });
    fireEvent.pointerMove(cv, { clientX: 150, clientY: 110, pointerId: 6, pointerType: "mouse" });
    fireEvent.pointerMove(cv, { clientX: 160, clientY: 60, pointerId: 6, pointerType: "mouse" });
    fireEvent.pointerUp(cv, { clientX: 160, clientY: 60, pointerId: 6, pointerType: "mouse" });
    expect(h.place).not.toHaveBeenCalled(); // 떨어지는 중
    act(() => { vi.advanceTimersByTime(8000); });
    expect(h.place).toHaveBeenCalledTimes(1);
    expect(h.place.mock.calls[0][1]).toMatchObject({ surface: "floor" });
  });

  it("휙 던지면 날아가 떨어져 굴러가다 선 자리를 적는다(던지기, 사용자). 놓은 자리보다 멀리 간다", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame", "performance"] });
    const cv = render(<RoomGifts isDark={false} />).container.querySelector("canvas:not(.neko-room__gifts--wall)")!;
    fireEvent.pointerDown(cv, { ...ON, button: 0, pointerId: 7, pointerType: "mouse" });
    // 가볍게 위로 던진다(40ms 마다 오른쪽 4, 위 10·30) — 세게 던지면 좁은 방 벽에 튕겨 돌아온다
    vi.advanceTimersByTime(40);
    fireEvent.pointerMove(cv, { clientX: 144, clientY: 150, pointerId: 7, pointerType: "mouse" });
    vi.advanceTimersByTime(40);
    fireEvent.pointerMove(cv, { clientX: 148, clientY: 120, pointerId: 7, pointerType: "mouse" });
    fireEvent.pointerUp(cv, { clientX: 148, clientY: 120, pointerId: 7, pointerType: "mouse" });
    expect(h.place).not.toHaveBeenCalled(); // 날아가는 중
    act(() => { vi.advanceTimersByTime(8000); });
    expect(h.place).toHaveBeenCalledTimes(1);
    expect(h.place.mock.calls[0][1]).toMatchObject({ surface: "floor" });
    expect(h.place.mock.calls[0][1].u).toBeGreaterThan(uOf(148) + 0.1); // 놓은 자리(148)보다 오른쪽으로 굴러갔다
    expect(Math.abs(h.place.mock.calls[0][1].rot)).toBeGreaterThan(0.3); // 굴러간 만큼 돈 각도도 적는다(−π~π 로 접은 값)
  });

  const fling = (cv: Element) => {
    fireEvent.pointerDown(cv, { ...ON, button: 0, pointerId: 7, pointerType: "mouse" });
    // 가볍게 위로 던진다(40ms 마다 오른쪽 4, 위 10·30) — 세게 던지면 좁은 방 벽에 튕겨 돌아온다
    vi.advanceTimersByTime(40);
    fireEvent.pointerMove(cv, { clientX: 144, clientY: 150, pointerId: 7, pointerType: "mouse" });
    vi.advanceTimersByTime(40);
    fireEvent.pointerMove(cv, { clientX: 148, clientY: 120, pointerId: 7, pointerType: "mouse" });
    fireEvent.pointerUp(cv, { clientX: 148, clientY: 120, pointerId: 7, pointerType: "mouse" });
  };
  it("구르는 중에 잡으면 굴림을 멈추고 그 자리를 저장한다. 끌기는 지금 그린 자리에서 이어 가고 굴림이 끼어들지 않는다(사용자: 버벅임·원래대로 돌아옴)", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame", "performance"] });
    const cv = render(<RoomGifts isDark={false} />).container.querySelector("canvas:not(.neko-room__gifts--wall)")!;
    fling(cv);
    act(() => { vi.advanceTimersByTime(700); });
    const at = h.drag!;
    expect(at.fly).toBe(true);
    expect(h.place).not.toHaveBeenCalled();
    fireEvent.pointerDown(cv, { clientX: at.x, clientY: at.bottom - 4, button: 0, pointerId: 8, pointerType: "mouse" });
    expect(h.place).toHaveBeenCalledTimes(1); // 잡은 자리(지금 굴러간 자리)를 저장
    expect(h.place.mock.calls[0][1]).toMatchObject({ surface: "floor" });
    expect(h.place.mock.calls[0][1].u).toBeCloseTo(uOf(at.x), 6);
    expect(Math.abs(h.place.mock.calls[0][1].u - 0.5)).toBeGreaterThan(0.1); // 던지기 전 자리가 아니다
    act(() => { vi.advanceTimersByTime(3000); }); // 굴림이 남아 있으면 여기서 자리를 바꾸고 한 번 더 저장한다
    expect(h.place).toHaveBeenCalledTimes(1);
    expect(h.drag).toMatchObject({ x: at.x, bottom: at.bottom });
    expect(h.drag!.fly).toBeFalsy(); // 든 모양
    fireEvent.pointerUp(cv, { clientX: at.x, clientY: at.bottom - 4, pointerId: 8, pointerType: "mouse" });
  });

  it("기운 물건은 집으면 똑바로: 누르고 떼기만 해도 각도 없는 자리로 저장한다. 똑바른 것·누운 액자는 그대로(저장 없음)", () => {
    const g0 = h.gifts[0], cv = () => render(<RoomGifts isDark={false} />).container.querySelector("canvas:not(.neko-room__gifts--wall)")!;
    const tap = (c: Element, id: number) => { fireEvent.pointerDown(c, { ...ON, button: 0, pointerId: id, pointerType: "mouse" }); fireEvent.pointerUp(c, { ...ON, pointerId: id, pointerType: "mouse" }); };
    try {
      h.gifts[0] = { ...g0, placed: { ...g0.placed, rot: 1.2 } as typeof g0.placed };
      tap(cv(), 11);
      expect(h.place).toHaveBeenCalledTimes(1);
      expect(h.place.mock.calls[0][1]).toEqual({ surface: "floor", u: 0.5 });
      cleanup(); h.place.mockClear();
      h.gifts[0] = { ...g0, frame: true, placed: { ...g0.placed, rot: -1.57 } } as typeof g0;
      tap(cv(), 12);
      expect(h.place).not.toHaveBeenCalled();
    } finally { h.gifts[0] = g0; }
  });

  it("탁자 위 물건은 보이는 자리(상판 위)에서 잡히고, 아래 바닥을 누르면 안 잡힌다(사용자: 탁자 위 물건을 집으면 바닥 위치로 잡힘)", () => {
    const g0 = [...h.gifts], f0 = useNekoFurniture.getState().items;
    try {
      useNekoFurniture.setState({ items: [{ id: "base:table", kind: "table", place: { at: "sidebar", slot: 0 } }] });
      const S = stageS(280, 194, "sidebar"), top = holdTops(useNekoFurniture.getState().items, "sidebar", 280, 194, S)[0], cx = (top.x0 + top.x1) / 2;
      h.gifts.splice(0, h.gifts.length, { ...g0[0], id: "t", placed: { at: "sidebar", surface: "furniture", u: uOf(cx), fid: "base:table", i: 0, fu: 0.5 } as typeof g0[0]["placed"] });
      const cv = render(<RoomGifts isDark={false} />).container.querySelector("canvas:not(.neko-room__gifts--wall)")!;
      fireEvent.pointerDown(cv, { clientX: cx, clientY: 190, button: 0, pointerId: 21, pointerType: "mouse" }); // 아래 바닥
      expect(document.documentElement.dataset.holding).toBeUndefined();
      fireEvent.pointerDown(cv, { clientX: cx, clientY: top.y - 8, button: 0, pointerId: 22, pointerType: "mouse" }); // 상판 위 그림
      expect(document.documentElement.dataset.holding).toBe("1");
      expect(h.drag).toMatchObject({ bottom: top.y });
      fireEvent.pointerUp(cv, { clientX: cx, clientY: top.y - 8, pointerId: 22, pointerType: "mouse" });
    } finally { h.gifts.splice(0, h.gifts.length, ...g0); useNekoFurniture.setState({ items: f0 }); }
  });

  it("구르는 중에 방이 닫혀도(사라짐) 그 자리를 저장한다", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame", "performance"] });
    const r = render(<RoomGifts isDark={false} />);
    fling(r.container.querySelector("canvas:not(.neko-room__gifts--wall)")!);
    act(() => { vi.advanceTimersByTime(700); });
    expect(h.place).not.toHaveBeenCalled();
    const at = h.drag!;
    r.unmount();
    expect(h.place).toHaveBeenCalledTimes(1);
    expect(h.place.mock.calls[0][1].u).toBeCloseTo(uOf(at.x), 6);
  });
  describe("벽에 걸기(사용자: 들고 벽의 한 자리에서 잠깐 가만히 있으면 링이 차고 걸린다 — 액자와 다른 물건을 나누지 않는다)", () => {
    /** 가짜 시계: 타이머와 performance.now 를 같이 돌린다(걸기 링은 틈틈이 보는 타이머가 센다) */
    const run = (ms: number) => act(() => { for (let t = 0; t < ms; t += 20) { clock += 20; vi.advanceTimersByTime(20); } });
    const canvas = (onMenu?: () => void) => render(<RoomGifts isDark={false} onMenu={onMenu} />).container.querySelector("canvas:not(.neko-room__gifts--wall)")!;
    const HIGH = { clientX: 160, clientY: 60 }; // 벽 높이

    it("끌어서 벽 높이에 가만히 있으면 0.8초 뒤 그 자리에 건다(place 의 hang) — 링이 차오르는 게 그려지고, 손을 뗄 때 또 옮기지 않는다", () => {
      vi.useFakeTimers();
      const cv = canvas();
      fireEvent.pointerDown(cv, { ...ON, button: 0, pointerId: 1, pointerType: "mouse" });
      fireEvent.pointerMove(cv, { ...HIGH, pointerId: 1, pointerType: "mouse" });
      run(500);
      expect(h.place).not.toHaveBeenCalled();
      expect((h.drag as { ring?: number }).ring).toBeGreaterThan(0.3); // 차는 중
      expect((h.drag as { ring?: number }).ring).toBeLessThan(1);
      run(400);
      expect(h.place).toHaveBeenCalledTimes(1);
      expect(h.place.mock.calls[0][1]).toMatchObject({ surface: "wall" });
      expect(h.place.mock.calls[0][4]).toBe(true);
      expect(document.documentElement.dataset.holding).toBeUndefined(); // 걸리면 잡기는 끝
      fireEvent.pointerUp(cv, { ...HIGH, pointerId: 1, pointerType: "mouse" });
      run(1000);
      expect(h.place).toHaveBeenCalledTimes(1);
    });

    it("움직이는 동안은 안 걸린다: 8px 넘게 움직이면 링이 처음부터 다시 찬다. 차기 전에 놓으면 떨어져 바닥에 놓인다", () => {
      vi.useFakeTimers();
      const cv = canvas();
      fireEvent.pointerDown(cv, { ...ON, button: 0, pointerId: 1, pointerType: "mouse" });
      for (let k = 0; k < 6; k++) { fireEvent.pointerMove(cv, { clientX: 100 + k * 12, clientY: 60, pointerId: 1, pointerType: "mouse" }); run(500); } // 3초를 들고 있어도
      expect(h.place).not.toHaveBeenCalled();
      fireEvent.pointerMove(cv, { clientX: 200, clientY: 60, pointerId: 1, pointerType: "mouse" });
      run(300);
      fireEvent.pointerUp(cv, { clientX: 200, clientY: 60, pointerId: 1, pointerType: "mouse" });
      run(8000);
      expect(h.place).toHaveBeenCalledTimes(1);
      expect(h.place.mock.calls[0][1]).toMatchObject({ surface: "floor" });
      expect(h.place.mock.calls[0][4]).toBeUndefined();
    });

    it("바닥 가까이에서는 가만히 있어도 링이 없다(벽 영역이 아니다)", () => {
      vi.useFakeTimers();
      const cv = canvas();
      fireEvent.pointerDown(cv, { ...ON, button: 0, pointerId: 1, pointerType: "mouse" });
      fireEvent.pointerMove(cv, { clientX: 60, clientY: 160, pointerId: 1, pointerType: "mouse" });
      run(2000);
      expect(h.place).not.toHaveBeenCalled();
      expect((h.drag as { ring?: number }).ring ?? 0).toBe(0);
    });

    it("터치: 안 움직이고 누르고 있으면 메뉴만(링 없음), 끌기 시작한 뒤 벽에서 가만히 있으면 걸기만(메뉴 없음)", () => {
      vi.useFakeTimers();
      h.gifts = [{ ...h.gifts[0], placed: { at: "sidebar", surface: "wall", u: 0.5, v: 0.6 } as never }];
      const onMenu = vi.fn();
      const cv = canvas(onMenu);
      const AT = { clientX: 140, clientY: 70 }; // 걸린 물건 위
      fireEvent.pointerDown(cv, { ...AT, button: 0, pointerId: 1, pointerType: "touch" });
      fireEvent.pointerMove(cv, { clientX: 142, clientY: 71, pointerId: 1, pointerType: "touch" }); // 손가락 떨림(8px 안)
      run(1500);
      expect(onMenu).toHaveBeenCalledTimes(1);
      expect(h.place).not.toHaveBeenCalled();
      fireEvent.pointerUp(cv, { ...AT, pointerId: 1, pointerType: "touch" });
      onMenu.mockClear();
      fireEvent.pointerDown(cv, { ...AT, button: 0, pointerId: 2, pointerType: "touch" });
      fireEvent.pointerMove(cv, { clientX: 100, clientY: 60, pointerId: 2, pointerType: "touch" });
      run(1000);
      expect(onMenu).not.toHaveBeenCalled();
      expect(h.place).toHaveBeenCalledTimes(1);
      expect(h.place.mock.calls[0][1]).toMatchObject({ surface: "wall" });
      expect(h.place.mock.calls[0][1].u).toBeLessThan(0.5);
      h.gifts = [{ ...h.gifts[0], placed: { at: "sidebar", surface: "floor", u: 0.5 } }];
    });

    it("걸린 것을 누르고 떼기만 하면 그대로. 잡아 옮긴 뒤 링 없이 놓으면 떨어진다(잡으면 벽에서 떨어져 든 것)", () => {
      vi.useFakeTimers();
      h.gifts = [{ ...h.gifts[0], placed: { at: "sidebar", surface: "wall", u: 0.5, v: 0.6 } as never }];
      const cv = canvas(), AT = { clientX: 140, clientY: 70 };
      fireEvent.pointerDown(cv, { ...AT, button: 0, pointerId: 1, pointerType: "mouse" });
      run(100);
      fireEvent.pointerUp(cv, { ...AT, pointerId: 1, pointerType: "mouse" });
      run(3000);
      expect(h.place).not.toHaveBeenCalled();
      fireEvent.pointerDown(cv, { ...AT, button: 0, pointerId: 2, pointerType: "mouse" });
      fireEvent.pointerMove(cv, { clientX: 190, clientY: 70, pointerId: 2, pointerType: "mouse" });
      run(300);
      fireEvent.pointerUp(cv, { clientX: 190, clientY: 70, pointerId: 2, pointerType: "mouse" });
      run(8000);
      expect(h.place).toHaveBeenCalledTimes(1);
      expect(h.place.mock.calls[0][1]).toMatchObject({ surface: "floor" });
      h.gifts = [{ ...h.gifts[0], placed: { at: "sidebar", surface: "floor", u: 0.5 } }];
    });

    it("액자도 같다: 바닥에 놓을 수 있고(벽 맨 아래로 올리지 않는다), 던지면 날아가 떨어진 자리에 놓인다(안 구른다), 들고 가만히 있으면 걸린다", () => {
      vi.useFakeTimers();
      const plain = h.gifts;
      h.gifts = [{ ...h.gifts[0], frame: true } as never];
      const cv = canvas();
      fireEvent.pointerDown(cv, { ...ON, button: 0, pointerId: 1, pointerType: "mouse" });
      fireEvent.pointerMove(cv, { clientX: 60, clientY: 160, pointerId: 1, pointerType: "mouse" });
      run(300);
      fireEvent.pointerUp(cv, { clientX: 60, clientY: 160, pointerId: 1, pointerType: "mouse" });
      expect(h.place.mock.calls[0][1]).toMatchObject({ surface: "floor" }); // 바닥에
      h.place.mockClear();
      fireEvent.pointerDown(cv, { ...ON, button: 0, pointerId: 2, pointerType: "mouse" });
      for (let k = 1; k <= 5; k++) { clock += 16; fireEvent.pointerMove(cv, { clientX: 140 + k * 20, clientY: 160 - k * 16, pointerId: 2, pointerType: "mouse" }); }
      fireEvent.pointerUp(cv, { clientX: 240, clientY: 80, pointerId: 2, pointerType: "mouse" }); // 휙
      run(8000);
      expect(h.place).toHaveBeenCalledTimes(1);
      expect(h.place.mock.calls[0][1]).toMatchObject({ surface: "floor" });
      expect(h.place.mock.calls[0][1].rot ?? 0).toBe(0); // 안 굴렀다
      h.place.mockClear();
      fireEvent.pointerDown(cv, { ...ON, button: 0, pointerId: 3, pointerType: "mouse" });
      fireEvent.pointerMove(cv, { ...HIGH, pointerId: 3, pointerType: "mouse" });
      run(1000);
      expect(h.place.mock.calls[0][1]).toMatchObject({ surface: "wall" });
      expect(h.place.mock.calls[0][4]).toBe(true);
      h.gifts = plain;
    });
  });
});
