/** 폰의 기기 배율(고양이·창문·선물을 같이 줄인다) */
export const PHONE_K: number;
export function setStageK(k: number): void;
/** 방(sidebar)의 배율 — 맥·폰 같은 값 */
export const ROOM_K: number;
/** 복셀 방·거실에서 네코·물건을 더 줄이는 배율(다닐 자리를 넓힌다) */
export const VOXEL_K: { sidebar: number; dock: number };
/** 복셀에서 네코 키가 모니터 높이의 얼마인가 */
export const SCREEN_K: number;
export function setVoxelK(on: boolean): void;
/** 복셀 방·거실인가: 크기가 무대에서 안 나온다 */
export function voxelStage(place: string): boolean;
/** 그 장소에 곱하는 배율(방은 ROOM_K, 나머지는 기기 배율. 복셀이면 VOXEL_K 도) */
export function stageK(place?: string): number;
/** 맥에서 크기를 재는 기본 높이(px). 무대가 바뀌어도 크기는 그대로다 */
export const BASE_H: { sidebar: number; dock: number };
/** 크기를 잴 때 쓰는 무대 높이(맥은 늘 BASE_H) */
export function sizeH(place: string | undefined, H: number): number;
/** 무대 폭 W·바닥 y(px)·장소 → 크기 배율 S(방은 ROOM_K, 나머지는 기기 배율 포함, 맥은 무대 크기와 상관없다) */
export function stageS(W: number, floorY: number, place?: string): number;
