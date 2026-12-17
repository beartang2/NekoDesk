// snowman.js 의 타입
export const SNOW_R: number[];
export function stackYs(radii: number[], floorY: number): number[];
export interface Ball { x: number; y: number; r: number }
export interface SnowGeom { W: number; floorY: number; S: number }
export function snowBalls(v: { u: number; levels: number; m: number }, g: SnowGeom): Ball[];
/** 선물 창에 넘기는 남은 눈사람(메인 창 remoteNeko) */
export interface SnowView {
  id: string; u: number; levels: number; m: number;
  W: number; H: number; floorY: number; scale: number; accent: string; dark: boolean;
}
export function drawYardSnowman(ctx: CanvasRenderingContext2D, balls: Ball[], v: { m: number; accent: string; dark: boolean }, g: SnowGeom): void;
export function snowLayer(canvas: HTMLCanvasElement, o?: { onChange?: () => void; still?: () => boolean }): {
  set(next: SnowView | null): void;
  boxes(): [number, number, number, number][];
  hit(x: number, y: number): string | null;
  destroy(): void;
};
