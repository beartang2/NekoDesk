/**
 * 복셀 방에서 물건과 네코를 마우스로 놓기(사용자 2026-12-25 — "3d editor 프로그램처럼 자연스럽고 깔끔하게"). 마우스가 가리키는 면을 찾는다: 바닥이면 앞뒤좌우로,
 * 벽이면 벽에, 탁자 위면 탁자에. 벽·천장·가구·다른 물건을 뚫지 않는다. 여기는 셈만 한다(room/VoxelRoom 이 쓴다)
 */
import type { Mat4 } from "./voxel-gl";
import { toStage, type Room } from "./voxel-room";

/** 화면의 한 점을 지나는 시선. 깊이 z(0 = 뒷벽, 커질수록 앞)마다 지나는 x·y 가 곧은 식이다 */
export interface Ray { x(z: number): number; y(z: number): number; /** 높이 y 를 지나는 깊이 */ z(y: number): number }
export function rayAt(r: Room, m: Mat4, px: number, py: number): Ray {
  const at = (z: number) => { const [sx, sy] = toStage(r, m, px, py, z); return [(sx - r.stage.W / 2) * r.k, (r.stage.floorY - sy) * r.k]; }, [x0, y0] = at(0), [x1, y1] = at(100), sx = (x1 - x0) / 100, sy = (y1 - y0) / 100;
  return { x: (z) => x0 + sx * z, y: (z) => y0 + sy * z, z: (y) => (y - y0) / (sy || 1e-6) };
}
/** 시선이 옆벽(lim 안쪽)에 먼저 닿는 깊이. 비스듬한 카메라에서만 있다. 바닥·뒷벽이 먼저면 null. z = 그 바닥이나 뒷벽의 깊이 */
const sideAt = (ray: Ray, z: number, lim: number): number | null => { const x = ray.x(z), s = ray.x(1) - ray.x(0); if (Math.abs(x) <= lim || Math.abs(s) < 1e-4) return null; const q = (Math.sign(x) * lim - ray.x(0)) / s; return q > z ? q : null; };
/** 가리킨 바닥의 자리. 바닥이 아니면(벽·방 밖) null */
export function floorAt(r: Room, m: Mat4, px: number, py: number): { x: number; z: number } | null { const ray = rayAt(r, m, px, py), z = ray.z(0), x = ray.x(z); return z >= 0 && z <= r.d && Math.abs(x) <= r.w / 2 ? { x, z } : null; }
/** 놓는 물건의 반폭·반깊이·키 */
export interface Size { hw: number; hz: number; tall: number }
/** 물건을 얹는 가구 윗면 */
export interface Top { fid: string; i: number; y: number; x0: number; x1: number; z0: number; z1: number }
/** 바닥을 차지한 것(가구·다른 물건): 가운데와 반폭·반깊이 */
export interface Taken { x: number; z: number; hw: number; hz: number }
export type Aim = { on: "floor"; x: number; z: number } | { on: "wall"; x: number; y: number } | { on: "top"; fid: string; i: number; x: number; y: number };

const clamp = (v: number, a: number, b: number) => (b < a ? (a + b) / 2 : Math.max(a, Math.min(b, v)));
/** 벽에 걸 수 있는 가장 높은 자리(물건 바닥): 천장에서 조금 띄운다 */
export const ceiling = (r: Room) => r.h - 10;
/** 바닥에서 물건이 갈 수 있는 앞뒤 [뒤, 앞] */
export const depthOf = (r: Room, hz: number): [number, number] => [hz + 1.2, r.d - hz - 1.5];
/** 물건의 바닥 가운데를 화면 (px, py) 에 두려 할 때 놓일 자리 */
export function aimAt(r: Room, m: Mat4, px: number, py: number, s: Size, tops: readonly Top[], taken: readonly Taken[]): Aim {
  const ray = rayAt(r, m, px, py), lim = r.w / 2 - s.hw - 0.6, inX = (x: number) => clamp(x, -lim, lim);
  // 탁자 위: 시선이 윗면을 지나면(가까운 것부터)
  const top = tops.map((t) => ({ t, z: ray.z(t.y) })).filter(({ t, z }) => z > t.z0 - 2 && z < t.z1 + 3 && ray.x(z) > t.x0 - 2 && ray.x(z) < t.x1 + 2).sort((a, b) => b.z - a.z)[0];
  if (top) return { on: "top", fid: top.t.fid, i: top.t.i, x: clamp(ray.x(top.z), top.t.x0, top.t.x1), y: top.t.y };
  const side = sideAt(ray, Math.max(0, ray.z(0)), lim); // 옆벽에는 못 건다: 그 벽 밑 바닥에
  if (side === null && ray.y(0) > 1.5) return { on: "wall", x: inX(ray.x(0)), y: clamp(ray.y(0), 0, ceiling(r) - s.tall) };
  const [back, front] = depthOf(r, s.hz), z0 = clamp(side ?? ray.z(0), back, front); return { on: "floor", ...clear({ x: side === null ? inX(ray.x(z0)) : inX(ray.x(side)), z: z0 }, s, taken, [-lim, lim], [back, front]) };
}
/** 겹친 것을 가장 짧은 쪽으로 밀어낸다. 벽 쪽으로는 못 밀면 앞으로 뺀다 */
export function clear(p: { x: number; z: number }, s: Size, taken: readonly Taken[], X: [number, number], Z: [number, number]): { x: number; z: number } {
  let { x, z } = p;
  for (let pass = 0; pass < 4; pass++) {
    let moved = false;
    for (const t of taken) {
      const w = s.hw + t.hw, d = s.hz + t.hz, dx = x - t.x, dz = z - t.z; if (Math.abs(dx) >= w - 0.01 || Math.abs(dz) >= d - 0.01) continue;
      const ways = [{ x: t.x + w, z }, { x: t.x - w, z }, { x, z: t.z + d }, { x, z: t.z - d }].filter((q) => q.x >= X[0] - 0.01 && q.x <= X[1] + 0.01 && q.z >= Z[0] - 0.01 && q.z <= Z[1] + 0.01).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
      if (ways[0]) { ({ x, z } = ways[0]); moved = true; }
    }
    if (!moved) break;
  }
  return { x, z };
}
/** 든 네코: 바닥을 가리키면 그 자리 바로 위에서 앞뒤좌우로 따라오고, 벽을 가리키면 그 벽 앞에서 천장까지 올라간다. y = 잡은 목덜미의 높이. neck = 목덜미가 발에서 얼마나 높은가 */
export function carryAt(r: Room, m: Mat4, px: number, py: number, neck: number, Z: [number, number]): { x: number; y: number; z: number } {
  const ray = rayAt(r, m, px, py), lim = r.w / 2 - 10, side = sideAt(ray, Math.max(Z[0], ray.z(neck)), lim), want = side ?? ray.z(neck), z = clamp(want, Z[0], Z[1]), y = want < Z[0] || side !== null ? clamp(ray.y(z), neck, Math.max(neck, ceiling(r) - 3)) : neck;
  return { x: clamp(ray.x(z), -lim, lim), y, z };
}
/** 걸어가는 네코가 바닥 물건을 뚫지 않게 비켜 갈 앞뒤 자리. want = 가려던 자리 */
export function steer(x: number, want: number, dir: number, taken: readonly Taken[], Z: [number, number], body = 9): number {
  let z = clamp(want, Z[0], Z[1]);
  for (const t of taken) {
    const ahead = (t.x - x) * dir, gap = t.hz + 8; if (Math.abs(t.x - x) > t.hw + body && !(ahead > 0 && ahead < t.hw + body + 14)) continue;
    if (Math.abs(z - t.z) < gap) { const a = t.z + gap, b = t.z - gap; z = a <= Z[1] && (b < Z[0] || Math.abs(a - want) <= Math.abs(b - want)) ? a : b >= Z[0] ? b : Z[1]; }
  }
  return z;
}
/** 앞뒤 자리 ↔ 저장하는 비율(0 뒤 ~ 1 앞). 방 크기가 바뀌어도 같은 쪽에 있다 */
export const toDepth = (r: Room, z: number, hz: number) => { const [a, b] = depthOf(r, hz); return clamp((z - a) / Math.max(1e-6, b - a), 0, 1); };
export const fromDepth = (r: Room, d: number, hz: number) => { const [a, b] = depthOf(r, hz); return a + (b - a) * clamp(d, 0, 1); };
