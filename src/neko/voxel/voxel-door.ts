/**
 * 복셀 방의 고양이 문(사용자 2026-12-26): 뒷벽에 난 구멍, 흰 틀, 포인트 색 문짝, 뒤의 어두운 굴. 크기는 지나갈 네코(모자·헤드폰까지)에서 잰다 —
 * 단단한 데는 어디에도 안 닿고, 귀만 접힌다(voxel-squeeze). 문짝이 밀리는 셈은 2D 와 같이 쓴다(engine/cat-door)
 */
import type { FlapSize } from "../engine/cat-door";
import { Grid, type Cell } from "./voxel-grid";
import { MeshBuilder, STRIDE, meshOf, type MeshData } from "./voxel-mesh";
import { brickW, windowBricks, type Room } from "./voxel-room";

type RGB = readonly [number, number, number];
export const DOOR_S = 2.2;
/** 지나는 구멍: 반폭과 높이(칸). 위 두 모서리는 둥글다 */
export interface Opening { half: number; high: number }
export const ROUND = 5; const /** 단단한 데와 틀 사이의 틈 */ GAP = 0.5;
/** 문짝의 두께와, 벽 앞면에서 문짝 가운데까지 */
const THICK = 1.32, HINGE = 0.9;
/** 틀이 벽에서 나온 만큼. 벽 한 칸(4.4)과 이만큼이 네코가 지나는 두께다 */
export const FRAME_OUT = DOOR_S * 2, WALL_IN = 4.4;
/** 문짝이 매달린 앞뒤 자리 */
export const HINGE_Z = HINGE;

/** 가운데에서 옆으로 x 인 자리의 구멍 꼭대기(세계). 구멍 밖이면 0 */
export function topAt({ half, high }: Opening, x: number): number {
  const u = Math.abs(x) / DOOR_S; if (u >= half) return 0; const over = u - (half - ROUND); return (high - ROUND + (over > 0 ? Math.sqrt(ROUND * ROUND - over * over) : ROUND)) * DOOR_S;
}
/** 이 점들(가운데에서 옆으로, 높이)이 다 들어가는 가장 작은 구멍 */
export function openingFor(points: Iterable<readonly [number, number]>): Opening {
  const pts = [...points], o = { half: 6, high: 13 }, wide = Math.max(0, ...pts.map(([x]) => Math.abs(x))); while (o.half * DOOR_S < wide + GAP) o.half++;
  while (o.high < 40 && pts.some(([x, y]) => y + GAP > topAt(o, Math.abs(x) + GAP))) o.high++; return o;
}
/** 문이 벽에서 차지하는 반폭과 높이(틀까지) */
export const doorBox = ({ half, high }: Opening) => ({ hw: (half + 2) * DOOR_S, h: (high + 2) * DOOR_S });
export const flapSize = ({ high }: Opening): FlapSize => ({ H: high * DOOR_S, L: high * DOOR_S - 0.4, t: THICK / 2 });

const inArch = ({ half, high }: Opening, i: number, j: number, pad = 0) => {
  const x = Math.abs(i + 0.5), top = high + pad, r = ROUND + pad, w = half + pad; if (x > w || j >= top || j < 0) return false; const u = x - (w - r), v = j + 0.5 - (top - r); return !(u > 0 && v > 0 && Math.hypot(u, v) > r);
};
/** 벽의 이 네모(문 가운데에서 옆으로 x0~x1, 높이 y0~y1)에 구멍이 걸치나: 걸치면 벽돌을 뺀다. 넘게 빠진 가장자리는 틀이 덮는다 */
export function cutsWall(o: Opening, x0: number, x1: number, y0: number, y1: number): boolean {
  for (let i = Math.floor(x0 / DOOR_S + 0.01); i < x1 / DOOR_S - 0.01; i++) for (let j = Math.floor(y0 / DOOR_S + 0.01); j < y1 / DOOR_S - 0.01; j++) if (inArch(o, i, j)) return true; return false;
}

const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const cell = (c: RGB): Cell => ({ c, a: 1, e: false }), tint = (ink: RGB, k: number) => mix(ink, k >= 0 ? [255, 255, 255] : [40, 30, 50], Math.abs(k));
export function frameMesh(o: Opening, dark: boolean): MeshData {
  const g = new Grid(DOOR_S), white: RGB = dark ? [226, 220, 214] : [253, 248, 240], inner = mix(white, [150, 120, 96], 0.18);
  for (let i = -o.half - 3; i < o.half + 3; i++) for (let j = 0; j < o.high + 3; j++) if (inArch(o, i, j, 2) && !inArch(o, i, j)) for (let k = 0; k < 2; k++) g.set(i, j, k, cell(inArch(o, i, j, 1) ? inner : white));
  return meshOf(g);
}
const PAW = ["..X..X..", "..X..X..", "X......X", "X.XXXX.X", "..XXXX..", ".XXXXXX.", ".XX..XX."];
/** 문짝: 위쪽 경첩이 (0, 0, 0)이고 아래로 늘어진다. 가운데 발바닥 */
export function flapMesh(o: Opening, ink: RGB): MeshData {
  const g = new Grid(DOOR_S), body = tint(ink, 0.3), edge = tint(ink, 0.05), pale = tint(ink, 0.74), top = Math.round(o.high * 0.65);
  for (let i = -o.half; i < o.half; i++) for (let j = 0; j < o.high; j++) if (inArch(o, i, j)) { const rim = !inArch(o, i - 1, j) || !inArch(o, i + 1, j) || !inArch(o, i, j + 1) || j === 0; g.set(i, j - o.high, 0, cell(rim ? edge : PAW[top - j]?.[i + 4] === "X" ? pale : body)); }
  const m = meshOf(g), k = flapSize(o).L / flapSize(o).H; for (let i = 0; i < m.v.length; i += STRIDE) { m.v[i] *= 0.985; m.v[i + 1] *= k; m.v[i + 2] = (m.v[i + 2] / DOOR_S - 0.5) * THICK; } return m;
}
/** 문 뒤의 굴. 구멍보다 넓어 벽 뒤 네코가 옆에 안 닿는다 */
export function tunnelMesh(o: Opening, dark: boolean): MeshData {
  const b = new MeshBuilder(), { hw: w, h } = doorBox(o), d = 90, ink: RGB = dark ? [40, 34, 46] : [92, 72, 70], floor: RGB = dark ? [104, 88, 76] : [230, 205, 169];
  const side = (p: number[][], n: number[], c: RGB, l: number[]) => b.quad(p, n, c, 1, l).quad([p[0], p[3], p[2], p[1]], n, c, 1, [l[0], l[3], l[2], l[1]]);
  side([[-w, 0.05, 0], [w, 0.05, 0], [w, 0.05, -d], [-w, 0.05, -d]], [0, 1, 0], floor, [0.95, 0.95, 0.1, 0.1]); side([[-w, 0, -d], [w, 0, -d], [w, h, -d], [-w, h, -d]], [0, 0, 1], ink, [0.5, 0.5, 0.3, 0.3]); side([[-w, h, 0], [w, h, 0], [w, h, -d], [-w, h, -d]], [0, -1, 0], ink, [0.7, 0.7, 0.3, 0.3]);
  for (const q of [-1, 1]) side([[q * w, 0, 0], [q * w, 0, -d], [q * w, h, -d], [q * w, h, 0]], [-q, 0, 0], ink, [0.9, 0.4, 0.4, 0.9]); return b.done();
}

/** 벽이나 벽 앞을 차지한 것(세계 가로 자리). hard = 문이나 지나는 몸이 닿는다, 아니면 앞에서 가리기만 한다 */
export interface Block { x0: number; x1: number; hard: boolean }
/** 창문이 막는 벽 */
export const windowBlocks = (r: Room, h: number): Block[] => { const sx = brickW(r); return windowBricks(r).filter((q) => q.y0 * 4.4 - 2.4 < h).map((q) => ({ x0: q.x0 * sx - r.w / 2 - 2.4, x1: (q.x0 + q.w) * sx - r.w / 2 + 2.4, hard: true })); };
/** 문을 낼 가로 자리: 그쪽 끝에서 가까우면서 아무것도 안 닿고 덜 가리는 데. 벽돌에 맞춘다(구멍의 자투리를 틀이 다 덮게) */
export function doorSpot(r: Room, side: "left" | "right", hw: number, blocks: readonly Block[]): number {
  const sx = brickW(r), n = Math.round(r.w / sx), to = side === "left" ? -r.w / 2 : r.w / 2; let best = 0, least = Infinity;
  for (let i = 1; i < n; i++) {
    const x = i * sx - r.w / 2; if (Math.abs(x) + hw > r.w / 2 - 0.5) continue;
    const over = (hard: boolean) => blocks.reduce((sum, b) => sum + (b.hard === hard ? Math.max(0, Math.min(b.x1, x + hw) - Math.max(b.x0, x - hw)) : 0), 0), cost = over(true) * 100 + over(false) * 3 + Math.abs(x - to);
    if (cost < least) { least = cost; best = x; }
  }
  return best;
}
