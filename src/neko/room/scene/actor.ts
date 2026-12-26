/** 복셀 방의 네코: 엔진이 정한 것(활동·자세·표정)을 입체 몸(voxel-body)으로 옮겨 그린다. 걷고 뛰고 들리는 자리는 여기서 정해 엔진에 돌려준다(mover) */
import { coatOf, hex2rgb } from "../../engine/coat-colors";
import { setShapeAccent, type GiftShape } from "../../engine/gift-shape";
import type { NekoAppearance, NekoController, NekoMover, NekoStage } from "../../engine/neko-engine";
import { roomWindows } from "../../engine/room-window";
import { WEAR_TAIL_AT } from "../../engine/wear-frame";
import { Bounce } from "../../voxel/voxel-bounce";
import { Body, gazeTo, standable, wrap, type Gaze, type Pose, type Spot } from "../../voxel/voxel-body";
import { CAT_H, TAIL_STEP, catFace, catMeshes, catPose, catStride, tailMatrices, tailRest, type CatMatrices, type CatMood, type CatPose } from "../../voxel/voxel-cat";
import { aroundNeck, crownOf, phonesOf, standing } from "../../voxel/voxel-gear";
import { Gesture, WALL_STAND, wallSpot } from "../../voxel/voxel-gesture";
import { around, at3, mul, place, type Draw, type GpuMesh, type Mat4, type VoxelView } from "../../voxel/voxel-gl";
import type { MeshData } from "../../voxel/voxel-mesh";
import { Chain } from "../../voxel/voxel-physics";
import { spread, turnIn, type Ray } from "../../voxel/voxel-place";
import { glowDisc } from "../../voxel/voxel-prop";
import { nextStop, type Stop } from "../../voxel/voxel-roam";
import { paneH, rugOf, wallY, xIn, type V3 } from "../../voxel/voxel-room";
import type { Cloth } from "../../voxel/voxel-wear";
import { outline } from "../../voxel/voxel-squeeze";
import { GOLD, SHINE, wizardOf, type Wizard } from "../../voxel/voxel-wizard";
import { ActProps } from "./acts";
import { Gate } from "./door";
import { ease, stageAt, worldX, worldY, type Frame } from "./frame";
import type { Furn, Furnishing, Thing } from "./furnish";
import type { Morph } from "./morph";
import type { Figure, Pointer } from "./pointer";
import { Props } from "./props";
import { Rides } from "./rides";
import type { Shelf } from "./shelf";
import { WandToy, tubAt } from "./wand";

/** 머리·목·꼬리에 단 것 */
export interface Gear { head: GiftShape | null; neck: GiftShape | null; tail: GiftShape | null }
export interface CatLook { cat: NekoAppearance; wear: readonly Cloth[]; gear: Gear }
type CatNow = NekoStage["cat"];
/** 가구로 가는 활동과 그 가구. 자유 가구를 쓰는 것은 free */
const FURN_ACT: Record<string, string> = { cattower: "cattower", box: "box", wheel: "wheel", table: "table", sofa: "sofa", lamp: "lamp", fperch: "free", fhide: "free", fscratch: "free", fbat: "free" };
/** 활동하는 동안 몸이 향하는 쪽(카메라에서 잰 각). 소품이 앞에 놓이는 활동은 옆으로, 소품 없이 얼굴이 보여야 하는 것은 이쪽으로 */
const ASIDE = 1.15, FACING: Record<string, number> = { groom: 0.55, think: 0.6, wait: 0.5, gaze: 0.4, sulk: 0.75, music: 0.6, box: 0.6, thunder: 0.6, magic: 0.75 };
/** 방에서 지팡이를 부릴 때 쥔 앞발이 있는 곳(발밑에서 앞으로, 위로): 자루가 얼굴 앞에 선다. 2D 의 자리에서는 머리 속을 지난다 */
const STAFF_AT = [18, 7.5] as const;
/** 엔진의 한 걸음(고양이 키 100 에 44)을 세계 크기로 */
const MILL = (44 * CAT_H) / 100;
/** 마우스 앞에서 멈추는 거리 */
const BESIDE = 15;
/** 낚싯대 장난감을 노리고 서는 거리(2D 의 80·S) */
const STALK = (80 * CAT_H) / 100;
/** 앉은 채 졸 때 고개가 떨어지는 각 */
const NOD = -0.24;
/** 고양이 문을 지날 때: 고개를 숙여 문짝을 밀고, 꼬리는 낮게 끌린다 */
const DUCK = -0.16, TRAIL = { up: 0, down: 1, shake: 0, wag: 0 };
/** 목덜미(제 틀, 다리 길이는 따로 더한다) */
const NAPE: V3 = [0, 16, 4];

const moodOf = (c: CatNow): CatMood => c.sulk ? "sulk" : c.sign === "puff" || c.sign === "angry" ? "wow" : c.sign === "up" || c.sign === "quiver" || c.expr === "happy" || c.expr === "nyang" || c.smile > 0.5 ? "happy" : c.lid > 0.72 ? "sleep" : c.expr === "surprised" ? "wow" : c.expr === "sleepy" || c.lid > 0.35 ? "sleepy" : "basic";

/** GPU 에 올린 네코 한 마리. 꾸미기·옷·포인트 색이 바뀌면 새로 */
interface Model {
  look: CatLook; tone: string; m: ReturnType<typeof catMeshes>; crown: { y: number; z: number };
  up: { body: GpuMesh; head: GpuMesh; drape: GpuMesh[]; tail: GpuMesh[]; legs: GpuMesh[] }; on: { head?: GpuMesh; neck?: GpuMesh; tail?: GpuMesh; phones?: GpuMesh };
  faces: Map<string, GpuMesh>; chain: Chain | null; magic: { w: Wizard; hat: GpuMesh; staff: GpuMesh; rod: GpuMesh; spark: GpuMesh; halo: GpuMesh } | null;
}
type Part = Draw & { top?: boolean; head?: boolean };

export class CatActor implements Figure {
  parts: { m: Mat4; d: MeshData; head: boolean }[] = []; at: V3 = [0, 0, 0]; head: V3 = [0, 20, 0]; fold = 0;
  private body = new Body(); private jelly = new Bounce(); private model: Model | null = null; private acts: ActProps; private props: Props; private wandToy: WandToy; private rides: Rides; /** 입 */ private mouth: V3 = [0, 14, 15]; private f: Frame | null = null;
  /** 활동 몸짓 */ private gesture = new Gesture(); /** 벽을 타는 동안 가구를 피해 옆으로 비킨 만큼 */ private aside = 0; private climbed = false;
  readonly gate: Gate; private rise = 1; /** 앉은 가구를 들어 올린 높이 */ private up = 0; private air = 0; private hang: V3 = [0, 0, 0]; private pet = 0; private pats = -1; private gait0 = NaN; private say = { up: 0, down: 0, shake: 0, wag: 0, puff: 0 }; private wand = { on: 0, tilt: 0, star: true };
  /** 혼자 고른 다음 볼일, 도착해서 그것을 볼 동안 */ private errand: (Stop & { px: number }) | null = null; private recent: string[] = []; private lookLeft = 0;
  constructor(private view: VoxelView, private ctrl: NekoController, private furnish: Furnishing, private shelf: Shelf, private pointer: Pointer, private morph: Morph, private calm: boolean) { this.acts = new ActProps(view, ctrl); this.props = new Props(view, calm); this.wandToy = new WandToy(view, ctrl); this.rides = new Rides(view); this.gate = new Gate(view); }
  /** 시선이 닿은 풍선·비눗방울 */
  readonly ride = (ray: Ray) => this.rides.hit(ray);
  readonly bubble = (ray: Ray, beyond: number) => this.props.bubbleAt(ray, beyond);

  // ── 바닥 위의 자리 ──
  readonly mover: NekoMover = {
    walk: (dt, x, target, pace, heed) => {
      const f = this.f; if (!f) return { x, far: 0, done: false }; const { room: r } = f, b = this.body, bx = worldX(r, x); // 첫 장을 그리기 전이면 기다린다
      if (Number.isNaN(b.x)) b.set(bx, (b.floor.back + b.floor.front) / 2); else if (Math.abs(bx - b.x) > 0.5) b.x = bx; const from = { x: b.x, z: b.z };
      const done = b.step(dt, this.goal(target, heed), pace * r.k); if (done && this.errand) this.lookLeft = 2.5 + Math.random() * 2.5; return { x: stageAt(r, b.x, 0)[0], far: Math.hypot(b.x - from.x, b.z - from.z) / r.k, done };
    },
    pass: (dt, door, pace) => { const f = this.f; if (!f) return null; const r = this.gate.walk(dt, this.body, door, pace * f.room.k); return r && { near: this.gate.near, x: stageAt(f.room, this.body.x, 0)[0], far: r.far / f.room.k, done: r.done }; },
    off: (x, want) => { const f = this.f; if (!f) return Math.abs(x - want); const g = this.goal(want, false); return Math.hypot(worldX(f.room, x) - g.x, this.body.z - g.z) / f.room.k; },
    reach: () => { const f = this.f, p = this.pointer.foot; return f && p ? Math.hypot(p.x - this.body.x, p.z - this.body.z) / f.room.k : null; },
    roam: () => {
      const f = this.f; if (!f) return null; const r = f.room, rug = rugOf(r), things = this.furnish.things.filter((t) => t.grounded).map((t) => ({ id: t.id, x: t.x, z: t.z, hw: t.hw, hz: t.hz, yaw: t.yaw, tall: t.tall }));
      const windows = roomWindows(f.at, f.W, f.H).map((v) => ({ x: worldX(r, v.x + v.w / 2), y: wallY(r, v.y) - paneH(r, v.h) / 2 })), to = nextStop({ floor: this.body.floor, things, windows, rug: { x: 0, z: rug.z } }, this.body, this.recent);
      if (!to) return null; this.recent = [...this.recent.slice(-2), to.key]; this.errand = { ...to, px: stageAt(r, to.x, 0)[0] }; return { x: this.errand.px, rest: to.rest };
    },
    leap: (v, to) => { const f = this.f, k = f?.room.k ?? 1, b = this.body; return b.leap(v * k, f && to?.z !== undefined ? Math.atan2(worldX(f.room, to.x) - b.x, to.z * k - b.z) : undefined) / k; },
    gap: (x, z) => { const f = this.f, b = this.body; return f ? Math.hypot(worldX(f.room, x) - b.x, z * f.room.k - b.z) / f.room.k : Infinity; },
    mouth: () => { const r = this.f?.room, m = this.mouth; return r ? [...stageAt(r, m[0], m[1]), m[2] / r.k] : [0, 0, 0]; },
    wand: () => { const r = this.f?.room, at = this.ctrl.basket; if (!r || !at) return null; const rest = tubAt(r, at)[2]; return { hand: (this.pointer.wandZ ?? rest) / r.k, rest: rest / r.k, deep: r.d / r.k }; },
    over: (fid) => { const t = this.furnish.furnitureOf(fid); return !!t && Math.abs(turnIn(t, this.body.x, this.body.z)[1]) < t.hz + 4; },
  };
  /** 엔진이 정한 가로 자리에 앞뒤를 더한다: 무엇을 하러 가는지에 따라 그 옆·그 앞으로 */
  private goal(target: number, heed: boolean): Spot {
    const f = this.f!, r = f.room, b = this.body, foot = this.pointer.foot, x = worldX(r, target), c = f.stage.cat;
    if (heed && foot) { const d = Math.hypot(foot.x - b.x, foot.z - b.z), k = d > BESIDE ? (d - BESIDE) / d : 0; return standable({ x: b.x + (foot.x - b.x) * k, z: b.z + (foot.z - b.z) * k }, b.floor); }
    const toy = this.toy(c), furn = this.furnFor(c, x), { aim } = this.props;
    if (aim) return standable({ x, z: aim.stand }, b.floor);
    if (toy) return standable({ x, z: toy.z + 2 }, b.floor, toy.id);
    if (furn) { const e = spread(furn.hw, furn.hz, furn.yaw), over = Math.abs(x - furn.x) < e.x + 2; return standable({ x, z: over ? furn.z + e.z + 9 : furn.z }, b.floor); } // 가구 옆이면 나란히, 가구에 겹치면 그 앞
    if (c?.activity === "climb") return standable({ x: wallSpot(x, b.floor), z: b.floor.back + WALL_STAND }, b.floor);
    if (c?.activity === "window") return standable({ x, z: b.floor.back + 14 }, b.floor); const w = this.lure(c); if (w) { const d = Math.hypot(w[0] - b.x, w[2] - b.z), k = d > STALK ? (d - STALK) / d : 0; return standable({ x: b.x + (w[0] - b.x) * k, z: b.z + (w[2] - b.z) * k }, b.floor); }
    const e = this.errand; if (e && Math.abs(e.px - target) < 50 * f.stage.S) return e; this.errand = null; return standable({ x, z: b.z }, b.floor);
  }
  private toy(c: CatNow | null): Thing | null { const t = this.furnish.find(c?.near); return t && (t.grounded || t.loose) ? t : null; }
  /** 쫓고 있는 낚싯대 장난감의 자리(세계). 바구니에 꽂혀 있으면 null */
  private lure(c: CatNow | null): V3 | null { const t = c?.activity === "wand" ? this.ctrl.wandToy : null, r = this.f?.room; return t && r ? [worldX(r, t.x), worldY(r, t.y), t.z * r.k] : null; }
  private furnFor(c: CatNow | null, x: number): Furn | null { const kind = c?.activity && FURN_ACT[c.activity]; if (!kind) return null; return (this.furnish.things.filter((t) => t.type === "furniture" && (t as Furn).item.kind === kind) as Furn[]).sort((a, b) => Math.abs(a.x - x) - Math.abs(b.x - x))[0] ?? null; }

  // ── 한 장 ──
  draw(f: Frame, look: CatLook & { room: { dark: boolean } }) {
    this.f = f; const c = f.stage.cat, body = c ?? f.wait, n = this.modelOf(look, f.tone); this.gate.begin(f, look.room.dark, () => (body ? this.outline(f, n, body) : []), this.furnish.things);
    if (!c) { this.parts = []; this.gate.press(f, [], n.m.head); this.gate.draw(f); return; } const r = f.room, first = Number.isNaN(this.body.x), e = (rate: number) => (first ? 1 : ease(f.dt, rate)), toy = this.toy(c);
    this.body.floor = { half: r.w / 2 - 9, back: 10, front: r.d - 8, solids: this.furnish.solids().filter((s) => s.id !== toy?.id) };
    const spell = this.morph.spell(f.dt), pane = this.paneOf(f, c), top = c.on && this.furnish.onTop(c.on, c.x, f.stage.S, r.k), box = this.furnish.furnitureOf(c.inside), held = c.mode === "grabbed", air = held || c.mode === "air" || c.mode === "fall";
    this.gesture.step(f.dt, c.acting && c.magic ? { ...c.acting, near: { at: [STAFF_AT[0] / r.k, STAFF_AT[1] / r.k], w: 1, face: null }, far: null } : c.acting, { k: r.k, S: f.stage.S, turn: c.turn, sit: c.sit, lift: n.m.lift, stance: n.m.stance, roll: c.activity === "think" || c.activity === "wait" });
    const edge = xIn(r, c.x, 9), wall = !!c.acting?.wall, x0 = edge + (this.aside += ((wall ? wallSpot(edge, this.body.floor) - edge : 0) - this.aside) * e(5)); this.climbed = c.activity === "climb" && (this.climbed || wall); if (f.resized) this.body.x = x0; if (toy === null) this.stepOut(f, c, !!(top || box || air || this.props.ride?.on));
    const solid = this.ctrl.solidProps(); this.props.read(f, c, solid.items, this.body, this.body.floor); const { ride } = this.props; if (ride?.on) this.body.z += (ride.z - this.body.z) * e(12);
    this.body.frame(f.dt, this.poseOf(f, c, { x0, top, box, held, air, pane, toy, stride: catStride(n.m.lift) }));
    this.rise += ((top ? top.lift : 1) - this.rise) * e(10); const up = top ? top.up : box?.y ?? 0; this.up += (up - this.up) * (up ? 1 : e(10)); this.air += (+air - this.air) * e(10); this.gait0 = c.gait; this.lookLeft = c.mode !== "walk" && c.mode !== "act" ? Math.max(0, this.lookLeft - f.dt) : c.mode === "walk" ? this.lookLeft : 0; this.fold = this.foldOf(f, c, pane !== null, e(10));
    const [x, y, z] = (this.at = this.stand(f, c, n, e)), root = this.rootAt(c, x, y, z), calmed = spell ? 1 - spell.sit : 1, still = 1 - this.body.walk, { rides } = this; rides.pose(f, c); const pose: CatPose = {
      t: f.ms / 1000, sit: Math.max(c.sit * still * (spell ? 0.85 : 1), spell?.sit ?? 0, rides.sit), nap: c.lie * calmed, loaf: Math.max(c.loaf * calmed * still, rides.loaf), reach: rides.legs, walk: this.body.walk * calmed, gait: this.body.gait, air: this.air * (1 - Math.max(rides.sit, rides.loaf)), yaw: this.body.yaw * calmed, ...this.gesture.pose(spell?.nod ?? this.body.pitch), still: this.calm,
    }, M = catPose(pose, n.m, root);
    this.nuzzle(f, c, M, e(8)); this.head = at3(M.head, [0, 19, 6]); this.mouth = at3(M.head, [0, 14, 15]);
    const mood = spell && spell.sit > 0.4 ? spell.mood : moodOf(c); if (!this.calm) this.jelly.step(f.dt, { y, air: air || this.gesture.climb > 0.05, held, walk: this.body.walk, gait: this.body.gait, mood });
    const tail = this.tailOf(f, c, n, pose, M, y, e), parts: Part[] = [...this.figureOf(n, M, tail, mood), ...this.gearOf(n, M, tail, c, !!spell)], tip = this.magic(f, c, n, M, parts, spell, e);
    if (!this.morph.busy) rides.draw(f, c, { M, root, body: n.m.body, foot: n.m.legs[8], coat: hex2rgb(coatOf(look.cat).body), gold: GOLD, shine: SHINE, tip, dir: this.body.dir }, parts);
    if (this.jelly.alive) { const W = this.jelly.frame(x, y, z); for (const p of parts) p.m = mul(W, p.m); }
    if (!this.morph.busy) { const props = this.acts.around(f, place(x, y - c.lift * r.k, z, this.fold), solid.flat), body = parts.length; if (this.gate.on) parts.push(...props); this.gate.press(f, parts, n.m.head); f.out.push(...(this.gate.on ? parts.splice(body) : props)); this.wandToy.draw(f); this.props.draw(f, c, [x, y, z], this.body.dir, at3(M.legs[c.turn < 0 ? 5 : 2], [0, 0, 0])); } this.gate.draw(f);
    this.parts = this.morph.busy || this.body.z < 14 ? [] : parts.map((p) => ({ m: p.m, d: p.mesh.data, head: !!p.head })); // 문을 지나는 몸은 못 잡는다(벽 너머로 끌려 나온다)
    const shade = this.morph.draw(f, parts); if (shade > 0.1 && c.on && !air) this.shelf.shade(f, x, y, z - 1, 12 * shade, 13 * shade); f.moving = true;
  }
  /** 문을 지날 몸의 테두리(가운데에서 옆으로, 높이): 문을 보고 걷는 자세로 잰다. 문 것은 몸 옆을 따라온다 */
  private *outline(f: Frame, n: Model, c: CatNow): Generator<[number, number]> {
    const pose = { t: 0, walk: 1, gait: 0, pitch: DUCK }, M = catPose(pose, n.m, place(0, 0, 0)), tail = tailMatrices(tailRest(pose, M.hip, n.m.tail.length, TRAIL), M.hip);
    yield* outline([...this.figureOf(n, M, tail, "basic"), ...this.gearOf(n, M, tail, c, false)].filter((p) => !p.top).map((p) => ({ d: p.mesh.data, m: p.m, head: p.mesh.data === n.m.head })), 0);
    if (c.carry) yield* outline(this.acts.around(f, place(0, 0, 0, -Math.PI / 2), { back: false, front: true }).map((p) => ({ d: p.mesh.data, m: p.m })), 0);
  }
  /** 바닥에 있는데 가구 안이면(위에 가구를 놓았다) 걸어 나온다 */
  private stepOut(f: Frame, c: CatNow, busy: boolean) {
    if (busy || c.mode !== "idle" || Number.isNaN(this.body.x)) return; const to = standable(this.body, this.body.floor); if (Math.hypot(to.x - this.body.x, to.z - this.body.z) < 2) return;
    const px = stageAt(f.room, to.x, 0)[0]; this.errand = { ...to, px, look: null, rest: 2, key: "out" }; this.ctrl.walkTo(px);
  }
  /** 창밖 구경: 보고 있는 벽 창문의 가운데. 날씨를 몰라 창문을 꺼내 놓고 볼 때는 null */
  private paneOf(f: Frame, c: CatNow): V3 | null {
    const g = c.gaze; if (c.activity !== "window" || !Array.isArray(g)) return null; const w = roomWindows(f.at, f.W, f.H).find((v) => g[0] > v.x - 2 && g[0] < v.x + v.w + 2 && g[1] > v.y - 2 && g[1] < v.y + v.h + 2);
    return w ? [worldX(f.room, w.x + w.w / 2), wallY(f.room, w.y) - paneH(f.room, w.h) / 2, 0] : null;
  }
  /** 앞에 놓은 소품을 볼 때는 고개를 이보다 깊이 안 숙인다(얼굴이 안 보인다). 나머지는 눈으로 본다 */
  private over = (g: Gaze): Gaze => (this.props.face === null ? g : { yaw: g.yaw, pitch: Math.max(g.pitch, -0.3) });
  private poseOf(f: Frame, c: CatNow, s: { x0: number; top: { x: number; z: number } | null; box: Furn | null; held: boolean; air: boolean; pane: V3 | null; toy: Thing | null; stride: number }): Pose {
    const b = this.body, cam = f.cam.yaw, riding = Rides.on(c), dg = c.gait - this.gait0, mill = s.box && c.mode === "walk" && dg > 0 && dg < 0.5 ? dg * MILL : 0, seat = s.top ?? s.box, toward = (x: number, z: number) => Math.atan2(x - b.x, z - b.z);
    const on: Pose["on"] = s.held ? "hand" : seat ? "seat" : s.air ? "air" : c.mode === "walk" ? "walk" : "floor";
    const { aim, ride, face: desk } = this.props; let face: number | null = null; const lure = this.lure(c);
    if (ride?.on) face = ride.yaw; else if (desk !== null) face = desk; else if (aim && (c.mode === "act" || c.mode === "crouch" || c.mode === "idle")) face = toward(aim.at[0], aim.at[2]);
    else if (mill && s.box) face = s.box.yaw + (Math.sign(c.turn) * Math.PI) / 2; else if (s.held) face = cam + c.turn * 0.75; else if (riding) face = cam + c.turn * (Rides.seated(c) ? 0.8 : 1);
    else if (c.activity === "climb" && (c.acting?.wall || (c.mode === "idle" && !this.climbed))) face = Math.PI; // 뒷벽을 본다
    else if (lure) face = on !== "walk" && Math.hypot(lure[0] - b.x, lure[2] - b.z) > 5 ? toward(lure[0], lure[2]) : null; else if (c.mode === "act") face = s.pane ? toward(s.pane[0], 0) : s.toy ? toward(s.toy.x, s.toy.z) : cam + c.turn * (FACING[c.activity ?? ""] ?? (seat ? 0.75 : ASIDE)); else if (on === "seat" && !s.air) face = cam + c.turn * 0.75;
    return { on, x: s.x0, seat: seat ? { x: seat.x, z: seat.z } : undefined, hand: s.held ? { z: this.pointer.handZ, k: c.hold[0], d: c.hold[1] } : undefined, face, cam, gaze: this.gazeOf(f, c, s.pane, s.toy), mill, stride: s.stride, glide: riding ? (c.fly?.home ? "home" : "here") : undefined };
  }
  /** 보는 것: 엔진이 고른 것을 입체의 자리로 옮긴다. 엔진이 두리번거릴 때는 들른 까닭(물건·창문)을 먼저 본다 */
  private gazeOf(f: Frame, c: CatNow, pane: V3 | null, toy: Thing | null): Gaze | null {
    if (this.gate.on) return { yaw: this.body.dir, pitch: DUCK }; const h = this.head, r = f.room, g = c.gaze; if (c.acting?.wall) return { yaw: this.body.dir + (Array.isArray(g) ? Math.max(-0.8, Math.min(0.8, (c.x - g[0]) / (150 * f.stage.S))) : 0), pitch: 0 }; const eye = (p: V3 | null) => (p ? gazeTo(h, p) : null); if (!g && c.expr === "sleepy") return { yaw: this.body.dir, pitch: NOD }; if (pane) return gazeTo(h, pane); if (this.props.aim && Array.isArray(g)) return gazeTo(h, this.props.aim.at); if (g === "mouse") return eye(this.pointer.eyeing(h)); const lure = g ? this.lure(c) : null; if (lure) return gazeTo(h, lure); if (g === "away") return eye(this.pointer.eyeing(h, true));
    if (g) { const u = (g[0] - c.x) * r.k, up = this.at[1] + (f.stage.floorY - c.lift - g[1]) * r.k; if (toy) return gazeTo(h, [toy.x, toy.loose ? toy.y + toy.tall / 2 : Math.min(up, toy.tall), toy.z]); return this.over(gazeTo(h, [this.at[0] + u * Math.cos(this.fold) + 11 * Math.sin(this.fold), up, this.at[2] - u * Math.sin(this.fold) + 11 * Math.cos(this.fold)])); }
    if (this.lookLeft > 0 && this.errand?.look) return gazeTo(h, this.errand.look); return { yaw: this.body.dir + c.look[0] * 0.3, pitch: -c.look[1] * 0.14 };
  }
  /** 소품 판이 선 각: 활동 소품은 카메라를 따라 돌고, 입에 문 것과 걸으며 쓰는 것은 몸이 향한 쪽을 따라간다 */
  private foldOf(f: Frame, c: CatNow, pane: boolean, k: number): number {
    if (pane) return 0; const side = c.turn < 0 ? -1 : 1, d = this.body.dir, to = c.carry || (c.activity && c.mode === "walk") ? Math.atan2(-side * Math.cos(d), side * Math.sin(d)) : f.cam.yaw; return wrap(this.fold + wrap(to - this.fold) * k);
  }
  private rootAt(c: CatNow, x: number, y: number, z: number): Mat4 { const d = this.body.dir, { rear } = this.gesture; if (rear) return place(x, y, z, d, -rear); return c.rot && !this.climbed ? mul(place(x, y + 14, z, d), mul(place(0, 0, 0, 0, c.rot * 0.8), place(0, -14, 0))) : place(x, y, z, d); }
  /** 발밑. 들렸으면 목덜미가 손에 오게 옮기고, 놓으면 그 차이가 금세 사라진다 */
  private stand(f: Frame, c: CatNow, n: Model, e: (rate: number) => number): V3 {
    const { room: r } = f, b = this.body, y0 = this.gesture.raise(c.lift * r.k * this.rise + this.up), z0 = this.gesture.depth(b.z), grip = this.ctrl.held, m = this.rootAt(c, b.x, y0, z0), nape = at3(m, [NAPE[0], NAPE[1] + n.m.lift, NAPE[2]]), to = grip ? [worldX(r, grip[0]) - nape[0], worldY(r, grip[1]) - nape[1], z0 - nape[2]] : [0, 0, 0];
    this.hang = this.hang.map((v, i) => v + (to[i] - v) * e(grip ? 18 : 9)) as V3; return [b.x + this.hang[0], Math.max(0, y0 + this.hang[1]), z0 + this.hang[2]];
  }
  /** 쓰다듬기: 머리가 손 쪽으로 기울고 눌린다. 톡 치면 몸이 출렁인다 */
  private nuzzle(f: Frame, c: CatNow, M: CatMatrices, k: number) {
    if (this.pats < 0) this.pats = c.pats; else if (c.pats !== this.pats) { this.pats = c.pats; if (!this.calm) this.jelly.poke(0.4); } this.pet += (+(c.lean && !!this.pointer.px) - this.pet) * k;
    const side = this.pointer.side(this.head), a = this.body.dir - f.cam.yaw, p = this.calm ? 0 : Math.max(-0.08, Math.min(0.16, c.press * 0.4)); if (this.pet < 0.01 && Math.abs(p) < 0.004) return;
    M.head = mul(M.head, around([0, 12, 5], place(0, 0, 0, 0, this.pet * (side * Math.sin(a) * 0.2 - 0.1), -this.pet * side * Math.cos(a) * 0.24, [1 + p * 0.5, 1 - p, 1 + p * 0.5])));
  }
  /** 꼬리로 하는 말은 바뀔 때 휙 튀지 않게 섞는다. 가구 위에서는 꼬리가 바닥에 안 걸린다 */
  private tailOf(f: Frame, c: CatNow, n: Model, pose: CatPose, M: CatMatrices, y: number, e: (rate: number) => number): Mat4[] {
    const s = this.say, sign = c.sign, want = { up: sign === "up" || sign === "quiver" || sign === "question" || sign === "angry", down: sign === "down" || (Rides.on(c) && !Rides.seated(c)), shake: sign === "quiver", wag: sign === "thump", puff: sign === "puff" || sign === "angry" }; if (this.gate.on) Object.assign(want, { up: false, down: true, shake: false, wag: false, puff: false });
    for (const k of Object.keys(want) as (keyof typeof want)[]) s[k] += (+want[k] - s[k]) * e(k === "puff" ? 12 : 7);
    const rest = tailRest(pose, M.hip, n.m.tail.length, s);
    if (y >= 1) n.chain = null; else if (!n.chain) n.chain = new Chain(rest, [0, ...n.m.tailR.map((w) => w * 0.9)]); else n.chain.step(Math.min(f.dt, 0.05), rest);
    const tail = tailMatrices(n.chain ? n.chain.p : rest, M.hip), fat = 1 + s.puff * 0.55; return s.puff > 0.01 ? tail.map((m) => mul(m, place(0, 0, 0, 0, 0, 0, [fat, fat, 1]))) : tail;
  }
  private figureOf(n: Model, M: CatMatrices, tail: Mat4[], mood: CatMood): Part[] {
    const [gx, gy] = this.body.eye, key = `${mood}|${gx}|${gy}`, eye = this.jelly.eye; let face = n.faces.get(key); if (!face) n.faces.set(key, (face = this.view.upload(catFace(n.look.cat, mood, [gx, gy]))));
    return [{ mesh: n.up.body, m: M.body }, { mesh: n.up.head, m: M.head, head: true }, { mesh: face, head: true, top: true, m: Math.abs(eye - 1) > 0.01 ? mul(M.head, around([0, 19.2, 0], place(0, 0, 0, 0, 0, 0, [1, eye, 1]))) : M.head },
      ...n.up.tail.map((mesh, i) => ({ mesh, m: tail[i] })), ...n.up.legs.map((mesh, i) => ({ mesh, m: M.legs[i] })), ...n.up.drape.map((mesh, i) => ({ mesh, m: M.drape[i] }))];
  }
  private gearOf(n: Model, M: CatMatrices, tail: Mat4[], c: CatNow, spell: boolean): Part[] {
    const { on, crown } = n, out: Part[] = []; if (on.head && !spell && !c.magic?.hat) out.push({ mesh: on.head, head: true, m: mul(M.head, place(0, crown.y - 6 * 0.308, crown.z)) }); if (on.neck) out.push({ mesh: on.neck, m: M.body });
    if (on.tail) { const i = Math.min(tail.length - 1, Math.floor(tail.length * WEAR_TAIL_AT)); for (const q of [-1, 1]) out.push({ mesh: on.tail, m: mul(tail[i], mul(place(q * (n.m.tailR[i] + 0.4), 0, -TAIL_STEP / 2, 0, -Math.PI / 2, 0), place(0, 0, 0, (q * Math.PI) / 2))) }); } // 꼬리 양옆에 하나씩: 어느 쪽에서 봐도 보이게
    if (c.phones > 0.01) { on.phones ??= this.view.upload(phonesOf(this.f!.ink, crown)); out.push({ mesh: on.phones, m: mul(M.head, place(0, 6 * (1 - c.phones), 0, 0, 0, 0, 0.85 + 0.15 * c.phones)) }); } return out;
  }
  /** 고깔모자와 지팡이: 방에서 부리는 마법(별빛은 소품 그림에 있다)과 마당으로 나갈 때의 변신. 지팡이는 걸을 때 입에 물고 부릴 때 앞발로 든다. 돌려주는 것은 그 끝의 별 자리 */
  private magic(f: Frame, c: CatNow, n: Model, M: CatMatrices, parts: Part[], spell: ReturnType<Morph["spell"]>, e: (rate: number) => number): V3 | null {
    const w = this.wand, [x, y, z] = this.at, here = place(x, y, z); w.on += ((c.magic && !spell ? 1 : 0) - w.on) * e(9); if (c.magic) { w.tilt += (-0.35 - c.magic.aim * 0.9 - w.tilt) * e(12); w.star = c.magic.star; } if (!spell && w.on <= 0.02) return null;
    const g = (n.magic ??= this.wizard(n)), [hx, hy, hz] = g.w.at;
    if (!spell) {
      const k = w.on, side = c.turn < 0 ? -1 : 1, { paw, raised } = this.rides, bite = at3(M.head, [side * 2, 13.4, 16.5]), hand = at3(M.legs[paw * 3 + 2], [0, 0, 0]), grip = bite.map((v, i) => v + (hand[i] - v) * raised) as V3;
      const m = mul(place(...grip, f.cam.yaw + side * 0.25, 0, side * w.tilt, k), place(0, 8, 0)); if (!n.on.head || c.magic?.hat) parts.push({ mesh: g.hat, m: mul(M.head, place(hx, hy + 6 * (1 - k), hz, 0, 0, 0, k)) }); parts.push({ mesh: w.star ? g.staff : g.rod, m }); return at3(m, [0, 12, 0]);
    }
    const s = spell.staff, left = 1 - Math.min(1, this.morph.spread * 3); if (spell.hat > 0) parts.push({ mesh: g.hat, m: mul(M.head, place(hx, hy + spell.drop, hz, 0, 0, 0, spell.hat)) });
    if (s.size > 0) { const m = mul(here, place(s.x, s.y, s.z, 0, 0, s.tilt, s.size)); parts.push({ mesh: g.staff, m }); if (this.morph.spread < 0.1) f.sheer.push({ mesh: g.halo, m: f.view.face(m[4] * 12 + m[12], m[5] * 12 + m[13], m[6] * 12 + m[14], 9 * s.size) }); }
    if (left > 0) for (const q of spell.sparks) f.out.push({ mesh: g.spark, m: mul(here, place(q.x, q.y, q.z, (f.ms / 1000) * 3, 0, 0, q.size * left)) });
    if (spell.flash * left > 0.02) f.sheer.push({ mesh: g.halo, m: f.view.face(x, y + 15, z + 12, 34 * spell.flash * (0.6 + 0.4 * left)) }); return null;
  }

  // ── 덩어리 ──
  private wizard(n: Model): NonNullable<Model["magic"]> { const w = wizardOf(n.look.cat, n.m.head), up = (d: MeshData) => this.view.upload(d); return { w, hat: up(w.hat), staff: up(w.staff), rod: up(w.rod), spark: up(w.spark), halo: up(glowDisc(w.glow)) }; }
  private modelOf(look: CatLook, tone: string): Model {
    const old = this.model; if (old && old.look.cat === look.cat && old.look.wear === look.wear && old.look.gear === look.gear && old.tone === tone) return old; if (old) this.free(old);
    const m = catMeshes(look.cat, look.wear), up = (d: MeshData) => this.view.upload(d), maybe = (d: MeshData | null | undefined | false) => (d ? up(d) : undefined), { gear } = look; setShapeAccent(tone);
    return (this.model = {
      look, tone, m, crown: crownOf(m.head), up: { body: up(m.body), head: up(m.head), drape: (m.drape?.rows ?? []).map(up), tail: m.tail.map(up), legs: m.legs.map(up) },
      on: { head: maybe(gear.head && standing("head", gear.head)), neck: maybe(gear.neck && aroundNeck(gear.neck)), tail: maybe(gear.tail && standing("tail", gear.tail)) }, faces: new Map(), chain: null, magic: null,
    });
  }
  private free(n: Model) { const { up, magic } = n; for (const m of [up.body, up.head, ...up.drape, ...up.tail, ...up.legs, ...n.faces.values(), ...Object.values(n.on), ...(magic ? [magic.hat, magic.staff, magic.rod, magic.spark, magic.halo] : [])]) if (m) this.view.free(m); }
}
