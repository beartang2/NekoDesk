/** 도트 렌더(pixel-render.js): 엔진이 그린 래스터를 화면에 내기 직전에 도트 아트처럼 바꾼다 */
export const DOT_CSS: readonly number[];
/** 도트 한 칸(CSS px) — 기기 픽셀의 정수배로 맞춘다 */
export function dotSize(level: number, dpr: number): number;
/** 한 프레임 픽셀(RGBA, 곱해지지 않은 색)을 제자리에서 도트로: 알파 컷(옅은 건 체커) → 톤 → 홀로 남은 점 지우기 → 윤곽선 */
export function dotPass(d: Uint8ClampedArray, w: number, h: number, o: { tone?: boolean; outline?: boolean }): void;
export interface DotCost { draw: number; pass: number; w: number; h: number }
export function createDot(canvas: HTMLCanvasElement, onCost?: (c: DotCost) => void): {
  ctx: CanvasRenderingContext2D;
  set(o: { tone?: boolean; outline?: boolean }): void;
  size(w: number, h: number): void;
  begin(): void;
  end(): void;
};
