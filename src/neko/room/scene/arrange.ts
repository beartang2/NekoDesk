/**
 * 꾸미기 모드(사용자 2026-12-26 — 동물의숲처럼): 물건과 가구를 끌어 반 칸씩 옮기고, 톡 누르면 45도씩 돌린다. 겹치는 자리에는 못 놓고 제자리로 돌아온다.
 * 그리는 것은 furnish 가 하고(carry), 여기는 끄는 손과 저장만 맡는다
 */
import { hangStep, spotOf, wallSpan, type HangState } from "../../engine/decor-draw";
import { useNekoFurniture } from "../../furniture/furniture";
import { useNekoGifts } from "../../gifts";
import type { Spot } from "../../voxel/voxel-body";
import { hitBox } from "../../voxel/voxel-pick";
import { aimAt, overlaps, rayAt, spread, toDepth, type Aim, type Hold } from "../../voxel/voxel-place";
import { hangBottom } from "../../voxel/voxel-room";
import { isXmasId } from "../../xmasDay";
import type { Frame } from "./frame";
import { TURN, type Furnishing, type Thing } from "./furnish";

/** 들고 있는 것 */
export interface Carry { id: string; /** 놓일 자리 */ x: number; y: number; z: number; /** 그 위로 떠 있는 높이 */ up: number; /** 45도 몇 번 */ turn: number; yaw: number; on: "floor" | "wall" | "top"; top: { fid: string; i: number } | null; /** 놓을 수 있는 자리인가 */ ok: boolean; /** 가만히 들고 있어 벽에 걸리는 중: 걸릴 자리와 찬 만큼(0~1) */ hang: { x: number; y: number; p: number } | null; /** 끌기 시작했나(누르기만 한 것과 가른다) */ moved: boolean }
/** 이만큼(px) 움직여야 끌기다 */
const SLOP = 5;
const BACK: Spot = { x: 0, z: 0 };

export class Arranger {
  private grip: { thing: Thing; dx: number; dy: number; x0: number; y0: number; fu: number; /** 방금 있던 자리 */ from: Spot; /** 마지막 손 자리 */ px: number; py: number; still: HangState | null } | null = null;
  constructor(private furnish: Furnishing, private frame: () => Frame | null, private ask: () => void) {}
  /** 이 점에 보이는 것(가장 앞) */
  at(px: number, py: number): Thing | null {
    const f = this.frame(); if (!f) return null; const ray = rayAt(f.room, f.view.m, px, py); let best: Thing | null = null, z = -Infinity;
    for (const t of this.furnish.things) { const q = hitBox(ray, t.m, t.b, t.type === "gift" ? 1 : 0); if (q !== null && q > z) { z = q; best = t; } } return best;
  }
  get busy() { return !!this.grip; }
  down(px: number, py: number): boolean {
    const f = this.frame(), t = this.at(px, py); if (!f || !t || this.furnish.carry) return false; const foot = this.screenOf(f, t);
    this.grip = { thing: t, dx: px - foot[0], dy: py - foot[1], x0: px, y0: py, fu: 0, from: { x: t.x, z: t.z }, px, py, still: null };
    this.furnish.carry = { id: t.id, x: t.x, y: t.y, z: t.z, up: 0, turn: this.turnOf(t), yaw: this.turnOf(t) * TURN, on: t.wall ? "wall" : t.on ? "top" : "floor", top: t.on, ok: true, hang: null, moved: false }; this.ask(); return true;
  }
  move(px: number, py: number) {
    const f = this.frame(), g = this.grip, c = this.furnish.carry; if (!f || !g || !c) return; if (!c.moved && Math.hypot(px - g.x0, py - g.y0) < SLOP) return; c.moved = true; g.px = px; g.py = py;
    const a = this.aim(f, g, c, g.from); g.from = a.from; this.put(c, a); if (a.on === "top") g.fu = a.fu; c.ok = this.fits(g.thing, c); this.ask();
  }
  private aim(f: Frame, g: NonNullable<Arranger["grip"]>, c: Carry, from: Spot): Aim & Hold {
    const t = g.thing, free = t.type === "gift" && !isXmasId(t.id); return aimAt(f.room, f.view.m, g.px - g.dx, g.py - g.dy, { hw: t.hw, hz: t.hz, tall: t.tall, yaw: c.yaw }, this.furnish.tops, { wall: free, top: free && !this.framed(t.id) }, from);
  }
  /** 화면 한 장마다: 벽 앞에 든 채로 가만히 있으면 가리킨 벽에 걸린다(2D 와 같은 규칙과 시간 — hangStep). 재는 중이면 true */
  tick(f: Frame): boolean {
    const g = this.grip, c = this.furnish.carry; if (!g || !c?.moved) return false; const a = c.on === "floor" ? this.aim(f, g, c, BACK) : null, wall = a?.on === "wall" ? a : null;
    g.still = hangStep(g.still, { x: g.px, bottom: g.py, wall: !!wall, started: true }, f.ms); const p = g.still?.p ?? 0; c.hang = wall && p > 0 && p < 1 ? { x: wall.x, y: wall.y, p } : null;
    if (p >= 1) { g.from = BACK; g.still = null; this.move(g.px, g.py); } return !!g.still;
  }
  /** 손을 뗐다. 안 끌었으면 45도 돌린다 */
  async up(): Promise<void> {
    const f = this.frame(), g = this.grip, c = this.furnish.carry; this.grip = null; if (!f || !g || !c) { this.furnish.carry = null; return; }
    if (!c.moved) { if (c.on === "wall" || this.framed(c.id)) { this.drop(); return; } c.turn = (c.turn + 1) % 8; c.yaw = c.turn * TURN; if (c.on === "floor") this.keepIn(f, g.thing, c); c.ok = this.fits(g.thing, c); }
    if (c.ok) await this.save(f, g, c); this.drop();
  }
  cancel() { this.grip = null; this.drop(); }

  private drop() { const id = this.furnish.carry?.id; this.furnish.carry = null; if (id) this.furnish.settle(id); this.ask(); }
  private put(c: Carry, a: Aim & Hold) { c.on = a.on; c.up = a.up; c.x = a.x; c.y = a.on === "floor" ? 0 : a.y; c.z = a.on === "wall" ? 0 : a.z; c.top = a.on === "top" ? { fid: a.fid, i: a.i } : null; }
  /** 돌려서 벽을 뚫게 되면 안쪽으로 들인다 */
  private keepIn(f: Frame, t: Thing, c: Carry) { const e = spread(t.hw, t.hz, c.yaw), lim = f.room.w / 2 - e.x - 0.8; c.x = Math.max(-lim, Math.min(lim, c.x)); c.z = Math.max(e.z + 1.2, Math.min(f.room.d - e.z - 1.2, c.z)); }
  /** 다른 것과 안 겹치나. 윗면과 벽은 따로 안 가린다 */
  private fits(t: Thing, c: Carry) { return c.on !== "floor" || !this.furnish.things.some((o) => o.id !== t.id && o.grounded && overlaps({ x: c.x, z: c.z, hw: t.hw, hz: t.hz, yaw: c.yaw }, o)); }
  private framed = (id: string) => !!useNekoGifts.getState().gifts.find((g) => g.id === id)?.frame;
  private turnOf(t: Thing): number { return (t.type === "furniture" ? useNekoFurniture.getState().items.find((q) => q.id === t.id)?.place?.r : useNekoGifts.getState().gifts.find((g) => g.id === t.id)?.placed?.r) ?? 0; }
  private screenOf(f: Frame, t: Thing): [number, number] { const m = f.view.m, c = (n: number) => m[n] * t.x + m[4 + n] * t.y + m[8 + n] * t.z + m[12 + n]; return [((c(0) + 1) / 2) * f.W, ((1 - c(1)) / 2) * f.H]; }

  private async save(f: Frame, g: { thing: Thing; fu: number }, c: Carry): Promise<void> {
    const { room: r, stage: st } = f, t = g.thing, px = c.x / r.k + f.W / 2, e = spread(t.hw, t.hz, c.yaw);
    if (t.type === "furniture") { await useNekoFurniture.getState().put(t.id, { u: px / f.W, z: toDepth(r, c.z, e.z), r: c.turn }); return; }
    const was = st.gifts.find((q) => q.id === t.id); if (!was) return; const h = was.lie ? was.w : was.h, geo = { W: st.W, floorY: st.floorY, S: st.S }, u = spotOf(px, st.floorY, h, geo).u, place = useNekoGifts.getState().place;
    if (!c.moved) { const old = useNekoGifts.getState().gifts.find((q) => q.id === t.id)?.placed; if (old) { const { at: _at, screen: _s, t: _t, ...spot } = old; place(t.id, { ...spot, r: c.turn } as Parameters<typeof place>[1], undefined, undefined, true); } return; }
    if (c.on === "top" && c.top) place(t.id, { surface: "furniture", u, fid: c.top.fid, i: c.top.i, fu: g.fu, r: c.turn }, undefined, undefined, true);
    else if (c.on === "wall") place(t.id, { surface: "wall", u, v: Math.max(0, Math.min(1, (hangBottom(r, c.y, h, t.tall) + 18 * st.S) / wallSpan(h, geo))) }, undefined, undefined, true);
    else place(t.id, { surface: "floor", u, z: toDepth(r, c.z, e.z), r: c.turn }, undefined, undefined, true);
  }
}

