/** 물건(선물·가구)을 그릴 것으로: 어디서 온 모양이든(입체 형식이든 2D 그림이든) 같은 블록 크기·같은 움직임·같은 빛을 지난다 */
import { glowAt, rgbFor, type GiftShape } from "../engine/gift-shape";
import { FREE_U } from "../engine/furniture-art";
import { BLOCK, CAT_H } from "./voxel-cat";
import { around, ident, mul, place, type Mat4 } from "./voxel-gl";
import { gridOfFlat, type About } from "./voxel-form";
import { dressed } from "./voxel-material";
import { neatFlat } from "./voxel-flat";
import { neatOf } from "./voxel-neat";
import { Grid, gridOf, type Chunk } from "./voxel-grid";
import { MeshBuilder, meshOf, type MeshData } from "./voxel-mesh";
import type { VoxelShape } from "./voxel-shape";

/** 가구는 고양이 키 12칸 축척(2D 의 자유 가구와 같다), 선물은 32칸이 고양이 키의 0.65배 */
export type PropKind = "furniture" | "gift";
export const SCALE: Record<PropKind, number> = { furniture: CAT_H / FREE_U, gift: (CAT_H * 0.65) / 32 };
/**
 * 가구는 고양이와 같은 블록, 선물은 그보다 조금 작은 블록(사용자가 시안에서 고른 크기 2026-12-26 — 더 잘면 지저분하고, 고양이만큼 크면 눈·손잡이가 붙는다).
 * 몸에 거는 것은 절반 블록 그대로
 */
const CELL: Record<PropKind, number> = { furniture: BLOCK, gift: 1.85 }, WORN = BLOCK / 2;
/** 블록 한 변이 도형의 몇 칸인가 */
export const cellOf = (kind: PropKind) => CELL[kind] / SCALE[kind];
/** 그 물건으로 놓일 블록 덩어리들. 화면과 모델이 보는 네 쪽 그림(voxel-draw)이 같은 것을 쓴다 */
export const chunksOf = (shape: VoxelShape, kind: PropKind): Chunk[] => (kind === "gift" ? neatOf(shape, cellOf(kind)) : gridOf(shape, cellOf(kind)));

export interface PropPart { mesh: MeshData; /** 세계 크기의 블록(부딪힘 — voxel-physics) */ grid: Grid; mv?: Chunk["mv"]; axis: [number, number, number] }
export interface Prop {
  parts: PropPart[];
  /** 세계 크기의 테두리(바닥 그림자·놓을 자리) */
  min: [number, number, number]; max: [number, number, number];
  glow?: { x: number; y: number; z: number; r: number; rgb: [number, number, number] };
  blocks: number;
}
export const isVoxel = (s: VoxelShape | GiftShape): s is VoxelShape => (s.parts as { t: string }[]).some((p) => ["box", "ball", "tube", "cone", "bar"].includes(p.t));

/** worn = 몸에 거는 것(잔 블록 그대로). about = 이름·설명. 2D 그림을 바꿀 때 무엇인지 알아야 안 보이는 쪽을 제대로 만든다(voxel-form) */
export function propOf(shape: VoxelShape | GiftShape, kind: PropKind, about?: About, worn = false): Prop {
  const k = SCALE[kind], S = worn ? WORN : CELL[kind], neat = kind === "gift" && !worn, vox = isVoxel(shape), chunks = (vox ? (worn ? gridOf(shape, S / k) : chunksOf(shape, kind)) : neat ? neatOf(neatFlat(shape, S / k, about), S / k) : gridOfFlat(shape, S / k, about)).filter((c) => c.grid.cells.size);
  const min: [number, number, number] = [Infinity, Infinity, Infinity], max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  let blocks = 0, lit: number[] | null = null;
  const parts = chunks.map((c) => {
    const g = new Grid(S); c.grid.cells.forEach((v, q) => g.cells.set(q, v)); // 칸은 그대로, 한 변만 세계 크기로
    const b = g.bounds(); blocks += g.cells.size;
    for (let a = 0; a < 3; a++) { min[a] = Math.min(min[a], b.min[a]); max[a] = Math.max(max[a], b.max[a]); }
    g.cells.forEach((v, q) => { if (!v.e) return; const p = Grid.at(q); lit ??= [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]; for (let a = 0; a < 3; a++) { lit[a] = Math.min(lit[a], p[a] * g.s); lit[a + 3] = Math.max(lit[a + 3], (p[a] + 1) * g.s); } });
    return { mesh: dressed(g, neat), grid: g, mv: c.mv, axis: c.axis.map((v) => v * k) as [number, number, number] };
  });
  const out: Prop = { parts, min, max, blocks };
  if (shape.glow) {
    const e = lit as number[] | null, at = !e && !vox ? glowAt(shape as GiftShape) : null;
    const [x, y, z, r] = e ? [(e[0] + e[3]) / 2, (e[1] + e[4]) / 2, (e[2] + e[5]) / 2, Math.max(e[3] - e[0], e[4] - e[1]) * 1.15] : at ? [at.x * k, -at.y * k, 0, at.r * k] : [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, 0, (max[1] - min[1]) * 0.8];
    out.glow = { x, y, z, r, rgb: rgbFor(shape.glow) };
  }
  return out;
}

const TAU = Math.PI * 2;
/** 시각 t(motionNow, 없으면 멈춘 그림)의 움직임. 박자는 2D 와 같다: 돌기 4초·흔들기 3초·통통 2초 */
export function propMotion(p: PropPart, t: number | null): Mat4 {
  if (!p.mv || t == null) return ident();
  if (p.mv === "bob") return place(0, 0.7 * (1 - Math.cos((TAU * t) / 2)), 0);
  if (p.mv === "turn") return around(p.axis, place(0, 0, 0, (TAU * t) / 4));
  return around(p.axis, place(0, 0, 0, 0, 0, p.mv === "spin" ? (-TAU * t) / 4 : 0.2 * Math.sin((TAU * t) / 3)));
}
export const propMatrices = (p: Prop, t: number | null, root: Mat4) => p.parts.map((q) => mul(root, propMotion(q, t)));

/** 바닥 그림자·빛무리: 둥근 판 하나를 늘여 쓴다 */
export const shadowDisc = (): MeshData => new MeshBuilder().disc([42, 33, 64], 0.3).done();
export const glowDisc = (rgb: readonly number[]): MeshData => new MeshBuilder().disc([0, 1, 2].map((i) => rgb[i] + (255 - rgb[i]) * 0.25), 0.55).done();
/** 바닥 그림자 자리: 물건이 바닥에 닿은 폭보다 조금 넓게 */
export const shadowAt = (x: number, y: number, z: number, rx: number, rz: number): Mat4 => place(x, y + 0.12, z, 0, -Math.PI / 2, 0, [rx, rz, 1]);
