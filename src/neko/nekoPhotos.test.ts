// @vitest-environment jsdom
// @ts-expect-error node 타입은 앱 tsconfig 에 없다
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 네코 사진첩(사용자 설계 2026-12-17): 혼자 놀기·날기 순간을 찍어 메모리에 두고(고르기 전엔 선물함에 안 넣는다), 개발자 칸 '지금 찍기'만
 * 바로 넣는다. 넣을 땐 폴라로이드 모양·뒷면 한 줄(선물 설명)·작은 그림
 */
vi.mock("../api/tauri", () => ({
  settingsApi: { get: vi.fn(async () => null), set: vi.fn(async () => {}) },
  giftsApi: { add: vi.fn(async () => {}), patch: vi.fn(async () => true), remove: vi.fn(async () => {}) },
}));
vi.mock("./pictureGift", () => ({
  pictureTitle: (t: string) => t,
  shrinkPicture: vi.fn(async (src: string) => ({ url: src, w: 160, h: 128, canvas: document.createElement("canvas") })),
}));

import { DEV_SNAP, keepPhotos, polaroidShape, watchMoments } from "./nekoPhotos";
import { shrinkPicture } from "./pictureGift";
import { addMoment, dropMoments, moments } from "./moments";
import { useNekoGifts } from "./gifts";
import { useNekoStore } from "./nekoStore";
import type { NekoController } from "./engine/neko-engine";

const PNG = "data:image/png;base64,iVBORw0KGgo=";

/** 엔진 대역: on 으로 듣는 것을 모아 두고 fire 로 부른다 */
function fakeCtrl() {
  const subs = new Map<string, Set<(p: unknown) => void>>();
  const c = {
    activity: null as string | null,
    snap: vi.fn(),
    on: (ev: string, fn: (p: unknown) => void) => { (subs.get(ev) ?? subs.set(ev, new Set()).get(ev)!).add(fn); return () => subs.get(ev)!.delete(fn); },
    fire: (ev: string, p: unknown) => subs.get(ev)?.forEach((fn) => fn(p)),
    subs,
  };
  return c;
}

beforeEach(() => {
  vi.useFakeTimers();
  dropMoments(moments().map((m) => m.id));
  useNekoGifts.setState({ gifts: [] });
  useNekoStore.setState({ stage: { ...useNekoStore.getState().stage, placement: "screen" } });
});
afterEach(() => vi.useRealTimers());

describe("찍어 두기", () => {
  it("혼자 놀기는 자세가 잡힌 뒤 그 놀이 그대로일 때만, 날기는 탈것을 편 뒤 찍는다", () => {
    const c = fakeCtrl(), off = watchMoments(c as unknown as NekoController);
    c.activity = "groom";
    c.fire("activity", "groom");
    vi.advanceTimersByTime(3000);
    expect(c.snap).toHaveBeenLastCalledWith("세수");
    c.snap.mockClear();
    c.fire("activity", "groom");
    c.activity = "yarn"; // 그새 바뀌었다
    vi.advanceTimersByTime(3000);
    expect(c.snap).not.toHaveBeenCalled();
    c.activity = "typing";
    c.fire("activity", "typing"); // 일은 안 찍는다
    vi.advanceTimersByTime(3000);
    expect(c.snap).not.toHaveBeenCalled();
    c.fire("fly", { ride: "balloons", why: "down" });
    vi.advanceTimersByTime(900);
    expect(c.snap).toHaveBeenLastCalledWith("날기 · 풍선");
    c.snap.mockClear();
    c.fire("fly", { ride: "jet", why: "back" });
    off(); // 끝내면 걸어 둔 찍기도 안 한다
    vi.advanceTimersByTime(900);
    expect(c.snap).not.toHaveBeenCalled();
    expect([...c.subs.values()].every((s) => s.size === 0)).toBe(true);
  });

  it("찍힌 사진은 메모리에만(선물함엔 안 넣는다). 같은 것은 새로 찍은 것으로 바꾼다", () => {
    const c = fakeCtrl();
    watchMoments(c as unknown as NekoController);
    c.fire("moment", { tag: "세수", png: PNG });
    c.fire("moment", { tag: "날기 · 풍선", png: PNG });
    c.fire("moment", { tag: "세수", png: PNG });
    expect(moments().map((m) => [m.what, m.where])).toEqual([["날기 · 풍선", "마당"], ["세수", "마당"]]);
    expect(useNekoGifts.getState().gifts).toHaveLength(0);
  });

  it("개발자 칸 '지금 찍기'는 고르지 않고 바로 선물함에", async () => {
    const c = fakeCtrl();
    watchMoments(c as unknown as NekoController);
    c.fire("moment", { tag: DEV_SNAP, png: PNG });
    await vi.waitFor(() => expect(useNekoGifts.getState().gifts).toHaveLength(1));
    expect(moments()).toHaveLength(0);
    expect(useNekoGifts.getState().gifts[0]).toMatchObject({ title: DEV_SNAP, size: "small", frame: true });
  });
});

describe("남기기", () => {
  it("고른 것을 폴라로이드로: 제목은 그 순간, 뒷면 한 줄은 설명. 같은 순간은 한 번만", async () => {
    addMoment({ at: 1_000, what: "눈송이 잡기", where: "방", png: PNG });
    const m = moments()[0];
    await keepPhotos([{ m, back: "뒷면 글" }, { m, back: "또" }]);
    const g = useNekoGifts.getState().gifts;
    expect(g).toHaveLength(1);
    expect(g[0]).toMatchObject({ title: "눈송이 잡기", body: "뒷면 글", frame: true });
    expect(g[0].shape.img?.src).toBe(PNG);
  });

  it("사진은 배경까지 꽉 찬 불투명 그림이라 줄일 때 JPEG 로 굽는 길을 열어 둔다(opaque) — 선명하게(사용자 2026-12-17)", async () => {
    vi.mocked(shrinkPicture).mockClear();
    addMoment({ at: 2_000, what: "세수", where: "마당", png: PNG });
    await keepPhotos([{ m: moments()[moments().length - 1], back: "뒷면" }]);
    expect(shrinkPicture).toHaveBeenCalledTimes(1);
    expect(shrinkPicture).toHaveBeenCalledWith(PNG, { opaque: true });
  });

  it("폴라로이드 모양: 흰 인화지 하나 + 사진, 사진은 위쪽(아래 여백이 넓다)", () => {
    const s = polaroidShape(PNG, 160, 128);
    expect(s.parts).toHaveLength(1);
    expect(s.parts[0]).toMatchObject({ t: "rrect", c: "white" });
    const frame = s.parts[0] as unknown as { y: number; h: number }, img = s.img!;
    const top = img.y - img.h / 2 - (frame.y - frame.h / 2), bottom = frame.y + frame.h / 2 - (img.y + img.h / 2);
    expect(bottom).toBeGreaterThan(top * 3);
  });

  it("마당 엔진의 사진도 메인 창으로 온다(화면 창 FORWARD 에 moment)", () => {
    const src = readFileSync("src/neko/screen/NekoScreen.tsx", "utf8") as string;
    expect(src).toMatch(/const FORWARD: \(keyof NekoEvents\)\[\] = \[[^\]]*"moment"[^\]]*\];/);
  });
});
