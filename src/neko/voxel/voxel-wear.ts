/**
 * 옷을 블록 몸에 입힌다(사용자 2026-12-24). 새 형식을 만들지 않고 지금의 옷 그림(옷감 + 옷 본, engine/wear-cut)을 쓴다 — 이미 가진 옷도 그대로 입고,
 * 마당의 2D 옷과 같은 옷으로 보인다. 몸 겉에 반 블록 껍질을 두르고, 칸마다 옆에서 본 옷 그림의 그 자리 색을 가져온다(왼쪽·오른쪽이 같다).
 * 몸 밖으로 나가는 자락은 옆 그림만으로 모양을 알 수 없다: 망토와 치마는 입체 본을 따로 두고, 나머지(접힌 모자·특별한 옷)는 그림을 두께로 세운다
 */
import type { GiftShape } from "../engine/gift-shape";
import { GARMENT_BOX, composeGarment, cutOf, type WearCut } from "../engine/wear-cut";
import { Grid } from "./voxel-grid";

type RGB = [number, number, number];
/** 다리 하나의 소매·바짓가랑이: 뿌리에서 발까지 덮는 몫(0~1)과 색 */
export interface Sleeve { reach: number; col: RGB; cuff: RGB }
export interface Cloth {
  cut: WearCut; /** 짧은 망토·치마 */ short: boolean;
  /** 옷 그림의 색(2D 몸통 좌표: +x 가슴, +y 배). over = 몸 밖 자락 그림. 안 덮는 자리는 null */
  at(over: boolean, x: number, y: number): RGB | null;
  /** 엔진 LEG_DEFS 차례: 먼 뒷발·먼 앞발·가까운 뒷발·가까운 앞발 */
  legs: readonly (Sleeve | null)[];
}

const R = 2; // 2D 로컬 1 의 px. 블록 반 칸이 로컬 5 쯤이라 넉넉하다
/** 옷 그림을 구워 읽을 수 있게 한다. 캔버스를 못 쓰면 null(안 입은 것으로 둔다) */
export function clothOf(shape: GiftShape, cut: unknown, slot?: string): Cloth | null {
  try {
    const kind = cutOf(cut, slot), g = composeGarment(shape, kind, R, (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; });
    if (!g) return null;
    const read = (c: HTMLCanvasElement | null) => c && c.getContext("2d")!.getImageData(0, 0, c.width, c.height), on = read(g.on), over = read(g.over), B = GARMENT_BOX, rgb = (t: string) => t.match(/\d+/g)!.slice(0, 3).map(Number) as unknown as RGB;
    return {
      cut: kind, short: shape.deco?.len === "short", legs: g.legs.map((l) => l && { reach: l.reach, col: rgb(l.col), cuff: rgb(l.cuff) }),
      at(o, x, y) {
        const d = o ? over : on, u = Math.round((x - B.x0) * R), v = Math.round((y - B.y0) * R); if (!d || u < 0 || v < 0 || u >= d.width || v >= d.height) return null;
        const q = (v * d.width + u) * 4; return d.data[q + 3] > 96 ? [d.data[q], d.data[q + 1], d.data[q + 2]] : null;
      },
    };
  } catch { return null; }
}

/** 몸통 치수(voxel-cat): 가운데 높이와 반지름 */
export interface Torso { cy: number; rx: number; ry: number }
const Z0 = -3, HALF = 10.5; // 몸통의 앞뒤 가운데와 반길이. 2D 몸통은 x -46~50, y -31~31
const toX = (z: number) => 2 + ((z - Z0) / HALF) * 48;
const SIDES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const;

/** 몸 뒤로 늘어지는 자락: 몸의 (y, z)에 매달려 아래로 len 만큼 뻗는다. catPose 가 흔들고, 바닥에 닿으면 눕힌다 */
export interface Drape { grid: Grid; y: number; z: number; len: number }
/** 옷 한 벌을 coat(몸 격자의 반 칸짜리)에 쌓는다. 나중에 부른 옷이 위에 온다 */
export function dress(body: Grid, coat: Grid, t: Torso, w: Cloth): Drape | null {
  const H = coat.s, inside = (i: number, j: number, k: number) => !!body.get(Math.floor(i / 2), Math.floor(j / 2), Math.floor(k / 2)), clampY = (y: number) => Math.max(-30, Math.min(30, y));
  const toY = (y: number) => ((t.cy - y) * 31) / t.ry, mid = (n: number) => (n + 0.5) * H, put = (i: number, j: number, k: number, c: RGB | null) => { if (c && !inside(i, j, k)) coat.set(i, j, k, { c, a: 1, e: false }); };
  const X = Math.ceil((t.rx + 2) / H) + 1, top = Math.ceil((t.cy + t.ry + 3) / H);
  for (let i = -X; i < X; i++) for (let j = 1; j < top; j++) for (let k = -16; k < 11; k++) if (!inside(i, j, k) && SIDES.some(([a, b, c]) => inside(i + a, j + b, k + c))) put(i, j, k, w.at(false, toX(mid(k)), clampY(toY(mid(j)))));
  if (w.cut === "cape") {
    // 망토: 등을 덮고 옆구리로 조금 내려온다. 엉덩이 뒤로 늘어지는 자락은 따로 움직이는 덩어리다(몸에 붙여 두면 앉을 때 바닥을 뚫는다)
    const ridge = t.cy + t.ry + H * 0.5, end = w.short ? -8 : -12, flare = (z: number) => t.rx * 0.86 + (5 * H - z) * 0.064, col = (z: number, y: number) => w.at(true, toX(z), clampY(toY(y))) ?? w.at(true, toX(z), -24) ?? w.at(true, -40, 0) ?? w.at(false, 0, -20);
    for (let k = 5; k >= end; k--) {
      const z = mid(k), half = flare(z), drop = Math.max(0, -11.5 - z) * 0.6;
      for (let i = -X; i < X; i++) {
        const ax = Math.abs(mid(i)); if (ax > half) continue;
        const y = ridge - drop - Math.max(0, ax - t.rx * 0.55) ** 1.5 * 0.7, thick = ax > half - H ? t.ry * 0.7 : H;
        for (let j = Math.floor((y - thick) / H); j <= Math.floor(y / H); j++) put(i, j, k, col(z, mid(j)));
      }
    }
    if (w.short) return null;
    const grid = new Grid(H), n = 11, wide = flare(-14);
    for (let j = 0; j < n; j++) { const half = wide + j * 0.16; for (let i = -X - 2; i < X + 2; i++) { const ax = Math.abs(mid(i)); if (ax > half || (j === n - 1 && ax > half - H * 1.5)) continue; const c = w.at(true, -52 - j, -4 + (j / n) * 30) ?? col(-14, t.cy); if (c) grid.set(i, -1 - j, -1, { c, a: 1, e: false }); } }
    return { grid, y: ridge - 1, z: (end + 0.4) * H, len: n * H };
  }
  if (w.cut === "dress") {
    // 치마: 허리에서 엉덩이 쪽으로 몸 둘레보다 크게 퍼지는 고리. 위와 옆으로 퍼지고 배 밑으로는 거의 안 내려온다(앉으면 바닥에 파묻힌다)
    const waist = -3, n = w.short ? 6 : 10;
    for (let s = 0; s < n; s++) {
      const k = waist - s, o = 0.5 + s * 0.36 * H, q = (x: number, y: number, r: number) => (Math.abs(x) / (t.rx + r)) ** 2.4 + (Math.abs(y - t.cy) / (t.ry + (y < t.cy ? Math.min(r, 0.5 + (r > o ? H * 1.05 : 0)) : r))) ** 2.4 <= 1;
      for (let i = -X - 6; i < X + 6; i++) for (let j = 1; j < top + 6; j++) { const x = mid(i), y = mid(j); if (q(x, y, o + H * 1.05) && !q(x, y, o)) put(i, j, k, w.at(true, -8 - (s / n) * 30, Math.max(-26, Math.min(26, toY(y) * 0.72))) ?? w.at(false, 0, 0)); }
    }
    return null;
  }
  // 접힌 모자·특별한 옷의 몸 밖 그림: 옆 그림을 가운데 폭만큼 세운다
  const wide = Math.round((t.rx * 0.62) / H); for (let j = 0; j < top + 8; j++) for (let k = -22; k < 14; k++) { const c = w.at(true, toX(mid(k)), toY(mid(j))); if (c) for (let i = -wide; i < wide; i++) put(i, j, k, c); }
  return null;
}
