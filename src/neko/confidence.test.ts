// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

/** 자신감(docs/neko-gifts.md §0): 앱에서 일어난 일만, 0~100, 가만히 두면 50 으로 */
const h = vi.hoisted(() => ({ set: new Map<string, string>() }));
vi.mock("../api/tauri", () => ({
  settingsApi: { get: async (k: string) => h.set.get(k) ?? null, set: async (k: string, v: string) => void h.set.set(k, v) },
}));

import { __resetConfidence, CONFIDENCE, decayed, giftFeedback, nekoConfidence, nudgeConfidence, parseConfidence } from "./confidence";

const DAY = 86_400_000;
beforeEach(() => { h.set.clear(); __resetConfidence(); });

describe("자신감", () => {
  it("오르내리고 0~100 을 안 넘는다. 맞추는 키에 시각과 함께 적는다", async () => {
    const t = 1_000_000;
    await nudgeConfidence(CONFIDENCE.approve, t);
    expect(nekoConfidence(t)).toBe(52);
    for (let i = 0; i < 40; i++) await nudgeConfidence(CONFIDENCE.giftUp, t);
    expect(nekoConfidence(t)).toBe(100);
    for (let i = 0; i < 60; i++) await nudgeConfidence(CONFIDENCE.giftDown, t);
    expect(nekoConfidence(t)).toBe(0);
    expect(parseConfidence(h.set.get("neko_confidence")!)).toEqual({ v: 0, at: t });
  });

  it("가만히 두면 이틀마다 50 과의 거리가 반으로 — 쓰지 않고 읽을 때 계산한다", () => {
    expect(decayed({ v: 90, at: 0 }, 2 * DAY)).toBeCloseTo(70);
    expect(decayed({ v: 10, at: 0 }, 4 * DAY)).toBeCloseTo(40);
    expect(decayed({ v: 90, at: 0 }, 60 * DAY)).toBeCloseTo(50);
  });

  it("다른 기기가 올린 값 위에 얹는다(지금 저장된 값을 다시 읽고)", async () => {
    h.set.set("neko_confidence", JSON.stringify({ v: 80, at: 0 }));
    await nudgeConfidence(CONFIDENCE.stop, 0);
    expect(nekoConfidence(0)).toBe(78);
    expect(parseConfidence("{망가짐")).toBeNull();
  });

  it("선물 반응(놓음·놀았음 +1, 지움 −1)은 자신감만 움직인다 — 선물 무게(neko_gift_bias)는 더 안 쓴다", async () => {
    giftFeedback(1);
    await vi.waitFor(() => expect(nekoConfidence()).toBeCloseTo(50 + CONFIDENCE.giftUp, 2));
    giftFeedback(-1);
    await vi.waitFor(() => expect(nekoConfidence()).toBeCloseTo(50 + CONFIDENCE.giftUp + CONFIDENCE.giftDown, 2));
    expect(h.set.has("neko_gift_bias")).toBe(false);
  });
});
