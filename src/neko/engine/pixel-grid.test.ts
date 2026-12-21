import { describe, expect, test } from "vitest";
import { cellRect, cellsOf, stageGrid } from "./pixel-layer";

/** 엔진 밖 층(창문·가구·벽 선물)도 엔진과 같은 칸 격자를 쓴다(pixel-layer) */
describe("층 격자", () => {
  test("칸 수는 엔진 setBacking 과 같은 식 — Math.round(길이 * (1 / dot))", () => {
    for (const dot of [2, 2.5, 3, 4 / 3]) for (const len of [100, 267.5, 301, 1440.4]) expect(cellsOf(len, dot)).toBe(Math.round(len * (1 / dot)));
  });
  test("무대 상자를 칸으로 나눈 한 칸은 dot 에 가깝다", () => {
    const g = stageGrid(301, 200, 2.5);
    expect(g.nx).toBe(120); expect(g.px).toBeCloseTo(301 / 120, 9); expect(Math.abs(g.px - 2.5)).toBeLessThan(0.02);
  });
  test("상자 안 사각형을 덮는 캔버스는 칸 경계에 서고(left 가 칸 너비의 정수배), 사각형을 다 덮고, 그림 이동량은 칸 단위다", () => {
    const g = stageGrid(301, 200, 2.5);
    for (const [x, y, w, h] of [[10, 5, 40, 80], [33.3, 17.7, 61, 22], [0, 0, 301, 200]]) {
      const r = cellRect(g, 2.5, x, y, w, h);
      expect(r.left / g.px).toBeCloseTo(Math.round(r.left / g.px), 6); expect(r.top / g.py).toBeCloseTo(Math.round(r.top / g.py), 6);
      expect(r.left).toBeLessThanOrEqual(x + 1e-6); expect(r.left + r.width).toBeGreaterThanOrEqual(x + w - 1e-6);
      expect(r.top).toBeLessThanOrEqual(y + 1e-6); expect(r.top + r.height).toBeGreaterThanOrEqual(y + h - 1e-6);
      expect(r.width / g.px).toBeCloseTo(r.cw, 6);
      // 사각형 왼쪽 위의 전체 칸 좌표(x/dot)가 캔버스 안 칸 좌표 tx 에 왼쪽 칸 수를 더한 값과 같다
      expect(r.tx + r.left / g.px).toBeCloseTo(x / 2.5, 6);
      expect(r.tx).toBeGreaterThanOrEqual(0); expect(r.tx).toBeLessThan(1 + 1e-6);
    }
  });
});
