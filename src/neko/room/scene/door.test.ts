import { expect, it, vi } from "vitest";
import { CatDoor } from "../../engine/cat-door";
import { stageS } from "../../engine/stage-scale";
import { Body } from "../../voxel/voxel-body";
import type { VoxelView } from "../../voxel/voxel-gl";
import { roomOf } from "../../voxel/voxel-room";
import { Gate } from "./door";
import type { Frame } from "./frame";

const W = 228, H = 200, S = stageS(W, H - 6, "sidebar"), room = roomOf("sidebar", { W, H, floorY: H - 6, S });
function through(way: 1 | -1, body: Body) {
  const gate = new Gate({ upload: vi.fn(() => ({})), free: vi.fn() } as unknown as VoxelView), door = new CatDoor("right", way), dt = 1 / 120, fars: number[] = []; expect(gate.walk(dt, body, door, 40)).toBeNull(); // 아직 안 세운 문
  gate.begin({ W, H, room, ink: [0, 0, 0], stage: { door } } as unknown as Frame, false, () => [[-9, 0], [9, 0], [9, 34], [-9, 34]], []);
  for (let t = 0, done = false; t < 20 && !done; t += dt) { door.step(dt); const r = gate.walk(dt, body, door, 40)!; fars.push(r.far); done = r.done; }
  return fars;
}

it("갓 뜬 방의 몸은 아직 자리가 없다: 문 너머에 세우는 것은 걸음이 아니고, 걸은 거리는 언제나 숫자다", () => {
  const body = new Body(), fars = through(1, body); expect(body.x).not.toBeNaN(); expect(fars.every((f) => f >= 0 && f < 1)).toBe(true); expect(fars[0]).toBeLessThan(0.1); expect(fars.reduce((a, b) => a + b, 0)).toBeGreaterThan(60);
});
it("나갈 때도 걸은 만큼만 잰다", () => {
  const body = new Body(); body.set(0, 50); const fars = through(-1, body); expect(fars.every((f) => f >= 0 && f < 1)).toBe(true); expect(body.z).toBeLessThan(-50);
});
it("들어올 때는 꼬리가 문짝을 다 벗어난 데까지 걷는다: 더 가까이 서면 꼬리에 걸린 문이 덜 닫힌 채 가라앉는다", () => {
  const body = new Body(); through(1, body); expect(body.z).toBeGreaterThan(50); expect(body.z).toBeLessThan(room.d - 8);
});
