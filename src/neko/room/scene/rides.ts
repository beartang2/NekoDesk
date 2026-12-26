/**
 * 복셀 방의 탈것(사용자 2026-12-26 — "날기 활동들이 부자연스럽게 붙는다"): 엔진이 정한 비행(stage.cat.fly)을 입체 몸에 맞춰 세운다. 메는 것은 등과 발에, 타는 것은
 * 몸 밑에, 줄은 메는 고리에서 시작한다. 흔들림(갓·줄·망토·날갯짓)은 엔진의 셈을 그대로 쓰고, 매인 자리만 입체 몸에서 다시 잰다. 덩어리는 voxel/voxel-ride, 알갱이는 dust
 */
import type { NekoStage, RideNow } from "../../engine/neko-engine";
import type { CatMatrices, Reach } from "../../voxel/voxel-cat";
import { at3, mul, place, type Draw, type GpuMesh, type Mat4, type VoxelView } from "../../voxel/voxel-gl";
import type { MeshData } from "../../voxel/voxel-mesh";
import { boundsOf, hitBox, type Bounds } from "../../voxel/voxel-pick";
import type { Ray } from "../../voxel/voxel-place";
import { glowDisc } from "../../voxel/voxel-prop";
import { BALLOON, BOOT_SOLE, BUBBLE, CANOPY, GORES, PLANE, STAR, WING, backOf, balloonMesh, bootOf, bubbleMesh, canopyMesh, capeInk, capeWide, flameMesh, jetOf, nozzlesOf, packOf, packRings, padOf, padRing, planeMesh, ribbon, seam, starMesh, strapsOf, tint, wingMesh } from "../../voxel/voxel-ride";
import type { RGB, V3 } from "../../voxel/voxel-room";
import { stick, unitCube } from "../../voxel/voxel-toys";
import { Dust } from "./dust";
import { ease, type Frame } from "./frame";

type CatNow = NekoStage["cat"];
type XY = readonly [number, number];
/** 탄 동안의 몸: 앉기·웅크리기, 발을 뿌리에서 [앞, 위]로 뻗는 자리. near = 카메라 쪽 앞발 */
interface Seat { sit?: number; loaf?: number; front?: XY; hind?: XY; near?: XY }
const HANG: Seat = { front: [1.6, -6.2], hind: [-1.6, -6.4] };
const SEATS: Record<string, Seat> = {
  chute: HANG, balloons: HANG, wings: { front: [4.6, -3.8], hind: [-5.4, -3.2] }, jet: { front: [3.4, -5], hind: [-5.6, -3] }, boots: { front: [2.4, -4.6], hind: [-6.6, -1.6], near: [6.7, 0.8] },
  magic: { ...HANG, near: [6.4, -0.4] }, star: { sit: 1, near: [6.2, -0.6] }, bubble: { loaf: 1 }, plane: { loaf: 1 },
};
/** 땅에서 지팡이를 들 때의 앞발 */
const WAND_PAW: XY = [6, -0.6];
/** 몸에 메는 것. 그 자리에서 커지고 작아진다 */
const WORN = ["chute", "wings", "jet", "balloons", "boots"];
const SMOKE: RGB = [220, 215, 227], FIRE: RGB[] = [[255, 179, 92], [255, 216, 138]], CORD: RGB = [128, 116, 140], SOAP: RGB[] = [[255, 255, 255], [190, 226, 255], [255, 205, 232]];
/** 줄의 굵기 */
const LINE = 0.32;

const add = (a: V3, b: readonly number[], k = 1) => a.map((v, i) => v + b[i] * k) as V3;
/** 그 틀에서의 방향을 세계의 길이 1 로 */
const way = (m: Mat4, p: readonly number[]): V3 => { const d = [0, 1, 2].map((a) => m[a] * p[0] + m[4 + a] * p[1] + m[8 + a] * p[2]), l = Math.hypot(...d) || 1; return d.map((v) => v / l) as V3; };
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const jitter = (n: number) => (Math.random() - 0.5) * n;
const rgbIn = (css: string): RGB => (css.match(/[\d.]+/g) ?? ["160", "160", "160"]).slice(0, 3).map(Number) as RGB;

/** 이번 장의 몸: 부위의 틀, 몸통·발 덩어리, 털색, 별 색 */
export interface Mount { M: CatMatrices; root: Mat4; body: MeshData; foot: MeshData; coat: RGB; gold: RGB; shine: RGB; /** 지팡이 끝(안 들었으면 null) */ tip: V3 | null; /** 몸이 향한 쪽 */ dir: number }
/** 네코가 두고 간 것 */
interface Loose { kind: "balloon" | "plane"; c: RGB; p: V3; v: V3; t: number; yaw: number; size: number }

export class Rides {
  /** 지금 자세(섞은 값) */ sit = 0; loaf = 0; readonly reach: [number, number, number][] = [0, 1, 2, 3].map((i) => [i < 2 ? 3 : -3, -5, 0]);
  /** 지팡이를 쥔 앞발(0 왼쪽, 1 오른쪽)과 든 정도 */ paw = 0; raised = 0;
  private key = ""; /** 메는 것이 나온 정도 */ private worn = 0; private was: RideNow | null = null; private clock = 0; private loose: Loose[] = []; private dust: Dust;
  private meshes = new Map<string, GpuMesh>(); private ink = ""; private body: MeshData | null = null; /** 등의 높이 */ private back = 0;
  /** 누를 수 있는 것과 엔진이 아는 그 자리 */ private marks: { m: Mat4; b: Bounds; at: XY }[] = [];
  /** 지난 장에 떠 있던 자리(터질 때 조각이 나올 곳): 풍선마다 · 타고 있던 것 */ private spots: V3[] = []; private spot: V3 = [0, 0, 0];
  constructor(private view: VoxelView) { this.dust = new Dust((c) => this.cube(c)); }

  /** 타고 나는 중(접는 중은 아니다) */
  static on = (c: CatNow) => !!c.fly && !c.fly.closing && (c.mode === "air" || c.mode === "fall");
  /** 몸 밑에 깔고 앉는 것인가(꼬리를 늘어뜨리지 않는다) */
  static seated = (c: CatNow) => !!c.fly && !!(SEATS[c.fly.key]?.sit || SEATS[c.fly.key]?.loaf);

  /** 자세를 먼저 정한다(catPose 에 준다). 지팡이를 쥐는 앞발도 여기서 */
  pose(f: Frame, c: CatNow) {
    const s: Seat = (Rides.on(c) && SEATS[c.fly!.key]) || {}, wand = !!c.magic && c.mode !== "walk", near = s.near ?? (wand ? WAND_PAW : undefined), k = ease(f.dt, 9);
    if (this.raised < 0.05) this.paw = c.turn < 0 ? 1 : 0; // 카메라 쪽 앞발. 쥔 동안에는 바꿔 쥐지 않는다
    this.raised += (+wand - this.raised) * k; this.sit += ((s.sit ?? 0) - this.sit) * k; this.loaf += ((s.loaf ?? 0) - this.loaf) * k;
    this.reach.forEach((r, i) => {
      const to = (i === this.paw && near) || (i < 2 ? s.front : s.hind); r[2] += (+!!to - r[2]) * k; if (r[2] < 0.004) r[2] = 0; if (!to) return;
      if (r[2] < 0.12) [r[0], r[1]] = to; const sway = f.calm ? 0 : Math.sin(f.ms / 420 + i * 1.9) * 0.7; r[0] += (to[0] + sway - r[0]) * k; r[1] += (to[1] - r[1]) * k;
    });
  }
  get legs(): readonly Reach[] { return this.reach; }

  /** 누른 자리에 풍선·비눗방울이 있으면 엔진이 아는 그 자리(누르면 터진다) */
  hit(ray: Ray): [number, number] | null { let z = -Infinity, at: XY | null = null; for (const q of this.marks) { const d = hitBox(ray, q.m, q.b, 0.5); if (d !== null && d > z) { z = d; at = q.at; } } return at && [at[0], at[1]]; }

  /** 탈것을 그린다. 몸에 붙은 것은 parts 로(몸과 같이 출렁인다), 떠 있는 것은 장면에 바로 */
  draw(f: Frame, c: CatNow, b: Mount, parts: Draw[]) {
    const now = c.fly, on = !!now && !now.closing; if (!now && !this.was && !this.key && !this.loose.length && !this.dust.count) { this.marks = []; return; }
    this.fresh(b, f.ink); this.clock += f.dt; this.marks = []; if (!f.calm) this.changes(f, c, b);
    if (on && now.key !== this.key && WORN.includes(now.key)) { this.key = now.key; this.worn = 0; } this.worn += (+(on && now.key === this.key) - this.worn) * ease(f.dt, f.calm ? 60 : 13); if (!on && this.worn < 0.03) this.key = "";
    if (this.key) this.wear(f, b, parts, now?.key === this.key ? now : null); if (now) this.free(f, b, now); this.drift(f); this.dust.draw(f); this.was = now;
  }
  private clear() { for (const m of this.meshes.values()) this.view.free(m); this.meshes.clear(); }
  private mesh(key: string, make: () => MeshData): GpuMesh { let m = this.meshes.get(key); if (!m) this.meshes.set(key, (m = this.view.upload(make()))); return m; }
  private cube(c: RGB): GpuMesh { const k = c.map(Math.round) as RGB; return this.mesh(`cube|${k}`, () => unitCube(k)); }
  /** 몸이나 포인트 색이 바뀌면 다시 짓는다 */
  private fresh(b: Mount, ink: RGB) { const of = ink.join(); if (this.ink === of && this.body === b.body) return; this.clear(); this.ink = of; this.body = b.body; this.back = backOf(b.body); }

  // ── 몸에 메는 것 ──
  private wear(f: Frame, b: Mount, parts: Draw[], now: RideNow | null) {
    const { worn: k, back, key } = this, { ink } = f, B = b.M.body, put = (name: string, make: () => MeshData, m: Mat4) => parts.push({ mesh: this.mesh(name, make), m }), lit = !!now?.lit && !now.closing;
    const onBack = mul(B, mul(place(0, back, -8, 0, 0, 0, k), place(0, -back, 8))); // 등에 붙은 채 커진다
    if (key === "wings") return this.wings(f, b, now, parts); if (key === "boots") return this.boots(f, b, now, parts, lit);
    put("straps", () => strapsOf(b.body, ink), mul(B, mul(place(0, 9, -5, 0, 0, 0, [0.9 + 0.1 * k, 0.9 + 0.1 * k, 1]), place(0, -9, 5)))); // 털 속에서 배어 나오듯 조여진다
    if (key === "chute") put("pack", () => packOf(back, ink), onBack); else if (key === "balloons") put("pad", () => padOf(back, ink), onBack); else put("jet", () => jetOf(back, ink), onBack);
    if (key === "jet" && lit) for (const n of nozzlesOf(back)) this.fire(f, mul(onBack, place(...n)), at3(onBack, n), way(B, [0, 0, -1]));
  }
  /** 불꽃 하나와 거기서 나오는 연기 */
  private fire(f: Frame, m: Mat4, p: V3, d: V3) {
    const q = f.calm ? 0.8 : 0.78 + 0.24 * Math.sin(this.clock * 41 + p[2]); f.out.push({ mesh: this.mesh("flame", flameMesh), m: mul(m, place(0, 0, 0, 0, 0, 0, [1, 1, q])) });
    if (f.calm || !this.dust.due("fire", f.dt, 0.035)) return; const smoke = Math.random() < 0.4, speed = 22 + 14 * Math.random();
    this.dust.add({ p: add(p, d, 6), v: d.map((v) => v * speed + jitter(7)) as V3, c: smoke ? SMOKE : FIRE[+(Math.random() < 0.5)], size: smoke ? 1.7 : 1.2, life: smoke ? 0.5 : 0.25, lift: smoke ? 14 : 0 });
  }
  /** 로켓 부츠(뒷발 둘)와 망토 */
  private boots(f: Frame, b: Mount, now: RideNow | null, parts: Draw[], lit: boolean) {
    for (const i of [8, 11]) { const L = b.M.legs[i]; parts.push({ mesh: this.mesh("boot", () => bootOf(b.foot, f.ink)), m: mul(L, place(0, 0, 0, 0, 0, 0, 0.6 + 0.4 * this.worn)) }); if (lit) this.fire(f, mul(L, place(...BOOT_SOLE, 0, -Math.PI / 2, 0, 0.8)), at3(L, BOOT_SOLE), way(L, [0, -1, 0])); }
    const line = now?.cape ?? this.was?.cape; if (line) this.cape(f, b, line, parts);
  }
  /** 망토: 목덜미에 매고 뒤로 날린다. 엔진의 줄(뒤로·위로 간 거리)을 몸의 앞뒤에 옮기되, 넓은 천이 판자처럼 곧추서지 않게 마디마다 뒤로 눕힌다 */
  private cape(f: Frame, b: Mount, line: NonNullable<RideNow["cape"]>, parts: Draw[]) {
    const B = b.M.body, r = f.room.k, top = this.back + 1.4, tie = at3(B, [0, top, -2.4]), aft = way(b.root, [0, 0, -1]), spine = way(B, [0, 0, -1]), side = way(B, [1, 0, 0]), n = line.length - 1;
    const P: V3[] = [tie]; let far = 0, up = 0;
    for (let i = 1; i <= n; i++) {
      const dx = Math.abs(line[i][0]) - Math.abs(line[i - 1][0]), dy = line[i][1] - line[i - 1][1], l = Math.hypot(dx, dy), a = clamp(Math.atan2(dy, Math.max(dx, l * 0.3, 1e-6)), -0.5, 0.32); far += l * r * Math.cos(a); up += l * r * Math.sin(a);
      if (far < 13) up = Math.max(up, spine[1] * far + 0.4); P.push([tie[0] + aft[0] * far, tie[1] + up, tie[2] + aft[2] * far]); // 엉덩이를 지날 때까지는 등보다 위로: 등을 뚫지 않는다
    }
    for (let i = 0; i < n; i++) { const t = i / (n - 1), wave = f.calm ? 0 : Math.sin(this.clock * 9 - i * 0.8) * 0.16 * t, over = P[i + 1].map((v, q) => v - P[i][q]); parts.push({ mesh: this.cube(capeInk(f.ink, t)), m: ribbon(P[i], add(P[i + 1], over, 0.12), [side[0], side[1] + wave, side[2]], capeWide(t) * this.worn, 0.9) }); }
    parts.push({ mesh: this.cube(tint(f.ink, 0.5)), m: mul(B, place(0, top, -2.2, 0, 0, 0, [3.4 * this.worn, 1.8, 2])) });
  }
  /** 날개: 어깨에서 옆으로 난다. 엔진의 각은 몸 위쪽에서 등 쪽으로 잰 것이라 위로 든 만큼으로 바꾼다. 접으면 등을 따라 뒤로 눕는다 */
  private wings(f: Frame, b: Mount, now: RideNow | null, parts: Draw[]) {
    const w = now?.wings ?? this.was?.wings; if (!w) return; const o = clamp(now?.open ?? this.worn) * this.worn, size = (0.45 + 0.55 * o) * (0.72 + 0.28 * clamp(w.fit)) * 1.12;
    for (const side of [1, -1] as const) {
      const a = side > 0 ? w.near : w.far, up = clamp(1.15 - 1.15 * a[0], -0.55, 1.3) * o; let m = mul(b.M.body, mul(place(side * 3, this.back - 1.2, -4.6, side * (1.42 - 1.2 * o), 0, 0, size), place(0, 0, 0, 0, 0, side * up)));
      for (let i = 0; i < WING.length; i++) { if (i) m = mul(m, place(side * WING[i - 1], 0, 0, side * 0.1 * o, 0, -side * (a[i] - a[i - 1]) * 0.95 * o)); parts.push({ mesh: this.mesh(`wing${i}${side}`, () => wingMesh(i, side, b.coat, f.ink)), m }); }
      if (!f.calm && now && !now.closing && this.dust.due(`feather${side}`, f.dt, 0.7 + 0.5 * Math.random())) this.dust.add({ p: at3(m, [side * 3, 0, -4]), v: [jitter(9), -5, jitter(9)], c: tint(f.ink, 0.45), size: 1.5, flat: true, life: 1.5, lift: -3 });
    }
  }

  // ── 떠 있는 것 ──
  private free(f: Frame, b: Mount, now: RideNow) {
    this.spots = []; if (now.gone || now.open <= 0.02) return;
    if (now.canopy) this.canopy(f, b, now.canopy, now.open); if (now.balloons) this.balloons(f, b, now.balloons, now.open); if (now.bubble) this.bubble(f, b, now.bubble, now.open); if (now.star) this.star(f, b, now.star);
    if (now.plane) { this.spot = at3(b.root, [0, 0, 5]); f.out.push({ mesh: this.mesh("plane", () => planeMesh(f.ink)), m: mul(b.root, place(0, 0.2, 5, 0, 0, 0, ((now.plane.len * f.room.k) / PLANE) * now.open)), cast: true }); }
    if (now.key === "magic" && !now.closing) this.aura(f, b, now.open);
  }
  /** 엔진의 [오른쪽, 위](무대 px)를 카메라가 보는 판에서 p 에 더한다. z = 카메라 쪽으로 */
  private off(f: Frame, p: V3, [x, y]: XY, z = 0): V3 { const r = f.room.k, s = Math.sin(f.cam.yaw), c = Math.cos(f.cam.yaw); return [p[0] + c * x * r + s * z, p[1] + y * r, p[2] - s * x * r + c * z]; }
  private canopy(f: Frame, b: Mount, { at, r: R, th }: NonNullable<RideNow["canopy"]>, o: number) {
    const ring = packRings(this.back).map((p) => at3(b.M.body, p)), mid = add(ring[0], ring[1]).map((v) => v / 2) as V3, s = ((R * f.room.k) / CANOPY) * o, puff = f.calm ? 0 : Math.sin(this.clock * 4.3) * 0.03;
    const m = mul(place(...this.off(f, mid, at), f.cam.yaw, 0, -th), place(0, 0, 0, 0.2, 0, 0, [s * (1 + puff), s * (1 - puff), s * (1 + puff)])); f.out.push({ mesh: this.mesh("canopy", () => canopyMesh(f.ink)), m, cast: true });
    for (let i = 0; i < GORES; i++) { const p = at3(m, seam(i)), [u, v] = ring.map((q) => Math.hypot(q[0] - p[0], q[2] - p[2])); f.out.push({ mesh: this.cube(CORD), m: stick(u < v ? ring[0] : ring[1], p, LINE) }); } // 가까운 고리에 맨다
  }
  private balloons(f: Frame, b: Mount, list: NonNullable<RideNow["balloons"]>, o: number) {
    const tie = at3(b.M.body, padRing(this.back)), right: V3 = [Math.cos(f.cam.yaw), 0, -Math.sin(f.cam.yaw)];
    list.forEach((q, i) => {
      const deep = [-5.5, 6, 0.5][i % 3], n = q.line.length - 1, P = q.line.map((p, j) => this.off(f, tie, p, deep * (j / n) ** 1.3)), end = P[n], was = P[n - 1], s = ((q.r * f.room.k) / BALLOON.r) * o, w = s / Math.sqrt(q.wob); // 셋이 앞뒤로도 떨어져 뜬다
      for (let j = 1; j <= n; j++) f.out.push({ mesh: this.cube(CORD), m: stick(P[j - 1], P[j], LINE) }); this.spots[i] = [end[0], end[1] + BALLOON.up * s, end[2]]; if (q.pop) return;
      const lean = Math.atan2((end[0] - was[0]) * right[0] + (end[2] - was[2]) * right[2], end[1] - was[1]), mesh = this.balloon(rgbIn(q.col)), m = place(...end, f.cam.yaw, 0, -lean, [w, s * q.wob, w]); f.out.push({ mesh, m, cast: true }); this.marks.push({ m, b: boundsOf(mesh.data), at: q.at });
    });
  }
  private balloon(c: RGB): GpuMesh { return this.mesh(`balloon|${c.map(Math.round)}`, () => balloonMesh(c)); }
  private bubble(f: Frame, b: Mount, now: NonNullable<RideNow["bubble"]>, o: number) {
    const s = Math.max((now.r * f.room.k) / BUBBLE, 1) * o, wob = f.calm ? 0 : Math.sin(this.clock * 5) * 0.018, scale: V3 = [s * (1 + wob), s * (1 - wob), s * (1 + wob)], p = (this.spot = at3(b.root, [0, 9.5, 1])), { yaw, pitch } = f.cam;
    const film = this.mesh("film", () => bubbleMesh(f.ink).film), m = place(...p, yaw, 0, 0, scale); f.sheer.push({ mesh: film, m }, { mesh: this.mesh("rim", () => bubbleMesh(f.ink).rim), m: mul(place(...p, yaw, -pitch), place(0, 0, 0, 0, 0, this.clock * 0.5, scale)) }); this.marks.push({ m, b: boundsOf(film.data), at: now.at });
  }
  /** 별: 지팡이 끝에서 떠나 커지며 발밑으로 온다 */
  private star(f: Frame, b: Mount, { r: R, seat }: NonNullable<RideNow["star"]>) {
    if (R < 0.5) return; const under = at3(b.root, [0, -0.2, 0]), from = b.tip ?? under, p = (this.spot = from.map((v, i) => v + (under[i] - v) * seat) as V3), s = (R * f.room.k) / STAR, m = mul(b.root, place(0, 0, 0, (1 - seat) * 2.4, (1 - seat) * 1.4, 0, s)); [m[12], m[13], m[14]] = p;
    f.out.push({ mesh: this.mesh("star", () => starMesh(b.gold, b.shine)), m, cast: true }); f.sheer.push({ mesh: this.glow(b.gold), m: f.view.face(p[0], p[1] - 1, p[2], STAR * 1.35 * s) }); if (f.calm || seat < 0.9 || !this.dust.due("trail", f.dt, 0.028)) return;
    const a = Math.random() * Math.PI * 2, q = STAR * s * 0.75 * Math.random(); this.dust.add({ p: [p[0] + Math.cos(a) * q, p[1] - 2, p[2] + Math.sin(a) * q], v: [jitter(8), -3 - 5 * Math.random(), jitter(8)], c: [f.ink, tint(f.ink, 0.4), b.gold][Math.floor(Math.random() * 3)], size: 1.3 + 1.1 * Math.random(), life: 0.45 + 0.4 * Math.random(), lift: 0 });
  }
  /** 마법으로 뜬 몸을 감싸는 별빛 */
  private aura(f: Frame, b: Mount, open: number) {
    const p = at3(b.root, [0, 11, 0]), o = clamp(open), n = 8;
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 + this.clock * 1.9, y = f.calm ? 0 : Math.sin(this.clock * 2.2 + a) * 5; f.out.push({ mesh: this.cube(b.gold), m: place(p[0] + Math.cos(a) * 17, p[1] + y, p[2] + Math.sin(a) * 17, a + this.clock * 3, 0.6, 0, (i % 2 ? 1.1 : 1.7) * o) }); }
    f.sheer.push({ mesh: this.glow(b.gold), m: f.view.face(...p, 25 * o) }); if (!f.calm && this.dust.due("glitter", f.dt, 0.13)) this.dust.add({ p: [p[0] + jitter(20), p[1] - 8, p[2] + jitter(14)], v: [0, -9, 0], c: b.shine, size: 1.2, life: 0.7, lift: 0 });
  }
  private glow(c: RGB): GpuMesh { return this.mesh("glow", () => glowDisc(c)); }

  // ── 바뀌는 순간 ──
  /** 타는 순간·터지는 순간·떠나는 순간: 그 자리에서 조각이 튀거나 혼자 떠난다 */
  private changes(f: Frame, c: CatNow, b: Mount) {
    const { was, spot } = this, now = c.fly, same = !!was && !!now && was.key === now.key, r = f.room.k, lost = !same || !!now?.gone; if (now && !same && !now.closing) this.dust.burst(at3(b.M.body, [0, this.back + 2, -7]), 9, [f.ink, tint(f.ink, 0.5)], 22, 1.5); // 뿅
    if (!was || was.gone) return;
    if (was.balloons && !was.closing) was.balloons.forEach((q, i) => {
      const p = this.spots[i], next = same ? now?.balloons?.[i] : null, col = rgbIn(q.col); if (q.pop || !p) return; if (!same || next?.pop) return this.dust.burst(p, 14, [col, tint(col, 0.45)], 46, 2.1);
      if (now?.gone) this.loose.push({ kind: "balloon", c: col, p: [p[0], p[1] - BALLOON.up, p[2]], v: [0, 9, 0], t: i * 0.4, yaw: f.cam.yaw, size: (q.r * r) / BALLOON.r });
    });
    if (was.bubble && lost) this.dust.burst(spot, 18, SOAP, 34, 1.3, BUBBLE * 0.85);
    if (was.star && lost && was.star.r * r > STAR * 0.4) this.dust.burst(spot, 22, [b.gold, f.ink, b.shine, tint(f.ink, 0.35)], 40, 2.4, STAR * 0.6);
    if (was.plane && same && lost) this.loose.push({ kind: "plane", c: f.ink, p: spot, v: [Math.sin(b.dir) * 52, 9, Math.cos(b.dir) * 52], t: 0, yaw: b.dir, size: ((was.plane.len * r) / PLANE) * Math.min(1, was.open) });
  }
  /** 두고 간 것: 풍선은 방 위로 떠오르고, 비행기는 혼자 날아가며 멀어진다 */
  private drift(f: Frame) {
    const top = f.room.h + 26; this.loose = this.loose.filter((q) => { q.t += f.dt; q.p = add(q.p, q.v, f.dt); return q.kind === "balloon" ? this.rise(f, q, top) : this.fly(f, q); }); if (this.loose.length) f.moving = true;
  }
  private rise(f: Frame, q: Loose, top: number): boolean {
    q.v[1] = Math.min(42, q.v[1] + 16 * f.dt); const sway = Math.sin(q.t * 1.7) * 0.14, left = clamp((top - q.p[1]) / 14); if (left <= 0) return false; q.p[0] += sway * 14 * f.dt; f.out.push({ mesh: this.balloon(q.c), m: place(...q.p, q.yaw, 0, -sway, q.size * left), cast: true });
    let a = q.p; for (let i = 1; i <= 4; i++) { const e: V3 = [q.p[0] - Math.sin(q.t * 1.7 - i * 0.6) * i * 0.7, q.p[1] - i * 4 * left, q.p[2]]; f.out.push({ mesh: this.cube(CORD), m: stick(a, e, LINE) }); a = e; } return true;
  }
  private fly(f: Frame, q: Loose): boolean {
    const k = clamp(1.6 - q.t) ** 0.8, bank = Math.sin(q.t * 3) * 0.35; if (k <= 0.02) return false; q.v[1] += 16 * f.dt; q.yaw += bank * 0.6 * f.dt;
    f.out.push({ mesh: this.mesh("plane", () => planeMesh(q.c)), m: place(...q.p, q.yaw, -0.14 - q.t * 0.12, bank, q.size * k), cast: true }); return true;
  }
}
