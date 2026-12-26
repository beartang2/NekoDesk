import { describe, expect, it } from "vitest";
import { actingOf } from "./act-pose";

const leg = (aim: [number, number] | null = null, w = 1, face: [number, number] | null = null) => ({ aim: aim && { at: aim, w, face }, hipW: [100, 170] as [number, number] });
const cat = (over: object = {}) => ({ x: 100, face: 1, mode: "act", actP: {}, act: {}, headAnc0: [130, 120] as [number, number], legs: [leg(), leg(), leg(), leg()], ...over }) as Parameters<typeof actingOf>[0];

describe("활동 몸짓 뽑기", () => {
  it("활동 자세가 없거나 돌아다니는 중이면 null", () => { expect(actingOf(cat({ actP: null }), 1, 200, 47)).toBeNull(); expect(actingOf(cat({ mode: "walk" }), 1, 200, 47)).toBeNull(); });
  it("앞발은 보는 쪽으로 잰 거리와 바닥에서의 높이다", () => { const legs = [leg(), leg([60, 190], 0.5), leg(), leg([50, 180], 1, [9, 21])], a = actingOf(cat({ face: -1, legs }), 1, 200, 47)!; expect(a.near).toEqual({ at: [50, 20], w: 1, face: [9, 21] }); expect(a.far).toEqual({ at: [40, 10], w: 0.5, face: null }); expect(actingOf(cat({ legs: [leg(), leg(), leg(), leg([50, 180], 0)] }), 1, 200, 47)!.near).toBeNull(); });
  it("고개는 제자리에서 옮긴 만큼이고, 곁들인 활동의 차이를 더한다", () => { const a = actingOf(cat({ actP: { head: ([x, y]: number[]) => [x + 8, y + 5], tt: 0.1, tilt: 0.2, dy: 3, lean: 4, add: { tt: 0.05 } } }), 2, 200, 47)!; expect(a.head).toEqual([8, -5]); expect(a.nod).toBeCloseTo(0.15); expect([a.tilt, a.drop, a.lean]).toEqual([0.2, 6, 8]); });
  it("벽을 탈 때는 몸이 오른 높이와 발마다 위로 짚은 만큼을 준다", () => { const a = actingOf(cat({ actP: { pos: [110, 60] }, act: { wallK: 1 }, legs: [leg([110, 175]), leg([110, 150]), leg(), leg([110, 165])] }), 1, 200, 47)!; expect(a.near).toBeNull(); expect(a.wall).toEqual({ up: 93, k: 1, feet: [-5, 20, 0, 5] }); });
});
