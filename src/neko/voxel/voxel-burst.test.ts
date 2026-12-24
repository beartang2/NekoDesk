import { expect, it } from "vitest";
import type { NekoAppearance } from "../engine/neko-engine";
import { cellAt, cellsOf } from "../screen/yardMorph";
import { burstMesh, cubesOf, flight } from "./voxel-burst";
import { catFace, catMeshes, catPose } from "./voxel-cat";
import { ident } from "./voxel-gl";
import { STRIDE } from "./voxel-mesh";

const LOOK: NekoAppearance = { coat: "cheese", color: "#e2984a", patterns: [], seed: 3, eye: "green", fur: "short", ear: "pointy", tail: "long", build: "normal", legs: "normal", soft: 0.6 };
it("처음에는 제자리에 온전하고, 끝에는 다 사라진다. 귀가 발보다 먼저 풀린다", () => {
  for (let n = 1; n < 400; n++) for (const h of [0, 0.5, 1]) { const a = flight(n, h, 0), z = flight(n, h, 1); expect(Math.abs(a.side) + Math.abs(a.up) + Math.abs(a.deep)).toBe(0); expect(a.size).toBe(1); expect(z.size).toBeLessThan(0.001); let was = 1; for (let t = 0; t <= 1; t += 0.05) { const f = flight(n, h, t); expect(f.size).toBeLessThanOrEqual(was + 1e-9); was = f.size; } }
  let ear = 0, foot = 0; for (let n = 1; n < 200; n++) { ear += flight(n, 1, 0.35).up; foot += flight(n, 0, 0.35).up; } expect(ear).toBeGreaterThan(foot * 5);
});
it("네코를 블록으로 나누면 몸 자리에 있고 눈 색이 남으며, 흩어질수록 넓어진다", () => {
  const m = catMeshes(LOOK), M = catPose({ t: 0, still: true }, m, ident()), cubes = cubesOf([{ data: m.body, m: M.body }, { data: m.head, m: M.head }, { data: catFace(LOOK, "basic"), m: M.head, top: true }, ...m.legs.map((data, i) => ({ data, m: M.legs[i] }))]);
  expect(cubes.length).toBeGreaterThan(200); expect(cubes.length).toBeLessThan(2500); expect(cubes.some((c) => c.c[0] < 0.2 && c.c[1] < 0.2)).toBe(true); // 동공
  for (const c of cubes) { expect(Math.abs(c.x)).toBeLessThan(14); expect(c.y).toBeGreaterThan(-2); expect(c.y).toBeLessThan(36); }
  const wide = (t: number) => { const { v } = burstMesh(cubes, t); let a = Infinity, b = -Infinity; for (let i = 0; i < v.length; i += STRIDE) { a = Math.min(a, v[i]); b = Math.max(b, v[i]); } return b - a; };
  expect(wide(0.5)).toBeGreaterThan(wide(0) * 1.8); expect(burstMesh(cubes, 1).i.length).toBe(0); expect(burstMesh(cubes, 0).i.length).toBe(cubes.length * 36);
});
it("마당: 그림에서 진한 칸만 읽고, 모이면 그 칸에 딱 맞는다", () => {
  const px = new Uint8ClampedArray(4 * 4 * 4), dot = (x: number, y: number, a: number) => px.set([200, 100, 50, a], (y * 4 + x) * 4); dot(1, 0, 255); dot(2, 3, 255); dot(0, 3, 60); // 마지막은 옅은 그림자
  const cells = cellsOf(px, 4, 4); expect(cells.map((c) => [c.x, c.y, c.h])).toEqual([[1, 0, 1], [2, 3, 0]]); for (const c of cells) { const a = cellAt(c, 0); expect(Math.abs(a.dx) + Math.abs(a.dy)).toBe(0); expect(a.size).toBeCloseTo(5); expect(cellAt(c, 1).size).toBeLessThan(0.01); }
});
