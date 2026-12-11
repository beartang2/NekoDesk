/** 입을 것의 자리(자리마다 하나): 머리 위 · 목 · 몸 · 꼬리 */
export const WEAR_SLOTS: readonly ["head", "neck", "body", "tail"];
export type WearSlot = (typeof WEAR_SLOTS)[number];
/** 도형 칸 (0, 0)이 놓이는 곳(ox, oy)과 칸 하나의 크기(u) — 그 부위의 로컬 좌표(wear-frame.js) */
export const WEAR_FRAME: Record<WearSlot, { u: number; ox: number; oy: number }>;
export const WEAR_TAIL_AT: number;
export function wearBox(slot: WearSlot): { x0: number; y0: number; w: number; h: number };
