import { describe, expect, test } from "vitest";
import { eyeGeo } from "./eye-geo";
import { eyeBox } from "./eye-dot";

/**
 * 도트 눈 크기(사용자 지시 2026-12-18 — 크게 4px 에서 눈): 최소 크기를 지키되 두 눈이 붙지 않게.
 * 지금 도트 한 칸은 3px 고정이지만(pixel-render DOT_CSS) 계산은 칸 크기를 가리지 않는다 — 2·3·4px 모두 지킨다
 */
describe("눈 크기·간격(도트)", () => {
  test("꺼져 있으면 예전 그대로", () => {
    expect(eyeGeo(0, 0.7)).toEqual({ R: 7, half: 12.5 });
  });

  test("세 크기 모두: 눈은 반지름 2칸(눈동자 2×2 + 홍채 한 칸 고리) 이상이고, 두 눈 사이에 한 칸 이상 틈이 남는다(마당·방 기본 배율 0.7 이상 — 그보다 작은 고양이는 얼굴 끝에 안 닿게 벌리는 한계 16 에 걸린다)", () => {
    for (const u of [0.7, 0.8, 1]) for (const dc of [2, 3, 4]) {
      const { R, half } = eyeGeo(dc, u);
      expect(R).toBeGreaterThanOrEqual(2 * dc - 1e-9);
      expect(2 * half * u - 2 * R).toBeGreaterThanOrEqual(dc - 1e-9); // 정면에서 두 눈 사이 한 칸 이상
    }
  });

  test("들어갈 땐 5칸 눈(반지름 2.5칸)을 지킨다 — 작게(2px)는 원래 눈 크기 그대로, 보통(3px)은 눈 사이가 칸 정수로 한 칸까지 넓어질 수 있다", () => {
    const small = eyeGeo(2, 0.7); expect(small.R).toBeCloseTo(7); expect(small.half).toBeGreaterThanOrEqual(12.5); expect(small.half).toBeLessThanOrEqual(16);
    const mid = eyeGeo(3, 0.7); expect(mid.half).toBeGreaterThanOrEqual(12.5); expect(mid.half).toBeLessThanOrEqual(16); expect(mid.R).toBeGreaterThanOrEqual(2 * 3);
  });

  test("칸으로 옮긴 눈 폭(eye-dot) + 한 칸이 두 눈 사이에 들어간다 — 원보다 넉넉한 6칸 눈이 6칸 간격에 놓여 붙거나, 안 붙게 폭만 줄여 세로로 긴 눈이 되지 않는다", () => {
    for (const dc of [2, 3, 4]) for (let u = 0.6; u <= 1.4001; u += 0.01) {
      const { R, half } = eyeGeo(dc, u), w = eyeBox(R / dc, R / dc, 0.5).w, dist = (2 * half * u) / dc;
      if (half < 16 - 1e-9) expect(dist).toBeGreaterThanOrEqual(w + 1 - 1e-9); // 한계(16 — 얼굴 끝)에 걸리는 크기는 엔진이 눈 폭을 줄여 틈을 지킨다
    }
    expect((2 * eyeGeo(3, 0.7).half * 0.7) / 3).toBeCloseTo(7, 6); // 한 칸 3px·배율 0.7: 6칸 눈, 7칸 간격
  });

  test("크게(4px)는 눈이 작아지는 대신 두 눈 사이를 벌린다 — 최대 16", () => {
    const big = eyeGeo(4, 0.7);
    expect(big.R).toBeCloseTo(8); expect(big.half).toBeGreaterThan(12.5); expect(big.half).toBeLessThanOrEqual(16);
  });

  test("눈이 커질수록(배율) 원래 간격으로 돌아온다", () => {
    expect(eyeGeo(4, 1.4).half).toBeCloseTo(12.5, 0); // 칸 정수로 올림 — 4px 칸 반쪽(2px/배율) 안
    expect(eyeGeo(4, 1.4).half).toBeLessThan(12.5 + 4 / 1.4 / 2 + 1e-9);
  });

  test("두 눈 사이(중심 거리)는 칸의 정수 — 눈마다 칸에 맞춰 반올림해도 한 칸 틈이 줄지 않는다(한계 16 에 걸리지 않는 크기)", () => {
    for (const u of [0.7, 0.8, 0.9, 1, 1.2]) for (const dc of [2, 3, 4]) {
      const { half } = eyeGeo(dc, u), cells = (2 * half * u) / dc;
      if (half < 16 - 1e-9) expect(Math.abs(cells - Math.round(cells))).toBeLessThan(1e-9);
    }
  });
});
