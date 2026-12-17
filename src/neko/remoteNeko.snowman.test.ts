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

import { dispatchEvt, link } from "./remoteNeko";
import { breakSnowman, yardSnowman } from "./snowman";

const scr = (cat: string) => ({ main: "A", cat, screens: [["A", 800], ["B", 1200]].map(([id, w]) => ({ id, layout: { w, h: 600, ground: 560 }, decor: `neko-decor-${id}` })) });
const snowSent = () => Object.fromEntries(tauri.sent.splice(0).filter(([, ev]) => ev === "neko-snowman").map(([to, , p]) => [to, p as { id: string; u: number; m: number; W: number; floorY: number } | null]));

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
});
