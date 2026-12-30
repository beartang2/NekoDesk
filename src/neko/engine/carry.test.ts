import { describe, expect, it } from "vitest";
import { carryTo, otherAt, reaches, slipStep, type MonitorRect } from "./carry";
import { clampDrag } from "./decor-draw";

/** 가운데(제 모니터) 1000×600, 오른쪽 N, 위쪽 U */
const own: MonitorRect = [0, 0, 1000, 600, 560], N: MonitorRect = [1000, -100, 1600, 900, 760], U: MonitorRect = [0, -800, 1000, 800, -40], g = { W: 1000, floorY: 560, S: 1 };

describe("모니터를 넘는 끌기 규칙", () => {
  it("커서가 올라간 다른 모니터를 찾는다. 제 모니터·모니터 밖은 -1", () => {
    expect([[500, 300], [1000, 300], [500, -1], [-5, 300], [1200, 5000]].map(([x, y]) => otherAt([own, N, U], x, y))).toEqual([-1, 1, 2, -1, -1]);
  });
  it("커서가 있는 모니터의 끝과 바닥으로 묶는다", () => {
    expect(carryTo(null, g, 40, 1300, 900)).toEqual(clampDrag(40, g, 1300, 900));
    expect(carryTo(N, g, 40, 1300, 5000)).toEqual([1300, 760]); // N 의 바닥
    expect(carryTo(N, g, 40, 900, 300)[0]).toBeGreaterThan(1000); expect(carryTo(U, g, 40, 500, 300)).toEqual([500, -40]);
  });
  it("조금이라도 보이는 모니터만 그린다", () => {
    expect([[980, 300], [500, 300], [500, 10], [1500, 300]].map(([x, b]) => [own, N, U].map((r) => reaches(r, x, b, 60, 40)))).toEqual([[true, true, false], [true, false, false], [true, false, true], [false, true, false]]);
  });
  it("튄 만큼은 줄기만 하다 0 이 된다", () => {
    const s: [number, number] = [40, -20]; let n = 0, last = 40; while (slipStep(s, 1 / 60)) { expect(s[0]).toBeLessThan(last); last = s[0]; n++; } expect(s).toEqual([0, 0]); expect(n).toBeLessThan(30);
  });
});
