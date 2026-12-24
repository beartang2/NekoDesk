// 복셀 엔진(src/neko/voxel) 확인 페이지. 네코·가구·선물을 모두 엔진 하나로 그린다. build-engine.mjs 가 묶는다
import { drawShape, motionNow, validateShape } from "../../src/neko/engine/gift-shape";
import type { NekoAppearance } from "../../src/neko/engine/neko-engine";
import type { FurnitureKind } from "../../src/neko/engine/furniture-art";
import { BLOCK, CAT_H, catFace, catMeshes, catPose, catStride, tailMatrices, tailRest, type CatMood, type CatPose } from "../../src/neko/voxel/voxel-cat";
import { FURNITURE_SPOTS, voxelFurniture } from "../../src/neko/voxel/voxel-furniture";
import { createVoxelView, mul, place, viewOf, type Draw, type GpuMesh, type Mat4 } from "../../src/neko/voxel/voxel-gl";
import { Grid } from "../../src/neko/voxel/voxel-grid";
import { meshOf } from "../../src/neko/voxel/voxel-mesh";
import { Chain, GRAVITY, VoxelWorld, bodyOf, type Body, type V3 } from "../../src/neko/voxel/voxel-physics";
import { SCALE, glowDisc, propMatrices, propOf, shadowAt, shadowDisc, type PropKind } from "../../src/neko/voxel/voxel-prop";
import { clothOf, type Cloth } from "../../src/neko/voxel/voxel-wear";
import { validateVoxel } from "../../src/neko/voxel/voxel-shape";

type About = { title: string; body?: string };
const $ = (id: string) => document.getElementById(id)!;
const canvas = $("gl") as HTMLCanvasElement, view = createVoxelView(canvas)!, stage = $("stage");
if (!view) $("note").textContent = "이 기기에서는 3D 화면을 열 수 없습니다.";
const BASE: NekoAppearance = { coat: "cream", color: "#8b5cf6", patterns: [], seed: 3, eye: "yellow", fur: "short", ear: "pointy", tail: "long", build: "normal", legs: "normal", soft: 0.6 };
const CATS: Record<string, Partial<NekoAppearance>> = {
  유르미: { coat: "custom", patterns: ["point", "tabby"], eye: "blue", fur: "long", ear: "round", tail: "fluffy" }, 까망: { coat: "black" }, 치즈: { coat: "cheese", patterns: ["tabby", "white"], build: "chubby" },
  삼색: { coat: "cheese", patterns: ["calico"], eye: "green", tail: "bob" }, 샴: { patterns: ["point"], eye: "blue", build: "slim", legs: "long" }, 폴드: { coat: "gray", ear: "fold", build: "chubby", legs: "short" },
};
// 모델이 적어 올 법한 선물(입체 형식)
const GIFTS: Record<string, unknown> = {
  공: { parts: [{ t: "ball", x: 0, y: 9, z: 0, rx: 9, ry: 9, rz: 9, c: "red" }, { t: "tube", x: 0, y: 9, z: 0, r: 9.6, len: 3, axis: "x", hole: 7, c: "white" }] },
  컵케이크: { parts: [{ t: "cone", x: 0, y: 6, z: 0, r: 7, r2: 9.5, h: 12, c: "orange.light" }, { t: "ball", x: 0, y: 14, z: 0, rx: 11, ry: 5, rz: 11, c: "pink" }, { t: "ball", x: 0, y: 19, z: 0, rx: 7.5, ry: 4.5, rz: 7.5, c: "pink.light" }, { t: "ball", x: 0, y: 25, z: 0, rx: 3, ry: 3, rz: 3, c: "red" }] },
  "버섯 등": { glow: "gold", parts: [{ t: "tube", x: 0, y: 6, z: 0, r: 4, len: 12, c: "white" }, { t: "ball", x: 0, y: 16, z: 0, rx: 13, ry: 9, rz: 13, c: "gold" }, { t: "box", x: 0, y: 8, z: 0, w: 32, h: 6, d: 32, c: "gold", cut: true }, { t: "tube", x: 0, y: 6, z: 0, r: 4, len: 12, c: "white" }, { t: "ball", x: -5, y: 21, z: 8, rx: 2.6, ry: 2, rz: 2.6, c: "white", mirror: true }] },
  비행기: { parts: [{ t: "ball", x: 0, y: 12, z: 0, rx: 5, ry: 5, rz: 14, c: "teal" }, { t: "box", x: 0, y: 12, z: 2, w: 32, h: 2, d: 7, c: "white" }, { t: "box", x: 0, y: 18, z: -12, w: 2, h: 8, d: 5, c: "orange" }, { t: "ball", x: 0, y: 16, z: 4, rx: 3.4, ry: 3, rz: 4, c: "blue.light", a: 0.6 }, { t: "box", x: 0, y: 12, z: 15, w: 14, h: 2, d: 1.6, c: "orange", mv: "spin" }] },
  선인장: { parts: [{ t: "cone", x: 0, y: 4, z: 0, r: 6, r2: 8, h: 8, c: "orange.dark" }, { t: "ball", x: 0, y: 17, z: 0, rx: 5.5, ry: 11, rz: 5.5, c: "green" }, { t: "bar", x: 5, y: 15, z: 0, x2: 10, y2: 15, z2: 0, r: 2, c: "green" }, { t: "bar", x: 10, y: 15, z: 0, x2: 10, y2: 22, z2: 0, r: 2, c: "green.light" }, { t: "ball", x: 0, y: 28.5, z: 0, rx: 3, ry: 2, rz: 3, c: "pink" }] },
};
// 지금 앱의 선물 형식(2D 그림). 엔진이 두께를 지어낸다
const FLATS: Record<string, [About, unknown]> = {
  사과: [{ title: "사과" }, { parts: [{ t: "circle", x: 0, y: -11, r: 10, c: "red" }, { t: "circle", x: -4, y: -14, r: 2.4, c: "red.light" }, { t: "line", pts: [[0, -20], [2, -26]], w: 1.4, c: "brown" }, { t: "ellipse", x: 6, y: -24, rx: 4, ry: 2, rot: -0.4, c: "green" }] }],
  머그컵: [{ title: "머그컵", body: "커피가 담긴 파란 머그컵" }, { parts: [{ t: "circle", x: 9, y: -10, r: 6, c: "blue.dark" }, { t: "circle", x: 9, y: -10, r: 3.2, c: "white" }, { t: "rrect", x: -2, y: -10, w: 19, h: 20, rad: 3, rot: 0, c: "blue" }, { t: "poly", pts: [[-2, -5], [-8, -11], [-5, -15], [-2, -12], [1, -15], [4, -11]], round: 1, c: "pink" }] }],
  물고기: [{ title: "물고기 인형" }, { parts: [{ t: "poly", pts: [[8, -12], [16, -20], [16, -4]], round: 1, c: "orange.dark" }, { t: "ellipse", x: -2, y: -12, rx: 13, ry: 8, rot: 0, c: "orange" }, { t: "rrect", x: 1, y: -12, w: 3, h: 16, rad: 1, rot: 0, c: "white" }, { t: "dot", x: -9, y: -14, r: 1.6, c: "black" }] }],
  곰돌이: [{ title: "곰돌이" }, { parts: [{ t: "circle", x: -7, y: -21, r: 4, c: "brown" }, { t: "circle", x: 7, y: -21, r: 4, c: "brown" }, { t: "circle", x: 0, y: -12, r: 11.5, c: "brown" }, { t: "ellipse", x: 0, y: -8.5, rx: 5, ry: 3.6, rot: 0, c: "brown.light" }, { t: "dot", x: -4.4, y: -14.5, r: 1.6, c: "black" }, { t: "dot", x: 4.4, y: -14.5, r: 1.6, c: "black" }, { t: "dot", x: 0, y: -10, r: 1.6, c: "black" }] }],
};
const ROOMS: Record<string, FurnitureKind[]> = { a: ["cattower", "sofa", "lamp"], b: ["wheel", "table", "box"] };

// 지금 앱의 옷 형식(옷감 + 옷 본). 복셀 네코가 그대로 입는다
const plain = (c: string) => ({ t: "rrect", x: 0, y: -16, w: 32, h: 32, rad: 0, c }), CLOTHES: [string, unknown][][] = [
  [["cape", { parts: [plain("red"), ...[-10, 0, 10].map((x) => ({ t: "circle", x, y: -17, r: 2.4, c: "gold" }))] }]],
  [["top", { parts: [plain("blue"), ...[-12, -4, 4, 12].map((x) => ({ t: "rrect", x, y: -16, w: 3.4, h: 32, rad: 0, c: "white" }))] }]],
  [["pants", { parts: [plain("blue.dark")] }], ["top", { parts: [plain("green")] }]],
  [["dress", { parts: [plain("pink"), ...[-10, 0, 10].map((x) => ({ t: "rrect", x, y: -16, w: 3, h: 32, rad: 0, c: "white" }))] }]],
  [["jacket", { parts: [plain("purple"), { t: "circle", x: 2, y: -18, r: 4, c: "gold" }] }]],
  [["full", { parts: [plain("teal"), ...[-12, -5, 2, 9].flatMap((x, q) => [-22, -14].map((y) => ({ t: "circle", x: x + (q % 2), y, r: 1.7, c: "white" })))] }]],
];
type Item = { draw: (t: number, now: number | null, out: Draw[], face: (x: number, y: number, z: number, r: number) => Mat4) => void };
let held: GpuMesh[] = [], items: Item[] = [], blocks = 0;
let world = new VoxelWorld(BLOCK / 2), things: { b: Body; name: string }[] = [], hero: Hero | null = null;
const up = (d: Parameters<typeof view.upload>[0]) => { const m = view.upload(d); held.push(m); return m; };
let disc: GpuMesh;
const shade = (out: Draw[], x: number, z: number, rx: number, rz: number, y = 0) => out.push({ mesh: disc, m: shadowAt(x, y, z, rx, rz) });
/** loose = 물리로 움직이는 물건(아니면 그 자리에 선 가구) */
function addProp(raw: unknown, kind: PropKind, x: number, y: number, z: number, o: { ry?: number; flat?: About; loose?: boolean; round?: boolean } = {}) {
  const p = propOf(o.flat ? validateShape(raw) : validateVoxel(raw), kind, o.flat), ms = p.parts.map((q) => up(q.mesh)), halo = p.glow && up(glowDisc(p.glow.rgb)), g = p.glow, ry = o.ry ?? 0; blocks += p.blocks;
  const hx = (p.max[0] - p.min[0]) / 2, hz = (p.max[2] - p.min[2]) / 2, h = p.max[1] - p.min[1], cx = (p.max[0] + p.min[0]) / 2, cz = (p.max[2] + p.min[2]) / 2;
  let b: Body | null = null;
  if (o.loose) { b = bodyOf([x, y, z], { hx: Math.max(hx, hz) * 0.86, hz: Math.max(hx, hz) * 0.86, h }, { round: o.round, bounce: o.round ? 0.5 : 0.3 }); world.bodies.push(b); things.push({ b, name: o.flat?.title ?? "" }); }
  else for (const q of p.parts) world.addStatic(q.grid, place(x, y, z, ry));
  items.push({ draw: (_t, now, out, face) => {
    // 구르는 것은 가운데를 축으로 돈다
    const root = b ? mul(mul(mul(place(b.p[0], b.p[1] + h / 2, b.p[2]), b.turn), place(0, -h / 2, 0, ry)), place(-cx, 0, -cz)) : place(x, y, z, ry), at0 = b ? b.p : [x, y, z];
    propMatrices(p, now, root).forEach((m, i) => out.push({ mesh: ms[i], m }));
    const gy = b ? world.groundBelow(b.p[0], b.p[1] + 0.5, b.p[2]) : y, far = Math.max(0.45, 1 - (at0[1] - gy) / 90); shade(out, at0[0], at0[2], hx * 1.24 * far, hz * 1.4 * far, gy);
    if (halo && g) { const c = mul(root, place(g.x, g.y, g.z)); out.push({ mesh: halo, m: face(c[12], c[13], c[14], g.r) }); }
  } });
  return p;
}
type Act = "idle" | "sit" | "nap" | "run" | "walk";
/** 스스로 돌아다니는 네코가 지금 어떤지 */
interface Hero { b: Body; dir: number; act: Act; pose: CatPose; think: (dt: number, t: number) => void; mood: CatMood; look: [number, number] | null }
function addCat(look: Partial<NekoAppearance>, x: number, y: number, z: number, dir: number, act: Act, mood: CatMood = "basic", phase = 0, free?: Hero, wear?: readonly Cloth[]) {
  const a = { ...BASE, ...look }, m = catMeshes(a, wear), cape = (m.drape?.rows ?? []).map(up), g = { body: up(m.body), head: up(m.head), tail: m.tail.map(up), legs: m.legs.map(up) }, faces = new Map<string, GpuMesh>();
  const face = (md: CatMood, gz: [number, number]) => { const k = md + gz; let f = faces.get(k); if (!f) faces.set(k, (f = up(catFace(a, md, gz)))); return f; };
  let chain: Chain | null = null, last = 0; if (!free) world.bodies.push(bodyOf([x, y, z], { hx: 8, hz: 9, h: act === "nap" ? 16 : 26 }, { mass: 12, pinned: true }));
  items.push({ draw: (t0, _n, out) => {
    const t = t0 + phase, dt = Math.min(0.05, Math.max(0, t0 - last)); last = t0; const nap = act === "nap", go = act === "run" || act === "walk", look1 = Math.sin(t * 0.55) * Math.sin(t * 0.23 + 1);
    const pose: CatPose = free ? { ...free.pose, t } : { t, sit: +(act === "sit"), nap: +nap, walk: +go, gait: t * (act === "run" ? 15 : 10.5), yaw: go ? 0 : look1 * 0.5, still: calm };
    const at0: V3 = free ? free.b.p : [x, y, z], root = place(at0[0], at0[1], at0[2], free ? free.dir : dir), M = catPose(pose, m, root), rest = tailRest(pose, M.hip, m.tail.length);
    if (!chain) { chain = new Chain(rest, [0, ...m.tailR.map((r) => r * 0.9)]); for (let q = 0; q < 30; q++) chain.step(1 / 30, rest, world); } else chain.step(dt, rest, world);
    const asleep = (pose.nap ?? 0) > 0.6, blink = t % 4.2 < 0.13 && !calm, md = asleep ? "sleep" : free ? (free.mood === "basic" && blink ? "sleep" : free.mood) : mood === "basic" && blink ? "sleep" : mood;
    const f = face(md, asleep || go ? [0, 0] : free?.look ? [Math.round(free.look[0] * 2), Math.round(free.look[1])] : [Math.round(look1 * 2), 0]), tm = tailMatrices(chain.p, M.hip);
    out.push({ mesh: g.body, m: M.body }, { mesh: g.head, m: M.head }, { mesh: f, m: M.head }, ...g.tail.map((q, i) => ({ mesh: q, m: tm[i] })), ...g.legs.map((l, i) => ({ mesh: l, m: M.legs[i] })));
    cape.forEach((q, i) => out.push({ mesh: q, m: M.drape[i] }));
    const gy = free ? world.groundBelow(at0[0], at0[1] + 1, at0[2]) : y; shade(out, at0[0], at0[2] - 2, 11, 15, gy);
  } });
}
/** 돌아다니는 네코: 걷다가 가구로 뛰어오르고, 물건은 밀고 지나간다 */
function addHero(look: Partial<NekoAppearance>, spots: { p: V3; act: Act }[], room: { w: number; d: number }) {
  const b = bodyOf([-6, 0, Math.min(50, room.d - 18)], { hx: 8, hz: 8, h: 25 }, { mass: 10, bounce: 0 }), mix = { walk: 0, sit: 0, nap: 0, air: 0 }, PACE = 19, lift = { short: -2.2, normal: 0, long: 4.4 }[look.legs ?? "normal"];
  let goal: { to: V3; spot?: { p: V3; act: Act } } | null = null, until = 1.5, stuck = 0, fly: { t: number; T: number; from: V3; to: V3; up: number; act: Act } | null = null, gait = 0, yawN = 0, gaze: [number, number] = [0, 0], gazeAt = 0;
  const h: Hero = { b, dir: 0.5, act: "idle", pose: { t: 0 }, mood: "basic", look: null, think(dt, t) {
    const face = (want: number) => { const d = ((((want - h.dir + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) - Math.PI; h.dir += Math.max(-dt * 6, Math.min(dt * 6, d)); return Math.abs(d); };
    const leap = (to: V3, act: Act) => { const d = Math.hypot(to[0] - b.p[0], to[2] - b.p[2]), up = Math.max(0, to[1] - b.p[1]) + 10; fly = { t: 0, T: 0.35 + d / 160 + up / 160, from: [...b.p], to, up, act }; b.pinned = true; };
    let walking = false;
    if (fly) { fly.t += dt; const u = Math.min(1, fly.t / fly.T), e = Math.max(fly.from[1], fly.to[1]) + 10; for (const a of [0, 2]) b.p[a] = fly.from[a] + (fly.to[a] - fly.from[a]) * u; b.p[1] = (1 - u) ** 2 * fly.from[1] + 2 * u * (1 - u) * e + u * u * fly.to[1]; if (Math.abs(fly.to[0] - fly.from[0]) + Math.abs(fly.to[2] - fly.from[2]) > 3) face(Math.atan2(fly.to[0] - fly.from[0], fly.to[2] - fly.from[2])); if (u >= 1) { h.act = fly.act; until = t + (fly.act === "nap" ? 7 : 4.5); if (fly.act === "idle") { b.pinned = false; b.v = [0, 0, 0]; until = t + 0.4; } fly = null; } }
    else if (t < until) { if (h.act !== "run") face(0.35); }
    else if (h.act === "sit" || h.act === "nap") { h.act = "idle"; leap([b.p[0], 0, Math.min(room.d - 14, b.p[2] + 30)], "idle"); }
    else if (!goal) { const s = spots[Math.floor(Math.random() * spots.length)]; goal = Math.random() < 0.45 ? { to: [s.p[0], 0, Math.min(room.d - 14, s.p[2] + 30)], spot: s } : { to: [(Math.random() - 0.5) * (room.w - 34), 0, room.d * 0.5 + Math.random() * (room.d * 0.5 - 14)] }; stuck = 0; }
    else {
      const dx = goal.to[0] - b.p[0], dz = goal.to[2] - b.p[2], d = Math.hypot(dx, dz);
      if (d < 3 || stuck > 1.2) { const s = d < 9 ? goal.spot : undefined; goal = null; b.v[0] = b.v[2] = 0; if (s) leap([...s.p], s.act); else until = t + 0.8 + Math.random() * 1.8; }
      else if (face(Math.atan2(dx, dz)) < 0.8) { const was = Math.hypot(b.v[0], b.v[2]); b.v[0] = (dx / d) * PACE; b.v[2] = (dz / d) * PACE; walking = true; stuck = was < PACE * 0.4 ? stuck + dt : Math.max(0, stuck - dt); }
    }
    const k = Math.min(1, dt * 8), to = { walk: +walking, sit: +(h.act === "sit" && !fly), nap: +(h.act === "nap" && !fly), air: +!!fly }; for (const q of ["walk", "sit", "nap", "air"] as const) mix[q] += (to[q] - mix[q]) * k; if (walking) gait += (dt * Math.hypot(b.v[0], b.v[2]) * Math.PI * 2) / catStride(lift);
    if (t > gazeAt) { gazeAt = t + 1.4 + Math.random() * 2.4; gaze = [(Math.random() - 0.5) * 1.8, (Math.random() - 0.5) * 0.6]; }
    const want = walking || fly ? 0 : Math.max(-1, Math.min(1, gaze[0])) * 0.55; yawN += (want - yawN) * Math.min(1, dt * 5); h.look = walking || fly ? null : [gaze[0], gaze[1]];
    h.pose = { t, walk: mix.walk, sit: mix.sit, nap: mix.nap, air: mix.air, gait, yaw: yawN, still: calm }; h.b.h = h.act === "nap" ? 16 : 25;
  } };
  world.bodies.push(b); addCat(look, 0, 0, 0, 0, "idle", "basic", 0, h); hero = h;
}
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
/** win = 창문의 왼쪽 아래 칸(4.4 짜리 벽돌 [가로, 세로]) */
function addRoom(w: number, d: number, h: number, [wi, wj]: readonly [number, number] = [-1, 7]) {
  const s = BLOCK * 2, g = new Grid(s), W = Math.round(w / s / 2), D = Math.round(d / s), H = Math.round(h / s), c = (r: number, q: number, b: number) => ({ c: [r, q, b] as const, a: 1, e: false }), fl = [c(230, 205, 169), c(225, 198, 160), c(234, 211, 178)];
  const win = (i: number, j: number) => i >= wi && i < wi + 6 && j >= wj && j < wj + 7;
  for (let i = -W; i < W; i++) for (let k = 0; k < D; k++) g.set(i, -1, k, fl[Math.abs(k * 7 + Math.floor((i + k * 3) / 6) * 5) % 3]);
  for (let j = 0; j < H; j++) { const wall = (q: number) => (j < 1 ? c(214, 189, 152) : ((q % 4) + 4) % 4 < 2 ? c(246, 239, 230) : c(240, 231, 219)); for (let i = -W; i < W; i++) if (!win(i, j)) g.set(i, j, -1, wall(i)); else g.set(i, j, -2, j < wj + 2 ? c(169, 213, 154) : (i - wi - 4.5) ** 2 + (j - wj - 5) ** 2 < 2 ? c(255, 226, 138) : c(191, 226, 247)); for (let k = -1; k < D; k++) g.set(-W - 1, j, k, wall(k)); }
  const f = new Grid(BLOCK), fr = c(253, 248, 240);
  for (let i = -3; i < 11; i++) for (let j = 13; j < 29; j++) if (i < -2 || i > 9 || j < 14 || j > 27 || i === 4 || i === 3 || j === 20) for (let k = -2; k < 1; k++) f.set(i + (wi + 1) * 2, j + (wj - 7) * 2, k, fr);
  world.addStatic(g, place(0, 0, 0)); for (const [x, z, a, d] of [[w / 2 + 3, 0, 4, 400], [0, D * s + 3, 400, 4]]) world.addStatic(new Grid(4).fill([x - a / 2, x + a / 2, 0, 160, z - d / 2, z + d / 2], () => c(0, 0, 0)), place(0, 0, 0));
  const m = up(meshOf(g)), n = up(meshOf(f)); items.push({ draw: (_t, _n, out) => out.push({ mesh: m, m: place(0, 0, 0) }, { mesh: n, m: place(0, 0, 0) }) });
}
/**
 * 앱의 방·거실 구도(고르는 중). 크기는 앱의 기본 그대로다: 방 228×200(고양이 키가 높이의 33%), 거실 창 너비×170(40%).
 * turn = 가구를 제자리에서 돌려 놓는 각. 거실은 납작한 띠라 카메라를 돌리면 벽이 화면 밖으로 나간다. 깊이를 옆으로 미는 것도 해 봤지만 공과 네코가 찌그러져
 * 가구만 돌린다
 */
interface Shot { name: string; yaw: number; pitch: number; turn: number; /** 화면 높이(px)와 그만큼에 담기는 세계 높이 */ h: number; tall: number }
const ROOM = { w: 94, d: 64, h: 66 };
const SHOTS: Record<"room" | "dock", { w: number; shots: Shot[] }> = {
  // 방: 같은 방을 카메라 버튼으로 돌려 본다(사용자 2026-12-24)
  room: { w: 228, shots: [{ name: "정면", yaw: 0, pitch: 0.26, turn: 0, h: 200, tall: (ROOM.w * 200) / 228 - 1 }, { name: "모서리에서", yaw: 0.62, pitch: 0.42, turn: 0, h: 200, tall: 101 }] },
  dock: { w: 1180, shots: [{ name: "정면", yaw: 0, pitch: 0.24, turn: 0, h: 170, tall: CAT_H / 0.4 }, { name: "비스듬히", yaw: 0, pitch: 0.4, turn: 0.5, h: 170, tall: CAT_H / 0.4 }, { name: "비스듬히, 높이 240", yaw: 0, pitch: 0.4, turn: 0.5, h: 240, tall: CAT_H / 0.283 }] },
};
/** 방의 카메라: 정면은 바닥 앞 끝이 화면 아래에 오고, 모서리에서는 방 가운데를 본다 */
const roomCam = (i: number) => { const c = SHOTS.room.shots[i]; return { yaw: c.yaw, pitch: c.pitch, half: c.tall / 2, at: (i ? [0, 25, 30] : [0, c.tall / 2 / Math.cos(c.pitch), ROOM.d]) as [number, number, number] }; };
let glide: { t: number; from: ReturnType<typeof roomCam>; to: ReturnType<typeof roomCam> } | null = null;
let where: "room" | "dock" = "room", shotAt = 0, twice = false;
let tab = "room", pick = 0, yaw = 0.6, pitch = 0.32, at: [number, number, number] = [0, 20, 0], half = 60, wide = 80;
const K = SCALE.furniture, names = Object.keys(CATS);
function build() {
  held.forEach((m) => view.free(m)); held = []; items = []; blocks = 0; world = new VoxelWorld(BLOCK / 2); things = []; hero = null; disc = up(shadowDisc()); $("flats").hidden = tab !== "flat"; const me = CATS[names[pick]];
  if (tab === "room") {
    addRoom(150, 92, 84);
    const put = [["cattower", -50, 20], ["sofa", 14, 20], ["lamp", 60, 14], ["box", -50, 68], ["table", 50, 68]] as const; for (const [n, X, Z] of put) addProp(voxelFurniture(n), "furniture", X, 0, Z);
    const spots = put.flatMap(([n, X, Z]) => FURNITURE_SPOTS[n].filter((q) => n !== "cattower" || q.act === "sit").map((q) => ({ p: [X + q.x * K, q.y * K + 0.5, Z + q.z * K] as V3, act: q.act as Act })));
    const q = FURNITURE_SPOTS.cattower[1]; addCat(CATS[names[(pick + 5) % names.length]], -50 + q.x * K, q.y * K, 20, 0.4, "nap"); addHero(me, spots, { w: 150, d: 92 });
    addProp(GIFTS["컵케이크"], "gift", 32, 7.9 * K, 66, { loose: true }); addProp(FLATS["머그컵"][1], "gift", 48, 7.9 * K, 70, { loose: true, flat: FLATS["머그컵"][0] });
    addProp(FLATS["사과"][1], "gift", 14, 40, 78, { loose: true, round: true, flat: FLATS["사과"][0] }); addProp(GIFTS["공"], "gift", -28, 60, 74, { loose: true, round: true }); addProp(FLATS["물고기"][1], "gift", -8, 30, 80, { loose: true, flat: FLATS["물고기"][0] });
    at = [-4, 38, 38]; half = 74; wide = 100;
  } else if (tab === "shot") {
    const room = where === "room", sh = SHOTS[where].shots[shotAt], W = room ? ROOM.w : (sh.tall * stage.clientWidth) / Math.max(1, stage.clientHeight), sp = Math.sin(sh.pitch), cp = Math.cos(sh.pitch), d = room ? ROOM.d : sh.h > 200 ? 84 : 66, tight = !room && W < 330;
    wide = 0; glide = null;
    if (room) { ({ yaw, pitch, half, at } = roomCam(shotAt)); addRoom(ROOM.w, d, ROOM.h, [0, 6]); }
    else { yaw = 0; pitch = sh.pitch; half = sh.tall / 2; at = [0, half / cp, d]; addRoom(W + 20, d, (sh.tall - d * sp) / cp + 12, [Math.round((W * 0.005) / 4.4), 5]); }
    const X = (u: number) => u * W, put: [FurnitureKind, number, number][] = room ? [["cattower", X(-0.27), 18], ["box", X(0.26), 42]] : tight ? [["cattower", X(-0.36), 17], ["sofa", X(0.05), 18], ["box", X(0.38), 34]] : [["cattower", X(-0.42), 17], ["sofa", X(-0.2), 18], ["lamp", X(-0.075), 14], ["wheel", X(0.14), 18], ["table", X(0.29), 22], ["box", X(0.42), 34]];
    for (const [n, x, z] of put) addProp(voxelFurniture(n), "furniture", x, 0, z + (sh.turn ? 5 : 0), { ry: sh.turn * (x > 0 ? -1 : 1) });
    addHero(me, put.flatMap(([n, x, z]) => FURNITURE_SPOTS[n].map((q) => { const a = sh.turn * (x > 0 ? -1 : 1), c = Math.cos(a), e = Math.sin(a); return { p: [x + (q.x * c + q.z * e) * K, q.y * K + 0.5, z + (sh.turn ? 5 : 0) + (q.z * c - q.x * e) * K] as V3, act: q.act as Act }; })), { w: W, d });
    addProp(GIFTS["공"], "gift", X(0.02), 20, d - 22, { loose: true, round: true }); addProp(FLATS["사과"][1], "gift", X(-0.3), 12, d - 14, { loose: true, round: true, flat: FLATS["사과"][0] });
    if (where === "dock" && !tight) { addProp(GIFTS["컵케이크"], "gift", X(0.29), 7.9 * K, 22, { loose: true }); addProp(GIFTS["선인장"], "gift", X(-0.32), 2, 24, { loose: true }); addProp(FLATS["물고기"][1], "gift", X(0.22), 10, d - 16, { loose: true, flat: FLATS["물고기"][0] }); }
  } else if (tab === "cat") { names.forEach((n, i) => addCat(CATS[n], (i % 3) * 44 - 44, 0, i < 3 ? -26 : 26, 0.15, i === pick ? "walk" : i === 4 ? "sit" : "idle", (["basic", "basic", "happy", "wow", "sulk", "sleepy"] as const)[i], i * 1.7)); at = [0, 14, 0]; half = 50; wide = 70; }
  else if (tab === "wear") { names.forEach((n, i) => addCat(CATS[n], (i % 3) * 46 - 46, 0, i < 3 ? -26 : 26, -0.95, i === pick ? "walk" : i === 3 ? "sit" : "idle", "basic", i * 1.7, undefined, CLOTHES[i].map(([cut, s]) => clothOf(validateShape(s), cut)).filter((c): c is Cloth => !!c))); at = [0, 13, 0]; half = 50; wide = 74; }
  else if (tab === "furn") { [...ROOMS["a"], ...ROOMS["b"]].forEach((n, i) => addProp(voxelFurniture(n, i > 2 ? "teal" : "purple"), "furniture", (i % 3) * 64 - 64, 0, i < 3 ? -34 : 38)); addCat(me, 0 - 64, 2.6 * K, 38, Math.PI / 2, "run"); at = [0, 20, 0]; half = 70; wide = 104; }
  else if (tab === "gift") { Object.values(GIFTS).forEach((g, i) => addProp(g, "gift", i * 25 - 50, 0, 0)); addCat(me, 0, 0, -30, 0.1, "sit", "happy"); at = [0, 12, -8]; half = 34; wide = 66; }
  else { Object.values(FLATS).forEach(([a, g], i) => addProp(g, "gift", (i % 4) * 26 - 39, 0, i < 4 ? 0 : 30, { flat: a })); at = [0, 9, 0]; half = 20; wide = 54; }
  $("stat").textContent = `삼각형 ${held.reduce((n, m) => n + m.tris, 0).toLocaleString()}개`;
}
const NOTE: Record<string, string> = { shot: "앱의 방과 거실 크기 그대로입니다. 방과 거실, 구도를 바꿔 가며 보세요. 방은 오른쪽 위 카메라 버튼으로 돌립니다. 물건은 여기서도 던져집니다.", room: "물건을 잡아 던져 보세요. 톡 치면 튀어 오르고, 네코도 지나가다 물건을 밉니다. 빈 곳을 끌면 돌아갑니다.", cat: "앱의 꾸미기 값을 그대로 넣은 여섯 마리입니다. 고양이를 고르고 귀를 바꿔 보세요.", wear: "지금 앱의 옷 그림을 그대로 입혔습니다. 망토와 치마만 입체 본이 따로 있습니다. 고양이를 고르면 걷습니다.", furn: "기본 가구 여섯 개를 새 형식으로 적은 것입니다. 색은 포인트 색을 따라갑니다.", gift: "모델이 적어 올 입체 형식의 선물입니다. 비행기 프로펠러는 돌고 버섯은 빛납니다.", flat: "위는 지금 앱의 2D 선물, 아래는 이름과 설명을 보고 입체로 바꾼 것입니다. 끌어서 위와 뒤도 보세요." };
const TABS = [["room", "한 방에"], ["shot", "방·거실 구도"], ["cat", "네코"], ["wear", "옷"], ["furn", "가구"], ["gift", "선물"], ["flat", "2D 선물 바꾸기"]];
const bar = (id: string, list: string[], get: () => number, set: (i: number) => void) => { const bs = list.map((t, i) => { const b = document.createElement("button"); b.type = "button"; b.textContent = t; b.id = `${id}-${i}`; b.onclick = () => { set(i); sync(); }; $(id).append(b); return b; }); return () => bs.forEach((b, i) => b.setAttribute("aria-pressed", String(get() === i))); };
const EARS = ["pointy", "round", "fold"] as const;
const bars = [bar("tabs", TABS.map((t) => t[1]), () => TABS.findIndex((t) => t[0] === tab), (i) => { tab = TABS[i][0]; yaw = tab === "room" ? 0.6 : tab === "flat" ? 0.35 : 0.4; pitch = tab === "flat" ? 0.42 : tab === "furn" || tab === "cat" || tab === "wear" ? 0.42 : 0.3; }), bar("cats", names, () => pick, (i) => { pick = i; }),
  bar("ears", ["뾰족 귀", "짧은 귀", "접힌 귀"], () => EARS.indexOf(CATS[names[pick]].ear ?? "pointy"), (i) => { CATS[names[pick]].ear = EARS[i]; }),
  bar("where", ["방", "거실"], () => +(where === "dock"), (i) => { where = i ? "dock" : "room"; shotAt = 0; }), bar("twice", ["두 배로"], () => (twice ? 0 : -1), () => { twice = !twice; })];
const shotBtns = [0, 1, 2].map((i) => { const b = document.createElement("button"); b.type = "button"; b.id = `shot-${i}`; b.onclick = () => { shotAt = i; sync(); }; $("shots").append(b); return b; });
$("cam").onclick = () => { const to = 1 - shotAt; shotAt = to; if (calm) { sync(); return; } glide = { t: 0, from: { yaw, pitch, half, at }, to: roomCam(to) }; $("cam").title = SHOTS.room.shots[1 - to].name; };
/** 구도 탭은 무대를 앱의 크기로 줄이고, 나머지 탭은 남는 자리를 다 쓴다 */
function frame() {
  const on = tab === "shot", o = SHOTS[where], k = where === "room" && twice ? 2 : 1; stage.classList.toggle("framed", on); stage.style.width = on ? `min(100%, ${o.w * k}px)` : ""; stage.style.height = on ? `${o.shots[shotAt].h * k}px` : "";
  $("where").hidden = !on; $("shots").hidden = !on || where === "room"; $("cam").hidden = !on || where !== "room"; $("twice").hidden = !on || where !== "room"; shotBtns.forEach((b, i) => { b.hidden = !o.shots[i]; b.textContent = `${i + 1}. ${o.shots[i]?.name}`; b.setAttribute("aria-pressed", String(shotAt === i)); });
}
function sync() { bars.forEach((f) => f()); $("cats").hidden = tab === "flat"; $("ears").hidden = tab !== "cat"; $("note").textContent = NOTE[tab]; frame(); fit(); build(); }
Object.values(FLATS).forEach(([, g]) => { const c = document.createElement("canvas"); c.width = c.height = 180; $("flats").append(c); drawShape(c.getContext("2d")!, validateShape(g), 90, 166, 4.7, 5); });
let drag: [number, number] | null = null, grab: { b: Body; deep: number; to: V3; from: [number, number]; t: number; moved: boolean } | null = null;
/** 화면 자리 → 그 자리를 지나는 선(시작점·방향) */
function rayAt(e: PointerEvent): { o: V3; d: V3 } {
  const r = stage.getBoundingClientRect(), a = r.width / r.height, H = Math.max(half, wide / a), x = ((e.clientX - r.left) / r.width * 2 - 1) * H * a, y = (1 - (e.clientY - r.top) / r.height * 2) * H, [sy, cy, sp, cp] = [Math.sin(yaw), Math.cos(yaw), Math.sin(pitch), Math.cos(pitch)];
  const back: V3 = [sy * cp, sp, cy * cp], right: V3 = [cy, 0, -sy], u: V3 = [-sy * sp, cp, -cy * sp]; const o = [0, 1, 2].map((q) => at[q] + right[q] * x + u[q] * y + back[q] * 300) as V3, d = back.map((v) => -v) as V3; return { o, d };
}
stage.addEventListener("pointerdown", (e) => { if ((e.target as Element).closest("#cam")) return;
  stage.setPointerCapture(e.pointerId); const { o, d } = rayAt(e); let best = Infinity, hit: Body | null = null;
  for (const { b } of things) { let lo = 0, hi = Infinity; const c = [b.p[0], b.p[1] + b.h / 2, b.p[2]], q = [b.hx + 1.5, b.h / 2 + 1.5, b.hz + 1.5]; for (let a = 0; a < 3; a++) { const i = 1 / (d[a] || 1e-9), s = (c[a] - q[a] - o[a]) * i, t = (c[a] + q[a] - o[a]) * i; lo = Math.max(lo, Math.min(s, t)); hi = Math.min(hi, Math.max(s, t)); } if (lo < hi && lo < best) { best = lo; hit = b; } }
  if (hit) grab = { b: hit, deep: best + hit.hx, to: [...hit.p], from: [e.clientX, e.clientY], t: performance.now(), moved: false }; else drag = [e.clientX, e.clientY];
});
stage.addEventListener("pointermove", (e) => {
  if (grab) { if (Math.hypot(e.clientX - grab.from[0], e.clientY - grab.from[1]) > 6) grab.moved = true; const { o, d } = rayAt(e); grab.to = [0, 1, 2].map((a) => o[a] + d[a] * grab!.deep) as V3; grab.to[1] -= grab.b.h / 2; return; }
  if (!drag || tab === "shot") return; yaw -= (e.clientX - drag[0]) * 0.009; pitch = Math.max(0.02, Math.min(1.5, pitch + (e.clientY - drag[1]) * 0.007)); if (tab === "room") yaw = Math.max(-0.1, Math.min(1.35, yaw)); drag = [e.clientX, e.clientY];
});
for (const n of ["pointerup", "pointercancel"]) stage.addEventListener(n, () => { if (grab && !grab.moved) { grab.b.v = [(Math.random() - 0.5) * 60, 105, (Math.random() - 0.5) * 60]; grab.b.rest = 0; } grab = null; drag = null; });
/** 잡은 물건은 손을 향해 날아가게 한다 — 그래서 벽과 가구에 막히고, 놓으면 그 속도로 던져진다 */
function live(dt: number, t: number) {
  if (grab?.moved) { const b = grab.b; b.rest = 0; for (let a = 0; a < 3; a++) b.v[a] = Math.max(-190, Math.min(190, (grab.to[a] - b.p[a]) * 11)); b.v[1] += GRAVITY * dt; }
  hero?.think(dt, t); world.step(dt);
}
function fit() { view.resize(stage.clientWidth, stage.clientHeight, Math.min(2, devicePixelRatio || 1)); }
let wasW = 0; new ResizeObserver(() => { fit(); if (tab === "shot" && where === "dock" && Math.abs(stage.clientWidth - wasW) > 40) build(); wasW = stage.clientWidth; }).observe(stage); sync();
let last = 0;
const tick = (ms: number) => { requestAnimationFrame(tick); if (ms - last < 30) return; const dt = (ms - last) / 1000; last = ms; if (glide) { const g = glide; g.t = Math.min(1, g.t + dt / 0.7); const e = g.t * g.t * (3 - 2 * g.t), mix = (a: number, b: number) => a + (b - a) * e; yaw = mix(g.from.yaw, g.to.yaw); pitch = mix(g.from.pitch, g.to.pitch); half = mix(g.from.half, g.to.half); at = [0, 1, 2].map((q) => mix(g.from.at[q], g.to.at[q])) as [number, number, number]; if (g.t >= 1) glide = null; } const aspect = stage.clientWidth / Math.max(1, stage.clientHeight), v = viewOf({ yaw, pitch, at, dist: 400, half: Math.max(half, wide / aspect), aspect }), out: Draw[] = []; live(Math.min(0.05, dt), ms / 1000); for (const i of items) i.draw(ms / 1000, motionNow(), out, v.face); view.draw(v.m, out); (window as unknown as Record<string, unknown>)["__frames"] = (((window as unknown as Record<string, number>)["__frames"] ?? 0) + 1); };
requestAnimationFrame(tick);
(window as unknown as Record<string, unknown>)["__demo"] = { view: (y: number, p: number) => { yaw = y; pitch = p; }, cam: () => [yaw, pitch, half], things: () => things.map((q) => ({ n: q.name, p: q.b.p, rest: q.b.rest })), hero: () => hero && { p: hero.b.p, act: hero.act } };
