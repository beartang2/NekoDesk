/**
 * 변신(neko/morph): 방에서 마당으로 나갈 때 먼저 마법사가 되어 제 몸에 마법을 걸고(cast 0→1) 블록으로 흩어진다(t 0→1). 들어올 때는 흩어진 데서 모인다.
 * 다 흩어진 뒤에는 자리를 옮길 때까지 안 보인다(gone)
 */
import type { Draw, GpuMesh, VoxelView } from "../../voxel/voxel-gl";
import { place } from "../../voxel/voxel-gl";
import { BURST_MS, burstMesh, cubesOf } from "../../voxel/voxel-burst";
import { CAST_MS, castAt } from "../../voxel/voxel-wizard";
import type { Frame } from "./frame";

export class Morph {
  gone = false; private now: { dir: "out" | "in"; t: number; cast: number; done: () => void } | null = null; private flying: GpuMesh | null = null;
  constructor(private view: VoxelView) {}
  start(dir: "out" | "in", done: () => void) { this.gone = false; this.now = { dir, t: dir === "out" ? 0 : 1, cast: dir === "out" ? 0 : 1, done }; }
  /** 변신하는 중이거나 이미 흩어졌다: 눌리지 않고 사진도 안 찍는다 */
  get busy() { return this.gone || !!this.now; }
  /** 나가는 중: 그 자리에 멈춘다(앉은 채 미끄러지지 않게) */
  get leaving() { return this.now?.dir === "out"; }
  /** 흩어진 정도 0~1 */
  get spread() { return this.now?.t ?? 0; }
  /** 마법을 거는 모습. 나가는 중이 아니면 null */
  spell(dt: number) { const m = this.now; if (!m) return null; if (m.cast < 1) m.cast = Math.min(1, m.cast + (dt * 1000) / CAST_MS); return m.dir === "out" ? castAt(m.cast) : null; }
  /** 몸을 그린다: 평소에는 그대로, 흩어지는 동안은 날아다니는 블록으로. 발밑 그늘의 짙기를 돌려준다(0 이면 없음) */
  draw(f: Frame, body: readonly (Draw & { top?: boolean })[]): number {
    const m = this.now; if (!m || m.cast < 1) { if (this.gone) return 0; f.out.push(...body.map((b) => ({ mesh: b.mesh, m: b.m, cast: true, behind: b.behind }))); return 1; }
    m.t = Math.max(0, Math.min(1, m.t + ((m.dir === "out" ? 1 : -1) * f.dt * 1000) / BURST_MS)); if (this.flying) this.view.free(this.flying);
    this.flying = this.view.upload(burstMesh(cubesOf(body.map((b) => ({ data: b.mesh.data, m: b.m, top: b.top }))), m.t)); f.out.push({ mesh: this.flying, m: place(0, 0, 0), cast: true }); const left = 1 - m.t;
    if (m.t === (m.dir === "out" ? 1 : 0)) { this.gone = m.dir === "out"; this.now = null; m.done(); } return left;
  }
}
