/**
 * 구석의 장난감 바구니와 낚싯대(사용자 2026-12-26 — 앞에서 본 그림을 부풀린 것이라 옆에서 보면 넙적했다). 바구니는 속이 빈 둥근 입체고, 막대·실·깃털은
 * 엔진이 셈한 자리(NekoController.wandLine)를 잇는 늘어나는 블록이라 휘두르는 대로 따라간다
 */
import { ident, type Mat4 } from "./voxel-gl";
import { Grid, type Cell } from "./voxel-grid";
import { MeshBuilder, meshOf, type MeshData } from "./voxel-mesh";
import { CAT_H } from "./voxel-cat";

type V3 = [number, number, number];
type RGB = readonly [number, number, number];
/** 2D 의 1·S 가 세계의 얼마 */
const U = CAT_H / 100, CELL = 1.1;
/** 바구니의 바깥 반지름·높이(2D 의 폭 44·S, 높이 23·S). 앞뒤로도 이만큼이다 */
export const BASKET = { r: 22 * U, h: 23 * U };
const WEAVE: RGB[] = [[208, 156, 98], [186, 132, 78]], RIM: RGB = [166, 114, 64], DARK: RGB = [122, 82, 48];

/** 바닥 가운데가 (0, 0, 0). 위가 조금 벌어지고, 테두리는 한 칸 넓고, 겉은 엇갈려 엮은 무늬 */
export function basketMesh(): MeshData {
  const g = new Grid(CELL), rows = Math.round(BASKET.h / CELL), cell = (c: RGB): Cell => ({ c, a: 1, e: false }), n = Math.round(BASKET.r / CELL);
  for (let j = 0; j < rows; j++) {
    const rim = j === rows - 1, r = rim ? n : n - 1 - (j < rows * 0.35 ? 1 : 0);
    for (let i = -r; i < r; i++) for (let k = -r; k < r; k++) {
      const q = Math.hypot(i + 0.5, k + 0.5); if (q > r + 0.05) continue;
      const wall = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => Math.hypot(i + 0.5 + a, k + 0.5 + b) > r + 0.05) || q > r - 1.2; if (!wall && j > 0) continue;
      g.set(i, j, k, cell(!wall ? DARK : rim ? RIM : WEAVE[(Math.floor((Math.atan2(k + 0.5, i + 0.5) / Math.PI + 1) * r * 0.8) + j) & 1]));
    }
  }
  return meshOf(g, true);
}
/** 한 변 1 인 블록(가운데가 0). 늘여 쓴다 */
export const unitCube = (c: RGB): MeshData => { const g = new Grid(1); g.set(0, 0, 0, { c, a: 1, e: false }); return new MeshBuilder().grid(g, [-0.5, -0.5, -0.5], true).done(); };

/** a 에서 b 까지 굵기 w 로 잇는 블록의 틀(블록의 y 가 그 방향) */
export function stick(a: V3, b: V3, w: number, d = w): Mat4 {
  const y = b.map((v, q) => v - a[q]) as V3, L = Math.hypot(...y) || 1e-6, u = y.map((v) => v / L) as V3;
  // 옆 방향: 앞(z)과 가장 수직인 쪽. 곧장 앞으로 뻗은 막대는 x 를 쓴다
  let x: V3 = Math.abs(u[2]) > 0.99 ? [1, 0, 0] : [u[1], -u[0], 0]; const l = Math.hypot(...x) || 1; x = x.map((v) => v / l) as V3;
  const z: V3 = [x[1] * u[2] - x[2] * u[1], x[2] * u[0] - x[0] * u[2], x[0] * u[1] - x[1] * u[0]], m = ident();
  for (let q = 0; q < 3; q++) { m[q] = x[q] * w; m[4 + q] = y[q]; m[8 + q] = z[q] * d; m[12 + q] = (a[q] + b[q]) / 2; }
  return m;
}
export type WandPart = "rod" | "string" | "bell" | "slit" | "side" | "mid";
export const WAND_INK: Record<Exclude<WandPart, "side">, RGB> = { rod: [168, 116, 63], string: [96, 84, 98], bell: [242, 143, 176], slit: [122, 62, 92], mid: [245, 197, 66] };
/** 늘어진 실(아래)을 d 로 돌리는 가장 짧은 회전으로 v 를 돌린다: 장난감이 어느 쪽으로 흔들려도 홱 뒤집히지 않는다 */
function hung(d: V3, v: V3): V3 { const x = -d[2], z = d[0], c = -d[1], k = 1 / Math.max(0.02, 1 + c), t = (x * v[0] + z * v[2]) * k; return [v[0] * c - z * v[1] + x * t, v[1] * c + z * v[0] - x * v[2], v[2] * c + x * v[1] + z * t]; }
/** 바닥 가까이에서는 깃털이 바닥을 안 뚫고 눕는다. h = 방울의 높이. 실이 곧게 서 있었으면 앞으로 눕는다 */
function lay(d: V3, h: number): V3 {
  const lo = Math.max(-1, (2 - h) / 6), y = Math.max(lo, Math.min(Math.max(lo, (h - 0.8) / 3), d[1])); if (y === d[1]) return d;
  const x = d[0], z = d[2] + Math.min(1, Math.abs(y - d[1])) * 0.5, s = Math.sqrt(Math.max(0, 1 - y * y)) / (Math.hypot(x, z) || 1); return [x * s, y, z * s];
}
/** a 에서 u 쪽으로 L 만큼 뻗은 납작한 블록. w = 폭, out = 넓은 면이 보는 쪽(u 와 수직) */
function blade(a: V3, u: V3, L: number, w: number, thick: number, out: V3): Mat4 {
  const side: V3 = [u[1] * out[2] - u[2] * out[1], u[2] * out[0] - u[0] * out[2], u[0] * out[1] - u[1] * out[0]], m = ident();
  for (let q = 0; q < 3; q++) { m[q] = side[q] * w; m[4 + q] = u[q] * L; m[8 + q] = out[q] * thick; m[12 + q] = a[q] + (u[q] * L) / 2; } return m;
}
/** 막대(손잡이 → 끝)·실(마디들)·방울·둘레로 벌어진 깃털 셋. 자리는 다 세계 좌표 */
export function wandParts(hand: V3, tip: V3, line: readonly V3[]): { part: WandPart; m: Mat4 }[] {
  const out: { part: WandPart; m: Mat4 }[] = [{ part: "rod", m: stick(hand, tip, 1.05) }];
  for (let i = 1; i < line.length; i++) out.push({ part: "string", m: stick(line[i - 1], line[i], 0.34) });
  if (line.length < 2) return out;
  const end = line[line.length - 1], was = line[line.length - 2], l = Math.hypot(end[0] - was[0], end[1] - was[1], end[2] - was[2]) || 1, d = lay(end.map((v, q) => (v - was[q]) / l) as V3, end[1]), turn = (v: V3) => hung(d, v), off = (p: V3, v: V3, by: number) => p.map((e, q) => e + v[q] * by) as V3, front = turn([0, 0, 1]);
  out.push({ part: "bell", m: blade(off(end, d, -1.05), d, 2.1, 2.1, 2.1, front) }, { part: "slit", m: blade(off(off(end, d, 0.1), front, 1), d, 0.7, 1.3, 0.24, front) });
  for (const [at, part] of [[-2.1, "side"], [0, "mid"], [2.1, "side"]] as const) { // 노란 것은 앞, 두 짝은 양옆 뒤로. 뿌리는 넓고 끝은 가늘게 한 번 더 벌어진다
    const ray = (bend: number): [V3, V3] => { const s = Math.sin(bend), c = Math.cos(bend); return [turn([Math.sin(at) * s, -c, Math.cos(at) * s]), turn([Math.sin(at) * c, s, Math.cos(at) * c])]; }, [u, o] = ray(0.42), [u2, o2] = ray(0.66), root = off(end, u, 0.8), mid = off(root, u, 3.2);
    out.push({ part, m: blade(root, u, 3.4, 1.8, 0.6, o) }, { part, m: blade(mid, u2, 2, 1.15, 0.5, o2) });
  }
  return out;
}
