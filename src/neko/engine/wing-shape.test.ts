import { describe, expect, test } from "vitest";
import { WING_BULGE, WING_WIDTH, wingFeathers } from "./fly-rig.js";

/**
 * 날개 모양(사용자 2026-12-15 — 깃 끝 나열이 안으로 오목한 아치라 악마 날개처럼 날카로웠다: 반대로 살짝 도톰하게, 몸통 쪽 관절은 조금 두껍게).
 * 곧게 편 날개(뼈가 +x, 뒤쪽이 +y)에 깃을 놓아 깃 끝을 잇는 선이 바깥으로 볼록한지 본다
 */
const BONE = 24 + 23 + 20; // 마디 길이(fly 탈것 len, S·체형 1)
const wdAt = (u: number) => { const sv = u * 3, i = Math.min(2, Math.floor(sv)), f = sv - i; return WING_WIDTH[i] + (WING_WIDTH[i + 1] - WING_WIDTH[i]) * f; };
function tips(bulge = true) {
  return wingFeathers(10, wdAt, 1).map((f, j, all) => {
    const v = j / (all.length - 1), len = bulge ? f.len : f.len - WING_BULGE * Math.sin(Math.PI * v), l = Math.hypot(f.kd, f.kn);
    return [f.u * BONE + (f.kd / l) * len, f.base + (f.kn / l) * len];
  });
}
/** 가운데 깃 끝이 첫·끝 깃 끝을 잇는 줄보다 바깥(뼈 반대쪽)으로 나온 만큼 */
function bow(t: number[][]) {
  const [a, b] = [t[0], t[t.length - 1]], m = t[Math.floor(t.length / 2)], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return ((b[0] - a[0]) * (m[1] - a[1]) - (b[1] - a[1]) * (m[0] - a[0])) / len * Math.sign(b[0] - a[0]);
}

describe("날개 모양", () => {
  test("깃 끝을 잇는 선이 바깥으로 볼록하다: 가운데 깃이 양 끝보다 길다", () => {
    const f = wingFeathers(10, wdAt, 1), extra = f.map((o, j) => o.len - wdAt(o.u) * 0.8 - (2.5 + 2 * (j / 9)));
    expect(extra[0]).toBeCloseTo(0, 6); // 뿌리 쪽·끝 쪽은 그대로
    expect(extra[9]).toBeCloseTo(0, 6);
    expect(Math.max(...extra)).toBeGreaterThan(WING_BULGE * 0.95); // 가운데가 가장 길다
    expect(bow(tips())).toBeGreaterThan(bow(tips(false)) + 4); // 옛 깃(볼록 없음)보다 바깥으로
    expect(bow(tips())).toBeGreaterThan(0);
  });

  test("몸통 쪽 관절은 도톰하게, 끝은 그대로", () => {
    expect(WING_WIDTH[0]).toBe(20);
    expect(WING_WIDTH[1]).toBe(24);
    expect(WING_WIDTH.slice(2)).toEqual([17, 5]);
  });
});
