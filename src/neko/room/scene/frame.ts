/** 복셀 방의 한 장: 그 순간의 방·카메라·무대와 그릴 것을 모으는 바구니. 가구(furnish)·네코(actor)·소품(acts)이 같은 것을 받아 제 것을 얹는다 */
import { decorAt, decorDims, decorK, furnitureX } from "../../engine/decor-draw";
import type { GiftShape } from "../../engine/gift-shape";
import type { NekoStage } from "../../engine/neko-engine";
import { stageS } from "../../engine/stage-scale";
import { holdTops, placedAt, useNekoFurniture } from "../../furniture/furniture";
import { decorItems, useNekoGifts } from "../../gifts";
import type { Draw, Mat4 } from "../../voxel/voxel-gl";
import type { Cam, RGB, Room, RoomPlace } from "../../voxel/voxel-room";

/** 엔진의 지금 모습. 네코가 다른 자리에 있으면 cat 이 null */
export type StageNow = Omit<NekoStage, "cat"> & { cat: NekoStage["cat"] | null };
export interface Frame {
  at: RoomPlace; W: number; H: number;
  /** 지금 시각(ms)과 지난 장에서 흐른 시간(초) */ ms: number; dt: number;
  /** 움직임 줄이기 */ calm: boolean;
  /** 방금 무대 크기가 바뀌었다: 옮겨진 것은 움직인 게 아니다 */ resized: boolean;
  /** 포인트 색 */ tone: string; ink: RGB;
  room: Room; cam: Cam; view: { m: Mat4; face: (x: number, y: number, z: number, r: number) => Mat4 }; stage: StageNow;
  /** 고양이 문 너머에서 기다리는 네코(안 보인다): 지나올 문의 크기를 재는 데만 쓴다 */ wait: NekoStage["cat"] | null;
  /** 안 비치는 것 · 비치는 것(준 차례대로) */ out: Draw[]; sheer: Draw[];
  /** 아직 움직이는 것이 있다: 다음 장도 그린다 */ moving: boolean;
}
export const ease = (dt: number, rate: number) => 1 - Math.exp(-dt * rate);
export const rgbOf = (hex: string): RGB => { const n = parseInt((hex || "#8b5cf6").slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
/** 엔진이 적은 색(#rrggbb · rgb() · hsl()) */
export function cssRgb(css = "#ffffff"): RGB {
  if (css[0] === "#") return rgbOf(css); const [a = 255, b = 255, c = 255] = (css.match(/[\d.]+/g) ?? []).map(Number); if (!css.startsWith("hsl")) return [a, b, c];
  const s = b / 100, l = c / 100, f = (n: number) => { const k = (n + a / 30) % 12; return 255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))); }; return [f(0), f(8), f(4)];
}
/** 무대의 가로 px ↔ 세계, 무대의 세로 px → 세계 높이 */
export const worldX = (r: Room, px: number) => (px - r.stage.W / 2) * r.k;
export const worldY = (r: Room, py: number) => (r.stage.floorY - py) * r.k;
export const stageAt = (r: Room, x: number, y: number): [number, number] => [x / r.k + r.stage.W / 2, r.stage.floorY - y / r.k];

/** 엔진이 이 방에 없을 때 선물함·가구 스토어에서 읽은 빈 방 */
export function emptyStage(at: RoomPlace, W: number, H: number): StageNow {
  const floorY = H - 6, S = stageS(W, floorY, at), items = useNekoFurniture.getState().items, g = { W, floorY, S, tops: holdTops(items, at, W, floorY, S) };
  const gifts = decorItems(useNekoGifts.getState().gifts, at).map((d) => {
    const { w, h, u } = decorDims(d.shape, decorK(d.shape as GiftShape, d.size, d.scale, at, g).k, S), lie = !!d.frame && d.surface === "floor", [x, bottom] = decorAt(d, h, g, w);
    return {
      id: d.id, shape: d.shape, x, bottom: lie ? floorY : bottom, w: lie ? h : w, h: lie ? w : h, u, rot: "rot" in d ? d.rot ?? 0 : 0, hidden: false, drag: false,
      z: "z" in d && typeof d.z === "number" ? d.z : null, wall: d.surface === "wall", lie, on: d.surface === "furniture" && d.fid ? { fid: d.fid, i: d.i ?? 0 } : null,
    };
  });
  const furniture = placedAt(items, at).flatMap((f) => { const s = furnitureX(f.place!, W); return s ? [{ id: f.id, x: s.x, slotW: s.w, lamp: !!f.lamp, spin: 0 }] : []; });
  return { W, H, S, floorY, cat: null, door: null, out: false, gifts, furniture };
}
