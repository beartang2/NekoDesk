/**
 * 복셀 방에서 무엇을 가리켰나(사용자 2026-12-26 — 카메라를 바꿔도 보이는 대로 눌리게). 화면의 한 점을 지나는 시선이 그린 덩어리의 상자에 처음 닿는 깊이를 잰다.
 * 앞뒤 한 장의 판에 비춰 읽으면 비스듬한 카메라에서 네코와 물건이 보이는 데서 어긋난다. 여기는 셈만 한다(room/VoxelRoom 이 쓴다)
 */
import type { Mat4 } from "./voxel-gl";
import { STRIDE, type MeshData } from "./voxel-mesh";
import type { Ray } from "./voxel-place";
import type { V3 } from "./voxel-room";

export interface Bounds { lo: V3; hi: V3 }
const known = new WeakMap<MeshData, Bounds>();
/** 덩어리를 감싸는 상자(제 틀에서). 덩어리마다 한 번만 잰다 */
export function boundsOf(d: MeshData): Bounds {
  let b = known.get(d); if (b) return b;
  b = { lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] };
  for (let i = 0; i < d.v.length; i += STRIDE) for (let a = 0; a < 3; a++) { const v = d.v[i + a]; if (v < b.lo[a]) b.lo[a] = v; if (v > b.hi[a]) b.hi[a] = v; }
  known.set(d, b); return b;
}
const cross = (a: readonly number[], b: readonly number[]): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** 시선을 m 의 틀로 옮긴다: 깊이 z 에서의 자리 = p + d·z. sc = 세계의 길이 1 이 그 틀에서 축마다 얼마 */
function inside(ray: Ray, m: Mat4): { p: V3; d: V3; sc: V3 } | null {
  const X = [m[0], m[1], m[2]], Y = [m[4], m[5], m[6]], Z = [m[8], m[9], m[10]], rows = [cross(Y, Z), cross(Z, X), cross(X, Y)], det = X[0] * rows[0][0] + X[1] * rows[0][1] + X[2] * rows[0][2];
  if (Math.abs(det) < 1e-9) return null;
  const from = [ray.x(0) - m[12], ray.y(0) - m[13], -m[14]], go = [ray.x(1) - ray.x(0), ray.y(1) - ray.y(0), 1], by = (v: number[]) => rows.map((r) => (r[0] * v[0] + r[1] * v[1] + r[2] * v[2]) / det) as V3;
  return { p: by(from), d: by(go), sc: rows.map((r) => Math.hypot(...r) / Math.abs(det)) as V3 };
}
/** 시선이 (m 으로 놓인) 상자에 처음 닿는 깊이 z. 클수록 앞이라 같은 시선에서 큰 쪽이 가린다. 안 닿으면 null. pad = 둘레 여유(세계) */
export function hitBox(ray: Ray, m: Mat4, { lo, hi }: Bounds, pad = 0): number | null {
  const q = inside(ray, m); if (!q) return null; let near = Infinity, far = -Infinity;
  for (let a = 0; a < 3; a++) {
    const p = q.p[a], d = q.d[a], e = pad * q.sc[a];
    if (Math.abs(d) < 1e-9) { if (p < lo[a] - e || p > hi[a] + e) return null; continue; }
    const s = (lo[a] - e - p) / d, t = (hi[a] + e - p) / d; near = Math.min(near, Math.max(s, t)); far = Math.max(far, Math.min(s, t));
  }
  return far <= near ? near : null;
}
/** 시선이 그린 면에 처음 닿는 깊이. 상자는 귀 사이나 다리 사이의 빈 곳까지 잡아, 네코는 보이는 그대로 이것으로 잰다 */
export function hitMesh(ray: Ray, m: Mat4, d: MeshData): number | null {
  if (hitBox(ray, m, boundsOf(d)) === null) return null; const q = inside(ray, m)!, [px, py, pz] = q.p, [dx, dy, dz] = q.d, { v, i } = d; let best = -Infinity;
  for (let k = 0; k < i.length; k += 3) {
    const a = i[k] * STRIDE, b = i[k + 1] * STRIDE, c = i[k + 2] * STRIDE, e1x = v[b] - v[a], e1y = v[b + 1] - v[a + 1], e1z = v[b + 2] - v[a + 2], e2x = v[c] - v[a], e2y = v[c + 1] - v[a + 1], e2z = v[c + 2] - v[a + 2];
    const hx = dy * e2z - dz * e2y, hy = dz * e2x - dx * e2z, hz = dx * e2y - dy * e2x, det = e1x * hx + e1y * hy + e1z * hz; if (Math.abs(det) < 1e-12) continue;
    const sx = px - v[a], sy = py - v[a + 1], sz = pz - v[a + 2], u = (sx * hx + sy * hy + sz * hz) / det; if (u < -1e-6 || u > 1.000001) continue;
    const kx = sy * e1z - sz * e1y, ky = sz * e1x - sx * e1z, kz = sx * e1y - sy * e1x, w = (dx * kx + dy * ky + dz * kz) / det; if (w < -1e-6 || u + w > 1.000001) continue;
    const t = (e2x * kx + e2y * ky + e2z * kz) / det; if (t > best) best = t;
  }
  return best === -Infinity ? null : best;
}
/** 세계의 점 → 화면(px) */
export function project(m: Mat4, W: number, H: number, p: readonly [number, number, number]): [number, number] {
  const c = (n: number) => m[n] * p[0] + m[4 + n] * p[1] + m[8 + n] * p[2] + m[12 + n], w = c(3) || 1; return [((c(0) / w + 1) / 2) * W, ((1 - c(1) / w) / 2) * H];
}
/** 상자가 화면에서 차지하는 칸 */
export function screenBox(m: Mat4, W: number, H: number, at: Mat4, { lo, hi }: Bounds): { x0: number; x1: number; y0: number; y1: number } {
  const P = [0, 1, 2, 3, 4, 5, 6, 7].map((q) => { const p = [q & 1 ? hi[0] : lo[0], q & 2 ? hi[1] : lo[1], q & 4 ? hi[2] : lo[2]], w = (a: number) => at[a] * p[0] + at[4 + a] * p[1] + at[8 + a] * p[2] + at[12 + a]; return project(m, W, H, [w(0), w(1), w(2)]); }), X = P.map((p) => p[0]), Y = P.map((p) => p[1]);
  return { x0: Math.min(...X), x1: Math.max(...X), y0: Math.min(...Y), y1: Math.max(...Y) };
}
/** 돌려 세운 판(가운데 at, 세로축으로 yaw, 앞으로 out)에 비춘 자리: 판의 가로 자리와 세계 높이. 활동 소품이 그 판에 그려진다 */
export function onPanel(ray: Ray, at: readonly [number, number], yaw: number, out: number): { u: number; y: number } {
  const c = Math.cos(yaw), s = Math.sin(yaw), sx = ray.x(1) - ray.x(0), u = (ray.x(at[1] + out * c) - at[0] - out * s) / (c + sx * s || 1e-6); return { u, y: ray.y(at[1] - u * s + out * c) };
}
