import { describe, expect, it } from "vitest";
import { imageTokens, planTall, TALL } from "./image";

/** 세로로 긴 캡처를 Claude 에 보낼 조각으로 나누는 계획(크기만 — 캔버스로 자르는 것은 웹뷰에서) */

/** 조각들이 그림 전체를 빈틈없이 덮고 이웃끼리 overlap 만큼 겹치는가 */
function covers(p: NonNullable<ReturnType<typeof planTall>>) {
  expect(p.cuts[0].y).toBe(0);
  const last = p.cuts[p.cuts.length - 1];
  expect(last.y + last.h).toBe(p.height);
  for (let i = 1; i < p.cuts.length; i++) {
    const prev = p.cuts[i - 1];
    expect(prev.y + prev.h - p.cuts[i].y).toBe(TALL.overlap);
  }
}

describe("긴 캡처 자르기", () => {
  it("폰 스크롤 캡처 1170×10000: 폭 1000, 위에서부터 네 조각(경계가 겹침), Claude 가 안 줄이는 크기, 1만 1천 토큰 남짓", () => {
    const p = planTall(1170, 10000)!;
    expect(p.width).toBe(1000);
    expect(p.height).toBe(8547);
    expect(p.cuts.map((c) => c.h)).toEqual([2576, 2576, 2576, 1107]);
    covers(p);
    for (const c of p.cuts) {
      expect(c.h).toBeLessThanOrEqual(2576); // 긴 변 한도(그보다 크면 Claude 가 줄인다). 20장 넘는 요청의 3000 도 안 넘는다
      expect(imageTokens(p.width, c.h)).toBeLessThanOrEqual(4784); // 시각 토큰 한도
    }
    const tokens = p.cuts.reduce((a, c) => a + imageTokens(p.width, c.h), 0);
    expect(tokens).toBe(11_376); // Opus 5.5($4/MTok)로 약 4.6센트, Sonnet 5.5 로 약 2.3센트
  });

  it("보통 그림은 그대로: 폰 화면 한 장(약 2.2배), 가로·정사각, 길어도 조각 하나에 드는 것", () => {
    expect(planTall(1170, 2532)).toBeNull();
    expect(planTall(1920, 1080)).toBeNull();
    expect(planTall(800, 800)).toBeNull();
    expect(planTall(400, 1100)).toBeNull(); // 2.75배지만 높이 1100 — 한 장으로 충분
    expect(planTall(0, 100)).toBeNull();
  });

  it("좁은 그림은 키우지 않는다", () => {
    const p = planTall(600, 4000)!;
    expect(p.width).toBe(600);
    expect(p.height).toBe(4000);
    expect(p.cuts).toHaveLength(2);
    covers(p);
  });

  it("아주 긴 그림은 조각 상한(6) 안에 넣으려고 폭을 줄인다 — 한 그림 최대 6 × 3312 토큰", () => {
    const p = planTall(1170, 60000)!;
    expect(p.cuts).toHaveLength(TALL.max);
    expect(p.width).toBeLessThan(1000);
    covers(p);
    const tokens = p.cuts.reduce((a, c) => a + imageTokens(p.width, c.h), 0);
    expect(tokens).toBeLessThanOrEqual(TALL.max * imageTokens(TALL.width, TALL.height));
    expect(imageTokens(TALL.width, TALL.height)).toBe(3312);
    for (const [w, h] of [[1170, 14000], [1170, 17600], [1080, 40000], [3000, 200000]]) {
      const q = planTall(w, h)!;
      expect(q.cuts.length).toBeLessThanOrEqual(TALL.max);
      covers(q);
    }
  });
});
