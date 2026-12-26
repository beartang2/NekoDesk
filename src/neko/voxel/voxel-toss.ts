/**
 * 복셀 방에서 던진 물건의 셈(사용자 2026-12-26 — 복셀에서도 가구·액자 말고는 들고 던진다). 세계 크기로 날고, 튕기고, 구르고, 똑바로 선다.
 * 여기는 셈만 한다: 무엇을 들었고 어디에 저장하는지는 room/scene/toss 가 안다
 */
import type { Solid } from "./voxel-body";
import { place, type Mat4 } from "./voxel-gl";
import { spread, turnIn, turnOut, type Top } from "./voxel-place";

/** 돌아간 모양(x, y, z, w) */
export type Quat = readonly [number, number, number, number];
/** 움직이는 물건 하나: 밑의 가운데 자리, 빠르기, 돌아간 모양 */
export interface Loose { x: number; y: number; z: number; vx: number; vy: number; vz: number; q: Quat }
/** 돌리기 전의 반폭·반깊이, 키, 놓인 각. round = 둥글다(굴러간다). 아니면 바닥에 닿으면 똑바로 앉아 미끄러진다 */
export interface Lump { hw: number; hz: number; tall: number; yaw: number; round: boolean }
/** 부딪히는 가구. tops = 물건을 얹는 윗면(없으면 위에 떨어진 것이 옆으로 미끄러져 내린다) */
export interface Block extends Solid { tall: number; tops: readonly Top[] }
/** 물건의 가운데가 갈 수 있는 곳과 그 방의 힘. still = 이보다 느리면 선 것(세계/초) */
export interface Arena { lim: number; back: number; front: number; gravity: number; still: number; blocks: readonly Block[] }

export const UPRIGHT: Quat = [0, 0, 0, 1];
/** 바닥에서 튕기는 만큼·그때 옆으로 남는 빠르기·벽에서 튕기는 만큼. 2D 와 같다(decor-draw fallStep) */
const BOUNCE = 0.35, SKID = 0.75, WALL = 0.5;
/** 바닥에서 느려지는 빠르기(1/초): 둥근 것은 구르고, 아닌 것은 끌린다 */
const ROLL = 1.6, DRAG = 3.4;
/** 공중에서 도는 가장 빠른 빠르기(라디안/초) */
const SPIN = 11;
/** 윗면보다 이만큼 낮아도 올라선 것으로 본다. 한 걸음에 옆으로 밀려 나오는 가장 먼 거리(겹친 채 놓아도 튀지 않는다) */
const STEP = 3, SHOVE = 2.5;
const clamp = (v: number, a: number, b: number) => (b < a ? (a + b) / 2 : Math.max(a, Math.min(b, v)));

// ── 돌아간 모양 ──
/** 축(옆으로 누운 축: 가는 쪽과 직각)으로 a 만큼 더 돌린다 */
export function turned(q: Quat, ax: number, az: number, a: number): Quat {
  const n = Math.hypot(ax, az); if (!(n > 1e-9) || !Number.isFinite(a)) return q; const s = Math.sin(a / 2) / n, [x1, y1, z1, w1] = [ax * s, 0, az * s, Math.cos(a / 2)], [x2, y2, z2, w2] = q;
  const o = [w1 * x2 + x1 * w2 + y1 * z2 - z1 * y2, w1 * y2 - x1 * z2 + y1 * w2 + z1 * x2, w1 * z2 + x1 * y2 - y1 * x2 + z1 * w2, w1 * w2 - x1 * x2 - y1 * y2 - z1 * z2], l = Math.hypot(...o) || 1; return [o[0] / l, o[1] / l, o[2] / l, o[3] / l];
}
/** 똑바로 선 모양에서 얼마나 돌아갔나(라디안) */
export const lean = (q: Quat) => 2 * Math.acos(Math.min(1, Math.abs(q[3])));
/** 가까운 쪽으로 k(0~1)만큼 똑바로 선다 */
export function righted(q: Quat, k: number): Quat {
  const a = lean(q); if (a < 1e-4) return UPRIGHT; const g = q[3] < 0 ? -1 : 1, s = Math.sin(a / 2), b = (a * (1 - k)) / 2, n = (g * Math.sin(b)) / s; return [q[0] * n, q[1] * n, q[2] * n, Math.cos(b)];
}
export function quatMat([x, y, z, w]: Quat): Mat4 {
  const m = place(0, 0, 0); m[0] = 1 - 2 * (y * y + z * z); m[1] = 2 * (x * y + z * w); m[2] = 2 * (x * z - y * w); m[4] = 2 * (x * y - z * w); m[5] = 1 - 2 * (x * x + z * z); m[6] = 2 * (y * z + x * w); m[8] = 2 * (x * z + y * w); m[9] = 2 * (y * z - x * w); m[10] = 1 - 2 * (x * x + y * y); return m;
}
/** 돌아간 물건의 가운데가 밑에서 얼마나 높은가: 모서리로 서도 바닥을 뚫지 않는다 */
export function midOf(q: Quat, b: Lump): number {
  const m = quatMat(q), c = Math.cos(b.yaw), s = Math.sin(b.yaw), a = [(m[1] * c - m[9] * s) * b.hw, (m[5] * b.tall) / 2, (m[1] * s + m[9] * c) * b.hz]; return b.round ? Math.hypot(...a) : Math.abs(a[0]) + Math.abs(a[1]) + Math.abs(a[2]);
}

// ── 가구 ──
/** 그 가구의 제 틀에서 물건이 있는 자리와, 겹치기 시작하는 반폭·반깊이 */
const into = (o: { x: number; z: number }, b: Lump, s: Block) => { const [lx, lz] = turnIn(s, o.x, o.z), e = spread(b.hw, b.hz, b.yaw - (s.yaw ?? 0)); return { lx, lz, w: s.hw + e.x, d: s.hz + e.z }; };
/** 가구 밖으로 나가는 가장 가까운 쪽(벽에 막힌 쪽은 빼고): 방향과 거리 */
const exit = (p: { lx: number; lz: number; w: number; d: number }, s: Block, a: Arena) => ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).map(([nx, nz]) => { const gap = nx ? p.w - nx * p.lx : p.d - nz * p.lz, [x, z] = turnOut(s, p.lx + nx * gap, p.lz + nz * gap); return { nx, nz, gap, free: Math.abs(x) <= a.lim + 0.01 && z >= a.back - 0.01 && z <= a.front + 0.01 }; }).filter((v) => v.free).sort((u, v) => u.gap - v.gap)[0];
const highOf = (s: Block) => s.tops[0]?.y ?? s.tall;
/** 밑에 받치는 것의 높이. 가구 위면 그 가구도 */
function under(o: Loose, b: Lump, a: Arena): { y: number; on: Block | null } {
  let y = 0, on: Block | null = null; for (const s of a.blocks) { const h = highOf(s); if (h <= y || o.y < h - STEP) continue; const p = into(o, b, s); if (Math.abs(p.lx) < p.w && Math.abs(p.lz) < p.d) { y = h; on = s; } } return { y, on };
}
/** 옆에서 가구에 들어갔으면 가장 가까운 바깥으로 밀고(한 번에 far 까지), 그쪽 빠르기를 되튕긴다 */
export function shove(o: Loose, b: Lump, a: Arena, far = SHOVE) {
  for (const s of a.blocks) {
    if (o.y >= highOf(s) - STEP) continue; const p = into(o, b, s); if (Math.abs(p.lx) >= p.w || Math.abs(p.lz) >= p.d) continue;
    const e = exit(p, s, a); if (!e) continue; const go = Math.min(far, e.gap); [o.x, o.z] = turnOut(s, p.lx + e.nx * go, p.lz + e.nz * go);
    const zero = { x: 0, z: 0, yaw: s.yaw }, v = turnIn(zero, o.vx, o.vz), n = v[0] * e.nx + v[1] * e.nz; if (n < 0) [o.vx, o.vz] = turnOut(zero, v[0] - e.nx * n * (1 + WALL), v[1] - e.nz * n * (1 + WALL));
  }
}
/** 방 안에 묶는다. 끝에 닿으면 반만큼 튕긴다 */
function walls(o: Loose, a: Arena) {
  if (Math.abs(o.x) > a.lim) { const s = Math.sign(o.x); o.x = clamp(o.x, -a.lim, a.lim); o.vx = -s * Math.abs(o.vx) * WALL; }
  if (o.z < a.back) { o.z = a.back; o.vz = Math.abs(o.vz) * WALL; } else if (o.z > a.front) { o.z = a.front; o.vz = -Math.abs(o.vz) * WALL; }
}

/** 멈춘 자리: 바닥이면 null, 가구 윗면이면 그 면과 가로 비율 */
export type Rest = { top: { fid: string; i: number; fu: number } | null };
/** 한 스텝. 날고 있으면 "air", 바닥이나 윗면에서 움직이면 "roll", 다 서면 어디에 섰는지 */
export function tossStep(o: Loose, b: Lump, a: Arena, dt: number): "air" | "roll" | Rest {
  const size = Math.max(1, (b.hw + b.hz + b.tall / 2) / 3), tumble = (most: number) => { const v = Math.hypot(o.vx, o.vz); o.q = turned(o.q, o.vz, -o.vx, Math.min(most, v / size) * dt); }, was = under(o, b, a);
  if (o.y > was.y + 0.01 || o.vy > 0) {
    o.vy = Math.max(o.vy - a.gravity * dt, -a.gravity * 0.73); o.x += o.vx * dt; o.y += o.vy * dt; o.z += o.vz * dt; shove(o, b, a); walls(o, a); tumble(SPIN);
    const at = under(o, b, a); if (o.y > at.y) return "air"; o.y = at.y; if (o.vy < -a.gravity * 0.07) { o.vy *= -BOUNCE; o.vx *= SKID; o.vz *= SKID; return "air"; } o.vy = 0; return "roll";
  }
  o.y = was.y; o.vy = 0; const top = was.on && ledge(o, b, was.on, a, dt), k = Math.exp(-dt * (b.round ? ROLL : DRAG)); o.x += o.vx * dt; o.z += o.vz * dt; o.vx *= k; o.vz *= k; shove(o, b, a); walls(o, a);
  const v = Math.hypot(o.vx, o.vz), slow = v < a.still; if (b.round && !slow) tumble(Infinity); if (!b.round || v < a.still * 4) o.q = righted(o.q, 1 - Math.exp(-dt * (b.round ? 6 : 13)));
  if (!slow || (was.on && !top)) return "roll"; o.vx = o.vz = 0; if (lean(o.q) > 0.02 || (top && !top.home)) return "roll"; o.q = UPRIGHT; return { top: top ? { fid: top.t.fid, i: top.t.i, fu: top.fu } : null };
}
/** 가구 위: 얹는 윗면이면 가운데 줄로 모이고, 끝을 넘었거나 얹는 면이 아니면 가까운 쪽으로 미끄러져 내린다 */
function ledge(o: Loose, b: Lump, s: Block, a: Arena, dt: number): { t: Top; fu: number; home: boolean } | null {
  const p = into(o, b, s), t = s.tops.find((v) => p.lx >= v.x0 - 1 && p.lx <= v.x1 + 1);
  if (t && Math.abs(p.lz) < s.hz + 1) { const lz = p.lz + (t.z - p.lz) * (1 - Math.exp(-dt * 5)); [o.x, o.z] = turnOut(s, p.lx, lz); return { t, fu: clamp((p.lx - t.x0) / Math.max(1e-6, t.x1 - t.x0), 0, 1), home: Math.abs(t.z - lz) < 0.15 }; }
  const e = exit(p, s, a), g = a.gravity * 0.35 * dt; if (!e) { o.vz += g; return null; } const push = turnOut({ x: 0, z: 0, yaw: s.yaw }, e.nx * g, e.nz * g); o.vx += push[0]; o.vz += push[1]; return null;
}
