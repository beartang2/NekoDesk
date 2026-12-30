/** 네코를 블록으로: 앱의 꾸미기 값(NekoAppearance)을 그대로 받는다 — 2D 와 같은 색(coat-colors)을 쓴다. 자세는 셈만 하고 그리지 않는다 */
import { coatColors, hex2rgb } from "../engine/coat-colors";
import { eyeShapeOf } from "../engine/eye-shape";
import type { NekoAppearance } from "../engine/neko-engine";
import { Grid, type Cell } from "./voxel-grid";
import { dress, type Cloth, type Drape } from "./voxel-wear";
import { MeshBuilder, STRIDE, meshOf, type MeshData } from "./voxel-mesh";
import { around, at3, mul, place, type Mat4 } from "./voxel-gl";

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
export interface CatMeshes { body: MeshData; head: MeshData; /** 꼬리 마디(뿌리부터). 마디마다 제 -z 쪽으로 뻗는다 */ tail: MeshData[]; /** 마디 굵기(반지름) */ tailR: number[]; /** 앞 왼·앞 오·뒤 왼·뒤 오, 다리마다 [윗마디, 아랫마디, 발] 차례로 열둘 */ legs: MeshData[]; /** 다리 길이만큼 몸이 뜬다 */ lift: number; /** 다리가 가운데에서 벌어진 거리(체형마다) */ stance: number; /** 망토의 가로 띠들(입었을 때만). 목부터 차례로 */ drape?: { rows: MeshData[]; step: number; y: number; z: number; back: number; half: number; side: number[] } }
/** 다리 자리의 앞뒤(앞다리, 뒷다리)와 좌우 부호 */
const LEGS: readonly [number, number][] = [[-1, 3.5], [1, 3.5], [-1, -9.5], [1, -9.5]];
/** 2D 네코(LEG_DEFS·LEG_LENS)와 같은 걸음: 왼뒤 → 왼앞 → 오뒤 → 오앞 차례로 딛고, 한 걸음의 62% 는 발이 바닥에 붙어 있다 */
const STEP_AT = [0.25, 0.75, 0, 0.5], DUTY = 0.62, SOLE = 1.1;
/** 발의 틀에서 발바닥까지 */
export const SOLE_Y = SOLE;
/** 윗마디·아랫마디 길이. 서 있을 때도 살짝 굽어 있게 뿌리에서 발목까지보다 조금 길다. 짧은 다리는 윗마디가, 긴 다리는 아랫마디가 길다(2D 의 몫 그대로) */
const boneOf = (lift: number, front: boolean): [number, number] => { const all = (7 + lift - SOLE) / 0.86, [h, f] = lift < 0 ? [0.58, 0.44] : lift > 0 ? [0.46, 0.32] : [0.508, 0.357], k = front ? f : h; return [all * k, all * (1 - k)]; };
/** 발이 바닥에 붙어 뒤로 밀리는 거리 */
const sweepOf = (lift: number) => 3.2 + 0.55 * (7 + lift - SOLE);
/** 한 걸음(gait 2π)에 나아가는 거리. 이만큼 움직이면 발이 미끄러지지 않는다 */
export const catStride = (lift: number) => sweepOf(lift) / DUTY;

/**
 * 접힌 귀가 얼굴에 닿는 밑선에 가는 선을 긋는다 — 앞과 접힌 자리까지의 옆(사용자 2026-12-24): 귀와 얼굴이 같은 색이면 어디까지가 귀인지 안 보인다. 접힌 끝과 귀
 * 몸통은 한 장이라 그 사이(세로)엔 안 긋고, 접힌 자리 뒤는 머리에서 이어지는 데라 안 긋는다. 색이 다른 자리(포인트·얼룩)에도 안 긋는다. 선은 같은 털색을 진하게 — 어두운 털이면 밝게. 블록을 칠하는 게 아니라 블록보다 가는 띠다
 */
/** 이 앞뒤 칸부터 선을 긋는다: 귀가 접히는 자리(FOLD 의 첫 단) */
const CREASE = 9;
/** 귀 격자에서 이 줄(y 칸) 밑은 귀가 아니라 관자놀이다: 들어간 자리를 반 칸으로 메운 머리털 */
const TEMPLE = 22;
/** 귀가 정수리에서 솟는 높이(머리 좌표): 머리 블록의 맨 윗면. 이 위는 다 귀다 */
export const EAR_ROOT = 12 * BLOCK;
function seam(b: MeshBuilder, ears: Grid, head: Grid) {
  const H = ears.s, n = Math.round(head.s / H), W = 0.3, at = (i: number, j: number, k: number) => head.get(Math.floor(i / n), Math.floor(j / n), Math.floor(k / n));
  for (const [key, { c }] of ears.cells) {
    const [i, j, k] = Grid.at(key), under = ears.get(i, j - 1, k), skin = at(i, j - 1, k) ?? (j === TEMPLE ? under : undefined); if (k < CREASE || j < TEMPLE || !skin || (under && j > TEMPLE) || Math.hypot(...skin.c.map((v, q) => v - c[q])) > 60) continue;
    const l = lum(c), ink = l < 0.3 ? mix(c, [255, 255, 255], 0.26) : (c.map((v) => l * 188 + (v * 0.74 - l * 188) * 1.25) as RGB), x0 = i * H, x1 = x0 + H, y0 = j * H, y1 = y0 + W, z0 = k * H, z1 = z0 + H, o = 0.06;
    const open = (a: number, q: number) => !ears.get(a, j, q) && !at(a, j, q);
    if (open(i, k + 1)) b.quad([[x0, y0, z1 + o], [x1, y0, z1 + o], [x1, y1, z1 + o], [x0, y1, z1 + o]], [0, 0, 1], ink);
    if (open(i + 1, k)) b.quad([[x1 + o, y0, z1], [x1 + o, y0, z0], [x1 + o, y1, z0], [x1 + o, y1, z1]], [1, 0, 0], ink);
    if (open(i - 1, k)) b.quad([[x0 - o, y0, z0], [x0 - o, y0, z1], [x0 - o, y1, z1], [x0 - o, y1, z0]], [-1, 0, 0], ink);
  }
}
/** 꼭짓점을 옮긴다(블록을 쌓은 뒤 모양을 조금 바꿀 때) */
function warp(m: MeshData, f: (x: number, y: number, z: number) => [number, number, number]): MeshData { for (let i = 0; i < m.v.length; i += STRIDE) m.v.set(f(m.v[i], m.v[i + 1], m.v[i + 2]), i); return m; }
/** 꼬리 마디 하나의 길이 */
export const TAIL_STEP = 3.3;
/** 마디마다의 굵기. 복슬 꼬리는 끝으로 갈수록 굵은 붓 모양 */
function tailRadii(a: NekoAppearance): number[] {
  const n = a.tail === "bob" ? 2 : 6;
  return Array.from({ length: n }, (_, i) => { const t = (i + 0.5) / n; return a.tail === "fluffy" ? 2.7 + 3.1 * Math.sin(Math.min(1, t * 1.05) * Math.PI * 0.6) * (i === n - 1 ? 0.82 : 1) : a.tail === "bob" ? 3 : 2 + (a.fur === "long" ? 0.8 : 0); });
}

/** 이 생김새의 몸. 생김새나 입은 옷이 바뀔 때만 다시 만든다. wear = 입은 옷(아래 옷부터 — 뒤의 것이 위에 온다) */
export function catMeshes(a: NekoAppearance, wear: readonly Cloth[] = []): CatMeshes {
  const S = BLOCK, fur = furOf(a), cell = (c: RGB): Cell => ({ c, a: 1, e: false }), long = a.fur === "long";
  const lift = { short: -2.2, normal: 0, long: 4.4 }[a.legs] ?? 0;
  const rx = { slim: 5.2, normal: 7.4, chubby: 9.2 }[a.build] ?? 7.4, ry = { slim: 5.6, normal: 6.2, chubby: 7 }[a.build] ?? 6.2;
  const body = new Grid(S).fill([-11, 11, 1, 22, -15, 10], (x, y, z, i, _j, k) => {
    const c = () => cell(fur("body", x, y, z, y > 7.4 && Math.sin((z + 3) * 1.05) > 0.45));
    if (sup(x, y - 3.8 - ry, z + 3, rx, ry, 10.5, 2.8)) return c();
    // 목덜미: 등에서 뒤통수로 이어지는 살. 없으면 옆에서 볼 때 머리가 따로 떠 있다
    if (sup(x, y - 14.2, z - 2.2, Math.min(rx, 7) * 0.84, 5.6, 6.6, 2.2)) return c();
    if (!long || wear.length) return null; // 옷을 입으면 배 밑 털은 옷 속에 눌린다
    const q = (x / (rx - 0.4)) ** 2 + ((z + 3) / 10) ** 2; // 배 밑으로 늘어진 털
    return q < 1 && q > 0.45 && y > 4.6 - 2.6 * hash(i, k) && y < 8 ? c() : null;
  });
  const coat = new Grid(S / 2); let drape: Drape | null = null; for (const w of wear) drape = dress(body, coat, { cy: 3.8 + ry, rx, ry }, w) ?? drape;
  const pink = (c: RGB) => mix(c, [240, 180, 208], 0.5);
  // 머리: 얼굴(앞)은 도트 눈을 붙이게 평평하고, 뒤로 갈수록 좁아지며 내려가 목덜미에 닿는다
  const skull = (x: number, y: number, z: number) => { if (z >= 8.4) return sup(x, y - 19, z - 9, 9.6, 7.6, 7.2, 3); const t = (8.4 - z) / 10.4, k = Math.sqrt(Math.max(0, 1 - t * t)); return t < 1 && sup(x, y - 19 + 2.6 * t * t, 0, 9.5 * k ** 0.9, 7.6 * k, 1, 2.5); };
  const head = new Grid(S).fill([-13, 13, 9, 29, -3, 19], (x, y, z, _i, j, k) => {
    const ax = Math.abs(x), w = 1.5 * hash(j, k + 7), ruff = long ? sup(x, y - 15.6, z - 8, 10.2 + w, 5 + w * 0.5, 5.6, 2.4) : a.fur === "medium" && sup(x, y - 15.6, z - 8, 10.1, 4, 5, 2.6);
    // 정면이 네모나 보이지 않게(사용자 2026-12-24): 볼이 가장 넓고, 관자놀이와 턱(두 단)은 한 칸씩 들어간다. 볼털은 그대로 둔다
    const narrow = ax > S * (y < S * 6 ? 2 : y < S * 7 || y > S * 10 ? 3 : 4);
    if ((!skull(x, y, z) || narrow) && !ruff) return null;
    return cell(fur("head", x, y, z, (a.ear !== "fold" && y > 21.8 && ax > 2.2 && ax < 4.4) || (ax > 7 && y > 17.6 && y < 19.8 && z < 13)));
  });
  const H = S / 2, ears = new Grid(H);
  // 귀는 셋 다 같은 삼각형이다(2D 의 EAR_SHAPES 와 같은 뜻): 바깥 선은 볼보다 반 칸 안쪽에서 곧게, 안쪽 선은 정수리에서 비스듬히. 다른 건 높이와 끝뿐 —
  // 뾰족은 길고 날카롭게, 짧은 귀(round)는 짧고 끝이 넓게(곰 귀가 아니다), 접힌 귀는 낮은 삼각형의 끝이 앞으로 꺾인다. 앞은 오목해 분홍 속이 보이고 뒤는 볼록하다
  // 작은 모양이라 식으로 깎으면 자투리 블록이 남거나 하나씩 빠진다: 줄(y 칸)마다 [안쪽 칸, 바깥 칸, 분홍 처음, 분홍 끝]을 정해 놓는다. 분홍 둘레와 뒤에는
  // 늘 털 한 겹이 있다(뒤에서 분홍이 비치지 않게)
  const NONE = 99, EAR: Record<NekoAppearance["ear"], Record<number, [number, number, number, number]>> = {
    pointy: { 24: [1, 6, 2, 5], 25: [2, 6, 3, 5], 26: [3, 6, 4, 5], 27: [4, 6, 5, 5], 28: [5, 5, NONE, NONE] },
    round: { 24: [2, 6, 3, 5], 25: [3, 6, 4, 5], 26: [4, 5, NONE, NONE] },
    fold: { 24: [2, 6, NONE, NONE], 25: [2, 6, NONE, NONE] },
  };
  const rows = EAR[a.ear] ?? EAR.pointy, base = Math.min(...Object.keys(rows).map(Number)), topRow = Math.max(...Object.keys(rows).map(Number)), EAR_Z = 8; // 앞면이 든 칸
  ears.fill([-9 * H, 9 * H, (TEMPLE - 2) * H, (topRow + 1) * H, 3 * H, (EAR_Z + 1) * H], (x, y, z, _i, j, k) => {
    if (head.get(Math.floor(x / S), Math.floor(y / S), Math.floor(z / S))) return null; // 머리와 겹친 데는 안 놓는다(겉면이 겹치면 색이 비친다)
    const [c0, c1, p0, p1] = rows[j] ?? [rows[base][0], rows[base][1], NONE, NONE], c = Math.floor(Math.abs(x) / H); if (c < c0 || c > c1) return null;
    // 접힌 귀의 뒤는 정수리에서 완만히 올라오고, 선 귀의 뒤는 가운데가 볼록하다(위로 갈수록 얇다)
    const inner = c > c0 && c < c1, back = a.ear === "fold" ? (y > 25.8 + (z - 4.2) * 0.62 ? NONE : 4) : inner ? Math.min(6, 4 + Math.max(0, j - base)) : 6; if (k < back) return null;
    const hollow = c >= p0 && c <= p1; if (hollow && k === EAR_Z) return null;
    const f = fur(j < TEMPLE ? "head" : "ear", x, y, z); return cell(hollow && k === EAR_Z - 1 ? pink(f) : f);
  });
  // 꺾인 끝: 이마 위로 내려앉으며 좁아지는 두 단. 앞뒤 칸(z)마다 [안쪽 칸, 바깥 칸, 맨 윗줄]을 정해 자투리 블록이 없게 한다. 밑은 머리까지
  // 채워 옆에서 봐도 떠 있지 않고, 앞 단은 정수리 위에만 둬 이마 모서리로 흘러내리지 않는다. 색은 귀와 같다(그늘을 따로 칠하지 않는다 — 사용자 2026-12-24)
  const FOLD: Record<number, [number, number, number]> = { 9: [2, 6, 25], 10: [2, 6, 25], 11: [2, 6, 25], 12: [3, 5, 24], 13: [3, 5, 24] };
  if (a.ear === "fold") ears.fill([-9, 9, 22, 30, 9 * H, 14 * H], (x, y, z) => {
    const k = Math.floor(z / H), c = Math.floor(Math.abs(x) / H), [c0, c1, top] = FOLD[k]; if (c < c0 || c > c1 || y > (top + 1) * H || head.get(Math.floor(x / S), Math.floor(y / S), Math.floor(z / S))) return null;
    return cell(fur(y < TEMPLE * H ? "head" : "ear", x, y, z));
  });
  // 꼬리 마디: 두 칸 길이의 토막 + 앞 마디 속에 끼우는 가는 꽂이. 토막끼리 겉면이 겹치면 화면이 얼룩지고(z 파이팅), 꽂이가 없으면 휠 때 틈이 난다.
  // 셋이 돌아가며 조금씩 가늘게 해 휜 안쪽에서 옆면이 겹치지 않게 한다
  const R = tailRadii(a), n = R.length, tail = R.map((w, i) => {
    const tip = i === n - 1, stripe = i % 2 === 0 || i >= n - 2;
    const seg = new Grid(S).fill([-8, 8, -8, 8, -S * (tip ? 3 : 2), S], (x, y, z) => { const r = z < -S * 2 ? w * 0.72 : w; return Math.max(Math.abs(x), Math.abs(y)) < S * 0.6 || Math.hypot(x, y) <= r ? cell(fur("tail", 0, 6 + i * 1.6, -i * 2.2, stripe)) : null; });
    return warp(meshOf(seg), (x, y, z) => { const k = (z > 0.01 ? 0.84 : 1) * [1, 0.965, 0.93][i % 3]; return [x * k, y * k, (z * TAIL_STEP) / (S * 2)]; });
  });
  // 다리: 몸통 겉면보다 조금 안쪽에 오게 체형에 맞춰 벌린다(날씬한 몸에 보통 간격이면 다리가 몸 밖으로 나온다). 날씬하면 다리도 가늘다
  const slim = a.build === "slim", stance = { slim: 2.3, normal: 3.8, chubby: 5.6 }[a.build] ?? 3.8, wide = slim ? 3.3 : 4.4;
  // 상자 하나를 n 칸으로 쌓아 정한 크기로 맞춘다(마디 길이가 칸에 안 떨어져도). paint 는 위에서 몇째 줄인가
  const slab = (n: [number, number, number], lo: [number, number, number], hi: [number, number, number], paint: (row: number, x: number, z: number) => RGB) => warp(meshOf(new Grid(1).fill([0, n[0], 0, n[1], 0, n[2]], (x, y, z) => cell(paint(n[1] - 1 - Math.floor(y), x, z)))), (x, y, z) => [lo[0] + (x / n[0]) * (hi[0] - lo[0]), lo[1] + (y / n[1]) * (hi[1] - lo[1]), lo[2] + (z / n[2]) * (hi[2] - lo[2])]);
  const legs = LEGS.flatMap(([side, lz], q) => {
    const [up, down] = boneOf(lift, q < 2), nx = slim ? 3 : 4, w = wide / 2, x = side * stance, rows = (l: number) => Math.max(1, Math.round(l / H));
    // 마디는 관절을 조금 지나 겹쳐 굽어도 틈이 없다. 폭을 조금씩 달리해 옆면이 겹치지 않는다
    // 소매·바짓가랑이: 다리의 그 몫까지 옷 색, 마지막 줄은 끝동. 위에 입은 옷이 먼저다
    const sleeve = [...wear].reverse().map((c) => c.legs[[1, 3, 0, 2][q]]).find((c) => c), share = up / (up + down), nu = rows(up + 1.2), nd = rows(down + 0.8);
    const cloth = (from: number, part: number, n: number, row: number) => { const at = (r: number) => from + ((r + 0.5) / n) * part; return !sleeve || at(row) > sleeve.reach ? null : at(row + 1) > sleeve.reach ? sleeve.cuff : sleeve.col; };
    return [
      slab([nx, nu, nx], [-w, -up - 0.8, -w], [w, 0.8, w], (row) => cloth(0, share, nu, row) ?? fur("leg", x, 5.5, lz)),
      slab([nx, nd, nx - 1], [-w * 0.9, -down, -w * 0.78], [w * 0.9, 0.8, w * 0.78], (row) => cloth(share, 1 - share, nd, row) ?? fur("leg", x, 2.8, lz, row < 2)),
      slab([nx, 2, nx + 1], [-w * 0.95, -SOLE, -w * 0.9], [w * 0.95, SOLE * 0.9, w + 1.2], () => fur("foot", x, 1, lz)),
    ];
  });
  // 주둥이: 입가 얼룩이 작은 한 칸 앞으로 나온다(사용자 2026-12-26 — 납작한 네모로 보였다). 아래 두 귀퉁이는 한 칸씩 깎는다 — 뒤에 칠해 두면 깎아도
  // 네모로 보여, 얼룩은 이 칸들뿐이다. 줄마다 [처음, 끝). 위쪽은 눈 밑까지, 맨 윗줄은 코와 그 양옆 한 칸(눈의 깎인 안쪽 귀퉁이 자리라 눈을 안 가린다)
  const FACE_K = Math.round(15.4 / H), SNOUT: [number, number, number][] = [[12, -3, 3], [13, -4, 4], [14, -4, 4], [15, -2, 2]];
  for (const [j, i0, i1] of SNOUT) for (let i = i0; i < i1; i++) ears.set(i, j, FACE_K, cell(fur("muzzle", (i + 0.5) * H, (j + 0.5) * H, 16)));
  // 코: 두 눈 밑 사이, 주둥이 위에 한 칸 튀어나온 분홍(털색에 조금 섞는다)
  for (const i of [-1, 0]) ears.set(i, 15, FACE_K + 1, cell(mix(fur("muzzle", (i + 0.5) * H, 15.5 * H, 16), [236, 132, 158], 0.4)));
  const h = new MeshBuilder().grid(head).grid(ears); if (a.ear === "fold") seam(h, ears, head);
  const wc = lum(fur("head", 0, 20, 5)) < 0.3 ? [181, 174, 189] : [91, 81, 104];
  // 수염: 짧은 두 가닥을 코 쪽에 모아 앞으로 뻗는다. 볼 밖으로 길게 퍼지면 허공에 뜬 것처럼 보인다(사용자 2026-12-24)
  for (const k of [-1, 1]) for (const [y, d] of [[15.6, 0.45], [14.2, -0.45]]) h.rod([k * 6, y, 15.3], [k * 9.2, y + d, 17], 0.24, wc);
  // 몸통을 아주 조금 작게: 목덜미와 뒤통수, 엉덩이와 꼬리가 같은 격자라 겉면이 똑같은 자리에 겹쳐 얼룩졌다. 고개가 살짝 기울어도(0.025) 안 닿을 만큼 띄운다(목덜미는 조금 더)
  return { body: warp(new MeshBuilder().grid(body).grid(coat).done(), (x, y, z) => [x * (y > 13.3 ? 0.9 : 0.93), y * 0.985, z + 0.12]), head: h.done(), tail, tailR: R, legs, lift, stance, ...(drape ? { drape: { ...(drape as Drape), rows: (drape as Drape).rows.map((g, q) => { const odd = Math.floor(q / 3) % 2; return warp(meshOf(g), (x, y, z) => [x * (odd ? 0.99 : 1), y * (odd ? 0.985 : 1) - (odd ? 0.04 : 0), z * 1.12]); }) } } : {}) };
}

/**
 * 얼굴에 붙이는 도트 눈(사용자 2026-12-24). 동그란 눈을 잔 도트로 흉내 내지 않고, 귀와 같은 크기의 큰 도트 5×5 칸으로 새로 짰다: 눈 색 바탕,
 * 3×3 동공, 반짝임 한 칸. 동공이 보는 쪽으로 한 칸 움직여 시선이 읽힌다 — 가장자리에 닿으니, 눈 색보다 조금 짙은 가는 외곽선으로 감싸 눈 밖으로
 * 나간 것처럼 안 보이게 한다. 웃는 눈과 감은 눈은 같은 눈 색의 선이고, 반 칸씩 어긋나게 이어 얇아도 안 끊긴다.
 * 눈 모양(사용자 2026-12-30): 올라간 눈은 바깥 위 귀퉁이를 남기고 코 쪽 위를 한 칸 더 깎는다. 시크한 눈은 맨 윗줄이 눈꺼풀에 덮였다(놀라면 다 뜬다).
 * gaze = 보는 쪽(부호만 쓴다. x 는 화면 오른쪽, y 는 아래가 양수)
 */
export function catFace(a: NekoAppearance, mood: CatMood, gaze: readonly [number, number] = [0, 0]): MeshData {
  const shape = eyeShapeOf(a), b = new MeshBuilder(), D = BLOCK / 2, N = 5, LINE = 0.25, iris = hex2rgb(coatColors(a).eye), rim = mix([0, 0, 0], iris, 0.8), ink: RGB = [23, 19, 28], white: RGB = [255, 255, 255], blush: RGB = [240, 169, 196];
  // 얼굴 앞면(15.4)에서 띄운 세 겹: 외곽선·볼 < 눈
  const rect = (x0: number, y0: number, x1: number, y1: number, z: number, c: RGB) => b.quad([[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], [0, 0, 1], c), BACK = 15.46, FRONT = 15.5;
  const gx = Math.sign(Math.round(gaze[0])), gy = Math.sign(Math.round(gaze[1]));
  for (const side of [-1, 1]) {
    const left = side > 0 ? D : -(N + 1) * D; // 두 눈 사이는 두 칸
    if (mood === "happy" || mood === "sleep") {
      const up = mood === "happy" ? [0, 0.8, 1.2, 0.8, 0] : [0.55, 0, 0, 0, 0.55], y = mood === "happy" ? 18.9 : 18.4, h = 0.85 * D, edge = mix([0, 0, 0], iris, 0.62), box = up.map((e, u): [number, number, number, number] => [left + u * D, y + e * D - h, left + (u + 1) * D, y + e * D]);
      // 눈 색 선만으로는 비슷한 털(치즈)에 묻힌다: 짙은 테를 두르되, 털 쪽으로 짧게 옅어져 스며들게 한다. 비치는 면은 놓은 차례로 그려져 볼·테·선 순서로 놓는다
      if (mood === "happy") rect(side > 0 ? 4.4 : -6.6, 16.2, side > 0 ? 6.6 : -4.4, 17.1, BACK - 0.02, blush);
      const fade = (pts: [number, number][], al: number[]) => b.quad(pts.map(([px, py]) => [px, py, BACK]), [0, 0, 1], edge, al), G = 0.42, T = 0.62;
      for (const [x0, y0, x1, y1] of box) for (const [X0, X1, l, r] of [[x0 - G, x0, 0, T], [x0, x1, T, T], [x1, x1 + G, T, 0]]) for (const [Y0, Y1, d, t] of [[y0 - G, y0, 0, T], [y0, y1, T, T], [y1, y1 + G, T, 0]]) fade([[X0, Y0], [X1, Y0], [X1, Y1], [X0, Y1]], [Math.min(l, d), Math.min(r, d), Math.min(r, t), Math.min(l, t)]);
      for (const [x0, y0, x1, y1] of box) rect(x0, y0, x1, y1, FRONT, iris);
      continue;
    }
    // u 왼→오, v 위→아래(기본 눈의 첫 줄이 0), nth 코 쪽에서 센 칸
    const tall = mood === "wow" ? -1 : 0, nth = (u: number) => (side > 0 ? u : N - 1 - u);
    const corner = (u: number, v: number) => v === N - 1 || shape !== "up" ? (u === 0 || u === N - 1) && (v === tall || v === N - 1) : nth(u) === 0 && v <= tall + 1;
    const sulk = shape === "chic" ? N - 1 : 2; // 삐진 눈에서 두 줄이 덮인 칸 수(코 쪽부터). 시크한 눈은 평소에도 한 줄이 덮여 있어 더 내려온다
    const lid = (u: number) => mood === "sleepy" ? 2 : mood === "sulk" ? (nth(u) < sulk ? 2 : 1) : mood === "basic" && shape === "chic" ? 1 : tall;
    const eye = (u: number, v: number) => u >= 0 && u < N && v >= lid(u) && v < N && !corner(u, v);
    const px = 1 + gx, py = mood === "sleepy" ? 2 : mood === "sulk" ? 1 : mood === "wow" ? 0 : 1 + gy, ph = mood === "sleepy" ? 2 : mood === "wow" ? 4 : 3;
    for (let u = 0; u < N; u++) for (let v = tall; v < N; v++) {
      if (!eye(u, v)) continue;
      const x = left + u * D, top = 22 - v * D, pupil = u >= px && u < px + 3 && v >= py && v < py + ph, first = Math.max(py, lid(px)), glint = u === px && v >= first && v < first + (mood === "wow" ? 2 : 1);
      rect(x, top - D, x + D, top, FRONT, glint ? white : pupil ? ink : iris);
      if (!eye(u - 1, v) || !eye(u + 1, v) || !eye(u, v - 1) || !eye(u, v + 1)) rect(x - LINE, top - D - LINE, x + D + LINE, top + LINE, BACK, rim);
    }
  }
  return b.done();
}

/** 꼬리로 하는 말(엔진의 꼬리 신호), 저마다 0~1: 바짝 세움·축 내림·파르르·탁탁 */
export interface TailSay { up: number; down: number; shake: number; wag: number }
/** 0~1 로 섞는 자세. head = 고개(라디안) */
export interface CatPose { /** 숨쉬기·꼬리에 쓰는 시각(초) */ t: number; walk?: number; /** 걸음 위상 */ gait?: number; sit?: number; nap?: number; /** 식빵: 몸은 자는 자세처럼 낮추고 고개는 든다 */ loaf?: number; air?: number; /** 다리마다(앞 왼·앞 오·뒤 왼·뒤 오) 발을 뿌리에서 [앞, 위]로 뻗는다. 셋째는 그 정도 0~1 */ reach?: readonly Reach[]; /** 활동하는 발(다리 차례는 reach 와 같다. 뒷발은 벽을 탈 때만) */ paws?: readonly (Paw | null)[]; /** 몸통: 앞이 내려간 각·낮춘 만큼·앞으로 내민 만큼. 발은 제자리에 있다 */ sway?: { tip: number; drop: number; forth: number }; /** 고개를 옮긴 만큼 [앞, 위] */ bow?: readonly [number, number]; /** 고개 갸웃 */ roll?: number; yaw?: number; pitch?: number; still?: boolean }
export type Reach = readonly [number, number, number];
/** 발이 닿을 자리와 섞는 정도: 발밑에서 [옆, 바닥에서 위, 앞], head 면 머리 틀(고개를 따라간다) */
export interface Paw { at: readonly [number, number, number]; k: number; head: boolean }
/** 활동하는 발이 늘어나는 끝 · 그 다리의 뿌리가 따라 나가는 거리 · 몸을 기울였을 때 디딘 다리가 늘어나는 끝. 다리가 짧고 머리가 커서 얼굴 앞까지는 제 길이로 안 닿는다 */
const ARM = 1.45, SHRUG = 2.6, LEG = 1.25;
/** 머리가 차지한 상자(머리 틀): 앞발은 이 속에 안 들어간다 */
const HEAD_BOX = { x: 9, lo: 10, hi: 27, back: -2, front: 17.4 };
export interface CatMatrices { body: Mat4; head: Mat4; legs: Mat4[]; /** 꼬리 뿌리가 붙은 틀(tailRest 에 준다) */ hip: Mat4; /** 망토 띠마다(안 입었으면 빈 목록) */ drape: Mat4[] }
/** 자세 → 부위마다의 변환. shape = catMeshes 가 준 다리 길이·간격, root = 서 있는 자리·보는 쪽 */
export function catPose(p: CatPose, { lift, stance, drape }: Pick<CatMeshes, "lift" | "stance" | "drape">, root: Mat4): CatMatrices {
  const walk = p.walk ?? 0, sit = p.sit ?? 0, doze = p.nap ?? 0, nap = Math.max(doze, p.loaf ?? 0), air = p.air ?? 0, w = p.gait ?? 0, c = p.still ? 0 : 1, br = c * Math.sin(p.t * (2 - doze)), step = (0.5 + 0.5 * Math.cos(w * 2)) * walk, hi = Math.max(0, lift);
  const up = mul(root, place(0, lift * (1 - nap), 0)), awake = 1 - doze;
  const put = (x: number, y: number, z: number, ry: number, rx: number, rz: number) => mul(up, place(x, y, z, ry, rx, rz));
  const { tip = 0, drop = 0, forth = 0 } = p.sway ?? {}, sway = p.sway ? mul(place(0, -drop, forth), around([0, 7, -3], place(0, 0, 0, 0, tip, 0))) : null, swayed = (m: Mat4) => (sway ? mul(sway, m) : m), neck = sway ? at3(sway, [0, 12, 3]) : [0, 12, 3];
  const torso = swayed(mul(place(0, 8 + br * 0.12 + step * 0.35 - 4.2 * nap, 4, 0, -(0.27 + hi * 0.055) * sit - 0.12 * air, 0), place(0, -8, -4)));
  // 망토: 목에서 시작해 띠를 하나씩 잇는다. 가만히 있으면 등에 얹혀 옆자락이 드리우고, 걷거나 뛰면 목덜미부터 들려 등 위로 떠서 날리며 옆자락이 펼쳐진다.
  // 등은 파고들지 않고, 옆자락은 바닥에 닿으면 바닥 위로 퍼진다
  const flow = ({ rows, step: len, y, z, back, half, side }: NonNullable<CatMeshes["drape"]>) => {
    const at = (py: number, pz: number) => [1, 2].map((q) => torso[4 + q] * py + torso[8 + q] * pz + torso[12 + q]), floor = -lift * (1 - nap) + 0.9, lean = Math.atan2(torso[9], torso[10]), wind = Math.min(1.5, walk * 0.8 + air * 1.3), n = rows.length / 3; // lean = 등의 기울기
    let [cy, cz] = at(y, z), bend = lean, along = z, high = 0; const out: Mat4[] = []; // high = 등에서 뜬 높이
    for (let i = 0; i < n; i++) {
      const t = i / Math.max(1, n - 1), beat = Math.sin(w * 2 - i * 0.85 + p.t * 0.9 * c), wave = beat * (0.015 * c + 0.24 * wind) * t ** 0.8;
      let a = lean - wind * (0.1 + 0.4 * Math.sin(Math.PI * Math.min(1, 0.08 + t * 0.82))) + wave; along -= len;
      a = along > back ? Math.min(a, lean + Math.asin(Math.min(1, high / len))) : Math.min(a + 0.3 * (1 - Math.min(1, wind)), bend + 0.5);
      if (cy - Math.sin(a) * len < floor) a = Math.asin(Math.max(-1, Math.min(1, (cy - floor) / len)));
      const m = put(0, cy, cz, 0, -a, 0), L = side[i], free = 1.5 - Math.min(1.1, wind) * 0.85 * Math.min(1, t * 1.8) + beat * 0.2 * wind * t, roll = Math.min(free, Math.asin(Math.max(0.05, Math.min(1, (cy - Math.max(0, Math.sin(a)) * len - floor) / (L * Math.cos(lean))))));
      // 옆자락은 앞 끝을 등 띠에 붙인 채 드리우는 쪽만 등과 나란히 둔다(띠마다 같이 기울면 술처럼 갈라진다)
      const wing = (q: number) => { const e = put(0, cy, cz, 0, -lean, 0), o = mul(e, place(0, 0, 0, 0, 0, -q * roll)), at0 = mul(m, place(q * half, 0, 0)); for (let k = 8; k < 15; k++) o[k] = at0[k]; return o; };
      out.push(m, wing(-1), wing(1));
      high = Math.max(0, high - Math.sin(a - lean) * len); cy -= Math.sin(a) * len; cz -= Math.cos(a) * len; bend = a;
    }
    return out;
  };
  const [ahead, above] = p.bow ?? [0, 0];
  const head = mul(place(0, br * 0.18 + step * 0.5 + 0.6 * sit - 10 * doze - 4.4 * (nap - doze) + neck[1] - 12 + above, 1.2 * doze + neck[2] - 3 + ahead), around([0, 12, 5], place(0, 0, 0, (p.yaw ?? 0) * awake, 0.02 * br - (p.pitch ?? 0) * awake, (c * Math.sin(p.t * 0.7) * 0.025 + (p.roll ?? 0)) * awake)));
  /** 머리 속으로 들어간 자리는 가까운 쪽(얼굴 앞이나 턱 밑)으로 뺀다 */
  const clear = (q: readonly [number, number, number]) => { const d = [0, 1, 2].map((i) => q[i] - head[12 + i]), [x, y, z] = [0, 1, 2].map((i) => head[i * 4] * d[0] + head[i * 4 + 1] * d[1] + head[i * 4 + 2] * d[2]), B = HEAD_BOX; if (Math.abs(x) > B.x || y < B.lo || y > B.hi || z < B.back || z > B.front) return q; return at3(head, B.front - z < y - B.lo ? [x, y, B.front] : [x, B.lo, z]); };
  return {
    body: mul(up, torso), drape: drape ? flow(drape) : [], head: mul(up, head),
    hip: mul(up, swayed(place(0, 12.4 - (3.6 + hi * 0.7) * sit - 6.4 * nap + br * 0.1 + step * 0.3, -12 - 0.6 * sit))),
    legs: LEGS.flatMap(([side, z0], i) => {
      // 발 자리를 먼저 정하고 관절이 따라간다(2D 의 ik2). 관절은 늘 뒤로 꺾인다 — 고양이는 발끝으로 서서, 보이는 가운데 관절이 뒤꿈치·팔꿈치다
      const front = i < 2, bone = boneOf(lift, front), floor = -lift * (1 - nap), y = 7 - (front ? 0 : 4.6 + lift) * sit - 5 * nap, z = z0 + (front ? 2.2 : 1) * sit, rest = floor + SOLE, sweep = sweepOf(lift);
      let [a, b] = bone, x = side * stance, turn = 0, most = sway ? LEG : 1;
      const at = ((((w / (Math.PI * 2) + STEP_AT[i]) % 1) + 1) % 1), t = (at - DUTY) / (1 - DUTY), swing = at >= DUTY, ease = t * t * (3 - 2 * t);
      let fz = z + walk * (swing ? -sweep / 2 + sweep * ease : sweep / 2 - (sweep * at) / DUTY), raise = walk * (swing ? 1.9 * Math.sin(Math.PI * t) : 0), fy = rest + raise;
      const go = (tz: number, ty: number, k: number) => { fz += (tz - fz) * k; fy += (ty - fy) * k; };
      // 앉기: 앞발은 가슴 아래를 짚고, 뒷다리는 뒤꿈치가 엉덩이 뒤 바닥에 닿고 발이 거기서 앞으로 놓인다
      if (sit) { const heel = z - Math.sqrt(Math.max(0, a * a - (y - floor - 0.9) ** 2)); go(front ? z + 0.7 : heel + b * 0.97, rest, sit); }
      if (nap) go(z + (a + b) * 0.98, rest, nap); // 앞으로 뻗어 몸 밑에 깐다
      if (air) { go(z + (front ? 3.6 : -4.2), y - (front ? 3.6 : 4.4), air); raise = Math.max(raise, 2 * air); }
      const to = p.reach?.[i]; if (to?.[2]) { go(z + to[0], y + to[1], to[2]); raise = Math.max(raise, 2 * to[2]); }
      let [, ry, rz] = sway ? at3(sway, [0, y, z]) : [0, y, z]; const paw = p.paws?.[i]; // ry·rz = 몸통을 따라 옮긴 뿌리
      if (paw?.k) { // 활동하는 발: 옆으로도 뻗고, 멀면 뿌리가 따라 나간다
        const q = clear(paw.head ? at3(head, paw.at) : [paw.at[0], floor + paw.at[1], paw.at[2]]), sx = (q[0] - x) * paw.k; go(q[2], q[1], paw.k); raise = Math.max(raise, Math.min(2, Math.max(0, fy - rest)) * paw.k); most += (ARM - most) * paw.k;
        const gone = Math.hypot(sx, fy - ry, fz - rz), shrug = Math.min(SHRUG, Math.max(0, gone - a - b)) * paw.k / (gone || 1); x += sx * shrug; ry += (fy - ry) * shrug; rz += (fz - rz) * shrug; const left = sx * (1 - shrug); turn = Math.atan2(left, Math.max(1.5, fz - rz)); fz = rz + (fz > rz ? Math.hypot(left, fz - rz) : fz - rz);
      }
      let dz = fz - rz, dy = fy - ry, d = Math.hypot(dz, dy) || 1e-6; const grow = Math.min(most, Math.max(1, d / (a + b - 0.02))); a *= grow; b *= grow; const far = Math.min(a + b - 0.02, Math.max(Math.abs(a - b) + 0.2, d)); dz *= far / d; dy *= far / d; d = far;
      const uz = dz / d, uy = dy / d, along = (a * a - b * b + d * d) / (2 * d), out = Math.sqrt(Math.max(0, a * a - along * along)), kz = uz * along + uy * out, ky = uy * along - uz * out;
      const lean = (vz: number, vy: number) => Math.atan2(-vz, -vy), shin = lean(dz - kz, dy - ky), arm = (v: number, h: number, rx: number, long = 1) => mul(up, place(x + Math.sin(turn) * v, ry + h, rz + Math.cos(turn) * v, turn, rx, 0, [1, long, 1]));
      return [arm(0, 0, lean(kz, ky), grow), arm(kz, ky, shin, grow), arm(dz, dy, shin * 0.7 * Math.min(1, raise / 1.6))]; // 발은 디딜 땐 평평하고, 들면 정강이를 따라 처진다
    }),
  };
}

/** 꼬리가 가고 싶은 자리(세상 좌표, 마디 수 + 1 개). 서면 뒤로 들어 살랑이고, 앉거나 자면 바닥에 내려 몸 옆으로 감는다 — 의자 등받이나 벽을 뚫지 않게 */
export function tailRest(p: CatPose, hip: Mat4, joints: number, say?: TailSay): [number, number, number][] {
  const sit = p.sit ?? 0, nap = Math.max(p.nap ?? 0, p.loaf ?? 0), walk = p.walk ?? 0, curl = Math.max(sit, nap), c = p.still ? 0 : 1, at: [number, number, number] = [0, 0, 0], out: [number, number, number][] = [];
  const world = (q: readonly number[]): [number, number, number] => [0, 1, 2].map((a) => hip[a] * q[0] + hip[4 + a] * q[1] + hip[8 + a] * q[2] + hip[12 + a]) as [number, number, number];
  out.push(world(at));
  for (let i = 0; i < joints; i++) {
    const t = (i + 1) / joints, wave = c * Math.sin(p.t * (1.7 + walk * 1.6) - t * 2.2);
    // 뒤를 0 으로 한 방위각과 올려본 각
    const to = (a: number, b: number, k = 0) => a + (b - a) * k * (1 - curl * 0.6);
    const up = to(to((0.5 + 0.62 * t - 0.25 * walk * t) * (1 - curl) - curl * (i < 2 ? 0.5 : 0), 1.36, say?.up), -0.5, say?.down);
    const side = wave * 0.3 * (0.4 + t) * (1 - curl * 0.75) + curl * (0.75 + 2.0 * t) + c * (Math.sin(p.t * 40) * 0.13 * (say?.shake ?? 0) + Math.sin(p.t * 9) * 0.55 * (say?.wag ?? 0) * (1 - curl * 0.5)) * t;
    at[0] += Math.sin(side) * Math.cos(up) * TAIL_STEP; at[1] += Math.sin(up) * TAIL_STEP; at[2] -= Math.cos(side) * Math.cos(up) * TAIL_STEP;
    out.push(world(at));
  }
  return out;
}
/**
 * 꼬리 점들 → 마디마다의 변환. 뿌리(hip)의 방향에서 시작해 마디마다 꺾인 만큼만 돌린다. 방위각과 올려본 각으로 정하면 꼬리가 곧게 설 때 방위각이
 * 휙 바뀌어 마디가 제 축으로 팽이처럼 돌았다(사용자 2026-12-24)
 */
export function tailMatrices(p: readonly (readonly [number, number, number])[], hip: Mat4): Mat4[] {
  let F = [0, 4, 8].map((c) => [hip[c], hip[c + 1], hip[c + 2]]);
  return p.slice(1).map((b, i) => {
    const a = p[i], d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d) || 1, to = d.map((v) => -v / l), z = F[2], ax = [z[1] * to[2] - z[2] * to[1], z[2] * to[0] - z[0] * to[2], z[0] * to[1] - z[1] * to[0]], c = z[0] * to[0] + z[1] * to[1] + z[2] * to[2];
    if (c > -0.999) F = F.map((v) => { const k = (ax[0] * v[0] + ax[1] * v[1] + ax[2] * v[2]) / (1 + c); return [v[0] * c + ax[1] * v[2] - ax[2] * v[1] + ax[0] * k, v[1] * c + ax[2] * v[0] - ax[0] * v[2] + ax[1] * k, v[2] * c + ax[0] * v[1] - ax[1] * v[0] + ax[2] * k]; });
    return new Float32Array([...F[0], 0, ...F[1], 0, ...F[2], 0, a[0], a[1], a[2], 1]);
  });
}
