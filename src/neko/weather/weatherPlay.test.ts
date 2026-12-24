// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
// @ts-expect-error node 타입은 앱 tsconfig 에 없다
import { readFileSync } from "node:fs";
import type { WeatherNow } from "./weatherNow";

/**
 * 날씨 놀이(사용자 결정 2026-12-15)의 날씨 값: 받은 날씨(WeatherNow)를 엔진 날씨({ kind, leaves })로 줄이고, 그 값을
 * 방·거실 엔진과 마당(화면 창 엔진의 대리 — neko-cmd)에 같이 넘긴다. 폰도 같은 호스트(nekoHost)다
 */
const w = (o: Partial<WeatherNow>): WeatherNow => ({ place: "", label: "", emoji: "", temp: 3, timezone: "Asia/Seoul", code: 61, is_day: true, sunrise: null, sunset: null, ...o });
const JUNE = new Date(2026, 5, 10), OCT = new Date(2026, 9, 10), APR = new Date(2026, 3, 10);

describe("엔진에 넘기는 날씨", () => {
  it("창밖 그림 6가지 + 낙엽 날(가을 — 남반구는 3~5월 — 이거나 바람 20km/h 넘음). 모르면 null", async () => {
    const { nekoWeather } = await import("./weatherNow");
    expect(nekoWeather(null)).toBeNull();
    expect(nekoWeather(w({ code: -1 }))).toBeNull(); // 코드를 모른다
    expect(nekoWeather(w({ code: 61 }), JUNE)).toEqual({ kind: "rain", leaves: false });
    expect(nekoWeather(w({ code: 73 }), JUNE)).toEqual({ kind: "snow", leaves: false });
    expect(nekoWeather(w({ code: 95 }), JUNE)).toEqual({ kind: "storm", leaves: false });
    expect(nekoWeather(w({ code: 0 }), OCT)).toEqual({ kind: "clear", leaves: true });
    expect(nekoWeather(w({ code: 0, lat: -33 }), OCT)).toEqual({ kind: "clear", leaves: false });
    expect(nekoWeather(w({ code: 0, lat: -33 }), APR)).toEqual({ kind: "clear", leaves: true });
    expect(nekoWeather(w({ code: 3, wind: 24 }), JUNE)).toEqual({ kind: "cloud", leaves: true });
    expect(nekoWeather(w({ code: 3, wind: 12 }), JUNE)).toEqual({ kind: "cloud", leaves: false });
  });
});

describe("날씨가 마당·방·폰에 같이 넘어간다", () => {
  it("마당: 대리 컨트롤러가 setWeather·lightning 을 화면 창(neko-cmd)으로 그대로 넘긴다", async () => {
    const { createRemoteNeko } = await import("../remoteNeko");
    const sent: unknown[] = [];
    const r = createRemoteNeko((c) => sent.push(c));
    r.setWeather({ kind: "snow", leaves: false });
    r.lightning();
    expect(sent).toEqual([{ m: "setWeather", args: [{ kind: "snow", leaves: false }] }, { m: "lightning", args: [] }]);
  });

  it("호스트: 날씨가 바뀌거나 마당 엔진이 새로 서면 같은 날씨를 마당 대리에 넘기고, 방·거실(폰 포함) 엔진에도 같은 함수로 넘긴다", async () => {
    vi.resetModules();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(JUNE); // 12/20~25 면 마당만 눈 없이도 눈사람(xmas) — 날짜를 못 박는다
    const subs = { weather: [] as (() => void)[], remote: [] as (() => void)[] };
    let now: WeatherNow | null = null;
    const remote = { setWeather: vi.fn(), setMusicOut: vi.fn(), setHeadphones: vi.fn() };
    vi.doMock("./weatherNow", async (orig) => ({
      ...(await orig<object>()),
      weatherNowSnapshot: () => now,
      onWeatherNow: (f: () => void) => { subs.weather.push(f); return () => {}; },
    }));
    vi.doMock("../remoteNeko", async (orig) => ({
      ...(await orig<object>()),
      getRemoteNeko: () => remote,
      onRemoteNeko: (f: () => void) => { subs.remote.push(f); return () => {}; },
    }));
    await import("../nekoHost");
    now = w({ code: 71 });
    subs.weather.forEach((f) => f());
    expect(remote.setWeather).toHaveBeenLastCalledWith({ kind: "snow", leaves: expect.any(Boolean) });
    now = null;
    subs.remote.forEach((f) => f()); // 마당 엔진이 새로 섰다
    expect(remote.setWeather).toHaveBeenLastCalledWith(null);
    vi.setSystemTime(new Date(2026, 11, 22)); // 마당만 12/20~25: 날씨를 몰라도 눈사람(그 밖의 놀이는 그대로 없다)
    subs.remote.forEach((f) => f());
    expect(remote.setWeather).toHaveBeenLastCalledWith({ kind: "clear", leaves: false, xmas: true });
    vi.useRealTimers();
    vi.doUnmock("./weatherNow"); vi.doUnmock("../remoteNeko");
    // 방·거실 엔진(폰도 이것 하나): 만들 때 lite(폰 입자 줄이기)와 함께, 같은 pushWeather 가 ctrl 에도 넘긴다
    const host = readFileSync("src/neko/nekoHost.ts", "utf8");
    // 개발자 칸의 날씨 흉내(개발 빌드만, 기본 null)가 있으면 그것을 — 아니면 실제 날씨를
    expect(host).toMatch(/function pushWeather\(\) \{\s+const fake = useDevTools\.getState\(\)\.fakeWeather;[^\n]*\n\s+const w = fake \? FAKE_WEATHER\[fake\] : nekoWeather\(weatherNowSnapshot\(\)\);\s+ctrl\?\.setWeather\(w\);\s+getRemoteNeko\(\)\?\.setWeather\(yardWeather\(w\)\);/); // 마당 대리만 yardWeather
    expect(host).toContain("lite: IS_PHONE");
  });

  it("방·거실 창: 천둥이 번쩍일 때 고양이가 그 방에 있으면 엔진에 lightning() — 창과 엔진이 같은 간격", async () => {
    const src = readFileSync("src/neko/weather/WeatherWindow.tsx", "utf8");
    expect(src).toMatch(/L\.kind === "storm" && here && Math\.floor\(L\.t \/ STORM_FLASH_S\) > Math\.floor\(t0 \/ STORM_FLASH_S\)\) c\?\.lightning\?\.\(\)/);
    const { STORM_FLASH_S } = await import("./weatherWindowDraw");
    expect(readFileSync("src/neko/engine/neko-engine.js", "utf8")).toContain(`const THUNDER_EVERY = ${STORM_FLASH_S};`);
  });
});
