// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

const settings = vi.hoisted(() => new Map<string, string>());
const order = vi.hoisted(() => ({ ran: [] as string[], fail: new Set<string>() }));
const step = (name: string) => async () => { order.ran.push(name); if (order.fail.has(name)) throw new Error(name); return null; };
vi.mock("../api/tauri", () => ({
  settingsApi: { get: async (k: string) => settings.get(k) ?? null, set: async (k: string, v: string) => void settings.set(k, v) },
  memoryApi: { forget: async () => ({ forgot: 0, purged: 0 }) },
}));
vi.mock("../agent/memory-tidy", () => ({ tidyMemories: () => step("tidy")() }));
vi.mock("../agent/heart-fold", () => ({ foldHeart: () => step("fold")() }));
vi.mock("../agent/neko-brain", () => ({ groupBrain: (_s?: unknown, o?: { first?: boolean }) => step(o?.first ? "first" : "brain")() }));
vi.mock("../stores/claudeBudget", () => ({ budgetBlockReason: () => null, autoBlockReason: () => null }));

import { firstBrain, tidyBlock, tidyNow } from "./memoryTidy";
import { useNekoApp } from "./director/stores";
import { useSettingsStore } from "../stores/settingsStore";

beforeEach(() => {
  settings.clear();
  useSettingsStore.setState({ llmUrl: "claude://claude-sonnet-5-5" });
  useNekoApp.setState({ feeding: null });
  order.ran = []; order.fail.clear();
});

describe("쉴 때 기억 정리의 때", () => {
  it("Claude·밥 안 먹음·오늘 처음·산책 아님일 때만. 켜고 끄는 설정은 없다 — 예전 꺼 둠 값은 안 본다", async () => {
    settings.set("memory_tidy", "off");
    localStorage.setItem("nekodesk_memory_tidy", "off");
    expect(await tidyBlock()).toBeNull();
    useSettingsStore.setState({ llmUrl: "http://localhost:8080" });
    expect(await tidyBlock()).toBe("Claude 프로필이 아님");
    useSettingsStore.setState({ llmUrl: "claude://claude-sonnet-5-5" });

    settings.set("neko_walk", JSON.stringify({ path: [[0, 0, Date.now() - 1000], [0, 0, Date.now() + 60_000]] }));
    expect(await tidyBlock()).toBe("산책 중");
    settings.set("neko_walk", JSON.stringify({ path: [[0, 0, 0], [0, 0, 1]] }));
    expect(await tidyBlock()).toBe("산책 보고를 기다리는 중");
    settings.set("neko_walk", JSON.stringify({ path: [[0, 0, 0], [0, 0, 1]], done: true }));
    expect(await tidyBlock()).toBeNull();

    settings.set("neko_memory_tidy_day", new Date().toDateString());
    expect(await tidyBlock()).toBe("오늘 이미 함");
  });

  it("기억 정리 → 속마음 굳히기 → 머릿속 묶기 차례로, 하나가 실패해도 나머지는 돈다. 기억 정리는 하루 한 번", async () => {
    order.fail = new Set(["tidy", "fold"]);
    await tidyNow();
    expect(order.ran).toEqual(["tidy", "fold", "brain"]);
    expect(useNekoApp.getState().feeding).toBeNull(); // 정리 동안만 밥
    order.ran = [];
    await tidyNow();
    expect(order.ran).toEqual(["fold", "brain"]);
  });

  it("산책 중이면 모델을 부르는 기억 정리·묶기는 쉬고, 굳히기는 제 조건을 본다", async () => {
    settings.set("neko_walk", JSON.stringify({ path: [[0, 0, Date.now() - 1000], [0, 0, Date.now() + 60_000]] }));
    await tidyNow();
    expect(order.ran).toEqual(["fold"]);
  });

  it("첫 묶기는 쉴 때를 기다리지 않는다 — 막는 조건(Claude·산책 등)은 같다", async () => {
    await firstBrain();
    expect(order.ran).toEqual(["first"]);
    order.ran = [];
    settings.set("neko_walk", JSON.stringify({ path: [[0, 0, Date.now() - 1000], [0, 0, Date.now() + 60_000]] }));
    await firstBrain();
    useSettingsStore.setState({ llmUrl: "http://localhost:8080" });
    settings.delete("neko_walk");
    await firstBrain();
    expect(order.ran).toEqual([]);
  });

  it("정리하며 먹는 밥은 네코를 깨우지 않는다", () => {
    useNekoApp.setState({ lastActiveAt: 5 });
    useNekoApp.getState().setFeeding(true, false);
    expect(useNekoApp.getState().feeding).not.toBeNull();
    expect(useNekoApp.getState().lastActiveAt).toBe(5);
    useNekoApp.getState().setFeeding(false);
  });
});
