/** 구석의 장난감 바구니와 낚싯대: 엔진이 셈한 막대와 실의 자리(NekoController.wandLine — 앞뒤까지)를 입체로 세운다 */
import type { NekoController } from "../../engine/neko-engine";
import { place, type GpuMesh, type VoxelView } from "../../voxel/voxel-gl";
import { project, type Bounds } from "../../voxel/voxel-pick";
import type { Room, V3 } from "../../voxel/voxel-room";
import { BASKET, WAND_INK, basketMesh, unitCube, wandParts } from "../../voxel/voxel-toys";
import { worldX, worldY, type Frame } from "./frame";

/** 바구니 상자(제 틀) */
export const TUB: Bounds = { lo: [-BASKET.r, 0, -BASKET.r], hi: [BASKET.r, BASKET.h, BASKET.r] };
export const tubAt = (r: Room, at: readonly [number, number]): V3 => [Math.min(r.w / 2 - BASKET.r - 0.5, worldX(r, at[0])), 0, r.d - BASKET.r - 2.5];

type Wand = NonNullable<NekoController["wandLine"]>;
/** 엔진이 셈한 막대와 실을 방의 자리로 */
export function rodIn(r: Room, w: Wand): { hand: V3; tip: V3; line: V3[] } {
  const to = (p: readonly [number, number, number]): V3 => [worldX(r, p[0]), Math.max(1.1, worldY(r, p[1])), p[2] * r.k]; return { hand: to(w.hand), tip: to(w.tip), line: w.line.map(to) };
}
/** 화면의 점이 막대에 닿나(가늘어서 둘레 5px 까지) */
export function nearRod({ hand, tip }: { hand: V3; tip: V3 }, f: Frame, px: number, py: number): boolean {
  const [ax, ay] = project(f.view.m, f.W, f.H, hand), [bx, by] = project(f.view.m, f.W, f.H, tip), dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(px - ax - dx * t, py - ay - dy * t) < 5;
}

export class WandToy {
  private basket: GpuMesh | null = null; private cubes = new Map<string, GpuMesh>();
  constructor(private view: VoxelView, private ctrl: NekoController) {}
  private cube(c: readonly [number, number, number]): GpuMesh { const k = c.join(); let m = this.cubes.get(k); if (!m) this.cubes.set(k, (m = this.view.upload(unitCube(c)))); return m; }
  draw(f: Frame) {
    const at = this.ctrl.basket, r = f.room, w = this.ctrl.wandLine; if (!at) return; this.basket ??= this.view.upload(basketMesh()); f.out.push({ mesh: this.basket, m: place(...tubAt(r, at)), cast: true }); if (!w) return;
    const rod = rodIn(r, w); for (const { part, m } of wandParts(rod.hand, rod.tip, rod.line)) f.out.push({ mesh: this.cube(part === "side" ? f.ink : WAND_INK[part]), m, cast: part !== "string" });
  }
}
