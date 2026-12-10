import { describe, it, expect } from "vitest";
import { auroraStill, auroraTints } from "./aurora";

describe("auroraTints", () => {
  it("채도는 0.7~1.3 배, 색상은 ±50° 안에서, 이웃 자리끼리는 비슷하다", () => {
    const tint = auroraTints();
    let last = tint(0);
    for (let i = 1; i <= 100; i++) {
      const t = tint(i / 100);
      expect(t.chroma).toBeGreaterThanOrEqual(0.7);
      expect(t.chroma).toBeLessThanOrEqual(1.3);
      expect(Math.abs(t.hue)).toBeLessThanOrEqual(50);
      // 1% 옆 자리끼리 색상이 크게 튀지 않는다.
      expect(Math.abs(t.hue - last.hue)).toBeLessThan(8);
      last = t;
    }
  });
});

describe("auroraStill — 폰의 멈춘 오로라 한 장(폰 발열 2026-12-10)", () => {
  const lobes = [{ x: 0.14, y: 0.3, chroma: 0.9, hue: -20, swell: 1.2 }, { x: 0.86, y: 0.34, chroma: 1.1, hue: 30, swell: 1.3 }];
  const svg = auroraStill(lobes, "oklch(0.760 0.150 292)");

  it("덩이마다 같은 자리·크기의 타원 하나: 일렁임의 가운데 모습(가로 1, 세로 (0.72 + swell) / 2 — 위를 축으로)", () => {
    expect(svg.match(/<ellipse /g)).toHaveLength(2);
    // 첫 덩이: 세로 반지름 40% × 0.96 = 38.4%, 위 끝(30% − 40% = −10%)은 그대로라 가운데는 28.4%
    expect(svg).toContain('<ellipse cx="14%" cy="28.4%" rx="26%" ry="38.4%" fill="url(#g0)"/>');
    expect(svg).toContain('<ellipse cx="86%" cy="34.4%" rx="26%" ry="40.4%" fill="url(#g1)"/>');
  });

  it("색은 포인트 색에서 채도·색상만 바꾼 것, 짙기는 덩이 짙기(0.52) × 일렁임 가운데(0.825)", () => {
    expect(svg).toContain("stop-color:oklch(from oklch(0.760 0.150 292) l calc(c * 0.9) calc(h + -20));stop-opacity:0.429");
    expect(svg).toContain("stop-color:oklch(from oklch(0.760 0.150 292) l calc(c * 1.1) calc(h + 30));stop-opacity:0");
  });

  it("흐림 20px·채도 1.2·세로 마스크(0% 1 → 45% 0.55 → 85% 0)가 그림 안에 들어 있다 — CSS filter·mask 가 필요 없다", () => {
    expect(svg).toContain('<feGaussianBlur stdDeviation="20"/><feColorMatrix type="saturate" values="1.2"/>');
    expect(svg).toContain('color-interpolation-filters="sRGB"');
    expect(svg).toContain('<stop offset="0" stop-color="#fff"/><stop offset=".45" stop-color="#fff" stop-opacity=".55"/><stop offset=".85" stop-color="#fff" stop-opacity="0"/>');
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="100%" height="100%">/); // viewBox 없음 — % 는 칸 크기, 흐림은 px
    expect(svg).not.toContain("viewBox");
    expect(svg).not.toMatch(/<animate|<script|href=/);
  });

  it("포인트 색은 색 값에 쓰이는 글자만 받는다(글에 그대로 넣으므로) — 아니면 빈 글", () => {
    expect(auroraStill(lobes, "#9b7bff")).toContain("oklch(from #9b7bff l");
    for (const bad of ["", "x", 'red"/><script>', "red;fill:url(x)", "url(http://example.org/a)<", "a".repeat(81)]) expect(auroraStill(lobes, bad)).toBe("");
  });
});
