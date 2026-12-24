// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

/** 산책 기록 페이지(docs/neko-menu.md §5): 한 쪽 = 산책 한 번, 여는 길(openWalkLog), 새 기록 표시 */
const h = vi.hoisted(() => {
  vi.stubEnv("TZ", "UTC"); // 기대값이 UTC 기준이다 — 돌리는 기기의 시간대를 타지 않게
  return { rows: [] as string[], invoked: [] as { cmd: string; args?: Record<string, unknown> }[] };
});
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
    h.invoked.push({ cmd, args });
    if (cmd === "walk_log_list") return h.rows;
    return null;
  }),
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}), emit: vi.fn(async () => {}), emitTo: vi.fn(async () => {}) }));
vi.mock("../../components/WalkMap", () => ({ WalkMap: ({ walk }: { walk: { home: unknown; done?: boolean; path: unknown[]; pin?: { name: string } } }) => <div data-testid="map" data-done={String(!!walk.done)} data-home={JSON.stringify(walk.home)} data-pin={walk.pin?.name ?? ""} /> }));
const platform = vi.hoisted(() => ({ IS_PHONE: false }));
vi.mock("../../lib/platform", () => platform);

import { WalkLogPage } from "./WalkLogPage";
import { openWalkLog, useWalkLogPage, useWalkUnread } from "./walkLogOpen";
import { useNekoGifts } from "../gifts";
import { usePhonePanel } from "../panel";
import type { WalkRecord } from "./walkLog";

const T0 = Date.UTC(2026, 11, 1, 6, 10);
const rec = (n: number, over: Partial<WalkRecord> = {}): WalkRecord => ({
  id: String(T0 + n * 86_400_000), start: T0 + n * 86_400_000, end: T0 + n * 86_400_000 + 30 * 60_000,
  home: { lat: 37.5, lon: 127 }, onMap: true, places: [{ name: `곳${n}`, lat: 37.501, lon: 127.001 }, { name: "서점", lat: 37.502, lon: 127.002 }] as never,
  path: [[0, 0, T0], [10, 10, T0 + 1000]], note: `일지 ${n}\n둘째 줄`, learned: [`알게 된 것 ${n}`], sources: [{ title: "", url: "https://src.example/a" }], gift: null, ...over,
});
const put = (...list: WalkRecord[]) => { h.rows = list.map((r) => JSON.stringify(r)); };
const text = () => document.querySelector(".walk-log")?.textContent ?? "";
const at = () => document.querySelector(".pager__at")?.textContent;

beforeEach(() => {
  h.rows = []; h.invoked.length = 0; platform.IS_PHONE = false; localStorage.clear();
  useWalkLogPage.setState({ ask: null, seen: 0 });
  usePhonePanel.setState({ kind: null });
  useNekoGifts.setState({ gifts: [], loaded: true });
  HTMLCanvasElement.prototype.getContext = (() => null) as never;
});
afterEach(cleanup);

describe("산책 기록 페이지", () => {
  it("가장 최근 산책이 먼저 보인다: 날짜·지도(그 산책의 집, 다녀온 산책)·일지·다녀온 곳·알아온 것·출처. 내부 값은 없다", async () => {
    put(rec(0), rec(2, { pin: { name: "꽃집", lat: 37.5, lon: 127 } as never }), rec(1));
    render(<WalkLogPage isDark />);
    await waitFor(() => expect(text()).toContain("일지 2"));
    expect(at()).toBe("1 / 3");
    expect(document.querySelector(".walk-log__when")!.textContent).toMatch(/^12월 3일 (오전|AM) 6:10 · 30분$/); // 시험 환경은 오전을 AM 으로 적기도 한다
    const map = screen.getByTestId("map");
    expect(map.dataset.done).toBe("true");
    expect(map.dataset.home).toBe(JSON.stringify({ lat: 37.5, lon: 127 }));
    expect(map.dataset.pin).toBe("꽃집");
    expect([...document.querySelectorAll(".walk-log__places li")].map((e) => e.textContent)).toEqual(["곳2", "서점"]);
    expect([...document.querySelectorAll(".walk-log__learned li")].map((e) => e.textContent)).toEqual(["알게 된 것 2"]);
    expect(screen.getByRole("link", { name: "src.example" })).toBeTruthy(); // 출처 이름이 비면 호스트
    expect([...document.querySelectorAll(".walk-log__label")].map((e) => e.textContent)).toEqual(["다녀온 곳", "알아온 것"]); // 선물 없으면 그 칸도 없다
    expect(text()).not.toMatch(/37\.5|127|offer|prompt/);
  });

  it("쪽 넘기기: 다음은 더 예전 산책. 기록이 하나면 넘기기가 없다", async () => {
    put(rec(0), rec(1));
    const two = render(<WalkLogPage isDark />);
    await waitFor(() => expect(text()).toContain("일지 1"));
    fireEvent.click(screen.getByRole("button", { name: "다음 쪽" }));
    expect(text()).toContain("일지 0");
    expect(at()).toBe("2 / 2");
    two.unmount();
    put(rec(0));
    render(<WalkLogPage isDark />);
    await waitFor(() => expect(text()).toContain("일지 0"));
    expect(document.querySelector(".pager")).toBeNull();
  });

  it("기록이 없으면 한 줄만", async () => {
    render(<WalkLogPage isDark />);
    expect(await screen.findByText("아직 산책 기록이 없습니다.")).toBeTruthy();
  });

  it("글은 글자 그대로 그린다(태그·마크다운이 요소가 되지 않는다). http(s) 아닌 출처는 링크가 아니다", async () => {
    put(rec(0, { note: "<img src=x onerror=alert(1)> **굵게**", learned: ["[링크](javascript:alert(1))"], sources: [{ title: "나쁜 것", url: "javascript:alert(1)" }] }));
    render(<WalkLogPage isDark />);
    await waitFor(() => expect(text()).toContain("**굵게**"));
    expect(document.querySelector(".walk-log img, .walk-log strong")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
    expect(text()).toContain("나쁜 것");
  });
});

describe("가져온 것", () => {
  it("선물함에 있는 선물이면 칸을 누르면 선물함이 그 탭으로 열린다(프로그램은 실험 탭)", async () => {
    const shape = { v: 1 as const, parts: [{ t: "circle" as const, x: 0, y: -8, r: 8, c: "red" as const }] };
    useNekoGifts.setState({ gifts: [
      { id: "g1", at: "2026-12-01T00:00:00Z", title: "조약돌", body: "", shape },
      { id: "p1", at: "2026-12-02T00:00:00Z", title: "물결", body: "", shape, program: { v: 1, code: "x", gl: false, topic: "", about: "", how: "", study: "", sources: [], made: "" } },
    ] });
    put(rec(0, { gift: { kind: "trinket", title: "조약돌", body: "반들반들해", ref: "g1" } }), rec(1, { gift: { kind: "program", title: "물결", body: "만들었어", ref: "p1" } }));
    render(<WalkLogPage isDark />);
    await waitFor(() => expect(text()).toContain("만들었어"));
    fireEvent.click(screen.getByRole("button", { name: /물결/ }));
    expect(localStorage.getItem("nekodesk_giftbox_tab")).toBe("programs");
    expect(h.invoked.some((c) => c.cmd === "panel_open" && c.args?.kind === "neko-gifts")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "다음 쪽" }));
    fireEvent.click(screen.getByRole("button", { name: /조약돌/ }));
    expect(localStorage.getItem("nekodesk_giftbox_tab")).toBe("gifts");
  });

  it("들어간 곳이 없는 선물(쪽지·놀이·그림)과 이미 버린 선물은 이름과 글만 — 누를 것이 없다. 읽을거리는 이름이 링크다", async () => {
    put(rec(2, { gift: { kind: "weather", title: "날씨 쪽지", body: "우산 챙겨" } }), rec(1, { gift: { kind: "trinket", title: "버린 것", body: "b", ref: "gone" } }), rec(0, { gift: { kind: "link", title: "읽을거리", body: "재밌어", url: "https://read.example/x" } }));
    render(<WalkLogPage isDark />);
    await waitFor(() => expect(text()).toContain("우산 챙겨"));
    const card = () => document.querySelector(".walk-log__gift") as HTMLElement;
    expect(card().tagName).toBe("DIV");
    fireEvent.click(screen.getByRole("button", { name: "다음 쪽" }));
    expect(card().tagName).toBe("DIV");
    expect(card().textContent).toContain("버린 것");
    fireEvent.click(screen.getByRole("button", { name: "다음 쪽" }));
    fireEvent.click(within(card()).getByRole("link", { name: "읽을거리" }));
    expect(h.invoked.some((c) => c.cmd === "open_external_url" && c.args?.url === "https://read.example/x")).toBe(true);
  });
});

describe("여는 길과 새 기록 표시", () => {
  it("openWalkLog(id): 그 산책으로 열린다. 없는 id 면 아무 일도 안 한다", async () => {
    put(rec(0), rec(1), rec(2));
    render(<WalkLogPage isDark />);
    await waitFor(() => expect(text()).toContain("일지 2"));
    await act(async () => { await openWalkLog(rec(0).id); });
    await waitFor(() => expect(text()).toContain("일지 0"));
    expect(useWalkLogPage.getState().ask).toBeNull(); // 페이지가 읽고 비웠다
    await act(async () => { await openWalkLog("없는 기록"); });
    expect(useWalkLogPage.getState().ask).toBeNull();
    expect(text()).toContain("일지 0");
  });

  it("폰: openWalkLog 는 한 장(neko-walks)을 띄운다. 맥은 부탁만 남긴다(App 이 설정 장을 네코 묶음으로 연다)", async () => {
    put(rec(0));
    await openWalkLog();
    expect(useWalkLogPage.getState().ask).toEqual({ id: undefined });
    expect(usePhonePanel.getState().kind).toBeNull();
    platform.IS_PHONE = true;
    await openWalkLog();
    expect(usePhonePanel.getState().kind).toBe("neko-walks");
  });

  it("새 기록 표시: 가장 최근 산책을 아직 안 봤으면 켜지고, 페이지를 열면 꺼진다(이 기기에 적는다)", async () => {
    put(rec(0), rec(1));
    function Dot() { return <i data-testid="dot" data-on={String(useWalkUnread(0))} />; }
    render(<Dot />);
    await waitFor(() => expect(screen.getByTestId("dot").dataset.on).toBe("true"));
    render(<WalkLogPage isDark />);
    await waitFor(() => expect(screen.getByTestId("dot").dataset.on).toBe("false"));
    expect(Number(localStorage.getItem("nekodesk_walklog_seen"))).toBe(rec(1).start);
  });
});
