/** 입을 것의 자리(자리마다 하나): 머리 위 · 목 · 윗옷 · 아랫옷 · 꼬리 */
export const WEAR_SLOTS: readonly ["head", "neck", "top", "bottom", "tail"];
/** 몸통에 입는 옷 자리(옷 본을 쓰는 자리) */
export const GARMENT_SLOTS: readonly ["top", "bottom"];
export type WearSlot = (typeof WEAR_SLOTS)[number];
/** 도형 칸 (0, 0)이 놓이는 곳(ox, oy)과 칸 하나의 크기(u) — 그 부위의 로컬 좌표(wear-frame.js) */
export const WEAR_FRAME: Record<WearSlot, { u: number; ox: number; oy: number }>;
/** 털 길이별 목 칸(단모 = WEAR_FRAME.neck). 털이 길수록 크고 낮다 */
export const WEAR_NECK_FUR: Record<"short" | "medium" | "long", { u: number; ox: number; oy: number }>;
/** 그 자리의 칸 좌표. 목만 털 길이를 본다 — 없거나 모르면 단모 */
export function wearFrame(slot: WearSlot, fur?: string): { u: number; ox: number; oy: number };
export const WEAR_TAIL_AT: number;
/** 몸통 외곽(몸통 로컬): 시작점과 3차 베지어 조각(조절점 둘 + 끝점). 몸에 입는 것의 미리보기를 이 모양으로 오려 낸다 */
export const WEAR_BODY_OUTLINE: { start: [number, number]; segs: [[number, number], [number, number], [number, number]][] };
export function wearBox(slot: WearSlot, fur?: string): { x0: number; y0: number; w: number; h: number };
/** 목 것을 휘는 호의 반지름(칸 단위) */
export const WEAR_NECK_ARC: number;
/** 칸 세로줄 gx 를 위로 올리는 높이(칸 단위): 가운데 0, 칸 끝에서 가장 크다 */
export function neckLift(gx: number): number;
/** 그 자리에 미리 구워 두는 그림의 로컬 상자(목만 호로 휜 그림을 담게 칸 상자보다 위로 길다) */
export function wearTexBox(slot: WearSlot, fur?: string): { x0: number; y0: number; w: number; h: number };
