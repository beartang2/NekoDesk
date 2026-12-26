import { useEffect, useMemo, useRef, useState } from "react";
import { Camera } from "lucide-react";
import { decorAt, decorDims, decorK, furnitureSlots, spotOf, wallSpan } from "../engine/decor-draw";
import { furnitureBox, furnitureSurfaces } from "../engine/furniture-art";
import { drawShape, onShapeImage, setShapeAccent, shapeBounds, type GiftShape } from "../engine/gift-shape";
import type { NekoAppearance, NekoController, NekoDecorSpot, NekoPlacer, NekoStage } from "../engine/neko-engine";
import { stageS } from "../engine/stage-scale";
import { motionOf, onStir, stir } from "../engine/stir";
import { FAKE_WEATHER, useDevTools } from "../devTools";
import { holdTops, placedAt, useNekoFurniture, type FurnitureItem } from "../furniture/furniture";
import { useAccent } from "../furniture/furnitureHost";
import { decorItems, useNekoGifts } from "../gifts";
import { useWorn } from "../look/wear";
import { useNekoStore } from "../nekoStore";
import { useSettingsStore } from "../../stores/settingsStore";
import { useSkyLight } from "../weather/Wallpaper";
import { useWeatherNow } from "../weather/weatherNow";
import { weatherKind } from "../weather/weatherWindowDraw";
import { roomWindows } from "../engine/room-window";
import { CAT_H, TAIL_STEP, catFace, catMeshes, catPose, catStride, tailMatrices, tailRest, type CatMood } from "../voxel/voxel-cat";
import { FURNITURE_SPOTS, voxelFurniture } from "../voxel/voxel-furniture";
import { around, createVoxelView, mul, place, type Draw, type GpuMesh, type Mat4 } from "../voxel/voxel-gl";
import { Grid } from "../voxel/voxel-grid";
import { MeshBuilder, meshOf, type MeshData } from "../voxel/voxel-mesh";
import { Chain } from "../voxel/voxel-physics";
import { SCALE, glowDisc, propMatrices, propOf, shadowAt, shadowDisc, type Prop } from "../voxel/voxel-prop";
import { camOf, hangBottom, hangY, mixCam, paneH, roomLight, roomOf, roomShell, toScreen, viewIn, wallY, xIn, type Cam, type RGB, type Room, type RoomPlace, type Shot, type V3 } from "../voxel/voxel-room";
import { aimAt, carryAt, floorAt, fromDepth, rayAt, steer, toDepth, type Size, type Taken, type Top } from "../voxel/voxel-place";
import { hitBox, hitMesh, onPanel, project, screenBox, type Bounds } from "../voxel/voxel-pick";
import { Stroll, gazeTo } from "../voxel/voxel-stroll";
import { clothOf, type Cloth } from "../voxel/voxel-wear";
import { madeOf, useVoxelMade } from "../voxel/voxelMade";
import { BURST_MS, burstMesh, cubesOf } from "../voxel/voxel-burst";
import { ACT_CELL, inflate } from "../voxel/voxel-act";
import { Bounce } from "../voxel/voxel-bounce";
import { BASKET, WAND_INK, basketMesh, unitCube, wandParts } from "../voxel/voxel-toys";
import { CAST_MS, castAt, wizardOf, type Wizard } from "../voxel/voxel-wizard";
import { aroundNeck, crownOf, phonesOf, standing } from "../voxel/voxel-gear";
import { WEAR_TAIL_AT } from "../engine/wear-frame";
import type { Wear } from "../look/wearSlots";
import { onSeason, xmasWear } from "../xmasDay";
import { gathered, gathers, setRoomBurst, setVoxelMap, voxelFailed } from "./voxelRoomOn";

const SHOT_KEY = "neko_room_shot";
const readShot = (): Shot => { try { return localStorage.getItem(SHOT_KEY) === "corner" ? "corner" : "front"; } catch { return "front"; } };
const rgb = (hex: string): RGB => { const n = parseInt((hex || "#8b5cf6").slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
/** 가구로 가거나 창밖을 보는 활동: 벽 쪽 줄로 간다 */
const BY_WALL = new Set(["cattower", "box", "wheel", "table", "sofa", "lamp", "fperch", "fhide", "fscratch", "fbat", "tower", "window"]);
/** 엔진의 걷는 빠르기와 한 걸음(고양이 키 100 에 74 · 44)을 세계 크기로 */
const PACE = (74 * CAT_H) / 100, MILL = (44 * CAT_H) / 100;
const K = SCALE.furniture, ease = (dt: number, rate: number) => 1 - Math.exp(-dt * rate);

/** 엔진이 이 방에 없을 때(네코가 다른 자리에 있다) 선물함·가구 스토어에서 읽은 빈 방 */
/** 방의 빛: 한쪽으로 또렷이 눕는 그림자(사용자가 고른 시안) */
const sunOf = (r: Room | null) => (r ? { cast: { a: 0.22, w: r.w, d: r.d } } : {});
export function emptyStage(at: RoomPlace, W: number, H: number): Omit<NekoStage, "cat"> & { cat: null } {
  const floorY = H - 6, S = stageS(W, floorY, at), furn = useNekoFurniture.getState().items, slots = furnitureSlots(at, W), g = { W, floorY, S, tops: holdTops(furn, at, W, floorY, S) };
  return {
    W, H, S, floorY, cat: null,
    gifts: decorItems(useNekoGifts.getState().gifts, at).map((d) => {
      const { w, h, u } = decorDims(d.shape, decorK(d.shape, d.size, d.scale, at, g).k, S), lie = !!d.frame && d.surface === "floor", [x, bottom] = decorAt(d, h, g, w);
      return { id: d.id, shape: d.shape, x, bottom: lie ? floorY : bottom, w: lie ? h : w, h: lie ? w : h, u, rot: "rot" in d ? d.rot ?? 0 : 0, hidden: false, drag: false, z: "z" in d && typeof d.z === "number" ? d.z : null, wall: d.surface === "wall", lie, on: d.surface === "furniture" && d.fid ? { fid: d.fid, i: d.i ?? 0 } : null };
    }),
    furniture: placedAt(furn, at).flatMap((f) => { const s = slots[f.place!.slot]; return s ? [{ id: f.id, x: s.x, slotW: s.w, lamp: !!f.lamp, spin: 0 }] : []; }),
  };
}
/** 액자·낙서처럼 그림이 든 것: 그림을 잔 블록 판으로 옮긴다 */
function panelOf(shape: GiftShape): Prop | null {
  const b = shapeBounds(shape), n = 22, u = n / Math.max(b.w, b.h, 1), w = Math.max(1, Math.round(b.w * u)), h = Math.max(1, Math.round(b.h * u)), Q = 6, big = document.createElement("canvas"), small = document.createElement("canvas");
  big.width = w * Q; big.height = h * Q; small.width = w; small.height = h; const g = big.getContext("2d"), s = small.getContext("2d", { willReadFrequently: true }); if (!g || !s) return null;
  drawShape(g, shape, (-b.x0) * u * Q, h * Q - (b.top + b.h) * u * Q, u * Q, 0); s.drawImage(big, 0, 0, w, h);
  const px = s.getImageData(0, 0, w, h).data, grid = new Grid(0.8); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const q = (y * w + x) * 4; if (px[q + 3] > 110) for (let z = 0; z < 2; z++) grid.set(x, h - 1 - y, z, { c: [px[q], px[q + 1], px[q + 2]], a: 1, e: false }); }
  if (!grid.cells.size) return null; const o = grid.bounds(); return { parts: [{ mesh: meshOf(grid), grid, axis: [0, 0, 0] }], min: o.min, max: o.max, blocks: grid.cells.size };
}
const moodOf = (c: NonNullable<NekoStage["cat"]>): CatMood => c.sulk ? "sulk" : c.sign === "puff" || c.sign === "angry" ? "wow" : c.sign === "up" || c.sign === "quiver" || c.expr === "happy" || c.expr === "nyang" || c.smile > 0.5 ? "happy" : c.lid > 0.72 ? "sleep" : c.expr === "surprised" ? "wow" : c.expr === "sleepy" || c.lid > 0.35 ? "sleepy" : "basic";
/** 가구 윗면이 2D 에서보다 얼마나 높은가. 네코와 물건을 복셀 가구의 윗면에 딱 올리는 배율 */
const topOf = (f: FurnitureItem | undefined, i: number, S: number, slotW: number, k: number, fit: number) => {
  if (!f || f.kind === "free") return { y: 1, z: 0 };
  const flat = furnitureSurfaces(f.kind, S, slotW)[i]?.y, spots = FURNITURE_SPOTS[f.kind], spot = spots[Math.min(i, spots.length - 1)]; return flat && spot ? { y: (spot.y * K * fit) / (flat * k), z: spot.z * K * fit } : { y: 1, z: 0 };
};

/** 모양이 바뀌었는지 견줄 글. 매 프레임 다시 적지 않게 모양마다 한 번만 */
const texts = new WeakMap<object, string>(), textOf = (o: object): string => { let t = texts.get(o); if (t === undefined) texts.set(o, (t = JSON.stringify(o))); return t; };
type Kept = { /** 다른 그림에서 바뀐 때(뿅 하고 바뀐다). 처음부터 있던 것은 없음 */ born?: number; /** 블록으로 다시 만든 모양을 처음 그림의 크기에 맞추는 배율 */ grow?: number; key: string; prop: Prop; meshes: GpuMesh[]; halo?: GpuMesh };
/** 블록으로 다시 만든 모양(neko/voxel/voxelMade)을 처음 그림의 긴 쪽에 맞춘다 — 다시 만들었다고 물건이 커지거나 작아지지 않게 */
const growOf = (n: Kept, was: GiftShape, kind: "gift" | "furniture"): number => (n.grow ??= (() => { const b = shapeBounds(was), { min, max } = n.prop, k = SCALE[kind], q = (Math.max(b.w, b.h) * k) / Math.max(0.1, max[0] - min[0], max[1] - min[1]); return Math.min(2, Math.max(0.5, q)); })());
/** 바뀌는 순간: 살짝 움츠렸다 커지며 제 크기로(0.45초) */
const popOf = (n: Kept, ms: number): number => { if (!n.born) return 1; const t = (ms - n.born) / 450; if (t >= 1) { n.born = undefined; return 1; } const u = Math.max(0, t) - 1; return 0.6 + 0.4 * (1 + 2.7 * u ** 3 + 1.7 * u ** 2); };
/**
 * 방·거실의 복셀 화면(개발자 칸 스위치 뒤, 맥). 판단·움직임·물건 옮기기는 2D 엔진이 그대로 하고(그리기만 쉬게 한다) 여기는 매 프레임 그 모습
 * (NekoController.stage)을 읽어 그린다. 누르기도 투명한 2D 무대가 받는다 — 카메라에 맞춰 자리만 바꿔 준다(setPointMap).
 * ctrl 이 없으면 네코가 없는 빈 방: 바뀔 때만 그린다. 방은 정면·모서리 구도를 카메라 버튼으로 오가고, 거실은 정면 하나다(사용자 2026-12-24)
 */
export default function VoxelRoom({ at, ctrl }: { at: RoomPlace; ctrl: NekoController | null }) {
  const ref = useRef<HTMLCanvasElement>(null), [shot, setShot] = useState<Shot>(() => (at === "sidebar" ? readShot() : "front")), shotNow = useRef(shot); shotNow.current = shot;
  const cat = useNekoStore((s) => s.appearance), worn = useWorn(), accent = useAccent(), light = useSkyLight(), weather = useWeatherNow(), fake = useDevTools((s) => s.fakeWeather), pattern = useSettingsStore((s) => s.nekoWallpaper);
  const [dark, setDark] = useState(() => !document.documentElement.classList.contains("light"));
  useEffect(() => { const o = new MutationObserver(() => setDark(!document.documentElement.classList.contains("light"))); o.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] }); return () => o.disconnect(); }, []);
  const wear = useMemo(() => (["bottom", "top"] as const).flatMap((s) => { const g = worn[s]; const c = g && g.wear?.slot === s ? clothOf(g.shape, g.wear.cut, s) : null; return c ? [c] : []; }), [worn]);
  // 머리·목·꼬리에 단 것. 크리스마스 모자도 2D 와 같이(xmasDay)
  const [season, setSeason] = useState(0); useEffect(() => onSeason(() => setSeason((n) => n + 1)), []);
  const gear = useMemo(() => { const w = xmasWear({ head: null, ...Object.fromEntries((["head", "neck", "tail"] as const).map((k) => [k, worn[k]?.shape ?? null])) } as Wear), bare = (q: unknown) => (q && typeof q === "object" && "shape" in q ? (q as { shape: GiftShape }).shape : (q as GiftShape | null)) ?? null; return { head: bare(w.head), neck: bare(w.neck), tail: bare(w.tail) }; }, [worn, season]);
  const kind = fake ? FAKE_WEATHER[fake].kind : weather ? weatherKind(weather.code) : null;
  const look = useMemo(() => ({ dark, pattern, accent: rgb(accent), sky: kind ? { kind, light: Math.round(light.light * 8) / 8, glow: Math.round(light.glow * 8) / 8 } : null }), [dark, pattern, accent, kind, light.light, light.glow]);
  const props = useRef({ cat, wear, gear, accent, look }); props.current = { cat, wear, gear, accent, look };
  const poke = useRef<() => void>(() => {});
  useEffect(() => { poke.current(); }, [cat, wear, accent, look, shot]);

  useEffect(() => {
    const cv = ref.current, view = cv && createVoxelView(cv);
    if (!cv || !view) { voxelFailed(); return; }
    ctrl?.setShown(false); // 2D 는 안 그리고 시간만 흘린다
    const calm = !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches, disc = view.upload(shadowDisc()), kept = new Map<string, Kept>(); let pictures = 0;
    const offPic = onShapeImage(() => { pictures++; ask(); });
    const keep = (id: string, key: string, make: () => Prop | null): Kept | null => {
      const old = kept.get(id); if (old?.key === key) return old;
      if (old) drop(id, old); const prop = make(); if (!prop) return null; const turned = !!old && old.key.includes("|2d|") && key.includes("|vox|");
      const n: Kept = { ...(turned && !calm ? { born: performance.now() } : {}), key, prop, meshes: prop.parts.map((p) => view.upload(p.mesh)), ...(prop.glow ? { halo: view.upload(glowDisc(prop.glow.rgb)) } : {}) }; kept.set(id, n); return n;
    };
    const drop = (id: string, n: Kept) => { n.meshes.forEach((m) => view.free(m)); if (n.halo) view.free(n.halo); kept.delete(id); };
    // 놓일 자리 표시: 가운데가 빈 네모(한 변 2, 가운데 0). 색이 바뀌면 다시
    let marked: { tone: string; mesh: GpuMesh } | null = null;
    const mark = (tone: string) => { if (marked?.tone === tone) return marked.mesh; if (marked) view.free(marked.mesh); const b = new MeshBuilder(), c = rgb(tone), t = 0.12; b.quad([[-1, -1, 0], [1, -1, 0], [1, 1, 0], [-1, 1, 0]], [0, 0, 1], c, 0.2, 2); for (const [x0, y0, x1, y1] of [[-1, -1, 1, -1 + t], [-1, 1 - t, 1, 1], [-1, -1, -1 + t, 1], [1 - t, -1, 1, 1]]) b.quad([[x0, y0, 0.05], [x1, y0, 0.05], [x1, y1, 0.05], [x0, y1, 0.05]], [0, 0, 1], c, 0.85, 2); marked = { tone, mesh: view.upload(b.done()) }; return marked.mesh; };
    let dimmed: { tone: string; mesh: GpuMesh } | null = null;
    const dim = (tone: string) => { if (dimmed?.tone === tone) return dimmed.mesh; if (dimmed) view.free(dimmed.mesh); const b = new MeshBuilder(); b.quad([[-1, -1, 0], [1, -1, 0], [1, 1, 0], [-1, 1, 0]], [0, 0, 1], rgb(tone), 0.16, 2); dimmed = { tone, mesh: view.upload(b.done()) }; return dimmed.mesh; };
    // 방: 무대 크기·벽지·하늘이 바뀔 때만 다시 쌓는다
    let shell: GpuMesh | null = null, sun: GpuMesh | null = null, shellKey = "", room: Room | null = null;
    // 네코
    type Cat = { a: NekoAppearance; wear: readonly Cloth[]; gear: typeof gear; tone: string; on: { head?: GpuMesh; neck?: GpuMesh; tail?: GpuMesh; phones?: GpuMesh }; crown: { y: number; z: number }; m: ReturnType<typeof catMeshes>; up: { body: GpuMesh; head: GpuMesh; drape: GpuMesh[]; tail: GpuMesh[]; legs: GpuMesh[] }; faces: Map<string, GpuMesh>; chain: Chain | null; magic: { w: Wizard; hat: GpuMesh; staff: GpuMesh; spark: GpuMesh; halo: GpuMesh } | null };
    let neko: Cat | null = null;
    const jelly = new Bounce();
    // 네코의 걸음과 보는 쪽(voxel-stroll). rise = 가구 윗면에 맞춘 높이, hang = 손에 든 목덜미까지 옮긴 만큼, pet = 손에 기댄 정도
    const pace = new Stroll(), now3 = { rise: 1, air: 0, g0: NaN, hang: [0, 0, 0] as V3, pet: 0, pats: -1, goal: NaN, at: [NaN, 0, 0] as V3, head: [0, 20, 0] as V3, fold: 0 };
    const say = { up: 0, down: 0, shake: 0, wag: 0, puff: 0 }, wand = { on: 0, tilt: 0 };
    const nekoOf = (): Cat => {
      const { cat: a, wear: w, gear: q, accent: tone } = props.current; if (neko && neko.a === a && neko.wear === w && neko.gear === q && neko.tone === tone) return neko;
      if (neko) [neko.up.body, neko.up.head, ...neko.up.drape, ...neko.up.tail, ...neko.up.legs, ...neko.faces.values(), ...Object.values(neko.on), ...(neko.magic ? [neko.magic.hat, neko.magic.staff, neko.magic.spark, neko.magic.halo] : [])].forEach((m) => m && view.free(m));
      const m = catMeshes(a, w); const put = (d: MeshData | null | undefined) => (d ? view.upload(d) : undefined); setShapeAccent(tone); neko = { a, wear: w, gear: q, tone, m, crown: crownOf(m.head), on: { head: put(q.head && standing("head", q.head)), neck: put(q.neck && aroundNeck(q.neck)), tail: put(q.tail && standing("tail", q.tail)) }, up: { body: view.upload(m.body), head: view.upload(m.head), drape: (m.drape?.rows ?? []).map((g) => view.upload(g)), tail: m.tail.map((t) => view.upload(t)), legs: m.legs.map((l) => view.upload(l)) }, faces: new Map(), chain: null, magic: null }; return neko;
    };
    const wizOf = (n: Cat) => { if (!n.magic) { const w = wizardOf(n.a, n.m.head); n.magic = { w, hat: view.upload(w.hat), staff: view.upload(w.staff), spark: view.upload(w.spark), halo: view.upload(glowDisc(w.glow)) }; } return n.magic; };
    // 누르기: 보이는 물건 위면 2D 에서 그 물건의 같은 자리, 끄는 중이면 물건이 있는 판, 그 밖은 네코가 있는 판에 비춰 읽는다
    let flying: GpuMesh | null = null; // 날아다니는 블록 덩어리(프레임마다 새로)
    // 활동 소품: 엔진이 그린 그림을 네코 둘레만큼 읽어 블록으로 부풀린다. 1초 15번이면 된다(네코와 자리는 매 프레임 따라간다)
    const big = document.createElement("canvas"), small = document.createElement("canvas"), bg = big.getContext("2d"), sg = small.getContext("2d", { willReadFrequently: true });
    const acts = { back: { mesh: null as GpuMesh | null, x: 0 }, front: { mesh: null as GpuMesh | null, x: 0 }, at: -Infinity };
    // 장난감 바구니와 낚싯대(voxel-toys)
    let basket: GpuMesh | null = null; const cubes = new Map<string, GpuMesh>(), cubeOf = (c: readonly [number, number, number]) => { const k = c.join(); let m = cubes.get(k); if (!m) cubes.set(k, (m = view.upload(unitCube(c)))); return m; };
    const basketIn = (r: Room, at2: readonly [number, number]): V3 => [Math.min(r.w / 2 - BASKET.r - 0.5, (at2[0] - r.stage.W / 2) * r.k), 0, r.d - BASKET.r - 2.5], wandZ = (r: Room) => r.d - 1.3; // 꺼낸 막대와 실이 있는 앞뒤 자리
    const toysIn = (r: Room, ink: RGB): Draw[] => {
      const at2 = ctrl?.basket; if (!at2) return []; basket ??= view.upload(basketMesh());
      const st = r.stage, [bx, , z] = basketIn(r, at2), w = ctrl!.wandLine, out: Draw[] = [{ mesh: basket, m: place(bx, 0, z), cast: true }]; if (!w) return out;
      // 막대는 바구니 가운데에서 앞으로 기울어, 늘어진 실이 바구니를 뚫지 않고 앞에 걸린다
      const to = (p: readonly [number, number], dz: number): V3 => [(p[0] - st.W / 2) * r.k + (w.out ? 0 : bx - (at2[0] - st.W / 2) * r.k), Math.max(0.8, (st.floorY - p[1]) * r.k), z + dz], front = BASKET.r + 1.2;
      for (const { part, m } of wandParts(to(w.hand, w.out ? front : 0), to(w.tip, front), w.line.map((p) => to(p, front)))) out.push({ mesh: cubeOf(part === "side" ? ink : WAND_INK[part]), m, cast: part !== "string" });
      return out;
    };
    const readActs = (ms: number, st: NekoStage, k: number, x: number) => {
      if (!ctrl || !bg || !sg || ms - acts.at < 62) return; acts.at = ms; const Q = 3, base = Math.round((st.floorY * k) / ACT_CELL), h = base + 2, per = k / ACT_CELL;
      for (const layer of ["back", "front"] as const) {
        const reach = 300 * st.S, ox = Math.max(0, x - reach), wide = Math.min(st.W, x + reach) - ox, w = Math.max(1, Math.round((wide * k) / ACT_CELL)), a = acts[layer]; if (a.mesh) { view.free(a.mesh); a.mesh = null; } if (big.width !== w * Q || big.height !== h * Q) { big.width = w * Q; big.height = h * Q; small.width = w; small.height = h; }
        if (!ctrl.paintProps(bg, layer, per * Q, ox)) continue; sg.clearRect(0, 0, w, h); sg.drawImage(big, 0, 0, w, h);
        const m = inflate(sg.getImageData(0, 0, w, h).data, w, h, 0, base); if (m) { a.mesh = view.upload(m); a.x = (ox - st.W / 2) * k; }
      }
    };
    const hang = new Map<string, number>(); let hits: { id: string; m: Mat4; b: Bounds; z: number }[] = [], parts: { m: Mat4; d: MeshData; head: boolean }[] = []; // 방금 그린 물건과 네코의 부위(누르기가 이 상자들에 맞는지 본다)
    // 물건 놓기(voxel-place): 가리킨 면을 따라 옮긴다. drag = 지금 든 물건과 잡은 점의 차이, sizes = 물건마다 크기, tops·floorItems·blocks = 얹을 윗면·바닥 물건·가구
    let drag: { id: string; dx: number; dy: number; spot: NekoDecorSpot | null } | null = null, tops: Top[] = [], blocks: Taken[] = [], floorItems: (Taken & { id: string })[] = [], now2: NekoStage | null = null;
    // 가구 끌기: 가장 가까운 칸에 붙고, 찬 칸이면 둘이 바꾼다. furnX = 지금 그린 가로 자리(칸이 바뀌면 미끄러져 간다), landing = 놓았는데 저장이 아직인 것
    let push: { id: string; from: number; to: number; x: number; off: number; x0: number; y0: number; moved: boolean } | null = null, landing: { id: string; from: number; to: number } | null = null, furnHits: { id: string; m: Mat4; b: Bounds }[] = [];
    const furnX = new Map<string, number>(), slotX = (r: Room, i: number) => (furnitureSlots(at, r.stage.W)[i].x - r.stage.W / 2) * r.k, slotNear = (r: Room, x: number) => furnitureSlots(at, r.stage.W).reduce((b, _s, i) => (Math.abs(slotX(r, i) - x) < Math.abs(slotX(r, b) - x) ? i : b), 0);
    const sizes = new Map<string, Size & { h: number; x: number; y: number; z: number }>(), shown = new Map<string, { x: number; y: number; z: number; until: number }>(), mapOf = () => viewIn(cam!, room!.stage.W / room!.stage.H).m;
    const taken = (but: string | null) => [...blocks, ...floorItems.filter((q) => q.id !== but)], NECK = 21;
    /** 네코가 앞뒤로 다닐 수 있는 자리: 가구 앞에서 바닥 끝까지. lane = 지금 가려는 앞뒤 자리 */
    const lanes = (r: Room): [number, number] => [Math.max(30, r.d * 0.42), r.d - 10]; let lane = NaN;
    /** 이 점에 보이는 물건·네코 가운데 가장 앞에 있는 것. 작은 것도 잡히게 둘레를 조금 준다 */
    const gone2 = () => gone || !!morph;
    const look3 = (x: number, y: number): { ray: ReturnType<typeof rayAt>; gift: string | null; part: "head" | "body" | null; z: number } | null => {
      if (!room || !cam) return null; const ray = rayAt(room, mapOf(), x, y); let z = -Infinity, gift: string | null = null, part: "head" | "body" | null = null;
      for (const h of hits) { const q = hitBox(ray, h.m, h.b, 1); if (q !== null && q > z) { z = q; gift = h.id; } }
      if (!gone2()) { // 네코는 보이는 면 그대로. 가장자리에서 놓치지 않게 1px 둘레도 본다
        const at0 = [[0, 0], [1.2, 0], [-1.2, 0], [0, 1.2], [0, -1.2]]; for (const [a, b] of at0) { const r3 = a || b ? rayAt(room, mapOf(), x + a, y + b) : ray; for (const h of parts) { const q = hitMesh(r3, h.m, h.d); if (q !== null && q > z) { z = q; gift = null; part = h.head ? "head" : "body"; } } if (part) break; }
      }
      return { ray, gift, part, z };
    };
    const placer: NekoPlacer = {
      pick: (x, y) => look3(x, y)?.gift ?? null,
      cat: (x, y) => !!look3(x, y)?.part,
      start: (id, x, y) => { const s = sizes.get(id); if (!room || !cam || !s) return; const [bx, by] = toScreen(room, mapOf(), s.x / room.k + room.stage.W / 2, room.stage.floorY - s.y / room.k, s.z); drag = { id, dx: x - bx, dy: y - by, spot: null }; if (!ctrl) stir(id); ask(); },
      move: (x, y) => {
        const s = drag && sizes.get(drag.id); if (!drag || !s || !room || !cam || !now2) return null; const r = room, a = aimAt(r, mapOf(), x - drag.dx, y - drag.dy, s, tops, taken(drag.id)), g = { W: now2.W, floorY: now2.floorY, S: now2.S }, px = a.x / r.k + g.W / 2, u = spotOf(px, g.floorY, s.h, g).u;
        if (a.on === "floor") drag.spot = { surface: "floor", u, z: toDepth(r, a.z, s.hz) };
        else if (a.on === "top") { const t = tops.find((q) => q.fid === a.fid && q.i === a.i)!; drag.spot = { surface: "furniture", u, fid: a.fid, i: a.i, fu: (a.x - t.x0) / Math.max(1e-6, t.x1 - t.x0) }; }
        else drag.spot = { surface: "wall", u, v: Math.max(0, Math.min(1, (hangBottom(r, a.y, s.h, s.tall) + 18 * g.S) / wallSpan(s.h, g))) };
        ask(); return drag.spot;
      },
      furnitureAt: (x, y) => { if (!room || !cam) return null; const ray = rayAt(room, mapOf(), x, y); let z = -Infinity, id: string | null = null; for (const h of furnHits) { const q = hitBox(ray, h.m, h.b); if (q !== null && q > z) { z = q; id = h.id; } } return id; },
      grab: (x, y) => { const id = placer.furnitureAt(x, y), f = id ? useNekoFurniture.getState().items.find((q) => q.id === id) : null, at0 = id ? furnX.get(id) : undefined; if (!id || !f?.place || at0 === undefined || !room || !cam) return false; push = { id, from: f.place.slot, to: f.place.slot, x: at0, off: rayAt(room, mapOf(), x, y).x(18) - at0, x0: x, y0: y, moved: false }; stir(id); return true; },
      slide: (x, y) => { if (!push || !room || !cam) return; if (!push.moved && Math.hypot(x - push.x0, y - push.y0) < 6) return; push.moved = true; push.x = rayAt(room, mapOf(), x, y).x(18) - push.off; push.to = slotNear(room, push.x); ask(); },
      settle: (keep) => { const p = push; push = null; if (keep && p?.moved && p.to !== p.from) { landing = { id: p.id, from: p.from, to: p.to }; void useNekoFurniture.getState().move(p.id, p.to).finally(() => { landing = null; ask(); }); } ask(); },
      end: () => { if (drag) { const was = shown.get(drag.id); if (was) was.until = performance.now() + 500; } drag = null; ask(); },
    };
    let spot: [number, number] | null = null, foot: { x: number; z: number } | null = null; // 마우스의 화면 자리, 가리킨 바닥
    /**
     * 화면의 점 → 엔진이 아는 2D 무대 자리. 네코를 가리키면 2D 네코의 같은 부위(머리·몸), 소품이면 소품이 그려진 판, 바닥이면 그 자리의 가로, 벽이면 벽의 자리.
     * 무엇을 눌렀는지는 placer 가 답하고(cat·pick·furnitureAt) 여기는 자리만 준다
     */
    const point = (px: number, py: number): [number, number] => {
      if (!room || !cam || !now2) return [px, py]; const r = room, m = mapOf(), g = now2.cat, flat = (x: number, y: number): [number, number] => [x / r.k + r.stage.W / 2, r.stage.floorY - y / r.k]; spot = [px, py];
      // 든 네코: 바닥을 가리키면 앞뒤좌우로, 벽을 가리키면 천장까지
      if (ctrl?.held) { const c = carryAt(r, m, px, py, NECK, lanes(r)); lane = c.z; foot = null; return flat(c.x, c.y); }
      const pulled = now2.gifts.find((q) => q.drag && q.id !== drag?.id), swing = !pulled && ctrl?.wandLine?.out, ray0 = rayAt(r, m, px, py);
      if (pulled || swing) { const z = pulled ? sizes.get(pulled.id)?.z ?? r.shelf : wandZ(r); return flat(ray0.x(z), ray0.y(z)); }
      if (g && ctrl && !gone2()) {
        const p = onPanel(ray0, [now3.at[0], now3.at[2]], now3.fold, 11), q: [number, number] = [g.x + p.u / r.k, r.stage.floorY - g.lift - (p.y - now3.at[1]) / r.k]; if (ctrl.hitProp?.(...q)) return q;
      }
      const at3 = look3(px, py)!, tub = ctrl?.basket; if (tub) { const q = hitBox(ray0, place(...basketIn(r, tub)), { lo: [-BASKET.r, 0, -BASKET.r], hi: [BASKET.r, BASKET.h, BASKET.r] }, 0.6); if (q !== null && q > at3.z) return [tub[0], tub[1] - 10 * r.stage.S]; }
      if (at3.part && g) {
        const head = at3.part === "head", [hx, hy] = project(m, r.stage.W, r.stage.H, head ? now3.head : [now3.at[0], now3.at[1] + 9, now3.at[2]]), far = (head ? 24 : 3) * r.stage.S, d = Math.hypot(px - hx, py - hy), k = d > far ? far / d : 1, to = head ? g.head : g.body;
        foot = null; return [to[0] + (px - hx) * k, to[1] + (py - hy) * k];
      }
      if (at3.gift) { foot = null; return flat(ray0.x(at3.z), ray0.y(at3.z)); }
      foot = floorAt(r, m, px, py); if (foot) return [foot.x / r.k + r.stage.W / 2, r.stage.floorY - 1];
      return flat(Math.max(-r.w / 2, Math.min(r.w / 2, ray0.x(0))), Math.max(0, ray0.y(0)));
    };
    /** 엔진이 마우스를 본다고 할 때 입체에서 보는 곳: 화면 앞에 떠 있는 마우스. side = -1 이면 반대쪽(외면) */
    const eyeing = (head: V3, side = 1): V3 => {
      const c = cam!, r = room!, [hx, hy] = project(mapOf(), r.stage.W, r.stage.H, head), per = (2 * c.half) / r.stage.H, [px, py] = spot ?? [hx, hy], a = side < 0 ? (Math.sign(px - hx) || 1) * -30 : (px - hx) * per, u = side < 0 ? 8 : (hy - py) * per, [sy, cy, sp, cp] = [Math.sin(c.yaw), Math.cos(c.yaw), Math.sin(c.pitch), Math.cos(c.pitch)], out = 26;
      return [head[0] + cy * a - sy * sp * u + sy * cp * out, head[1] + cp * u + sp * out, head[2] - sy * a - cy * sp * u + cy * cp * out];
    };
    // 변신(neko/morph): 나갈 때는 먼저 마법사가 되어 제 몸에 마법을 건다(cast 0→1). t 0 = 네코, 1 = 다 흩어짐. 흩어진 뒤에는 자리를 옮길 때까지 안 보인다
    let morph: { dir: "out" | "in"; t: number; cast: number; done: () => void } | null = ctrl && gathers() ? { dir: "in", t: 1, cast: 1, done: gathered } : null, gone = false;
    if (ctrl) setRoomBurst((dir) => new Promise((ok) => { gone = false; morph = { dir, t: dir === "out" ? 0 : 1, cast: dir === "out" ? 0 : 1, done: ok }; ask(); }));
    let seenNow: Draw[] = [], mapNow: Mat4 | null = null; // 방금 그린 것(사진)
    let cam: Cam | null = null, glide: { from: Cam; t: number; to: Shot } | null = null, aimed: Shot = shotNow.current, sized0 = "", last = 0, owed = 0, raf = 0, timer = 0;

    const draw = (ms: number) => {
      raf = 0; const W = cv.clientWidth, H = cv.clientHeight; if (!W || !H) return;
      const dt = last ? Math.min(0.1, (ms - last) / 1000) : 0, t = ms / 1000, { look: L, accent: tone } = props.current; last = ms;
      if (ctrl) { owed += dt; const n = Math.floor(owed * 120) / 120; if (n > 0) { if (morph?.dir !== "out") ctrl.advance(n); owed -= n; } /* 마법을 거는 동안은 그 자리에 멈춘다(앉은 채 미끄러지지 않게) */ }
      // 창 크기를 끄는 중: 엔진이 새 크기를 아직 모르면 먼저 알린다. 옛 자리를 새 방에 그리면 튄다
      if (ctrl) { const s0 = ctrl.stage; if (Math.abs(s0.W - W) >= 1 || Math.abs(s0.H - H) >= 1) ctrl.resize(); }
      const resized = !!sized0 && sized0 !== `${W}|${H}`; sized0 = `${W}|${H}`;
      const live = ctrl?.stage, st = live && live.W > 1 && Math.abs(live.W - W) < 2 && Math.abs(live.H - H) < 2 ? live : { ...emptyStage(at, W, H), ...(live ? { cat: live.cat } : {}) };
      now2 = st as NekoStage; view.resize(W, H, Math.min(2, window.devicePixelRatio || 1)); setShapeAccent(tone);
      const r = roomOf(at, { W, H, S: st.S, floorY: st.floorY }), key = `${W}|${H}|${r.k}|${textOf(L)}`; if (key !== shellKey) { if (shell) view.free(shell); if (sun) view.free(sun); shell = view.upload(roomShell(r, L)); sun = view.upload(roomLight(r, L)); shellKey = key; } room = r;
      // 카메라: 버튼을 누르면 0.7초에 걸쳐 돈다. 방 크기가 바뀌면 그 자리에서 맞춘다
      const aspect = W / H, want = shotNow.current; if (want !== aimed) { if (cam && !calm) glide = { from: cam, t: 0, to: want }; aimed = want; }
      if (glide) { glide.t = Math.min(1, glide.t + dt / 0.7); cam = mixCam(glide.from, camOf(r, glide.to, aspect), glide.t); if (glide.t >= 1) glide = null; } else cam = camOf(r, aimed, aspect);
      ctrl?.repoint?.(); // 마우스는 가만히 있어도 카메라와 네코가 움직인다
      const v = viewIn(cam, aspect), out: Draw[] = [{ mesh: shell!, m: place(0, 0, 0) }], sheer: Draw[] = [{ mesh: sun!, m: place(0, 0, 0) }], seen = new Set<string>(); let moving = !!glide;
      const shade = (x: number, y: number, z: number, rx: number, rz: number) => sheer.push({ mesh: disc, m: shadowAt(x, y, z, rx, rz) });
      const put = (n: Kept, root: Mat4, of: string) => { const still = calm ? null : motionOf(of); propMatrices(n.prop, still, root).forEach((m, i) => out.push({ mesh: n.meshes[i], m, cast: true })); const g = n.prop.glow; if (n.halo && g) { const c = mul(root, place(g.x, g.y, g.z)), s = Math.hypot(root[0], root[1], root[2]); sheer.push({ mesh: n.halo, m: v.face(c[12], c[13], c[14], g.r * s) }); } if (still != null && n.prop.parts.some((p) => p.mv)) moving = true; };
      // 가구: 벽에 등을 붙인다
      const items = useNekoFurniture.getState().items, made = useVoxelMade.getState().made, spots = new Map<string, { x: number; z: number; item: FurnitureItem; fit: number; slotW: number }>();
      blocks = []; furnHits = []; const plan = push?.moved ? push : landing, slide = new Map<string, number>(); const boxes = new Map<string, [number, number]>();
      for (const f of st.furniture) {
        const item = items.find((q) => q.id === f.id); if (!item) continue; let fit = furnitureBox(item.kind, st.S, f.slotW, item.shape).fit || 1; const lit = item.kind !== "lamp" || f.lamp, id = `f:${f.id}`;
        const vox = item.kind === "free" && item.shape ? madeOf(made, item.id, item.shape) : null, n = keep(id, `${item.kind}|${lit}|${tone}|${vox ? "vox" : "2d"}|${item.kind === "free" && item.shape ? textOf(vox ?? item.shape) : ""}`, () => { if (item.kind === "free") return item.shape ? propOf(vox ?? item.shape, "furniture", { title: item.title ?? "", body: item.body }) : null; const base = voxelFurniture(item.kind, "purple"), s = { ...base, parts: base.parts.map((q) => ({ ...q, c: q.c.replace("purple", "accent") as typeof q.c })) }; return propOf(lit ? s : { ...s, glow: undefined }, "furniture"); }); if (!n) continue; seen.add(id);
        if (vox && item.shape) fit *= growOf(n, item.shape, "furniture"); fit *= popOf(n, ms); if (n.born) moving = true; const { min, max } = n.prop, hw = ((max[0] - min[0]) / 2) * fit, base = xIn(r, f.x, hw), mine = push?.moved && push.id === f.id, slot = item.place?.slot ?? -1, goal = mine ? Math.max(hw - r.w / 2, Math.min(r.w / 2 - hw, push!.x)) : plan && slot >= 0 ? (plan.id === f.id ? slotX(r, plan.to) : slot === plan.to ? slotX(r, plan.from) : base) : base;
        const seenX = furnX.get(f.id), x = seenX === undefined || calm || !dt || resized ? goal : seenX + (goal - seenX) * ease(dt, mine ? 24 : 9), z = 1.6 - min[2] * fit + (mine ? 3 : 0), up0 = mine ? 1.8 : 0; furnX.set(f.id, x); slide.set(f.id, x - base); if (Math.abs(goal - x) > 0.05 || mine) moving = true;
        spots.set(f.id, { x, z, item, fit, slotW: f.slotW }); const deep = ((max[2] - min[2]) / 2) * fit; blocks.push({ x, z: z + ((max[2] + min[2]) / 2) * fit, hw: hw * 0.92, hz: deep }); boxes.set(f.id, [z + min[2] * fit, z + max[2] * fit]);
        // 캣휠은 네코가 달릴 때만 돈다(그 밖의 움직이는 부분은 그대로)
        const root = mul(place(x, up0, z), place(-((max[0] + min[0]) / 2) * fit, 0, 0, 0, 0, 0, fit)); furnHits.push({ id: f.id, m: root, b: { lo: min, hi: max } });
        if (item.kind === "wheel") n.prop.parts.forEach((p, i) => out.push({ mesh: n.meshes[i], cast: true, m: p.mv ? mul(root, mul(mul(place(...p.axis), place(0, 0, 0, 0, 0, -f.spin)), place(-p.axis[0], -p.axis[1], -p.axis[2]))) : root })); else put(n, root, f.id);
      }
      for (const id of [...furnX.keys()]) if (!st.furniture.some((f) => f.id === id)) furnX.delete(id);
      // 가구를 끄는 동안: 칸마다 자국을 보이고, 놓일 칸은 진하게
      if (push?.moved) furnitureSlots(at, W).forEach((s, i) => { const wide = Math.min((s.w * r.k) / 2 - 2, 26), hot = i === push!.to; sheer.push({ mesh: hot ? mark(tone) : dim(tone), m: mul(place(slotX(r, i), 0.7, 14), place(0, 0, 0, 0, -Math.PI / 2, 0, [wide, 13, 1])) }); });
      const surface = (on: { fid: string; i: number } | null) => { const f = on && spots.get(on.fid); return f ? { f, ...topOf(f.item, on.i, st.S, f.slotW, r.k, f.fit) } : null; };
      // 선물: 벽 밖으로 안 나가게 반폭만큼 안쪽으로
      tops = holdTops(items, at, W, st.floorY, st.S).flatMap((t) => { const s = surface({ fid: t.fid, i: t.i }), b = boxes.get(t.fid); return s && b ? [{ fid: t.fid, i: t.i, y: (st.floorY - t.y) * r.k * s.y, x0: (t.x0 - W / 2) * r.k, x1: (t.x1 - W / 2) * r.k, z0: b[0], z1: b[1] }] : []; });
      const titles = useNekoGifts.getState().gifts, was = floorItems; if ([...kept.values()].some((n) => n.born)) moving = true; hits = []; floorItems = [];
      for (const d0 of st.gifts) {
        // 끄는 것은 놓일 자리에 그린다(놓으면 그 자리 그대로다)
        const spot = drag?.id === d0.id ? drag.spot : null, d = !spot ? d0 : (() => { const at2 = decorAt({ ...spot, at }, d0.lie ? d0.w : d0.h, { W, floorY: st.floorY, S: st.S, tops: holdTops(items, at, W, st.floorY, st.S) }, d0.lie ? d0.h : d0.w); return { ...d0, x: at2[0], bottom: at2[1], wall: spot.surface === "wall", on: spot.surface === "furniture" ? { fid: spot.fid, i: spot.i } : null, z: spot.surface === "floor" ? spot.z ?? null : null, lie: false, rot: 0, w: d0.lie ? d0.h : d0.w, h: d0.lie ? d0.w : d0.h }; })();
        if (d.hidden) continue; const id = `g:${d.id}`, pic = !!(d.shape as { img?: unknown }).img, flat = pic || !!titles.find((q) => q.id === d.id)?.frame || d.wall;
        const vox = flat ? null : madeOf(made, d.id, d.shape), n = keep(id, `${tone}|${pic ? pictures : ""}|${flat ? "flat" : vox ? "vox" : "2d"}|${textOf(vox ?? d.shape)}`, () => { if (flat) return panelOf(d.shape); const g = titles.find((q) => q.id === d.id); return propOf(vox ?? d.shape, "gift", { title: g?.title ?? "", body: g?.body }); }); if (!n) continue; seen.add(id);
        const { min, max } = n.prop, f = flat ? (d.u * shapeBounds(d.shape).w * r.k) / Math.max(0.1, max[0] - min[0]) : ((d.u * r.k) / SCALE.gift) * (vox ? growOf(n, d.shape, "gift") : 1) * popOf(n, ms), wide = ((max[0] - min[0]) / 2) * f, tall = ((max[1] - min[1]) / 2) * f, hw = d.lie ? tall : wide, hh = d.lie ? wide : tall, hz = ((max[2] - min[2]) / 2) * f, x = xIn(r, d.x, hw + 0.6) + (d.on ? slide.get(d.on.fid) ?? 0 : 0), on = surface(d.on);
        // 벽에 건 것과 바닥에 놓인 것은 앞뒤와 높이 재는 법이 다르다. 걸거나 떼는 순간 튀지 않게 서서히 옮겨 간다. 끄는 동안은 손을 따라 앞쪽 판에 있다
        const hung = +d.wall, at0 = hang.get(id) ?? hung, w = at0 + (hung - at0) * (dt ? ease(dt, 11) : 1); hang.set(id, Math.abs(hung - w) < 0.004 ? hung : w); if (Math.abs(hung - w) > 0.004) moving = true;
        const low = Math.max(0, (st.floorY - d.bottom) * r.k * (on ? on.y : 1)), up = low + (hangY(r, d.bottom, d.h, 2 * hh) - low) * w, near = on ? on.f.z + on.z : d.z != null ? fromDepth(r, d.z, hz) : Math.min(r.d - hz - 1, r.shelf), z1 = near + (hz + 0.3 - near) * w, lift = drag?.id === d.id && !d.wall ? 1.6 : 0, s0 = shown.get(id), soft = !!s0 && !calm && (drag?.id === d.id || ms < s0.until), e = soft && dt ? ease(dt, 20) : 1, z = s0 && dt && !calm ? s0.z + (z1 - s0.z) * (soft ? e : ease(dt, 12)) : z1, turn = -d.rot - (d.lie ? Math.PI / 2 : 0);
        const X1 = soft ? s0.x + (x - s0.x) * e : x, Y1 = soft ? s0.y + (up + lift - s0.y) * e : up; shown.set(id, { x: X1, y: Y1, z, until: s0?.until ?? 0 }); if (soft || Math.abs(z1 - z) > 0.05) moving = true;
        sizes.set(d.id, { hw, hz, tall: 2 * hh, h: d.h, x, y: up, z: z1 }); if (!d.wall && !on && up < 2) floorItems.push({ id: d.id, x, z: z1, hw, hz });
        // 놓일 자리: 바닥·탁자·벽에 포인트 색 자국
        if (drag?.id === d.id && drag.spot) sheer.push({ mesh: mark(tone), m: d.wall ? place(x, up + hh, 0.4, 0, 0, 0, [hw + 1.4, hh + 1.4, 1]) : mul(place(x, on ? up + 0.15 : 0.75, z1), place(0, 0, 0, 0, -Math.PI / 2, 0, [hw + 1.4, hz + 1.4, 1])) });
        const at3 = mul(place(X1, Y1 + hh, z, 0, 0, turn), mul(place(0, -tall, 0), mul(place(0, 0, 0, 0, 0, 0, f), place(-(max[0] + min[0]) / 2, -min[1], -(max[2] + min[2]) / 2)))); put(n, at3, d.id); hits.push({ id: d.id, m: at3, b: { lo: min, hi: max }, z });
        if (w < 0.5 && on) shade(X1, up, z, hw * 1.2, Math.max(hz, hw * 0.5) * 1.3); // 가구 위에서는 발밑 그늘만(드리운 그림자는 바닥과 벽에만 앉는다)
      }
      for (const [id, n] of [...kept]) if (!seen.has(id)) drop(id, n);
      // 네코: 앞뒤 자리·보는 쪽·자세를 부드럽게 옮긴다
      if (st.cat) {
        const c = st.cat, n = nekoOf(), q = now3, first = Number.isNaN(pace.x), on = surface(c.on), box = c.inside ? spots.get(c.inside) : null, x0 = xIn(r, c.x, 9) + (slide.get(c.on?.fid ?? c.inside ?? "") ?? 0), held = c.mode === "grabbed", air = held || c.mode === "air" || c.mode === "fall", dg = first ? 0 : c.gait - q.g0, e = (rate: number) => (first ? 1 : ease(dt, rate));
        if (Number.isNaN(lane)) lane = r.lane; const Z = lanes(r), toy = c.near ? floorItems.find((g) => g.id === c.near) : null, toX = c.to === null ? null : xIn(r, c.to, 9), wave = c.activity === "wand" && !!ctrl?.wandLine?.out;
        // 앞뒤 자리: 갖고 노는 물건·흔드는 낚싯대·따라가는 마우스가 있으면 그쪽으로, 가구로 가면 벽 쪽으로, 그 밖에 걸을 때는 가는 길이 비스듬할 만큼 다른 줄로
        if (toX !== null && !(Math.abs(toX - q.goal) < 2)) { const far = Math.abs(toX - x0); if (c.activity && BY_WALL.has(c.activity)) lane = Z[0]; else if (!c.follow) lane = Math.max(Z[0], Math.min(Z[1], pace.z + (Math.random() * 2 - 1) * 0.9 * far)); } q.goal = toX ?? NaN;
        if (toy) lane = Math.min(Z[1], toy.z + toy.hz * 0.4 + 6); else if (wave) lane = Z[1]; else if (c.follow && foot && spot && Math.abs(spot[1] - project(v.m, W, H, [q.at[0], q.at[1] + 10, q.at[2]])[1]) > 62 * st.S) { /* 네코 키 안쪽 높이를 가리키면 옆에 있는 것이다: 앞뒤로는 안 따라간다(등을 돌리고 뒤로 가 버렸다) */ const dz = foot.z - pace.z, beside = Math.abs(foot.x - x0) > 12 ? 0 : 13; if (Math.hypot(dz, foot.x - x0) > 24) lane = Math.max(Z[0], Math.min(Z[1], foot.z - Math.sign(dz) * beside)); }
        const free = c.mode === "idle" || c.mode === "walk" || (c.mode === "act" && (!!toy || wave)), back = pace.z < Z[0] - 1, aimZ = box ? box.z : on ? on.f.z + on.z : held || toy || wave ? lane : air ? (back ? Z[0] : pace.z) : steer(x0, lane, toX === null ? 0 : Math.sign(toX - x0), floorItems.length ? floorItems : was, Z); if (air && !held && !on) lane = Math.max(lane, Z[0]);
        // 보는 것: 엔진이 고른 것을 입체의 자리로 옮긴다
        const flatAt = ([gx, gy]: readonly [number, number]): V3 => { const u = (gx - c.x) * r.k, up = q.at[1] + (st.floorY - c.lift - gy) * r.k; if (toy || wave) return [q.at[0] + u, up, toy ? toy.z : wandZ(r)]; return [q.at[0] + u * Math.cos(q.fold) + 11 * Math.sin(q.fold), up, q.at[2] - u * Math.sin(q.fold) + 11 * Math.cos(q.fold)]; };
        const seenAt = c.gaze, wins = c.activity === "window" && Array.isArray(seenAt) ? roomWindows(at, W, H).filter((v) => seenAt[0] > v.x - 2 && seenAt[0] < v.x + v.w + 2 && seenAt[1] > v.y - 2 && seenAt[1] < v.y + v.h + 2) : [], pane = wins.length ? (wins[0].x + wins[0].w / 2 - W / 2) * r.k : undefined; // 벽의 창문을 볼 때만(날씨를 모르면 창문을 꺼내 놓고 본다)
        const gaze = first ? null : pane !== undefined ? gazeTo(q.head, [pane, wallY(r, wins[0].y) - paneH(r, wins[0].h) / 2, 0]) : c.gaze === "mouse" ? (spot ? gazeTo(q.head, eyeing(q.head)) : null) : c.gaze === "away" ? gazeTo(q.head, eyeing(q.head, -1)) : c.gaze ? gazeTo(q.head, flatAt(c.gaze)) : { yaw: pace.dir + c.look[0] * 0.2, pitch: -c.look[1] * 0.13 };
        if (resized) pace.x = x0; // 방이 넓어져 옮겨진 것은 걸은 게 아니다
        pace.step(dt, { x: x0, to: toX, lane: aimZ, pace: PACE, slide: held ? 16 : on || box ? 7 : air ? 5 : !free && back ? 4 : null, free, mill: c.mode === "walk" && c.to === null && dg > 0 && dg < 0.5 ? dg * MILL : 0, cam: cam.yaw, turn: c.turn, side: air && !held ? 1.35 : 0.75, face: pane !== undefined && c.mode !== "walk" ? Math.atan2(pane - x0, -pace.z) : null, gaze, stride: catStride(n.m.lift) });
        q.rise += ((on ? on.y : 1) - q.rise) * e(10); q.air += (+air - q.air) * e(10); q.g0 = c.gait; q.fold = pane !== undefined ? 0 : cam.yaw * (1 - pace.walk);
        if (morph && morph.cast < 1) morph.cast = Math.min(1, morph.cast + (dt * 1000) / CAST_MS);
        const [gx, gy] = pace.eye, spell = morph?.dir === "out" ? castAt(morph.cast) : null, calmed = spell ? 1 - spell.sit : 1, y0 = c.lift * r.k * q.rise, still = 1 - pace.walk * +free, pose = { t, sit: Math.max(c.sit * still * (spell ? 0.85 : 1), spell?.sit ?? 0), nap: c.lie * calmed, loaf: c.loaf * calmed * still, walk: pace.walk * calmed, gait: pace.gait, air: q.air, yaw: pace.yaw * calmed, pitch: spell?.nod ?? pace.pitch, still: calm };
        // 든 네코: 목덜미가 손에 온다. 놓으면 그 차이가 금세 사라진다
        const stand = (X: number, Y: number, Z0: number) => (c.rot ? mul(place(X, Y + 14, Z0, pace.dir), mul(place(0, 0, 0, 0, c.rot * 0.8), place(0, -14, 0))) : place(X, Y, Z0, pace.dir));
        { const grip = ctrl?.held, m = stand(x0, y0, pace.z), nape = [0, 16 + n.m.lift, 4], to: V3 = grip ? [(grip[0] - W / 2) * r.k - (m[4] * nape[1] + m[8] * nape[2] + m[12]), (st.floorY - grip[1]) * r.k - (m[5] * nape[1] + m[9] * nape[2] + m[13]), pace.z - (m[6] * nape[1] + m[10] * nape[2] + m[14])] : [0, 0, 0]; for (let a = 0; a < 3; a++) q.hang[a] += (to[a] - q.hang[a]) * e(grip ? 18 : 9); }
        const x = x0 + q.hang[0], y = Math.max(0, y0 + q.hang[1]), z = pace.z + q.hang[2]; q.at = [x, y, z];
        // 꼬리로 하는 말: 바뀔 때 휙 튀지 않게 섞는다
        for (const [k, on] of [["up", c.sign === "up" || c.sign === "quiver" || c.sign === "question" || c.sign === "angry"], ["down", c.sign === "down"], ["shake", c.sign === "quiver"], ["wag", c.sign === "thump"], ["puff", c.sign === "puff" || c.sign === "angry"]] as const) say[k] += (+on - say[k]) * e(k === "puff" ? 12 : 7);
        const M = catPose(pose, n.m, stand(x, y, z)), rest = tailRest(pose, M.hip, n.m.tail.length, say);
        // 쓰다듬기: 머리가 손 쪽으로 기울고 눌린다. 톡 치면 몸이 출렁인다
        if (q.pats < 0) q.pats = c.pats; else if (c.pats !== q.pats) { q.pats = c.pats; if (!calm) jelly.poke(0.4); }
        q.pet += (+(c.lean && !!spot) - q.pet) * e(8); { const side = spot ? Math.max(-1, Math.min(1, (spot[0] - project(v.m, W, H, q.head)[0]) / (28 * st.S))) : 0, a = pace.dir - cam.yaw, p = calm ? 0 : Math.max(-0.08, Math.min(0.16, c.press * 0.4)); if (q.pet > 0.01 || Math.abs(p) > 0.004) M.head = mul(M.head, around([0, 12, 5], place(0, 0, 0, 0, q.pet * (side * Math.sin(a) * 0.2 - 0.1), -q.pet * side * Math.cos(a) * 0.24, [1 + p * 0.5, 1 - p, 1 + p * 0.5]))); }
        { const h = [0, 19, 6]; q.head = [0, 1, 2].map((a) => M.head[4 + a] * h[1] + M.head[8 + a] * h[2] + M.head[12 + a]) as V3; }
        if (y < 1) { if (!n.chain) n.chain = new Chain(rest, [0, ...n.m.tailR.map((w) => w * 0.9)]); else n.chain.step(Math.min(dt, 0.05), rest); } else n.chain = null; // 가구 위에서는 꼬리가 바닥에 안 걸린다
        const tail = tailMatrices(n.chain ? n.chain.p : rest, M.hip); if (say.puff > 0.01) tail.forEach((m, i) => { tail[i] = mul(m, place(0, 0, 0, 0, 0, 0, [1 + say.puff * 0.55, 1 + say.puff * 0.55, 1])); }); const md = spell && spell.sit > 0.4 ? spell.mood : moodOf(c), fk = `${md}|${gx}|${gy}`; if (!calm) jelly.step(dt, { y, air, held, walk: pace.walk, gait: pace.gait, mood: md }); let face = n.faces.get(fk); if (!face) n.faces.set(fk, (face = view.upload(catFace(n.a, md, [gx, gy]))));
        const body: (Draw & { top?: boolean; head?: boolean })[] = [{ mesh: n.up.body, m: M.body }, { mesh: n.up.head, m: M.head, head: true }, { mesh: face, head: true, m: Math.abs(jelly.eye - 1) > 0.01 ? mul(M.head, around([0, 19.2, 0], place(0, 0, 0, 0, 0, 0, [1, jelly.eye, 1]))) : M.head, top: true }, ...n.up.tail.map((m, i) => ({ mesh: m, m: tail[i] })), ...n.up.legs.map((m, i) => ({ mesh: m, m: M.legs[i] })), ...n.up.drape.map((g, i) => ({ mesh: g, m: M.drape[i] }))];
        const hatOff = !!(spell || (c.magic && c.magic.hat)), { on: g3, crown } = n;
        if (g3.head && !hatOff) body.push({ mesh: g3.head, head: true, m: mul(M.head, place(0, crown.y - 6 * 0.308, crown.z)) }); if (g3.neck) body.push({ mesh: g3.neck, m: M.body });
        if (g3.tail) { const i = Math.min(tail.length - 1, Math.floor(tail.length * WEAR_TAIL_AT)); for (const q of [-1, 1]) body.push({ mesh: g3.tail, m: mul(tail[i], mul(place(q * (n.m.tailR[i] + 0.4), 0, -TAIL_STEP / 2, 0, -Math.PI / 2, 0), place(0, 0, 0, (q * Math.PI) / 2))) }); /* 꼬리 양옆에 하나씩: 어느 쪽에서 봐도 보이게 */ }
        if (c.phones > 0.01) { if (!g3.phones) g3.phones = view.upload(phonesOf(rgb(tone), crown)); body.push({ mesh: g3.phones, m: mul(M.head, place(0, 6 * (1 - c.phones), 0, 0, 0, 0, 0.85 + 0.15 * c.phones)) }); }
        // 방에서 부리는 마법(마법 놀이·띄워 옮기기·조명): 변신 때와 같은 모자와 지팡이. 별빛은 소품 그림에 있다
        wand.on += ((c.magic && !spell ? 1 : 0) - wand.on) * e(9); if (c.magic) wand.tilt += (-0.35 - c.magic.aim * 0.9 - wand.tilt) * e(12);
        if (wand.on > 0.02 && !spell) { const g = wizOf(n), [hx, hy, hz] = g.w.at, k = wand.on, dir = c.turn < 0 ? -1 : 1; if (!g3.head || c.magic?.hat) body.push({ mesh: g.hat, m: mul(M.head, place(hx, hy + 6 * (1 - k), hz, 0, 0, 0, k)) }); body.push({ mesh: g.staff, m: mul(place(x, y, z), place(dir * 14, 17, 9, 0, 0, dir * wand.tilt, k)) }); }
        // 마법사: 모자는 머리에, 지팡이와 별빛은 네코 둘레에. 흩어질 때 모자와 지팡이도 같이 블록이 된다
        if (spell) {
          const g = wizOf(n), s = spell.staff, [hx, hy, hz] = g.w.at, around = place(x, y, z);
          if (spell.hat > 0) body.push({ mesh: g.hat, m: mul(M.head, place(hx, hy + spell.drop, hz, 0, 0, 0, spell.hat)) });
          if (s.size > 0) { const m = mul(around, place(s.x, s.y, s.z, 0, 0, s.tilt, s.size)); body.push({ mesh: g.staff, m }); if (morph && morph.t < 0.1) sheer.push({ mesh: g.halo, m: v.face(m[4] * 12 + m[12], m[5] * 12 + m[13], m[6] * 12 + m[14], 9 * s.size) }); }
          const left = 1 - Math.min(1, (morph?.t ?? 0) * 3); if (left > 0) for (const e of spell.sparks) out.push({ mesh: g.spark, m: mul(around, place(e.x, e.y, e.z, t * 3, 0, 0, e.size * left)) });
          if (spell.flash * left > 0.02) sheer.push({ mesh: g.halo, m: v.face(x, y + 15, z + 12, 34 * spell.flash * (0.6 + 0.4 * left)) });
        }
        if (jelly.alive) { const W3 = jelly.frame(x, y, z); for (const b of body) b.m = mul(W3, b.m); }
        parts = body.map((b) => ({ m: b.m, d: b.mesh.data, head: !!b.head }));
        if (live && !morph && !gone) { readActs(ms, live, r.k, c.x); const fold = place(x, y - c.lift * r.k, z, q.fold); for (const [a, far] of [[acts.back, -13], [acts.front, 11]] as const) if (a.mesh) out.push({ mesh: a.mesh, m: mul(fold, place(a.x - (c.x - st.W / 2) * r.k, 0, far)) }); out.push(...toysIn(r, rgb(tone))); }
        if (morph && morph.cast >= 1) {
          const go = morph; go.t = Math.max(0, Math.min(1, go.t + ((go.dir === "out" ? 1 : -1) * dt * 1000) / BURST_MS));
          if (flying) view.free(flying); out.push({ mesh: (flying = view.upload(burstMesh(cubesOf(body.map((b) => ({ data: b.mesh.data, m: b.m, top: b.top }))), go.t))), m: place(0, 0, 0), cast: true }); const k = 1 - go.t; if (k > 0.1 && on && !air) shade(x, y, z - 1, 12 * k, 13 * k);
          if (go.t === (go.dir === "out" ? 1 : 0)) { gone = go.dir === "out"; morph = null; go.done(); }
        } else if (!gone) { out.push(...body.map((b) => ({ ...b, cast: true }))); if (on && !air) shade(x, y, z - 1, 12, 13); }
        moving = true;
      } else parts = [];
      view.draw(v.m, (seenNow = [...out, ...sheer]), sunOf(room)); mapNow = v.m;
      const z = st.cat ? pace.z : r.lane; setVoxelMap(at, {
        placer, toStage: point, toScreen: (px, py) => toScreen(r, v.m, px, py, z), pointer: () => spot,
        corner: (id) => { const h = hits.find((q) => q.id === id) ?? furnHits.find((q) => q.id === id); if (!h) return null; const b = screenBox(v.m, W, H, h.m, h.b); return [b.x1, b.y0]; },
        head: () => { if (!st.cat) return null; const [x, y] = project(v.m, W, H, now3.head); return { x, y, r: (11 * H) / (2 * cam!.half) }; },
      });
      if (moving) next(ms, st.cat?.mode === "lie" ? 15 : 30); else last = 0;
    };
    /**
     * 사진첩(nekoPhotos): 방에 보이는 그대로, 네코 둘레만. 방금 그린 것을 또렷하게 한 번 더 그려 옮기고 바로 되돌린다(화면엔 안 비친다).
     * 변신 중이면 안 찍는다. 창밖 구경은 창이 들어오게 넓게
     */
    const photo = (max: number): string | null => {
      const c = ctrl?.stage.cat, W = cv.clientWidth, H = cv.clientHeight; if (!c || !mapNow || morph || gone || !W || !H || Number.isNaN(now3.at[0])) return null;
      const m = mapNow, at = (x: number, y: number) => { const q = (n: number) => m[n] * x + m[4 + n] * y + m[8 + n] * now3.at[2] + m[12 + n], w = q(3) || 1; return [((q(0) / w + 1) / 2) * W, ((1 - q(1) / w) / 2) * H]; };
      const up = now3.at[1], [px, py] = at(now3.at[0], up + CAT_H * 0.55), u = Math.abs(at(now3.at[0], up + CAT_H * 1.55)[1] - py), wide = c.activity === "window" ? 1.6 : 1, w = Math.min(W, 1.9 * u * wide), h = Math.min(H, 1.52 * u * wide), x0 = Math.max(0, Math.min(W - w, px - w / 2)), y0 = Math.max(0, Math.min(H - h, py - h * 0.55));
      const dpr = Math.min(2, window.devicePixelRatio || 1), q = Math.max(dpr, Math.min(5, max / Math.max(w, h))), k = Math.min(1, max / (Math.max(w, h) * q)), shot = document.createElement("canvas"), g = shot.getContext("2d"); if (!g) return null; shot.width = Math.round(w * q * k); shot.height = Math.round(h * q * k);
      view.resize(W, H, q); view.draw(m, seenNow, sunOf(room)); g.imageSmoothingQuality = "high"; g.filter = cv.style.filter || "none"; g.drawImage(cv, x0 * q, y0 * q, w * q, h * q, 0, 0, shot.width, shot.height); view.resize(W, H, dpr); view.draw(m, seenNow, sunOf(room)); return shot.toDataURL("image/png");
    };
    // 네코가 있으면 1초 30장(누워 자면 15장), 빈 방은 바뀔 때만
    const next = (ms: number, fps: number) => { if (raf || timer) return; const wait = 1000 / fps - (performance.now() - ms) - 8; if (wait > 8) timer = window.setTimeout(() => { timer = 0; raf = requestAnimationFrame(draw); }, wait); else raf = requestAnimationFrame(draw); };
    function ask() { if (!raf && !timer) raf = requestAnimationFrame(draw); }
    poke.current = ask; ask();
    // 크기가 바뀌면 그 자리에서 바로 그린다: 다음 프레임까지 미루면 옛 그림이 새 크기로 늘어나 물건이 커졌다 작아졌다 했다
    const ro = new ResizeObserver(() => { if (raf === -1) return; cancelAnimationFrame(raf); clearTimeout(timer); raf = timer = 0; draw(performance.now()); }); ro.observe(cv);
    void useVoxelMade.getState().load(); const offs = [offPic, onStir(ask), useNekoGifts.subscribe(ask), useNekoFurniture.subscribe(ask), useVoxelMade.subscribe(ask)], wake = () => { last = 0; ask(); };
    document.addEventListener("visibilitychange", wake); cv.addEventListener("webglcontextrestored", ask);
    ctrl?.setPointMap(point); ctrl?.setPlacer(placer); ctrl?.setSnapWhole(photo);
    return () => {
      cancelAnimationFrame(raf); clearTimeout(timer); raf = timer = -1; ro.disconnect(); offs.forEach((f) => f()); document.removeEventListener("visibilitychange", wake); cv.removeEventListener("webglcontextrestored", ask);
      poke.current = () => {}; if (ctrl) setRoomBurst(null); setVoxelMap(at, null); ctrl?.setPointMap(null); ctrl?.setPlacer(null); ctrl?.setSnapWhole(null); ctrl?.setShown(true); view.destroy();
    };
  }, [at, ctrl]);

  const flip = () => { const n: Shot = shot === "front" ? "corner" : "front"; setShot(n); try { localStorage.setItem(SHOT_KEY, n); } catch { /* 못 적으면 이번만 */ } };
  return (
    <>
      <canvas ref={ref} className="neko-slot__voxel" aria-hidden="true" style={{ filter: light.light < 1 ? `brightness(${(0.74 + 0.26 * light.light).toFixed(3)})` : undefined }} />
      {at === "sidebar" && <button type="button" className="neko-slot__cam" onClick={flip} title={shot === "front" ? "모서리에서 보기" : "정면에서 보기"} aria-label={shot === "front" ? "모서리에서 보기" : "정면에서 보기"}><Camera size={13} strokeWidth={2} /></button>}
    </>
  );
}
