/**
 * 활동 소품(밥그릇·책·노트북·털실·나비·비눗방울…)을 복셀로(사용자 2026-12-25 — 네코가 방의 물건과 놀 수 있게). 2D 엔진이 그린 그림을 칸으로 읽어, 가운데가 두툼하고
 * 가장자리가 얇은 덩어리로 부풀린다. 활동마다 입체 본을 따로 만들지 않아도 엔진에 새 활동이 생기면 그대로 나온다
 */
import { Grid } from "./voxel-grid";
import { meshOf, type MeshData } from "./voxel-mesh";

/** 블록 한 변. 고양이 옷(1.1)보다 조금 잘아 글줄·끈이 남는다 */
export const ACT_CELL = 0.9;
const DEEP = 5;
/**
 * w×h 칸 그림 → 덩어리. (0, 0, 0) = 그림의 (ax, ay) 칸(x 는 오른쪽, y 는 위). 옅은 칸(그림자·빛무리)은 버린다. 칸이 하나도 없으면 null
 */
export function inflate(px: Uint8ClampedArray, w: number, h: number, ax: number, ay: number): MeshData | null {
  const far = new Uint8Array(w * h); let any = false;
  for (let q = 0; q < w * h; q++) if (px[q * 4 + 3] > 120) { far[q] = DEEP; any = true; } if (!any) return null;
  // 바깥까지 몇 칸인가(가로세로로 두 번 훑는다)
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : far[y * w + x]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const q = y * w + x; if (far[q]) far[q] = Math.min(far[q], at(x - 1, y) + 1, at(x, y - 1) + 1); }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { const q = y * w + x; if (far[q]) far[q] = Math.min(far[q], at(x + 1, y) + 1, at(x, y + 1) + 1); }
  const g = new Grid(ACT_CELL);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const n = far[y * w + x]; if (!n) continue; const q = (y * w + x) * 4, c = { c: [px[q], px[q + 1], px[q + 2]] as const, a: 1, e: false };
    const half = n === 1 ? 1 : n + 1; for (let z = -half; z < half; z++) if (z === -half || z === half - 1 || n <= 2) g.set(x - ax, ay - 1 - y, z, c); // 속은 안 채운다(겉만 보인다)
  }
  return meshOf(g);
}
