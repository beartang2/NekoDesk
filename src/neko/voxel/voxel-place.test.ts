import { describe, expect, it } from "vitest";
import { stageS } from "../engine/stage-scale";
import { aimAt, carryAt, ceiling, clear, depthOf, fromDepth, steer, toDepth, type Size, type Top } from "./voxel-place";
import { camOf, roomOf, toScreen, viewIn, type RoomPlace, type Shot } from "./voxel-room";

const SIZE: Size = { hw: 6, hz: 5, tall: 12 };
const setup = (at: RoomPlace, W: number, H: number, shot: Shot) => { const r = roomOf(at, { W, H, floorY: H - 6, S: stageS(W, H - 6, at) }), m = viewIn(camOf(r, shot, W / H), W / H).m, screen = (x: number, y: number, z: number) => toScreen(r, m, x / r.k + W / 2, r.stage.floorY - y / r.k, z); return { r, m, screen }; };
const VIEWS: [RoomPlace, number, number, Shot][] = [["sidebar", 228, 200, "front"], ["sidebar", 228, 200, "corner"], ["sidebar", 360, 420, "front"], ["dock", 1180, 170, "front"]];

describe("마우스로 놓기", () => {
  it.each(VIEWS)("%s %i×%i %s: 가리킨 바닥에 그대로 놓인다(앞뒤좌우)", (at, W, H, shot) => {
    const { r, m, screen } = setup(at, W, H, shot), [a, b] = depthOf(r, SIZE.hz);
    for (const x of [-r.w * 0.3, 0, r.w * 0.3]) for (const z of [a + 1, (a + b) / 2, b - 1]) { const p = aimAt(r, m, ...screen(x, 0, z), SIZE, [], []); expect(p.on).toBe("floor"); if (p.on === "floor") { expect(p.x).toBeCloseTo(x, 1); expect(p.z).toBeCloseTo(z, 1); } }
  });
  it.each(VIEWS)("%s %i×%i %s: 벽을 가리키면 벽에 붙고, 천장과 옆벽을 안 넘는다. 어디를 가리켜도 방 안이다", (at, W, H, shot) => {
    const { r, m, screen } = setup(at, W, H, shot), w = aimAt(r, m, ...screen(3, 30, 0), SIZE, [], []); expect(w).toMatchObject({ on: "wall" }); if (w.on === "wall") { expect(w.x).toBeCloseTo(3, 1); expect(w.y).toBeCloseTo(30, 1); }
    for (let px = -400; px <= W + 400; px += 90) for (let py = -400; py <= H + 400; py += 70) { const p = aimAt(r, m, px, py, SIZE, [], []); expect(Math.abs(p.x)).toBeLessThanOrEqual(r.w / 2 - SIZE.hw); if (p.on === "wall") { expect(p.y).toBeGreaterThanOrEqual(0); expect(p.y + SIZE.tall).toBeLessThanOrEqual(ceiling(r) + 0.01); } if (p.on === "floor") { expect(p.z).toBeGreaterThan(SIZE.hz); expect(p.z).toBeLessThan(r.d - SIZE.hz); } }
  });
  it("탁자 위를 가리키면 탁자에 얹히고, 끝을 넘지 않는다", () => {
    const { r, m, screen } = setup("dock", 1180, 170, "front"), t: Top = { fid: "t", i: 0, y: 18, x0: 20, x1: 50, z0: 4, z1: 24 };
    expect(aimAt(r, m, ...screen(35, 18, 14), SIZE, [t], [])).toMatchObject({ on: "top", fid: "t", y: 18 }); const p = aimAt(r, m, ...screen(51, 18, 14), SIZE, [t], []); expect(p.on === "top" && p.x).toBe(50); expect(aimAt(r, m, ...screen(-40, 0, 50), SIZE, [t], []).on).toBe("floor");
  });
  it("다른 물건과 겹치면 가까운 쪽으로 비켜 놓이고, 구석에서도 방 밖으로 안 밀린다", () => {
    const X: [number, number] = [-40, 40], Z: [number, number] = [6, 70], o = { x: 0, z: 30, hw: 8, hz: 8 }, p = clear({ x: 3, z: 31 }, SIZE, [o], X, Z); expect(Math.abs(p.x - o.x) >= 14 - 0.02 || Math.abs(p.z - o.z) >= 13 - 0.02).toBe(true);
    const c = clear({ x: 38, z: 8 }, SIZE, [{ x: 36, z: 8, hw: 8, hz: 8 }], X, Z); expect(c.x).toBeLessThanOrEqual(40); expect(c.z).toBeGreaterThanOrEqual(6); expect(Math.abs(c.x - 36) >= 13.98 || Math.abs(c.z - 8) >= 12.98).toBe(true);
  });
  it.each(VIEWS)("%s %i×%i %s: 든 네코는 바닥에서 앞뒤로 따라오고 벽 쪽으로는 천장까지 올라간다. 넘어가는 자리에서 튀지 않는다", (at, W, H, shot) => {
    const { r, m, screen } = setup(at, W, H, shot), Z: [number, number] = [34, r.d - 9], f = carryAt(r, m, ...screen(0, 22, 55), 22, Z); expect(f.z).toBeCloseTo(55, 1); expect(f.y).toBeCloseTo(22, 1); expect(f.x).toBeCloseTo(0, 1);
    let was = carryAt(r, m, W / 2, H, 22, Z); for (let py = H; py >= -60; py -= 1) { const c = carryAt(r, m, W / 2, py, 22, Z); expect(Math.hypot(c.x - was.x, c.y - was.y)).toBeLessThan(6); expect(Math.abs(c.z - was.z)).toBeLessThan(9); expect(c.y).toBeLessThanOrEqual(ceiling(r)); was = c; }
  });
  it("걷는 네코는 바닥 물건 앞이나 뒤로 비켜 가고, 저장한 앞뒤 자리는 방 크기가 바뀌어도 같은 쪽이다", () => {
    const Z: [number, number] = [34, 70], t = { x: 20, z: 50, hw: 7, hz: 7 }; expect(steer(0, 60, 1, [t], Z)).toBe(65); expect(steer(20, 44, 1, [t], Z)).toBe(35); expect(steer(-60, 52, 1, [t], Z)).toBe(52); expect(steer(60, 52, 1, [t], Z)).toBe(52);
    const { r } = setup("sidebar", 228, 200, "front"); for (const d of [0, 0.4, 1]) expect(toDepth(r, fromDepth(r, d, 5), 5)).toBeCloseTo(d); expect(toDepth(r, 999, 5)).toBe(1);
  });
});
