import { describe, expect, it } from "vitest";
import { DEFAULT_APPEARANCE } from "../nekoStore";
import { coatSwatch, colorsText, lookText, summarizeAppearance } from "./summarize";

describe("summarizeAppearance", () => {
  it("털 색·무늬·눈·털·체형을 한 줄로", () => {
    expect(summarizeAppearance({ ...DEFAULT_APPEARANCE, patterns: ["tabby", "white"] })).toBe("크림 · 줄무늬 · 흰 반점 · 노란 눈 · 단모 · 보통 체형");
  });
  it("눈 모양은 동그란 눈이 아닐 때만 말한다", () => {
    expect(summarizeAppearance({ ...DEFAULT_APPEARANCE, eyeShape: "up" })).toContain("올라간 노란 눈");
    expect(summarizeAppearance({ ...DEFAULT_APPEARANCE, eyeShape: "chic", eye: "blue" })).toContain("시크한 파란 눈");
  });
  it("직접 고른 색은 그 색을 견본으로", () => {
    const a = { ...DEFAULT_APPEARANCE, coat: "custom" as const, color: "#5b8fd9" };
    expect(summarizeAppearance(a).startsWith("직접 고른 색")).toBe(true);
    expect(coatSwatch(a)).toBe("#5b8fd9");
    expect(coatSwatch(DEFAULT_APPEARANCE)).toBe("#ead2ac");
  });
  it("삼색 추가 색을 골랐으면 무늬 이름에 붙인다(자동이면 그대로)", () => {
    const cal = { ...DEFAULT_APPEARANCE, patterns: ["calico" as const] };
    expect(summarizeAppearance(cal)).toBe("크림 · 삼색 · 노란 눈 · 단모 · 보통 체형");
    expect(summarizeAppearance({ ...cal, alt: "black" })).toBe("크림 · 삼색(까망) · 노란 눈 · 단모 · 보통 체형");
    expect(summarizeAppearance({ ...cal, alt: "custom", altColor: "#3366cc" })).toContain("삼색(고른 색)");
    expect(colorsText({ ...cal, alt: "custom", altColor: "#3366cc" })).toContain("다른 얼룩 #3366cc");
  });
});

// 엔진이 구운 그림에서 가장 넓은 색과 같은 값(2026-12-04, 크롬에서 구워 세어 봄)
describe("색값(엔진이 칠하는 값)", () => {
  const a = { ...DEFAULT_APPEARANCE, eye: "yellow" as const };
  it.each([
    ["직접 고른 색 줄무늬", { coat: "custom", color: "#dccdf3", patterns: ["tabby"] }, "몸 #e3d7f5, 줄 #80778d, 눈 #f2cd3a, 눈동자 #141216"],
    ["무늬 없는 하양", { coat: "white", patterns: [], eye: "blue" }, "몸 #f2efe9, 눈 #8ec5ec, 눈동자 #141216"],
    ["까망 흰 반점", { coat: "black", patterns: ["white"] }, "몸 #161418, 흰 털 #f7f3ec, 눈 #f2cd3a, 눈동자 #141216"],
    ["삼색", { coat: "cheese", patterns: ["calico"] }, "몸 #e2984a, 다른 얼룩 #161418, 흰 털 #f7f3ec, 눈 #f2cd3a, 눈동자 #141216"],
    ["포인트 줄무늬", { coat: "cream", patterns: ["point", "tabby"] }, "몸 #f8f1e6, 끝(귀·얼굴·발·꼬리) #e6ceb2, 줄 #d3ab7e, 눈 #f2cd3a, 눈동자 #141216"],
  ])("%s", (_name, look, want) => {
    expect(colorsText({ ...a, ...(look as Partial<typeof a>) })).toBe(want);
  });
  it("글로 쓴 모습엔 귀·꼬리·다리와 색값이 다 있다", () => {
    expect(lookText({ ...a, coat: "gray", patterns: [], ear: "fold", tail: "fluffy", legs: "short" })).toMatch(/회색 .* · 접힌 귀 · 복슬 꼬리 · 짧은 다리 · 말랑함 \d+\/100 · 색값: 몸 #8f8b98, /);
  });
});
