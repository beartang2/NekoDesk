/** 네코를 블록으로: 앱의 꾸미기 값(NekoAppearance)을 그대로 받는다 — 2D 와 같은 색(coat-colors)을 쓴다. 자세는 셈만 하고 그리지 않는다 */
import { coatColors, hex2rgb } from "../engine/coat-colors";
import type { NekoAppearance } from "../engine/neko-engine";
import { Grid, type Cell } from "./voxel-grid";
import { MeshBuilder, meshOf, type MeshData } from "./voxel-mesh";
import { around, mul, place, type Mat4 } from "./voxel-gl";

/** 고양이 블록 한 변. 방 안의 모든 것이 이 크기(또는 절반)의 블록이다 — 한 그림으로 보이게 하는 둘째 규칙 */
export const BLOCK = 2.2;
/** 귀 끝까지의 키(보통 다리) */
export const CAT_H = 30.8;

type RGB = [number, number, number];
const mix = (a: readonly number[], b: readonly number[], t: number): RGB => [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * t) as RGB;
const lum = (c: readonly number[]) => (c[0] * 0.299 + c[1] * 0.587 + c[2] * 0.114) / 255;
const sup = (x: number, y: number, z: number, rx: number, ry: number, rz: number, p: number) => Math.abs(x / rx) ** p + Math.abs(y / ry) ** p + Math.abs(z / rz) ** p <= 1;
const hash = (a: number, b: number) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
type Where = "body" | "head" | "ear" | "muzzle" | "leg" | "foot" | "tail";

/** 자리마다의 털색. stripe = 줄무늬 자리인가 */
function furOf(a: NekoAppearance) {
  const col = coatColors(a), P = new Set(a.patterns), q = (a.seed >>> 0) % 997, W = hex2rgb(col.white ?? "#f7f3ec");
  const one = (f: { body: string; stripe?: string; tip?: string }) => ({ body: hex2rgb(f.body), stripe: f.stripe ? hex2rgb(f.stripe) : null, tip: f.tip ? hex2rgb(f.tip) : null });
  const base = one(col), alt = col.alt ? one(col.alt) : base;
  return (w: Where, x: number, y: number, z: number, stripe = false): RGB => {
    let f = base;
    if (P.has("calico")) {
      // 삼색: 배·주둥이·다리는 흰 털, 등과 머리 위·꼬리에 두 색이 큼직하게
      if (w === "foot" || w === "leg" || w === "muzzle" || (w === "body" && (y < 9 || z > 4)) || (w === "head" && (y < 17.5 || (Math.abs(x) < 1.4 && z > 8)))) return W;
      const n = Math.sin(x * 0.3 + q) + Math.sin(y * 0.26 + q * 2.3) + Math.sin(z * 0.24 + q * 1.7);
      if (w === "body" && n < -0.9) return W;
      if (n < 0.75) f = alt;
    } else if (P.has("white") && (w === "foot" || w === "muzzle" || (w === "leg" && (z > 0 || y < 4)) || (w === "body" && (y < 9 || z > 4)) || (w === "head" && (y < 15 || (Math.abs(x) < 1.2 && z > 12))))) return W;
    if (f.tip) { if (w === "body" || w === "head") return stripe && f.stripe ? mix(f.body, f.stripe, 0.2) : f.body; return stripe && f.stripe ? f.stripe : f.tip; }
    return stripe && f.stripe ? f.stripe : f.body;
  };
}

export type CatMood = "basic" | "happy" | "sleep" | "sleepy" | "sulk" | "wow";
export interface CatMeshes { body: MeshData; head: MeshData; tail: MeshData; /** 앞 왼·앞 오·뒤 왼·뒤 오 */ legs: MeshData[]; /** 다리 길이만큼 몸이 뜬다 */ lift: number }
const LEGS: readonly [number, number][] = [[-4, 3.5], [4, 3.5], [-4, -9.5], [4, -9.5]];

/** 이 생김새의 몸. 생김새가 바뀔 때만 다시 만든다 */
export function catMeshes(a: NekoAppearance): CatMeshes {
  const S = BLOCK, fur = furOf(a), cell = (c: RGB): Cell => ({ c, a: 1, e: false }), long = a.fur === "long";
  const lift = { short: -2.2, normal: 0, long: 4.4 }[a.legs] ?? 0;
  const rx = { slim: 5.2, normal: 7.4, chubby: 9.2 }[a.build] ?? 7.4, ry = { slim: 5.6, normal: 6.2, chubby: 7 }[a.build] ?? 6.2;
  const body = new Grid(S).fill([-11, 11, 1, 19, -15, 9], (x, y, z, i, _j, k) => {
    const c = () => cell(fur("body", x, y, z, y > 7.4 && Math.sin((z + 3) * 1.05) > 0.45));
    if (sup(x, y - 3.8 - ry, z + 3, rx, ry, 10.5, 2.8)) return c();
    if (!long) return null;
    const q = (x / (rx - 0.4)) ** 2 + ((z + 3) / 10) ** 2; // 배 밑으로 늘어진 털
    return q < 1 && q > 0.45 && y > 4.6 - 2.6 * hash(i, k) && y < 8 ? c() : null;
  });
  const pink = (c: RGB) => mix(c, [240, 180, 208], 0.5);
  const head = new Grid(S).fill([-13, 13, 9, 33, 1, 19], (x, y, z, _i, j, k) => {
    const ax = Math.abs(x), ex = ax - 6.3, ey = y - 26.4;
    if (a.ear === "round" && Math.abs(z - 9) <= 1.6 && (ex / 3.3) ** 2 + (ey / 3.7) ** 2 <= 1) { const c = fur("ear", x, y, z); return cell(z > 9 && (ex / 1.9) ** 2 + ((ey + 0.2) / 2.4) ** 2 <= 1 ? pink(c) : c); }
    const w = 1.5 * hash(j, k + 7), ruff = long ? sup(x, y - 15.6, z - 8, 10.2 + w, 5 + w * 0.5, 5.6, 2.4) : a.fur === "medium" && sup(x, y - 15.6, z - 8, 10.1, 4, 5, 2.6);
    if (!sup(x, y - 19, z - 9, 9.6, 7.6, 7.2, 3) && !ruff) return null;
    if (z > 9 && (x / 3.9) ** 2 + ((y - 15) / 2.9) ** 2 <= 1) return cell(fur("muzzle", x, y, z));
    return cell(fur("head", x, y, z, (y > 21.8 && ax > 2.2 && ax < 4.4) || (ax > 7 && y > 17.6 && y < 19.8 && z < 13)));
  });
  const H = S / 2, ears = new Grid(H);
  if (a.ear === "pointy") ears.fill([-12, 12, 22, 33, 6, 12], (x, y, z) => { // 바깥 선은 머리 옆면에서 곧게, 안쪽 선은 비스듬히
    const ax = Math.abs(x), t = (y - 24) / 7, out = 8.8 - Math.max(0, t - 0.45) * 3.4, inn = 2.1 + t * 4.4;
    if (y > 30.9 || Math.abs(z - 8.8) > 1.7 || ax > out || ax < inn) return null;
    const c = fur("ear", x, y, z); return cell(z > 9.3 && y > 24.2 && y < 29 && ax < out - 1.1 && ax > inn + 1.1 ? pink(c) : c);
  });
  if (a.ear === "fold") ears.fill([-12, 12, 20, 32, 5, 19], (x, y, z) => { // 접힌 귀: 정수리에서 앞으로 덮인 뚜껑. 머리에 묻히지 않게 한 톤 짙게
    const e = Math.abs(Math.abs(x) - 6.2), up = y > 25.4 && y < 28.8 && z > 7.6 && z < 17.6, flap = y > 22.4 && y < 28.8 && z >= 16.4 && z < 17.7;
    if ((!up && !flap) || e > 3.1 - Math.max(0, 25 - y) * 0.75) return null;
    const c = fur("ear", x, y, z); return cell(mix(c, [58, 44, 52], flap ? 0.24 : 0.12));
  });
  const T: number[][] = [], n = a.tail === "bob" ? 9 : 40;
  for (let i = 0; i <= n; i++) { const t = i / 40, w = a.tail === "fluffy" ? 2.6 + 3.4 * Math.sin(Math.min(1, t * 1.1) * Math.PI * 0.58) * (t > 0.93 ? 0.8 : 1) : a.tail === "bob" ? 3 : 2.15 + (long ? 0.7 : 0); T.push([12 * t + 3 * t * t, -17 * t, w, t]); }
  const tail = new Grid(S).fill([-8, 8, -8, 24, -26, 6], (x, y, z) => {
    let m = 1, b = -1; for (const p of T) { const d = Math.hypot(x, y - p[0], z - p[1]) / p[2]; if (d < m) { m = d; b = p[3]; } }
    return b < 0 ? null : cell(fur("tail", 0, y * 0.5, z * 0.5, b > 0.7 || Math.floor(b * 9) % 2 === 0));
  });
  const legs = LEGS.map(([lx, lz]) => meshOf(new Grid(S).fill([-4, 4, -13, 1, -4, 5], (x, y0, z) => { const y = y0 + 7 + lift; return y <= 0 || y > 7.5 + lift || !sup(x, 0, z - (y < 2.4 ? 0.7 : 0), 2.3, 1, y < 2.4 ? 3 : 2.3, 3) ? null : cell(fur(y < 2.4 ? "foot" : "leg", lx + x, y, lz + z, y > 4 && y < 5.4)); })));
  const h = new MeshBuilder().grid(head).grid(ears), wc = lum(fur("head", 0, 20, 5)) < 0.3 ? [181, 174, 189] : [91, 81, 104];
  for (const k of [-1, 1]) for (const [y, d] of [[16.4, 1.1], [15, 0], [13.6, -1.1]]) h.rod([k * 8, y, 15], [k * 14.6, y + d, 13.6], 0.24, wc);
  return { body: meshOf(body), head: h.done(), tail: meshOf(tail), legs, lift };
}

/** 얼굴에 붙이는 도트 눈(블록의 1/4 칸). 윗변이 평평한 눈 — 사용자가 고른 모양. gaze = 눈동자가 옮겨 간 칸 */
export function catFace(a: NekoAppearance, mood: CatMood, gaze: readonly [number, number] = [0, 0]): MeshData {
  const b = new MeshBuilder(), D = 0.55, iris = hex2rgb(coatColors(a).eye), line = mix(iris, [0, 0, 0], 0.2), ink: RGB = [23, 19, 28];
  const px = (x: number, y: number, c: RGB, w = 1, h = 1) => { const X = (x - 16) * D, Y = 22.55 - y * D, Z = 15.46; b.quad([[X, Y - h * D, Z], [X + w * D, Y - h * D, Z], [X + w * D, Y, Z], [X, Y, Z]], [0, 0, 1], c); };
  const dark = lum(furOf(a)("head", 5, 19, 14)) < 0.25, near = (x: number, y: number, rx: number, ry: number, p: number) => Math.abs(x / rx) ** p + Math.abs(y / ry) ** p <= 1;
  for (const side of [0, 1]) {
    const cx = side ? 24.5 : 6.5, cy = 6.5, m = side ? -1 : 1;
    if (mood === "happy" || mood === "sleep") {
      for (let q = -5; q <= 5; q++) { const e = Math.abs(q), dy = mood === "happy" ? [-1, -1, -1, 0, 1, 2][e] : [2, 2, 2, 2, 1, 0][e]; px(cx - 0.5 + q, 7 + dy, dark ? iris : ink, 1, 2); }
      if (mood === "happy") px(side ? 27 : 1, 10, [240, 169, 196], 4, 2);
      continue;
    }
    const lid = (dx: number) => (mood === "sleepy" ? 0.5 : mood === "sulk" ? -1.7 + dx * m * 0.2 : -4.6), small = mood === "wow" ? 0.62 : 1;
    const inside = (x: number, y: number) => y - cy >= lid(x - cx) && near(x - cx, y - cy, 6.1, 6.1, 2.7);
    // 반짝임은 눈꺼풀 바로 아래에
    const gx = cx - 2.5 + gaze[0], gy = cy + Math.max(-3, Math.ceil(lid(0)) + 1) + Math.max(0, gaze[1]) + 0.5, gw = mood === "wow" ? 1 : 2, gh = mood === "sleepy" ? 1 : 2;
    for (let y = 0; y < 14; y++) for (let x = side * 16; x < side * 16 + 16; x++) {
      if (!inside(x, y)) continue;
      const edge = !inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1), lit = x >= Math.round(gx) && x < Math.round(gx) + gw && y >= Math.round(gy) && y < Math.round(gy) + gh;
      px(x, y, lit ? [255, 255, 255] : edge ? line : near((x - cx - gaze[0]) / small, (y - cy - gaze[1]) / small, 4.4, 4.6, 2.6) ? ink : iris);
    }
  }
  return b.done();
}

/** 0~1 로 섞는 자세. head = 고개(라디안) */
export interface CatPose { /** 숨쉬기·꼬리에 쓰는 시각(초) */ t: number; walk?: number; /** 걸음 위상 */ gait?: number; sit?: number; nap?: number; air?: number; yaw?: number; pitch?: number; still?: boolean }
export interface CatMatrices { body: Mat4; head: Mat4; tail: Mat4; legs: Mat4[] }
/** 자세 → 부위마다의 변환. root = 서 있는 자리·보는 쪽 */
export function catPose(p: CatPose, lift: number, root: Mat4): CatMatrices {
  const walk = p.walk ?? 0, sit = p.sit ?? 0, nap = p.nap ?? 0, air = p.air ?? 0, w = p.gait ?? 0, c = p.still ? 0 : 1, br = c * Math.sin(p.t * (2 - nap)), step = Math.abs(Math.sin(w)) * walk, hi = Math.max(0, lift);
  const up = mul(root, place(0, lift * (1 - nap), 0)), awake = 1 - nap;
  const put = (x: number, y: number, z: number, ry: number, rx: number, rz: number) => mul(up, place(x, y, z, ry, rx, rz));
  return {
    body: mul(put(0, 8 + br * 0.12 + step * 0.35 - 4.2 * nap, 4, 0, -(0.27 + hi * 0.055) * sit - 0.12 * air, 0), place(0, -8, -4)),
    head: mul(mul(up, place(0, br * 0.18 + step * 0.5 + 0.6 * sit - 10 * nap, 1.2 * nap)), around([0, 12, 5], place(0, 0, 0, (p.yaw ?? 0) * awake, 0.02 * br - (p.pitch ?? 0) * awake, c * Math.sin(p.t * 0.7) * 0.025 * awake))),
    tail: put(0, 12 - (3.6 + hi * 0.7) * sit - 6.5 * nap + br * 0.1, -12, c * Math.sin(p.t * (1.6 - nap)) * 0.16 * (1 - 0.6 * nap), 0.35 * nap + c * Math.sin(p.t * 1.1) * 0.05, 0),
    legs: LEGS.map(([x, z], i) => { const f = i < 2, ph = i === 0 || i === 3 ? 0 : Math.PI; return put(x, 7 - (f ? 0 : 4.6 + lift) * sit - 5 * nap, z + (f ? 2.2 : 1) * sit, 0, Math.sin(w + ph) * 0.5 * walk - (f ? 0.35 : 1.35) * sit - 1.45 * nap + (f ? -0.7 : 0.7) * air, 0); }),
  };
}
