/**
 * 복셀 방에서 가리키기와 놓기의 셈(사용자 2026-12-25 "3d editor 프로그램처럼 자연스럽고 깔끔하게", 2026-12-26 동물의숲처럼 칸에 맞춰 놓고 45도씩 돌린다).
 * 화면의 점을 지나는 시선이 바닥·벽·가구 윗면의 어디에 닿는지 찾고, 놓을 자리를 반 칸에 맞추고, 겹치는지 본다. 여기는 셈만 한다(room/scene 이 쓴다)
 */
import type { Solid, Spot } from "./voxel-body";
import type { Mat4 } from "./voxel-gl";
import { toStage, type Room } from "./voxel-room";

/** 화면의 한 점을 지나는 시선. 깊이 z(0 = 뒷벽, 커질수록 앞)마다 지나는 x·y 가 곧은 식이다 */
export interface Ray { x(z: number): number; y(z: number): number; /** 높이 y 를 지나는 깊이 */ z(y: number): number }
export function rayAt(r: Room, m: Mat4, px: number, py: number): Ray {
  const at = (z: number) => { const [sx, sy] = toStage(r, m, px, py, z); return [(sx - r.stage.W / 2) * r.k, (r.stage.floorY - sy) * r.k]; }, [x0, y0] = at(0), [x1, y1] = at(100), sx = (x1 - x0) / 100, sy = (y1 - y0) / 100;
  return { x: (z) => x0 + sx * z, y: (z) => y0 + sy * z, z: (y) => (y - y0) / (sy || 1e-6) };
}
const clamp = (v: number, a: number, b: number) => (b < a ? (a + b) / 2 : Math.max(a, Math.min(b, v)));
/** 시선이 옆벽(lim 안쪽)에 먼저 닿는 깊이. 비스듬한 카메라에서만 있다. 바닥·뒷벽이 먼저면 null. z = 그 바닥이나 뒷벽의 깊이 */
const sideAt = (ray: Ray, z: number, lim: number): number | null => { const x = ray.x(z), s = ray.x(1) - ray.x(0); if (Math.abs(x) <= lim || Math.abs(s) < 1e-4) return null; const q = (Math.sign(x) * lim - ray.x(0)) / s; return q > z ? q : null; };
/** 가리킨 바닥의 자리. 바닥이 아니면(벽·방 밖) null */
export function floorAt(r: Room, m: Mat4, px: number, py: number): { x: number; z: number } | null { const ray = rayAt(r, m, px, py), z = ray.z(0), x = ray.x(z); return z >= 0 && z <= r.d && Math.abs(x) <= r.w / 2 ? { x, z } : null; }

// ── 돌아간 네모 ──
/** 돌린 네모가 가로·앞뒤로 차지하는 반폭 */
export const spread = (hw: number, hz: number, yaw: number) => { const c = Math.abs(Math.cos(yaw)), s = Math.abs(Math.sin(yaw)); return { x: hw * c + hz * s, z: hw * s + hz * c }; };
/** 돌아간 것의 제 자리(가로·앞뒤) ↔ 세계 */
export const turnOut = (at: { x: number; z: number; yaw?: number }, lx: number, lz: number): [number, number] => { const c = Math.cos(at.yaw ?? 0), s = Math.sin(at.yaw ?? 0); return [at.x + lx * c + lz * s, at.z - lx * s + lz * c]; };
export const turnIn = (at: { x: number; z: number; yaw?: number }, x: number, z: number): [number, number] => { const c = Math.cos(at.yaw ?? 0), s = Math.sin(at.yaw ?? 0), dx = x - at.x, dz = z - at.z; return [dx * c - dz * s, dx * s + dz * c]; };
/** 두 네모가 겹치나(slack 만큼은 봐준다) */
export function overlaps(a: Solid, b: Solid, slack = 0.6): boolean {
  const axes = [a.yaw ?? 0, b.yaw ?? 0].flatMap((q) => [[Math.cos(q), -Math.sin(q)], [Math.sin(q), Math.cos(q)]]), reach = (s: Solid, [x, z]: number[]) => { const c = Math.cos(s.yaw ?? 0), q = Math.sin(s.yaw ?? 0); return s.hw * Math.abs(c * x - q * z) + s.hz * Math.abs(q * x + c * z); };
  return axes.every((n) => Math.abs((a.x - b.x) * n[0] + (a.z - b.z) * n[1]) < reach(a, n) + reach(b, n) - slack);
}

// ── 칸 ──
/** 바닥 반 칸(세계). 한 칸은 기본 상자 하나쯤 */
export const HALF = 11;
/** 벽·천장에서 띄우는 틈 */
const GAP = 0.8;
/** 반 칸에 맞추고 방 안으로 들인다. 벽에 붙는 것은 칸에 안 맞아도 벽에 딱 붙는다. e = 돌린 반폭 */
export function snap(r: Room, p: { x: number; z: number }, e: { x: number; z: number }): { x: number; z: number } {
  const fit = (v: number, lo: number, hi: number) => { const q = clamp(v, lo, hi), g = clamp(Math.round(q / HALF) * HALF, lo, hi); return q - lo < HALF / 3 ? lo : hi - q < HALF / 3 ? hi : g; }, lim = r.w / 2 - e.x - GAP;
  return { x: fit(p.x, -lim, lim), z: fit(p.z, e.z + GAP * 1.5, r.d - e.z - GAP * 1.5) };
}

// ── 들기 ──
/** 천장: 벽에 걸거나 들어 올릴 수 있는 가장 높은 자리. 벽 끝에서 조금 띄운다 */
export const ceiling = (r: Room) => r.h - 10;
/** 보이는 벽 높이의 이만큼까지는 앞뒤 자리 그대로 곧장 올라간다. 더 들면 그 높이로 뒤로 간다(사용자 2026-12-26 — 위로 들면 무조건 뒤로 가는 게 아쉽다) */
export const LIFT = 0.8;
/** 이 점의 세로줄에서 뒷벽이 어디까지 보이나(꾸미기 구도는 벽 아래쪽만 보인다) */
const seen = (r: Room, m: Mat4, px: number) => Math.min(ceiling(r), rayAt(r, m, px, 0).y(0));
/**
 * 든 것의 깊이. 방금 있던 자리(from)에 화면과 마주 보게 선 판을 따라 위아래와 옆으로 움직인다.
 * 바닥(lo)보다 아래를 가리키면 바닥을 따라 앞으로 나오고, hi 보다 위를 가리키면 그 높이로 뒤로 간다. 돌려준 깊이의 시선 위 자리가 다음 from 이다
 */
function holdAt(ray: Ray, from: Spot, lo: number, hi: number): number {
  const s = ray.x(1) - ray.x(0); return clamp((from.z + s * (from.x - ray.x(0))) / (1 + s * s), ray.z(lo), ray.z(hi));
}

/** 놓는 물건의 반폭·반깊이(돌리기 전)·키·돌린 각 */
export interface Size { hw: number; hz: number; tall: number; yaw: number }
/** 물건을 얹는 가구 윗면: 가구(at)의 제 틀에서 가로 x0~x1, 앞뒤 ±hz, 가운데 줄 z. y = 높이 */
export interface Top { fid: string; i: number; y: number; x0: number; x1: number; hz: number; z: number; at: { x: number; z: number; yaw: number } }
export type Aim = { on: "floor"; x: number; z: number } | { on: "wall"; x: number; y: number } | { on: "top"; fid: string; i: number; x: number; y: number; z: number; /** 그 윗면에서의 가로 비율 */ fu: number };
/** 들고 있는 동안: 놓일 자리 위로 떠 있는 높이와, 다음에 이어서 움직일 자리 */
export interface Hold { up: number; from: Spot }
/**
 * 물건의 바닥 가운데를 화면 (px, py) 에 두려 할 때 놓일 자리. from = 방금 있던 자리. 가구 윗면 → 벽 → 바닥 순서로 본다. to = 놓을 수 있는 곳(가구는 바닥만).
 * 벽에는 뒷벽까지 갔을 때만 걸린다. 비스듬한 카메라의 옆벽에는 못 건다: 그 벽 밑 바닥에 놓는다
 */
export function aimAt(r: Room, m: Mat4, px: number, py: number, s: Size, tops: readonly Top[], to: { wall: boolean; top: boolean }, from: Spot): Aim & Hold {
  const ray = rayAt(r, m, px, py), e = spread(s.hw, s.hz, s.yaw), lim = r.w / 2 - e.x - GAP, hold = clamp(holdAt(ray, from, 0, LIFT * Math.max(0, seen(r, m, px) - s.tall)), 0, r.d);
  const side = sideAt(ray, hold, lim), z = Math.min(r.d, side ?? hold), y = clamp(ray.y(z), 0, ceiling(r) - s.tall), at: Spot = { x: ray.x(z), z };
  if (to.top) { // 윗면을 가리켰거나, 든 채로 그 위에 있다
    const hit = tops.flatMap((t) => [ray.z(t.y), ...(y > t.y - 1 ? [z] : [])].map((q) => { const [lx, lz] = turnIn(t.at, ray.x(q), q); return { t, z: q, lx, lz }; })).filter(({ t, lx, lz }) => lx > t.x0 - 2 && lx < t.x1 + 2 && Math.abs(lz) < t.hz + 2).sort((a, b) => b.z - a.z || b.t.y - a.t.y)[0];
    if (hit) { const { t } = hit, lx = clamp(hit.lx, t.x0, t.x1), [x, tz] = turnOut(t.at, lx, t.z); return { on: "top", fid: t.fid, i: t.i, x, y: t.y, z: tz, fu: (lx - t.x0) / Math.max(1e-6, t.x1 - t.x0), up: hit.z === z ? Math.max(0, y - t.y) : 0, from: at }; }
  }
  if (to.wall && side === null && z <= e.z + GAP * 1.5 + 0.01 && ray.y(0) > 1.5) return { on: "wall", x: clamp(Math.round(ray.x(0) / HALF) * HALF, -lim, lim), y: clamp(Math.round(ray.y(0) / (HALF / 2)) * (HALF / 2), 0, ceiling(r) - s.tall), up: 0, from: at };
  return { on: "floor", ...snap(r, at, e), up: y, from: at };
}
/** 화면의 점이 가리키는 가구 윗면의 자리(가장 앞). 윗면 바로 위(over 까지)를 가리켜도 그 위에 떠 있는 자리다: 정면에서는 윗면이 얇은 줄로만 보인다. 없으면 null */
export function topAt(r: Room, m: Mat4, px: number, py: number, tops: readonly Top[], over = 0): { x: number; y: number; z: number } | null {
  const ray = rayAt(r, m, px, py); return tops.flatMap((t) => [ray.z(t.y), turnOut(t.at, (t.x0 + t.x1) / 2, t.z)[1]].map((z) => ({ x: ray.x(z), y: ray.y(z), z, t }))).filter(({ x, y, z, t }) => { const [lx, lz] = turnIn(t.at, x, z); return lx > t.x0 && lx < t.x1 && Math.abs(lz) < t.hz && y > t.y - 0.01 && y <= t.y + over + 0.01; }).map(({ x, y, z }) => ({ x, y, z })).sort((a, b) => b.z - a.z)[0] ?? null;
}
/** 든 네코가 따라올 자리. from = 방금 있던 자리. y = 잡은 목덜미의 높이. neck = 목덜미가 발에서 얼마나 높은가(바닥에 섰을 때). lift = 보이는 높이의 이만큼까지는 제자리에서 들리고, 더 올리면 뒤로 간다 */
export function carryAt(r: Room, m: Mat4, px: number, py: number, neck: number, Z: [number, number], from: Spot, lift = LIFT): { x: number; y: number; z: number; from: Spot } {
  const ray = rayAt(r, m, px, py), lim = r.w / 2 - 10, top = Math.max(neck, ceiling(r) - 3), hold = clamp(holdAt(ray, from, neck, Math.max(neck, lift * seen(r, m, px))), ...Z), z = clamp(sideAt(ray, hold, lim) ?? hold, ...Z);
  return { x: clamp(ray.x(z), -lim, lim), y: clamp(ray.y(z), neck, top), z, from: { x: ray.x(z), z } };
}

/** 바닥에서 물건이 갈 수 있는 앞뒤 [뒤, 앞] */
export const depthOf = (r: Room, hz: number): [number, number] => [hz + GAP * 1.5, r.d - hz - GAP * 1.5];
/** 앞뒤 자리 ↔ 저장하는 비율(0 뒤 ~ 1 앞). 방 크기가 바뀌어도 같은 쪽에 있다 */
export const toDepth = (r: Room, z: number, hz: number) => { const [a, b] = depthOf(r, hz); return clamp((z - a) / Math.max(1e-6, b - a), 0, 1); };
export const fromDepth = (r: Room, d: number, hz: number) => { const [a, b] = depthOf(r, hz); return a + (b - a) * clamp(d, 0, 1); };
