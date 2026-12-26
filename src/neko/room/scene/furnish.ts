/** 방에 놓인 것: 가구와 선물을 제자리에 그리고, 그 자리들을 알려 준다(누르기·네코의 길·꾸미기가 읽는다) */
import { furnitureBox, furnitureSurfaces } from "../../engine/furniture-art";
import { shapeBounds } from "../../engine/gift-shape";
import { holdTops, useNekoFurniture, type FurnitureItem } from "../../furniture/furniture";
import { useNekoGifts, type NekoGift } from "../../gifts";
import type { Solid } from "../../voxel/voxel-body";
import { FURNITURE_SPOTS, voxelFurniture } from "../../voxel/voxel-furniture";
import { mul, place, type Mat4 } from "../../voxel/voxel-gl";
import type { Bounds } from "../../voxel/voxel-pick";
import { fromDepth, spread, turnOut, type Top } from "../../voxel/voxel-place";
import { SCALE, propOf } from "../../voxel/voxel-prop";
import { hangY, xIn, type V3 } from "../../voxel/voxel-room";
import { madeOf, useVoxelMade } from "../../voxel/voxelMade";
import type { Carry } from "./arrange";
import { ease, worldY, type Frame, type StageNow } from "./frame";
import { panelOf } from "./panel";
import { growOf, popOf, textOf, type Kept, type Shelf } from "./shelf";
import type { Toss } from "./toss";

/** 45도 하나 */
export const TURN = Math.PI / 4;
const K = SCALE.furniture;
/** 끌기 시작하면 바닥에서 이만큼은 뜬다 */
const HOP = 2;
/** 방금 그린 것 하나: 어디에 얼마만 하게 있나. hw·hz 는 돌리기 전의 반폭·반깊이 */
export interface Thing extends Solid { id: string; type: "gift" | "furniture"; yaw: number; y: number; tall: number; m: Mat4; b: Bounds; /** 바닥에 서 있나(벽·가구 위가 아니다) */ grounded: boolean; wall: boolean; on: { fid: string; i: number } | null; /** 들렸거나 날거나 구른다 */ loose?: boolean }
export interface Furn extends Thing { item: FurnitureItem; fit: number; slotW: number; /** 무대의 가로 자리(px) */ px: number; /** 그림의 원점이 가운데에서 얼마나 떨어졌나 */ cz: number }
type GiftNow = StageNow["gifts"][number];

/** 기본 가구를 포인트 색으로 */
const tinted = (item: FurnitureItem) => { const base = voxelFurniture(item.kind as Exclude<FurnitureItem["kind"], "free">, "purple"); return { ...base, parts: base.parts.map((q) => ({ ...q, c: q.c.replace("purple", "accent") as typeof q.c })) }; };

/** 둥근 물건인가: 어느 쪽으로도 비슷하게 크고, 그 폭을 거의 채우는 공이나 동그라미가 있다 */
const isRound = (s: GiftNow["shape"], hw: number, hh: number, hz: number) => Math.max(hw, hh, hz) < 1.4 * Math.min(hw, hh, hz) && (s.parts as { t: string; r?: number; rx?: number }[]).some((p) => ["circle", "ellipse", "ball"].includes(p.t) && 2 * (p.r ?? p.rx ?? 0) > 0.75 * shapeBounds(s).w);

export class Furnishing {
  things: Thing[] = []; tops: Top[] = [];
  /** 지금 옮기고 있는 것(꾸미기) */ carry: Carry | null = null;
  /** 평소에 들고 던지는 것(scene 이 준다) */ toss: Toss | null = null;
  private furn = new Map<string, Furn>(); private shown = new Map<string, V3 & { yaw?: number }>(); private hung = new Map<string, number>(); private pictures = 0;
  constructor(private shelf: Shelf) {}
  /** 액자의 그림이 늦게 떴다: 다시 옮겨 그린다 */
  pictureCame() { this.pictures++; }
  find(id: string | null | undefined): Thing | null { return id ? this.things.find((t) => t.id === id) ?? null : null; }
  furnitureOf(id: string | null | undefined): Furn | null { return id ? this.furn.get(id) ?? null : null; }
  /** 네코가 비켜 갈 것 */
  solids(): Solid[] { return this.things.filter((t) => t.grounded && !t.loose); }
  /** 가구 윗면 위의 자리(무대 px 의 가로 → 세계). i 는 그 가구의 몇째 면. up = 꾸미기에서 그 가구를 들어 올린 높이 */
  onTop(on: { fid: string; i: number }, px: number, S: number, k: number): { x: number; z: number; lift: number; up: number } | null {
    const f = this.furn.get(on.fid); if (!f) return null; const t = this.topOf(f, on.i, S, k), [x, z] = turnOut(f, (px - f.px) * k, t.z); return { x, z, lift: t.y, up: f.y };
  }
  /** 가구 윗면이 2D 에서보다 얼마나 높은가(배율)와 가운데에서 앞뒤로 얼마나 떨어졌나 */
  private topOf(f: Furn, i: number, S: number, k: number): { y: number; z: number } {
    if (f.item.kind === "free") return { y: 1, z: 0 }; const flat = furnitureSurfaces(f.item.kind, S, f.slotW)[i]?.y, spots = FURNITURE_SPOTS[f.item.kind], s = spots[Math.min(i, spots.length - 1)];
    return flat && s ? { y: (s.y * K * f.fit) / (flat * k), z: s.z * K * f.fit - f.cz } : { y: 1, z: 0 };
  }
  draw(f: Frame) { this.things = []; this.furn.clear(); this.furniture(f); this.gifts(f); }

  /** 자리를 부드럽게: 바뀐 것은 미끄러져 가고, 방 크기가 바뀐 것·처음 보는 것은 바로 */
  private glide(f: Frame, id: string, to: V3 & { yaw?: number }, rate: number): V3 {
    const was = this.shown.get(id), k = !was || !f.dt || f.calm || f.resized ? 1 : ease(f.dt, rate), now = to.map((v, i) => (was ? was[i] + (v - was[i]) * k : v)) as V3; this.shown.set(id, now);
    if (now.some((v, i) => Math.abs(v - to[i]) > 0.05)) f.moving = true; return now;
  }
  private yawOf(f: Frame, id: string, to: number): number {
    const key = `${id}@`, was = this.shown.get(key)?.[0]; if (was === undefined || !f.dt || f.calm) { this.shown.set(key, [to, 0, 0]); return to; }
    let a = (to - was) % (2 * Math.PI); if (a > Math.PI) a -= 2 * Math.PI; else if (a < -Math.PI) a += 2 * Math.PI; const now = was + a * ease(f.dt, 16); this.shown.set(key, [now, 0, 0]); if (Math.abs(a) > 0.01) f.moving = true; return now;
  }

  private furniture(f: Frame) {
    const { room: r, stage: st } = f, items = useNekoFurniture.getState().items, made = useVoxelMade.getState().made;
    for (const q of st.furniture) {
      const item = items.find((v) => v.id === q.id); if (!item) continue; const lit = item.kind !== "lamp" || q.lamp, id = `f:${q.id}`, vox = item.kind === "free" && item.shape ? madeOf(made, item.id, item.shape) : null;
      const n = this.shelf.keep(id, `${item.kind}|${lit}|${f.tone}|${vox ? "vox" : "2d"}|${item.kind === "free" && item.shape ? textOf(vox ?? item.shape) : ""}`, () => {
        if (item.kind === "free") return item.shape ? propOf(vox ?? item.shape, "furniture", { title: item.title ?? "", body: item.body }) : null;
        const s = tinted(item); return propOf(lit ? s : { ...s, glow: undefined }, "furniture");
      });
      if (!n) continue; const { min, max } = n.prop, fit = (furnitureBox(item.kind, st.S, q.slotW, item.shape).fit || 1) * (vox && item.shape ? growOf(n, item.shape, "furniture") : 1) * popOf(n, f.ms);
      const hw = ((max[0] - min[0]) / 2) * fit, hz = ((max[2] - min[2]) / 2) * fit, cx = ((max[0] + min[0]) / 2) * fit, cz = ((max[2] + min[2]) / 2) * fit, spot = item.place, held = this.carry?.id === q.id ? this.carry : null;
      // 자유 자리가 있으면 거기, 없으면 벽에 등을 붙인다
      const yawTo = held ? held.yaw : (spot?.r ?? 0) * TURN, e = spread(hw, hz, yawTo), to: V3 = held ? [held.x, held.moved ? Math.max(HOP, held.up) : 0, held.z] : [xIn(r, q.x, e.x), 0, spot?.z === undefined ? hz + 1.6 : fromDepth(r, spot.z, e.z)];
      const [x, y, z] = this.glide(f, id, to, held ? 22 : 10), yaw = this.yawOf(f, id, yawTo);
      const root = mul(place(x, y, z, yaw), place(-cx, 0, -cz, 0, 0, 0, fit)), t: Furn = { id: q.id, type: "furniture", x, z, hw, hz, yaw, y, tall: max[1] * fit, m: root, b: { lo: min, hi: max }, grounded: true, wall: false, on: null, item, fit, slotW: q.slotW, px: q.x, cz };
      this.furn.set(q.id, t); this.things.push(t);
      // 캣휠은 네코가 달릴 때만 돈다(그 밖의 움직이는 부분은 그대로)
      if (item.kind === "wheel") n.prop.parts.forEach((p, i) => f.out.push({ mesh: n.meshes[i], cast: true, m: p.mv ? mul(root, mul(mul(place(...p.axis), place(0, 0, 0, 0, 0, -q.spin)), place(-p.axis[0], -p.axis[1], -p.axis[2]))) : root })); else this.shelf.put(f, n, root, q.id);
    }
    // 물건을 얹는 윗면(가구를 따라 돈다)
    this.tops = holdTops(items, f.at, f.W, st.floorY, st.S).flatMap((t) => {
      const v = this.furn.get(t.fid); if (!v) return []; const s = this.topOf(v, t.i, st.S, r.k);
      return [{ fid: t.fid, i: t.i, y: (st.floorY - t.y) * r.k * s.y, x0: (t.x0 - v.px) * r.k, x1: (t.x1 - v.px) * r.k, hz: v.hz, z: s.z, at: { x: v.x, z: v.z, yaw: v.yaw } }];
    });
  }

  private gifts(f: Frame) {
    const { room: r, stage: st } = f, gifts = useNekoGifts.getState().gifts;
    for (const d of st.gifts) {
      if (d.hidden) continue; const info = gifts.find((g) => g.id === d.id), id = `g:${d.id}`, held = this.carry?.id === d.id ? this.carry : null, wall = held ? held.on === "wall" : d.wall, n = this.giftMesh(f, d, info, wall); if (!n) continue;
      const { min, max } = n.prop, flat = this.isFlat(d, info, wall), size = flat ? (d.u * shapeBounds(d.shape).w * r.k) / Math.max(0.1, max[0] - min[0]) : ((d.u * r.k) / SCALE.gift) * (n.key.includes("|vox|") ? growOf(n, d.shape, "gift") : 1) * popOf(n, f.ms);
      const lie = d.lie && !held, wide = ((max[0] - min[0]) / 2) * size, half = ((max[1] - min[1]) / 2) * size, hw = lie ? half : wide, hh = lie ? wide : half, hz = ((max[2] - min[2]) / 2) * size, turned = wall || lie ? 0 : held ? held.yaw : (info?.placed?.r ?? 0) * TURN, e = spread(hw, hz, turned);
      const loose = held || wall || lie ? null : this.toss?.pose(f, d.id, { hw, hz, tall: 2 * hh, yaw: turned, round: isRound(d.shape, hw, hh, hz) }) ?? null;
      const spot = held ? { x: held.x, y: held.y, z: held.z } : loose ? { x: loose.at[0], y: loose.at[1], z: loose.at[2] } : this.spotOf(f, d, e, 2 * hh), soft = !!held || (this.shown.has(id) && f.ms < (this.landed.get(id) ?? 0));
      // 벽에 건 것은 벽에 붙는다. 걸거나 떼는 순간 튀지 않게 서서히 옮겨 간다
      const hung = +wall, was = this.hung.get(id) ?? hung, w = was + (hung - was) * (f.dt ? ease(f.dt, 11) : 1); this.hung.set(id, Math.abs(hung - w) < 0.004 ? hung : w); if (Math.abs(hung - w) > 0.004) f.moving = true;
      const near = wall ? hz + 0.3 : spot.z, [gx, gy, gz] = this.glide(f, id, [spot.x, spot.y + (held?.moved && !wall ? Math.max(HOP, held.up) : 0), near], soft ? 22 : 1e3), yaw = this.yawOf(f, id, turned), tilt = held ? 0 : -d.rot - (lie ? Math.PI / 2 : 0);
      const stand = loose ? mul(place(gx, gy + loose.mid, gz), mul(loose.turn, place(0, 0, 0, yaw))) : place(gx, gy + hh, gz, yaw, 0, tilt);
      const root = mul(stand, mul(place(0, -half, 0), mul(place(0, 0, 0, 0, 0, 0, size), place(-(max[0] + min[0]) / 2, -min[1], -(max[2] + min[2]) / 2)))), on = held ? held.top : d.on;
      this.shelf.put(f, n, root, d.id); this.things.push({ id: d.id, type: "gift", x: gx, z: gz, hw, hz, yaw, y: gy, tall: 2 * hh, m: root, b: { lo: min, hi: max }, grounded: !wall && !on && gy < 3, wall, on, loose: !!loose });
      if (on) this.shelf.shade(f, gx, gy, gz, hw * 1.2, Math.max(hz, hw * 0.5) * 1.3); // 가구 위에서는 발밑 그늘만(드리운 그림자는 바닥과 벽에만 앉는다)
    }
  }
  /** 놓은 뒤 잠깐은 미끄러져 자리 잡는다 */
  private landed = new Map<string, number>();
  settle(id: string) { this.landed.set(`g:${id}`, performance.now() + 500); }
  private isFlat = (d: GiftNow, info: NekoGift | undefined, wall: boolean) => !!(d.shape as { img?: unknown }).img || !!info?.frame || wall;
  private giftMesh(f: Frame, d: GiftNow, info: NekoGift | undefined, wall: boolean): Kept | null {
    const pic = !!(d.shape as { img?: unknown }).img, flat = this.isFlat(d, info, wall), vox = flat ? null : madeOf(useVoxelMade.getState().made, d.id, d.shape);
    return this.shelf.keep(`g:${d.id}`, `${f.tone}|${pic ? this.pictures : ""}|${flat ? "flat" : vox ? "vox" : "2d"}|${textOf(vox ?? d.shape)}`, () => (flat ? panelOf(d.shape) : propOf(vox ?? d.shape, "gift", { title: info?.title ?? "", body: info?.body })));
  }
  /** 저장된 자리 → 세계(물건 바닥의 가운데) */
  private spotOf(f: Frame, d: GiftNow, e: { x: number; z: number }, tall: number): { x: number; y: number; z: number } {
    const { room: r, stage: st } = f; if (d.wall) return { x: xIn(r, d.x, e.x + 0.6), y: hangY(r, d.bottom, d.h, tall), z: 0 };
    const top = d.on && this.onTop(d.on, d.x, st.S, r.k), up = Math.max(0, worldY(r, d.bottom)); if (top) return { x: top.x, y: up * top.lift + top.up, z: top.z };
    return { x: xIn(r, d.x, e.x + 0.6), y: up, z: d.z != null ? fromDepth(r, d.z, e.z) : Math.min(r.d - e.z - 1, r.shelf) };
  }
}
