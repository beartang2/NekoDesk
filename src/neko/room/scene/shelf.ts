/** 물건의 블록 덩어리를 만들어 두고 다시 쓰는 곳. 모양이 바뀐 것만 새로 만들고, 방에서 빠진 것은 버린다 */
import { drawShape, shapeBounds, type GiftShape } from "../../engine/gift-shape";
import { motionOf } from "../../engine/stir";
import { mul, place, type GpuMesh, type Mat4, type VoxelView } from "../../voxel/voxel-gl";
import { Grid } from "../../voxel/voxel-grid";
import { MeshBuilder, meshOf } from "../../voxel/voxel-mesh";
import { SCALE, glowDisc, propMatrices, shadowAt, shadowDisc, type Prop } from "../../voxel/voxel-prop";
import type { RGB } from "../../voxel/voxel-room";
import type { Frame } from "./frame";

export type Kept = {
  /** 다른 그림에서 바뀐 때(뿅 하고 바뀐다). 처음부터 있던 것은 없음 */ born?: number;
  /** 블록으로 다시 만든 모양을 처음 그림의 크기에 맞추는 배율 */ grow?: number;
  key: string; prop: Prop; meshes: GpuMesh[]; halo?: GpuMesh;
};
/** 모양이 바뀌었는지 견줄 글. 매 장 다시 적지 않게 모양마다 한 번만 */
const texts = new WeakMap<object, string>();
export const textOf = (o: object): string => { let t = texts.get(o); if (t === undefined) texts.set(o, (t = JSON.stringify(o))); return t; };

/** 블록으로 다시 만든 모양(neko/voxel/voxelMade)을 처음 그림의 긴 쪽에 맞춘다 — 다시 만들었다고 물건이 커지거나 작아지지 않게 */
export function growOf(n: Kept, was: GiftShape, kind: "gift" | "furniture"): number {
  if (n.grow === undefined) { const b = shapeBounds(was), { min, max } = n.prop, q = (Math.max(b.w, b.h) * SCALE[kind]) / Math.max(0.1, max[0] - min[0], max[1] - min[1]); n.grow = Math.min(2, Math.max(0.5, q)); }
  return n.grow;
}
/** 바뀌는 순간: 살짝 움츠렸다 커지며 제 크기로(0.45초) */
export function popOf(n: Kept, ms: number): number {
  if (!n.born) return 1; const t = (ms - n.born) / 450; if (t >= 1) { n.born = undefined; return 1; }
  const u = Math.max(0, t) - 1; return 0.6 + 0.4 * (1 + 2.7 * u ** 3 + 1.7 * u ** 2);
}
/** 액자·낙서처럼 그림이 든 것: 그림을 잔 블록 판으로 옮긴다 */
export function panelOf(shape: GiftShape): Prop | null {
  const b = shapeBounds(shape), n = 22, u = n / Math.max(b.w, b.h, 1), w = Math.max(1, Math.round(b.w * u)), h = Math.max(1, Math.round(b.h * u)), Q = 6, big = document.createElement("canvas"), small = document.createElement("canvas");
  big.width = w * Q; big.height = h * Q; small.width = w; small.height = h; const g = big.getContext("2d"), s = small.getContext("2d", { willReadFrequently: true }); if (!g || !s) return null;
  drawShape(g, shape, -b.x0 * u * Q, h * Q - (b.top + b.h) * u * Q, u * Q, 0); s.drawImage(big, 0, 0, w, h);
  const px = s.getImageData(0, 0, w, h).data, grid = new Grid(0.8);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const q = (y * w + x) * 4; if (px[q + 3] > 110) for (let z = 0; z < 2; z++) grid.set(x, h - 1 - y, z, { c: [px[q], px[q + 1], px[q + 2]], a: 1, e: false }); }
  if (!grid.cells.size) return null; const o = grid.bounds(); return { parts: [{ mesh: meshOf(grid), grid, axis: [0, 0, 0] }], min: o.min, max: o.max, blocks: grid.cells.size };
}

export class Shelf {
  private kept = new Map<string, Kept>(); private seen = new Set<string>(); private disc: GpuMesh; private marks = new Map<string, GpuMesh>();
  constructor(readonly view: VoxelView, private calm: boolean) { this.disc = view.upload(shadowDisc()); }
  /** key 가 같으면 있던 것. 2D 그림에서 블록으로 바뀐 것은 뿅 하고 바뀐다 */
  keep(id: string, key: string, make: () => Prop | null): Kept | null {
    this.seen.add(id); const old = this.kept.get(id); if (old?.key === key) return old;
    if (old) this.drop(id, old); const prop = make(); if (!prop) return null; const turned = !!old && old.key.includes("|2d|") && key.includes("|vox|");
    const n: Kept = { ...(turned && !this.calm ? { born: performance.now() } : {}), key, prop, meshes: prop.parts.map((p) => this.view.upload(p.mesh)), ...(prop.glow ? { halo: this.view.upload(glowDisc(prop.glow.rgb)) } : {}) };
    this.kept.set(id, n); return n;
  }
  private drop(id: string, n: Kept) { n.meshes.forEach((m) => this.view.free(m)); if (n.halo) this.view.free(n.halo); this.kept.delete(id); }
  /** 이번 장에 안 쓴 것을 버린다 */
  sweep() { for (const [id, n] of [...this.kept]) if (!this.seen.has(id)) this.drop(id, n); this.seen.clear(); }
  /** 그린다. of = 움직임을 물을 이름(engine/stir — 건드린 동안만 움직인다) */
  put(f: Frame, n: Kept, root: Mat4, of: string) {
    const still = f.calm ? null : motionOf(of); propMatrices(n.prop, still, root).forEach((m, i) => f.out.push({ mesh: n.meshes[i], m, cast: true })); const g = n.prop.glow;
    if (n.halo && g) { const c = mul(root, place(g.x, g.y, g.z)), s = Math.hypot(root[0], root[1], root[2]); f.sheer.push({ mesh: n.halo, m: f.view.face(c[12], c[13], c[14], g.r * s) }); }
    if (n.born || (still != null && n.prop.parts.some((p) => p.mv))) f.moving = true;
  }
  /** 발밑 그늘 */
  shade(f: Frame, x: number, y: number, z: number, rx: number, rz: number) { f.sheer.push({ mesh: this.disc, m: shadowAt(x, y, z, rx, rz) }); }
  /** 놓일 자리 표시: 한 변이 2 인 네모(가운데 0). 색마다 하나 */
  mark(c: RGB): GpuMesh {
    const key = c.join(); let m = this.marks.get(key); if (m) return m; const b = new MeshBuilder(), t = 0.12;
    b.quad([[-1, -1, 0], [1, -1, 0], [1, 1, 0], [-1, 1, 0]], [0, 0, 1], c, 0.26, 2);
    for (const [x0, y0, x1, y1] of [[-1, -1, 1, -1 + t], [-1, 1 - t, 1, 1], [-1, -1, -1 + t, 1], [1 - t, -1, 1, 1]]) b.quad([[x0, y0, 0.05], [x1, y0, 0.05], [x1, y1, 0.05], [x0, y1, 0.05]], [0, 0, 1], c, 0.9, 2);
    m = this.view.upload(b.done()); this.marks.set(key, m); return m;
  }
}
