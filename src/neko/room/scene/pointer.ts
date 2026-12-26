/** 복셀 방에서 마우스가 가리키는 것. 보이는 입체로 고르고, 엔진에는 2D 무대의 같은 자리를 돌려준다 */
import type { NekoController, NekoPicker } from "../../engine/neko-engine";
import { place, type Mat4 } from "../../voxel/voxel-gl";
import type { MeshData } from "../../voxel/voxel-mesh";
import { hitBox, hitMesh, onPanel, project } from "../../voxel/voxel-pick";
import type { Spot } from "../../voxel/voxel-body";
import { carryAt, floorAt, rayAt, type Ray } from "../../voxel/voxel-place";
import type { V3 } from "../../voxel/voxel-room";
import { stageAt, type Frame } from "./frame";
import type { Furnishing } from "./furnish";
import type { Toss } from "./toss";
import { TUB, nearRod, rodIn, tubAt } from "./wand";

/** 방금 그린 네코(actor 가 준다) */
export interface Figure { /** 부위마다의 덩어리 */ parts: readonly { m: Mat4; d: MeshData; head: boolean }[]; /** 발밑 */ at: V3; head: V3; /** 활동 소품이 그려진 판의 돌아간 각 */ fold: number; /** 시선이 닿은 풍선·비눗방울의 무대 자리 */ ride(ray: Ray): [number, number] | null; /** 놀이 비눗방울. beyond 보다 앞에 있는 것만 */ bubble(ray: Ray, beyond: number): object | null }
/** 목덜미가 발에서 얼마나 높은가 */
const NECK = 21;
/** 낚싯대를 쥔 손: 가장 낮은 높이(깃털이 바닥을 쓴다), 제자리에서 들리는 만큼(막대 끝이 손보다 한참 높아 절반이면 장난감이 위까지 간다 — 더 올리면 뒤로 간다) */
const GRIP = 5, WAND_LIFT = 0.5;
/** 가장자리에서 놓치지 않게 1px 둘레도 본다 */
const RIM = [[0, 0], [1.2, 0], [-1.2, 0], [0, 1.2], [0, -1.2]];

export class Pointer {
  /** 마지막 마우스의 화면 자리 */ px: [number, number] | null = null;
  /** 가리킨 바닥(네코·물건·벽을 가리키면 null) */ foot: { x: number; z: number } | null = null;
  /** 든 네코가 따라올 앞뒤 자리 */ handZ = 60;
  /** 낚싯대를 쥔 손의 앞뒤 자리. 안 쥐었으면 null */ wandZ: number | null = null;
  /** 든 손이 방금 있던 자리. 안 들고 있으면 null */ private hold: Spot | null = null; private rod: Spot | null = null;
  constructor(private ctrl: NekoController | null, private frame: () => Frame | null, private furnish: Furnishing, private figure: () => Figure | null, private toss: Toss) {}

  /** 이 점에 보이는 것 가운데 가장 앞. 작은 물건도 잡히게 둘레를 조금 준다 */
  private look(px: number, py: number): { ray: Ray; z: number; gift: string | null; part: "head" | "body" | null } | null {
    const f = this.frame(); if (!f) return null; const ray = rayAt(f.room, f.view.m, px, py); let z = -Infinity, gift: string | null = null, part: "head" | "body" | null = null;
    for (const t of this.furnish.things) if (t.type === "gift") { const q = hitBox(ray, t.m, t.b, 1); if (q !== null && q > z) { z = q; gift = t.id; } }
    const cat = this.figure(); if (cat) for (const [a, b] of RIM) { // 네코는 보이는 면 그대로
      const near = a || b ? rayAt(f.room, f.view.m, px + a, py + b) : ray; for (const h of cat.parts) { const q = hitMesh(near, h.m, h.d); if (q !== null && q > z) { z = q; gift = null; part = h.head ? "head" : "body"; } } if (part) break;
    }
    return { ray, z, gift, part };
  }
  readonly picker: NekoPicker = {
    pick: (x, y) => this.look(x, y)?.gift ?? null,
    cat: (x, y) => !!this.look(x, y)?.part,
    furnitureAt: (x, y) => { const f = this.frame(); if (!f) return null; const ray = rayAt(f.room, f.view.m, x, y); let z = -Infinity, id: string | null = null; for (const t of this.furnish.things) if (t.type === "furniture") { const q = hitBox(ray, t.m, t.b); if (q !== null && q > z) { z = q; id = t.id; } } return id; },
    basket: (x, y) => { const f = this.frame(), at = this.ctrl?.basket, w = this.ctrl?.wandLine; return !!f && !!at && (hitBox(rayAt(f.room, f.view.m, x, y), place(...tubAt(f.room, at)), TUB, 0.6) !== null || (!!w && !w.held && nearRod(rodIn(f.room, w), f, x, y))); },
    bubble: (x, y) => { const at = this.look(x, y); return (at && this.figure()?.bubble(at.ray, at.z)) ?? null; },
  };
  /**
   * 화면의 점 → 엔진이 아는 2D 무대 자리. 네코를 가리키면 2D 네코의 같은 부위(머리·몸), 소품이면 소품이 그려진 판, 바닥이면 그 자리의 가로, 벽이면 벽의 자리.
   * 무엇을 눌렀는지는 picker 가 답하고 여기는 자리만 준다
   */
  readonly toStage = (px: number, py: number): [number, number] => {
    const f = this.frame(); if (!f) return [px, py]; const { room: r, view: { m }, stage: st } = f, c = st.cat, ctrl = this.ctrl, cat = this.figure(); this.px = [px, py]; this.foot = null;
    if (ctrl?.held) { const h = carryAt(r, m, px, py, NECK, [12, r.d - 8], this.hold ?? { x: cat?.at[0] ?? 0, z: cat?.at[2] ?? this.handZ }); this.hold = h.from; this.handZ = h.z; return stageAt(r, h.x, h.y); } this.hold = null;
    if (ctrl?.basket && ctrl.wandLine?.held) { const [x, , z] = tubAt(r, ctrl.basket), h = carryAt(r, m, px, py, GRIP, [6, r.d - 3], this.rod ?? { x, z }, WAND_LIFT); this.rod = h.from; this.wandZ = h.z; return stageAt(r, h.x, h.y); } this.rod = this.wandZ = null; // 네코를 드는 것과 같은 손맛
    const carried = this.toss.hand(px, py); if (carried) return carried; const at = this.look(px, py)!, { ray } = at;
    const ride = cat?.ride(ray); if (ride) return ride; if (c && !c.fly && cat && ctrl) { const p = onPanel(ray, [cat.at[0], cat.at[2]], cat.fold, 11), q: [number, number] = [c.x + p.u / r.k, r.stage.floorY - c.lift - (p.y - cat.at[1]) / r.k]; if (ctrl.hitProp?.(...q)) return q; }
    const tub = ctrl?.basket; if (tub) { const q = hitBox(ray, place(...tubAt(r, tub)), TUB, 0.6); if (q !== null && q > at.z) return [tub[0], tub[1] - 10 * st.S]; }
    if (at.part && c && cat) {
      const head = at.part === "head", [hx, hy] = project(m, f.W, f.H, head ? cat.head : [cat.at[0], cat.at[1] + 9, cat.at[2]]), far = (head ? 24 : 3) * st.S, d = Math.hypot(px - hx, py - hy), k = d > far ? far / d : 1, to = head ? c.head : c.body; return [to[0] + (px - hx) * k, to[1] + (py - hy) * k];
    }
    if (at.gift) return stageAt(r, ray.x(at.z), ray.y(at.z));
    this.foot = floorAt(r, m, px, py); if (this.foot) return [stageAt(r, this.foot.x, 0)[0], r.stage.floorY - 1];
    return stageAt(r, Math.max(-r.w / 2, Math.min(r.w / 2, ray.x(0))), Math.max(0, ray.y(0)));
  };
  /** 엔진이 마우스를 본다고 할 때 입체에서 보는 곳: 화면 앞에 떠 있는 마우스. away 면 반대쪽(외면). 마우스를 모르면 null */
  eyeing(head: V3, away = false): V3 | null {
    const f = this.frame(); if (!f || (!this.px && !away)) return null; const { cam: c } = f, [hx, hy] = project(f.view.m, f.W, f.H, head), [px, py] = this.px ?? [hx, hy], per = (2 * c.half) / f.H, a = away ? (Math.sign(px - hx) || 1) * -30 : (px - hx) * per, u = away ? 8 : (hy - py) * per, out = 26;
    const [sy, cy, sp, cp] = [Math.sin(c.yaw), Math.cos(c.yaw), Math.sin(c.pitch), Math.cos(c.pitch)];
    return [head[0] + cy * a - sy * sp * u + sy * cp * out, head[1] + cp * u + sp * out, head[2] - sy * a - cy * sp * u + cy * cp * out];
  }
  /** 손이 머리의 어느 쪽에 있나(-1 왼쪽 ~ 1 오른쪽) */
  side(head: V3): number { const f = this.frame(); if (!f || !this.px) return 0; return Math.max(-1, Math.min(1, (this.px[0] - project(f.view.m, f.W, f.H, head)[0]) / (28 * f.stage.S))); }
}
