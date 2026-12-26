import { describe, expect, it } from "vitest";
import { stageS } from "../engine/stage-scale";
import { project } from "./voxel-pick";
import { HALF, aimAt, carryAt, ceiling, floorAt, fromDepth, overlaps, snap, spread, toDepth, turnIn, turnOut, type Size, type Top } from "./voxel-place";
import { camOf, roomOf, viewIn, type RoomPlace, type Shot } from "./voxel-room";

const SIZE: Size = { hw: 6, hz: 5, tall: 12, yaw: 0 }, ALL = { wall: true, top: true };
const setup = (at: RoomPlace, W: number, H: number, shot: Shot) => { const r = roomOf(at, { W, H, floorY: H - 6, S: stageS(W, H - 6, at) }), m = viewIn(camOf(r, shot, W / H), W / H).m; return { r, m, screen: (x: number, y: number, z: number) => project(m, W, H, [x, y, z]) }; };
const VIEWS: [RoomPlace, number, number, Shot][] = [["sidebar", 228, 200, "front"], ["sidebar", 228, 200, "corner"], ["sidebar", 360, 420, "front"], ["dock", 1180, 170, "front"], ["sidebar", 228, 200, "decor"], ["dock", 1180, 170, "decor"]];

describe("놓을 자리", () => {
  it.each(VIEWS)("%s %i×%i %s: 가리킨 바닥의 가장 가까운 반 칸에 놓이고, 벽 가까이면 벽에 붙는다", (at, W, H, shot) => {
    const { r, m, screen } = setup(at, W, H, shot);
    for (const i of [-3, 0, 2]) for (const j of [3, 5, 8]) { const a = aimAt(r, m, ...screen(i * HALF + 3, 0, j * HALF - 3), SIZE, [], ALL); expect(a.on).toBe("floor"); if (a.on === "floor") { expect(a.x).toBeCloseTo(i * HALF, 3); expect(a.z).toBeCloseTo(j * HALF, 3); } }
    expect(snap(r, { x: -999, z: 1 }, { x: 6, z: 5 })).toEqual({ x: -(r.w / 2 - 6 - 0.8), z: 5 + 1.2000000000000002 });
  });
  it.each(VIEWS)("%s %i×%i %s: 어디를 가리켜도 방 안이고, 벽에는 걸 수 있는 것만 붙는다", (at, W, H, shot) => {
    const { r, m, screen } = setup(at, W, H, shot), wall = screen(4, 30, 0); expect(aimAt(r, m, ...wall, SIZE, [], ALL)).toMatchObject({ on: "wall" }); expect(aimAt(r, m, ...wall, SIZE, [], { wall: false, top: false })).toMatchObject({ on: "floor" });
    for (let px = -400; px <= W + 400; px += 90) for (let py = -400; py <= H + 400; py += 70) { const p = aimAt(r, m, px, py, SIZE, [], ALL); expect(Math.abs(p.x)).toBeLessThanOrEqual(r.w / 2 - SIZE.hw); if (p.on === "wall") { expect(p.y).toBeGreaterThanOrEqual(0); expect(p.y).toBeLessThanOrEqual(ceiling(r) - SIZE.tall); } else if (p.on === "floor") { expect(p.z).toBeGreaterThan(SIZE.hz); expect(p.z).toBeLessThan(r.d - SIZE.hz); } }
  });
  it("돌아간 탁자의 윗면을 가리키면 그 윗면에 얹힌다", () => {
    const { r, m, screen } = setup("dock", 1180, 170, "front"), t: Top = { fid: "t", i: 0, y: 18, x0: -15, x1: 15, hz: 10, z: 0, at: { x: 40, z: 60, yaw: Math.PI / 4 } }, [x, z] = turnOut(t.at, 9, 0), a = aimAt(r, m, ...screen(x, 18, z), SIZE, [t], ALL);
    expect(a).toMatchObject({ on: "top", fid: "t", y: 18 }); if (a.on === "top") { expect(a.fu).toBeCloseTo((9 + 15) / 30, 2); expect(a.x).toBeCloseTo(x, 1); expect(a.z).toBeCloseTo(z, 1); } expect(aimAt(r, m, ...screen(-60, 0, 66), SIZE, [t], ALL).on).toBe("floor");
  });
  it("모서리 카메라에서 옆벽을 가리키면 그 벽 밑 바닥에 놓인다", () => { const { r, m, screen } = setup("sidebar", 228, 200, "corner"), a = aimAt(r, m, ...screen(-r.w / 2, 40, 88), { ...SIZE }, [], ALL); expect(a.on).toBe("floor"); if (a.on === "floor") { expect(a.x).toBeLessThan(-r.w / 2 + 8); expect(Math.abs(a.z - 88)).toBeLessThan(HALF + 1); } });
});
describe("돌아간 네모", () => {
  it("45도 돌리면 더 넓게 차지하고, 제 자리와 세계를 오간다", () => { expect(spread(10, 4, 0)).toEqual({ x: 10, z: 4 }); expect(spread(10, 4, Math.PI / 4).z).toBeCloseTo(14 / Math.SQRT2, 5); const at = { x: 5, z: 7, yaw: 1.1 }, [x, z] = turnOut(at, 3, -2), [lx, lz] = turnIn(at, x, z); expect(lx).toBeCloseTo(3); expect(lz).toBeCloseTo(-2); });
  it("겹치면 못 놓는다. 나란히 붙는 것과 귀퉁이만 스치는 것은 된다", () => { const a = { x: 0, z: 0, hw: 10, hz: 5, yaw: 0 }; expect(overlaps(a, { ...a, x: 15 })).toBe(true); expect(overlaps(a, { ...a, x: 20 })).toBe(false); expect(overlaps(a, { x: 14, z: 9, hw: 5, hz: 5, yaw: 0 })).toBe(true); expect(overlaps(a, { x: 15.5, z: 10.5, hw: 5, hz: 5, yaw: Math.PI / 4 })).toBe(false); });
});
describe("든 네코와 앞뒤 자리", () => {
  it.each(VIEWS)("%s %i×%i %s: 바닥에서 앞뒤로 따라오고 벽 쪽으로는 천장까지 올라간다. 넘어가는 자리에서 튀지 않는다", (at, W, H, shot) => {
    const { r, m, screen } = setup(at, W, H, shot), Z: [number, number] = [34, r.d - 9], f = carryAt(r, m, ...screen(0, 22, 55), 22, Z); expect(f.z).toBeCloseTo(55, 1); expect(f.y).toBeCloseTo(22, 1); expect(f.x).toBeCloseTo(0, 1);
    let was = carryAt(r, m, W / 2, H, 22, Z); for (let py = H; py >= -60; py -= 1) { const c = carryAt(r, m, W / 2, py, 22, Z); expect(Math.hypot(c.x - was.x, c.y - was.y)).toBeLessThan(6); expect(Math.abs(c.z - was.z)).toBeLessThan(9); was = c; }
  });
  it("모서리 카메라에서 왼쪽 벽을 가리키면 그 벽을 따라 올라간다", () => { const { r, m, screen } = setup("sidebar", 228, 200, "corner"), lim = r.w / 2 - 10, c = carryAt(r, m, ...screen(-lim, 40, 90), 21, [12, r.d - 8]); expect(c.x).toBeCloseTo(-lim, 1); expect(c.y).toBeCloseTo(40, 0); expect(c.z).toBeCloseTo(90, 0); });
  it("저장한 앞뒤 자리는 방 크기가 바뀌어도 같은 쪽이고, 가리킨 바닥을 읽는다", () => { const { r, m, screen } = setup("sidebar", 228, 200, "front"); for (const d of [0, 0.4, 1]) expect(toDepth(r, fromDepth(r, d, 5), 5)).toBeCloseTo(d); expect(toDepth(r, 999, 5)).toBe(1); const p = floorAt(r, m, ...screen(12, 0, 90))!; expect(p.x).toBeCloseTo(12, 1); expect(p.z).toBeCloseTo(90, 1); expect(floorAt(r, m, ...screen(12, 40, 0))).toBeNull(); });
});
