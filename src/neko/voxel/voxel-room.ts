/**
 * 앱의 방·거실을 복셀로(사용자 2026-12-24). 여기는 셈만 한다: 무대(px) → 방의 치수, 카메라, 벽·바닥 덩어리, 화면 자리 ↔ 무대 자리.
 * 크기는 늘 지금 무대에서 나온다 — 창이나 사이드바를 넓히면 방도 넓어지고, 물건은 비율 자리라 따라간다. 밖으로 나가는 것은 벽 안쪽으로 들인다
 */
import { roomWindows } from "../engine/room-window";
import { CAT_H } from "./voxel-cat";
import { viewOf, type Mat4 } from "./voxel-gl";
import { Grid, type Cell } from "./voxel-grid";
import { MeshBuilder, STRIDE, joined, meshOf, type MeshData } from "./voxel-mesh";

export type RoomPlace = "sidebar" | "dock";
export type V3 = [number, number, number];
/** 무대 크기(px)와 엔진 배율. floorY = 2D 바닥선 */
export interface Stage { W: number; H: number; S: number; floorY: number }
export interface Room {
  place: RoomPlace; stage: Stage;
  /** 무대 1px 이 세계로 얼마 */ k: number;
  /** 방의 폭·깊이·벽 높이 */ w: number; d: number; h: number;
  /** 네코가 다니는 앞뒤 자리, 그 뒤의 바닥 물건 자리(2D 처럼 네코가 앞이다) */ lane: number; shelf: number;
  /** 2D 벽(이음매 위) 1px 이 복셀 벽에서 얼마: 바닥이 깊어진 만큼 벽이 낮아져, 창문과 벽에 건 것을 그 높이에 맞춰 줄인다 */ wall: number;
}
/** 정면 · 모서리 · 꾸미기(위에서 비스듬히 내려다본다) */
export type Shot = "front" | "corner" | "decor";
export interface Cam { yaw: number; pitch: number; half: number; at: V3 }

const FRONT = 0.25, CORNER = { yaw: 0.62, pitch: 0.42 }, DECOR = 0.5, SLAB = 4.4;
/** 모서리 구도의 배율은 이 폭(기본 사이드바)의 방이 꽉 차는 크기 하나다. 지금 폭에 맞춰 늘이지 않아 창을 넓혀도 네코와 물건의 크기가 그대로다(이보다 좁아 방이 안 들어올 때만 줄인다) */
const CORNER_W = 228;
export function roomOf(place: RoomPlace, stage: Stage): Room {
  const k = CAT_H / (100 * stage.S), d = place === "sidebar" ? 150 : 128, tall = stage.H * k, high = (tall - d * Math.sin(FRONT)) / Math.cos(FRONT); // 2D 고양이 키 = 100·S px
  return { place, stage, k, w: stage.W * k, d, h: high + 10, lane: d * 0.8, shelf: d * 0.56, wall: high / Math.max(1, stage.floorY - 18 * stage.S) };
}
/** 정면은 벽과 바닥이 화면을 꽉 채운다. 모서리에서는 방 폭이 다 들어오고, 넘치는 벽 위쪽만 화면 밖이다. 두 구도 모두 1px 이 세계로 얼마인지는 무대 크기와 상관없다 */
export function camOf(r: Room, shot: Shot, aspect: number): Cam {
  if (shot === "front") { const half = (r.stage.H * r.k) / 2; return { yaw: 0, pitch: FRONT, half, at: [0, half / Math.cos(FRONT), r.d] }; }
  if (shot === "decor") { // 바닥 앞 끝부터 벽 꼭대기까지 다 보이게(사용자 2026-12-26: 벽이 아래쪽만 보여 바닥 말고는 놓기 불편하다)
    const [sp, cp] = [Math.sin(DECOR), Math.cos(DECOR)], need = r.d * sp + r.h * cp + 6, half = Math.max((r.stage.H * r.k) / 2, need / 2), u = half - r.d * sp - 3; return { yaw: 0, pitch: DECOR, half, at: [0, cp * u, -sp * u] };
  }
  const { yaw, pitch } = CORNER, [sy, cy, sp, cp] = [Math.sin(yaw), Math.cos(yaw), Math.sin(pitch), Math.cos(pitch)], W = r.w / 2 + SLAB;
  const left = -W * cy - r.d * sy, right = W * cy, half = Math.max(((right - left) / 2 / aspect) * 1.02, (((CORNER_W * r.k + 2 * SLAB) * cy + r.d * sy) * 1.02 * r.stage.H) / 2 / CORNER_W), low = -(W * sy + r.d * cy) * sp - SLAB * cp;
  // 화면 가로 가운데 = 방 가로 가운데, 화면 아래 = 바닥 앞 모서리
  const u = low + half * 0.985, x = (left + right) / 2; return { yaw, pitch, half, at: [cy * x - sy * sp * u, cp * u, -sy * x - cy * sp * u] };
}
export const mixCam = (a: Cam, b: Cam, t: number): Cam => { const e = t * t * (3 - 2 * t), m = (p: number, q: number) => p + (q - p) * e; return { yaw: m(a.yaw, b.yaw), pitch: m(a.pitch, b.pitch), half: m(a.half, b.half), at: [m(a.at[0], b.at[0]), m(a.at[1], b.at[1]), m(a.at[2], b.at[2])] }; };
export const viewIn = (c: Cam, aspect: number) => viewOf({ ...c, dist: 700, aspect });

/** 무대 가로(px) → 세계 x. half = 물건의 반폭: 벽 밖으로 안 나가게 안쪽으로 들인다 */
export const xIn = (r: Room, px: number, half = 0) => { const x = (px - r.stage.W / 2) * r.k, lim = Math.max(0, r.w / 2 - half); return Math.max(-lim, Math.min(lim, x)); };
/** 벽의 2D 높이(y px) → 복셀 벽의 높이 */
export const wallY = (r: Room, y: number) => Math.max(0, r.stage.floorY - 18 * r.stage.S - y) * r.wall;
/**
 * 벽에 건 것의 밑 높이(세계). 낮아진 벽에서도 물건 크기는 그대로라, 밑이 아니라 윗변을 2D 자리에 맞춘다 — 밑을 맞추면 위에 있는 창문을 덮는다.
 * bottom·h = 2D 의 밑 y 와 키(px), tall = 그릴 키(세계)
 */
export const hangY = (r: Room, bottom: number, h: number, tall: number) => Math.max(0, wallY(r, bottom - h) - tall);
/** 거꾸로: 세계의 밑 높이 → 2D 이음매에서 밑까지(px) */
/** 창문의 키(세계): 벽이 높아져도 그대로다 */
export const paneH = (r: Room, h: number) => h * r.k * 0.82;
export const hangBottom = (r: Room, y: number, h: number, tall: number) => Math.max(0, (y + tall) / r.wall - h);
/** 무대 자리(px, 깊이 z) → 화면 자리(px) */
export function toScreen(r: Room, m: Mat4, x: number, y: number, z: number): [number, number] {
  const q = [(x - r.stage.W / 2) * r.k, (r.stage.floorY - y) * r.k, z], c = (a: number) => m[a] * q[0] + m[4 + a] * q[1] + m[8 + a] * q[2] + m[12 + a];
  return [((c(0) + 1) / 2) * r.stage.W, ((1 - c(1)) / 2) * r.stage.H];
}
/** 화면에서 누른 자리(px) → 엔진이 아는 무대 자리(px). 깊이 z 의 세로 판에 비춰 읽는다 — 복셀 네코·물건이 보이는 데를 누르면 2D 의 그 자리를 누른 셈이다 */
export function toStage(r: Room, m: Mat4, px: number, py: number, z: number): [number, number] {
  // x·y 두 칸의 2×2 를 푼다(멀고 가까움이 없는 카메라라 곧은 식이다)
  const u = (px / r.stage.W) * 2 - 1 - m[8] * z - m[12], v = 1 - (py / r.stage.H) * 2 - m[9] * z - m[13], det = m[0] * m[5] - m[4] * m[1];
  const x = (u * m[5] - m[4] * v) / det, y = (m[0] * v - u * m[1]) / det; return [x / r.k + r.stage.W / 2, r.stage.floorY - y / r.k];
}

export type RGB = [number, number, number];
export interface RoomLook {
  dark: boolean; pattern: "plain" | "panel" | "twotone" | "wainscot";
  /** 창밖. 날씨를 모르면 null — 커튼이 닫힌다 */ sky: { light: number; glow: number; kind: string } | null;
  accent: RGB;
}
const mix = (a: RGB, b: RGB, t: number): RGB => [0, 1, 2].map((q) => a[q] + (b[q] - a[q]) * t) as RGB;
const BRICK = 4.4;
/** 방 가운데 깔개(포인트 색). 네코가 다니는 자리 밑이라 방의 가운데가 어디인지 보인다 */
export const rugOf = (r: Room) => { const w = Math.min(r.w - 24, r.place === "sidebar" ? 100 : 156), d = r.d * 0.42; return { w, d, z: r.d * 0.68 }; };
function rug(r: Room, look: RoomLook): MeshData {
  const { w, d, z } = rugOf(r), s = 2.2, nx = Math.round(w / s / 2), nz = Math.round(d / s / 2), g = new Grid(s), soft: RGB = look.dark ? [84, 78, 98] : [255, 250, 244], main = mix(soft, look.accent, look.dark ? 0.42 : 0.4), edge = mix(soft, look.accent, look.dark ? 0.72 : 0.7), line = mix(soft, look.accent, 0.12);
  for (let i = -nx; i < nx; i++) for (let k = -nz; k < nz; k++) {
    const a = i < 0 ? -1 - i : i, b = k < 0 ? -1 - k : k, side = Math.min(nx - 1 - a, nz - 1 - b); if (nx - 1 - a + (nz - 1 - b) < 2) continue; // 모서리를 깎는다
    g.set(i, 0, k, { c: side < 1 ? edge : side === 2 ? line : main, a: 1, e: false });
  }
  const m = meshOf(g); for (let i = 0; i < m.v.length; i += STRIDE) { m.v[i + 1] *= 0.2; m.v[i + 2] += z; } return m;
}
/** 꾸미기 모드의 바닥 칸: 한 칸은 또렷하게, 반 칸은 옅게. step = 반 칸(세계) */
export function floorGrid(r: Room, ink: RGB, step: number): MeshData {
  const b = new MeshBuilder(), up = [0, 1, 0], y = 0.75, W = r.w / 2, line = (x0: number, z0: number, x1: number, z1: number, a: number) => b.quad([[x0, y, z0], [x0, y, z1], [x1, y, z1], [x1, y, z0]], up, ink, a, 2);
  for (let i = 0; i * step <= W; i++) for (const s of i ? [-1, 1] : [1]) { const t = i % 2 ? 0.16 : 0.26; line(s * i * step - t, 0, s * i * step + t, r.d, i % 2 ? 0.16 : 0.4); }
  for (let i = 1; i * step <= r.d; i++) { const t = i % 2 ? 0.2 : 0.34; line(-W, i * step - t, W, i * step + t, i % 2 ? 0.16 : 0.4); }
  return b.done();
}
/** 벽과 바닥이 만나는 구석의 그늘, 창으로 든 볕(맑은 낮). 비치는 면이라 방 덩어리 다음에 그린다 */
export function roomLight(r: Room, look: RoomLook): MeshData {
  const b = new MeshBuilder(), up = [0, 1, 0], ink = look.dark ? [10, 8, 20] : [92, 66, 58], deep = look.dark ? 0.34 : 0.2, W = r.w / 2, floor = 0.06;
  b.quad([[-W, floor, 0.1], [-W, floor, 15], [W, floor, 15], [W, floor, 0.1]], up, ink, [deep, 0, 0, deep]);
  b.quad([[-W, 0, 0.12], [W, 0, 0.12], [W, 20, 0.12], [-W, 20, 0.12]], [0, 0, 1], ink, [deep * 0.7, deep * 0.7, 0, 0]);
  if (r.place === "sidebar") b.quad([[-W + 0.1, floor, 0], [-W + 0.1, floor, r.d], [-W + 14, floor, r.d], [-W + 14, floor, 0]], up, ink, [deep, deep, 0, 0]);
  const s = look.sky; if (s && s.light > 0.5 && (s.kind === "clear" || s.kind === "cloud")) for (const q of roomWindows(r.place, r.stage.W, r.stage.H)) {
    const x0 = q.x * r.k - W, x1 = x0 + q.w * r.k, a = (s.kind === "clear" ? 0.34 : 0.16) * Math.min(1, (s.light - 0.5) * 2.4), z0 = 9, z1 = Math.min(r.d - 6, z0 + paneH(r, q.h) * 0.95), lean = (z1 - z0) * 0.34, warm = mix([255, 246, 214], [255, 190, 130], s.glow), mid = (x0 + x1) / 2;
    for (const [p, e] of [[x0 + 1, mid - 1], [mid + 1, x1 - 1]]) b.quad([[p, 0.62, z0], [p - lean, 0.62, z1], [e - lean, 0.62, z1], [e, 0.62, z0]], up, warm, [a, a * 0.35, a * 0.35, a], 2);
  }
  return b.done();
}
/** 벽돌 한 장의 폭: 벽돌 수를 반올림하고 덩어리째 살짝 늘려 끝을 딱 맞춘다 */
const across = (r: Room) => Math.max(6, Math.round(r.w / BRICK));
export const brickW = (r: Room) => r.w / across(r);
/** 창문들이 차지한 벽돌(왼쪽 아래 칸과 폭·높이) */
export function windowBricks(r: Room): { x0: number; w: number; y0: number; h: number }[] {
  const nx = across(r), sx = brickW(r);
  return roomWindows(r.place, r.stage.W, r.stage.H).map((q) => { const x0 = Math.round((q.x * r.k) / sx), w = Math.max(3, Math.round((q.w * r.k) / BRICK)), y1 = Math.round(wallY(r, q.y) / BRICK), h = Math.max(3, Math.round(paneH(r, q.h) / BRICK)); return { x0: Math.max(1, Math.min(nx - w - 1, x0)), w, y0: Math.max(2, y1 - h), h }; });
}
/** 벽·바닥·창문. hole = 고양이 문이 뚫은 벽(세계의 네모 x0~x1, y0~y1 이 구멍에 걸치나) */
export function roomShell(r: Room, look: RoomLook, hole?: (x0: number, x1: number, y0: number, y1: number) => boolean): MeshData {
  const { dark } = look, wall: RGB = dark ? [70, 65, 80] : [246, 239, 230], line = mix(wall, dark ? [255, 255, 255] : [120, 96, 70], dark ? 0.05 : 0.07), low = mix(wall, look.accent, 0.12), base: RGB = dark ? [92, 78, 68] : [214, 189, 152], wood: RGB[] = dark ? [[104, 88, 76], [98, 82, 71], [110, 93, 80]] : [[230, 205, 169], [225, 198, 160], [234, 211, 178]];
  const nx = across(r), nz = Math.round(r.d / BRICK), ny = Math.max(4, Math.ceil(r.h / BRICK)), sx = r.w / nx, sz = r.d / nz, c = (v: RGB): Cell => ({ c: v, a: 1, e: false }), g = new Grid(1);
  const wins = windowBricks(r);
  const paint = (i: number, j: number): RGB => {
    if (j < 1) return base;
    if (look.pattern === "panel") return ((i % 4) + 4) % 4 < 2 ? wall : line;
    if (look.pattern === "twotone") return j < ny * 0.34 ? low : j < ny * 0.34 + 1 ? line : wall;
    if (look.pattern === "wainscot") { const top = Math.round(ny * 0.4); return j === top ? line : j > top ? wall : j === 1 || j === top - 1 || ((i % 6) + 6) % 6 === 0 ? wall : line; }
    return wall;
  };
  for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) g.set(i, -1, k, c(wood[Math.abs(k * 7 + Math.floor((i + k * 3) / 6) * 5) % 3]));
  const sky = look.sky, day: RGB = sky && ["rain", "storm", "snow", "fog", "cloud"].includes(sky.kind) ? [178, 192, 208] : [176, 214, 244], air = mix(mix([38, 42, 82], day, sky?.light ?? 1), [246, 178, 130], (sky?.glow ?? 0) * 0.65), hill = mix([40, 62, 66], sky?.kind === "snow" ? [236, 240, 246] : [160, 204, 146], sky?.light ?? 1), orb: RGB = (sky?.light ?? 1) > 0.5 ? [255, 226, 138] : [240, 236, 214];
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      if (hole?.(i * sx - r.w / 2, (i + 1) * sx - r.w / 2, j * BRICK, (j + 1) * BRICK)) continue;
      const q = wins.find((v) => i >= v.x0 && i < v.x0 + v.w && j >= v.y0 && j < v.y0 + v.h);
      if (!q) { g.set(i, j, -1, c(paint(i, j))); continue; }
      const u = (i - q.x0 + 0.5) / q.w, t = (j - q.y0 + 0.5) / q.h; // 커튼이 닫혀 있으면 세로 주름만
      g.set(i, j, -2, c(!sky ? i % 2 ? [196, 158, 168] : [184, 144, 156] : t < 0.3 ? hill : (sky.kind === "clear" || sky.light < 0.5) && Math.abs(u - 0.76) < 0.6 / q.w + 0.02 && Math.abs(t - 0.76) < 0.6 / q.h + 0.02 ? orb : air));
    }
    if (r.place === "sidebar") for (let k = -1; k < nz; k++) g.set(-1, j, k, c(paint(k, j)));
  }
  const m = meshOf(g); for (let i = 0; i < m.v.length; i += STRIDE) { m.v[i] = m.v[i] * sx - r.w / 2; m.v[i + 1] *= BRICK; m.v[i + 2] *= sz; }
  // 창틀: 구멍 둘레와 가운데 살. 벽에서 살짝 나온다
  const parts: MeshData[] = [m], fr: RGB = dark ? [226, 220, 214] : [253, 248, 240], bar = (x0: number, x1: number, y0: number, y1: number) => { const s = new Grid(1); s.set(0, 0, 0, c(fr)); const b = meshOf(s); for (let i = 0; i < b.v.length; i += STRIDE) { b.v[i] = x0 + b.v[i] * (x1 - x0); b.v[i + 1] = y0 + b.v[i + 1] * (y1 - y0); b.v[i + 2] = -2.6 + b.v[i + 2] * 4; } parts.push(b); };
  for (const q of wins) {
    const x0 = q.x0 * sx - r.w / 2, x1 = x0 + q.w * sx, y0 = q.y0 * BRICK, y1 = y0 + q.h * BRICK, t = 1.6, mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
    bar(x0 - t, x1 + t, y1 - 0.2, y1 + t); bar(x0 - t - 0.8, x1 + t + 0.8, y0 - t, y0 + 0.2); bar(x0 - t, x0 + 0.2, y0, y1); bar(x1 - 0.2, x1 + t, y0, y1); if (sky) { bar(mx - 0.7, mx + 0.7, y0, y1); bar(x0, x1, my - 0.7, my + 0.7); if (q.w * sx > 60) for (const e of [0.25, 0.75]) bar(x0 + (x1 - x0) * e - 0.7, x0 + (x1 - x0) * e + 0.7, y0, y1); }
  }
  parts.push(rug(r, look));
  return joined(parts);
}
