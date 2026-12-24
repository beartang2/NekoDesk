// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { weatherFits, weatherPlays, type NekoWeather } from "../engine/weather-play";
import { soloBlock } from "../director/needs";

/** 마당에 남는 눈사람(사용자 2026-12-17): 하나만, 기온 따라 녹고(영하는 오래·영상은 몇 시간), 껐다 켜도 남고, 12/20~25 는 눈 없이도 만들 수 있다 */
const w = vi.hoisted(() => ({ temp: null as number | null }));
vi.mock("./weatherNow", () => ({ weatherNowSnapshot: () => (w.temp == null ? null : { temp: w.temp }) }));

import { breakSnowman, buildSnowman, devBuildSnowman, devMeltSnowman, meltHours, meltSnowman, noteCatScreen, playWeather, yardSnowman, yardWeather } from "./snowman";
import { useNekoStore } from "../nekoStore";

const H = 3_600_000, T0 = Date.UTC(2026, 11, 17, 12);
const clear = () => { const s = yardSnowman(); if (s) breakSnowman(s.id); };
beforeEach(() => { clear(); localStorage.clear(); w.temp = null; });

describe("녹는 속도", () => {
  it("영하·0° 는 사흘, 영상은 따뜻할수록 몇 시간(적어도 2시간)", () => {
    expect([meltHours(-10), meltHours(0)]).toEqual([72, 72]);
    expect(meltHours(1)).toBe(16);
    expect(meltHours(10)).toBe(4);
    expect(meltHours(40)).toBe(2);
    expect(meltHours(2)).toBeGreaterThan(meltHours(5));
    expect(meltHours(5)).toBeGreaterThan(meltHours(10));
  });

  it("영하면 하루가 지나도 삼분의 일만 녹고 사흘 만에 다 녹는다", () => {
    w.temp = -5;
    buildSnowman("A", { u: 0.5, levels: 3 }, T0);
    meltSnowman(T0 + 24 * H, -5);
    expect(yardSnowman()!.m).toBeCloseTo(1 - 24 / 72, 5);
    meltSnowman(T0 + 72 * H, -5);
    expect(yardSnowman()).toBeNull();
  });

  it("영상이면 몇 시간에 걸쳐 조금씩 녹는다", () => {
    w.temp = 5;
    buildSnowman("A", { u: 0.5, levels: 2 }, T0);
    meltSnowman(T0 + 3 * H, 5);
    const half = yardSnowman()!.m;
    expect(half).toBeGreaterThan(0.4);
    expect(half).toBeLessThan(0.7); // 3시간 — 아직 서 있다
    meltSnowman(T0 + 8 * H, 5);
    expect(yardSnowman()).toBeNull(); // 7시간이면 다 녹는다
  });

  it("앱이 오래 꺼져 있었으면 켤 때 한 번에 지난 시간만큼 녹는다", () => {
    w.temp = 3;
    buildSnowman("A", { u: 0.5, levels: 3 }, T0);
    meltSnowman(T0 + 10 * 24 * H, 3);
    expect(yardSnowman()).toBeNull();
    expect(localStorage.getItem("nekodesk:yard-snowman")).toBeNull();
  });

  it("지금 기온을 모르면 마지막으로 안 기온으로, 한 번도 몰랐으면 안 녹는다", () => {
    w.temp = 5;
    buildSnowman("A", { u: 0.5, levels: 3 }, T0);
    meltSnowman(T0 + 3 * H, null);
    expect(yardSnowman()!.m).toBeLessThan(0.7); // 만들 때 안 5° 로
    clear();
    w.temp = null;
    buildSnowman("A", { u: 0.5, levels: 3 }, T0);
    meltSnowman(T0 + 100 * H, null);
    expect(yardSnowman()!.m).toBe(1);
    meltSnowman(T0 + 102 * H, 5); // 이제 기온을 알면 그때부터 센다(모르는 동안은 안 쌓였다 — 2시간만 녹는다)
    expect(yardSnowman()!.m).toBeCloseTo(1 - 2 / meltHours(5), 5);
  });
});

describe("남기기", () => {
  it("한 번에 하나: 서 있는 동안엔 새로 안 만든다. 모니터를 모르면 안 만든다", () => {
    buildSnowman(undefined, { u: 0.5, levels: 3 }, T0);
    expect(yardSnowman()).toBeNull();
    buildSnowman("A", { u: 0.2, levels: 3 }, T0);
    buildSnowman("B", { u: 0.8, levels: 2 }, T0 + 1);
    expect(yardSnowman()).toMatchObject({ screen: "A", u: 0.2, levels: 3, m: 1 });
  });

  it("앱을 껐다 켜도 그 모니터 그 자리에 남는다", async () => {
    buildSnowman("A", { u: 0.4, levels: 2 }, T0);
    const saved = yardSnowman();
    vi.resetModules();
    const again = await import("./snowman");
    expect(again.yardSnowman()).toEqual(saved);
  });

  it("눌러 부수면 사라진다. 다른 눈사람 id 는 안 치운다", () => {
    buildSnowman("A", { u: 0.4, levels: 2 }, T0);
    breakSnowman("other");
    expect(yardSnowman()).not.toBeNull();
    breakSnowman(yardSnowman()!.id);
    expect(yardSnowman()).toBeNull();
    buildSnowman("A", { u: 0.4, levels: 2 }, T0 + 5); // 부순 뒤엔 다시 만들 수 있다
    expect(yardSnowman()).not.toBeNull();
  });

  it("개발자 칸: 만들기는 서 있던 눈사람을 치우고(바로 세우지 않는다) 눈 안 오는 날에도 쌓는 동안 날씨가 맞게 한다 — 다 쌓으면 도로 꺼진다", () => {
    noteCatScreen("B");
    buildSnowman("A", { u: 0.3, levels: 2 }, T0);
    const NO: NekoWeather = { kind: "clear", leaves: false };
    const day = new Date(2026, 0, 5);
    expect(weatherFits("snowman", yardWeather(NO, day))).toBe(false);
    devBuildSnowman();
    expect(yardSnowman()).toBeNull(); // 연출 없이 세우지 않는다 — 네코가 굴려 쌓는다(NekoDevPlay 가 놀이를 시킨다)
    expect(weatherFits("snowman", yardWeather(NO, day))).toBe(true);
    expect(weatherFits("snowman", yardWeather(null, day))).toBe(true);
    buildSnowman("B", { u: 0.6, levels: 3, rot: [1, 2, 3], accent: "#aabbcc", base: "#112233" }, T0 + 9);
    expect(yardSnowman()).toMatchObject({ screen: "B", levels: 3, m: 1, rot: [1, 2, 3], acc: "#aabbcc", base: "#112233" }); // 쌓은 모습 그대로
    expect(weatherFits("snowman", yardWeather(NO, day))).toBe(false); // 다 쌓았으니 도로 평소 날씨
  });

  it("소품(가지 팔·당근·모자) 모양을 같이 남기고 껐다 켜도 그대로. 모양이 깨진 건 버린다(소품 없는 눈사람으로)", async () => {
    const props = { nose: -1 as const, tilt: 0.05, arm: [0.4, 0.5] as [number, number] };
    buildSnowman("A", { u: 0.4, levels: 3, props }, T0);
    expect(yardSnowman()!.props).toEqual(props);
    const saved = yardSnowman();
    vi.resetModules();
    expect((await import("./snowman")).yardSnowman()).toEqual(saved);
    breakSnowman(saved!.id);
    buildSnowman("A", { u: 0.4, levels: 3, props: { nose: 2, tilt: 1, arm: [1] } as never }, T0 + 1); // 엔진이 이상한 값을 알려도
    expect(yardSnowman()).not.toBeNull();
    expect(yardSnowman()!.props).toBeUndefined();
  });

  it("돌 단추 2~3개(돌마다 0~1 수)와 목도리 여부도 소품 모양에 같이 저장돼 껐다 켜도 그대로. 개수·수가 어긋나면 소품 전부 버린다(소품 없는 눈사람)", async () => {
    const props = { nose: 1 as const, tilt: 0.02, arm: [0.4, 0.5] as [number, number], scarf: true, stones: [0.2, 0.6, 0.9] };
    buildSnowman("A", { u: 0.4, levels: 3, props }, T0);
    expect(yardSnowman()!.props).toEqual(props);
    const saved = yardSnowman();
    vi.resetModules();
    expect((await import("./snowman")).yardSnowman()).toEqual(saved);
    breakSnowman(saved!.id);
    for (const bad of [{ ...props, stones: [0.5] }, { ...props, stones: [0.1, 0.2, 0.3, 0.4] }, { ...props, stones: [0.1, "x"] }, { ...props, scarf: "yes" }]) {
      buildSnowman("A", { u: 0.4, levels: 3, props: bad as never }, T0 + 1);
      expect(yardSnowman()).not.toBeNull();
      expect(yardSnowman()!.props).toBeUndefined();
      breakSnowman(yardSnowman()!.id);
    }
    // 돌·목도리 없이 팔·당근·모자만 있던 저장분(바로 앞 모양)은 그대로 산다 — 예전 꾸밈(목도리·포인트 색 단추)으로 그려진다
    buildSnowman("A", { u: 0.4, levels: 3, props: { nose: 1, tilt: 0, arm: [0.4, 0.5] } }, T0 + 2);
    expect(yardSnowman()!.props).toEqual({ nose: 1, tilt: 0, arm: [0.4, 0.5] });
  });

  it("소품이 생기기 전에 저장된 눈사람은 그대로 선다(소품 없이) — 저장 형식은 props 가 생겼을 뿐이라 안 깨진다. 깨진 props 는 떼고 나머지는 산다", async () => {
    const old = { id: "s1.0", screen: "A", u: 0.4, levels: 3, rot: [1, 2, 3], acc: "#aabbcc", base: "#112233", m: 0.8, at: T0, temp: 2 }; // 이 기능 전 모양 그대로
    localStorage.setItem("nekodesk:yard-snowman", JSON.stringify(old));
    vi.resetModules();
    let again = await import("./snowman");
    expect(again.yardSnowman()).toEqual(old); // 소품이 안 붙고(props 없음) 나머지 그대로
    expect(again.yardSnowman()).not.toHaveProperty("props");
    localStorage.setItem("nekodesk:yard-snowman", JSON.stringify({ ...old, props: { nose: 5 } }));
    vi.resetModules();
    again = await import("./snowman");
    expect(again.yardSnowman()).toEqual(old);
    // 녹여도 소품 모양은 유지(녹기 갱신이 props 를 안 버린다)
    localStorage.setItem("nekodesk:yard-snowman", JSON.stringify({ ...old, props: { nose: 1, tilt: 0, arm: [0.4, 0.4] } }));
    vi.resetModules();
    again = await import("./snowman");
    again.meltSnowman(T0 + H, 5);
    expect(again.yardSnowman()!.props).toEqual({ nose: 1, tilt: 0, arm: [0.4, 0.4] });
  });

  it("개발자 칸: 만들기는 소품까지 단 눈사람을 지금 네코가 있는 모니터에 바로 세운다(서 있던 건 치우고). 모니터를 모르면 아무것도 안 한다", async () => {
    vi.resetModules();
    const fresh = await import("./snowman");
    fresh.devMakeSnowman(T0);
    expect(fresh.yardSnowman()).toBeNull(); // 네코 모니터를 아직 모른다
    fresh.noteCatScreen("B");
    fresh.buildSnowman("B", { u: 0.2, levels: 2 }, T0);
    fresh.devMakeSnowman(T0 + 1);
    expect(fresh.yardSnowman()).toMatchObject({ screen: "B", levels: 3, m: 1, props: { nose: 1, arm: [expect.any(Number), expect.any(Number)], scarf: true, stones: [expect.any(Number), expect.any(Number), expect.any(Number)] } }); // 소품을 다 단 모습(목도리·돌 셋)
    expect(fresh.yardSnowman()!.u).toBeGreaterThan(0);
    expect(fresh.yardSnowman()!.id).not.toBe("");
  });

  it("개발자 칸: 녹이기는 4분의 1씩 — 네 번이면 다 녹고, 물방울이 보이게 영상 기온으로 둔다", () => {
    w.temp = -3;
    buildSnowman("A", { u: 0.5, levels: 3 }, T0);
    expect(yardSnowman()!.temp).toBe(-3);
    devMeltSnowman();
    expect(yardSnowman()!.m).toBeCloseTo(0.75);
    expect(yardSnowman()!.temp).toBe(3);
    devMeltSnowman(); devMeltSnowman();
    expect(yardSnowman()!.m).toBeCloseTo(0.25);
    devMeltSnowman();
    expect(yardSnowman()).toBeNull();
  });
});

describe("마당에서 고를 때의 날씨", () => {
  const SNOW: NekoWeather = { kind: "snow", leaves: false }, CLEAR: NekoWeather = { kind: "clear", leaves: false };
  const day = (m: number, d: number) => new Date(2026, m - 1, d, 12);

  it("12/20~25 만 눈이 안 와도(날씨를 몰라도) 눈사람을 만들 수 있다 — 눈송이 잡기 같은 다른 눈 놀이는 아니다", () => {
    for (const [m, d, ok] of [[12, 19, false], [12, 20, true], [12, 22, true], [12, 25, true], [12, 26, false], [11, 22, false], [1, 22, false]] as const) {
      expect(weatherFits("snowman", yardWeather(CLEAR, day(m, d))), `${m}/${d} 맑음`).toBe(ok);
      expect(weatherFits("snowman", yardWeather(null, day(m, d))), `${m}/${d} 날씨 모름`).toBe(ok);
      expect(weatherFits("snowman", yardWeather(SNOW, day(m, d))), `${m}/${d} 눈`).toBe(true); // 눈이면 늘
    }
    expect(weatherPlays(yardWeather(CLEAR, day(12, 22)))).toEqual(["snowman"]);
    expect(yardWeather(CLEAR, day(12, 19))).toBe(CLEAR); // 그 밖엔 그대로
  });

  it("서 있는 동안엔 고르는 쪽이 못 하게 막는다(까닭을 돌려준다) — 날씨엔 그대로 맞는다", () => {
    const where = { hasGifts: false, towerOk: false, furniture: [], lampWant: false, furnitureUses: [] };
    expect(soloBlock("snowman", { ...where, weather: yardWeather(SNOW, day(1, 5)) })).toBeNull();
    buildSnowman("A", { u: 0.5, levels: 3 }, T0);
    const standing = yardWeather(SNOW, day(1, 5));
    expect(soloBlock("snowman", { ...where, weather: standing })).toBe("이미 만들어 둔 게 있어");
    expect(soloBlock("snowcatch", { ...where, weather: standing })).toBeNull(); // 다른 눈 놀이는 그대로
    expect(weatherFits("snowman", standing)).toBe(true); // 엔진이 만드는 중인 눈사람을 접지 않는다
    expect(yardWeather(null, day(1, 5))).toBeNull(); // 날씨를 모르면 표시를 안 단다
  });

  it("고르는 쪽은 마당일 때만 이 날씨를 쓴다 — 방·거실·폰은 그대로(눈 올 때만)", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(day(12, 22));
    useNekoStore.getState().setPlacement("sidebar");
    expect(playWeather(CLEAR)).toBe(CLEAR);
    useNekoStore.getState().setPlacement("screen");
    expect(weatherFits("snowman", playWeather(CLEAR))).toBe(true);
    useNekoStore.getState().setPlacement("sidebar");
    vi.useRealTimers();
  });
});
