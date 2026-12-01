import { beforeEach, describe, expect, it } from "vitest";
import { __resetFeeling, feelingTarget, HOLD_MS, nekoFeeling, nextFeeling, stepFeeling, type FeelingIn } from "./feeling";
import { useDevTools } from "./devTools";

/** 기분(neko/feeling): 있는 게이지로 계산, 우선순위·히스테리시스·천천히 바뀌기 */
const MIN = 60_000;
const base: FeelingIn = { hunger: 50, play: 50, energy: 60, affection: 50, confidence: 50, aloneMs: 0, sulk: false, playedAgoMs: Infinity };
const x = (o: Partial<FeelingIn>): FeelingIn => ({ ...base, ...o });

beforeEach(() => { __resetFeeling(); useDevTools.setState({ forceFeeling: null }); });

describe("층 우선순위(여럿이 맞으면 앞의 것)", () => {
  it("삐짐 > 들뜸 > 외로움 > 소심함 > 편안 > 평소", () => {
    const all = x({ sulk: true, playedAgoMs: 0, aloneMs: 40 * MIN, confidence: 10, hunger: 90, play: 90, affection: 90 });
    expect(feelingTarget(all)).toBe("sulky");
    expect(feelingTarget({ ...all, sulk: false })).toBe("excited");
    expect(feelingTarget({ ...all, sulk: false, playedAgoMs: Infinity })).toBe("lonely");
    expect(feelingTarget({ ...all, sulk: false, playedAgoMs: Infinity, aloneMs: 0 })).toBe("timid");
    expect(feelingTarget({ ...all, sulk: false, playedAgoMs: Infinity, aloneMs: 0, confidence: 50 })).toBe("content");
    expect(feelingTarget(base)).toBe("calm");
  });

  it("외로움은 혼자 논 시간이 길거나 놀이·애정이 낮을 때, 들뜸은 방금 같이 놀았고 기운이 있을 때", () => {
    expect(feelingTarget(x({ play: 20 }))).toBe("lonely");
    expect(feelingTarget(x({ affection: 20 }))).toBe("lonely");
    expect(feelingTarget(x({ playedAgoMs: MIN }))).toBe("excited");
    expect(feelingTarget(x({ playedAgoMs: MIN, energy: 20 }))).toBe("calm"); // 지쳤으면 안 들뜬다
  });
});

describe("히스테리시스 — 문턱 언저리에서 오락가락하지 않는다", () => {
  it("소심함은 자신감 30 아래에서 들고, 38 이 넘어야 난다", () => {
    expect(feelingTarget(x({ confidence: 34 }))).toBe("calm");
    expect(feelingTarget(x({ confidence: 34 }), "timid")).toBe("timid");
    expect(feelingTarget(x({ confidence: 39 }), "timid")).toBe("calm");
  });

  it("편안은 머물 때 문턱이 낮다, 외로움(혼자 논 시간)은 30분에 들고 20분 아래로 가야 난다", () => {
    const ok = x({ hunger: 55, play: 50, affection: 55 });
    expect(feelingTarget(ok)).toBe("calm");
    expect(feelingTarget(ok, "content")).toBe("content");
    expect(feelingTarget(x({ aloneMs: 25 * MIN }))).toBe("calm");
    expect(feelingTarget(x({ aloneMs: 25 * MIN }), "lonely")).toBe("lonely");
  });
});

describe("천천히 바뀐다", () => {
  it("한 기분이 3분 이어진 뒤에만 다른 기분으로", () => {
    let f = nextFeeling(null, x({ hunger: 90, play: 90, affection: 90 }), 0);
    expect(f.f).toBe("content");
    f = nextFeeling(f, x({ confidence: 10 }), HOLD_MS - 1);
    expect(f).toEqual({ f: "content", since: 0 });
    f = nextFeeling(f, x({ confidence: 10 }), HOLD_MS);
    expect(f).toEqual({ f: "timid", since: HOLD_MS });
  });

  it("삐짐에 들고 날 때와 방금 같이 논 들뜸은 바로", () => {
    let f = nextFeeling(null, base, 0);
    f = nextFeeling(f, x({ sulk: true }), 1);
    expect(f.f).toBe("sulky");
    f = nextFeeling(f, x({ playedAgoMs: 0 }), 2); // 풀리며 같이 놀았다
    expect(f.f).toBe("excited");
    f = nextFeeling(f, x({ sulk: true }), 3);
    expect(f.f).toBe("sulky");
    f = nextFeeling(f, base, 4);
    expect(f.f).toBe("calm");
  });
});

it("지금 기분: 계산 전엔 평소, 개발자 칸 강제가 켜지면 그 기분", () => {
  expect(nekoFeeling()).toBe("calm");
  expect(stepFeeling(x({ play: 10 }), 0)).toBe("lonely");
  useDevTools.setState({ forceFeeling: "excited" });
  expect(nekoFeeling()).toBe("excited");
  expect(stepFeeling(x({ play: 10 }), 1)).toBe("excited");
  useDevTools.setState({ forceFeeling: null });
  expect(nekoFeeling()).toBe("lonely");
});
