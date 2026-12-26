/**
 * 굴리고 쫓고 타는 놀잇감과 떠오르는 것들을 입체로(사용자 2026-12-26 — "활동들도 복셀에서는 3차원으로"): 털실 공·종이 공·태엽 쥐·나비·로봇청소기·비눗방울 고리, 음표·하트·
 * 반짝이. 가운데가 0 이고 +z 가 앞(가는 쪽)이다. 어디로 구르고 나는지는 room/scene/play, 놓는 것은 room/scene/props
 */
import { Grid, type Cell } from "./voxel-grid";
import { meshOf, type MeshData } from "./voxel-mesh";
import { tint, type RGB } from "./voxel-ride";
import { U } from "./voxel-desk";

const cell = (c: RGB, e = false, a = 1): Cell => ({ c, a, e });
/** 자리마다 늘 같은 난수 0~1 */
const speck = (x: number, y: number, z: number) => { const v = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453; return v - Math.floor(v); };

// ── 구르는 것 ──
export const YARN_R = 9 * U, SCRAP_R = 8.5 * U;
/** 털실 공: 세 방향으로 감긴 다발의 결이 보여 구르는 것이 보인다 */
export function yarnMesh(ink: RGB): MeshData {
  const r = YARN_R, s = 0.62, band = [tint(ink, 0.2), tint(ink, 0.48)], deep = tint(ink, -0.12);
  return meshOf(new Grid(s).fill([-r, r, -r, r, -r, r], (x, y, z) => {
    const q = Math.hypot(x, y, z); if (q > r) return null; const n = [x / q, y / q, z / q], w = n.map(Math.abs), a = w.indexOf(Math.max(...w)), t = Math.floor((n[(a + 1) % 3] * 0.8 + n[(a + 2) % 3] * 0.6) * 3.6 + 9); return cell(t % 3 === 0 ? deep : band[t % 2]);
  }));
}
/** 구겨진 종이 공: 울퉁불퉁하고 접힌 면은 옅은 포인트 색 그늘 */
export function scrapMesh(ink: RGB): MeshData {
  const r = SCRAP_R, s = 0.62; return meshOf(new Grid(s).fill([-r, r, -r, r, -r, r], (x, y, z) => { const a = speck(Math.round(x / 1.3), Math.round(y / 1.3), Math.round(z / 1.3)); return Math.hypot(x, y, z) > r * (0.84 + 0.16 * a) ? null : cell(a > 0.72 ? tint(ink, 0.7) : a > 0.5 ? tint(ink, 0.84) : [251, 250, 246]); }));
}
/** 태엽 쥐의 몸(바닥이 y = 0) */
export function mouseMesh(ink: RGB): MeshData {
  const s = 0.55, main = tint(ink, 0.3), belly = tint(ink, 0.12), ear = tint(ink, 0.6), dark = tint(ink, -0.55);
  const g = new Grid(s).fill([-2.4, 2.4, 0, 4, -4, 4.4], (x, y, z) => { const t = (z + 4) / 8.4, R = 2.4 * Math.sqrt(Math.max(0, Math.min(1, t * 5))) * (1 - 0.82 * Math.max(0, t - 0.25)); return R > 0.3 && Math.hypot(x / R, (y - 0.2) / (R * 1.45)) <= 1 ? cell(y < 0.7 ? belly : main) : null; });
  for (const d of [-1, 1]) { g.fill([d * 1.5 - 1.1, d * 1.5 + 1.1, 2.2, 4.8, 0.4, 1], (x, y) => (Math.hypot(x - d * 1.5, y - 3.5) < 1.15 ? cell(ear) : null)); g.set(Math.floor((d * 1.0) / s), 3, 5, cell(dark)); }
  g.fill([-0.5, 0.5, 0.6, 1.4, 3.8, 4.6], () => cell(tint(ink, -0.25))); return meshOf(g);
}
/** 등의 태엽: 축이 y, 고리 둘이 축 둘레를 돈다 */
export const keyMesh = (ink: RGB): MeshData => meshOf(new Grid(0.5).fill([-1.9, 1.9, 0, 3.4, -0.5, 0.5], (x, y) => ((y < 1.6 ? Math.abs(x) < 0.5 : Math.hypot(Math.abs(x) - 1, y - 2.4) < 0.95) ? cell(tint(ink, -0.2)) : null)), true);

// ── 나비 ──
/** 날개의 테두리(u = 앞쪽, v = 몸에서 멀어지는 쪽). 2D 나비와 같은 모양 */
const FORE = [[1.8, 0], [5.6, 5], [7.6, 11.6], [5.2, 14.4], [0.4, 12.6], [-2.4, 8.4], [-1, 2.4]], HIND = [[0.4, 0.2], [-0.2, 5.6], [-3, 9.6], [-7.2, 9.2], [-8.8, 5.2], [-6.8, 1.2], [-2.4, 0]];
const within = (P: number[][], u: number, v: number) => { let on = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if (P[i][1] > v !== P[j][1] > v && u < ((P[j][0] - P[i][0]) * (v - P[i][1])) / (P[j][1] - P[i][1]) + P[i][0]) on = !on; return on; };
/** 한쪽 날개 두 장(앞날개·뒷날개): 몸 축이 0, 옆(side)으로 뻗는다. 가장자리는 짙고 앞날개 끝에 흰 점 */
export function wingPair(side: 1 | -1, c1: RGB, c2: RGB): MeshData {
  const s = 0.6, k = 1.45 * U, W = 14.6 * k; return meshOf(new Grid(s).fill(side > 0 ? [0, W, 0, s, -9 * k, 8 * k] : [-W, 0, 0, s, -9 * k, 8 * k], (x, _y, z) => {
    const u = z / k, v = Math.abs(x) / k, fore = within(FORE, u, v), hind = !fore && within(HIND, u, v); if (!fore && !hind) return null; const edge = !within(fore ? FORE : HIND, u + (u > 0 ? 1.6 : -1.6), v + 1.6), c = fore ? c1 : c2;
    return cell(fore && Math.hypot(u - 4.6, v - 11.4) < 1.3 ? [255, 255, 255] : edge ? tint(c, -0.28) : v < 3 ? tint(c, 0.35) : c);
  }), true);
}
export const bugMesh = (): MeshData => { const c: RGB = [74, 59, 69], g = new Grid(0.55).fill([-0.8, 0.8, -0.8, 0.8, -3, 2], (x, y, z) => (Math.hypot(x / 0.8, y / 0.8, (z + 0.5) / 2.6) <= 1 ? cell(c) : null)); for (const d of [-1, 0]) for (let n = 0; n < 3; n++) g.set(d ? -1 - (n >> 1) : n >> 1, 1 + n, 3 + n, cell(c)); return meshOf(g); };

// ── 로봇청소기 ──
/** 반지름과 윗면의 높이(네코가 선다), 바닥에서 뜬 틈 */
export const ROBOT = { r: 50 * U, top: 19.6 * U, gap: 0.9 };
export function robotMesh(ink: RGB): MeshData {
  const { r, top, gap } = ROBOT, s = 0.8, white: RGB = [246, 243, 237], side: RGB = [226, 222, 216], band = tint(ink, 0.05), glass = tint(ink, -0.6);
  return meshOf(new Grid(s).fill([-r, r, gap, top, -r, r], (x, y, z) => {
    const q = Math.hypot(x, z), t = (y - gap) / (top - gap); if (q > r - (t < 0.2 ? s : 0)) return null; if (q < r - 2.4 && t < 0.8) return null; // 속은 비웠다(안 보인다)
    if (t > 0.8) return cell(Math.hypot(x, z - r * 0.72) < 1.7 ? tint(ink, 0.15) : Math.abs(q - r * 0.84) < 0.6 ? tint(ink, 0.55) : white); // 윗면: 앞쪽 단추와 테
    return cell(t > 0.28 && t < 0.62 ? (z > 0 && Math.abs(x) < r * 0.34 ? glass : band) : side);
  }));
}
export const LINT: RGB = [168, 160, 168];

// ── 떠오르는 것 ──
/** 비눗방울 막대의 고리(가운데가 0, xy 판) */
export const loopMesh = (ink: RGB): MeshData => meshOf(new Grid(0.45).fill([-1.7, 1.7, -2.4, 2.4, -0.45, 0.45], (x, y) => { const q = Math.hypot(x / 1.7, y / 2.4); return q <= 1 && q > 0.62 ? cell(tint(ink, 0.12)) : null; }), true);
/** 음표 하나, 또는 이어진 둘 */
export function noteMesh(ink: RGB, two: boolean): MeshData {
  const s = 0.45, g = new Grid(s), c = cell(ink), hs = two ? [[-1.5, -1.6], [1.6, -1.1]] : [[-0.4, -1.6]];
  for (const [x, y] of hs) { g.fill([x - 1.1, x + 1.1, y - 0.8, y + 0.8, -0.8, 0.8], (a, b, z) => (Math.hypot((a - x) / 1.1, (b - y - (a - x) * 0.25) / 0.8, z / 0.8) <= 1 ? c : null)); g.fill([x + 0.6, x + 1.05, y, y + 4, -0.45, 0.45], () => c); }
  if (two) g.fill([-0.9, 2.65, 2.2, 3.2, -0.45, 0.45], (a, b) => (Math.abs(b - 2.45 - a * 0.15) < 0.5 ? c : null)); else g.fill([0.2, 1.9, 0.8, 2.5, -0.45, 0.45], (a, b) => (Math.abs(b - 2.3 + (a - 0.4) * 0.8) < 0.5 ? c : null)); return meshOf(g, true);
}
export const heartMesh = (c: RGB): MeshData => meshOf(new Grid(0.22).fill([-1.3, 1.3, -1.2, 1.3, -0.8, 0.8], (x, y, z) => { const a = x * x + 2.25 * z * z + y * y - 1; return a * a * a - x * x * y * y * y - 0.1125 * z * z * y * y * y <= 0 ? cell(c) : null; }), true);
/** 반지름 1 인 알갱이(부스러기·연기·물방울) */
export const dropMesh = (c: RGB, glow = false): MeshData => meshOf(new Grid(0.5).fill([-1, 1, -1, 1, -1, 1], (x, y, z) => (Math.hypot(x, y, z) <= 1.05 ? cell(c, glow) : null)), true);
/** 네 꼭지로 뾰족한 반짝이(반지름 1) */
export const twinkleMesh = (c: RGB): MeshData => meshOf(new Grid(0.2).fill([-1, 1, -1, 1, -1, 1], (x, y, z) => (Math.abs(x) ** 0.55 + Math.abs(y) ** 0.55 + Math.abs(z) ** 0.55 <= 1.12 ? cell(c, true) : null)), true);
/** 얇은 조각: 깃털(길쭉한 잎)과 풍선 조각(세모), 상자에서 나온 종이 */
export const featherMesh = (c: RGB): MeshData => meshOf(new Grid(0.2).fill([-1, 1, -0.4, 0.4, 0, 0.2], (x, y) => (Math.abs(y) < 0.36 * (1 - x * x) + 0.05 ? cell(Math.abs(y) < 0.1 ? tint(c, -0.15) : c) : null)), true);
export const shardMesh = (c: RGB): MeshData => meshOf(new Grid(0.25).fill([-1, 1, -0.75, 0.75, 0, 0.25], (x, y) => (Math.abs(x) < 0.75 - y ? cell(c) : null)), true);
export const sheetMesh = (): MeshData => meshOf(new Grid(0.42).fill([-1.9, 1.9, -2.5, 2.5, 0, 0.42], (x, _y, _z, _i, j) => cell(j % 2 && Math.abs(x) < 1.4 ? [207, 201, 214] : [251, 250, 246])), true);
