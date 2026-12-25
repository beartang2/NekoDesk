import type { NekoAppearance } from "./neko-engine";

/** 털 한 가지의 색: 몸 바탕, 줄무늬의 줄, 포인트의 끝(귀·얼굴·발·꼬리) */
export interface FurColors { body: string; stripe?: string; tip?: string }
export interface CoatColors extends FurColors {
  /** 삼색의 다른 한 색 */
  alt?: FurColors;
  /** 흰 털(흰 반점·삼색) */
  white?: string;
  eye: string;
  pupil: string;
}
/** 이 외형을 그릴 때 엔진이 쓰는 색(#rrggbb) */
export function coatColors(a: Pick<NekoAppearance, "coat" | "color" | "patterns" | "eye" | "eyeColor" | "alt" | "altColor">): CoatColors;
/** 이 외형의 눈 색 묶음(c = 홍채 #rrggbb). eye 가 "custom" 이면 eyeColor, 모르는 값·망가진 색은 노랑 */
export function eyeOf(a: Pick<NekoAppearance, "eye" | "eyeColor">): { name: string; c: string };
/** 삼색의 다른 한 색(무늬 없는 몸 색, #rrggbb) */
export function altBody(a: Pick<NekoAppearance, "coat" | "color" | "alt" | "altColor">): string;
export function hex2rgb(hex: string): [number, number, number];
/** [r, g, b] → [색상(0~360°), 채도(0~1), 명도(0~1)] */
export function hueSatOf(rgb: readonly number[]): [number, number, number];
/** 털색에 맞는 마법 모자의 색상(°)과 밝기(%) */
export function wizardTone(rgb: readonly number[]): { hue: number; light: number; warm: boolean };
/** 이 외형의 털 한 벌(body = 몸 바탕 #rrggbb) */
export function coatOf(a: Pick<NekoAppearance, "coat" | "color" | "alt" | "altColor">): { body: string };
