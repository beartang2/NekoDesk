// backdrop-grid.js 의 타입
/** 호스트가 사진 찍는 순간 넘기는 뒤 화면 색 격자(8×5 이하 칸의 평균 색). frac = 요청한 자리 가운데 실제로 읽은 몫 [왼, 위, 오른, 아래] 0~1 */
export interface SnapBackdrop { cols: number; rows: number; rgb: number[]; frac: [number, number, number, number] }
export function gridOk(bg: unknown): bg is SnapBackdrop;
export function gridFrac(bg: SnapBackdrop): [number, number, number, number];
export function gridMean(bg: SnapBackdrop): [number, number, number];
export function blurGrid(rgb: ArrayLike<number>, cols: number, rows: number, up?: number, passes?: number): { w: number; h: number; data: Uint8ClampedArray };
export function paintBackdrop(g: CanvasRenderingContext2D, w: number, h: number, bg: unknown, make?: () => HTMLCanvasElement): boolean;
