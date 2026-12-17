// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

/**
 * 음악이 나오는 곳(사용자 결정 2026-12-16): Rust ambient_music 의 { playing, out } 을 받아(못 읽거나 모르면 안 듣는 중·스피커),
 * 감독 상태(outside.musicOut)를 거쳐 방·거실 엔진과 마당 대리에 같이 넘긴다(폰도 같은 호스트)
 */
describe("음악 듣기 읽기", () => {
  it("{ playing, out } → { music, musicOut }. 못 읽거나 모르는 곳이면 안 듣는 중·스피커", async () => {
    vi.resetModules();
    let answer: unknown = null;
    vi.doMock("@tauri-apps/api/core", () => ({ invoke: async (cmd: string) => { if (cmd !== "ambient_music") throw new Error(cmd); if (answer instanceof Error) throw answer; return answer; } }));
    const { readMusic } = await import("./ambient");
    answer = { playing: true, out: "earbuds" };
    expect(await readMusic()).toEqual({ music: true, musicOut: "earbuds" });
    answer = { playing: true, out: "speaker" };
    expect(await readMusic()).toEqual({ music: true, musicOut: "speaker" });
    answer = { playing: false, out: "mystery" };
    expect(await readMusic()).toEqual({ music: false, musicOut: "speaker" });
    answer = new Error("no command");
    expect(await readMusic()).toEqual({ music: false, musicOut: "speaker" });
    vi.doUnmock("@tauri-apps/api/core");
  });
});

describe("나오는 곳이 엔진에 넘어간다", () => {
  it("바뀌면 마당 대리에, 마당 엔진이 새로 서도 다시 — 방·거실 엔진도 같은 함수로", async () => {
    vi.resetModules();
    const ready: (() => void)[] = [];
    const remote = { setWeather: vi.fn(), setMusicOut: vi.fn(), setHeadphones: vi.fn() };
    vi.doMock("./remoteNeko", async (orig) => ({
      ...(await orig<object>()),
      getRemoteNeko: () => remote,
      onRemoteNeko: (f: () => void) => { ready.push(f); return () => {}; },
    }));
    const { wantsHeadphones } = await import("./nekoHost");
    const { useNekoApp } = await import("./director/stores");
    const set = (musicOut: "earbuds" | "speaker") => useNekoApp.getState().setOutside({ ...useNekoApp.getState().outside, music: true, musicOut });
    set("earbuds");
    expect(remote.setMusicOut).toHaveBeenLastCalledWith("earbuds");
    set("speaker");
    expect(remote.setMusicOut).toHaveBeenLastCalledWith("speaker");
    const n = remote.setMusicOut.mock.calls.length;
    set("speaker"); // 같으면 다시 안 보낸다
    expect(remote.setMusicOut.mock.calls.length).toBe(n);
    ready.forEach((f) => f()); // 마당 엔진이 새로 섰다
    expect(remote.setMusicOut).toHaveBeenLastCalledWith("speaker");
    // 헤드폰(사용자 지시 2026-12-17): 맥은 이어폰이 연결된 동안 노래가 안 나와도 쓴다. 노래 시작·끝은 헤드폰 값을 안 바꾸고 다시 보내지도 않는다
    const put = (o: { musicOut?: "earbuds" | "speaker"; music?: boolean }) => useNekoApp.getState().setOutside({ ...useNekoApp.getState().outside, ...o });
    put({ musicOut: "earbuds", music: false });
    expect(remote.setHeadphones).toHaveBeenLastCalledWith(true);
    const hn = remote.setHeadphones.mock.calls.length, on = remote.setMusicOut.mock.calls.length;
    put({ music: true }); put({ music: false }); put({ music: true });
    expect(remote.setHeadphones.mock.calls.length).toBe(hn);
    expect(remote.setMusicOut.mock.calls.length).toBe(on);
    put({ musicOut: "speaker" });
    expect(remote.setHeadphones).toHaveBeenLastCalledWith(false);
    ready.forEach((f) => f()); // 마당 엔진이 새로 서면 지금 값을 다시(처음 값은 이미 낀 채)
    expect(remote.setHeadphones).toHaveBeenLastCalledWith(false);
    // 폰은 다른 앱이 실제로 소리를 낼 때만(2026-11-20 — 그대로)
    expect(wantsHeadphones({ musicOut: "earbuds", music: false }, true)).toBe(false);
    expect(wantsHeadphones({ musicOut: "earbuds", music: true }, true)).toBe(true);
    expect(wantsHeadphones({ musicOut: "speaker", music: true }, true)).toBe(false);
    expect(wantsHeadphones({ musicOut: "earbuds", music: false }, false)).toBe(true);
    expect(wantsHeadphones({}, false)).toBe(false); // 모르면 스피커
    vi.doUnmock("./remoteNeko");
    // @ts-expect-error node 타입은 앱 tsconfig 에 없다
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("src/neko/nekoHost.ts", "utf8")).toMatch(/function pushMusicOut\(\) \{[\s\S]*?ctrl\?\.setMusicOut\(out\);\s+ctrl\?\.setHeadphones\(hp\);\s+getRemoteNeko\(\)\?\.setMusicOut\(out\);\s+getRemoteNeko\(\)\?\.setHeadphones\(hp\);/);
  });
});
