// 복셀 엔진(src/neko/voxel) 확인 페이지. 네코·가구·선물을 모두 엔진 하나로 그린다. build-engine.mjs 가 묶는다
import { drawShape, motionNow, validateShape } from "../../src/neko/engine/gift-shape";
import type { NekoAppearance } from "../../src/neko/engine/neko-engine";
import type { FurnitureKind } from "../../src/neko/engine/furniture-art";
import { BLOCK, catFace, catMeshes, catPose, type CatMood } from "../../src/neko/voxel/voxel-cat";
import { FURNITURE_SPOTS, voxelFurniture } from "../../src/neko/voxel/voxel-furniture";
import { createVoxelView, mul, place, viewOf, type Draw, type GpuMesh, type Mat4 } from "../../src/neko/voxel/voxel-gl";
import { Grid } from "../../src/neko/voxel/voxel-grid";
import { meshOf } from "../../src/neko/voxel/voxel-mesh";
import { SCALE, glowDisc, propMatrices, propOf, shadowAt, shadowDisc, type PropKind } from "../../src/neko/voxel/voxel-prop";
import { validateVoxel } from "../../src/neko/voxel/voxel-shape";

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
  컵케이크: { parts: [{ t: "cone", x: 0, y: 6, z: 0, r: 7, r2: 9.5, h: 12, c: "orange.light" }, { t: "ball", x: 0, y: 14, z: 0, rx: 11, ry: 5, rz: 11, c: "pink" }, { t: "ball", x: 0, y: 19, z: 0, rx: 7.5, ry: 4.5, rz: 7.5, c: "pink.light" }, { t: "ball", x: 0, y: 25, z: 0, rx: 3, ry: 3, rz: 3, c: "red" }] },
  "버섯 등": { glow: "gold", parts: [{ t: "tube", x: 0, y: 6, z: 0, r: 4, len: 12, c: "white" }, { t: "ball", x: 0, y: 16, z: 0, rx: 13, ry: 9, rz: 13, c: "gold" }, { t: "box", x: 0, y: 8, z: 0, w: 32, h: 6, d: 32, c: "gold", cut: true }, { t: "tube", x: 0, y: 6, z: 0, r: 4, len: 12, c: "white" }, { t: "ball", x: -5, y: 21, z: 8, rx: 2.6, ry: 2, rz: 2.6, c: "white", mirror: true }] },
  비행기: { parts: [{ t: "ball", x: 0, y: 12, z: 0, rx: 5, ry: 5, rz: 14, c: "teal" }, { t: "box", x: 0, y: 12, z: 2, w: 32, h: 2, d: 7, c: "white" }, { t: "box", x: 0, y: 18, z: -12, w: 2, h: 8, d: 5, c: "orange" }, { t: "ball", x: 0, y: 16, z: 4, rx: 3.4, ry: 3, rz: 4, c: "blue.light", a: 0.6 }, { t: "box", x: 0, y: 12, z: 15, w: 14, h: 2, d: 1.6, c: "orange", mv: "spin" }] },
  선인장: { parts: [{ t: "cone", x: 0, y: 4, z: 0, r: 6, r2: 8, h: 8, c: "orange.dark" }, { t: "ball", x: 0, y: 17, z: 0, rx: 5.5, ry: 11, rz: 5.5, c: "green" }, { t: "bar", x: 5, y: 15, z: 0, x2: 10, y2: 15, z2: 0, r: 2, c: "green" }, { t: "bar", x: 10, y: 15, z: 0, x2: 10, y2: 22, z2: 0, r: 2, c: "green.light" }, { t: "ball", x: 0, y: 28.5, z: 0, rx: 3, ry: 2, rz: 3, c: "pink" }] },
};
// 지금 앱의 선물 형식(2D 그림). 엔진이 두께를 지어낸다
const FLATS: Record<string, unknown> = {
  사과: { parts: [{ t: "circle", x: 0, y: -11, r: 10, c: "red" }, { t: "circle", x: -4, y: -14, r: 2.4, c: "red.light" }, { t: "line", pts: [[0, -20], [2, -26]], w: 1.4, c: "brown" }, { t: "ellipse", x: 6, y: -24, rx: 4, ry: 2, rot: -0.4, c: "green" }] },
  머그컵: { parts: [{ t: "circle", x: 9, y: -10, r: 6, c: "blue.dark" }, { t: "circle", x: 9, y: -10, r: 3.2, c: "white" }, { t: "rrect", x: -2, y: -10, w: 19, h: 20, rad: 3, rot: 0, c: "blue" }, { t: "poly", pts: [[-2, -5], [-8, -11], [-5, -15], [-2, -12], [1, -15], [4, -11]], round: 1, c: "pink" }] },
  물고기: { parts: [{ t: "poly", pts: [[8, -12], [16, -20], [16, -4]], round: 1, c: "orange.dark" }, { t: "ellipse", x: -2, y: -12, rx: 13, ry: 8, rot: 0, c: "orange" }, { t: "rrect", x: 1, y: -12, w: 3, h: 14, rad: 1, rot: 0, c: "white" }, { t: "dot", x: -9, y: -14, r: 1.6, c: "black" }] },
  별: { glow: "yellow", parts: [{ t: "poly", pts: Array.from({ length: 10 }, (_, i) => { const r = i % 2 ? 6.4 : 14, a = (i / 10) * Math.PI * 2 - Math.PI / 2; return [Math.cos(a) * r, -15 + Math.sin(a) * r]; }), round: 1, c: "yellow" }, { t: "dot", x: -3, y: -15, r: 1.2, c: "black" }, { t: "dot", x: 3, y: -15, r: 1.2, c: "black" }] },
};
const ROOMS: Record<string, FurnitureKind[]> = { a: ["cattower", "sofa", "lamp"], b: ["wheel", "table", "box"] };

type Item = { draw: (t: number, now: number | null, out: Draw[], face: (x: number, y: number, z: number, r: number) => Mat4) => void };
let held: GpuMesh[] = [], items: Item[] = [], blocks = 0;
const up = (d: Parameters<typeof view.upload>[0]) => { const m = view.upload(d); held.push(m); return m; };
let disc: GpuMesh;
const shade = (out: Draw[], x: number, z: number, rx: number, rz: number, y = 0) => out.push({ mesh: disc, m: shadowAt(x, y, z, rx, rz) });
function addProp(raw: unknown, kind: PropKind, x: number, y: number, z: number, ry = 0, flat = false) {
  const p = propOf(flat ? validateShape(raw) : validateVoxel(raw), kind), ms = p.parts.map((q) => up(q.mesh)), halo = p.glow && up(glowDisc(p.glow.rgb)), g = p.glow; blocks += p.blocks;
  items.push({ draw: (_t, now, out, face) => { const root = place(x, y, z, ry); propMatrices(p, now, root).forEach((m, i) => out.push({ mesh: ms[i], m })); shade(out, x, z, (p.max[0] - p.min[0]) * 0.62, (p.max[2] - p.min[2]) * 0.7, y); if (halo && g) { const c = mul(root, place(g.x, g.y, g.z)); out.push({ mesh: halo, m: face(c[12], c[13], c[14], g.r) }); } } });
  return p;
}
function addCat(look: Partial<NekoAppearance>, x: number, y: number, z: number, dir: number, act: "idle" | "sit" | "nap" | "run" | "walk", mood: CatMood = "basic", phase = 0) {
  const a = { ...BASE, ...look }, m = catMeshes(a), g = { body: up(m.body), head: up(m.head), tail: up(m.tail), legs: m.legs.map(up) }, faces = new Map<string, GpuMesh>();
  const face = (md: CatMood, gz: [number, number]) => { const k = md + gz; let f = faces.get(k); if (!f) faces.set(k, (f = up(catFace(a, md, gz)))); return f; };
  items.push({ draw: (t0, _n, out) => {
    const t = t0 + phase, nap = act === "nap", go = act === "run" || act === "walk", look1 = Math.sin(t * 0.55) * Math.sin(t * 0.23 + 1), M = catPose({ t, sit: +(act === "sit"), nap: +nap, walk: +go, gait: t * (act === "run" ? 12 : 8), yaw: go ? 0 : look1 * 0.5, pitch: 0, still: calm }, m.lift, place(x, y, z, dir));
    const f = face(nap ? "sleep" : mood === "basic" && t % 4.2 < 0.13 && !calm ? "sleep" : mood, nap || go ? [0, 0] : [Math.round(look1 * 2), 0]);
    out.push({ mesh: g.body, m: M.body }, { mesh: g.head, m: M.head }, { mesh: f, m: M.head }, { mesh: g.tail, m: M.tail }, ...g.legs.map((l, i) => ({ mesh: l, m: M.legs[i] }))); shade(out, x, z - 2, 11, 15, y);
  } });
}
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
function addRoom(w: number, d: number, h: number) {
  const s = BLOCK * 2, g = new Grid(s), W = Math.round(w / s / 2), D = Math.round(d / s), H = Math.round(h / s), c = (r: number, q: number, b: number) => ({ c: [r, q, b] as const, a: 1, e: false }), fl = [c(230, 205, 169), c(225, 198, 160), c(234, 211, 178)];
  const win = (i: number, j: number) => i >= -1 && i < 5 && j >= 7 && j < 14;
  for (let i = -W; i < W; i++) for (let k = 0; k < D; k++) g.set(i, -1, k, fl[Math.abs(k * 7 + Math.floor((i + k * 3) / 6) * 5) % 3]);
  for (let j = 0; j < H; j++) { const wall = (q: number) => (j < 1 ? c(214, 189, 152) : ((q % 4) + 4) % 4 < 2 ? c(246, 239, 230) : c(240, 231, 219)); for (let i = -W; i < W; i++) if (!win(i, j)) g.set(i, j, -1, wall(i)); else g.set(i, j, -2, j < 9 ? c(169, 213, 154) : (i - 3.5) ** 2 + (j - 12) ** 2 < 2 ? c(255, 226, 138) : c(191, 226, 247)); for (let k = -1; k < D; k++) g.set(-W - 1, j, k, wall(k)); }
  const f = new Grid(BLOCK), fr = c(253, 248, 240);
  for (let i = -3; i < 11; i++) for (let j = 13; j < 29; j++) if (i < -2 || i > 9 || j < 14 || j > 27 || i === 4 || i === 3 || j === 20) for (let k = -2; k < 1; k++) f.set(i, j, k, fr);
  const m = up(meshOf(g)), n = up(meshOf(f)); items.push({ draw: (_t, _n, out) => out.push({ mesh: m, m: place(0, 0, 0) }, { mesh: n, m: place(0, 0, 0) }) });
}
let tab = "room", pick = 0, yaw = 0.6, pitch = 0.32, at: [number, number, number] = [0, 20, 0], half = 60, wide = 80;
const K = SCALE.furniture, names = Object.keys(CATS);
function build() {
  held.forEach((m) => view.free(m)); held = []; items = []; blocks = 0; disc = up(shadowDisc()); $("flats").hidden = tab !== "flat"; const me = CATS[names[pick]];
  if (tab === "room") {
    for (const [n, X, Z] of [["cattower", -52, 18], ["sofa", 14, 20]] as const) addProp(voxelFurniture(n), "furniture", X, 0, Z);
    addProp(voxelFurniture("lamp"), "furniture", 58, 0, 14); addProp(voxelFurniture("box"), "furniture", -46, 0, 64, 0.5); addProp(voxelFurniture("table"), "furniture", 48, 0, 66, 0.15);
    addRoom(150, 92, 84);
    const s = FURNITURE_SPOTS.sofa[1]; addCat(me, 14 + s.x * K, s.y * K, 20 + s.z * K, 0.3, "sit"); addCat(CATS[names[(pick + 2) % names.length]], 0, 0, 62, 0.7, "idle", "basic", 3); const q = FURNITURE_SPOTS.cattower[1]; addCat(CATS[names[(pick + 5) % names.length]], -52 + q.x * K, q.y * K, 18, 0.4, "nap");
    addProp(GIFTS["컵케이크"], "gift", 41, 7.7 * K, 66); addProp(GIFTS["버섯 등"], "gift", 58, 7.7 * K, 67); addProp(FLATS["물고기"], "gift", 22, 0, 74, 0.5, true);
    at = [-4, 38, 38]; half = 74; wide = 100;
  } else if (tab === "cat") { names.forEach((n, i) => addCat(CATS[n], (i % 3) * 40 - 40, 0, i < 3 ? -26 : 26, 0.15, i === pick ? "walk" : "idle", (["basic", "basic", "happy", "wow", "sulk", "sleepy"] as const)[i], i * 1.7)); at = [0, 14, 0]; half = 50; wide = 70; }
  else if (tab === "furn") { [...ROOMS["a"], ...ROOMS["b"]].forEach((n, i) => addProp(voxelFurniture(n, i > 2 ? "teal" : "purple"), "furniture", (i % 3) * 64 - 64, 0, i < 3 ? -34 : 38)); addCat(me, 0 - 64, 2.6 * K, 38, Math.PI / 2, "run"); at = [0, 20, 0]; half = 70; wide = 104; }
  else if (tab === "gift") { Object.values(GIFTS).forEach((g, i) => addProp(g, "gift", i * 26 - 39, 0, 0)); addCat(me, 0, 0, -30, 0.1, "sit", "happy"); at = [0, 12, -8]; half = 34; wide = 56; }
  else { Object.values(FLATS).forEach((g, i) => addProp(g, "gift", i * 26 - 39, 0, 0, 0, true)); at = [0, 9, 0]; half = 20; wide = 54; }
  $("stat").textContent = `삼각형 ${held.reduce((n, m) => n + m.tris, 0).toLocaleString()}개`;
}
const NOTE: Record<string, string> = { room: "네코, 가구, 선물이 모두 엔진 하나를 지납니다. 끌어서 돌려 보세요.", cat: "앱의 꾸미기 값을 그대로 넣은 여섯 마리입니다.", furn: "기본 가구 여섯 개를 새 형식으로 적은 것입니다. 색은 포인트 색을 따라갑니다.", gift: "모델이 적어 올 입체 형식의 선물입니다. 비행기 프로펠러는 돌고 버섯은 빛납니다.", flat: "위는 지금 앱의 2D 선물, 아래는 같은 데이터를 엔진이 자동으로 바꾼 것입니다." };
const TABS = [["room", "한 방에"], ["cat", "네코"], ["furn", "가구"], ["gift", "선물"], ["flat", "2D 선물 바꾸기"]];
const bar = (id: string, list: string[], get: () => number, set: (i: number) => void) => { const bs = list.map((t, i) => { const b = document.createElement("button"); b.type = "button"; b.textContent = t; b.id = `${id}-${i}`; b.onclick = () => { set(i); sync(); }; $(id).append(b); return b; }); return () => bs.forEach((b, i) => b.setAttribute("aria-pressed", String(get() === i))); };
const bars = [bar("tabs", TABS.map((t) => t[1]), () => TABS.findIndex((t) => t[0] === tab), (i) => { tab = TABS[i][0]; yaw = tab === "room" ? 0.6 : tab === "flat" ? 0.35 : 0.4; pitch = tab === "furn" || tab === "cat" ? 0.42 : tab === "flat" ? 0.12 : 0.3; }), bar("cats", names, () => pick, (i) => { pick = i; })];
function sync() { bars.forEach((f) => f()); $("cats").hidden = tab === "flat"; $("note").textContent = NOTE[tab]; build(); }
Object.values(FLATS).forEach((g) => { const c = document.createElement("canvas"); c.width = c.height = 180; $("flats").append(c); drawShape(c.getContext("2d")!, validateShape(g), 90, 166, 4.7, 5); });
let drag: [number, number] | null = null;
stage.addEventListener("pointerdown", (e) => { drag = [e.clientX, e.clientY]; stage.setPointerCapture(e.pointerId); });
stage.addEventListener("pointermove", (e) => { if (!drag) return; yaw -= (e.clientX - drag[0]) * 0.009; pitch = Math.max(0.02, Math.min(1.3, pitch + (e.clientY - drag[1]) * 0.007)); if (tab === "room") yaw = Math.max(-0.1, Math.min(1.35, yaw)); drag = [e.clientX, e.clientY]; });
for (const n of ["pointerup", "pointercancel"]) stage.addEventListener(n, () => { drag = null; });
const fit = () => view.resize(stage.clientWidth, stage.clientHeight, Math.min(2, devicePixelRatio || 1)); new ResizeObserver(fit).observe(stage); fit(); sync();
let last = 0;
const tick = (ms: number) => { requestAnimationFrame(tick); if (ms - last < 30) return; last = ms; const aspect = stage.clientWidth / Math.max(1, stage.clientHeight), v = viewOf({ yaw, pitch, at, dist: 400, half: Math.max(half, wide / aspect), aspect }), out: Draw[] = []; for (const i of items) i.draw(ms / 1000, motionNow(), out, v.face); view.draw(v.m, out); (window as unknown as Record<string, unknown>)["__frames"] = (((window as unknown as Record<string, number>)["__frames"] ?? 0) + 1); };
requestAnimationFrame(tick);
