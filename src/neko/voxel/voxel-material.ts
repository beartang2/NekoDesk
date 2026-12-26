/**
 * 재질을 블록 색으로 굽는다(사용자 2026-12-26 — 쇠도 천도 나무도 같은 무광이었다). 빛 계산을 더하지 않고 쌓을 때 한 번 칠한다: 쇠는 밝고 어두운 띠,
 * 윤기는 왼쪽 위 앞의 반짝임, 유리는 비치는 속과 밝은 모서리, 천은 엇갈린 올, 나무는 긴 쪽을 따라 흐르는 결, 털은 들쭉날쭉한 보풀.
 * 아직 어디서도 안 부른다 — 시안을 고르면 voxel-grid·voxel-form 에 잇는다.
 * 재질 이름은 2D 그림(gift-shape MATERIALS)과 같다
 */
import type { MATERIALS } from "../engine/gift-shape";
import { Grid, type Cell } from "./voxel-grid";

export type Material = (typeof MATERIALS)[number];
type RGB = readonly [number, number, number];
const INK: RGB = [58, 40, 62], WHITE: RGB = [255, 252, 246];
const mix = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
/** + 밝게 · - 어둡게 */
const tint = (c: RGB, k: number): RGB => (k >= 0 ? mix(c, WHITE, k) : mix(c, INK, -k));
const hash = (a: number, b: number, c = 0) => { const v = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return v - Math.floor(v); };
const bump = (v: number, at: number, w: number) => Math.exp(-(((v - at) / w) ** 2));

/** 한 재질의 칸들(같은 도형에서 온 것)을 칠한다. k = 세기 */
export function clad(g: Grid, keys: readonly number[], m: Material, k = 1): void {
  if (!keys.length) return;
  const at = keys.map((q) => Grid.at(q)), lo = [0, 1, 2].map((a) => Math.min(...at.map((p) => p[a]))), hi = [0, 1, 2].map((a) => Math.max(...at.map((p) => p[a])) + 1), size = hi.map((v, a) => v - lo[a]), long = size.indexOf(Math.max(...size)), own = new Set(keys);
  if (Math.max(...size) < 5 || [...size].sort((a, b) => b - a)[1] < 3) return; // 몇 칸 안 되는 장식(단추·눈)은 무늬가 얼룩이 된다
  const put = (q: number, c: Cell, rgb: RGB, a = c.a) => g.cells.set(q, { ...c, c: rgb as Cell["c"], a });
  // 반짝임이 앉는 곳: 왼쪽 위 앞
  const spot = (p: readonly number[], ox: number, oy: number, oz: number) => Math.hypot((p[0] + 0.5 - lo[0]) / size[0] - ox, (p[1] + 0.5 - lo[1]) / size[1] - oy, ((p[2] + 0.5 - lo[2]) / size[2] - oz) * 0.7), wide = Math.max(0.1, 1.1 / Math.max(...size));
  keys.forEach((q, n) => {
    const c = g.cells.get(q), p = at[n]; if (!c || c.e) return;
    const u = p.map((v, a) => (v + 0.5 - lo[a]) / size[a]);
    if (m === "metal") { // 둥근 쇠를 감는 빛: 가로로 밝은 띠 둘과 사이의 어두운 띠
      const t = size[1] > size[0] * 1.8 ? u[0] : size[0] > size[1] * 1.8 ? 1 - u[1] : (u[0] * 0.55 + (1 - u[1]) * 0.75) / 1.3; put(q, c, tint(c.c, k * (0.62 * bump(t, 0.2, 0.085) + 0.3 * bump(t, 0.7, 0.07) - 0.3 * bump(t, 0.44, 0.11) - 0.26 * bump(t, 0.95, 0.14))));
    } else if (m === "shiny") {
      const d = Math.min(spot(p, 0.27, 0.77, 0.86) / 1.15, spot(p, 0.15, 0.55, 0.8) / 0.55); put(q, c, tint(c.c, k * (d < wide ? 0.72 : d < wide * 1.6 ? 0.22 : 0.1 * (u[1] - 0.5))));
    } else if (m === "glass") {
      const side = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].filter(([a, b, e]) => !own.has(Grid.key(p[0] + a, p[1] + b, p[2] + e))).length, streak = u[0] > 0.18 && u[0] < 0.32 && u[1] > 0.3 && u[1] < 0.82 && u[2] > 0.5;
      put(q, c, tint(c.c, k * (streak ? 0.75 : side > 1 ? 0.3 : -0.04)), streak ? 0.85 : side > 1 ? 0.72 : 0.5);
    } else if (m === "cloth") put(q, c, tint(c.c, k * (((p[0] + p[1] + p[2]) & 1 ? 0.07 : -0.055) + (hash(p[0], p[1], p[2]) - 0.5) * 0.03)));
    else if (m === "wood") { // 결: 긴 쪽을 따라 한 줄이 같은 색. 군데군데 끊긴 짙은 줄
      const [a, b] = [0, 1, 2].filter((v) => v !== long), line = hash(p[a], p[b]), run = hash(p[a] * 3.1, p[b] * 1.7, Math.floor(p[long] / 5)); put(q, c, tint(c.c, k * ((line - 0.5) * 0.17 - (run > 0.78 ? 0.13 : 0))));
    } else if (m === "fur") put(q, c, tint(c.c, k * ((hash(p[0], p[1], p[2]) - 0.5) * 0.24 + 0.08 * (u[1] - 0.5))));
  });
  if (m !== "fur") return;
  // 보풀: 겉의 몇 칸이 한 칸씩 삐죽
  const clear = (x: number, y: number, z: number) => { for (let a = -2; a < 3; a++) for (let b = -2; b < 3; b++) for (let e = -2; e < 3; e++) { const c = g.get(x + a, y + b, z + e); if (c && c.c[0] + c.c[1] + c.c[2] < 150) return false; } return true; }; // 눈·코 둘레는 비운다
  keys.forEach((q, n) => {
    const p = at[n], c = g.cells.get(q); if (!c) return;
    for (const [a, b, e] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, -1]]) { const x = p[0] + a, y = p[1] + b, z = p[2] + e; if (hash(x * 1.3, y * 2.1, z * 0.7) > 1 - 0.1 * k && !g.get(x, y, z) && clear(x, y, z)) g.set(x, y, z, { ...c, c: tint(c.c, 0.06 * k) as Cell["c"] }); }
  });
}
