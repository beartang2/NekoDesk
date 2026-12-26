import { expect, it } from "vitest";
import { CAST, castMaps, mul, place } from "./voxel-gl";
import { HAIR, MeshBuilder, STRIDE } from "./voxel-mesh";
const at = (m: Float32Array, p: number[]) => [0, 1, 2].map((a) => m[a] * p[0] + m[4 + a] * p[1] + m[8 + a] * p[2] + m[12 + a]);
it("그림자는 바닥과 뒷벽에 납작하게 앉고, 두 그림자가 만나는 모서리에서 이어진다. 바닥에 닿은 데는 제자리다", () => {
  const [floor, wall] = castMaps().map((c) => c.m);
  for (const p of [[3, 20, 14], [-9, 6, 40], [0, 33, 2]]) {
    expect(at(floor, p)[1]).toBeCloseTo(CAST.y); expect(at(wall, p)[2]).toBeCloseTo(CAST.wall);
    // 같은 빛줄기 위에 있다: 물건 → 그림자가 늘 (x, -1, z) 쪽
    for (const q of [at(floor, p), at(wall, p)]) { const t = p[1] - q[1]; expect(q[0] - p[0]).toBeCloseTo(CAST.x * t, 3); expect(q[2] - p[2]).toBeCloseTo(CAST.z * t, 3); }
  }
  expect(at(floor, [5, CAST.y, 20])).toEqual([5, CAST.y, 20].map((v) => expect.closeTo(v, 4)));
  const moved = mul(floor, place(4, 0, 1)); expect(at(moved, [0, CAST.y, 0])[0]).toBeCloseTo(4);
});
it("누르는 면보다 낮은 데는 그림자를 안 드리운다: 빛이 거꾸로 가 물건 앞쪽 바닥에 점선이 생겼다", () => {
  const [floor, wall] = castMaps(), left = ({ over: [a, b, c] }: typeof floor, p: number[]) => a * p[1] + b * p[2] - c;
  for (const map of [floor, wall]) for (const p of [[2, 9, 14], [2, 0.3, 14], [2, 9, 0.1]]) {
    const to = at(map.m, p); expect(left(map, to)).toBeCloseTo(0); // 눌린 자리는 늘 그 면 위다
    if (left(map, p) < 0) expect(to[2]).toBeGreaterThan(p[2]); // 버리는 데는 앞쪽으로 나오던 것들뿐
    else expect(to[2]).toBeLessThanOrEqual(p[2]);
  }
});
it("블록보다 가는 막대(수염)는 그림자를 안 드리우는 표시가 붙는다", () => {
  const { v } = new MeshBuilder().rod([0, 0, 0], [3, 0, 0], 0.24, [90, 80, 100]).done(); expect(v.length).toBeGreaterThan(0);
  for (let i = STRIDE - 1; i < v.length; i += STRIDE) expect(v[i]).toBeCloseTo(HAIR);
});
