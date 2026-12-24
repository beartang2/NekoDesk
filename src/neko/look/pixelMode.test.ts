import { describe, expect, it } from "vitest";
import { DEFAULT_APPEARANCE, normalizeAppearance, pixelOf } from "../nekoStore";
import { lookText, pixelText } from "./summarize";

describe("픽셀 모드 설정(외형과 같이 저장)", () => {
  it("기본은 꺼져 있고, 켠 값·도트 크기는 그대로 남는다. 모르는 값은 기본으로", () => {
    expect(normalizeAppearance({})).toMatchObject({ pixel: false, pixelSize: "normal" });
    expect(normalizeAppearance({ pixel: true, pixelSize: "large" })).toMatchObject({ pixel: true, pixelSize: "large" });
    expect(normalizeAppearance({ pixel: "yes", pixelSize: "huge" })).toMatchObject({ pixel: false, pixelSize: "normal" });
    // 옛 버전이 저장한 외형(픽셀 칸 없음)
    expect(normalizeAppearance({ coat: "black", patterns: ["tabby"] })).toMatchObject({ coat: "black", pixel: false, pixelSize: "normal" });
  });

  it("pixelOf: 켜져 있을 때만 도트 크기 이름", () => {
    expect(pixelOf(DEFAULT_APPEARANCE)).toBeNull();
    expect(pixelOf({ ...DEFAULT_APPEARANCE, pixel: true })).toBe("normal");
    expect(pixelOf({ ...DEFAULT_APPEARANCE, pixel: true, pixelSize: "small" })).toBe("small");
    expect(pixelOf({ ...DEFAULT_APPEARANCE, pixel: false, pixelSize: "small" })).toBeNull();
  });

  it("네코가 읽는 제 모습에 픽셀 모드가 들어간다 — 꺼져 있으면 예전 글 그대로", () => {
    const off = lookText(DEFAULT_APPEARANCE), on = lookText({ ...DEFAULT_APPEARANCE, pixel: true, pixelSize: "large" });
    expect(off).not.toContain("픽셀");
    expect(pixelText(DEFAULT_APPEARANCE)).toBe("");
    expect(on).toContain("픽셀 모드");
    expect(on).toContain("큰 도트");
    expect(on.replace(` · ${pixelText({ ...DEFAULT_APPEARANCE, pixel: true, pixelSize: "large" })}`, "")).toBe(off);
  });
});
