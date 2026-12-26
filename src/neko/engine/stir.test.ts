// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";
import { LOOP, motionOf, onStir, stillAll, stir, tauAt } from "./stir";
beforeEach(() => stillAll());

it("평소엔 가만히 있고, 건드리면 제 박자로 돌다가 천천히 느려져 처음 자세에서 선다", () => {
  expect(motionOf("a", 0)).toBeNull(); stir("a", { now: 1000 }); expect(motionOf("a", 1000)).toBe(0); expect(motionOf("a", 4000)).toBe(3); expect(motionOf("b", 4000)).toBeNull();
  let last = 0; for (let e = 0; e < 15; e += 0.05) { const t = tauAt(e, 1)!; expect(t).toBeGreaterThanOrEqual(last); expect(t - last).toBeLessThan(0.051); last = t; } expect(last).toBeCloseTo(LOOP, 2); expect(tauAt(15, 1)).toBeNull(); expect(motionOf("a", 16_001)).toBeNull();
});
it("움직이는 중에 또 건드리면 튀지 않고 이어서 더 돈다. 막 시작했으면 그대로다. 물고 있든 놓여 있든 같은 물건이다", () => {
  stir("a", { now: 0 }); stir("gift:a", { now: 300 }); expect(motionOf("decor:a", 300)).toBeCloseTo(0.3); expect(motionOf("a", 15_001)).toBeNull();
  stir("a", { now: 20_000 }); stir("a", { now: 30_500 }); const t = motionOf("a", 30_500)!; expect(t).toBeCloseTo(tauAt(10.5, 1)!); expect(motionOf("a", 40_000)).not.toBeNull(); expect(motionOf("a", 60_000)).toBeNull();
});
it("건드린 것을 듣는 쪽에 알린다(다른 창에서 온 것도 구분해서)", () => {
  const got = vi.fn(), off = onStir(got); stir("decor:x", { kick: true }); stir("y", { far: true }); off(); stir("z"); expect(got.mock.calls).toEqual([["x", { kick: true, far: false }], ["y", { kick: false, far: true }]]);
});
