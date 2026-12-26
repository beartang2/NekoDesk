import { expect, it } from "vitest";
import { CAST, castMaps, mul, place } from "./voxel-gl";
const at = (m: Float32Array, p: number[]) => [0, 1, 2].map((a) => m[a] * p[0] + m[4 + a] * p[1] + m[8 + a] * p[2] + m[12 + a]);
it("그림자는 바닥과 뒷벽에 납작하게 앉고, 두 그림자가 만나는 모서리에서 이어진다. 바닥에 닿은 데는 제자리다", () => {
  const [floor, wall] = castMaps();
  for (const p of [[3, 20, 14], [-9, 6, 40], [0, 33, 2]]) {
    expect(at(floor, p)[1]).toBeCloseTo(CAST.y); expect(at(wall, p)[2]).toBeCloseTo(CAST.wall);
    // 같은 빛줄기 위에 있다: 물건 → 그림자가 늘 (x, -1, z) 쪽
    for (const q of [at(floor, p), at(wall, p)]) { const t = p[1] - q[1]; expect(q[0] - p[0]).toBeCloseTo(CAST.x * t, 3); expect(q[2] - p[2]).toBeCloseTo(CAST.z * t, 3); }
  }
  expect(at(floor, [5, CAST.y, 20])).toEqual([5, CAST.y, 20].map((v) => expect.closeTo(v, 4)));
  const moved = mul(floor, place(4, 0, 1)); expect(at(moved, [0, CAST.y, 0])[0]).toBeCloseTo(4);
});
