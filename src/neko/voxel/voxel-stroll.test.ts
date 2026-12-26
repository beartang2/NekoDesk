import { describe, expect, it } from "vitest";
import { stageS } from "../engine/stage-scale";
import { boundsOf, hitBox, hitMesh, onPanel, project } from "./voxel-pick";
import { aimAt, carryAt, floorAt, rayAt } from "./voxel-place";
import { place } from "./voxel-gl";
import { Grid } from "./voxel-grid";
import { meshOf } from "./voxel-mesh";
import { camOf, roomOf, viewIn, type Shot } from "./voxel-room";
import { NECK_TURN, Stroll, gazeTo, wrap, type Drive } from "./voxel-stroll";

const base: Drive = { x: 0, to: null, lane: 80, pace: 23, slide: null, free: true, mill: 0, cam: 0, turn: 1, face: null, gaze: null, side: 0.75, stride: 12 }, DT = 1 / 30;
const run = (s: Stroll, n: number, f: (i: number) => Partial<Drive>) => { for (let i = 0; i < n; i++) s.step(DT, { ...base, ...f(i) }); };
const W = 320, H = 240, setup = (shot: Shot) => { const r = roomOf("sidebar", { W, H, floorY: H - 6, S: stageS(W, H - 6, "sidebar") }), m = viewIn(camOf(r, shot, W / H), W / H).m; return { r, m }; };

describe("걸음", () => {
  it("비스듬히 걸을 때 앞뒤도 같이 가서 가로로 다 왔을 때 앞뒤도 다 와 있고, 몸은 가는 쪽을 본다", () => {
    const s = new Stroll(); s.step(DT, base); let x = 0; for (let i = 0; i < 60 && x < 40; i++) { x = Math.min(40, x + 23 * DT); s.step(DT, { ...base, x, to: 40, lane: 110 }); if (i === 30) expect(Math.abs(wrap(s.dir - Math.atan2(40, 30)))).toBeLessThan(0.25); }
    expect(s.z).toBeGreaterThan(104); expect(s.walk).toBeGreaterThan(0.9);
  });
  it("발은 간 거리만큼만 움직이고, 앞뒤로만 가도 걷는다. 앉아 있으면 미끄러지지 않는다", () => {
    const s = new Stroll(); s.step(DT, base); const g0 = s.gait; run(s, 40, () => ({ lane: 100 })); expect(s.z).toBeCloseTo(100, 0); expect(((s.gait - g0) * 12) / (Math.PI * 2)).toBeGreaterThan(18); expect(((s.gait - g0) * 12) / (Math.PI * 2)).toBeLessThan(30);
    const was = s.z; run(s, 30, () => ({ lane: 60, free: false })); expect(s.z).toBe(was);
  });
  it("한 번에 갈 수 있는 앞뒤 거리는 걷는 빠르기를 크게 안 넘는다", () => { const s = new Stroll(); s.step(DT, base); let was = s.z; run(s, 30, () => ({ lane: 140 })); for (let i = 0; i < 10; i++) { was = s.z; s.step(DT, { ...base, lane: 140 }); expect(Math.abs(s.z - was)).toBeLessThanOrEqual(23 * 1.25 * DT + 1e-6); } });
  it("좌우로 돌아설 때 얼굴이 보이는 쪽(카메라 앞)으로 돈다. 비스듬한 카메라에서도 같다", () => {
    for (const cam of [0, 0.62]) { const s = new Stroll(); s.step(DT, { ...base, cam }); let x = 0; run(s, 40, () => ({ cam, x: (x += 23 * DT), to: 999 })); expect(Math.sin(s.dir)).toBeGreaterThan(0.9); let front = false; run(s, 40, () => { if (Math.abs(wrap(s.dir - cam)) < 0.5) front = true; return { cam, x: (x -= 23 * DT), to: -999 }; }); expect(front).toBe(true); expect(Math.sin(s.dir)).toBeLessThan(-0.9); }
  });
  it("보는 것이 옆에 있으면 고개가 가고, 목이 다 돌면 몸이 따라 돈다", () => {
    const s = new Stroll(); s.step(DT, { ...base, turn: 0 }); run(s, 60, () => ({ turn: 0, gaze: { yaw: 0.6, pitch: 0.2 } })); expect(s.yaw).toBeGreaterThan(0.4); expect(Math.abs(s.dir)).toBeLessThan(0.05); expect(s.pitch).toBeGreaterThan(0.1);
    run(s, 90, () => ({ turn: 0, gaze: { yaw: -1.5, pitch: 0 } })); expect(s.yaw).toBeLessThan(-0.7); expect(s.yaw).toBeGreaterThanOrEqual(-NECK_TURN); expect(s.dir).toBeLessThan(-0.4); expect(gazeTo([0, 0, 0], [1, 0, 1]).yaw).toBeCloseTo(Math.PI / 4);
  });
});
describe.each(["front", "corner"] as Shot[])("%s 카메라에서 가리키기", (shot) => {
  const { r, m } = setup(shot), g = new Grid(2).fill([-6, 6, 0, 12, -4, 4], () => ({ c: [1, 2, 3], a: 1, e: false })), d = meshOf(g);
  it("돌아선 덩어리의 한가운데를 누르면 맞고, 옆으로 벗어나면 안 맞는다. 겹치면 앞에 있는 것이 이긴다", () => {
    const near = place(10, 0, 110, 0.9), far = place(10, 0, 70, -0.4), at = (z: number) => rayAt(r, m, ...project(m, W, H, [10, 6, z]));
    for (const [t, z] of [[near, 110], [far, 70]] as const) { expect(hitBox(at(z), t, boundsOf(d))).not.toBeNull(); expect(hitMesh(at(z), t, d)).toBeCloseTo(hitBox(at(z), t, boundsOf(d))!, 3); }
    const [px, py] = project(m, W, H, [10, 6, 110]); expect(hitMesh(rayAt(r, m, px + 30, py), near, d)).toBeNull(); const ray = rayAt(r, m, px, py), behind = place(ray.x(60), ray.y(60) - 6, 60); expect(hitMesh(ray, near, d)!).toBeGreaterThan(hitMesh(ray, behind, d)!);
  });
  it("바닥을 가리키면 그 자리, 벽을 가리키면 바닥이 아니다", () => { const p = floorAt(r, m, ...project(m, W, H, [12, 0, 90]))!; expect(p.x).toBeCloseTo(12, 1); expect(p.z).toBeCloseTo(90, 1); expect(floorAt(r, m, ...project(m, W, H, [12, 40, 0]))).toBeNull(); });
  it("돌려 세운 소품 판 위의 점을 되찾는다", () => { const yaw = shot === "corner" ? 0.62 : 0, u = 14, out = 11, c = Math.cos(yaw), s = Math.sin(yaw), q = onPanel(rayAt(r, m, ...project(m, W, H, [5 + u * c + out * s, 9, 80 - u * s + out * c])), [5, 80], yaw, out); expect(q.u).toBeCloseTo(u, 2); expect(q.y).toBeCloseTo(9, 2); });
});
it("모서리 카메라에서 왼쪽 벽을 가리키면 든 네코는 그 벽을 따라 올라가고, 물건은 그 벽 밑에 놓인다", () => {
  const { r, m } = setup("corner"), lim = r.w / 2 - 10, p = project(m, W, H, [-lim, 40, 90]), c = carryAt(r, m, ...p, 21, [63, r.d - 10]); expect(c.x).toBeCloseTo(-lim, 1); expect(c.y).toBeCloseTo(40, 0); expect(c.z).toBeCloseTo(90, 0);
  const a = aimAt(r, m, ...project(m, W, H, [-r.w / 2, 40, 90]), { hw: 5, hz: 5, tall: 10 }, [], []); expect(a.on).toBe("floor"); if (a.on === "floor") { expect(a.x).toBeLessThan(-r.w / 2 + 7); expect(Math.abs(a.z - 90)).toBeLessThan(12); }
});
it("창을 넓히거나 높여도 1px 이 세계로 얼마인지는 두 구도 모두 그대로다(물건이 커지지 않는다)", () => {
  const per = (shot: Shot, w: number, h: number) => (2 * camOf(roomOf("sidebar", { W: w, H: h, floorY: h - 6, S: 0.5 }), shot, w / h).half) / h;
  for (const shot of ["front", "corner"] as Shot[]) for (const [w, h] of [[228, 150], [320, 240], [500, 320]]) expect(per(shot, w, h)).toBeCloseTo(per(shot, 228, 200), 6);
});
