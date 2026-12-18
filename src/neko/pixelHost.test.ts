// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

/**
 * 도트 렌더 스위치(개발자 칸, 맥만)가 방·거실 엔진과 마당 대리에 같이 넘어간다. 꺼짐인 채면 아무것도 안 보낸다(꺼진 길은 예전 그대로)
 */
const host = async (phone = false) => {
  vi.resetModules();
  const ready: (() => void)[] = [];
  const remote = { setPixel: vi.fn(), setWeather: vi.fn(), setMusicOut: vi.fn(), setHeadphones: vi.fn() };
  vi.doMock("./remoteNeko", async (orig) => ({
    ...(await orig<object>()),
    getRemoteNeko: () => remote,
    onRemoteNeko: (f: () => void) => { ready.push(f); return () => {}; },
  }));
  vi.doMock("../lib/platform", async (orig) => ({ ...(await orig<Record<string, unknown>>()), IS_PHONE: phone }));
  await import("./nekoHost");
  const { useDevTools } = await import("./devTools");
  return { remote, ready, useDevTools };
};

describe("도트 렌더가 엔진에 넘어간다", () => {
  it("켜고 끄면 마당 대리에, 마당 엔진이 새로 서면 켜진 채일 때만 다시", async () => {
    const { remote, ready, useDevTools } = await host();
    ready.forEach((f) => f()); // 꺼짐인 채 한 번도 안 켰다
    expect(remote.setPixel).not.toHaveBeenCalled();
    useDevTools.setState({ pixel: { dot: 1 } });
    expect(remote.setPixel).toHaveBeenLastCalledWith({ dot: 1 });
    useDevTools.setState({ pixel: { dot: 2, outline: "mid" } });
    expect(remote.setPixel).toHaveBeenLastCalledWith({ dot: 2, outline: "mid" });
    ready.forEach((f) => f()); // 켜진 채 마당 엔진이 새로 섰다
    expect(remote.setPixel).toHaveBeenCalledTimes(3);
    useDevTools.setState({ pixel: null });
    expect(remote.setPixel).toHaveBeenLastCalledWith(null);
    ready.forEach((f) => f()); // 껐다 — 더는 안 보낸다
    expect(remote.setPixel).toHaveBeenCalledTimes(4);
    vi.doUnmock("./remoteNeko"); vi.doUnmock("../lib/platform");
  }, 30_000);

  it("폰에선 켜도 아무것도 안 넘긴다", async () => {
    const { remote, useDevTools } = await host(true);
    useDevTools.setState({ pixel: { dot: 1 } });
    expect(remote.setPixel).not.toHaveBeenCalled();
    vi.doUnmock("./remoteNeko"); vi.doUnmock("../lib/platform");
  }, 30_000);
});
