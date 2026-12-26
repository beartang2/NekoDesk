import { describe, expect, it } from "vitest";
import { stageS } from "../engine/stage-scale";
import { place } from "./voxel-gl";
import { Grid } from "./voxel-grid";
import { meshOf } from "./voxel-mesh";
import { boundsOf, hitBox, hitMesh, onPanel, project, screenBox } from "./voxel-pick";
import { rayAt } from "./voxel-place";
import { camOf, roomOf, viewIn, type Shot } from "./voxel-room";

const W = 320, H = 240;
describe.each(["front", "corner", "decor"] as Shot[])("%s 카메라에서 가리키기", (shot) => {
  const r = roomOf("sidebar", { W, H, floorY: H - 6, S: stageS(W, H - 6, "sidebar") }), m = viewIn(camOf(r, shot, W / H), W / H).m, d = meshOf(new Grid(2).fill([-6, 6, 0, 12, -4, 4], () => ({ c: [1, 2, 3], a: 1, e: false })));
  it("돌아선 덩어리의 한가운데를 누르면 맞고, 옆으로 벗어나면 안 맞는다. 겹치면 앞에 있는 것이 이긴다", () => {
    const near = place(10, 0, 110, 0.9), far = place(10, 0, 70, -0.4), at = (z: number) => rayAt(r, m, ...project(m, W, H, [10, 6, z]));
    for (const [t, z] of [[near, 110], [far, 70]] as const) { expect(hitBox(at(z), t, boundsOf(d))).not.toBeNull(); expect(hitMesh(at(z), t, d)).toBeCloseTo(hitBox(at(z), t, boundsOf(d))!, 3); }
    const [px, py] = project(m, W, H, [10, 6, 110]); expect(hitMesh(rayAt(r, m, px + 40, py), near, d)).toBeNull(); const ray = rayAt(r, m, px, py), behind = place(ray.x(60), ray.y(60) - 6, 60); expect(hitMesh(ray, near, d)!).toBeGreaterThan(hitMesh(ray, behind, d)!);
    const b = screenBox(m, W, H, near, boundsOf(d)); expect(px).toBeGreaterThan(b.x0); expect(px).toBeLessThan(b.x1); expect(py).toBeGreaterThan(b.y0); expect(py).toBeLessThan(b.y1);
  });
  it("돌려 세운 소품 판 위의 점을 되찾는다", () => { const yaw = shot === "corner" ? 0.62 : 0, u = 14, out = 11, c = Math.cos(yaw), s = Math.sin(yaw), q = onPanel(rayAt(r, m, ...project(m, W, H, [5 + u * c + out * s, 9, 80 - u * s + out * c])), [5, 80], yaw, out); expect(q.u).toBeCloseTo(u, 2); expect(q.y).toBeCloseTo(9, 2); });
});
