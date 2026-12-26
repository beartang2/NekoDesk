/** 사진첩(nekoPhotos): 방에 보이는 그대로, 네코 둘레만. 방금 그린 것을 또렷하게 한 번 더 그려 옮기고 바로 되돌린다(화면엔 안 비친다) */
import { CAT_H } from "../../voxel/voxel-cat";
import type { Tone, VoxelView } from "../../voxel/voxel-gl";
import { project } from "../../voxel/voxel-pick";
import type { V3 } from "../../voxel/voxel-room";
import type { Frame } from "./frame";

/** at = 네코의 발밑, max = 긴 쪽의 px. 창밖 구경은 창이 들어오게 넓게 찍는다 */
export function photoOf(cv: HTMLCanvasElement, view: VoxelView, f: Frame, tone: Tone, at: V3, max: number): string | null {
  const { W, H, view: { m } } = f, up = (v: number) => project(m, W, H, [at[0], at[1] + CAT_H * v, at[2]]), [px, py] = up(0.55), unit = Math.abs(up(1.55)[1] - py), wide = f.stage.cat?.activity === "window" ? 1.6 : 1;
  const w = Math.min(W, 1.9 * unit * wide), h = Math.min(H, 1.52 * unit * wide), x0 = Math.max(0, Math.min(W - w, px - w / 2)), y0 = Math.max(0, Math.min(H - h, py - h * 0.55));
  const dpr = Math.min(2, window.devicePixelRatio || 1), q = Math.max(dpr, Math.min(5, max / Math.max(w, h))), k = Math.min(1, max / (Math.max(w, h) * q)), shot = document.createElement("canvas"), g = shot.getContext("2d"); if (!g) return null;
  shot.width = Math.round(w * q * k); shot.height = Math.round(h * q * k); const list = [...f.out, ...f.sheer];
  view.resize(W, H, q); view.draw(m, list, tone); g.imageSmoothingQuality = "high"; g.filter = cv.style.filter || "none"; g.drawImage(cv, x0 * q, y0 * q, w * q, h * q, 0, 0, shot.width, shot.height);
  view.resize(W, H, dpr); view.draw(m, list, tone); return shot.toDataURL("image/png");
}
