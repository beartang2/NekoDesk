/**
 * 고양이 문을 지나는 몸(사용자 2026-12-26 — "귀랑 꼬리가 눌려서 접혀야지. 뚫고 지나가는건 최대한 없어야 함"). 단단한 데(머리·몸·모자)는 문짝을 밀고,
 * 귀는 틀과 문짝 밑에서 뒤로 접혔다가 지나면 튕겨 선다. 꼬리는 낮게 끌리고(tailRest 의 down) 문짝이 그 위에 얹힌다. 셈만 한다
 */
import { flapCeil, flapNeed, foldNeed, type FlapSize } from "../engine/cat-door";
import { EAR_ROOT } from "./voxel-cat";
import { FRAME_OUT, HINGE_Z, WALL_IN, topAt, type Opening } from "./voxel-door";
import type { Mat4 } from "./voxel-gl";
import { STRIDE, type MeshData } from "./voxel-mesh";

type V3 = readonly [number, number, number];
/** 접힌 귀: 뿌리(EAR_ROOT) 위를 뒤로 눕히며 납작하게. b 0 = 선 귀, 1 = 다 눌림, 음수 = 튕겨 앞으로 */
const earAt = (y: number, z: number, b: number): [number, number] => { const up = y - EAR_ROOT; return up <= 0 ? [y, z] : [EAR_ROOT + up * (1 - 0.8 * Math.max(0, b)), z - up * 0.95 * b]; };
export function bentEars(head: MeshData, b: number): MeshData { const v = Float32Array.from(head.v); for (let i = 0; i < v.length; i += STRIDE) [v[i + 1], v[i + 2]] = earAt(v[i + 1], v[i + 2], b); return { ...head, v }; }

/** 덩어리의 등성이: 앞뒤 자리마다 가장 높은 점(가로는 가장 바깥). ear = 귀만, 아니면 귀가 다 눌린 모습 */
function crest(m: MeshData, ear: boolean): V3[] {
  const top = new Map<number, [number, number, number]>();
  for (let i = 0; i < m.v.length; i += STRIDE) { const x = Math.abs(m.v[i]), y = m.v[i + 1], z = m.v[i + 2]; if (ear && y <= EAR_ROOT + 0.05) continue; const k = Math.round(z * 4), q = top.get(k); if (!q) top.set(k, [x, y, z]); else { q[0] = Math.max(q[0], x); if (y > q[1]) { q[1] = y; q[2] = z; } } }
  return [...top.values()];
}
const kept = new WeakMap<MeshData, V3[]>(), ears = new WeakMap<MeshData, V3[]>(), flat = new WeakMap<MeshData, MeshData>();
const crestOf = (m: MeshData) => { let c = kept.get(m); if (!c) kept.set(m, (c = crest(m, false))); return c; };
const earsOf = (m: MeshData) => { let c = ears.get(m); if (!c) ears.set(m, (c = crest(m, true))); return c; };
const flatOf = (m: MeshData) => { let c = flat.get(m); if (!c) flat.set(m, (c = bentEars(m, 1))); return c; };
const at = (m: Mat4, p: V3): V3 => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]];

/** 몸의 한 덩어리. head = 귀가 붙은 머리 */
export interface Piece { d: MeshData; m: Mat4; head?: boolean }
/** 문 앞에서 본 몸의 테두리(문 가운데에서 옆으로, 높이): 구멍의 크기를 잰다. 귀는 다 눌린 것으로 본다 */
export function* outline(parts: readonly Piece[], x: number): Generator<[number, number]> {
  for (const p of parts) { const { v } = p.head ? flatOf(p.d) : p.d; for (let i = 0; i < v.length; i += STRIDE) { const q = at(p.m, [v[i], v[i + 1], v[i + 2]]); yield [q[0] - x, q[1]]; } }
}
/** 단단한 데가 문짝을 밀어 올리는 각 */
export function pushOf(parts: readonly Piece[], way: number, f: FlapSize): number {
  return flapNeed((function* () { for (const p of parts) for (const [x, y, z] of crestOf(p.head ? flatOf(p.d) : p.d)) for (const s of [-1, 1]) { const q = at(p.m, [s * x, y, z]); yield [(q[2] - HINGE_Z) * way, q[1]] as const; } })(), f);
}
/** 귀가 틀과 문짝에 안 닿으려면 얼마나 접어야 하나(0~1). lean = 문짝이 들린 각 */
export function foldOf(head: Piece, x: number, way: number, lean: number, o: Opening, f: FlapSize): number {
  return foldNeed((b) => earsOf(head.d).every(([ex, y, z]) => {
    const [ny, nz] = earAt(y, z, b), q = at(head.m, [ex, ny, nz]), w = at(head.m, [-ex, ny, nz]), wide = Math.max(Math.abs(q[0] - x), Math.abs(w[0] - x)), high = Math.max(q[1], w[1]) + 0.15, z0 = Math.min(q[2], w[2]), z1 = Math.max(q[2], w[2]);
    if (z1 > -WALL_IN && z0 < FRAME_OUT && high > topAt(o, wide)) return false;
    const d = Math.max((z0 - HINGE_Z) * way, (z1 - HINGE_Z) * way), c = flapCeil(d, lean, f); return c === null || high <= c;
  }));
}
