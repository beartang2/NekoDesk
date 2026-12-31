/**
 * 활동 소품을 방 안에 입체로 놓는다(사용자 2026-12-26). 엔진이 적어 준 것(NekoController.solidProps — 무대 px)을 세계로 옮긴다.
 *  - 제자리에서 하는 활동(밥·노트북·달력·이젤·상자…): 네코가 바라볼 쪽(face)을 정하고 그 앞에 놓는다. 한번 놓은 것은 네코가 가도 그 자리에 있다가 들어간다
 *  - 돌아다니는 놀잇감(공·쥐·나비·청소기): 가로는 엔진, 앞뒤는 play. 네코는 aim 을 보고 그리로 간다
 *  - 떠오르는 것(음표·하트·반짝이·방울): 태어난 자리에서 앞뒤로도 퍼진다
 */
import type { NekoStage, PropFx, SolidProp } from "../../engine/neko-engine";
import { standable, type Floor, type Spot } from "../../voxel/voxel-body";
import { CALENDAR, CODE, KIBBLES, LAPTOP, NEWS, U, WOOD, blanketMesh, bowlMesh, calendarMesh, canvasMesh, cartonMesh, codeLine, dayAt, flapPlate, kibbleMesh, laptopBase, laptopLid, newsPage, pawMark, standMesh } from "../../voxel/voxel-desk";
import { at3, mul, place, type GpuMesh, type Mat4, type VoxelView } from "../../voxel/voxel-gl";
import { MeshBuilder, type MeshData } from "../../voxel/voxel-mesh";
import { LINT, ROBOT, SCRAP_R, YARN_R, bugMesh, dropMesh, featherMesh, heartMesh, keyMesh, loopMesh, mouseMesh, noteMesh, robotMesh, scrapMesh, shardMesh, sheetMesh, twinkleMesh, wingPair, yarnMesh } from "../../voxel/voxel-playthings";
import { BUBBLE, STAR, bubbleMesh, starMesh, tint } from "../../voxel/voxel-ride";
import type { Ray } from "../../voxel/voxel-place";
import type { RGB, V3 } from "../../voxel/voxel-room";
import { stick, unitCube } from "../../voxel/voxel-toys";
import { GOLD, SHINE } from "../../voxel/voxel-wizard";
import { cssRgb, worldX, worldY, type Frame } from "./frame";
import { Drift, Flutter, Roller, Scurry, Sweep } from "./play";

type CatNow = NekoStage["cat"];
type Of<K extends SolidProp["kind"]> = Extract<SolidProp, { kind: K }>;
/** 제자리 소품이 놓인 틀. x0 = 놓을 때의 무대 x(천둥에 떠는 상자처럼 조금 움직이면 따라간다) */
interface Desk { at: V3; yaw: number; cam: number; side: number; x0: number }
/** 떠오르는 것이 태어난 자리와 그때 앞쪽 */
interface Born { at: V3; fx: number; fz: number; x0: number; y0: number; drift: Drift }
/** 네코가 소품 앞에 앉는 각(카메라에서). 자리가 안 나면 다음 것 */
const ANGLES = [1.15, 1.5, 0.75, 1.85, 0.35];
/** 달력·신문·이젤의 앞면이 카메라에서 돌아선 각: 네코도 보고 사용자도 본다 */
const PANEL = 0.9;
/** 입체 네코는 머리가 앞으로 더 나와 있어, 2D 의 거리보다 이만큼 더 앞에 놓아야 주둥이가 안 박힌다 */
const AHEAD: Partial<Record<SolidProp["kind"], number>> = { laptop: 3, news: 4, calendar: 3.5, easel: 3.5 };
const DESK = new Set<SolidProp["kind"]>(["bowl", "laptop", "news", "calendar", "easel", "blanket", "box"]);
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export class Props {
  /** 제자리 활동에서 몸이 향할 쪽 */ face: number | null = null; /** 보고 쫓을 놀잇감 */ aim: { at: V3; /** 그것을 하러 설 앞뒤 자리 */ stand: number } | null = null; /** 타고 있는 청소기 */ ride: { z: number; yaw: number; on: boolean } | null = null;
  private items: SolidProp[] = []; private act: string | null = null; private meshes = new Map<string, GpuMesh>(); private tone = "";
  /** 방금 그린 비눗방울 */ private films: { id: object; at: V3; r: number }[] = [];
  private desks = new WeakMap<object, Desk>(); private born = new WeakMap<object, Born>(); private moving = new WeakMap<object, Roller | Scurry | Flutter | Sweep>(); private thread = new WeakMap<object, V3[]>(); private painting: { mesh: GpuMesh; at: number } | null = null; private easel: { desk: Desk; it: Of<"easel"> } | null = null;
  constructor(private view: VoxelView, private calm: boolean) {}
  private mesh(key: string, make: () => MeshData): GpuMesh { let m = this.meshes.get(key); if (!m) this.meshes.set(key, (m = this.view.upload(make()))); return m; }
  private cube = (c: readonly [number, number, number]) => this.mesh(`cube|${c.join()}`, () => unitCube(c));

  /** 이번 장의 소품을 받아 앞뒤를 한 스텝 셈한다. 몸의 자세를 정하기 전에 부른다 */
  read(f: Frame, c: CatNow, items: SolidProp[], cat: Spot, floor: Floor) {
    if (this.tone !== f.tone) { for (const m of this.meshes.values()) this.view.free(m); this.meshes.clear(); this.tone = f.tone; }
    this.items = items; this.aim = null; this.ride = null; if (f.resized) this.desks = new WeakMap(); if (c.mode !== "act" || this.act !== c.activity) { this.face = null; this.act = c.mode === "act" ? c.activity : null; }
    const side = c.turn < 0 ? -1 : 1, r = f.room; if (Number.isNaN(cat.x)) return;
    for (const it of items) {
      if (DESK.has(it.kind) && "id" in it && !this.desks.has(it.id)) {
        const more = AHEAD[it.kind] ?? 0, far = Math.abs(it.x - c.x) * r.k + more; if (this.face === null || c.mode !== "act") this.face = f.cam.yaw + side * this.angle(f, cat, floor, side, far, it.kind);
        const a = this.face, s = (it.x - c.x) * r.k * side + more; this.desks.set(it.id, { at: [cat.x + Math.sin(a) * s, 0, cat.z + Math.cos(a) * s], yaw: a, cam: f.cam.yaw, side, x0: it.x }); if (c.mode !== "act") this.face = null;
      }
      this.play(f, it, cat, floor, side, c);
    }
  }
  /** 소품이 바닥 안에, 가구와 안 겹치게 놓이는 각 */
  private angle(f: Frame, cat: Spot, floor: Floor, side: number, far: number, kind: SolidProp["kind"]): number {
    const list = kind === "laptop" ? [1.5, ...ANGLES] : ANGLES, ok = (a: number) => { const p = { x: cat.x + Math.sin(f.cam.yaw + side * a) * far, z: cat.z + Math.cos(f.cam.yaw + side * a) * far }, q = standable(p, { ...floor, half: floor.half + 5, front: floor.front + 3 }); return Math.hypot(p.x - q.x, p.z - q.z) < 0.5; }; return list.find(ok) ?? list[0];
  }
  private play(f: Frame, it: SolidProp, cat: Spot, floor: Floor, side: number, c: CatNow) {
    const k = f.room.k, x = worldX(f.room, it.x), dt = Math.min(f.dt, 0.05), have = <T extends Roller | Scurry | Flutter | Sweep>(id: object, make: () => T): T => { let m = this.moving.get(id) as T | undefined; if (!m) this.moving.set(id, (m = make())); return m; };
    const born = () => clamp(cat.z + (Math.random() * 2 - 1) * 14, floor.back + 4, floor.front - 4), aim = (z: number, y: number, stand: number) => { this.aim = { at: [x, y, z], stand }; };
    if (it.kind === "yarn" || (it.kind === "scrap" && it.st !== "held")) { const b = have(it.id, () => new Roller(it.kind === "yarn" ? born() : this.boxZ() ?? cat.z, it.kind === "yarn" ? YARN_R : SCRAP_R)); b.step(dt, x, it.vx * k, cat, floor); if (it.kind === "yarn" || it.st === "floor") aim(b.z, b.r, b.stand(floor)); }
    else if (it.kind === "mouse") { const m = have(it.id, () => new Scurry(this.boxZ() ?? cat.z)); if (it.st !== "held") m.step(dt, x, it.vx * k, cat, floor); else m.z += (cat.z - m.z) * Math.min(1, dt * 6); if (it.st !== "fly") aim(m.z, 3, m.z); }
    else if (it.kind === "butterfly") { const b = have(it.id, () => new Flutter(born())); b.step(dt, { goal: it.id.tx, near: Math.abs(it.id.tx - c.x) < 120 * f.stage.S, vx: it.id.vx * k, hurry: it.id.boost > 0 }, cat, floor); if (c.activity === "butterfly") aim(b.z, worldY(f.room, it.y), b.z); }
    else if (it.kind === "vacuum") { const v = have(it.id, () => new Sweep(clamp(cat.z, floor.back + ROBOT.r - 6, Math.max(floor.back + ROBOT.r - 6, floor.front - ROBOT.r + 8)), side, ROBOT.r)); v.step(dt, x, { vx: it.stage === "ride" ? it.vx * k : 0, dir: it.dir, spin: it.spin }, floor); const on = it.stage === "ride" || it.stage === "hop"; if (c.activity === "vacuum") this.ride = { z: v.z, yaw: v.yaw + Sweep.whirl(it.spin), on }; }
  }
  private boxZ(): number | null { const b = this.items.find((i) => i.kind === "box") as Of<"box"> | undefined, d = b && this.desks.get(b.id); return d ? d.at[2] : null; }

  /** 시선이 닿은 비눗방울 가운데 가장 앞. beyond 보다 뒤에 있으면 가려진 것이다. 둘레를 조금 더 본다 */
  bubbleAt(ray: Ray, beyond: number): object | null { return this.films.filter(({ at: [x, y, z], r }) => z + r > beyond && Math.hypot(ray.x(z) - x, ray.y(z) - y) < r + 5 * U).sort((a, b) => b.at[2] - a.at[2])[0]?.id ?? null; }

  // ── 그리기 ──
  /** foot = 네코의 발밑, dir = 몸이 향한 쪽, paw = 소품을 쥔 앞발 */
  draw(f: Frame, c: CatNow, foot: V3, dir: number, paw: V3) {
    this.easel = null; this.films = []; if (this.items.length) f.moving = true;
    const h = (py: number) => foot[1] + (f.stage.floorY - c.lift - py) * f.room.k, side = c.turn < 0 ? -1 : 1;
    for (const it of this.items) {
      const k = Math.min(1.15, it.k); if (k < 0.02) continue;
      if (DESK.has(it.kind) && "id" in it) { const d = this.desks.get(it.id); if (d) this.desk(f, it, d, k, foot[1]); }
      else if (it.kind === "brush") this.brush(f, it, k, paw);
      else if (it.kind === "loop") this.loop(f, k, paw, dir);
      else if (it.kind === "star") { const at: V3 = [foot[0] + Math.sin(dir) * (it.x - c.x) * f.room.k * side, h(it.y), foot[2] + Math.cos(dir) * (it.x - c.x) * f.room.k * side]; f.out.push({ mesh: this.mesh("star", () => starMesh(GOLD, SHINE)), m: mul(place(...at, f.cam.yaw + (this.calm ? 0 : Math.sin(f.ms / 700 + it.x) * 0.6), 0, it.rot, (k * it.r * f.room.k * 1.25) / STAR), place(0, 0, 0, 0, Math.PI / 2)), cast: true }); }
      else if (it.kind === "fx") this.rise(f, it.id, this.bornAt(f, c, it, foot, dir, side, h), h(it.y));
      else if (it.kind === "bubble") this.bubble(f, c, it, this.bornAt(f, c, it, foot, dir, side, h), h(it.y));
      else this.toy(f, it as Of<"yarn" | "scrap" | "mouse" | "butterfly" | "vacuum">, k, foot, dir);
    }
  }
  private desk(f: Frame, it: SolidProp, d: Desk, k: number, y: number) {
    const s = (it.x - d.x0) * f.room.k * d.side, x = d.at[0] + Math.sin(d.yaw) * s, z = d.at[2] + Math.cos(d.yaw) * s, put = (mesh: GpuMesh, m: Mat4, cast = true) => f.out.push({ mesh, m, cast }), base = (yaw: number, up = 0) => mul(place(x, y, z, yaw, 0, 0, k), place(0, up, 0)), panel = d.cam - d.side * PANEL, A = f.ink;
    if (it.kind === "bowl") { const m = mul(place(x, y, z, d.yaw, 0, 0, k), place(0, 0, 0, 0, it.rot * d.side)); put(this.mesh("bowl", () => bowlMesh(A)), m); for (const p of KIBBLES.slice(0, it.left)) put(this.mesh("kibble", kibbleMesh), mul(m, place(p[0], p[1], p[2], p[0] * 2)), false); }
    else if (it.kind === "laptop") {
      const m = base(d.yaw + d.side * 0.5), lid = mul(m, place(0, LAPTOP.base * 0.7, LAPTOP.hinge - 0.6, 0, 0.3)); put(this.mesh("lap", () => laptopBase(A)), m); put(this.mesh("lid", () => laptopLid(A)), lid);
      it.lines.forEach((ln, i) => { const q = codeLine(i, ln); if (q.len > 0.05) put(this.mesh(`code${ln.c}`, () => unitCube(CODE[ln.c])), mul(lid, place(q.x - q.len / 2, q.y, -0.08, 0, 0, 0, [q.len, 0.62, 0.3])), false); }); const last = it.lines[it.lines.length - 1], q = codeLine(it.lines.length - 1, last);
      if (it.blink) put(this.cube([232, 230, 239]), mul(lid, place(q.x - q.len - 0.5, q.y, -0.08, 0, 0, 0, [0.45, 0.85, 0.3])), false); it.press.forEach((p, i) => put(this.cube(tint(A, 0.94)), mul(m, place((i ? 1 : -1) * 2.9, LAPTOP.base + 0.16 - p * 0.22, -2.2 - i * 1.1, 0, 0, 0, [1.5, 0.36, 1.2])), false));
    } else if (it.kind === "news") {
      const m = base(panel), page = (n: number, yaw: number) => put(this.mesh(`news${n % 6}`, () => newsPage(n % 6)), mul(m, place(0, NEWS.y, 0, yaw))), open = 0.32, near = d.side > 0 ? -(Math.PI - open) : -open, far = d.side > 0 ? -open : -(Math.PI - open); put(this.mesh("newsstand", () => standMesh(NEWS.y + NEWS.h * 0.7)), mul(m, place(0, 0, -0.9)));
      page(it.page * 2 + 1, far); page(it.flip >= 0 ? it.page * 2 + 2 : it.page * 2, near); if (it.flip >= 0) { const u = it.flip * it.flip * (3 - 2 * it.flip); page(it.page * 2, near + (far - near) * u); }
    } else if (it.kind === "calendar") {
      const m = mul(base(panel), place(0, 0, 0, 0, 0, 0, it.sc)); put(this.mesh("cal", () => calendarMesh(A)), m); put(this.mesh("calstand", () => standMesh(CALENDAR.y + CALENDAR.h * 0.7)), mul(m, place(0, 0, -1.5)));
      for (const q of it.marks) if (q.k > 0.02) put(this.mesh("pawmark", pawMark), mul(m, place(...dayAt(q.col, q.row, d.side), 0, 0, 0, q.k)), false);
    } else if (it.kind === "easel") {
      this.easel = { desk: d, it }; const kk = f.room.k, w = it.w * kk, hh = it.h * kk, cy = worldY(f.room, it.y) - worldY(f.room, f.stage.floorY), m = base(panel), top = cy + hh / 2 + 2, tilt = mul(m, this.lean(cy)), leg = (a: V3, b: V3) => put(this.cube(WOOD), mul(m, stick(a, b, 0.95)));
      put(this.mesh(`canvas${Math.round(w * 4)}`, () => canvasMesh(w, hh, A)), tilt); this.paint(f, it, w, hh, d.side); if (this.painting) put(this.painting.mesh, mul(tilt, place(0, 0, 0.06)), false);
      leg([-w * 0.12, top, -1.7], [-w * 0.44, 0, 1.2]); leg([w * 0.12, top, -1.7], [w * 0.44, 0, 1.2]); leg([0, top, -1.9], [0, 0, -7]); put(this.cube(WOOD), mul(tilt, place(0, -hh / 2 - 1, 0.6, 0, 0, 0, [w + 2.4, 0.9, 2.2])));
    } else if (it.kind === "blanket") { const on = it.dents.map((v) => v > 0.5); put(this.mesh(`blanket${on.map(Number).join("")}`, () => blanketMesh(A, on)), base(d.yaw)); }
    else if (it.kind === "box") {
      const D = it.w * f.room.k, H = it.h * f.room.k, W = clamp(D * 0.72, 15, 25), m = base(d.yaw), id = `${Math.round(W)}|${Math.round(H)}|${Math.round(D)}`, flap = (w: number, px: number, pz: number, yaw: number, a: number) => put(this.mesh(`flap${Math.round(w)}`, () => flapPlate(w, A)), mul(m, place(px, H - 0.3, pz, yaw, a)));
      put(this.mesh(`box${id}`, () => cartonMesh(W, H, D, A)), m); flap(W, 0, D / 2, 0, 0.5); flap(W, 0, -D / 2, Math.PI, 1 + 1.9 * it.press); flap(D, W / 2, 0, Math.PI / 2, 1.15); flap(D, -W / 2, 0, -Math.PI / 2, 1.15);
    }
  }
  /** 이젤의 캔버스는 위가 조금 뒤로 기운다 */
  private lean = (cy: number): Mat4 => place(0, cy, 0, 0, -0.12);
  /** 그리는 중인 그림을 캔버스에 옮긴다(1초 12번, 종이를 갈아 끼우는 동안은 매번) */
  private paint(f: Frame, it: Of<"easel">, w: number, h: number, side: number) {
    if (this.painting && !it.slide && f.ms - this.painting.at < 80) return; const cv = document.createElement("canvas"), g = cv.getContext("2d"); if (!g) return; cv.width = Math.round(it.paint.width / 0.84); cv.height = Math.round(it.paint.height / 0.84);
    const slide = it.slide * side, step = cv.width * 1.06, x = slide * step, sheet = (at: number) => g.fillRect(at, 0, cv.width, cv.height); if (slide) { g.fillStyle = `rgb(${tint(f.ink, 0.4).join()})`; sheet(0); }
    g.fillStyle = "#fffdf7"; sheet(x); if (slide) sheet(x - Math.sign(slide) * step); g.drawImage(it.paint, x + cv.width * 0.08, cv.height * 0.08);
    const a = w / 2 - 0.4, b = h / 2 - 0.4, mesh = this.view.upload(new MeshBuilder().picture([[-a, -b, 0], [a, -b, 0], [a, b, 0], [-a, b, 0]], cv)); if (this.painting) this.view.free(this.painting.mesh); this.painting = { mesh, at: f.ms };
  }
  /** 붓: 끝은 캔버스의 그 점에, 자루는 쥔 앞발에 */
  private brush(f: Frame, it: Of<"brush">, k: number, paw: V3) {
    const e = this.easel; if (!e) return; const { desk: d, it: r } = e, kk = f.room.k, cy = worldY(f.room, r.y) - worldY(f.room, f.stage.floorY), m = mul(place(d.at[0], d.at[1], d.at[2], d.cam - d.side * PANEL), this.lean(cy)), tip = at3(m, [(it.x - r.x) * kk * d.side, (r.y - it.y) * kk, 0.3]);
    const v = paw.map((q, i) => q - tip[i]), L = Math.hypot(...v) || 1, on = (t: number) => tip.map((q, i) => q + (v[i] / L) * t) as V3; f.out.push({ mesh: this.cube(cssRgb(it.col)), m: stick(tip, on(1.6), 1.05 * k) }, { mesh: this.cube([184, 180, 189]), m: stick(on(1.6), on(2.5), 0.85 * k) }, { mesh: this.cube(tint(f.ink, 0)), m: stick(on(2.5), on(L + 1.6), 0.7 * k), cast: true });
  }
  private loop(f: Frame, k: number, paw: V3, dir: number) {
    const at: V3 = [paw[0] + Math.sin(dir) * 1.6, paw[1] + 5.4, paw[2] + Math.cos(dir) * 1.6]; f.out.push({ mesh: this.cube(tint(f.ink, -0.06)), m: stick([paw[0], paw[1] - 1, paw[2]], [at[0], at[1] - 2.4 * k, at[2]], 0.62 * k), cast: true }, { mesh: this.mesh("loop", () => loopMesh(f.ink)), m: place(...at, dir + 0.5, 0, 0, 1.25 * k), cast: true });
  }
  private toy(f: Frame, it: Of<"yarn" | "scrap" | "mouse" | "butterfly" | "vacuum">, k: number, foot: V3, dir: number) {
    const m = this.moving.get(it.id), x = worldX(f.room, it.x), y = Math.max(0, it.kind === "vacuum" ? 0 : worldY(f.room, it.y)), A = f.ink; if (!m) return; if (it.kind === "scrap" && it.st === "held") { this.held(f, foot, dir, k); return; }
    if (it.kind === "yarn" || it.kind === "scrap") { const b = m as Roller; if (it.kind === "yarn") this.unwind(f, it.id, x, b.z, k); f.out.push({ mesh: this.mesh(it.kind, () => (it.kind === "yarn" ? yarnMesh(A) : scrapMesh(A))), m: mul(place(x, Math.max(y, b.r * k), b.z, 0, 0, 0, k), b.turn), cast: true }); }
    else if (it.kind === "mouse") {
      const s = m as Scurry, at: V3 = it.st === "held" ? [foot[0] + Math.sin(dir) * 7.4, 0, foot[2] + Math.cos(dir) * 7.4] : [x, Math.max(0, worldY(f.room, it.y + it.r)), s.z], body = place(...at, s.yaw, 0, 0, k); f.out.push({ mesh: this.mesh("mouse", () => mouseMesh(A)), m: body, cast: true }, { mesh: this.mesh("key", () => keyMesh(A)), m: mul(body, place(0, 3.4, -0.8, it.key)), cast: true });
      let a = at3(body, [0, 1, -3.8]); for (let i = 1; i <= 4; i++) { const b = at3(body, [Math.sin(it.key * 2 - i * 0.9) * 0.45 * i, 1 + Math.sin(i * 1.1) * 0.5, -3.8 - i * 1.5]); f.out.push({ mesh: this.cube(tint(A, -0.1)), m: stick(a, b, 0.42 * k) }); a = b; }
    } else if (it.kind === "butterfly") {
      const b = m as Flutter, s = k * Math.min(1, it.alpha), flap = it.id.flap * (this.calm ? 0.35 : 1), up = 0.35 + 0.8 * Math.sin(flap), body = place(x, y + Math.cos(flap) * 0.5, b.z, b.yaw, -0.2, 0, s); if (s < 0.03) return; f.out.push({ mesh: this.mesh("bug", bugMesh), m: body, cast: true });
      for (const q of [-1, 1] as const) f.out.push({ mesh: this.mesh(`wing${q}${it.id.c1}`, () => wingPair(q, cssRgb(it.id.c1), cssRgb(it.id.c2))), m: mul(body, place(q * 0.4, 0.3, 0, 0, 0, q * up)), cast: true });
    } else if (it.kind === "vacuum") {
      const v = m as Sweep, body = place(x, 0, v.z, v.yaw + Sweep.whirl(it.spin), 0, 0, k); f.out.push({ mesh: this.mesh("robot", () => robotMesh(A)), m: body, cast: true }); // 앞쪽 양옆의 솔이 돈다
      for (const q of [-1, 1]) for (let i = 0; i < 3; i++) { const a = (this.calm ? 0 : (f.ms / 130) * q) + (i * Math.PI * 2) / 3, o: V3 = [q * ROBOT.r * 0.62, 0.55, ROBOT.r * 0.7]; f.out.push({ mesh: this.cube(tint(A, 0.1)), m: stick(at3(body, o), at3(body, [o[0] + Math.cos(a) * 3.6, 0.4, o[2] + Math.sin(a) * 3.6]), 0.5 * k) }); }
      it.dust.forEach((p, i) => { const go = (p.x - it.x) * it.dir * f.room.k, s = (1 - p.t / 0.7) * 1.4; if (s > 0.05) f.out.push({ mesh: this.mesh("lint", () => dropMesh(LINT)), m: mul(place(x, 0, v.z, v.yaw), place(Math.sin(i * 2.4 + p.r * 9) * 9 * Math.min(1, p.t < 0.35 ? 1 : (0.7 - p.t) / 0.35), 0.6, go, i, 0, 0, s * 0.6)) }); });
    }
  }
  /** 앞발 밑에 눌린 종이 공 */
  private held(f: Frame, foot: V3, dir: number, k: number) { f.out.push({ mesh: this.mesh("scrap", () => scrapMesh(f.ink)), m: place(foot[0] + Math.sin(dir) * 7.4, SCRAP_R * k, foot[2] + Math.cos(dir) * 7.4, 0, 0, 0, k), cast: true }); }
  /** 풀린 실: 공이 지나온 길을 따라 바닥에 남고, 오래된 데부터 감긴다 */
  private unwind(f: Frame, id: object, x: number, z: number, k: number) {
    let p = this.thread.get(id); if (!p) this.thread.set(id, (p = Array.from({ length: 8 }, (_, i): V3 => [x - (i + 1) * 1.5, 0.35, z + Math.sin(i * 1.3) * 1.1]))); if (Math.hypot(p[0][0] - x, p[0][2] - z) > 2.2) { p.unshift([x + Math.sin(f.ms / 170) * 0.7, 0.35, z + Math.cos(f.ms / 170) * 0.7]); if (p.length > 11) p.pop(); }
    let a: V3 = [x, 0.5, z]; const c = tint(f.ink, 0.08); for (const b of p) { f.out.push({ mesh: this.cube(c), m: stick(a, b, 0.5 * k) }); a = b; }
  }
  // ── 떠오르는 것 ──
  private bornAt(f: Frame, c: CatNow, it: Of<"fx" | "bubble">, foot: V3, dir: number, side: number, h: (py: number) => number): Born {
    const had = this.born.get(it.id); if (had) return had; const k = f.room.k, aim = this.aim && Math.abs(worldX(f.room, it.x) - this.aim.at[0]) < 14 ? this.aim.at : null, a = this.face ?? dir, s = (it.x - c.x) * k * side, e = it.kind === "fx" ? it.id : null, v = e ? Math.hypot(e.vx, e.vy) * k : 9;
    const drift = !e ? new Drift(4.5, 0, false) : new Drift(e.kind === "note" || e.kind === "heart" ? 3 : v, e.kind === "note" || e.kind === "heart" ? 6 : e.kind === "twinkle" ? 7 : 1.5, e.kind === "puff" || e.kind === "shard"), b: Born = { at: aim ? [worldX(f.room, it.x), h(it.y), aim[2]] : [foot[0] + Math.sin(a) * s, h(it.y), foot[2] + Math.cos(a) * s], fx: aim ? 1 : Math.sin(a) * side, fz: aim ? 0 : Math.cos(a) * side, x0: it.x, y0: it.y, drift }; this.born.set(it.id, b); return b;
  }
  private flown(f: Frame, b: Born, x: number, y: number, off: number, r: number): V3 { const s = (x - b.x0) * f.room.k; return [clamp(b.at[0] + b.fx * s - b.fz * off, r - f.room.w / 2, f.room.w / 2 - r), Math.max(r * 0.6, y), clamp(b.at[2] + b.fz * s + b.fx * off, r + 0.5, f.room.d + 6)]; }
  private bubble(f: Frame, c: CatNow, it: Of<"bubble">, b: Born, y: number) {
    const r = it.r * f.room.k, k = r / BUBBLE; if (k < 0.02) return; const out = clamp((Math.abs(it.x - c.x) / f.stage.S - 48) / 40, 0, 1) * (it.near ? 0 : 1), at = this.flown(f, b, it.x, y, b.drift.at(it.t) * out, r), wob = this.calm ? 0 : Math.sin(it.t * 5 + b.at[0]) * 0.05, m = place(...at, it.t * 0.7 + b.at[2], 0, 0, [k * (1 + wob), k * (1 - wob), k * (1 + wob)]);
    this.films.push({ id: it.id, at, r }); f.sheer.push({ mesh: this.mesh("film", () => bubbleMesh(f.ink).film), m }, { mesh: this.mesh("rim", () => bubbleMesh(f.ink).rim), m: mul(place(...at, f.cam.yaw, -f.cam.pitch), place(0, 0, 0, 0, 0, this.calm ? 0 : it.t * 0.5, k)) });
  }
  private rise(f: Frame, e: PropFx, b: Born, y: number) {
    const u = clamp(e.t / e.life, 0, 1), S = U * (e.r ?? 1), c = cssRgb(e.col), off = b.drift.at(e.t), put = (mesh: GpuMesh, r: number, m: (at: V3) => Mat4) => f.out.push({ mesh, m: m(this.flown(f, b, e.x, y, off, r)) }), cam = f.cam.yaw;
    if (e.kind === "note") put(this.mesh(`note${+!!e.two}`, () => noteMesh(f.ink, !!e.two)), 2, (p) => place(...p, cam + Math.sin(e.t * 2 + (e.ph ?? 0)) * 0.7, 0, Math.sin(e.t * 2 + (e.ph ?? 0)) * 0.15, 1.15 * Math.sin(Math.max(0.03, Math.min(0.97, u)) * Math.PI) ** 0.5));
    else if (e.kind === "heart") put(this.mesh(`heart${e.col}`, () => heartMesh(c)), 2, (p) => place(...p, cam + Math.sin(e.t * 3) * 0.6, 0, 0, S * 0.95 * (0.7 + 0.3 * Math.min(1, u * 4)) * Math.min(1, (1 - u) * 2.2)));
    else if (e.kind === "twinkle") put(this.mesh(`twinkle${e.col}`, () => twinkleMesh(c)), 1, (p) => place(...p, cam + e.t * 2, 0, 0.3, S * 1.5 * Math.sin(u * Math.PI)));
    else if (e.kind === "paper") put(this.mesh("sheet", sheetMesh), 1, (p) => (e.flat ? place(p[0], 0.25, p[2], b.at[0], -Math.PI / 2, 0, Math.min(1, (1 - u) * 3)) : place(...p, e.t * 4 + b.at[2], e.rot ?? 0, Math.sin(e.t * 6) * 0.5, Math.min(1, (1 - u) * 3))));
    else if (e.kind === "feather") put(this.mesh(`feather${e.col}`, () => featherMesh(c)), 1, (p) => place(...p, e.t * 1.6 + b.at[2], Math.sin(e.t * 4) * 0.6, e.rot ?? 0, U * (e.len ?? 6) * Math.min(1, (1 - u) * 2.5, e.t * 8)));
    else if (e.kind === "shard") put(this.mesh(`shard${e.col}`, () => shardMesh(c)), 1, (p) => place(...p, e.t * 7 + b.at[2], e.rot ?? 0, e.t * 5, S * Math.min(1, (1 - u) * 2.5)));
    else { const r = e.kind === "crumb" ? 1.3 * U : e.kind === "drop" ? S * (1 - u * 0.6) : S * (1 - u) ** 0.7, col = e.kind === "crumb" ? [194, 131, 74] as RGB : e.kind === "drop" ? [156, 196, 238] as RGB : c; put(this.mesh(`dot${col.join()}`, () => dropMesh(col)), r, (p) => place(...p, b.at[0], 0, 0, Math.max(0.05, r * 1.15))); }
  }
}
