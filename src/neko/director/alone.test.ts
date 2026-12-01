import { describe, expect, it } from "vitest";
import { aloneStep, makeUp, shouldSulk, soloGain, soloWait, SOLO_CAP, SULK_AFTER_MS, sulkWhere } from "./alone";

const MIN = 60_000;

describe("혼자 놀아 채우기·삐짐(docs/neko-activity-mix.md §2.9)", () => {
  it("혼자서는 놀이 50 까지만 채운다", () => {
    expect(soloGain(10, 0)).toBe(6);
    expect(soloGain(47, 0)).toBe(3); // 50 을 안 넘게
    expect(soloGain(SOLO_CAP, 0)).toBe(0);
    expect(soloGain(80, 0)).toBe(0);
  });

  it("혼자 논 시간이 길수록 덜 찬다(삐질 때쯤 0)", () => {
    const at = (min: number) => soloGain(10, min * MIN);
    expect(at(0)).toBeGreaterThan(at(20));
    expect(at(20)).toBeGreaterThan(at(45));
    expect(at(60)).toBe(0);
  });

  it("놀이가 낮을수록 자주 혼자 논다", () => {
    const base = [45_000, 120_000] as const;
    expect(soloWait(60, base)).toEqual([45_000, 120_000]);
    expect(soloWait(0, base)[1]).toBeLessThan(soloWait(30, base)[1]);
    expect(soloWait(0, base)).toEqual([18_000, 48_000]);
  });

  it("혼자 논 시간 1시간이 넘고 놀이가 50 아래면 삐진다 — 놀이가 낮기만 해서는 안 삐진다", () => {
    expect(shouldSulk(SULK_AFTER_MS - 1, 5)).toBe(false);
    expect(shouldSulk(SULK_AFTER_MS, 40)).toBe(true);
    expect(shouldSulk(SULK_AFTER_MS * 2, 60)).toBe(false); // 사용자가 놀아 준 만큼 차 있으면 안 삐진다
  });

  it("앱이 꺼져 있던 시간·자던 시간은 안 센다", () => {
    expect(aloneStep(0, MIN, MIN, true)).toBe(MIN);
    expect(aloneStep(MIN, 3 * 3_600_000, MIN, true)).toBe(2 * MIN); // 맥이 세 시간 잤다 → 틱 하나만
    expect(aloneStep(MIN, MIN, MIN, false)).toBe(MIN); // 졸거나 자는 동안
  });

  it("삐진 뒤 같이 놀자고 합쳐 3번이면 풀린다", () => {
    let t = 0;
    const seen: boolean[] = [];
    for (let i = 0; i < 3; i++) { const m = makeUp(t); t = m.tries; seen.push(m.done); }
    expect(seen).toEqual([false, false, true]);
  });

  it("삐질 자리: 들어갈 가구가 있으면 가끔 그 안, 없으면 늘 구석", () => {
    expect(sulkWhere({ box: false, inside: false }, 0)).toBe("sulk");
    expect(sulkWhere({ box: true, inside: false }, 0.1)).toBe("box");
    expect(sulkWhere({ box: true, inside: true }, 0.3)).toBe("fhide");
    expect(sulkWhere({ box: true, inside: true }, 0.9)).toBe("sulk");
  });
});
