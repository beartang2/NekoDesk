/**
 * 액자·사진·낙서처럼 그림이 든 납작한 물건: 틀은 블록으로 쌓고, 그 안의 그림은 원래 그림 그대로 붙인다(사용자 2026-12-26 "복셀일때도 그림은 원본이 프레임 안쪽에 있어야 돼").
 * 벽에 건 것 가운데 그림이 없는 것(화환 따위)은 통째로 잔 블록 판이다
 */
import { drawShape, matOf, shapeBounds, type GiftShape } from "../../engine/gift-shape";
import { Grid } from "../../voxel/voxel-grid";
import { MeshBuilder, meshOf, type MeshData } from "../../voxel/voxel-mesh";
import type { Prop } from "../../voxel/voxel-prop";

/** 긴 변의 블록 수와 블록 한 변 */
const CELLS = 22, CELL = 0.8;
/** 판의 두께와 그림보다 튀어나온 액자 틀의 두께(블록) */
const THIN = 2, RIM = 3;
/** 붙이는 그림의 긴 변(px) */
const SHARP = 448;
/** 그림이 보일 네모(도형 칸, 왼쪽 위에서). deep = 나무 틀 안에 들어가 있다. 그림이 없으면 null */
export function windowOf(shape: GiftShape): { x: number; y: number; w: number; h: number; deep: boolean } | null {
  const q = matOf(shape) ?? shape.img; if (!q) return null; return { x: q.x - q.w / 2, y: q.y - q.h / 2, w: q.w, h: q.h, deep: q !== shape.img };
}
/** 모양의 한 네모를 그 크기의 그림으로. 2D 방에 걸렸을 때와 같은 그림이다 */
function drawn(shape: GiftShape, x: number, y: number, w: number, h: number, unit: number): HTMLCanvasElement | null {
  const cv = document.createElement("canvas"), g = cv.getContext("2d", { willReadFrequently: true }); if (!g) return null; cv.width = Math.max(1, Math.round(w * unit)); cv.height = Math.max(1, Math.round(h * unit)); drawShape(g, shape, -x * unit, -y * unit, unit, 0, null, true); return cv;
}
export function panelOf(shape: GiftShape): Prop | null {
  const b = shapeBounds(shape), u = CELLS / Math.max(b.w, b.h, 1), w = Math.max(1, Math.round(b.w * u)), h = Math.max(1, Math.round(b.h * u)), Q = 6, win = windowOf(shape);
  const big = drawn(shape, b.x0, b.top, w / u, h / u, u * Q), small = document.createElement("canvas"); small.width = w; small.height = h; const s = small.getContext("2d", { willReadFrequently: true }); if (!big || !s) return null; s.drawImage(big, 0, 0, w, h);
  const px = s.getImageData(0, 0, w, h).data, grid = new Grid(CELL), at = (x: number, y: number) => !!win && x > (win.x - b.x0) * u && x < (win.x + win.w - b.x0) * u && y > (win.y - b.top) * u && y < (win.y + win.h - b.top) * u, hole = [w, h, 0, 0];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const q = (y * w + x) * 4, open = at(x + 0.5, y + 0.5); if (open) { hole[0] = Math.min(hole[0], x); hole[1] = Math.min(hole[1], y); hole[2] = Math.max(hole[2], x + 1); hole[3] = Math.max(hole[3], y + 1); }
    if (px[q + 3] > 110) for (let z = 0; z < (win?.deep && !open ? RIM : THIN); z++) grid.set(x, h - 1 - y, z, { c: [px[q], px[q + 1], px[q + 2]], a: 1, e: false });
  }
  if (!grid.cells.size) return null; const o = grid.bounds(), axis: [number, number, number] = [0, 0, 0], parts = [{ mesh: meshOf(grid), grid, axis }];
  const pic = win && drawn(shape, win.x, win.y, win.w, win.h, SHARP / Math.max(win.w, win.h)); if (win && pic) parts.push({ mesh: picture(pic, win.deep ? hole : [(win.x - b.x0) * u, (win.y - b.top) * u, (win.x + win.w - b.x0) * u, (win.y + win.h - b.top) * u], h), grid: new Grid(CELL), axis });
  return { parts, min: o.min, max: o.max, blocks: grid.cells.size };
}
/** 그림 한 장: 칸으로 잰 네모(왼쪽 위 x·y, 오른쪽 아래 x·y) 안에 비율을 지켜 넣고 판 바로 앞에 둔다 */
function picture(pic: HTMLCanvasElement, [x0, y0, x1, y1]: number[], h: number): MeshData {
  const k = Math.min((x1 - x0) / pic.width, (y1 - y0) / pic.height), hw = (pic.width * k * CELL) / 2, hh = (pic.height * k * CELL) / 2, cx = ((x0 + x1) / 2) * CELL, cy = (h - (y0 + y1) / 2) * CELL, z = THIN * CELL + 0.06;
  return new MeshBuilder().picture([[cx - hw, cy - hh, z], [cx + hw, cy - hh, z], [cx + hw, cy + hh, z], [cx - hw, cy + hh, z]], pic);
}
