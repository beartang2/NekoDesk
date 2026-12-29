// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { hourInZone, setTimeZone } from "../../lib/time";
import { fillsOf, soloOdds, START } from "./needs";
import { napChance, napMs, rhythmAt, rhythmTilt } from "./rhythm";

/** 하루 리듬(docs/neko-activity-mix.md §2.12) */
const NOON = 14, DUSK = 18.5, DAWN = 6.5, NIGHT = 2;

describe("하루 리듬", () => {
  it("새벽·해질녘은 활발하고, 한낮·깊은 밤은 졸리다", () => {
    for (const lively of [DAWN, DUSK]) for (const sleepy of [NOON, NIGHT]) {
      expect(rhythmAt(lively).lively).toBeGreaterThan(1);
      expect(rhythmAt(sleepy).lively).toBeLessThan(1);
      expect(rhythmAt(sleepy).drowsy).toBeGreaterThan(5 * rhythmAt(lively).drowsy);
    }
  });

  it("1분 사이에 갑자기 달라지지 않는다(자정도)", () => {
    for (let m = 0; m < 24 * 60; m++) {
      const a = rhythmAt(m / 60), b = rhythmAt((m + 1) / 60);
      expect(Math.abs(a.lively - b.lively)).toBeLessThan(0.01);
      expect(Math.abs(a.drowsy - b.drowsy)).toBeLessThan(0.01);
    }
    expect(rhythmAt(24)).toEqual(rhythmAt(0));
  });

  it("같은 욕구라도 해질녘엔 뛰노는 놀이, 한낮엔 쉬는 놀이가 더 뽑힌다", () => {
    const share = (hour: number, sign: 1 | -1) => soloOdds(START, { last: null, hasGifts: false, lively: rhythmAt(hour).lively })
      .filter((o) => Math.sign(fillsOf(o.key)?.energy ?? 0) === sign).reduce((n, o) => n + o.p, 0);
    expect(share(DUSK, -1)).toBeGreaterThan(share(NOON, -1) * 1.4);
    expect(share(NOON, 1)).toBeGreaterThan(share(DUSK, 1) * 1.4);
  });

  it("기운과 상관없는 놀이와 시각을 모를 때는 그대로", () => {
    expect(rhythmTilt(0, 0.5)).toBe(1);
    expect(rhythmTilt(-25)).toBe(1);
    expect(soloOdds(START, { last: null, hasGifts: false })).toEqual(soloOdds(START, { last: null, hasGifts: false, lively: 1 }));
  });

  it("낮잠은 졸린 때일수록, 지칠수록 잘 고른다. 기운이 가득하면 안 잔다", () => {
    expect(napChance(NOON, 50)).toBeGreaterThan(5 * napChance(DUSK, 50));
    expect(napChance(NOON, 10)).toBeGreaterThan(napChance(NOON, 60));
    expect(napChance(NOON, 100)).toBe(0);
    // 가장 졸리고 기운이 바닥이어도 놀 거리를 고를 때 넷에 한 번 — 내리 자지 않는다
    expect(napChance(NOON, 0)).toBeLessThanOrEqual(0.25);
  });

  it("낮잠은 20~40분", () => {
    expect([napMs(0), napMs(1)]).toEqual([20 * 60_000, 40 * 60_000]);
  });
});

describe("지금 몇 시(날씨 위치의 시간대)", () => {
  afterEach(() => setTimeZone(undefined));
  it("맥의 시간대가 아니라 고양이가 사는 곳의 시각", () => {
    const t = new Date("2026-12-29T05:30:00Z");
    setTimeZone("Asia/Seoul");
    expect(hourInZone(t)).toBe(14.5);
    setTimeZone("America/New_York");
    expect(hourInZone(t)).toBe(0.5);
  });
});
