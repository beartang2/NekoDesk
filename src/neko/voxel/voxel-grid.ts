/** 도형 → 블록 칸. 화면·캔버스를 안 쓰는 셈만 있다(테스트·워커에서도 돈다) */
import { rgbFor, type GiftMaterial } from "../engine/gift-shape";
import type { VoxelMove, VoxelPart, VoxelShape } from "./voxel-shape";

/** 블록 하나: 색(0~255), 비침, 스스로 빛나나. m = 재질, q = 몇 번째 도형인가(재질은 도형마다 따로 칠한다 — voxel-material) */
export interface Cell { c: readonly [number, number, number]; a: number; e: boolean; m?: GiftMaterial; q?: number }
/** s = 블록 한 변(도형의 칸 단위). (i, j, k) 블록은 [i·s, (i+1)·s) 를 채운다 */
export class Grid {
  readonly cells = new Map<number, Cell>();
  constructor(readonly s: number) {}
  static key(i: number, j: number, k: number) { return (i + 512) * 1048576 + (j + 512) * 1024 + (k + 512); }
  static at(key: number): [number, number, number] { return [Math.floor(key / 1048576) - 512, (Math.floor(key / 1024) % 1024) - 512, (key % 1024) - 512]; }
  get(i: number, j: number, k: number) { return this.cells.get(Grid.key(i, j, k)); }
  set(i: number, j: number, k: number, c: Cell | null) { if (c) this.cells.set(Grid.key(i, j, k), c); else this.cells.delete(Grid.key(i, j, k)); }
  /** 상자 안의 칸마다 가운데 점으로 물어 채운다(null 이면 그대로 둔다) */
  fill(b: readonly [number, number, number, number, number, number], f: (x: number, y: number, z: number, i: number, j: number, k: number) => Cell | null) {
    const s = this.s, lo = (v: number) => Math.floor(v / s + 1e-6), hi = (v: number) => Math.ceil(v / s - 1e-6);
    for (let i = lo(b[0]); i < hi(b[1]); i++) for (let j = lo(b[2]); j < hi(b[3]); j++) for (let k = lo(b[4]); k < hi(b[5]); k++) { const c = f((i + 0.5) * s, (j + 0.5) * s, (k + 0.5) * s, i, j, k); if (c) this.set(i, j, k, c); }
    return this;
  }
  bounds(): { min: [number, number, number]; max: [number, number, number] } {
    const min: [number, number, number] = [Infinity, Infinity, Infinity], max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
    for (const key of this.cells.keys()) Grid.at(key).forEach((v, a) => { min[a] = Math.min(min[a], v * this.s); max[a] = Math.max(max[a], (v + 1) * this.s); });
    return { min, max };
  }
}
/** 따로 움직이는 덩어리. 첫 덩어리는 안 움직이는 것 전부다 */
export interface Chunk { grid: Grid; mv?: VoxelMove; axis: [number, number, number] }

type Test = { box: [number, number, number, number, number, number]; in: (x: number, y: number, z: number) => boolean };
/** 도형의 안팎. 블록보다 얇은 것은 블록 하나만큼 키운다 — 안 그러면 칸 가운데를 비껴 사라진다 */
function solid(p: VoxelPart, s: number, flip: boolean): Test {
  const x = flip ? -p.x : p.x, { y, z } = p, thin = s * 0.72;
  if (p.t === "box") {
    // 양 끝을 같은 규칙으로 맞춘다(0 에서 먼 쪽으로 반올림). 한쪽 끝과 폭으로 맞추면 가운데 놓은 네모가 한 칸 쏠려, 속을 판 상자의 벽 하나가 사라진다. 한 칸짜리는 한 칸 그대로
    const near = (v: number) => Math.sign(v) * Math.round(Math.abs(v) / s + 1e-6), snap = (c: number, w: number): [number, number] => { if (Math.round(w / s) < 2) { const a = Math.round((c - w / 2) / s); return [a * s, (a + 1) * s]; } return [near(c - w / 2) * s, near(c + w / 2) * s]; };
    // 뒤집은 쪽은 바로 놓은 자리를 뒤집어 맞춘다(반올림 때문에 짝이 어긋나지 않게)
    const X = snap(p.x, p.w), [x0, x1] = flip ? [-X[1], -X[0]] : X, [y0, y1] = snap(y, p.h), [z0, z1] = snap(z, p.d), least = Math.min(x1 - x0, y1 - y0, z1 - z0);
    const r = p.rad === undefined ? (least >= 4 * s ? 1.5 * s : 0) : Math.min(p.rad, least / 2), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, cz = (z0 + z1) / 2;
    return { box: [x0, x1, y0, y1, z0, z1], in: (a, b, c) => { const q = (v: number, m: number, h: number) => Math.max(0, Math.abs(v - m) - h + r); return Math.hypot(q(a, cx, (x1 - x0) / 2), q(b, cy, (y1 - y0) / 2), q(c, cz, (z1 - z0) / 2)) <= r + 1e-6; } };
  }
  if (p.t === "ball") {
    const rx = Math.max(p.rx, thin), ry = Math.max(p.ry, thin), rz = Math.max(p.rz, thin);
    // 조금 네모진 공(지수 2.4): 블록으로 쌓아도 통통해 보인다
    return { box: [x - rx, x + rx, y - ry, y + ry, z - rz, z + rz], in: (a, b, c) => Math.abs((a - x) / rx) ** 2.4 + Math.abs((b - y) / ry) ** 2.4 + Math.abs((c - z) / rz) ** 2.4 <= 1 };
  }
  if (p.t === "tube") {
    const r = Math.max(p.r, thin), h = Math.max(p.len, s) / 2, ax = p.axis, hole = p.hole ? Math.min(p.hole, r - s) : 0;
    const e = (on: boolean) => (on ? h : r);
    return { box: [x - e(ax === "x"), x + e(ax === "x"), y - e(ax === "y"), y + e(ax === "y"), z - e(ax === "z"), z + e(ax === "z")],
      in: (a, b, c) => { const d = [a - x, b - y, c - z], [along, u, v] = ax === "x" ? [d[0], d[1], d[2]] : ax === "y" ? [d[1], d[0], d[2]] : [d[2], d[0], d[1]], q = Math.hypot(u, v); return Math.abs(along) <= h && q <= r && q >= hole; } };
  }
  if (p.t === "cone") {
    const h = Math.max(p.h, s), R = Math.max(p.r, p.r2, thin);
    return { box: [x - R, x + R, y - h / 2, y + h / 2, z - R, z + R], in: (a, b, c) => { const t = (b - y) / h + 0.5; return t >= 0 && t <= 1 && Math.hypot(a - x, c - z) <= Math.max(thin * 0.8, p.r + (p.r2 - p.r) * t); } };
  }
  const x2 = flip ? -p.x2 : p.x2, r = Math.max(p.r, thin), D = [x2 - x, p.y2 - y, p.z2 - z], L = D[0] ** 2 + D[1] ** 2 + D[2] ** 2 || 1;
  return { box: [Math.min(x, x2) - r, Math.max(x, x2) + r, Math.min(y, p.y2) - r, Math.max(y, p.y2) + r, Math.min(z, p.z2) - r, Math.max(z, p.z2) + r],
    in: (a, b, c) => { const t = Math.min(1, Math.max(0, ((a - x) * D[0] + (b - y) * D[1] + (c - z) * D[2]) / L)); return Math.hypot(a - x - D[0] * t, b - y - D[1] * t, c - z - D[2] * t) <= r; } };
}

export const family = (c: string) => c.split(".")[0];
/** 형식대로 적은 모양 → 블록 덩어리들. s = 블록 한 변 */
export function gridOf(shape: VoxelShape, s: number): Chunk[] {
  const still: Chunk = { grid: new Grid(s), axis: [0, 0, 0] }, out = [still];
  for (const [q, p] of shape.parts.entries()) for (const flip of p.mirror ? [false, true] : [false]) {
    const t = solid(p, s, flip), cell: Cell = { c: rgbFor(p.c), a: p.a ?? 1, e: !!shape.glow && family(p.c) === family(shape.glow), q, ...(p.m ? { m: p.m } : {}) };
    const mid = (a: number) => (t.box[a * 2] + t.box[a * 2 + 1]) / 2;
    let to = still;
    if (p.mv) { const ax = p.ax === undefined ? mid(0) : flip ? -p.ax : p.ax; to = { grid: new Grid(s), mv: p.mv, axis: [ax, p.ay ?? (p.mv === "swing" ? t.box[3] : mid(1)), p.az ?? mid(2)] }; out.push(to); }
    let hit = false;
    to.grid.fill([t.box[0], t.box[1], Math.max(0, t.box[2]), t.box[3], t.box[4], t.box[5]], (x, y, z, i, j, k) => { if (!t.in(x, y, z)) return null; hit = true; if (p.cut) { to.grid.set(i, j, k, null); return null; } return cell; });
    // 어느 칸 가운데도 못 덮은 작은 것: 가운데가 든 칸 하나는 놓는다
    if (!hit && !p.cut) to.grid.set(Math.floor(mid(0) / s), Math.max(0, Math.floor(mid(1) / s)), Math.floor(mid(2) / s), cell);
  }
  return out;
}
