/** 도트 렌더(pixel-render.js): 엔진이 그린 래스터를 화면에 내기 직전에 도트 아트처럼 바꾼다 */
export const DOT_CSS: readonly number[];
/** 도트 한 칸(CSS px) — 기기 픽셀의 정수배로 맞춘다 */
export function dotSize(level: number, dpr: number): number;
/** outline: 윤곽선(켬 = 위·왼쪽은 몸 가장자리 칸을 어둡게, 아래·오른쪽은 빈 칸에 한 줄 덧붙임 — 총 한 칸) */
export interface DotOpts { outline?: boolean; /** 색 보존 톤: 밝기를 단계로 끊되 곱해서 색 비율을 지킨다 */ keep?: boolean; /** 선명: 경계의 섞인 중간색만 이웃한 두 색 중 하나로 정리 */ sharp?: boolean; /** 선명이 건드리지 않을 원들(눈) [중심 x, 중심 y, 반지름(칸)] — 프레임마다 부른다 */ zonesFn?: () => number[][] }
/**
 * 한 프레임 픽셀(RGBA, 곱해지지 않은 색)을 제자리에서 도트로: 알파 정리(불투명은 컷, 평평한 반투명 면은 6단의 납작한 면) → 톤 → 선명 → 홀로 남은 점 지우기 → 윤곽선.
 * mem: 지난 프레임의 반투명 단을 기억하는 곳(없으면 알파만 본다) — createDot 이 쥔다
 */
export function dotPass(d: Uint8ClampedArray, w: number, h: number, o: { outline?: boolean; keep?: boolean; sharp?: boolean; zones?: number[][]; mem?: { lv: Uint8Array | null; w: number; h: number } }): void;
/** 반투명 단 수(비움~불투명을 이만큼 등분: 알파 1/N..(N-1)/N 이 반투명 면) */
export const STEPS: number;
/** 단 k(0..STEPS) → 알파(0..255) */
export const LVA: readonly number[];
/** 실효 알파(0..1) → 면 크기 배율(0..1): 맨 아래 단 밑에선 한 번에 사라지지 않고 졸아든다 */
export function dissolve(alpha: number): number;
/** sRGB(0..255 정수) → Lab. out = [L, a, b] */
export function labOf(r: number, g: number, b: number, out: number[]): void;
/** 섞인 중간색 정리(선명) — 정리한 칸 수. mask: 1 칠함·3 반투명 면·0 빔 */
export function cleanBlend(d: Uint8ClampedArray, mask: Uint8Array, w: number, h: number, zones?: number[][]): number;
/** 엔진 밖 층이 쓴 시간(ms) 누적을 가져가며 비운다 */
export function takeLayerMs(): number;
export interface DotCost { draw: number; pass: number; w: number; h: number; /** 엔진 밖 층(벽·창문·가구…)이 프레임당 쓴 평균 ms */ layers: number }
export interface Dot {
  ctx: CanvasRenderingContext2D;
  buf: HTMLCanvasElement;
  /** blit 일 때 도트 그림이 놓이는 낮은 해상도 캔버스(아니면 null) */
  low: HTMLCanvasElement | null;
  set(o: DotOpts): void;
  /** 그림(액자 안의 그림·사진)은 도트로 안 바꾼다 — end 가 그 자리의 칸을 비우고 기기 해상도로 얹는다(blit 일 때만) */
  picture(m: DOMMatrix | { a: number; b: number; c: number; d: number; e: number; f: number }, im: CanvasImageSource, x: number, y: number, w: number, h: number): void;
  size(w: number, h: number): void;
  begin(keep?: boolean): void;
  end(): void;
}
export function createDot(canvas: HTMLCanvasElement, onCost?: ((c: DotCost) => void) | null, o?: { layer?: boolean; blit?: boolean }): Dot;
