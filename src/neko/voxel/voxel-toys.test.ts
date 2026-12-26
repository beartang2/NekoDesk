import { describe, expect, it } from "vitest";
import { STRIDE } from "./voxel-mesh";
import { BASKET, basketMesh, stick, wandParts } from "./voxel-toys";
type V3 = [number, number, number];
const at = (m: Float32Array, p: V3) => [0, 1, 2].map((a) => m[a] * p[0] + m[4 + a] * p[1] + m[8 + a] * p[2] + m[12 + a]);

describe("장난감 바구니와 낚싯대", () => {
  it("바구니는 앞뒤로도 폭만큼 두껍고, 속이 비고 바닥은 막혔다", () => {
    const { v } = basketMesh(), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], floor: number[] = [], top: number[] = [];
    for (let i = 0; i < v.length; i += STRIDE) { for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], v[i + a]); hi[a] = Math.max(hi[a], v[i + a]); } if (v[i + 4] > 0.9) { const r = Math.hypot(v[i], v[i + 2]); (v[i + 1] < 1.5 ? floor : top).push(r); } }
    expect(hi[2] - lo[2]).toBeCloseTo(hi[0] - lo[0]); expect(hi[0] - lo[0]).toBeGreaterThan(BASKET.r * 1.7); expect(lo[1]).toBeCloseTo(0);
    expect(Math.min(...floor)).toBeLessThan(0.1); expect(Math.min(...top)).toBeGreaterThan(BASKET.r * 0.3); // 가운데에서 위를 보는 면은 바닥뿐
  });
  it("블록이 어느 쪽으로든 두 점을 정확히 잇고, 뒤집히지 않는다", () => {
    for (const b of [[0, 5, 0], [4, 3, -2], [-6, 0.1, 0], [0, 0, 7], [0, -5, 0.01], [1, 1, 9]] as V3[]) {
      const a: V3 = [2, 1, 3], m = stick(a, a.map((v, q) => v + b[q]) as V3, 1); at(m, [0, -0.5, 0]).forEach((v, q) => expect(v).toBeCloseTo(a[q], 4)); at(m, [0, 0.5, 0]).forEach((v, q) => expect(v).toBeCloseTo(a[q] + b[q], 4));
      const [x, y, z] = [0, 4, 8].map((o) => [m[o], m[o + 1], m[o + 2]]), det = x[0] * (y[1] * z[2] - y[2] * z[1]) - x[1] * (y[0] * z[2] - y[2] * z[0]) + x[2] * (y[0] * z[1] - y[1] * z[0]); expect(det).toBeGreaterThan(0);
    }
  });
  it("실의 마디마다 이어지고, 깃털 셋과 방울은 실 끝에 매달린다", () => {
    const line: V3[] = [[0, 20, 0], [1, 14, 0], [1, 8, 0]], p = wandParts([5, 3, 0], [0, 20, 0], line); expect(p.map((q) => q.part)).toEqual(["rod", "string", "string", "bell", "side", "mid", "side"]);
    for (const q of p.slice(4)) { const near = at(q.m, [0, -0.5, 0]), far = at(q.m, [0, 0.5, 0]); expect(Math.hypot(near[0] - 1, near[1] - 8)).toBeLessThan(1.2); expect(far[1]).toBeLessThan(near[1]); }
    expect(wandParts([5, 3, 0], [0, 20, 0], []).map((q) => q.part)).toEqual(["rod"]);
  });
});
