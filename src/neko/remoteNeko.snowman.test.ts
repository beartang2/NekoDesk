// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

/** 마당 눈사람 호스트(사용자 2026-12-17): 엔진이 다 쌓았다고 알리면 고양이 모니터에 남기고, 그 모니터 선물 창에만 보내고, 선물 창이 부쉈다고 하면 치운다 */
const tauri = vi.hoisted(() => ({
  handlers: new Map<string, (e: { payload: unknown }) => void>(),
  sent: [] as [string, string, unknown][],
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: async (ev: string, fn: (e: { payload: unknown }) => void) => { tauri.handlers.set(ev, fn); return () => {}; },
  emitTo: async (to: string, ev: string, payload?: unknown) => { tauri.sent.push([to, ev, payload]); },
}));
vi.mock("./weatherNow", () => ({ weatherNowSnapshot: () => ({ temp: 3 }), onWeatherNow: () => () => {} }));
const accent = vi.hoisted(() => ({ now: "#112233" }));
vi.mock("./furnitureHost", async (orig) => ({ ...(await orig<object>()), accentHex: () => accent.now }));

import { dispatchEvt, link } from "./remoteNeko";
import { useNekoStore } from "./nekoStore";
import { breakSnowman, yardSnowman } from "./snowman";

const scr = (cat: string) => ({ main: "A", cat, screens: [["A", 800], ["B", 1200]].map(([id, w]) => ({ id, layout: { w, h: 600, ground: 560 }, decor: `neko-decor-${id}` })) });
type View = { id: string; u: number; m: number; W: number; floorY: number; rot?: number[]; melting?: boolean; accent: string; props?: unknown };
const snowSent = () => Object.fromEntries(tauri.sent.splice(0).filter(([, ev]) => ev === "neko-snowman").map(([to, , p]) => [to, p as View | null]));

describe("마당 눈사람 호스트", () => {
  beforeEach(() => { const s = yardSnowman(); if (s) breakSnowman(s.id); tauri.sent.length = 0; });

  it("엔진이 다 쌓았다고 알리면 고양이 모니터에 남기고 그 모니터 선물 창에만 보낸다(다른 모니터엔 null). 한 번에 하나", () => {
    link();
    tauri.handlers.get("neko-screens")?.({ payload: scr("B") });
    expect(snowSent()).toEqual({ "neko-decor-A": null, "neko-decor-B": null });
    dispatchEvt({ ev: "snowman", payload: { u: 0.4, levels: 3 } });
    const got = snowSent();
    expect(got["neko-decor-A"]).toBeNull();
    expect(got["neko-decor-B"]).toMatchObject({ u: 0.4, levels: 3, m: 1, W: 1200, floorY: 560 }); // 그 모니터 크기로
    expect(yardSnowman()).toMatchObject({ screen: "B", temp: 3 });
    dispatchEvt({ ev: "snowman", payload: { u: 0.9, levels: 2 } }); // 서 있는 동안엔 새로 안 남긴다
    expect(yardSnowman()).toMatchObject({ u: 0.4 });
    // 고양이가 다른 모니터로 건너가도 눈사람은 제 모니터에 그대로
    tauri.handlers.get("neko-screens")?.({ payload: scr("A") });
    expect(snowSent()).toMatchObject({ "neko-decor-A": null, "neko-decor-B": { u: 0.4 } });
  });

  it("선물 창이 부쉈다고 알리면 치우고 선물 창에 null 을 보낸다(다른 눈사람 id 는 안 치운다)", () => {
    link();
    tauri.handlers.get("neko-screens")?.({ payload: scr("A") });
    dispatchEvt({ ev: "snowman", payload: { u: 0.4, levels: 2 } });
    const id = yardSnowman()!.id;
    tauri.sent.length = 0;
    tauri.handlers.get("neko-snowman-broke")?.({ payload: { id: "other" } });
    expect(yardSnowman()).not.toBeNull();
    tauri.handlers.get("neko-snowman-broke")?.({ payload: { id } });
    expect(yardSnowman()).toBeNull();
    expect(snowSent()).toEqual({ "neko-decor-A": null, "neko-decor-B": null });
  });

  it("선물 창이 새로 떠도(neko-decor-ready) 서 있는 눈사람을 다시 보낸다 — 앱을 껐다 켠 뒤에도 보인다", () => {
    link();
    tauri.handlers.get("neko-screens")?.({ payload: scr("A") });
    dispatchEvt({ ev: "snowman", payload: { u: 0.7, levels: 3 } });
    tauri.sent.length = 0;
    tauri.handlers.get("neko-decor-ready")?.({ payload: undefined });
    expect(snowSent()["neko-decor-A"]).toMatchObject({ u: 0.7 });
  });

  it("쌓을 때 엔진이 쓴 눈덩이 무늬(rot)와 꾸밈 색을 그대로 선물 창에 넘기고(넘겨받을 때 안 튀게), 포인트 색을 바꾸면 새 색으로. 녹는 중인지(영상 기온)도 같이", () => {
    link();
    tauri.handlers.get("neko-screens")?.({ payload: scr("A") });
    accent.now = "#112233";
    dispatchEvt({ ev: "snowman", payload: { u: 0.4, levels: 3, rot: [1.5, 2.5, 3.5], accent: "#aabbcc" } });
    let v = snowSent()["neko-decor-A"]!;
    expect(v).toMatchObject({ rot: [1.5, 2.5, 3.5], accent: "#aabbcc", melting: true }); // 기온 3° 라 녹는 중
    accent.now = "#445566"; // 설정에서 포인트 색을 바꿨다
    tauri.handlers.get("neko-decor-ready")?.({ payload: undefined });
    v = snowSent()["neko-decor-A"]!;
    expect(v).toMatchObject({ accent: "#445566", rot: [1.5, 2.5, 3.5] });
  });

  it("소품(가지 팔·당근·모자) 모양을 저장해 선물 창에 그대로 넘긴다. 포인트 색을 바꾸면 모자·목도리 색은 앱 바탕에서 묻히지 않게 옮긴다(엔진이 바탕을 모를 때와 같은 규칙)", () => {
    link();
    tauri.handlers.get("neko-screens")?.({ payload: scr("A") });
    accent.now = "#112233";
    const props = { nose: -1, tilt: 0.04, arm: [0.45, 0.33] };
    dispatchEvt({ ev: "snowman", payload: { u: 0.4, levels: 3, rot: [1, 2, 3], accent: "#aabbcc", props } });
    expect(yardSnowman()!.props).toEqual(props);
    expect(snowSent()["neko-decor-A"]).toMatchObject({ props, accent: "#aabbcc" }); // 쌓을 때 엔진이 쓴(바탕에 맞춘) 색 그대로
    accent.now = "#f6f6f6"; // 포인트 색을 거의 흰색으로 — 밝은 앱 바탕에 묻힌다
    tauri.handlers.get("neko-decor-ready")?.({ payload: undefined });
    const v = snowSent()["neko-decor-A"]!;
    expect(v.accent).not.toBe("#f6f6f6");
    expect(parseInt(v.accent.slice(1, 3), 16)).toBeLessThan(0xf6); // 더 짙게 옮겼다
    expect(v).toMatchObject({ props });
    // 소품 없이 쌓인(옛) 눈사람은 props 가 없다
    breakSnowman(yardSnowman()!.id);
    snowSent();
    dispatchEvt({ ev: "snowman", payload: { u: 0.5, levels: 2 } });
    expect(snowSent()["neko-decor-A"]!.props).toBeUndefined();
  });

  it("픽셀 모드(사용자 2026-12-21: 눈사람은 완성 뒤 혼자 원래 그림) — 완성돼 남은 눈사람을 보낼 때도 도트 크기 이름을 같이 넘기고(끄면 null), 모드를 바꾸면 서 있는 눈사람에 바로 다시 보낸다", () => {
    const set = (a: object) => useNekoStore.setState((s) => ({ appearance: { ...s.appearance, ...a } }));
    set({ pixel: false });
    link();
    tauri.handlers.get("neko-screens")?.({ payload: scr("A") });
    dispatchEvt({ ev: "snowman", payload: { u: 0.4, levels: 3 } });
    expect(snowSent()["neko-decor-A"]).toMatchObject({ u: 0.4, pixel: null }); // 꺼져 있으면 예전 그대로
    set({ pixel: true, pixelSize: "large" }); // 설정에서 켰다 — 눈사람 층이 도트로 다시 그리게
    expect(snowSent()["neko-decor-A"]).toMatchObject({ u: 0.4, pixel: "large" });
    tauri.handlers.get("neko-decor-ready")?.({ payload: undefined }); // 선물 창이 새로 떠도
    expect(snowSent()["neko-decor-A"]).toMatchObject({ pixel: "large" });
    set({ pixelSize: "small" });
    expect(snowSent()["neko-decor-A"]).toMatchObject({ pixel: "small" });
    set({ pixel: false });
    const off = snowSent();
    expect(off["neko-decor-A"]).toMatchObject({ pixel: null });
    expect(off["neko-decor-B"]).toBeNull(); // 다른 모니터엔 눈사람이 없다(null 만)
  });

  it("네코가 그 모니터에 있으면 마당 엔진에 눈사람 자리를 알려 가끔 흘끗 보게 한다 — 다른 모니터면 null, 바뀔 때만, 새 엔진엔 다시", () => {
    useNekoStore.setState((s) => ({ stage: { ...s.stage, placement: "screen" } }));
    link();
    const told = () => tauri.sent.splice(0).filter(([, ev, p]) => ev === "neko-cmd" && (p as { m: string }).m === "setSnowman").map(([, , p]) => (p as { args: unknown[] }).args[0]);
    tauri.handlers.get("neko-screen-ready")?.({ payload: undefined });
    tauri.handlers.get("neko-screens")?.({ payload: scr("A") });
    told();
    dispatchEvt({ ev: "snowman", payload: { u: 0.4, levels: 3 } }); // 눈사람은 고양이 모니터 A 에
    expect(told()).toEqual([0.4]);
    tauri.handlers.get("neko-decor-ready")?.({ payload: undefined });
    expect(told()).toEqual([]); // 그대로면 다시 안 보낸다
    tauri.handlers.get("neko-screens")?.({ payload: scr("B") }); // 고양이가 건너갔다
    expect(told()).toEqual([null]);
    tauri.handlers.get("neko-screens")?.({ payload: scr("A") });
    expect(told()).toEqual([0.4]);
    tauri.handlers.get("neko-screen-ready")?.({ payload: undefined }); // 화면 창이 새로 서면(새 엔진) 다시
    expect(told()).toContain(0.4);
  });

  it("방금 쌓은 눈사람은 고양이 창이 아직 그리는 동안 hold — 엔진이 활동을 끝내면(다른 활동이 오면) 걷는다. 안 오면 25초 뒤", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      link();
      tauri.handlers.get("neko-screens")?.({ payload: scr("A") });
      const last = () => (snowSent()["neko-decor-A"] as (View & { hold?: boolean }) | null)?.hold;
      dispatchEvt({ ev: "snowman", payload: { u: 0.4, levels: 3 } });
      expect(last()).toBe(true);
      dispatchEvt({ ev: "activity", payload: "snowman" }); // 같은 활동 소식은 걷지 않는다
      expect(tauri.sent.filter(([, ev]) => ev === "neko-snowman")).toEqual([]);
      dispatchEvt({ ev: "activity", payload: null }); // 눈사람 만들기가 끝났다 — 고양이 창이 더는 안 그린다
      expect(last()).toBe(false);
      // 소식이 안 와도 25초 뒤엔 걷는다
      const id = yardSnowman()!.id;
      breakSnowman(id);
      snowSent();
      dispatchEvt({ ev: "snowman", payload: { u: 0.7, levels: 2 } });
      expect(last()).toBe(true);
      vi.advanceTimersByTime(25_000);
      expect(last()).toBe(false);
    } finally { vi.useRealTimers(); }
  });
});
