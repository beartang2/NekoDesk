/** 블록 모양을 여섯 쪽에서 본 납작한 그림(WebGL 없이). 모델이 제가 그린 것의 위·옆·뒤를 확인하고, 시험이 "위가 뚫렸나"를 본다 */
import { Grid, type Chunk } from "./voxel-grid";

export type Side = "front" | "back" | "left" | "right" | "top" | "bottom";
/** 칸마다 [r, g, b, 깊이(0 가까움 ~ 1 멂)] 또는 빈 칸. rows[0] 이 맨 윗줄 */
export interface SideView { w: number; h: number; rows: ([number, number, number, number] | null)[][] }
const AXES: Record<Side, { d: 0 | 1 | 2; near: 1 | -1; u: 0 | 1 | 2; fu: 1 | -1; v: 0 | 1 | 2; fv: 1 | -1 }> = {
  front: { d: 2, near: 1, u: 0, fu: 1, v: 1, fv: -1 }, back: { d: 2, near: -1, u: 0, fu: -1, v: 1, fv: -1 },
  right: { d: 0, near: 1, u: 2, fu: -1, v: 1, fv: -1 }, left: { d: 0, near: -1, u: 2, fu: 1, v: 1, fv: -1 },
  top: { d: 1, near: 1, u: 0, fu: 1, v: 2, fv: 1 }, bottom: { d: 1, near: -1, u: 0, fu: 1, v: 2, fv: -1 },
};
export function sideView(chunks: readonly Chunk[], side: Side): SideView {
  const all: [number[], readonly number[]][] = []; for (const c of chunks) c.grid.cells.forEach((v, k) => all.push([Grid.at(k), v.c]));
  if (!all.length) return { w: 0, h: 0, rows: [] };
  const lo = [0, 1, 2].map((a) => all.reduce((n, [p]) => Math.min(n, p[a]), Infinity)), hi = [0, 1, 2].map((a) => all.reduce((n, [p]) => Math.max(n, p[a]), -Infinity)), A = AXES[side];
  const w = hi[A.u] - lo[A.u] + 1, h = hi[A.v] - lo[A.v] + 1, span = Math.max(1, hi[A.d] - lo[A.d]), rows: SideView["rows"] = Array.from({ length: h }, () => Array.from({ length: w }, () => null));
  for (const [p, c] of all) {
    const x = A.fu > 0 ? p[A.u] - lo[A.u] : hi[A.u] - p[A.u], y = A.fv > 0 ? p[A.v] - lo[A.v] : hi[A.v] - p[A.v], z = (A.near > 0 ? hi[A.d] - p[A.d] : p[A.d] - lo[A.d]) / span, was = rows[y][x];
    if (!was || z < was[3]) rows[y][x] = [c[0], c[1], c[2], z];
  }
  return { w, h, rows };
}
