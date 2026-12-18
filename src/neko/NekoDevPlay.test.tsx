// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

/**
 * 개발자 칸의 애니메이션 바로 보기(사용자 결정 2026-12-16). 목록은 엔진 것을 읽는다 — 새 놀이·탈것·착지가 생기면 버튼이 저절로 생긴다.
 * 엔진 대역에는 새 놀이(newplay)·새 탈것(rocket, 마당 전용 yarnline)을 더해 본다
 */
const h = vi.hoisted(() => ({
  handlers: {} as Record<string, (r: unknown) => void>,
  ctrl: { on: vi.fn((ev: string, fn: (r: unknown) => void) => { h.handlers[ev] = fn; return () => {}; }), devFly: vi.fn(), devDrop: vi.fn(), devFlyBlock: vi.fn((_r: string, _w: string): string | null => null), setMusicOut: vi.fn(), snap: vi.fn(), towerOk: false, decorCount: 0, furniture: [] as { kind: string }[] },
  lands: true,
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));
vi.mock("./nekoHost", () => ({ useNekoController: () => h.ctrl }));
const replay = vi.hoisted(() => vi.fn());
vi.mock("./xmasPlay", () => ({ replayArrival: replay }));
vi.mock("./director/needs", async (orig) => {
  const m = await orig<typeof import("./director/needs")>();
  return { ...m, SOLO_KEYS: [...m.SOLO_KEYS, "newplay"] };
});
vi.mock("./engine/fly-rig", async (orig) => {
  const m = await orig<typeof import("./engine/fly-rig")>();
  const rides = { ...m.RIDES, rocket: { up: true, back: true }, yarnline: { up: true, yard: true } };
  return { ...m, RIDES: rides, get LANDS() { return h.lands ? ["soft", "roll", "tada", "bump", "hero"] : undefined; } };
});

import { NekoDevPlay } from "./NekoDevPlay";
import { useNekoApp } from "./director/stores";
import { useDevTools } from "./devTools";
import { useNekoStore } from "./nekoStore";
import { getSeason, setSeason } from "./xmasDay";
import { getXmasDev, setXmasDev } from "./xmasClock";

const open = () => document.querySelectorAll("details").forEach((d) => d.setAttribute("open", ""));
const btn = (row: string, name: string) => {
  const r = [...document.querySelectorAll("div")].find((d) => d.firstElementChild?.textContent === row && d.querySelector("button"))!;
  return [...r.querySelectorAll("button")].find((b) => b.textContent === name)! as HTMLButtonElement;
};

beforeEach(() => {
  h.ctrl.devFly.mockClear();
  h.ctrl.devDrop.mockClear();
  h.ctrl.devFlyBlock.mockImplementation(() => null);
  h.ctrl.setMusicOut.mockClear();
  h.ctrl.towerOk = false;
  h.lands = true;
  useDevTools.setState({ fakeWeather: null, fakeMusic: null });
  useNekoApp.setState({ chosen: null, outside: { at: -Infinity, activity: null, music: false, musicOut: "speaker" } });
  setXmasDev(null);
  setSeason({ hat: false, tree: false, box: false, year: 0 });
});
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

describe("애니메이션 바로 보기", () => {
  it("놀이 버튼은 바로 설정 창을 닫고, 날기 버튼은 엔진이 날았다고 알려야(devFlyResult) 닫는다. 못 한다고 하면 까닭을 한 줄 보이고 안 닫는다. 착지·날씨·음악은 안 닫는다", () => {
    const close = vi.fn();
    render(<NekoDevPlay onClose={close} />);
    open();
    fireEvent.click(screen.getByRole("button", { name: "세수" }));
    expect(close).toHaveBeenCalledTimes(1);
    fireEvent.click(btn("낙하산", "내려오기"));
    expect(close).toHaveBeenCalledTimes(1); // 엔진의 답을 기다린다(마당은 다른 창)
    act(() => h.handlers.devFlyResult({ ride: "chute", why: "down", block: null }));
    expect(close).toHaveBeenCalledTimes(2);
    act(() => h.handlers.devFlyResult({ ride: "swing", why: "up", block: "걸 창 없음" }));
    expect(close).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("status").textContent).toBe("털실 줄 타기: 걸 창 없음");
    fireEvent.click(btn("날개", "내려오기")); // 다음 누름에서 지운다
    expect(screen.queryByRole("status")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "데굴데굴" }));
    fireEvent.click(screen.getByRole("button", { name: "눈" }));
    fireEvent.click(screen.getByRole("button", { name: "연결 해제" })); // 음악 흉내도 설정 창을 안 닫는다
    expect(close).toHaveBeenCalledTimes(2);
  });

  it("놀이 목록은 엔진의 혼자 놀기를 따라가고(새 놀이도), 누르면 네코가 고른 활동으로 한다", () => {
    render(<NekoDevPlay />);
    open();
    expect(screen.getByRole("button", { name: "newplay" })).toBeTruthy(); // 이름이 없는 새 놀이는 키 그대로
    fireEvent.click(screen.getByRole("button", { name: "세수" }));
    expect(useNekoApp.getState().chosen?.kind).toBe("groom");
  });

  it("날씨 놀이는 그 날씨여야 누를 수 있고, 날씨 흉내를 넣으면 눌린다. '실제'로 끈다", () => {
    render(<NekoDevPlay />);
    open();
    expect(screen.getByRole("button", { name: "눈송이 잡기" }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "눈" }));
    expect(useDevTools.getState().fakeWeather).toBe("snow");
    expect(screen.getByRole("button", { name: "눈송이 잡기" }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("button", { name: "빗방울 톡톡" }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "실제" }));
    expect(useDevTools.getState().fakeWeather).toBeNull();
  });

  it("날기: 탈것은 RIDES 를 따라가고(새 탈것도) 그 탈것이 하는 상황만. 고른 착지와 함께 devFly", () => {
    render(<NekoDevPlay />);
    open();
    expect(btn("rocket", "돌아오기")).toBeTruthy();
    expect(btn("낙하산", "내려오기")).toBeTruthy();
    expect([...document.querySelectorAll("div")].find((d) => d.firstElementChild?.textContent === "낙하산")!.querySelectorAll("button")).toHaveLength(1);
    fireEvent.click(btn("날개", "내려오기"));
    expect(h.ctrl.devFly).toHaveBeenLastCalledWith("wings", "down", null);
    fireEvent.click(btn("착지", "히어로"));
    fireEvent.click(btn("rocket", "돌아오기"));
    expect(h.ctrl.devFly).toHaveBeenLastCalledWith("rocket", "back", "hero");
  });

  it("오르기는 오를 창이 있어야(towerOk), 마당 전용 탈것은 마당에서만 누를 수 있다", () => {
    useNekoStore.setState({ stage: { ...useNekoStore.getState().stage, placement: "sidebar" } });
    render(<NekoDevPlay />);
    open();
    expect(btn("날개", "오르기").disabled).toBe(true);
    cleanup();
    h.ctrl.towerOk = true;
    render(<NekoDevPlay />);
    open();
    expect(btn("날개", "오르기").disabled).toBe(false);
    expect(btn("yarnline", "오르기").disabled).toBe(true);
    cleanup();
    useNekoStore.setState({ stage: { ...useNekoStore.getState().stage, placement: "screen" } });
    render(<NekoDevPlay />);
    open();
    expect(btn("yarnline", "오르기").disabled).toBe(false);
  });

  it("엔진이 지금 못 탄다고 하면(can — 걸 창 없음 등) 흐리고 까닭을 툴팁에. 마당 대리처럼 모르면(undefined) 누를 수 있다", () => {
    h.ctrl.devFlyBlock.mockImplementation((r, w) => (r === "rocket" && w === "back" ? "걸 창 없음" : null));
    render(<NekoDevPlay />);
    open();
    expect(btn("rocket", "돌아오기").disabled).toBe(true);
    expect(btn("rocket", "돌아오기").title).toBe("걸 창 없음");
    expect(btn("날개", "돌아오기").disabled).toBe(false);
    cleanup();
    h.ctrl.devFlyBlock.mockImplementation(() => undefined as never);
    render(<NekoDevPlay />);
    open();
    expect(btn("rocket", "돌아오기").disabled).toBe(false);
  });

  it("놓인 뒤: 잡았다 놓기(가볍게·높이·자주) 버튼이 devDrop 을 부르고 설정 창을 닫는다(네코가 보이게)", () => {
    const close = vi.fn();
    render(<NekoDevPlay onClose={close} />);
    open();
    for (const [name, kind] of [["가볍게", "light"], ["높이", "high"], ["자주", "often"]] as const) {
      fireEvent.click(btn("잡았다 놓기", name));
      expect(h.ctrl.devDrop).toHaveBeenLastCalledWith(kind);
    }
    expect(close).toHaveBeenCalledTimes(3);
  });

  it("착지 목록이 아직 없으면 그 줄은 안 그린다", () => {
    h.lands = false;
    render(<NekoDevPlay />);
    open();
    expect(screen.queryByText("착지")).toBeNull();
  });

  it("사진: '지금 찍기'는 지금 엔진에 찍기를 넘긴다(바로 선물함에 — neko/nekoPhotos)", () => {
    render(<NekoDevPlay />);
    open();
    fireEvent.click(screen.getByRole("button", { name: "지금 찍기" }));
    expect(h.ctrl.snap).toHaveBeenLastCalledWith("지금 찍기");
  });

  it("음악 흉내: 이어폰 연결·해제와 노래 시작·끝을 기기 없이(감독이 읽는 outside 를 바꾼다 — 실제와 같은 길). 설정 창은 안 닫고 '실제 기기'로 끈다(사용자 지시 2026-12-17)", () => {
    const close = vi.fn();
    render(<NekoDevPlay onClose={close} />);
    open();
    const out = () => useNekoApp.getState().outside, press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
    press("이어폰 연결");
    expect(out()).toMatchObject({ musicOut: "earbuds", music: false }); // 노래는 안 나와도 연결
    expect(useDevTools.getState().fakeMusic).toEqual({ out: "earbuds", playing: false });
    press("노래 시작");
    expect(out()).toMatchObject({ musicOut: "earbuds", music: true });
    press("노래 끝");
    expect(out()).toMatchObject({ musicOut: "earbuds", music: false });
    press("연결 해제");
    expect(out()).toMatchObject({ musicOut: "speaker", music: false });
    expect(screen.getByRole("button", { name: "연결 해제" }).getAttribute("aria-pressed")).toBe("true");
    expect(close).not.toHaveBeenCalled();
    press("실제 기기");
    expect(useDevTools.getState().fakeMusic).toBeNull();
  });

  it("배포 빌드(DEV 아님)에서는 아무것도 안 그린다", () => {
    vi.stubEnv("DEV", false);
    const { container } = render(<NekoDevPlay />);
    expect(container.innerHTML).toBe("");
  });
});

describe("크리스마스 바로 보기", () => {
  it("날짜와 상관없이 모자·트리 / 상자를 보고(눌러 설정을 닫는다), '날짜대로'로 돌아온다", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-17T03:00:00Z"));
    const close = vi.fn();
    render(<NekoDevPlay onClose={close} />);
    open();
    fireEvent.click(btn("크리스마스", "모자·트리"));
    expect(getXmasDev()).toBe("tree");
    expect(getSeason()).toMatchObject({ hat: true, tree: true, box: false });
    fireEvent.click(btn("크리스마스", "상자"));
    expect(getSeason()).toMatchObject({ box: true });
    expect(btn("크리스마스", "상자").getAttribute("aria-pressed")).toBe("true");
    expect(close).toHaveBeenCalledTimes(2);
    fireEvent.click(btn("크리스마스", "날짜대로"));
    expect(getXmasDev()).toBeNull();
    expect(getSeason()).toMatchObject({ hat: false, tree: false, box: false }); // 12/17 은 때가 아니다
    expect(close).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it("'생기는 연출'은 크리스마스 기간(모자·트리나 상자를 본 뒤)에만 눌리고, 눌러 처음부터 다시 보고 설정을 닫는다", async () => {
    const close = vi.fn();
    render(<NekoDevPlay onClose={close} />);
    open();
    expect(btn("크리스마스", "생기는 연출").disabled).toBe(true); // 12/17 은 때가 아니다
    fireEvent.click(btn("크리스마스", "모자·트리"));
    expect(btn("크리스마스", "생기는 연출").disabled).toBe(false);
    fireEvent.click(btn("크리스마스", "생기는 연출"));
    await vi.waitFor(() => expect(replay).toHaveBeenCalledTimes(1));
    expect(close).toHaveBeenCalledTimes(2); // 모자·트리 + 생기는 연출
  });
});

