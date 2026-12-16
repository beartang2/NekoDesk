/** 뒤 바탕 밝기(0~1, 화면 흑백 잣대)에 맞추는 색(tone.js) */
export const BRIGHT: number;
export const HYSTERESIS: number;
export const MIN_CONTRAST: number;
export const LIGHT_CONTRAST: number;
export const DARK_CONTRAST: number;
export const KEEP_MARGIN: number;
export function isBright(v: number, prev?: boolean): boolean;
export function toLinear(v: number): number;
export function toGray(y: number): number;
export function luminance(hex: string): number;
export function contrast(y1: number, y2: number): number;
export function visibleAccent(hex: string, gray: number, bright: boolean, keep?: number): string;
