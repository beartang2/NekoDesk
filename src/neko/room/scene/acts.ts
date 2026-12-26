/** 입체 본이 없는 활동 소품(입에 문 것·꿈 방울): 엔진이 그린 2D 그림을 읽어 블록으로 부풀린다. 입체 본이 있는 것은 props, 장난감 바구니와 낚싯대는 wand 가 세운다 */
import type { NekoController } from "../../engine/neko-engine";
import { ACT_CELL, inflate } from "../../voxel/voxel-act";
import { mul, place, type Draw, type GpuMesh, type Mat4, type VoxelView } from "../../voxel/voxel-gl";
import { worldX, type Frame } from "./frame";

/** 소품 판이 네코에서 앞뒤로 떨어진 거리 */
const LAYERS = [["back", -13], ["front", 11]] as const;

/** 그림으로 부풀려야 하는 겹(엔진의 solidProps) */
type Flat = Record<"back" | "front", boolean>;

export class ActProps {
  private big = document.createElement("canvas"); private small = document.createElement("canvas"); private bg = this.big.getContext("2d"); private sg = this.small.getContext("2d", { willReadFrequently: true });
  private meshes: Record<"back" | "front", { mesh: GpuMesh | null; x: number }> = { back: { mesh: null, x: 0 }, front: { mesh: null, x: 0 } }; private readAt = -Infinity;
  constructor(private view: VoxelView, private ctrl: NekoController) {}
  /** 네코 둘레의 소품 판(물고 있는 것·활동 소품). fold = 판이 서 있는 틀(네코 발밑에서 카메라 쪽으로 돌아간다) */
  around(f: Frame, fold: Mat4, flat: Flat): Draw[] {
    const c = f.stage.cat; if (!c) return []; this.read(f, c.x, flat);
    return LAYERS.flatMap(([layer, far]) => { const a = this.meshes[layer]; return a.mesh ? [{ mesh: a.mesh, m: mul(fold, place(a.x - worldX(f.room, c.x), 0, far)) }] : []; });
  }
  /** 네코 둘레만큼 읽어 부풀린다. 1초 15번이면 된다(네코와 자리는 매 장 따라간다) */
  private read(f: Frame, x: number, flat: Flat) {
    const { bg, sg, big, small } = this, { stage: st, room: { k } } = f; if (!bg || !sg || f.ms - this.readAt < 62) return; this.readAt = f.ms;
    const Q = 3, base = Math.round((st.floorY * k) / ACT_CELL), h = base + 2, per = k / ACT_CELL, reach = 300 * st.S, ox = Math.max(0, x - reach), w = Math.max(1, Math.round((Math.min(st.W, x + reach) - ox) * per));
    if (big.width !== w * Q || big.height !== h * Q) { big.width = w * Q; big.height = h * Q; small.width = w; small.height = h; }
    for (const [layer] of LAYERS) {
      const a = this.meshes[layer]; if (a.mesh) { this.view.free(a.mesh); a.mesh = null; } if (!flat[layer] || !this.ctrl.paintProps(bg, layer, per * Q, ox)) continue;
      sg.clearRect(0, 0, w, h); sg.drawImage(big, 0, 0, w, h); const m = inflate(sg.getImageData(0, 0, w, h).data, w, h, 0, base); if (m) { a.mesh = this.view.upload(m); a.x = (ox - st.W / 2) * k; }
    }
  }
}
