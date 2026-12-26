/**
 * 평소의 복셀 방에서 물건을 들고 던지는 손(사용자 2026-12-26). 엔진은 누르기·쫓기·저장을 맡고(setTosser), 앞뒤까지 있는 자리와 날아가는 셈은 여기서 한다.
 * 가구와 벽에 건 것은 꾸미기 모드(arrange)에서만 옮긴다
 */
import { decorM, FALL_G, THROW_MAX, THROW_MIN, THROW_STILL } from "../../engine/decor-draw";
import type { NekoTosser } from "../../engine/neko-engine";
import type { Spot } from "../../voxel/voxel-body";
import type { Mat4 } from "../../voxel/voxel-gl";
import { project } from "../../voxel/voxel-pick";
import { carryAt, ceiling, depthOf, spread, toDepth, topAt } from "../../voxel/voxel-place";
import type { V3 } from "../../voxel/voxel-room";
import { midOf, quatMat, righted, shove, tossStep, UPRIGHT, type Arena, type Block, type Loose, type Lump } from "../../voxel/voxel-toss";
import { ease, stageAt, worldX, worldY, type Frame } from "./frame";
import type { Furnishing } from "./furnish";

/** 이만큼(px) 움직여야 든 것이다. 그 전에 떼면 톡 누른 것 */
const SLOP = 8;
/** 들면 바닥에서 이만큼은 뜬다 */
const HOP = 2;
/** 탁자 위로 이만큼 높이까지 들고 있으면 탁자 위에 있는 것 */
const OVER = 24;
/** 놓은 것을 이만큼(ms) 아무도 안 움직이면 버린다: 나는 사이에 다른 데로 옮겨졌다 */
const STALE = 400;
/** 위로 던지면 이만큼은 방 안쪽으로도 간다 */
const AWAY = 0.35;
interface Grip { id: string; /** 손과 물건 밑 사이(px) */ dx: number; dy: number; px: number; py: number; lifted: boolean; from: Spot; /** 손이 있는 자리 */ hand: V3; /** 물건이 있을 자리: 얹는 윗면을 가리키면 그 위, 아니면 손 */ to: V3; v: V3; ms: number }

export class Toss implements NekoTosser {
  private live = new Map<string, Loose & { /** 마지막으로 움직인 때(ms) */ ms: number }>(); private grip: Grip | null = null;
  constructor(private furnish: Furnishing, private frame: () => Frame | null, private cat: () => V3 | null, private calm: boolean) {}

  grab(id: string, px: number, py: number): [number, number] | null {
    const f = this.frame(), t = this.furnish.find(id); if (!f || !t) return null; const was = this.live.get(id), o = { x: was?.x ?? t.x, y: was?.y ?? t.y, z: was?.z ?? t.z, vx: 0, vy: 0, vz: 0, q: was?.q ?? UPRIGHT, ms: performance.now() }, [sx, sy] = project(f.view.m, f.W, f.H, [o.x, o.y, o.z]);
    this.live.set(id, o); this.grip = { id, dx: px - sx, dy: py - sy, px, py, lifted: !!was, from: { x: o.x, z: o.z }, hand: [o.x, o.y, o.z], to: [o.x, o.y, o.z], v: [0, 0, 0], ms: performance.now() }; return stageAt(f.room, o.x, o.y);
  }
  /** 든 동안 마우스가 가리키는 곳: 든 물건의 밑(무대 px). 안 들었으면 null */
  hand(px: number, py: number): [number, number] | null {
    const g = this.grip, f = this.frame(), b = g && this.lump(g.id); if (!g || !f || !b) return null; const r = f.room;
    if (g.lifted || Math.hypot(px - g.px, py - g.py) > SLOP) {
      g.lifted = true; const a = this.arena(f, b), h = carryAt(r, f.view.m, px - g.dx, py - g.dy, 0, [a.back, a.front], g.from), o: Loose = { x: Math.max(-a.lim, Math.min(a.lim, h.x)), y: Math.max(HOP, Math.min(ceiling(r) - b.tall, h.y)), z: h.z, vx: 0, vy: 0, vz: 0, q: UPRIGHT }; g.from = h.from; shove(o, b, a, Infinity); // 가구 속으로는 못 들어간다
      const hand: V3 = [o.x, o.y, o.z], now = performance.now(), dt = Math.max(0.008, (now - g.ms) / 1000); if (hand.some((v, i) => Math.abs(v - g.hand[i]) > 0.02)) { g.v = g.v.map((v, i) => v + ((hand[i] - g.hand[i]) / dt - v) * 0.5) as V3; g.hand = hand; g.ms = now; }
      const top = topAt(r, f.view.m, px - g.dx, py - g.dy, this.furnish.tops, OVER); g.to = top ? [top.x, top.y + HOP, top.z] : hand; // 시선을 따라 옮겨지니 화면에서는 손에 그대로 있다
    }
    return stageAt(r, g.to[0], g.to[1]);
  }
  /** 놓는다. 들지 않았으면(톡 눌렀다) null. fast = 던졌다 */
  drop(): { x: number; bottom: number; vx: number; vy: number; fast: boolean } | null {
    const g = this.grip, f = this.frame(), o = g && this.live.get(g.id), b = g && this.lump(g.id); this.grip = null; if (!g || !o) return null; if (!g.lifted || !f || !b) { this.live.delete(g.id); return null; }
    const r = f.room, unit = f.stage.S * r.k, still = this.calm || performance.now() - g.ms > THROW_STILL, v: V3 = still ? [0, 0, 0] : [g.v[0], g.v[1], g.v[2] - AWAY * Math.max(0, g.v[1])], n = Math.hypot(...v), fast = n > THROW_MIN * unit, k = n > THROW_MAX * unit ? (THROW_MAX * unit) / n : 1;
    o.ms = performance.now(); o.vx = v[0] * k; o.vz = v[2] * k; o.vy = Math.min(v[1] * k, Math.sqrt(2 * FALL_G * unit * Math.max(0, ceiling(r) - b.tall - o.y))); const [x, bottom] = stageAt(r, o.x, o.y); return { x, bottom, vx: o.vx / r.k, vy: -o.vy / r.k, fast };
  }
  /** 날거나 구르는 것의 한 스텝. m(무대 px)을 고치고, 다 서면 저장할 자리를 준다. 아직 한 장도 안 그렸으면 null */
  step(id: string, dt: number, m: { x: number; bottom: number; vx: number; vy: number }): ReturnType<NekoTosser["step"]> {
    const f = this.frame(); if (!f) return null; const r = f.room, b = this.lump(id) ?? { hw: 5, hz: 5, tall: 10, yaw: 0, round: false }; let o = this.live.get(id);
    // 네코가 쳤거나 입에서 놓았다: 보이던 자리에서(물고 있었으면 네코 자리에서) 시작한다. 발에 맞은 것은 조금 비껴 간다
    if (!o) { const t = this.furnish.find(id); o = { x: worldX(r, m.x), y: Math.max(0, worldY(r, m.bottom)), z: t?.z ?? this.cat()?.[2] ?? r.shelf, vx: m.vx * r.k, vy: -m.vy * r.k, vz: (Math.random() - 0.5) * 0.7 * Math.abs(m.vx * r.k), q: UPRIGHT, ms: 0 }; this.live.set(id, o); } else if (Math.abs(m.vx * r.k - o.vx) > 1) o.vx = m.vx * r.k; o.ms = performance.now();
    const a = this.arena(f, b), at = tossStep(o, b, a, dt); if (this.calm) o.q = UPRIGHT; [m.x, m.bottom] = stageAt(r, o.x, o.y); m.vx = o.vx / r.k; m.vy = -o.vy / r.k;
    if (typeof at === "string") return { at }; this.live.delete(id); return { at: "rest", z: toDepth(r, o.z, spread(b.hw, b.hz, b.yaw).z), top: at.top };
  }
  /** 움직이는 것을 그릴 자리: 밑의 가운데, 가운데의 높이, 돌아간 모양. 들고 있으면 손으로 부드럽게 따라간다. 가만히 놓인 것은 null */
  pose(f: Frame, id: string, b: Lump): { at: V3; mid: number; turn: Mat4 } | null {
    this.lumps.set(id, b); const o = this.live.get(id), g = this.grip; if (!o) return null; f.moving = true;
    if (g?.id !== id && performance.now() - o.ms > STALE) { this.live.delete(id); return null; }
    if (g?.id === id) { const k = this.calm ? 1 : ease(f.dt, 24); o.x += (g.to[0] - o.x) * k; o.y += (g.to[1] - o.y) * k; o.z += (g.to[2] - o.z) * k; o.q = righted(o.q, ease(f.dt, 14)); }
    return { at: [o.x, o.y, o.z], mid: midOf(o.q, b), turn: quatMat(o.q) };
  }
  private lumps = new Map<string, Lump>();
  private lump = (id: string) => this.lumps.get(id) ?? null;
  private arena(f: Frame, b: Lump): Arena {
    const { room: r, stage: st } = f, e = spread(b.hw, b.hz, b.yaw), [back, front] = depthOf(r, e.z), unit = st.S * r.k, tops = this.furnish.tops;
    const blocks: Block[] = this.furnish.things.filter((t) => t.type === "furniture").map((t) => ({ id: t.id, x: t.x, z: t.z, hw: t.hw, hz: t.hz, yaw: t.yaw, tall: t.tall, tops: tops.filter((q) => q.fid === t.id) }));
    return { lim: Math.min(r.w / 2 - e.x - 0.6, r.w / 2 - decorM(st.S) * r.k), back, front, gravity: FALL_G * unit, still: 8 * unit, blocks };
  }
}
