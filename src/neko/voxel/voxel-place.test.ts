import { describe, expect, it } from "vitest";
import { stageS } from "../engine/stage-scale";
import { project } from "./voxel-pick";
import { HALF, LIFT, aimAt, carryAt, ceiling, floorAt, fromDepth, overlaps, rayAt, snap, spread, toDepth, topAt, turnIn, turnOut, type Size, type Top } from "./voxel-place";
import { camOf, roomOf, viewIn, type RoomPlace, type Shot } from "./voxel-room";

const SIZE: Size = { hw: 6, hz: 5, tall: 12, yaw: 0 }, ALL = { wall: true, top: true }, MID = { x: 0, z: 60 }, BACK = { x: 0, z: 0 };
const setup = (at: RoomPlace, W: number, H: number, shot: Shot) => { const r = roomOf(at, { W, H, floorY: H - 6, S: stageS(W, H - 6, at) }), m = viewIn(camOf(r, shot, W / H), W / H).m; return { r, m, screen: (x: number, y: number, z: number) => project(m, W, H, [x, y, z]) }; };
/** 뒷벽이 화면 맨 위에서 어느 높이인가 */
const screenTop = (r: ReturnType<typeof roomOf>, m: Parameters<typeof rayAt>[1], W: number) => rayAt(r, m, W / 2, 0).y(0);
const VIEWS: [RoomPlace, number, number, Shot][] = [["sidebar", 228, 200, "front"], ["sidebar", 228, 200, "corner"], ["sidebar", 360, 420, "front"], ["dock", 1180, 170, "front"], ["sidebar", 228, 200, "decor"], ["dock", 1180, 170, "decor"]];

describe("놓을 자리", () => {
  it.each(VIEWS)("%s %i×%i %s: 가리킨 바닥의 가장 가까운 반 칸에 놓이고, 벽 가까이면 벽에 붙는다", (at, W, H, shot) => {
    const { r, m, screen } = setup(at, W, H, shot);
    for (const i of [-3, 0, 2]) for (const j of [3, 5, 8]) { const a = aimAt(r, m, ...screen(i * HALF + 3, 0, j * HALF - 3), SIZE, [], ALL, { x: i * HALF + 3, z: j * HALF - 3 }); expect(a.on).toBe("floor"); if (a.on === "floor") { expect(a.x).toBeCloseTo(i * HALF, 3); expect(a.z).toBeCloseTo(j * HALF, 3); } }
    expect(snap(r, { x: -999, z: 1 }, { x: 6, z: 5 })).toEqual({ x: -(r.w / 2 - 6 - 0.8), z: 5 + 1.2000000000000002 });
  });
  it.each(VIEWS)("%s %i×%i %s: 어디를 가리켜도 방 안이고, 벽에는 걸 수 있는 것만 붙는다", (at, W, H, shot) => {
    const { r, m, screen } = setup(at, W, H, shot), wall = screen(4, 30, 0); expect(aimAt(r, m, ...wall, SIZE, [], ALL, BACK)).toMatchObject({ on: "wall" }); expect(aimAt(r, m, ...wall, SIZE, [], { wall: false, top: false }, BACK)).toMatchObject({ on: "floor" });
    for (let px = -400; px <= W + 400; px += 90) for (let py = -400; py <= H + 400; py += 70) { const p = aimAt(r, m, px, py, SIZE, [], ALL, MID); expect(Math.abs(p.x)).toBeLessThanOrEqual(r.w / 2 - SIZE.hw); if (p.on === "wall") { expect(p.y).toBeGreaterThanOrEqual(0); expect(p.y).toBeLessThanOrEqual(ceiling(r) - SIZE.tall); } else if (p.on === "floor") { expect(p.z).toBeGreaterThan(SIZE.hz); expect(p.z).toBeLessThan(r.d - SIZE.hz); } }
  });
  it("돌아간 탁자의 윗면을 가리키면 그 윗면에 얹힌다", () => {
    const { r, m, screen } = setup("dock", 1180, 170, "front"), t: Top = { fid: "t", i: 0, y: 18, x0: -15, x1: 15, hz: 10, z: 0, at: { x: 40, z: 60, yaw: Math.PI / 4 } }, [x, z] = turnOut(t.at, 9, 0), a = aimAt(r, m, ...screen(x, 18, z), SIZE, [t], ALL, { x, z });
    expect(a).toMatchObject({ on: "top", fid: "t", y: 18 }); if (a.on === "top") { expect(a.fu).toBeCloseTo((9 + 15) / 30, 2); expect(a.x).toBeCloseTo(x, 1); expect(a.z).toBeCloseTo(z, 1); } expect(aimAt(r, m, ...screen(-60, 0, 66), SIZE, [t], ALL, MID).on).toBe("floor");
  });
  it("모서리 카메라에서 옆벽을 가리키면 그 벽 밑 바닥에 놓인다", () => { const { r, m, screen } = setup("sidebar", 228, 200, "corner"), a = aimAt(r, m, ...screen(-r.w / 2, 20, 88), { ...SIZE }, [], ALL, { x: -r.w / 2, z: 88 }); expect(a.on).toBe("floor"); if (a.on === "floor") { expect(a.x).toBeLessThan(-r.w / 2 + 8); expect(Math.abs(a.z - 88)).toBeLessThan(HALF + 1); } });
});
describe("돌아간 네모", () => {
  it("45도 돌리면 더 넓게 차지하고, 제 자리와 세계를 오간다", () => { expect(spread(10, 4, 0)).toEqual({ x: 10, z: 4 }); expect(spread(10, 4, Math.PI / 4).z).toBeCloseTo(14 / Math.SQRT2, 5); const at = { x: 5, z: 7, yaw: 1.1 }, [x, z] = turnOut(at, 3, -2), [lx, lz] = turnIn(at, x, z); expect(lx).toBeCloseTo(3); expect(lz).toBeCloseTo(-2); });
  it("겹치면 못 놓는다. 나란히 붙는 것과 귀퉁이만 스치는 것은 된다", () => { const a = { x: 0, z: 0, hw: 10, hz: 5, yaw: 0 }; expect(overlaps(a, { ...a, x: 15 })).toBe(true); expect(overlaps(a, { ...a, x: 20 })).toBe(false); expect(overlaps(a, { x: 14, z: 9, hw: 5, hz: 5, yaw: 0 })).toBe(true); expect(overlaps(a, { x: 15.5, z: 10.5, hw: 5, hz: 5, yaw: Math.PI / 4 })).toBe(false); });
});
describe("든 네코와 앞뒤 자리", () => {
  it.each(VIEWS)("%s %i×%i %s: 바닥에서 앞뒤로 따라오고 벽 쪽으로는 천장까지 올라간다. 넘어가는 자리에서 튀지 않는다", (at, W, H, shot) => {
    const { r, m, screen } = setup(at, W, H, shot), Z: [number, number] = [34, r.d - 9], f = carryAt(r, m, ...screen(0, 22, 55), 22, Z, { x: 0, z: 55 }); expect(f.z).toBeCloseTo(55, 1); expect(f.y).toBeCloseTo(22, 1); expect(f.x).toBeCloseTo(0, 1);
    let was = carryAt(r, m, W / 2, H, 22, Z, f.from); for (let py = H; py >= -60; py -= 1) { const c = carryAt(r, m, W / 2, py, 22, Z, was.from); expect(Math.hypot(c.x - was.x, c.y - was.y)).toBeLessThan(6); expect(Math.abs(c.z - was.z)).toBeLessThan(9); was = c; }
  });
  it("모서리 카메라에서 왼쪽 벽을 가리키면 그 벽을 따라 올라간다", () => { const { r, m, screen } = setup("sidebar", 228, 200, "corner"), lim = r.w / 2 - 10, c = carryAt(r, m, ...screen(-lim, 40, 90), 21, [12, r.d - 8], { x: -lim, z: 90 }); expect(c.x).toBeCloseTo(-lim, 1); expect(c.y).toBeCloseTo(40, 0); expect(c.z).toBeCloseTo(90, 0); });
  it.each(VIEWS)("%s %i×%i %s: 위로 들면 앞뒤 자리 그대로 곧장 올라가다 끝까지 들면 뒤로 간다. 내리면 거기서 곧장 내려온다", (at, W, H, shot) => {
    const { r, m, screen } = setup(at, W, H, shot), z0 = r.d * 0.7, [px, foot] = screen(0, 0, z0); let a = aimAt(r, m, px, foot, SIZE, [], ALL, { x: 0, z: z0 }), high = 0, py = foot;
    while (py > 0 && Math.abs(a.from.z - z0) < 0.01) { high = a.up; py -= 1; a = aimAt(r, m, px, py, SIZE, [], ALL, a.from); } // 뒤로 가기 시작할 때까지
    const room = Math.min(ceiling(r), (screenTop(r, m, W)) ) - SIZE.tall; expect(high).toBeGreaterThan(room * LIFT - 2); expect(high).toBeLessThanOrEqual(room * LIFT + 0.01);
    for (let k = 0; k < 12; k++) a = aimAt(r, m, px, --py, SIZE, [], ALL, a.from); const back = a.from.z; expect(back).toBeLessThan(z0 - 1);
    a = aimAt(r, m, px, py, SIZE, [], ALL, a.from); expect(a.from.z).toBeCloseTo(back, 5); // 손을 멈추면 그대로 있다
    const low = a.up; for (let k = 0; k < 6; k++) a = aimAt(r, m, px, ++py, SIZE, [], ALL, a.from); expect(a.from.z).toBeCloseTo(back, 5); expect(a.up).toBeLessThan(low);
  });
  it("든 채로 옆으로 옮기면 높이가 그대로다(모서리 카메라)", () => { const { r, m, screen } = setup("sidebar", 228, 200, "corner"), [px, py] = screen(0, 20, 80); let a = aimAt(r, m, px, py, SIZE, [], ALL, { x: 0, z: 80 }); const up = a.up; for (let k = 1; k <= 20; k++) a = aimAt(r, m, px + k, py, SIZE, [], ALL, a.from); expect(up).toBeCloseTo(20, 1); expect(a.up).toBeCloseTo(up, 1); });
  it("든 채로 탁자 위로 가면 그 위에 놓인다", () => { const { r, m, screen } = setup("dock", 1180, 170, "decor"), t: Top = { fid: "t", i: 0, y: 12, x0: -15, x1: 15, hz: 10, z: 0, at: { x: 40, z: 60, yaw: 0 } }, a = aimAt(r, m, ...screen(40, 20, 60), { ...SIZE, tall: 6 }, [t], ALL, { x: 10, z: 60 }); expect(a).toMatchObject({ on: "top", fid: "t", y: 12 }); expect(a.up).toBeCloseTo(8, 1); });
  it("저장한 앞뒤 자리는 방 크기가 바뀌어도 같은 쪽이고, 가리킨 바닥을 읽는다", () => { const { r, m, screen } = setup("sidebar", 228, 200, "front"); for (const d of [0, 0.4, 1]) expect(toDepth(r, fromDepth(r, d, 5), 5)).toBeCloseTo(d); expect(toDepth(r, 999, 5)).toBe(1); const p = floorAt(r, m, ...screen(12, 0, 90))!; expect(p.x).toBeCloseTo(12, 1); expect(p.z).toBeCloseTo(90, 1); expect(floorAt(r, m, ...screen(12, 40, 0))).toBeNull(); });
});
it("가리킨 가구 윗면의 자리를 준다. 윗면 밖이면 null", () => {
  for (const v of VIEWS) { const { r, m, screen } = setup(...v), t: Top = { fid: "t", i: 0, y: 14, x0: -20, x1: 20, hz: 10, z: 0, at: { x: 5, z: 20, yaw: 0 } }, [px, py] = screen(12, 14, 24), hit = topAt(r, m, px, py, [t])!; expect(hit.x).toBeCloseTo(12, 1); expect(hit.z).toBeCloseTo(24, 1); expect(hit.y).toBeCloseTo(14); const up = screen(5, 24, 20) as [number, number]; expect(topAt(r, m, ...up, [{ ...t, hz: 0.5 }])).toBeNull(); expect(topAt(r, m, ...up, [{ ...t, hz: 0.5 }], 20)!.y).toBeCloseTo(24, 0); expect(topAt(r, m, ...(screen(40, 14, 24) as [number, number]), [t])).toBeNull(); }
});
