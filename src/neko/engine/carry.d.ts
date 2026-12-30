// carry.js 의 타입
/** 모니터 하나: [x, y, w, h, 바닥 y](끄는 창 왼쪽 위 기준) */
export type MonitorRect = [number, number, number, number, number];
export function otherAt(rects: MonitorRect[], px: number, py: number): number;
export function carryTo(on: MonitorRect | null, g: { W: number; floorY: number; S: number }, h: number, x: number, bottom: number): [number, number];
export function reaches(r: MonitorRect, cx: number, bottom: number, w: number, h: number): boolean;
export function slipStep(slip: [number, number], dt: number): boolean;
