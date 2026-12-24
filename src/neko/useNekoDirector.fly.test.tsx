// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
// @ts-expect-error node 타입은 앱 tsconfig 에 없다
import { readFileSync } from "node:fs";

/**
 * 네코가 날았던 걸 기억한다(사용자 2026-12-15 — 날 수 있냐고 물으니 못 난다고 했다). 날기는 몇 초라 상태 글자(label)로는 안 남아,
 * 엔진 fly 이벤트를 감독이 받아 최근 한 일에 한 줄로 남긴다. 마당(화면 창 엔진)에서 난 것은 neko-evt 로 넘어와 대리 조종기로 온다
 */
const h = vi.hoisted(() => ({ sch: { update: vi.fn(), react: vi.fn(), resetSession: vi.fn(), dispose: vi.fn(), log: () => [], layer: null } }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}), emit: vi.fn(async () => {}), emitTo: vi.fn(async () => {}) }));
vi.mock("./director/scheduler", async (orig) => ({
  ...(await orig<typeof import("./director/scheduler")>()),
  createScheduler: () => h.sch,
}));
vi.mock("../agent/walk/neko-drawing", () => ({ maybeDraw: vi.fn(async () => {}) }));
vi.mock("../agent/mind/neko-mind", () => ({ currentLean: () => null, loadMind: async () => ({ notes: [] }), noteActivity: vi.fn() }));
// 마당 자리: 감독이 쥔 조종기는 화면 창으로 넘기는 대리(remoteNeko) — 엔진 이벤트는 dispatchEvt 로 들어온다
const remote = vi.hoisted(() => ({ ctrl: null as unknown }));
vi.mock("./nekoHost", () => ({ useNekoController: () => remote.ctrl }));

import { createRemoteNeko, dispatchEvt } from "./remoteNeko";
import { recentDoings } from "./selfState";
import { useNekoDirector } from "./useNekoDirector";

function Host() {
  useNekoDirector({ activeId: "a", isDark: true, needs: { hunger: 80, play: 80 }, onPet: () => {}, onWandBite: () => {} });
  return null;
}

beforeEach(() => { localStorage.clear(); localStorage.setItem("nekodesk_weather_tz", "Asia/Seoul"); remote.ctrl = createRemoteNeko(vi.fn()); });
afterEach(cleanup);

describe("날기를 기억한다", () => {
  it("마당에서 날면(화면 창 → neko-evt → 대리) 최근 한 일에 탈것·상황 한 줄", async () => {
    render(<Host />);
    dispatchEvt({ ev: "fly", payload: { ride: "wings", why: "up" } });
    expect(await recentDoings()).toMatch(/^- \d\d:\d\d 날기: 못 닿는 높은 창 위로 날아 오름\(날개\)$/m);
  });

  it("화면 창은 fly 를 메인 창으로 넘긴다", () => {
    const src = readFileSync("src/neko/screen/NekoScreen.tsx", "utf8") as string;
    expect(src).toMatch(/const FORWARD: \(keyof NekoEvents\)\[\] = \[[^\]]*"fly"[^\]]*\];/);
  });
});
