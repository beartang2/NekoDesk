import { useSyncExternalStore } from "react";
import { IS_PHONE } from "../../lib/platform";
import { useDevTools } from "../devTools";
import { setVoxelK } from "../engine/stage-scale";
import type { NekoPicker } from "../engine/neko-engine";
import type { EmptyHand } from "./scene/empty-hand";

/**
 * 복셀 방·거실을 쓰나(개발자 칸 스위치 — 맥만). 3D 를 못 여는 기기면 켜도 지금 2D 그대로다. 폰은 발열을 잰 뒤에 정한다(사용자 2026-12-24)
 */
let failed = false;
const subs = new Set<() => void>();
export const voxelRoomOn = () => !IS_PHONE && !failed && useDevTools.getState().voxel;
const sized = () => setVoxelK(voxelRoomOn()); sized(); useDevTools.subscribe(sized); // 방 배율(stageS)이 먼저 바뀌고, 듣는 쪽(nekoHost)이 다시 잰다
export const voxelFailed = () => { failed = true; sized(); subs.forEach((f) => f()); };
/** 켜고 끌 때마다(배율이 바뀐 뒤) */
export const onVoxelRoom = (f: () => void): (() => void) => { subs.add(f); const off = useDevTools.subscribe((s, p) => { if (s.voxel !== p.voxel) f(); }); return () => { subs.delete(f); off(); }; };
export const useVoxelRoom = (): boolean => useSyncExternalStore((f) => { subs.add(f); const off = useDevTools.subscribe(f); return () => { subs.delete(f); off(); }; }, voxelRoomOn);

/** 변신(neko/morph): 네코가 있는 복셀 화면이 흩어지기·모이기를 맡는다. 화면이 없으면 null */
type Burst = (dir: "out" | "in") => Promise<void>;
let burst: Burst | null = null, gatherAt = -Infinity;
export const setRoomBurst = (f: Burst | null) => { burst = f; };
export const roomBurst = (): Burst | null => burst;
/** 곧 이 방에 네코가 돌아온다: 다음에 뜨는 화면이 모이기부터 시작한다 */
export const gatherSoon = () => { gatherAt = performance.now(); };
export const gathers = () => performance.now() - gatherAt < 2500;
export const gathered = () => { gatherAt = -Infinity; };

/** 지금 복셀 화면의 자리 바꾸기(화면 px ↔ 2D 무대 px). 카메라가 돌면 같이 바뀐다. 복셀이 꺼져 있으면 null */
export interface VoxelMap { /** 이 점에 보이는 것(네코가 없는 빈 방도 같은 것을 쓴다) */ picker: NekoPicker; /** 네코가 없는 방에서 물건을 드는 손(네코가 있으면 엔진이 하니 null) */ hand: EmptyHand | null; toStage(x: number, y: number): [number, number]; toScreen(x: number, y: number): [number, number];
  /** 마지막 마우스의 화면 자리 */ pointer(): [number, number] | null; /** 놓인 물건·가구의 화면 오른쪽 위(메뉴 자리) */ corner(id: string): [number, number] | null; /** 보이는 머리의 화면 자리와 반지름(말풍선) */ head(): { x: number; y: number; r: number } | null }
const maps: Record<"sidebar" | "dock", VoxelMap | null> = { sidebar: null, dock: null };
export const setVoxelMap = (at: "sidebar" | "dock", m: VoxelMap | null) => { maps[at] = m; };
export const voxelMap = (at: string): VoxelMap | null => (at === "sidebar" || at === "dock" ? maps[at] : null);
