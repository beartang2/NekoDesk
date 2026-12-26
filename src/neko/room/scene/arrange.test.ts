import { describe, expect, it, vi } from "vitest";
import { stageS } from "../../engine/stage-scale";
import { place } from "../../voxel/voxel-gl";
import { project } from "../../voxel/voxel-pick";
import { camOf, roomOf, viewIn } from "../../voxel/voxel-room";
import { Arranger } from "./arrange";
import type { Frame } from "./frame";
import type { Furnishing, Thing } from "./furnish";

/** 사이드바 방의 꾸미기 구도에서 바닥 가운데의 공 하나 */
function setup(type: "gift" | "furniture" = "gift") {
  const W = 228, H = 200, room = roomOf("sidebar", { W, H, floorY: H - 6, S: stageS(W, H - 6, "sidebar") }), view = viewIn(camOf(room, "decor", W / H), W / H), frame = { room, view, W, H, ms: 0 } as unknown as Frame;
  const ball = { id: "a", type, x: 0, y: 0, z: 90, hw: 6, hz: 6, tall: 12, yaw: 0, grounded: true, wall: false, on: null, m: place(0, 0, 90), b: { lo: [-6, 0, -6], hi: [6, 12, 6] } } as unknown as Thing;
  const furnish = { things: [ball], tops: [], carry: null, settle: vi.fn() } as unknown as Furnishing, arranger = new Arranger(furnish, () => frame, () => {}), at = (x: number, y: number, z: number) => project(view.m, W, H, [x, y, z]);
  const grab = at(0, 6, 90), foot = at(0, 0, 90), over = (x: number, y: number): [number, number] => { const p = at(x, y, 0); return [p[0] + grab[0] - foot[0], p[1] + grab[1] - foot[1]]; }; // 공의 바닥이 벽의 (x, y) 에 겹쳐 보이는 손 자리
  const wait = (ms: number) => { for (let t = 0; t < ms; t += 50) { frame.ms += 50; arranger.tick(frame); } };
  expect(arranger.down(...grab)).toBe(true); return { arranger, furnish, over, wait };
}

describe("벽에 걸기", () => {
  it("벽 아래쪽을 가리킨 채 가만히 있으면 0.8초 뒤 그 자리에 걸리고, 그 뒤로는 벽을 따라 움직인다", () => {
    const { arranger, furnish, over, wait } = setup(); arranger.move(...over(0, 12)); expect(furnish.carry?.on).toBe("floor"); wait(500); expect(furnish.carry?.hang?.p).toBeGreaterThan(0); expect(furnish.carry?.on).toBe("floor");
    wait(500); expect(furnish.carry).toMatchObject({ on: "wall", hang: null }); expect(furnish.carry?.y).toBeCloseTo(11, 0); arranger.move(...over(22, 30)); expect(furnish.carry?.on).toBe("wall"); expect(furnish.carry?.x).toBeCloseTo(22, 0);
  });
  it("움직이는 동안과 바닥 위에서는 안 걸린다", () => {
    const { arranger, furnish, over, wait } = setup(); for (let k = 0; k < 12; k++) { arranger.move(...over(k % 2 ? 20 : -20, 12)); wait(200); } expect(furnish.carry?.on).toBe("floor"); arranger.move(...over(0, -40)); wait(2000); expect(furnish.carry).toMatchObject({ on: "floor", hang: null });
  });
  it("가구는 벽에 안 걸린다", () => { const { arranger, furnish, over, wait } = setup("furniture"); arranger.move(...over(0, 12)); wait(2000); expect(furnish.carry?.on).toBe("floor"); });
});
