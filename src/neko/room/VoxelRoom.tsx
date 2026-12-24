import { useEffect, useMemo, useRef, useState } from "react";
import { Camera } from "lucide-react";
import { decorAt, decorDims, decorK, furnitureSlots } from "../engine/decor-draw";
import { furnitureBox, furnitureSurfaces } from "../engine/furniture-art";
import { drawShape, motionNow, onShapeImage, setShapeAccent, shapeBounds, type GiftShape } from "../engine/gift-shape";
import type { NekoAppearance, NekoController, NekoStage } from "../engine/neko-engine";
import { stageS } from "../engine/stage-scale";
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
import { catFace, catMeshes, catPose, catStride, tailMatrices, tailRest, type CatMood } from "../voxel/voxel-cat";
import { FURNITURE_SPOTS, voxelFurniture } from "../voxel/voxel-furniture";
import { createVoxelView, mul, place, type Draw, type GpuMesh, type Mat4 } from "../voxel/voxel-gl";
import { Grid } from "../voxel/voxel-grid";
import { meshOf } from "../voxel/voxel-mesh";
import { Chain } from "../voxel/voxel-physics";
import { SCALE, glowDisc, propMatrices, propOf, shadowAt, shadowDisc, type Prop } from "../voxel/voxel-prop";
import { camOf, mixCam, roomOf, roomShell, toScreen, toStage, viewIn, wallY, xIn, type Cam, type RGB, type Room, type RoomPlace, type Shot } from "../voxel/voxel-room";
import { clothOf, type Cloth } from "../voxel/voxel-wear";
import { BURST_MS, burstMesh, cubesOf } from "../voxel/voxel-burst";
import { gathered, gathers, setRoomBurst, setVoxelMap, voxelFailed } from "./voxelRoomOn";

const SHOT_KEY = "neko_room_shot";
const readShot = (): Shot => { try { return localStorage.getItem(SHOT_KEY) === "corner" ? "corner" : "front"; } catch { return "front"; } };
const rgb = (hex: string): RGB => { const n = parseInt((hex || "#8b5cf6").slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const TAU = Math.PI * 2, K = SCALE.furniture, ease = (dt: number, rate: number) => 1 - Math.exp(-dt * rate);

/** 엔진이 이 방에 없을 때(네코가 다른 자리에 있다) 선물함·가구 스토어에서 읽은 빈 방 */
export function emptyStage(at: RoomPlace, W: number, H: number): Omit<NekoStage, "cat"> & { cat: null } {
  const floorY = H - 6, S = stageS(W, floorY, at), furn = useNekoFurniture.getState().items, slots = furnitureSlots(at, W), g = { W, floorY, S, tops: holdTops(furn, at, W, floorY, S) };
  return {
    W, H, S, floorY, cat: null,
    gifts: decorItems(useNekoGifts.getState().gifts, at).map((d) => {
      const { w, h, u } = decorDims(d.shape, decorK(d.shape, d.size, d.scale, at, g).k, S), lie = !!d.frame && d.surface === "floor", [x, bottom] = decorAt(d, h, g, w);
      return { id: d.id, shape: d.shape, x, bottom: lie ? floorY : bottom, w: lie ? h : w, h: lie ? w : h, u, rot: "rot" in d ? d.rot ?? 0 : 0, hidden: false, drag: false, wall: d.surface === "wall", lie, on: d.surface === "furniture" && d.fid ? { fid: d.fid, i: d.i ?? 0 } : null };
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
const moodOf = (c: NonNullable<NekoStage["cat"]>): CatMood => c.expr === "happy" || c.expr === "nyang" || c.smile > 0.5 ? "happy" : c.lid > 0.72 ? "sleep" : c.expr === "surprised" ? "wow" : c.expr === "sleepy" || c.lid > 0.35 ? "sleepy" : "basic";
/** 가구 윗면이 2D 에서보다 얼마나 높은가. 네코와 물건을 복셀 가구의 윗면에 딱 올리는 배율 */
const topOf = (f: FurnitureItem | undefined, i: number, S: number, slotW: number, k: number, fit: number) => {
  if (!f || f.kind === "free") return { y: 1, z: 0 };
  const flat = furnitureSurfaces(f.kind, S, slotW)[i]?.y, spots = FURNITURE_SPOTS[f.kind], spot = spots[Math.min(i, spots.length - 1)]; return flat && spot ? { y: (spot.y * K * fit) / (flat * k), z: spot.z * K * fit } : { y: 1, z: 0 };
};

/** 모양이 바뀌었는지 견줄 글. 매 프레임 다시 적지 않게 모양마다 한 번만 */
const texts = new WeakMap<object, string>(), textOf = (o: object): string => { let t = texts.get(o); if (t === undefined) texts.set(o, (t = JSON.stringify(o))); return t; };
type Kept = { key: string; prop: Prop; meshes: GpuMesh[]; halo?: GpuMesh };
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
  const kind = fake ? FAKE_WEATHER[fake].kind : weather ? weatherKind(weather.code) : null;
  const look = useMemo(() => ({ dark, pattern, accent: rgb(accent), sky: kind ? { kind, light: Math.round(light.light * 8) / 8, glow: Math.round(light.glow * 8) / 8 } : null }), [dark, pattern, accent, kind, light.light, light.glow]);
  const props = useRef({ cat, wear, accent, look }); props.current = { cat, wear, accent, look };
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
      if (old) drop(id, old); const prop = make(); if (!prop) return null;
      const n: Kept = { key, prop, meshes: prop.parts.map((p) => view.upload(p.mesh)), ...(prop.glow ? { halo: view.upload(glowDisc(prop.glow.rgb)) } : {}) }; kept.set(id, n); return n;
    };
    const drop = (id: string, n: Kept) => { n.meshes.forEach((m) => view.free(m)); if (n.halo) view.free(n.halo); kept.delete(id); };
    // 방: 무대 크기·벽지·하늘이 바뀔 때만 다시 쌓는다
    let shell: GpuMesh | null = null, shellKey = "", room: Room | null = null;
    // 네코
    type Cat = { a: NekoAppearance; wear: readonly Cloth[]; m: ReturnType<typeof catMeshes>; up: { body: GpuMesh; head: GpuMesh; drape: GpuMesh[]; tail: GpuMesh[]; legs: GpuMesh[] }; faces: Map<string, GpuMesh>; chain: Chain | null };
    let neko: Cat | null = null;
    const now3 = { z: 52, rise: 1, dir: 0, walk: 0, air: 0, yaw: 0, gait: 0, x: NaN, g0: NaN, amp: 0.8 };
    const nekoOf = (): Cat => {
      const { cat: a, wear: w } = props.current; if (neko && neko.a === a && neko.wear === w) return neko;
      if (neko) [neko.up.body, neko.up.head, ...neko.up.drape, ...neko.up.tail, ...neko.up.legs, ...neko.faces.values()].forEach((m) => m && view.free(m));
      const m = catMeshes(a, w); neko = { a, wear: w, m, up: { body: view.upload(m.body), head: view.upload(m.head), drape: (m.drape?.rows ?? []).map((g) => view.upload(g)), tail: m.tail.map((t) => view.upload(t)), legs: m.legs.map((l) => view.upload(l)) }, faces: new Map(), chain: null }; return neko;
    };
    // 누르기: 보이는 물건 위면 2D 에서 그 물건의 같은 자리, 끄는 중이면 물건이 있는 판, 그 밖은 네코가 있는 판에 비춰 읽는다
    let flying: GpuMesh | null = null; // 날아다니는 블록 덩어리(프레임마다 새로)
    const hang = new Map<string, number>(); let hits: { x0: number; x1: number; y0: number; y1: number; box: { x: number; y: number; w: number; h: number } }[] = [], held = false;
    const point = (px: number, py: number): [number, number] => {
      if (!room || !cam) return [px, py]; const m = viewIn(cam, room.stage.W / room.stage.H).m; if (held) return toStage(room, m, px, py, room.shelf);
      const body = toStage(room, m, px, py, now3.z); if (ctrl?.hit(...body)) return body; // 네코가 앞이다
      for (let i = hits.length - 1; i >= 0; i--) { const h = hits[i]; if (px >= h.x0 && px <= h.x1 && py >= h.y0 && py <= h.y1) return [h.box.x + ((px - h.x0) / (h.x1 - h.x0)) * h.box.w, h.box.y + ((py - h.y0) / (h.y1 - h.y0)) * h.box.h]; }
      return body;
    };
    // 변신(neko/morph): t 0 = 네코, 1 = 다 흩어짐. 흩어진 뒤에는 자리를 옮길 때까지 안 보인다
    let morph: { dir: "out" | "in"; t: number; done: () => void } | null = ctrl && gathers() ? { dir: "in", t: 1, done: gathered } : null, gone = false;
    if (ctrl) setRoomBurst((dir) => new Promise((ok) => { gone = false; morph = { dir, t: dir === "out" ? 0 : 1, done: ok }; ask(); }));
    let cam: Cam | null = null, glide: { from: Cam; t: number; to: Shot } | null = null, aimed: Shot = shotNow.current, last = 0, owed = 0, raf = 0, timer = 0;

    const draw = (ms: number) => {
      raf = 0; const W = cv.clientWidth, H = cv.clientHeight; if (!W || !H) return;
      const dt = last ? Math.min(0.1, (ms - last) / 1000) : 0, t = ms / 1000, { look: L, accent: tone } = props.current; last = ms;
      if (ctrl) { owed += dt; const n = Math.floor(owed * 120) / 120; if (n > 0) { ctrl.advance(n); owed -= n; } }
      const live = ctrl?.stage, st = live && live.W > 1 && Math.abs(live.W - W) < 2 && Math.abs(live.H - H) < 2 ? live : { ...emptyStage(at, W, H), ...(live ? { cat: live.cat } : {}) };
      view.resize(W, H, Math.min(2, window.devicePixelRatio || 1)); setShapeAccent(tone);
      const r = roomOf(at, { W, H, S: st.S, floorY: st.floorY }), key = `${W}|${H}|${r.k}|${textOf(L)}`; if (key !== shellKey) { if (shell) view.free(shell); shell = view.upload(roomShell(r, L)); shellKey = key; } room = r;
      // 카메라: 버튼을 누르면 0.7초에 걸쳐 돈다. 방 크기가 바뀌면 그 자리에서 맞춘다
      const aspect = W / H, want = shotNow.current; if (want !== aimed) { if (cam && !calm) glide = { from: cam, t: 0, to: want }; aimed = want; }
      if (glide) { glide.t = Math.min(1, glide.t + dt / 0.7); cam = mixCam(glide.from, camOf(r, glide.to, aspect), glide.t); if (glide.t >= 1) glide = null; } else cam = camOf(r, aimed, aspect);
      const v = viewIn(cam, aspect), out: Draw[] = [{ mesh: shell!, m: place(0, 0, 0) }], sheer: Draw[] = [], still = calm ? null : motionNow(), seen = new Set<string>(); let moving = !!glide;
      const shade = (x: number, y: number, z: number, rx: number, rz: number) => sheer.push({ mesh: disc, m: shadowAt(x, y, z, rx, rz) });
      const put = (n: Kept, root: Mat4) => { propMatrices(n.prop, still, root).forEach((m, i) => out.push({ mesh: n.meshes[i], m })); const g = n.prop.glow; if (n.halo && g) { const c = mul(root, place(g.x, g.y, g.z)), s = Math.hypot(root[0], root[1], root[2]); sheer.push({ mesh: n.halo, m: v.face(c[12], c[13], c[14], g.r * s) }); } if (still != null && n.prop.parts.some((p) => p.mv)) moving = true; };
      // 가구: 벽에 등을 붙인다
      const items = useNekoFurniture.getState().items, spots = new Map<string, { x: number; z: number; item: FurnitureItem; fit: number; slotW: number }>();
      for (const f of st.furniture) {
        const item = items.find((q) => q.id === f.id); if (!item) continue; const fit = furnitureBox(item.kind, st.S, f.slotW, item.shape).fit || 1, lit = item.kind !== "lamp" || f.lamp, id = `f:${f.id}`;
        const n = keep(id, `${item.kind}|${lit}|${tone}|${item.kind === "free" && item.shape ? textOf(item.shape) : ""}`, () => { if (item.kind === "free") return item.shape ? propOf(item.shape, "furniture", { title: item.title ?? "", body: item.body }) : null; const base = voxelFurniture(item.kind, "purple"), s = { ...base, parts: base.parts.map((q) => ({ ...q, c: q.c.replace("purple", "accent") as typeof q.c })) }; return propOf(lit ? s : { ...s, glow: undefined }, "furniture"); }); if (!n) continue; seen.add(id);
        const { min, max } = n.prop, hw = ((max[0] - min[0]) / 2) * fit, x = xIn(r, f.x, hw), z = 1.6 - min[2] * fit; spots.set(f.id, { x, z, item, fit, slotW: f.slotW });
        // 캣휠은 네코가 달릴 때만 돈다(그 밖의 움직이는 부분은 그대로)
        const root = mul(place(x, 0, z), place(-((max[0] + min[0]) / 2) * fit, 0, 0, 0, 0, 0, fit));
        if (item.kind === "wheel") n.prop.parts.forEach((p, i) => out.push({ mesh: n.meshes[i], m: p.mv ? mul(root, mul(mul(place(...p.axis), place(0, 0, 0, 0, 0, -f.spin)), place(-p.axis[0], -p.axis[1], -p.axis[2]))) : root })); else put(n, root);
        shade(x, 0, z + ((max[2] + min[2]) / 2) * fit, hw * 1.12, ((max[2] - min[2]) / 2) * fit * 1.15);
      }
      const surface = (on: { fid: string; i: number } | null) => { const f = on && spots.get(on.fid); return f ? { f, ...topOf(f.item, on.i, st.S, f.slotW, r.k, f.fit) } : null; };
      // 선물: 벽 밖으로 안 나가게 반폭만큼 안쪽으로
      const titles = useNekoGifts.getState().gifts; hits = []; held = false;
      for (const d of st.gifts) {
        if (d.hidden) continue; const id = `g:${d.id}`, pic = !!(d.shape as { img?: unknown }).img, flat = pic || !!titles.find((q) => q.id === d.id)?.frame || d.wall;
        const n = keep(id, `${tone}|${pic ? pictures : ""}|${flat}|${textOf(d.shape)}`, () => { if (flat) return panelOf(d.shape); const g = titles.find((q) => q.id === d.id); return propOf(d.shape, "gift", { title: g?.title ?? "", body: g?.body }); }); if (!n) continue; seen.add(id);
        const { min, max } = n.prop, f = flat ? (d.u * shapeBounds(d.shape).w * r.k) / Math.max(0.1, max[0] - min[0]) : (d.u * r.k) / SCALE.gift, wide = ((max[0] - min[0]) / 2) * f, tall = ((max[1] - min[1]) / 2) * f, hw = d.lie ? tall : wide, hh = d.lie ? wide : tall, hz = ((max[2] - min[2]) / 2) * f, x = xIn(r, d.x, hw + 0.6), on = surface(d.on);
        // 벽에 건 것과 바닥에 놓인 것은 앞뒤와 높이 재는 법이 다르다. 걸거나 떼는 순간 튀지 않게 서서히 옮겨 간다. 끄는 동안은 손을 따라 앞쪽 판에 있다
        const hung = +(d.wall && !d.drag), at0 = hang.get(id) ?? hung, w = at0 + (hung - at0) * (dt ? ease(dt, 11) : 1); hang.set(id, Math.abs(hung - w) < 0.004 ? hung : w); if (Math.abs(hung - w) > 0.004) moving = true;
        const low = Math.max(0, (st.floorY - d.bottom) * r.k * (on ? on.y : 1)), up = low + (wallY(r, d.bottom) - low) * w, near = on ? on.f.z + on.z : Math.min(r.d - hz - 1, r.shelf), z = near + (hz + 0.3 - near) * w, turn = -d.rot - (d.lie ? Math.PI / 2 : 0);
        put(n, mul(place(x, up + hh, z, 0, 0, turn), mul(place(0, -tall, 0), mul(place(0, 0, 0, 0, 0, 0, f), place(-(max[0] + min[0]) / 2, -min[1], -(max[2] + min[2]) / 2)))));
        if (w < 0.5) { const y = on ? up : 0, far = Math.max(0.45, 1 - (on ? 0 : up) / 90); shade(x, y, z, hw * 1.2 * far, Math.max(hz, hw * 0.5) * 1.3 * far); }
        const p = [[-hw, 0], [hw, 0], [-hw, 2 * hh], [hw, 2 * hh]].map(([a, b]) => { const q = [x + a, up + b, z], c = (e: number) => v.m[e] * q[0] + v.m[4 + e] * q[1] + v.m[8 + e] * q[2] + v.m[12 + e]; return [((c(0) + 1) / 2) * W, ((1 - c(1)) / 2) * H]; }), X = p.map((q) => q[0]), Y = p.map((q) => q[1]);
        hits.push({ x0: Math.min(...X), x1: Math.max(...X), y0: Math.min(...Y), y1: Math.max(...Y), box: { x: d.x - d.w / 2, y: d.bottom - d.h, w: d.w, h: d.h } }); if (d.drag) held = true;
      }
      for (const [id, n] of [...kept]) if (!seen.has(id)) drop(id, n);
      // 네코: 앞뒤 자리·보는 쪽·자세를 부드럽게 옮긴다
      if (st.cat) {
        const c = st.cat, n = nekoOf(), q = now3, first = Number.isNaN(q.x), on = surface(c.on), box = c.inside ? spots.get(c.inside) : null, x = xIn(r, c.x, 9), air = c.mode === "air" || c.mode === "fall" || c.mode === "grabbed", step = first ? 0 : x - q.x, dg = first ? 0 : c.gait - q.g0, e = (rate: number) => (first ? 1 : ease(dt, rate));
        q.z += ((box ? box.z : on ? on.f.z + on.z : r.lane) - q.z) * e(7); q.rise += ((on ? on.y : 1) - q.rise) * e(10); const go = Math.abs(dg) > 1e-4 && Math.abs(dg) < 0.5; q.walk += (+(go && !air) - q.walk) * e(9); q.air += (+air - q.air) * e(10);
        q.gait += Math.abs(step) > 0.01 && Math.abs(step) < 12 ? (Math.abs(step) * TAU) / catStride(n.m.lift) : go ? Math.abs(dg) * TAU : 0; q.amp += ((go || air ? 1.35 : 0.75) - q.amp) * e(6); q.dir = cam.yaw * (1 - q.walk * 0.6) + c.turn * q.amp; q.x = x; q.g0 = c.gait;
        const gx = Math.abs(c.look[0]) > 1.6 ? Math.sign(c.look[0]) : 0, gy = Math.abs(c.look[1]) > 2 ? Math.sign(c.look[1]) : 0; q.yaw += ((go ? 0 : gx * 0.28) - q.yaw) * e(5);
        const y = c.lift * r.k * q.rise, pose = { t, sit: c.sit, nap: c.lie, loaf: c.loaf, walk: q.walk, gait: q.gait, air: q.air, yaw: q.yaw, still: calm };
        const root = c.rot ? mul(place(x, y + 14, q.z, q.dir), mul(place(0, 0, 0, 0, c.rot * 0.8), place(0, -14, 0))) : place(x, y, q.z, q.dir), M = catPose(pose, n.m, root), rest = tailRest(pose, M.hip, n.m.tail.length);
        if (y < 1) { if (!n.chain) n.chain = new Chain(rest, [0, ...n.m.tailR.map((w) => w * 0.9)]); else n.chain.step(Math.min(dt, 0.05), rest); } else n.chain = null; // 가구 위에서는 꼬리가 바닥에 안 걸린다
        const tail = tailMatrices(n.chain ? n.chain.p : rest, M.hip), md = moodOf(c), fk = `${md}|${gx}|${gy}`; let face = n.faces.get(fk); if (!face) n.faces.set(fk, (face = view.upload(catFace(n.a, md, [gx, gy]))));
        const body: (Draw & { top?: boolean })[] = [{ mesh: n.up.body, m: M.body }, { mesh: n.up.head, m: M.head }, { mesh: face, m: M.head, top: true }, ...n.up.tail.map((m, i) => ({ mesh: m, m: tail[i] })), ...n.up.legs.map((m, i) => ({ mesh: m, m: M.legs[i] })), ...n.up.drape.map((g, i) => ({ mesh: g, m: M.drape[i] }))];
        if (morph) {
          const go = morph; go.t = Math.max(0, Math.min(1, go.t + ((go.dir === "out" ? 1 : -1) * dt * 1000) / BURST_MS));
          if (flying) view.free(flying); out.push({ mesh: (flying = view.upload(burstMesh(cubesOf(body.map((b) => ({ data: b.mesh.data, m: b.m, top: b.top }))), go.t))), m: place(0, 0, 0) }); const k = 1 - go.t; if (k > 0.1) shade(x, on && !air ? y : 0, q.z - 1, 12 * k, 13 * k);
          if (go.t === (go.dir === "out" ? 1 : 0)) { gone = go.dir === "out"; morph = null; go.done(); }
        } else if (!gone) { out.push(...body); shade(x, on && !air ? y : 0, q.z - 1, 12, 13); }
        moving = true;
      }
      view.draw(v.m, [...out, ...sheer]);
      const z = st.cat ? now3.z : r.lane; setVoxelMap(at, { toStage: point, toScreen: (px, py) => toScreen(r, v.m, px, py, z) });
      if (moving) next(ms, st.cat?.mode === "lie" ? 15 : 30); else last = 0;
    };
    // 네코가 있으면 1초 30장(누워 자면 15장), 빈 방은 바뀔 때만
    const next = (ms: number, fps: number) => { if (raf || timer) return; const wait = 1000 / fps - (performance.now() - ms) - 8; if (wait > 8) timer = window.setTimeout(() => { timer = 0; raf = requestAnimationFrame(draw); }, wait); else raf = requestAnimationFrame(draw); };
    function ask() { if (!raf && !timer) raf = requestAnimationFrame(draw); }
    poke.current = ask; ask();
    const ro = new ResizeObserver(ask); ro.observe(cv);
    const offs = [offPic, useNekoGifts.subscribe(ask), useNekoFurniture.subscribe(ask)], wake = () => { last = 0; ask(); };
    document.addEventListener("visibilitychange", wake); cv.addEventListener("webglcontextrestored", ask);
    ctrl?.setPointMap(point);
    return () => {
      cancelAnimationFrame(raf); clearTimeout(timer); raf = timer = -1; ro.disconnect(); offs.forEach((f) => f()); document.removeEventListener("visibilitychange", wake); cv.removeEventListener("webglcontextrestored", ask);
      poke.current = () => {}; if (ctrl) setRoomBurst(null); setVoxelMap(at, null); ctrl?.setPointMap(null); ctrl?.setShown(true); view.destroy();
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
