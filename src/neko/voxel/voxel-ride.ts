/**
 * 네코가 타고 나는 것들의 입체(사용자 2026-12-26 — "날기 활동들이 네코한테 부자연스럽게 붙는다"). 2D 옆모습 그림을 부풀려 앞에 세우던 것을 버리고, 몸에 메는 것은
 * 몸통의 틀(catPose 의 body)에서 잰 자리에 짓는다. 떠 있는 것은 제 가운데나 매듭이 0 이다. 색은 포인트 색에서(종이·불꽃·별은 제 색). 움직임은 room/scene/rides
 */
import { SOLE_Y } from "./voxel-cat";
import { Grid, type Cell } from "./voxel-grid";
import { MeshBuilder, STRIDE, joined, meshOf, type MeshData } from "./voxel-mesh";
import { boundsOf } from "./voxel-pick";
import type { Mat4 } from "./voxel-gl";

export type RGB = [number, number, number];
type V3 = [number, number, number];
const TAU = Math.PI * 2, CELL = 1.1;
const mix = (a: readonly number[], b: readonly number[], k: number): RGB => [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * k) as RGB;
export const tint = (c: readonly number[], k: number): RGB => (k < 0 ? mix(c, [40, 28, 48], -k) : mix(c, [255, 255, 255], k));
const cell = (c: RGB, e = false, a = 1): Cell => ({ c, a, e });
/** 모서리가 둥근 상자 안인가(-1~1 로 잰 자리) */
const round = (x: number, y: number, z: number, p = 5) => Math.abs(x) ** p + Math.abs(y) ** p + Math.abs(z) ** p <= 1;
/** 상자 하나를 정한 크기로 */
function box(lo: V3, hi: V3, c: RGB): MeshData { const m = meshOf(new Grid(1).fill([0, 1, 0, 1, 0, 1], () => cell(c)), true); for (let i = 0; i < m.v.length; i += STRIDE) for (let a = 0; a < 3; a++) m.v[i + a] = lo[a] + m.v[i + a] * (hi[a] - lo[a]); return m; }

/** 등의 높이(몸 좌표): 꾸러미·날개·통이 얹히는 자리 */
export function backOf(body: MeshData): number { let y = 0; for (let i = 0; i < body.v.length; i += STRIDE) if (Math.abs(body.v[i]) < 2.4 && body.v[i + 2] > -9 && body.v[i + 2] < -5) y = Math.max(y, body.v[i + 1]); return y; }
/** 멜빵: 그 앞뒤 자리에서 몸을 한 바퀴 두르는 띠. 몸의 겉면을 그대로 떠 살짝 띄운 것이라 체형이나 옷에 상관없이 붙는다 */
export function strapsOf(body: MeshData, ink: RGB): MeshData {
  const b = new MeshBuilder(), { v } = body, c = tint(ink, -0.35), up = 0.35;
  for (let q = 0; q + 4 * STRIDE <= v.length; q += 4 * STRIDE) {
    const P = [0, 1, 2, 3].map((k) => [v[q + k * STRIDE], v[q + k * STRIDE + 1], v[q + k * STRIDE + 2]]), n = [v[q + 3], v[q + 4], v[q + 5]], z = P.reduce((s, p) => s + p[2], 0) / 4; if (Math.abs(n[2]) > 0.5 || !((z > -4.3 && z < -2) || (z > -10.9 && z < -8.6))) continue;
    b.quad(P.map((p) => p.map((w, a) => w + n[a] * up)), n, c);
  }
  return b.done();
}

const PACK_H = 5.5;
/** 낙하산 꾸러미에서 줄이 나오는 왼쪽·오른쪽 고리 */
export const packRings = (back: number): [V3, V3] => [[-4.6, back + PACK_H - 0.6, -8], [4.6, back + PACK_H - 0.6, -8]];
/** 낙하산 꾸러미: 등에 얹힌 가방과 뚜껑 */
export function packOf(back: number, ink: RGB): MeshData {
  const H = PACK_H, y0 = back - 2, main = tint(ink, 0.28), lid = tint(ink, 0.08), dark = tint(ink, -0.35), g = new Grid(CELL).fill([-6, 6, y0, back + H, -13, -3], (x, y, z) => {
    if (!round(x / 6, (y - (y0 + back + H) / 2) / ((H + 2) / 2), (z + 8) / 5)) return null; const top = y > back + H - 2.2; return cell(top && Math.abs(x) < 1 && z > -6 ? dark : top ? lid : main);
  });
  return meshOf(g);
}
/** 갓의 반지름. 아랫단의 가운데가 0 이고, 줄은 폭이 만나는 여덟 자리에 맨다 */
export const CANOPY = 17, GORES = 8;
export function canopyMesh(ink: RGB): MeshData {
  const s = 1.55, light = tint(ink, 0.78), main = tint(ink, 0.15), cap = tint(ink, -0.2), R = CANOPY;
  return meshOf(new Grid(s).fill([-R, R, 0, R, -R, R], (x, y, z) => {
    const u = ((Math.atan2(z, x) / TAU + 1) * GORES) % GORES, r = Math.hypot(x, z) / R, h = y / (R * 0.82), d = Math.hypot(r, h); if (d > 1 || d < 1 - (1.25 * s) / R || y < 1.9 * Math.sin(Math.PI * (u % 1))) return null; // 아랫단은 폭마다 둥글게 파인다
    return cell(r < 0.17 ? cap : Math.floor(u) % 2 ? light : main);
  }));
}
export const seam = (i: number): V3 => { const a = (i / GORES) * TAU; return [Math.cos(a) * CANOPY * 0.97, 0.5, Math.sin(a) * CANOPY * 0.97]; };

/** 날개 마디의 길이(어깨 → 끝) */
export const WING = [8, 7.6, 6.6];
const CHORD = [6.4, 9.4, 8.2, 3.6];
/** 날개 마디 하나: 뿌리가 0, 옆(side)으로 뻗고 뒤(-z)로 깃이 난다. 앞쪽 뼈대는 제 털, 깃은 포인트 색 */
export function wingMesh(i: number, side: 1 | -1, coat: RGB, ink: RGB): MeshData {
  const L = WING[i], pale = coat[0] + coat[1] + coat[2] > 380 ? tint(coat, -0.08) : tint(coat, 0.14), quill = [tint(ink, 0.3), tint(ink, 0.5), tint(ink, 0.66)];
  return meshOf(new Grid(CELL).fill(side > 0 ? [-1.1, L, -1.1, 1.1, -13.2, 2.2] : [-L, 1.1, -1.1, 1.1, -13.2, 2.2], (x, y, z) => {
    const u = Math.max(0, x * side), n = Math.floor(u / 2.2) + i * 4, chord = CHORD[i] + (CHORD[i + 1] - CHORD[i]) * (u / L) + (n % 2 ? 0 : 1.3), bone = z > -1.8 && z < 1.8 - (i === 2 ? u * 0.18 : 0); if (bone) return cell(coat); if (z > 0 || y > 0 || -z > chord) return null; // 뼈대는 두 겹, 깃은 한 겹
    return cell(-z < chord * 0.42 ? pale : quill[(n + (-z > chord * 0.78 ? 1 : 0)) % 3]);
  }));
}

const TANK_X = 3.3, TANK_UP = 3.4;
/** 제트팩의 불꽃이 나오는 두 자리(뒤쪽) */
export const nozzlesOf = (back: number): [V3, V3] => [[-TANK_X, back + TANK_UP, -15], [TANK_X, back + TANK_UP, -15]];
/** 제트팩: 등판 위에 나란한 통 둘 */
export function jetOf(back: number, ink: RGB): MeshData {
  const X = TANK_X, Y = back + TANK_UP, main = tint(ink, 0.3), lit = tint(ink, 0.6), dark = tint(ink, -0.35), black = tint(ink, -0.6), g = new Grid(CELL).fill([-7, 7, back - 2, back + 7, -15.4, 0], (x, y, z) => {
    const ax = Math.abs(x) - X, r = Math.hypot(ax, y - Y);
    if (z < -12.1) return r < 1.7 + (-12.1 - z) * 0.35 && r > (z < -14 ? 1 : 0) ? cell(black) : null; // 노즐: 뒤로 갈수록 벌어진다
    if (z < -4.4 ? r < 3.05 : Math.hypot(r / 3.05, (z + 4.4) / 3.6) < 1) return cell((z > -11 && z < -9.9) || (z > -6.6 && z < -5.5) ? dark : z > -3.3 ? lit : ax * Math.sign(x) < -1 && y > Y + 1 ? lit : main);
    return Math.abs(x) < 4.6 && y < back + 1 && z > -12 && z < -3.2 ? cell(dark) : null;
  });
  return meshOf(g);
}
/** 분사 불꽃: 0 에서 -z 로 뿜는다 */
export const flameMesh = (): MeshData => meshOf(new Grid(CELL).fill([-2.2, 2.2, -2.2, 2.2, -9.9, 0], (x, y, z) => { const t = -z / 9.9, r = Math.hypot(x, y); return r < 2.3 * (1 - t) ** 0.7 ? cell(t < 0.3 && r < 1.2 ? [255, 246, 214] : t < 0.6 ? [255, 206, 112] : [255, 154, 74], true) : null; }), true);

/** 풍선 줄을 매는 고리 */
export const padRing = (back: number): V3 => [0, back + 3.2, -7.7];
/** 그 고리가 달린 받침 */
export function padOf(back: number, ink: RGB): MeshData {
  const main = tint(ink, -0.12), dark = tint(ink, -0.45), g = new Grid(CELL).fill([-3.9, 3.9, back - 1.5, back + 1.7, -11.6, -4], (x, y, z) => (round(x / 3.9, (y - back - 0.1) / 1.7, (z + 7.8) / 3.8, 4) ? cell(main) : null));
  g.fill([-1.1, 1.1, back + 1.1, back + 3.3, -8.8, -6.6], () => cell(dark)); return meshOf(g);
}
/** 풍선의 반지름과, 매듭에서 가운데까지의 높이. 매듭이 0 이고 위로 뜬다 */
export const BALLOON = { r: 7.2, up: 7.2 * 1.1 * 1.45 };
export function balloonMesh(c: RGB): MeshData {
  const { r, up } = BALLOON, dark = tint(c, -0.28), shine = tint(c, 0.75), g = new Grid(CELL).fill([-r, r, 0, up + r * 1.1, -r, r], (x, y, z) => {
    const h = y - up, low = Math.max(0, -h / up), pinch = 1 - 0.62 * low * low * (0.6 + 0.4 * low), t = h / (h > 0 ? r * 1.1 : up); if (Math.hypot(x, z) > r * pinch * Math.sqrt(Math.max(0, 1 - t * t))) return null;
    return cell(Math.hypot(x + 3.1, h - 3.4, z - 4.4) < 2.1 ? shine : c);
  });
  g.fill([-1.1, 1.1, -1.1, 1.1, -1.1, 1.1], () => cell(dark)); return meshOf(g);
}

/** 로켓 부츠(발 하나에): 발을 덮는 통·밝은 발목 띠·짙은 밑창. 발의 틀 */
export function bootOf(foot: MeshData, ink: RGB): MeshData {
  const { lo, hi } = boundsOf(foot), e = 0.55, w = (y0: number, y1: number, p: number, c: RGB) => box([lo[0] - p, y0, lo[2] - p], [hi[0] + p, y1, hi[2] + p], c);
  return joined([w(lo[1] - 0.2, hi[1] + 1.7, e, tint(ink, 0.12)), w(hi[1] + 1.7, hi[1] + 2.7, e + 0.45, tint(ink, 0.55)), w(lo[1] - 1.2, lo[1] - 0.2, e + 0.3, tint(ink, -0.5)), box([lo[0] - e - 0.15, lo[1] - 0.2, hi[2] - 0.6], [hi[0] + e + 0.15, hi[1] + 0.3, hi[2] + e + 0.4], tint(ink, 0.34))]);
}
/** 부츠 밑창(발의 틀) */
export const BOOT_SOLE: V3 = [0, -SOLE_Y - 1.2, 0.4];
/** 망토 한 마디의 색(목덜미 → 끝)과 그 폭 */
export const capeInk = (ink: RGB, t: number): RGB => tint(ink, -0.32 + 0.34 * t);
export const capeWide = (t: number) => 9 + 7 * t;

/** 비눗방울의 반지름. 막(비치는 껍질)과 늘 카메라를 보는 둘레 */
export const BUBBLE = 21;
export function bubbleMesh(ink: RGB): { film: MeshData; rim: MeshData } {
  const s = 2.1, R = BUBBLE, hues: RGB[] = [[255, 150, 205], [255, 226, 130], [130, 208, 255], [190, 152, 255], tint(ink, 0.25)];
  const sheen = (a: number): RGB => { const t = (((a / TAU) * 5) % 5 + 5) % 5, i = Math.floor(t); return mix(hues[i], hues[(i + 1) % 5], t - i); };
  const film = new Grid(s).fill([-R, R, -R, R, -R, R], (x, y, z) => {
    const d = Math.hypot(x, y, z); if (d > R || d < R - s * 1.05) return null; const near = (p: V3, r: number) => Math.hypot(x / d - p[0], y / d - p[1], z / d - p[2]) < r;
    return near([-0.52, 0.6, 0.61], 0.2) ? cell([255, 255, 255], true, 0.85) : cell(tint(sheen(Math.atan2(y, x) + z * 0.06), 0.3), true, 0.13);
  });
  const rim = new Grid(CELL).fill([-R - 1, R + 1, -R - 1, R + 1, 0, CELL], (x, y) => { const d = Math.hypot(x, y); return d <= R + 0.4 && d > R - 1.0 ? cell(sheen(Math.atan2(y, x)), true, 0.62) : null; });
  return { film: meshOf(film, true), rim: meshOf(rim, true) };
}

/** 타는 별의 반지름. 윗면이 0 인 도톰한 다섯 꼭지 별이고 꼭지 하나가 앞(+z)을 본다 */
export const STAR = 17.5;
export function starMesh(gold: RGB, shine: RGB): MeshData {
  const edge = (a: number) => { const w = Math.abs((((a / TAU) * 5 + 0.5) % 1 + 1) % 1 - 0.5) * 2, q = 0.56, th = w * (Math.PI / 5), s = Math.sin(Math.PI / 5); return (STAR * q * s) / (q * Math.sin(Math.PI / 5 - th) + Math.sin(th)); }; // 꼭지와 골을 잇는 곧은 변
  return meshOf(new Grid(CELL).fill([-STAR, STAR, -4.4, 0, -STAR, STAR], (x, y, z) => {
    const r = Math.hypot(x, z), far = edge(Math.atan2(x, z)) - (y > -1.1 || y < -3.3 ? 1.4 : 0); if (r > far) return null; const t = r / far; return cell(y > -1.1 ? mix(shine, gold, Math.max(0, (t - 0.35) / 0.65)) : tint(gold, -0.1), y > -1.1 && t < 0.62);
  }));
}

/** 종이비행기의 길이. 접힌 선이 y 0, 코가 +z */
export const PLANE = 52;
export function planeMesh(ink: RGB): MeshData {
  const s = 1.3, L = PLANE, nose = 0.54 * L, white: RGB = [253, 252, 249], fold: RGB = [212, 206, 221], line: RGB = [176, 168, 194], wide = (z: number) => (nose - z) * 0.3;
  const g = new Grid(s).fill([-0.32 * L, 0.32 * L, -s, 0.12 * L, -0.46 * L, nose], (x, y, z) => { const ax = Math.abs(x), w = wide(z); if (ax > w || Math.floor(y / s) !== Math.floor((ax * 0.16) / s) - 1) return null; return cell(ax < s ? line : ax > w - s * 1.5 && z < 0.26 * L ? tint(ink, 0.1) : white); }); // 날개는 옆으로 갈수록 살짝 들린다
  g.fill([-s, s, -0.2 * L, -s, -0.44 * L, nose], (_x, y, z) => (-y < (nose - z) * 0.19 ? cell(fold) : null)); return meshOf(g, true); // 밑에 접힌 용골
}

/** 두 점을 잇는 넓은 띠의 틀(가운데가 0 인 단위 블록을 늘인다): 가로는 side 쪽 w, 두께 d */
export function ribbon(a: V3, b: V3, side: V3, w: number, d: number): Mat4 {
  const y = b.map((v, q) => v - a[q]) as V3, l = Math.hypot(...y) || 1e-6, u = y.map((v) => v / l), k = side[0] * u[0] + side[1] * u[1] + side[2] * u[2], x0 = side.map((v, q) => v - k * u[q]), n = Math.hypot(...x0) || 1, x = x0.map((v) => v / n), z = [x[1] * u[2] - x[2] * u[1], x[2] * u[0] - x[0] * u[2], x[0] * u[1] - x[1] * u[0]];
  return new Float32Array([...x.map((v) => v * w), 0, ...y, 0, ...z.map((v) => v * d), 0, ...a.map((v, q) => (v + b[q]) / 2), 1]);
}
