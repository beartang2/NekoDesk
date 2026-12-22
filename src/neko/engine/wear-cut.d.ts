import type { GiftShape } from "./gift-shape";

/** 몸에 입는 옷의 본: 전신 옷 · 윗옷 · 자켓 · 바지 · 망토 · 치마 달린 옷 · 자유(본이 자르지 않는 특별한 옷) */
export const WEAR_CUTS: readonly ["full", "top", "jacket", "pants", "cape", "dress", "free"];
export type WearCut = (typeof WEAR_CUTS)[number];
/** 본마다 차지하는 자리(앞의 것이 그 옷이 놓이는 자리). 전신 옷·치마 달린 옷은 윗옷·아랫옷을 다 차지한다 */
export const WEAR_CUT_SLOTS: Record<WearCut, ("top" | "bottom")[]>;
/** 아는 본이면 그대로. 아니면 그 자리의 기본 본: 아랫옷 자리는 바지, 윗옷 자리는 윗옷, 자리를 모르면 전신 옷 */
export function cutOf(cut: unknown, slot?: string): WearCut;
export const GARMENT_BOX: { x0: number; y0: number; w: number; h: number };
/** 다리 뿌리(몸통 로컬): 먼 뒷발·먼 앞발·가까운 뒷발·가까운 앞발 */
export const GARMENT_HIPS: [number, number][];
export interface Garment {
  /** 몸 위 그림(몸통 외곽으로 오려 내 찍는다) */
  on: HTMLCanvasElement;
  /** 몸 밖으로 늘어지는 자락(자켓 밑단·망토 자락·치마). 없으면 null */
  over: HTMLCanvasElement | null;
  box: { x0: number; y0: number; w: number; h: number };
  /** 다리마다(먼 뒷발·먼 앞발·가까운 뒷발·가까운 앞발) 소매·바짓가랑이의 길이(0~1)와 색. 안 덮으면 null */
  legs: ({ reach: number; col: string; cuff: string; rib: boolean } | null)[];
  /** 그 몸통 로컬 점을 옷이 덮나 */
  covers(x: number, y: number): boolean;
}
/** 본마다 달 수 있는 장식 칸 */
export const DECO_FOR: Record<WearCut, ("neck" | "hem" | "close" | "pocket" | "len")[]>;
/** pix = 픽셀 모드로 볼 그림인가(리본처럼 잔 장식을 크고 단순하게) */
export function composeGarment(shape: GiftShape, cut: unknown, R: number, makeCanvas: (w: number, h: number) => HTMLCanvasElement, pix?: boolean): Garment | null;
