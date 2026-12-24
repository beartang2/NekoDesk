/** 기본 가구 여섯을 입체 형식으로. 축척은 고양이 키 12칸 — 모델이 새로 그릴 가구와 똑같은 형식이다. 색은 포인트 색 계열로 칠할 자리만 tone 으로 */
import type { FurnitureKind } from "../engine/furniture-art";
import type { GiftColor } from "../engine/gift-shape";
import { validateVoxel, type VoxelShape } from "./voxel-shape";

const base = (c: GiftColor) => c.split(".")[0] as "purple";
export function voxelFurniture(kind: FurnitureKind, tone: GiftColor = "purple"): VoxelShape {
  const t = base(tone), D = `${t}.dark` as GiftColor, L = `${t}.light` as GiftColor, wood: GiftColor = "brown.light";
  const P: Record<FurnitureKind, unknown> = {
    lamp: { glow: "gold", parts: [{ t: "tube", x: 0, y: 0.5, z: 0, r: 3, len: 1, c: "brown" }, { t: "bar", x: 0, y: 1, z: 0, x2: 0, y2: 17, z2: 0, r: 0.5, c: "brown" }, { t: "cone", x: 0, y: 19, z: 0, r: 4.6, r2: 2.8, h: 5, c: "gold.light" }] },
    cattower: { parts: [{ t: "box", x: 0, y: 0.5, z: 0, w: 12, h: 1, d: 9, c: wood }, { t: "tube", x: -3, y: 5, z: 0, r: 1, len: 9, c: "white" }, { t: "tube", x: 3, y: 9, z: 0, r: 1, len: 17, c: "white" }, { t: "box", x: -2.4, y: 10, z: 0, w: 9, h: 1.7, d: 9, rad: 1.6, c: L }, { t: "box", x: 2.4, y: 18.5, z: 0, w: 9, h: 1.7, d: 9, rad: 1.6, c: t }, { t: "bar", x: 6, y: 17.5, z: 2.6, x2: 6, y2: 14.5, z2: 2.6, r: 0.3, c: "white.dark", mv: "swing" }, { t: "ball", x: 6, y: 13.8, z: 2.6, rx: 1, ry: 1, rz: 1, c: "pink", mv: "swing", ay: 17.5, ax: 6, az: 2.6 }] },
    wheel: { parts: [{ t: "box", x: 0, y: 0.8, z: 0, w: 15, h: 1.6, d: 10, c: D }, { t: "tube", x: 0, y: 11.5, z: 0, r: 10.6, len: 8.6, axis: "z", hole: 9, c: wood, mv: "spin" }, { t: "tube", x: 0, y: 11.5, z: -4.6, r: 10, len: 0.8, axis: "z", c: "white", mv: "spin" }, ...[[0, -1.8, 2.6], [-4.4, 1.6, 1.3], [-1.6, 4.2, 1.3], [1.6, 4.2, 1.3], [4.4, 1.6, 1.3]].map(([x, y, r]) => ({ t: "tube", x, y: 11.5 + y, z: -3.8, r, len: 0.8, axis: "z", c: L, mv: "spin", ax: 0, ay: 11.5, az: -3.8 })), { t: "box", x: 0, y: 5.6, z: -5.6, w: 2, h: 11, d: 0.9, c: D }] },
    sofa: { parts: [{ t: "box", x: 0, y: 3, z: 0, w: 22, h: 4.4, d: 11, c: t }, { t: "box", x: 0, y: 7.6, z: -4, w: 22, h: 8, d: 3.4, c: D }, { t: "box", x: -9.8, y: 5.4, z: 0.6, w: 2.8, h: 5, d: 10, c: D, mirror: true }, { t: "box", x: -4.4, y: 5.4, z: 1.4, w: 7.4, h: 1.6, d: 8, rad: 1, c: L, mirror: true }, { t: "box", x: -9.4, y: 0.4, z: 4, w: 1, h: 0.9, d: 1, c: "brown.dark", mirror: true }] },
    box: { parts: [{ t: "box", x: 0, y: 2.8, z: 0, w: 13, h: 5.6, d: 11, rad: 0, c: "brown.light" }, { t: "box", x: 0, y: 4, z: 0, w: 11, h: 6, d: 9, c: "brown", cut: true }, { t: "box", x: 0, y: 3, z: 5.2, w: 2, h: 5, d: 0.8, rad: 0, c: "white.dark" }, { t: "box", x: 0, y: 5.2, z: 7, w: 12, h: 0.8, d: 3, c: "brown" }] },
    table: { parts: [{ t: "box", x: 0, y: 6.6, z: 0, w: 18, h: 1.4, d: 10, rad: 1.4, c: wood }, { t: "box", x: -7.4, y: 3, z: -3.6, w: 1, h: 6, d: 1, c: "brown", mirror: true }, { t: "box", x: -7.4, y: 3, z: 3.6, w: 1, h: 6, d: 1, c: "brown", mirror: true }, { t: "tube", x: 5, y: 8.4, z: 0, r: 1.3, len: 2.4, c: "red.light" }] },
  };
  return validateVoxel(P[kind]);
}
/** 가구가 내주는 자리(세계 단위로는 voxel-prop 의 SCALE 을 곱한다). 2D 가구 면과 같은 뜻 */
export const FURNITURE_SPOTS: Record<FurnitureKind, { x: number; y: number; z: number; act: "sit" | "nap" | "run" }[]> = {
  lamp: [], cattower: [{ x: -2.4, y: 11.1, z: 0, act: "sit" }, { x: 2.4, y: 19.7, z: 0, act: "nap" }], wheel: [{ x: 0, y: 2.6, z: 0, act: "run" }],
  sofa: [{ x: -4, y: 6, z: 1.6, act: "nap" }, { x: 4, y: 6, z: 1.6, act: "sit" }], box: [{ x: 0, y: 0.9, z: -0.4, act: "nap" }], table: [{ x: -2, y: 7.7, z: 0, act: "sit" }],
};
