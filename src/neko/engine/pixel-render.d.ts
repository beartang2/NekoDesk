/** 도트 렌더(pixel-render.js): 엔진이 그린 래스터를 화면에 내기 직전에 도트 아트처럼 바꾼다 */
export const DOT_CSS: readonly number[];
/** 도트 한 칸(CSS px) — 기기 픽셀의 정수배로 맞춘다 */
export function dotSize(level: number, dpr: number): number;
export interface DotOpts { tone?: boolean; outline?: boolean; /** 색 보존 톤: 밝기를 곱해 맞춘다 */ keep?: boolean; /** 팔레트 스냅 */ pal?: boolean; /** 선명(pixelfx 방식) */ sharp?: boolean; /** 램프 바탕 색(RGB) — 안 주면 층의 지배색 */ bases?: () => number[][] }
export interface DotRamp { setBases(list: number[][] | null): void; snap(d: Uint8ClampedArray, mask: Uint8Array, w: number, h: number, own?: boolean): void; steps(): number[][] }
export interface DotPalette { snap(d: Uint8ClampedArray, mask: Uint8Array, w: number, h: number): void; colors(): number[][] }
/** 한 프레임 픽셀(RGBA, 곱해지지 않은 색)을 제자리에서 도트로: 알파 컷(옅은 건 체커) → 톤 → 팔레트 → 홀로 남은 점 지우기 → 윤곽선 */
export function dotPass(d: Uint8ClampedArray, w: number, h: number, o: { tone?: boolean; outline?: boolean; keep?: boolean; sharp?: boolean }, pal?: DotPalette | null, ramp?: DotRamp | null, ownRamp?: boolean): void;
/** 화면 칸 (x, y) 의 4×4 베이어 디더 임계값(0..1) — 알파가 이보다 크면 찍는다 */
export function bayerAt(x: number, y: number): number;
export function bayerAt8(x: number, y: number): number;
/** 슈퍼샘플 줄이기: 2배 그림(2w×2h)에서 칸마다 가장 많은 색 */
export function reduceSS(s: Uint8ClampedArray, o: Uint8ClampedArray, w: number, h: number): void;
/** 엔진 밖 층이 쓴 시간(ms) 누적을 가져가며 비운다 */
export function takeLayerMs(): number;
export interface DotCost { draw: number; pass: number; w: number; h: number; /** 엔진 밖 층(벽·창문·가구…)이 프레임당 쓴 평균 ms */ layers: number }
export interface Dot {
  ctx: CanvasRenderingContext2D;
  buf: HTMLCanvasElement;
  /** blit 일 때 도트 그림이 놓이는 낮은 해상도 캔버스(아니면 null) */
  low: HTMLCanvasElement | null;
  set(o: DotOpts): void;
  size(w: number, h: number): void;
  begin(keep?: boolean): void;
  end(): void;
}
export function createDot(canvas: HTMLCanvasElement, onCost?: ((c: DotCost) => void) | null, o?: { layer?: boolean; blit?: boolean }): Dot;
