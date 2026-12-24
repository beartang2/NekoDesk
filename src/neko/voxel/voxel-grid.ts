/** 도형 → 블록 칸. 화면·캔버스를 안 쓰는 셈만 있다(테스트·워커에서도 돈다) */
import { rgbFor, type GiftPart, type GiftShape } from "../engine/gift-shape";
import type { VoxelMove, VoxelPart, VoxelShape } from "./voxel-shape";

/** 블록 하나: 색(0~255), 비침, 스스로 빛나나 */
export interface Cell { c: readonly [number, number, number]; a: number; e: boolean }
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
    const snap = (c: number, w: number): [number, number] => { const a = Math.round((c - w / 2) / s), n = Math.max(1, Math.round(w / s)); return [a * s, (a + n) * s]; };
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

const family = (c: string) => c.split(".")[0];
/** 형식대로 적은 모양 → 블록 덩어리들. s = 블록 한 변 */
export function gridOf(shape: VoxelShape, s: number): Chunk[] {
  const still: Chunk = { grid: new Grid(s), axis: [0, 0, 0] }, out = [still];
  for (const p of shape.parts) for (const flip of p.mirror ? [false, true] : [false]) {
    const t = solid(p, s, flip), cell: Cell = { c: rgbFor(p.c), a: p.a ?? 1, e: !!shape.glow && family(p.c) === family(shape.glow) };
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

/* ---------- 이미 있는 2D 그림(GiftShape) → 블록 ----------
   옆에서 본 그림이라 두께를 지어낸다: 둥근 도형은 공처럼 부풀리고, 각진 도형은 판으로 세운다. 위에 덧그린 도형은 앞뒤 겉을 물들이고(점·선)
   한 칸 도드라진다(면). */
type Flat = { x0: number; x1: number; y0: number; y1: number; round: boolean; thin: boolean; in: (x: number, y: number) => boolean };
const spline = (P: [number, number][]) => { const o: [number, number][] = [], n = P.length; for (let i = 0; i < n; i++) { const [a, b, c, d] = [-1, 0, 1, 2].map((q) => P[(i + q + n) % n]); for (let u = 0; u < 1; u += 0.2) o.push([0, 1].map((q) => 0.5 * (2 * b[q] + (c[q] - a[q]) * u + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * u * u + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * u ** 3)) as [number, number]); } return o; };
function flat(p: GiftPart, s: number): Flat {
  if (p.t === "circle" || p.t === "dot" || p.t === "ellipse") {
    const rx = Math.max(p.t === "ellipse" ? p.rx : p.r, s * 0.55), ry = Math.max(p.t === "ellipse" ? p.ry : p.r, s * 0.55), a = p.t === "ellipse" ? p.rot : 0, R = Math.max(rx, ry), c = Math.cos(a), n = Math.sin(a);
    return { x0: p.x - R, x1: p.x + R, y0: p.y - R, y1: p.y + R, round: true, thin: p.t === "dot", in: (x, y) => { const u = x - p.x, v = y - p.y; return ((u * c + v * n) / rx) ** 2 + ((v * c - u * n) / ry) ** 2 <= 1; } };
  }
  if (p.t === "rrect") {
    const w = Math.max(p.w, s) / 2, h = Math.max(p.h, s) / 2, r = Math.min(p.rad, w, h), R = Math.hypot(w, h), c = Math.cos(p.rot), n = Math.sin(p.rot);
    return { x0: p.x - R, x1: p.x + R, y0: p.y - R, y1: p.y + R, round: r >= Math.min(w, h) * 0.9, thin: false, in: (x, y) => { const u = x - p.x, v = y - p.y; return Math.hypot(Math.max(0, Math.abs(u * c + v * n) - w + r), Math.max(0, Math.abs(v * c - u * n) - h + r)) <= r + 1e-6; } };
  }
  const pts = p.t === "poly" && p.curve ? spline(p.pts) : p.pts, xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]), pad = p.t === "line" ? Math.max(p.w / 2, s * 0.55) : 0;
  const box = { x0: Math.min(...xs) - pad, x1: Math.max(...xs) + pad, y0: Math.min(...ys) - pad, y1: Math.max(...ys) + pad };
  if (p.t === "line") return { ...box, round: true, thin: true, in: (x, y) => pts.some((b, i) => { if (!i) return false; const a = pts[i - 1], dx = b[0] - a[0], dy = b[1] - a[1], t = Math.min(1, Math.max(0, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t) <= pad; }) };
  return { ...box, round: p.curve === true, thin: false, in: (x, y) => { let on = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [a, b] = pts[i], [c, d] = pts[j]; if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a) on = !on; } return on; } };
}
/** 2D 그림 → 블록 덩어리들. 액자 안의 그림(img)은 블록으로 안 바꾼다(그림은 평면 그대로 건다) */
export function gridOfFlat(shape: GiftShape, s: number): Chunk[] {
  const still: Chunk = { grid: new Grid(s), axis: [0, 0, 0] }, out = [still], front = new Map<string, number>(), id = (i: number, j: number) => `${i},${j}`;
  for (const p of shape.parts) {
    const f = flat(p, s), at: [number, number][] = [], on = new Set<string>();
    for (let i = Math.floor(f.x0 / s); i < Math.ceil(f.x1 / s); i++) for (let j = Math.max(0, Math.floor(-f.y1 / s)); j < Math.ceil(-f.y0 / s); j++) if (f.in((i + 0.5) * s, -(j + 0.5) * s)) { at.push([i, j]); on.add(id(i, j)); }
    if (!at.length) { const i = Math.floor((f.x0 + f.x1) / 2 / s), j = Math.max(0, Math.floor(-(f.y0 + f.y1) / 2 / s)); at.push([i, j]); on.add(id(i, j)); }
    // 가장자리에서 몇 칸 안쪽인가
    const deep = new Map<string, number>(); let edge = at, n = 0;
    while (edge.length) { n++; const left: [number, number][] = [], now: string[] = []; for (const [i, j] of edge) (([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).some(([a, b]) => { const q = id(i + a, j + b); return !on.has(q) || deep.has(q); }) ? now.push(id(i, j)) : left.push([i, j])); if (!now.length) { left.forEach(([i, j]) => deep.set(id(i, j), n)); break; } now.forEach((q) => deep.set(q, n)); edge = left; }
    const cell: Cell = { c: rgbFor(p.c), a: p.a ?? (p.m === "glass" ? 0.55 : 1), e: !!shape.glow && family(p.c) === family(shape.glow) };
    const under = at.filter(([i, j]) => front.has(id(i, j))).length / at.length, laid = !p.mv && under > 0.6, plate = Math.max(1, Math.round(n * 0.7));
    let to = still;
    if (p.mv) { const cx = (f.x0 + f.x1) / 2, cy = (f.y0 + f.y1) / 2; to = { grid: new Grid(s), mv: p.mv, axis: [p.ax ?? cx, -(p.ay ?? (p.mv === "swing" ? f.y0 : cy)), 0] }; out.push(to); }
    for (const [i, j] of at) {
      const q = id(i, j), d = deep.get(q)!, own = f.thin ? 1 : f.round ? Math.max(1, Math.round(Math.sqrt(Math.max(0, n * n - (n - d) ** 2)) * 0.85)) : Math.min(plate, d + 1), was = p.mv ? 0 : front.get(q) ?? 0;
      const h = laid ? was + (f.thin || n < 2 ? 0 : 1) : Math.max(own, was);
      for (let k = -h; k < h; k++) if (!laid || k < -was + 1 || k >= was - 1 || !to.grid.get(i, j, k)) to.grid.set(i, j, k, cell);
      if (!p.mv) front.set(q, h);
    }
  }
  return out;
}
