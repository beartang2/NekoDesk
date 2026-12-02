// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

/** 산책 선물의 무게(docs/neko-gifts.md §0): 1000번 모이기·선호 범위·기울기·사용자 반응 */
const h = vi.hoisted(() => ({ set: new Map<string, string>() }));
vi.mock("../api/tauri", () => ({
  settingsApi: { get: async (k: string) => h.set.get(k) ?? null, set: async (k: string, v: string) => void h.set.set(k, v) },
  giftsApi: { add: async () => {}, patch: async () => {}, remove: async () => {} },
}));

import {
  afterGift, applyFeedback, emptyBias, giftFeedback, KIND_BASE, kindTilt, parseBias, pickPlace, planGift, PREF, shares, SIZE_BASE, sizeTilt,
  type GiftBias, type GiftSize, type Mood,
} from "./gift-bias";
import { __resetConfidence, nekoConfidence } from "../neko/confidence";
import type { GiftKind } from "./walk";

const ALL: Record<GiftKind, boolean> = { trinket: true, place: true, weather: true, link: true, memory: true, drawing: true, game: true, furniture: true, program: false };
const CALM: Mood = { energy: 50, curiosity: 50, affection: 50, confidence: 50 };
/** 시드 난수(mulberry32) — 늘 같은 1000번 */
function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
type Chooser = (c: GiftKind[], rand: () => number) => GiftKind;
function walk1000(choose: Chooser, mood: Mood = CALM, seed = 7, avail: Record<GiftKind, boolean> = ALL) {
  const rand = seeded(seed);
  let b: GiftBias = emptyBias();
  const kinds: Partial<Record<GiftKind, number>> = {}, sizes: Partial<Record<GiftSize, number>> = {};
  let objects = 0;
  for (let i = 0; i < 1000; i++) {
    const p = planGift(b, avail, mood, rand);
    expect(new Set(p.candidates).size).toBe(p.candidates.length); // 같은 건 두 번 안 뽑는다
    expect(p.candidates.length).toBeGreaterThanOrEqual(2);
    const kind = choose(p.candidates, rand);
    const object = kind === "trinket" || kind === "place";
    b = afterGift(b, avail, kind, object ? { size: p.size } : {});
    kinds[kind] = (kinds[kind] ?? 0) + 1;
    if (object) { sizes[p.size] = (sizes[p.size] ?? 0) + 1; objects++; }
  }
  return { kinds, sizes, objects, b };
}
const target = shares(KIND_BASE, {}, (k) => ALL[k]);
const sizeTarget = shares(SIZE_BASE, {}, () => true);

beforeEach(() => { h.set.clear(); __resetConfidence(); });

describe("1000번 산책이면 목표 비율로 모인다(횟수 제한 없이)", () => {
  it.each<[string, Chooser]>([
    ["후보 중 아무거나 고르는 네코", (c, r) => c[Math.floor(r() * c.length)]],
    ["주운 것을 유난히 좋아하는 네코(후보에 있으면 늘 그것)", (c, r) => (c.includes("trinket") ? "trinket" : c[Math.floor(r() * c.length)])],
    ["늘 첫 후보(코드가 먼저 뽑은 것)", (c) => c[0]],
  ])("%s", (_name, choose) => {
    const { kinds, sizes, objects } = walk1000(choose);
    for (const k of Object.keys(target) as GiftKind[]) expect(Math.abs((kinds[k] ?? 0) / 1000 - target[k]!)).toBeLessThan(0.02);
    expect(Math.abs((kinds.furniture ?? 0) / 1000 - 0.1)).toBeLessThan(0.02); // 가구는 산책 10번에 1번쯤
    for (const s of ["small", "medium", "large"] as GiftSize[]) expect(Math.abs((sizes[s] ?? 0) / objects - sizeTarget[s]!)).toBeLessThan(0.03);
  });

  it("만든 프로그램을 줄 수 있으면(맥) 몫 5 — 산책 4~5번에 1번쯤(22.5%), 다른 종류는 그만큼 줄어 같은 비율로", () => {
    const avail = { ...ALL, program: true };
    const t = shares(KIND_BASE, {}, (k) => avail[k]);
    expect(t.program).toBeCloseTo(5 / 22.2, 3);
    const { kinds } = walk1000((c, r) => c[Math.floor(r() * c.length)], CALM, 7, avail);
    for (const k of Object.keys(t) as GiftKind[]) expect(Math.abs((kinds[k] ?? 0) / 1000 - t[k]!)).toBeLessThan(0.02);
  });

  it("게이지·자신감 기울기는 이번 뽑기만 기울이고 평균 비율은 그대로 모인다", () => {
    const { kinds } = walk1000((c, r) => c[Math.floor(r() * c.length)], { energy: 100, curiosity: 100, affection: 0, confidence: 100 });
    for (const k of Object.keys(target) as GiftKind[]) expect(Math.abs((kinds[k] ?? 0) / 1000 - target[k]!)).toBeLessThan(0.025);
  });

  it("줄 수 없는 종류는 후보에 없고, 그 몫은 줄 수 있는 것끼리 나눈다", () => {
    const some = { ...ALL, place: false, drawing: false, weather: false };
    let b = emptyBias();
    const rand = seeded(3);
    for (let i = 0; i < 200; i++) {
      const p = planGift(b, some, CALM, rand);
      expect(p.candidates.some((k) => !some[k])).toBe(false);
      b = afterGift(b, some, p.candidates[0]);
    }
    expect(b.debt.place).toBeUndefined();
  });
});

describe("선호(사용자 반응) — 범위를 막는다", () => {
  it("놓거나 놀면 그 종류·크기 선호가 오르고 지우면 내린다. 0.5~2배를 안 넘는다. 모르는 선물은 안 센다", () => {
    let b = afterGift(emptyBias(), ALL, "trinket", { size: "large", id: "g1" });
    for (let i = 0; i < 30; i++) b = applyFeedback(b, "g1", 1)!;
    expect(b.pref.trinket).toBe(PREF.max);
    expect(b.sizePref.large).toBe(PREF.max);
    for (let i = 0; i < 60; i++) b = applyFeedback(b, "g1", -1)!;
    expect(b.pref.trinket).toBe(PREF.min);
    expect(applyFeedback(b, "모름", 1)).toBeNull();
    // 선호는 목표 몫을 옮긴다(학습) — 한쪽으로 영영 쏠리지 않게 0.5~2배 안에서
    expect(shares(KIND_BASE, { trinket: 2 }, (k) => ALL[k]).trinket).toBeGreaterThan(target.trinket!);
    expect(shares(KIND_BASE, { trinket: 2 }, (k) => ALL[k]).trinket).toBeLessThan(2 * target.trinket!);
  });

  it("선호가 오른 종류는 1000번 뒤 비율도 오른다(옮긴 목표로 모인다)", () => {
    const rand = seeded(11);
    let b: GiftBias = { ...emptyBias(), pref: { furniture: 2 } };
    let n = 0;
    for (let i = 0; i < 1000; i++) {
      const p = planGift(b, ALL, CALM, rand);
      const k = p.candidates[Math.floor(rand() * p.candidates.length)];
      b = afterGift(b, ALL, k);
      if (k === "furniture") n++;
    }
    expect(Math.abs(n / 1000 - shares(KIND_BASE, { furniture: 2 }, (k) => ALL[k]).furniture!)).toBeLessThan(0.02);
  });

  it("giftFeedback: 저장된 무게에 적고 자신감도 움직인다(어느 선물이든)", async () => {
    h.set.set("neko_gift_bias", JSON.stringify(afterGift(emptyBias(), ALL, "place", { size: "medium", id: "g2" })));
    giftFeedback("g2", 1);
    await vi.waitFor(() => expect(parseBias(h.set.get("neko_gift_bias")!).pref.place).toBeCloseTo(PREF.step));
    expect(nekoConfidence()).toBeGreaterThan(50);
    giftFeedback("남의 선물", -1);
    await vi.waitFor(() => expect(nekoConfidence()).toBeLessThan(53));
    expect(parseBias(h.set.get("neko_gift_bias")!).pref.place).toBeCloseTo(PREF.step);
  });
});

describe("기울기(조금만)", () => {
  it("호기심 → 가 본 곳·읽을거리, 애정 낮음 → 기억·놀이, 기운 → 가구·큰 것. 1.25배를 안 넘는다", () => {
    const b = emptyBias();
    const t = kindTilt({ energy: 100, curiosity: 100, affection: 0, confidence: 50 }, { ...b, given: Object.fromEntries(Object.keys(ALL).map((k) => [k, 1])) });
    expect([t.place, t.link, t.memory, t.game, t.furniture]).toEqual([1.25, 1.25, 1.25, 1.25, 1.25]);
    expect(t.trinket).toBe(1);
    expect(sizeTilt({ ...CALM, energy: 100 }, b)).toMatchObject({ large: 1.25, small: 1 });
  });

  it("자신감이 높으면 안 해 본 쪽, 낮으면 반응 좋았던 쪽", () => {
    const b: GiftBias = { ...emptyBias(), given: { trinket: 9 }, pref: { trinket: 2 } };
    const hi = kindTilt({ ...CALM, confidence: 100 }, b), lo = kindTilt({ ...CALM, confidence: 0 }, b);
    expect(hi.weather).toBeGreaterThan(hi.trinket!); // 한 번도 안 가져간 것
    expect(lo.trinket).toBeGreaterThan(lo.weather!); // 선호가 큰 것
  });

  it("기념품 장소: 자신감이 높으면 아직 안 가 본 곳 쪽으로", () => {
    const places = [{ name: "가 본 곳", category: "", lat: 0, lon: 0 }, { name: "처음", category: "", lat: 0, lon: 0 }];
    const b = { ...emptyBias(), places: ["가 본 곳"] };
    const rand = seeded(5);
    const n = (c: number) => Array.from({ length: 400 }, () => pickPlace(places, b, c, rand).name).filter((x) => x === "처음").length;
    expect(n(100)).toBeGreaterThan(260);
    expect(Math.abs(n(50) - 200)).toBeLessThan(50);
  });
});

it("저장된 값은 아는 칸만, 범위 안으로 읽는다(옛 값·망가진 값)", () => {
  const b = parseBias(JSON.stringify({ debt: { trinket: 99, nope: 1 }, pref: { place: 9, link: "x" }, origin: { a: { kind: "furniture" }, b: { kind: "옛것" } }, future: 1 }));
  expect(b.debt).toEqual({ trinket: 5 });
  expect(b.pref).toEqual({ place: PREF.max });
  expect(b.origin).toEqual({ a: { kind: "furniture" } });
  expect(parseBias("{망가짐")).toEqual(emptyBias());
});

it("선물함: 처음 꺼내 놓을 때·지울 때만 세고(옮기기는 안 센다), 갖고 논 것은 같은 선물 6시간에 한 번", async () => {
  const { useNekoGifts } = await import("../neko/gifts");
  h.set.set("neko_gift_bias", JSON.stringify(afterGift(emptyBias(), ALL, "trinket", { size: "small", id: "g" })));
  useNekoGifts.setState({ gifts: [{ id: "g", at: "2026-12-01T00:00:00Z", title: "t", body: "", shape: null } as never] });
  const pref = () => parseBias(h.set.get("neko_gift_bias")!).pref.trinket ?? 1;
  useNekoGifts.getState().place("g", "auto", "sidebar");
  await vi.waitFor(() => expect(pref()).toBeCloseTo(PREF.step));
  useNekoGifts.getState().place("g", { surface: "floor", u: 0.7 });
  useNekoGifts.getState().played("g", 1_000);
  useNekoGifts.getState().played("g", 2_000); // 6시간 안 — 안 센다
  await vi.waitFor(() => expect(pref()).toBeCloseTo(PREF.step ** 2));
  useNekoGifts.getState().remove("g");
  await vi.waitFor(() => expect(pref()).toBeCloseTo(PREF.step));
});
