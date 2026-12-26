/**
 * 복셀 방에서 네코가 혼자 돌아다닐 때 들를 곳(사용자 2026-12-26 — 진짜 고양이처럼). 아무 데로나 왔다 갔다 하지 않고, 방 안의 것에 볼일이 있어 간다:
 * 물건 냄새를 맡으러, 가구 앞으로, 창가로, 깔개 위로, 방 앞쪽(보는 사람 쪽)으로, 구석으로. 가면 그것을 보고 한참 머문다
 */
import { standable, type Floor, type Solid, type Spot } from "./voxel-body";

export interface Stop extends Spot { /** 거기서 보는 것(없으면 두리번) */ look: readonly [number, number, number] | null; /** 머무는 시간(초) */ rest: number; key: string }
export interface Sights { floor: Floor; /** 바닥에 놓인 물건·가구 */ things: readonly (Solid & { id: string; tall: number })[]; /** 창문 가운데(뒷벽) */ windows: readonly { x: number; y: number }[]; /** 깔개 가운데 */ rug: Spot }

const REACH = 13;
export function stops({ floor, things, windows, rug }: Sights, rnd: () => number = Math.random): Stop[] {
  const out: Stop[] = [], rest = () => 3.5 + rnd() * 6.5, add = (key: string, p: Spot, look: Stop["look"], but?: string) => out.push({ key, ...standable(p, floor, but), look, rest: rest() });
  // 물건은 방 가운데 쪽에서 다가가 앞에 선다
  for (const t of things) { const dx = -t.x * 0.6, dz = (floor.back + floor.front) / 2 - t.z + 12, d = Math.hypot(dx, dz) || 1, far = Math.max(t.hw, t.hz) + REACH; add(t.id, { x: t.x + (dx / d) * far, z: t.z + (dz / d) * far }, [t.x, Math.min(t.tall * 0.5, 14), t.z]); }
  windows.forEach((w, i) => add(`window${i}`, { x: w.x, z: floor.back + 22 }, [w.x, w.y, 0]));
  add("rug", { x: rug.x + (rnd() - 0.5) * 40, z: rug.z + (rnd() - 0.5) * 20 }, null);
  add("near", { x: (rnd() - 0.5) * floor.half * 1.2, z: floor.front - 6 }, null);
  for (const s of [-1, 1]) add(`corner${s}`, { x: s * (floor.half - 8), z: floor.back + 14 + rnd() * 20 }, null);
  return out;
}
/** 다음에 갈 곳: 너무 가깝거나 방금 들른 곳은 빼고 고르게 */
export function nextStop(s: Sights, from: Spot, recent: readonly string[], rnd: () => number = Math.random): Stop | null {
  const all = stops(s, rnd), far = all.filter((q) => Math.hypot(q.x - from.x, q.z - from.z) > 34), fresh = far.filter((q) => !recent.includes(q.key)), list = fresh.length ? fresh : far;
  return list[Math.min(list.length - 1, Math.floor(rnd() * list.length))] ?? null;
}
