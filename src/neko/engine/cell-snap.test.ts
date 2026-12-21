import { describe, expect, test } from "vitest";
import { HYST, snapQ } from "./cell-snap";

/** 칸 고정(사용자 신고 2026-12-18 — 숨 쉴 때 눈 하이라이트·몸에 붙은 것이 한 칸씩 옮겨 다닌다): 값을 칸의 정수배로 끊되 문턱 근처에서 오가지 않는다 */
describe("칸 맞춤 + 히스테리시스", () => {
  test("처음(이전 값 없음)엔 가장 가까운 칸으로", () => {
    expect(snapQ(7.4, NaN, 3)).toBe(6); expect(snapQ(7.6, NaN, 3)).toBe(9); expect(snapQ(-1.4, NaN, 3)).toBe(-0);
  });
  test("이전 값에서 0.75칸 안이면 그대로, 넘으면 새 칸으로", () => {
    expect(snapQ(3 + 0.75 * 3, 3, 3)).toBe(3); // 딱 문턱: 그대로
    expect(snapQ(3 + 0.76 * 3, 3, 3)).toBe(6); // 넘으면 바뀐다
    expect(snapQ(3 - 0.76 * 3, 3, 3)).toBe(0);
    expect(HYST).toBe(0.75); expect(HYST).toBeGreaterThan(0.5); expect(HYST).toBeLessThan(1);
  });
  test("반 칸 문턱 근처에서 잔떨림으로 오르내려도 값이 안 바뀐다(왔다 갔다 하지 않는다)", () => {
    let q = snapQ(1.49, NaN, 1); // 1 칸
    const seen = new Set<number>();
    for (let i = 0; i < 200; i++) { q = snapQ(1.5 + 0.2 * Math.sin(i * 1.7) + 0.05 * Math.cos(i * 0.31), q, 1); seen.add(q); }
    expect(seen.size).toBe(1);
  });
  test("천천히 한 방향으로 가면 칸째 따라간다: 늘 칸의 정수배이고, 실제 값에서 0.75칸 넘게 뒤처지지 않으며, 거꾸로 가지 않는다", () => {
    let q = NaN, prev = -Infinity;
    for (let v = 0; v <= 30; v += 0.07) {
      q = snapQ(v, q, 2);
      expect(q % 2).toBe(0); expect(Math.abs(q - v)).toBeLessThanOrEqual(2 * HYST + 1e-9); expect(q).toBeGreaterThanOrEqual(prev); prev = q;
    }
    expect(q).toBeGreaterThan(28);
  });
  test("소수 칸(0.5px 같은 레티나 칸)·큰 점프도 된다", () => {
    expect(snapQ(10.3, 0, 0.5)).toBe(10.5); expect(snapQ(100, 3, 3)).toBe(99);
  });
});
