import { describe, expect, it } from "vitest";
import { Body, NECK_TURN, standable, wayTo, wrap, type Pose, type Solid, type Spot } from "./voxel-body";
import { nextStop, stops } from "./voxel-roam";

const DT = 1 / 120, PACE = 23, floor = (solids: Solid[] = []) => ({ half: 70, back: 10, front: 120, solids });
const at = (x: number, z: number, dir = 0, solids: Solid[] = []) => { const b = new Body(); b.set(x, z, dir); b.floor = floor(solids); return b; };
/** 목적지까지 걸려서 지난 자리들 */
const go = (b: Body, to: Spot, max = 40) => { const path: (Spot & { dir: number; gait: number })[] = []; for (let t = 0; t < max; t += DT) { const done = b.step(DT, to, PACE); path.push({ x: b.x, z: b.z, dir: b.dir, gait: b.gait }); if (done) return path; } throw new Error("못 갔다"); };
const base: Pose = { on: "floor", x: 0, face: null, cam: 0, gaze: null, mill: 0, stride: 12 }, still = (b: Body, n: number, p: Partial<Pose>) => { for (let i = 0; i < n; i++) b.frame(1 / 30, { ...base, x: b.x, ...p }); };

describe("걷기", () => {
  it.each([[40, 0], [-40, 0], [0, 50], [30, -40], [-50, 45]])("(%i, %i) 만큼 떨어진 곳까지 몸이 향한 쪽으로만 나아가 닿는다(옆으로 미끄러지지 않는다)", (dx, dz) => {
    const b = at(0, 60, 0.3), path = go(b, { x: dx, z: 60 + dz }); expect(Math.hypot(b.x - dx, b.z - 60 - dz)).toBeLessThan(1.1);
    for (let i = 1; i < path.length; i++) { const p = path[i - 1], q = path[i], d = Math.hypot(q.x - p.x, q.z - p.z); if (d < 1e-3 || Math.hypot(q.x - dx, q.z - 60 - dz) < 6) continue; expect(Math.abs(wrap(Math.atan2(q.x - p.x, q.z - p.z) - q.dir))).toBeLessThan(0.02); expect(d / DT).toBeLessThanOrEqual(PACE * 1.01); }
  });
  it("뒤에 있는 곳으로는 돌아선 다음 간다. 뒷걸음치지 않는다", () => { const b = at(0, 60, Math.PI / 2), path = go(b, { x: -40, z: 60 }), far = Math.max(...path.map((p) => p.x)); expect(far).toBeLessThan(6); });
  it("발은 간 거리만큼 움직인다", () => { const b = at(0, 60, Math.PI / 2), path = go(b, { x: 50, z: 60 }), turns = (path[path.length - 1].gait - path[0].gait) / (Math.PI * 2); expect(turns * 12).toBeGreaterThan(46); expect(turns * 12).toBeLessThan(58); });
  it("가는 길의 가구와 물건을 돌아서 간다. 돌아간 가구도 뚫지 않는다", () => { for (const yaw of [0, Math.PI / 4]) { const s: Solid = { x: 20, z: 60, hw: 14, hz: 9, yaw }, b = at(-20, 60, Math.PI / 2, [s]); for (const p of go(b, { x: 60, z: 60 })) { const c = Math.cos(yaw), q = Math.sin(yaw), x = (p.x - s.x) * c - (p.z - s.z) * q, z = (p.x - s.x) * q + (p.z - s.z) * c; expect(Math.abs(x) < s.hw && Math.abs(z) < s.hz).toBe(false); } } expect(wayTo({ x: -20, z: 30 }, { x: 60, z: 30 }, floor([{ x: 20, z: 90, hw: 8, hz: 8 }]))).toEqual({ x: 60, z: 30 }); });
  it("물건 속은 설 자리가 아니다: 가장 가까운 바깥으로, 벽 쪽이 막히면 다른 쪽으로", () => { const p = standable({ x: 22, z: 16 }, floor([{ x: 20, z: 14, hw: 10, hz: 8 }])); expect(p.z >= 14 + 16 - 0.01 || Math.abs(p.x - 20) >= 18 - 0.01).toBe(true); expect(standable({ x: 500, z: -5 }, floor())).toEqual({ x: 70, z: 10 }); });
});
describe("서 있기와 보기", () => {
  it("온 쪽을 그대로 보고 선다. 등을 보인 채로는 오래 안 있는다", () => { const side = at(0, 60, 1.4); still(side, 90, {}); expect(side.dir).toBeCloseTo(1.4); const away = at(0, 60, 3); still(away, 20, {}); expect(away.dir).toBeCloseTo(3); still(away, 120, {}); expect(Math.abs(away.dir)).toBeLessThan(1.4); });
  it("옆을 보면 고개가 가고, 목이 다 돌면 몸이 따라 돈다", () => { const b = at(0, 60, 0); still(b, 60, { gaze: { yaw: 0.7, pitch: 0.3 } }); expect(b.yaw).toBeGreaterThan(0.45); expect(b.dir).toBeCloseTo(0); expect(b.pitch).toBeGreaterThan(0.15); still(b, 90, { gaze: { yaw: -1.6, pitch: 0 } }); expect(b.dir).toBeLessThan(-0.9); expect(Math.abs(b.yaw)).toBeLessThanOrEqual(NECK_TURN); });
  it("활동 소품을 쓸 때는 정해 준 쪽으로 돌아선다", () => { const b = at(0, 60, 2.5); still(b, 60, { face: 0.75 }); expect(b.dir).toBeCloseTo(0.75, 1); });
});
describe("들기와 던지기", () => {
  it("탈것을 타면 앞뒤로 튀지 않고 잦아들고, 돌아오는 비행은 던지기 전의 앞뒤 자리로 온다", () => {
    const throwIt = () => { const b = at(0, 60); still(b, 5, {}); still(b, 40, { on: "hand", hand: { z: 90, k: 385, d: 32 } }); for (let i = 0; i < 6; i++) still(b, 1, { on: "hand", hand: { z: 90 + i * 6, k: 385, d: 32 } }); return b; };
    const here = throwIt(); still(here, 90, { on: "air", glide: "here" }); const z = here.z; still(here, 30, { on: "air", glide: "here" }); expect(here.z).toBeCloseTo(z, 0); const home = throwIt(); still(home, 150, { on: "air", glide: "home" }); expect(Math.abs(home.z - 60)).toBeLessThan(4);
  });
  const hand = (z: number) => ({ on: "hand" as const, hand: { z, k: 385, d: 32 } });
  it("손을 따라 앞뒤로도 오고, 휘둘러 놓으면 그쪽으로 날아가다 벽에 부딪혀 돌아온다", () => {
    const b = at(0, 100); still(b, 40, hand(60)); expect(b.z).toBeCloseTo(60, 0); for (let i = 0; i < 6; i++) still(b, 1, hand(60 - i * 9)); const z0 = b.z; still(b, 3, { on: "air" }); expect(b.z).toBeLessThan(z0 - 5);
    let back = false, was = b.z; for (let i = 0; i < 40; i++) { still(b, 1, { on: "air" }); if (b.z > was + 0.5) back = true; was = b.z; expect(b.z).toBeGreaterThanOrEqual(8); } expect(back).toBe(true); still(b, 60, {}); const rest = b.z; still(b, 10, {}); expect(b.z).toBeCloseTo(rest, 1);
  });
  it("뛰면 몸이 향한 쪽으로 간다", () => { const b = at(0, 60, 0); expect(Math.abs(b.leap(40))).toBeLessThan(1e-9); still(b, 6, { on: "air" }); expect(b.z).toBeGreaterThan(66); expect(at(0, 60, Math.PI / 2).leap(40)).toBeCloseTo(40); });
});
describe("혼자 돌아다니기", () => {
  const sights = { floor: floor([{ id: "box", x: 30, z: 20, hw: 14, hz: 10 }]), things: [{ id: "box", x: 30, z: 20, hw: 14, hz: 10, tall: 14 }, { id: "ball", x: -30, z: 80, hw: 6, hz: 6, tall: 12 }], windows: [{ x: -20, y: 50 }], rug: { x: 0, z: 90 } };
  it("들르는 곳은 모두 설 수 있는 바닥이고, 물건 앞에서는 그 물건을 본다", () => { for (const s of stops(sights)) { expect(Math.abs(s.x)).toBeLessThanOrEqual(70); expect(s.z).toBeGreaterThanOrEqual(10); expect(s.z).toBeLessThanOrEqual(120); expect(s.rest).toBeGreaterThan(3); } expect(stops(sights).find((s) => s.key === "ball")!.look![0]).toBe(-30); });
  it("가까운 곳과 방금 들른 곳은 빼고 고른다", () => { const from = { x: -30, z: 95 }; for (let i = 0; i < 60; i++) { const s = nextStop(sights, from, ["window0", "corner1"])!; expect(Math.hypot(s.x - from.x, s.z - from.z)).toBeGreaterThan(34); expect(["window0", "corner1"]).not.toContain(s.key); } });
});
