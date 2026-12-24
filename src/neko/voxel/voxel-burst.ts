/**
 * 변신(사용자 2026-12-24): 네코가 블록으로 흩어지고, 흩어진 블록이 모여 네코가 된다. 방(입체)과 마당(평면)이 같은 비행을 쓴다.
 * 나갈 때는 귀부터 풀려 날아가고, 모일 때는 발부터 쌓여 올라간다
 */
import type { Mat4 } from "./voxel-gl";
import { STRIDE, type MeshData } from "./voxel-mesh";

export const BURST_MS = 1100;
/** 블록마다 정해진 0~1 어림수(차례가 같으면 늘 같다) */
export const dice = (n: number, k: number) => { const v = Math.sin(n * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); };
/**
 * t(0 = 네코, 1 = 다 흩어짐)일 때 블록 n 의 자리와 크기. h = 네코 안에서의 높이(0 발 ~ 1 귀).
 * 옆 [-1, 1]·위 [0, 1]·앞뒤 [-1, 1] 로 벗어난 정도와 크기(1 → 0)
 */
export function flight(n: number, h: number, t: number): { side: number; up: number; deep: number; size: number } {
  const wait = 0.42 * (1 - h) + 0.1 * dice(n, 1), u = Math.max(0, Math.min(1, (t - wait) / 0.48)), out = u * u * (1.6 - 0.6 * u), turn = dice(n, 2) * 6.283 + u * 2.4;
  return { side: out * (Math.cos(turn) * 0.45 + (dice(n, 3) - 0.5) * 1.3), up: out * (0.35 + 0.65 * dice(n, 4)) + Math.sin(u * Math.PI) * 0.06, deep: out * Math.sin(turn) * 0.6, size: u < 0.6 ? 1 : Math.max(0, 1 - (u - 0.6) / 0.4) };
}

export interface Cube { x: number; y: number; z: number; c: [number, number, number]; n: number }
/** 자세를 잡은 부위들(덩어리와 변환)을 한 변 s 의 블록으로 다시 나눈다. top = 나중 것(얼굴)이 색을 덮는다 */
export function cubesOf(parts: readonly { data: MeshData; m: Mat4; top?: boolean }[], s = 2.2): Cube[] {
  const at = new Map<string, Cube & { w: number }>(); let n = 0;
  for (const { data: { v }, m, top } of parts) for (let q = 0; q < v.length; q += STRIDE * 4) {
    n++; let x = 0, y = 0, z = 0; for (let e = 0; e < 4; e++) { x += v[q + e * STRIDE] / 4; y += v[q + e * STRIDE + 1] / 4; z += v[q + e * STRIDE + 2] / 4; }
    const inn = top ? 0.6 : 0.5; x -= v[q + 3] * inn; y -= v[q + 4] * inn; z -= v[q + 5] * inn; // 겉면에서 조금 안쪽 = 그 면을 가진 블록
    const X = m[0] * x + m[4] * y + m[8] * z + m[12], Y = m[1] * x + m[5] * y + m[9] * z + m[13], Z = m[2] * x + m[6] * y + m[10] * z + m[14], i = Math.floor(X / s), j = Math.floor(Y / s), k = Math.floor(Z / s), key = `${i},${j},${k}`, c: Cube["c"] = [v[q + 6], v[q + 7], v[q + 8]], old = at.get(key);
    if (!old) at.set(key, { x: (i + 0.5) * s, y: (j + 0.5) * s, z: (k + 0.5) * s, c, n, w: 1 });
    else { const w = top ? 0 : old.w; old.c = c.map((p, e) => (old.c[e] * w + p) / (w + 1)) as Cube["c"]; old.w = w + 1; }
  }
  return [...at.values()];
}
const SIDES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const;
const FACES = SIDES.map((n) => { const a = n.findIndex((v) => v !== 0), u = (a + 1) % 3, w = (a + 2) % 3, s = n[a]; return { n, p: ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([p, q]) => { const o = [0, 0, 0]; o[a] = s; o[u] = p * s; o[w] = q; return o; }) }; });
/** 흩어진 정도 t 의 블록 덩어리. 높이는 블록들의 맨 아래와 맨 위로 잰다. reach = 가장 멀리 날아가는 거리 */
export function burstMesh(cubes: readonly Cube[], t: number, s = 2.2, reach = 70): MeshData {
  let lo = Infinity, hi = -Infinity; for (const c of cubes) { lo = Math.min(lo, c.y); hi = Math.max(hi, c.y); }
  const live = cubes.map((c) => ({ c, f: flight(c.n, (c.y - lo) / Math.max(1, hi - lo), t) })).filter((q) => q.f.size > 0.02), v = new Float32Array(live.length * 24 * STRIDE), i = new Uint32Array(live.length * 36); let a = 0, b = 0;
  for (const { c, f } of live) {
    const x = c.x + f.side * reach, y = c.y + f.up * reach, z = c.z + f.deep * reach * 0.5, h = (s / 2) * f.size;
    for (const F of FACES) { const at = a / STRIDE; for (const p of F.p) { v.set([x + p[0] * h, y + p[1] * h, z + p[2] * h, F.n[0], F.n[1], F.n[2], c.c[0], c.c[1], c.c[2], 1, 1], a); a += STRIDE; } i.set([at, at + 1, at + 2, at, at + 2, at + 3], b); b += 6; }
  }
  return { v, i, sheer: false };
}
