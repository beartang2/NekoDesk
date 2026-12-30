/**
 * 복셀 네코의 머리·목·꼬리에 다는 것(사용자 2026-12-25 — 방에서도 마당에서 쓰던 것 그대로). 새 그림을 만들지 않고 지금의 2D 그림을 쓴다: 모자와
 * 꼬리 것은 두께로 세우고, 목 것은 목둘레로 말아 감는다. 헤드폰은 입체 본을 따로 둔다. 자리와 크기는 2D 와 같은 칸(engine/wear-frame)에서 잰다
 */
import { drawShape, type GiftShape } from "../engine/gift-shape";
import { WEAR_FRAME } from "../engine/wear-frame";
import { CAT_H } from "./voxel-cat";
import { Grid } from "./voxel-grid";
import { STRIDE, meshOf, type MeshData } from "./voxel-mesh";
import { SCALE, propOf } from "./voxel-prop";

type RGB = [number, number, number];
/** 2D 로컬 1(고양이 키 100)이 세계의 얼마 */
const UNIT = CAT_H / 100;

/** 귀 사이 정수리의 높이와 앞뒤 가운데(머리 좌표) */
export function crownOf(head: MeshData): { y: number; z: number } {
  const { v } = head; let top = -Infinity, lo = Infinity, hi = -Infinity;
  for (let i = 0; i < v.length; i += STRIDE) if (Math.abs(v[i]) < 1.5) top = Math.max(top, v[i + 1]);
  for (let i = 0; i < v.length; i += STRIDE) if (Math.abs(v[i]) < 1.5 && v[i + 1] > top - 0.4) { lo = Math.min(lo, v[i + 2]); hi = Math.max(hi, v[i + 2]); }
  return { y: top, z: hi >= lo ? (lo + hi) / 2 : 5 };
}

/** 두께로 세운 것. 꼭짓점은 이미 제 크기고, 모자는 칸 바닥이 y 0, 꼬리 것은 칸 가운데가 0 */
export function standing(slot: "head" | "tail", shape: GiftShape): MeshData | null {
  const p = propOf(shape, "gift", undefined, true), k = (WEAR_FRAME[slot].u * UNIT) / SCALE.gift, mid = slot === "tail" ? 16 * SCALE.gift : 0, z0 = (p.min[2] + p.max[2]) / 2;
  if (!p.parts.length) return null;
  const out = p.parts.map(({ mesh }) => { const v = Float32Array.from(mesh.v); for (let i = 0; i < v.length; i += STRIDE) { v[i] *= k; v[i + 1] = (v[i + 1] - mid) * k; v[i + 2] = (v[i + 2] - z0) * k; } return { v, i: mesh.i }; });
  return join(out);
}
function join(ms: { v: Float32Array; i: ArrayLike<number> }[]): MeshData {
  const v = new Float32Array(ms.reduce((n, m) => n + m.v.length, 0)), idx: number[] = []; let at = 0;
  for (const m of ms) { v.set(m.v, at); const base = at / STRIDE; for (let k = 0; k < m.i.length; k++) idx.push(m.i[k] + base); at += m.v.length; }
  return { v, i: Uint32Array.from(idx), sheer: false };
}

/** 목을 두르는 껍질: 가로 반지름·앞뒤 반지름·가운데(몸 좌표). tilt = 뒷목으로 갈수록 올라간다(안 그러면 배에 두른 띠로 보인다) */
const NECK = { rx: 8.7, rz: 6.6, z: 3.6, cell: 0.8, turn: 2.5, tilt: 0.62 };
/**
 * 목 것(목도리·리본·방울): 그림 칸의 가로를 목둘레로 감는다(가운데가 가슴 앞, 양 끝이 뒷목 쪽). 끝까지 그린 띠는 뒷목도 두른다.
 * 못 그리는 곳(캔버스 없음)이면 null
 */
export function aroundNeck(shape: GiftShape): MeshData | null {
  try {
    const Q = 6, cv = document.createElement("canvas"); cv.width = cv.height = 32 * Q; const g = cv.getContext("2d", { willReadFrequently: true }); if (!g) return null;
    drawShape(g, shape, 16 * Q, 32 * Q, Q, 0); const px = g.getImageData(0, 0, 32 * Q, 32 * Q).data;
    const at = (gx: number, gy: number): RGB | null => { const x = Math.round((gx + 16) * Q), y = Math.round((gy + 32) * Q), q = (Math.min(32 * Q - 1, Math.max(0, y)) * 32 * Q + Math.min(32 * Q - 1, Math.max(0, x))) * 4; return y >= 0 && y < 32 * Q && px[q + 3] > 110 ? [px[q], px[q + 1], px[q + 2]] : null; };
    const { rx, rz, z: cz, cell, turn, tilt } = NECK, u = WEAR_FRAME.neck.u * UNIT, grid = new Grid(cell), CHIN = 11.6; // 칸의 y -24 가 턱 끝
    grid.fill([-12, 12, 0, 22, -8, 14], (x, y, z) => {
      const r = Math.hypot(x / rx, (z - cz) / rz); if (r < 0.98 || r > 1.2) return null;
      const th = Math.atan2(x / rx, (z - cz) / rz), gx = (th / turn) * 16, c = at(Math.max(-15.4, Math.min(15.4, gx)), -24 - (y - CHIN - Math.max(0, cz + rz * 0.5 - z) * tilt) / u); return c && { c, a: 1, e: false };
    });
    return grid.cells.size ? meshOf(grid) : null;
  } catch { return null; }
}

/** 헤드폰: 볼에 붙은 컵과, 거기서 살짝 뒤로 누우며 올라가 귀 바로 뒤로 정수리를 넘는 띠(네모난 머리 모서리에 안 묻히게 조금 각지다). 컵은 볼 한가운데다(뒤로 물리면 목덜미에 걸린다 — 사용자 2026-12-30). 머리 좌표 */
export function phonesOf(tone: RGB, crown: { y: number }): MeshData {
  const S = 0.8, g = new Grid(S), mix = (a: RGB, b: number, k: number): RGB => [0, 1, 2].map((i) => a[i] + (b - a[i]) * k) as RGB, dark = mix(tone, 0, 0.38), light = mix(tone, 255, 0.45), cy = 18.4, cz = 8, X = 9.8, top = crown.y + 0.5, B = 2.6;
  g.fill([-14, 14, 10, 32, 2, 14], (x, y, z) => {
    const ax = Math.abs(x);
    if (y > cy && Math.abs(z - cz + 0.8 + (2 * (y - cy)) / (top - cy)) < 1.2) { const r = ((ax / (X + 0.4)) ** B + ((y - cy) / (top - cy)) ** B) ** (1 / B); if (r > 0.98 && r < 1.13) return { c: y > top - 1.6 ? light : tone, a: 1, e: false }; }
    const d = Math.hypot(y - cy, z - cz); if (d < 4.4 && ax > X - 1.6 && ax < X + 2.2) return { c: ax > X + 1.2 ? (d < 2 ? light : tone) : dark, a: 1, e: false };
    return null;
  });
  return meshOf(g);
}
