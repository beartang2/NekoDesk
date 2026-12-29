// @vitest-environment jsdom
// ONE_SHOT 이 tool-registry(→ settingsStore 가 localStorage 를 읽는다)를 불러온다

import { describe, expect, it } from "vitest";
import { ONE_SHOT } from "./toolActivity";
import { applyFill, confidenceTilt, decay, fillsOf, habitStep, pickByNeeds, score, SOLO_KEYS, soloOdds, START, type Needs } from "./needs";
import type { NekoActivity } from "../engine/neko-engine";

const H = 3_600_000;
const sc = (s: Needs, k: string) => Math.round(score(s, fillsOf(k)) * 100) / 100;

describe("숨은 게이지(docs/neko-activity-mix.md 2부)", () => {
  it("점수는 문서 예 1·예 2 와 같다", () => {
    const ex1 = { energy: 80, curiosity: 40, clean: 70, affection: 60 };
    expect([sc(ex1, "climb"), sc(ex1, "butterfly"), sc(ex1, "dig"), sc(ex1, "window"), sc(ex1, "yarn"), sc(ex1, "reading"), sc(ex1, "draw")])
      .toEqual([2.62, 2.44, 2.26, 2.24, 1.99, 1.9, 1.72]);
    expect([sc(ex1, "groom"), sc(ex1, "box"), sc(ex1, "music"), sc(ex1, "knead"), sc(ex1, "snack"), sc(ex1, "stretch")])
      .toEqual([1.36, 1.36, 0.98, 0.83, 0.69, 0.64]);
    const ex2 = { energy: 15, curiosity: 80, clean: 30, affection: 20 };
    expect([sc(ex2, "groom"), sc(ex2, "knead"), sc(ex2, "stretch"), sc(ex2, "music"), sc(ex2, "reading"), sc(ex2, "window"), sc(ex2, "box")])
      .toEqual([3.7, 2.19, 1.42, 1.37, 1.33, 1.28, 1.27]);
    expect([sc(ex2, "dig"), sc(ex2, "draw"), sc(ex2, "snack"), sc(ex2, "yarn"), sc(ex2, "butterfly"), sc(ex2, "climb")])
      .toEqual([0.91, 0.85, 0.48, 0.19, 0.1, 0.1]);
  });

  it("깨어 있으면 줄고(애정은 외로울 때만), 졸면·자면 기운이 찬다", () => {
    expect(decay(START, H, "awake")).toEqual({ energy: 66, curiosity: 60, clean: 66, affection: 62 });
    expect(decay(START, H, "awake", false).affection).toBe(70);
    const tired = { ...START, energy: 10 };
    expect(decay(tired, H, "dozing").energy).toBe(50);
    expect(decay(tired, H, "sleeping").energy).toBe(90);
    expect(decay(START, H, "sleeping").energy).toBe(100); // 100 에서 멈춤
    expect(decay({ ...START, curiosity: 5 }, 2 * H, "awake").curiosity).toBe(0); // 깨어 있을 땐 0까지
  });

  it("꺼져 있던 동안: 기운은 차고, 나머지는 바닥에서 멈춘다(이미 바닥 아래면 그대로)", () => {
    const s = decay(START, 24 * H, "off");
    expect(s).toEqual({ energy: 100, curiosity: 30, clean: 40, affection: 30 });
    expect(decay({ ...START, curiosity: 10 }, 24 * H, "off").curiosity).toBe(10);
  });

  it("채움은 1분마다 나눠 넣고(3분 = 한 번), 한 번짜리는 끝날 때 한 번에", () => {
    const one = applyFill(START, fillsOf("window"), 1);
    expect(one.curiosity).toBeCloseTo(70 + 25 / 3);
    expect(applyFill(START, fillsOf("groom")).clean).toBe(100);
    expect(applyFill(START, fillsOf("typing")).energy).toBe(67);
  });

  it("최근 활동은 빼고, 놓인 선물이 없으면 선물 놀이도 없고, 있어도 덤은 없다", () => {
    const keys = (o: Parameters<typeof soloOdds>[1]) => soloOdds(START, o).map((x) => x.key);
    expect(keys({ last: "window", hasGifts: false })).not.toContain("window");
    expect(keys({ last: "window", recent: ["giftplay"], hasGifts: true })).not.toContain("giftplay"); // 사이에 하나 끼고도 안 한다
    expect(keys({ last: null, hasGifts: false })).not.toContain("giftplay");
    // 창 탐험은 갈 창이 있을 때만(화면 모드)
    expect(keys({ last: null, hasGifts: false })).not.toContain("tower");
    expect(keys({ last: null, hasGifts: false, towerOk: true })).toContain("tower");
    const odds = soloOdds(START, { last: null, hasGifts: true });
    const p = (k: string) => odds.find((x) => x.key === k)!.p;
    expect(p("giftplay") / p("draw")).toBeCloseTo(score(START, fillsOf("giftplay")) / score(START, fillsOf("draw")));
    expect(odds.reduce((a, b) => a + b.p, 0)).toBeCloseTo(1);
    expect(SOLO_KEYS).toEqual(expect.arrayContaining(["dig", "gaze", "groom", "knead", "window"]));
    // r 로 고른다
    expect(pickByNeeds(START, { last: null, hasGifts: false }, 0)).toBe(odds.filter((x) => x.key !== "giftplay")[0].key);
  });

  it("기울기: 네코가 좋아한다는 건 더, 질렸다는 건 덜 고른다(나머지 비율은 그대로)", () => {
    const base = soloOdds(START, { last: null, hasGifts: true, furniture: ["box"] });
    const lean = soloOdds(START, { last: null, hasGifts: true, furniture: ["box"], like: ["window"], tired: ["box"] });
    const p = (o: typeof base, k: string) => o.find((x) => x.key === k)!.p;
    expect(p(lean, "window") / p(lean, "groom")).toBeCloseTo((p(base, "window") / p(base, "groom")) * 1.6);
    expect(p(lean, "box") / p(lean, "groom")).toBeCloseTo((p(base, "box") / p(base, "groom")) * 0.5);
  });

  it("놀이 게이지: 심심하면 뛰노는 놀이(털실·선물), 차 있으면 다른 걸 더 고른다", () => {
    const p = (play: number, k: string) => soloOdds(START, { last: null, hasGifts: true, play }).find((x) => x.key === k)!.p;
    expect(p(40, "yarn")).toBeGreaterThan(p(95, "yarn"));
    expect(p(40, "giftplay")).toBeGreaterThan(p(95, "giftplay"));
    expect(p(95, "groom")).toBeGreaterThan(p(40, "groom"));
  });

  it("선물이 놓여 있어도 선물 놀이가 혼자 놀기를 차지하지 않는다(0.1.19): 하루 중 30% 아래, 연달아(사이 하나 끼고도) 안 나온다", () => {
    let s = { ...START }, last: NekoActivity | null = null, older: NekoActivity | null = null, seed = 11;
    const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    let gift = 0, picks = 0, again = 0;
    for (let i = 0; i < 300; i++) {
      const play = 40 + 60 * rand();
      const k = pickByNeeds(s, { last, recent: older ? [older] : [], hasGifts: true, play }, rand());
      if (k === last || k === older) again++;
      older = last; last = k; picks++; if (k === "giftplay") gift++;
      s = decay(applyFill(s, fillsOf(k), 3), 3 * 60_000, "awake");
    }
    expect(gift / picks).toBeLessThan(0.3);
    expect(again).toBe(0);
  });

  it("가상 하루 8시간: 한 활동이 30% 를 넘지 않고, 게이지가 바닥에 붙어 있지 않다", () => {
    let s = { ...START }, last: NekoActivity | null = null, seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const count = new Map<string, number>();
    let picks = 0, stuck = 0, minutes = 0;
    while (minutes < 8 * 60) {
      // 쉬다가(약 1.5분) 혼자 논다. 한 번짜리는 짧게, 나머지는 약 3분
      s = decay(s, 1.5 * 60_000, "awake"); minutes += 1.5;
      const k = pickByNeeds(s, { last, hasGifts: false }, rand());
      last = k; picks++; count.set(k, (count.get(k) ?? 0) + 1);
      const stay = ONE_SHOT.has(k) ? 0.3 : 3;
      s = decay(applyFill(s, fillsOf(k), ONE_SHOT.has(k) ? 3 : stay), stay * 60_000, "awake"); minutes += stay;
      if (Object.values(s).some((v) => v <= 0)) stuck++;
    }
    const top = Math.max(...count.values()) / picks;
    expect(top).toBeLessThan(0.3);
    expect(stuck / picks).toBeLessThan(0.1);
  });

  it("가구 놀이는 그 가구가 놓였을 때만, 조명은 켜고 끌 까닭이 있을 때만, 상자 놀이도 상자 가구로(docs/neko-furniture.md §3)", () => {
    const keys = (o: Parameters<typeof soloOdds>[1]) => soloOdds(START, o).map((x) => x.key);
    const none = keys({ last: null, hasGifts: false });
    for (const k of ["lamp", "cattower", "wheel", "sofa", "box"]) expect(none).not.toContain(k);
    const some = keys({ last: null, hasGifts: false, furniture: ["sofa", "wheel", "lamp", "box"], lampWant: false });
    expect(some).toEqual(expect.arrayContaining(["sofa", "wheel", "box"]));
    expect(some).not.toContain("lamp");
    expect(some).not.toContain("cattower");
    expect(keys({ last: null, hasGifts: false, furniture: ["lamp"], lampWant: true })).toContain("lamp");
  });
});

describe("자신감 기울기(docs/neko-activity-mix.md §2.10)", () => {
  const where = { last: null, hasGifts: false };
  const done = { yarn: 10, groom: 1 };
  const odds = (confidence: number) => Object.fromEntries(soloOdds(START, { ...where, confidence, done }).map((o) => [o.key, o.p]));

  it("높으면 덜 해 본 놀이, 낮으면 늘 하던 놀이 쪽으로, 50 이면 그대로", () => {
    expect(confidenceTilt("yarn", { confidence: 100, done })).toBeLessThan(1);
    expect(confidenceTilt("groom", { confidence: 100, done })).toBeGreaterThan(1);
    expect(confidenceTilt("yarn", { confidence: 0, done })).toBeGreaterThan(1);
    expect(confidenceTilt("yarn", { confidence: 50, done })).toBe(1);
    expect(confidenceTilt("yarn", { confidence: 90 })).toBe(1); // 고른 셈이 없으면 그대로
    expect(odds(90).yarn / odds(90).groom).toBeLessThan(odds(10).yarn / odds(10).groom);
  });

  it("고른 셈은 오래될수록 옅어진다", () => {
    let d: Record<string, number> = {};
    d = habitStep(d, "yarn");
    for (let i = 0; i < 20; i++) d = habitStep(d, "groom");
    expect(d.groom).toBeGreaterThan(d.yarn);
    expect(d.yarn).toBeLessThan(1);
  });
});
