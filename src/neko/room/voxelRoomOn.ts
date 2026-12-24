import { useSyncExternalStore } from "react";
import { IS_PHONE } from "../../lib/platform";
import { useDevTools } from "../devTools";

/**
 * 복셀 방·거실을 쓰나(개발자 칸 스위치 — 맥만). 3D 를 못 여는 기기면 켜도 지금 2D 그대로다. 폰은 발열을 잰 뒤에 정한다(사용자 2026-12-24)
 */
let failed = false;
const subs = new Set<() => void>();
export const voxelFailed = () => { failed = true; subs.forEach((f) => f()); };
const on = () => !IS_PHONE && !failed && useDevTools.getState().voxel;
export const useVoxelRoom = (): boolean => useSyncExternalStore((f) => { subs.add(f); const off = useDevTools.subscribe(f); return () => { subs.delete(f); off(); }; }, on);

/** 지금 복셀 화면의 자리 바꾸기(화면 px ↔ 2D 무대 px). 카메라가 돌면 같이 바뀐다. 복셀이 꺼져 있으면 null */
export interface VoxelMap { toStage(x: number, y: number): [number, number]; toScreen(x: number, y: number): [number, number] }
const maps: Record<"sidebar" | "dock", VoxelMap | null> = { sidebar: null, dock: null };
export const setVoxelMap = (at: "sidebar" | "dock", m: VoxelMap | null) => { maps[at] = m; };
export const voxelMap = (at: string): VoxelMap | null => (at === "sidebar" || at === "dock" ? maps[at] : null);
