import { describe, expect, it } from "vitest";
import type { Acting } from "../engine/act-pose";
import type { NekoAppearance } from "../engine/neko-engine";
import { catMeshes, catPose, type CatPose } from "./voxel-cat";
import { at3, place } from "./voxel-gl";
import { STRIDE } from "./voxel-mesh";
import { Gesture, WALL_STAND, facePoint, wallSpot, type Shape } from "./voxel-gesture";

const LOOK: NekoAppearance = { coat: "cheese", color: "#e2984a", patterns: [], seed: 3, eye: "green", fur: "short", ear: "pointy", tail: "long", build: "normal", legs: "normal", soft: 0.6 };
const S = 0.6, K = 0.308 / S, px = (world: number) => world / K; // 세계 길이 → 무대 px
const none: Acting = { near: null, far: null, head: [0, 0], nod: 0, tilt: 0, drop: 0, lean: 0, wall: null }, paw = (z: number, y: number, face: [number, number] | null = null) => ({ at: [px(z), px(y)] as [number, number], w: 1, face });
/** 그 몸짓을 1초 한 뒤의 몸. foot(i) = 발의 자리(발밑에서) */
function act(a: Partial<Acting> | null, more: Partial<Shape> = {}, look: Partial<NekoAppearance> = {}, g = new Gesture(), secs = 1) {
  const m = catMeshes({ ...LOOK, ...look }), s: Shape = { k: K, S, turn: 1, sit: 1, lift: m.lift, stance: m.stance, roll: false, ...more }; for (let i = 0; i < secs * 60; i++) g.step(1 / 60, a && { ...none, ...a }, s);
  const pose: CatPose = { t: 0, still: true, sit: s.sit, ...g.pose(0) }, M = catPose(pose, m, place(0, 0, 0)), at = (n: number) => at3(M.legs[n], [0, 0, 0]); return { g, M, foot: (i: number) => at(i * 3 + 2), knee: (i: number) => at(i * 3 + 1), root: (i: number) => at(i * 3), body: m.body };
}
const far = (a: readonly number[], b: readonly number[]) => Math.hypot(...a.map((v, i) => v - b[i]));

describe("활동 몸짓", () => {
  it("앞발은 엔진이 짚은 자리에 닿는다: 화면 쪽 발은 왼쪽을 볼 때 오른발이다", () => {
    const r = act({ near: paw(11, 5), far: paw(10, 3) }), l = act({ near: paw(11, 5) }, { turn: -1 }); expect(r.foot(0)[2]).toBeCloseTo(11, 0); expect(r.foot(0)[1]).toBeCloseTo(5, 0); expect(r.foot(1)[2]).toBeCloseTo(10, 0); expect(l.foot(1)[2]).toBeCloseTo(11, 0); expect(l.foot(0)[1]).toBeCloseTo(1.1, 1);
  });
  it("세수하는 발은 얼굴의 그 점까지 간다. 눈가는 다리가 짧으면 볼까지만", () => { for (const [legs, slack] of [["long", 0.5], ["normal", 2], ["short", 6]] as const) for (const p of [[9, 21], [3, -6], [13, 2], [20, 13]] as [number, number][]) { const c = act({ near: paw(10, 10, p), nod: 0.15 }, {}, { legs }); expect(far(c.foot(0), at3(c.M.head, facePoint(p, -1)))).toBeLessThan(slack); } });
  it("아무리 먼 곳을 짚어도 다리는 이어져 있고, 정한 끝까지만 늘어난다", () => { for (const [z, y] of [[60, 5], [30, 40], [16, 1.4], [-10, 3]]) { const c = act({ near: paw(z, y), far: paw(z, y) }), long = far(c.root(0), c.knee(0)) + far(c.knee(0), c.foot(0)); expect(long).toBeLessThan(6.86 * 1.46); expect(far(c.root(0), [-3.8, 7, 5.7])).toBeLessThan(2.7); } });
  it("앞발은 머리를 안 뚫는다", () => { const c = act({ near: paw(12, 14) }), p = c.foot(0); expect(p[2] > 16.5 || p[1] < 10.9).toBe(true); });
  it("그릇에 고개를 묻어도 턱이 바닥을 안 뚫고, 기지개를 켜도 가슴이 바닥 위에 있다", () => {
    const low = (m: { v: ArrayLike<number> }, M: Parameters<typeof at3>[0]) => { let y = 99; for (let i = 0; i < m.v.length; i += STRIDE) y = Math.min(y, at3(M, [m.v[i], m.v[i + 1], m.v[i + 2]])[1]); return y; };
    const eat = act({ head: [px(7), -px(13)], nod: 0.3, tilt: 0.15, drop: px(1) }, { sit: 0 }), bow = act({ tilt: 0.3, drop: px(1.85), near: paw(16, 1.4), far: paw(15, 2) }, { sit: 0 }), m = catMeshes(LOOK); expect(low(m.head, eat.M.head)).toBeGreaterThan(0.5); expect(at3(eat.M.head, [0, 19, 6])[2]).toBeGreaterThan(12); expect(low(m.body, bow.M.body)).toBeGreaterThan(-0.2); expect(bow.root(2)[1] - bow.root(0)[1]).toBeGreaterThan(2.5); for (const i of [2, 3]) expect(bow.foot(i)[1]).toBeLessThan(1.3); expect(bow.foot(0)[2]).toBeGreaterThan(14);
  });
  it("활동이 갑자기 끝나도 발과 고개가 한 장에 튀지 않고 제자리로 돌아온다", () => { const a = act({ near: paw(12, 9), head: [px(5), -px(3)], nod: 0.3 }), rest = act(null); let was = a.foot(0); for (let i = 0; i < 90; i++) { const b = act(null, {}, {}, a.g, 1 / 60); expect(far(was, b.foot(0))).toBeLessThan(2.2); was = b.foot(0); } expect(far(was, rest.foot(0))).toBeLessThan(0.01); expect(a.g.pose(0).pitch).toBeCloseTo(0, 2); });
  it("벽을 타면 몸이 서고 네 발이 벽에 닿는다. 떨어지면 높이가 이어져 내려온다", () => {
    const wall = (k: number, up = 20) => ({ wall: { up: px(up), k, feet: [0, px(4), 0, 0] } }), c = act(wall(1), { sit: 0 }), root = place(0, c.g.raise(0), c.g.depth(20), Math.PI, -c.g.rear); expect(c.g.rear).toBeCloseTo(Math.PI / 2); expect(c.g.raise(0)).toBeCloseTo(37.5);
    for (let i = 0; i < 4; i++) { const [, , z] = at3(root, c.foot(i)); expect(z).toBeGreaterThan(1); expect(z).toBeLessThan(3); } expect(at3(root, c.foot(1))[1] - at3(root, c.foot(0))[1]).toBeGreaterThan(3); // 먼 앞발(오른발)이 위를 짚었다
    const before = c.g.raise(20); act(null, { sit: 0 }, {}, c.g, 1 / 60); expect(Math.abs(c.g.raise(20) - before)).toBeLessThan(3); act(null, { sit: 0 }, {}, c.g, 2); expect(c.g.raise(3)).toBe(3); expect(c.g.depth(20)).toBe(20); expect(c.g.rear).toBe(0);
  });
  it("벽에서 가구가 가린 자리는 옆으로 비킨다", () => { const floor = { half: 60, back: 10, front: 100, solids: [{ x: -45, z: 14, hw: 12, hz: 10 }, { x: 0, z: 80, hw: 10, hz: 10 }] }; expect(wallSpot(-50, floor)).toBeCloseTo(-23); expect(wallSpot(0, floor)).toBe(0); expect(WALL_STAND).toBeGreaterThan(0); });
});
