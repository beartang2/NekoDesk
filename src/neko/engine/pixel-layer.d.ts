import type { Dot, DotOpts } from "./pixel-render";
/** 도트 렌더를 엔진 밖 층도 타게 하는 격자 계산(pixel-layer.js) */
export const cellsOf: (len: number, dot: number) => number;
export interface StageGrid { nx: number; ny: number; px: number; py: number }
export function stageGrid(W: number, H: number, dot: number): StageGrid;
export interface CellRect { left: number; top: number; width: number; height: number; cw: number; ch: number; tx: number; ty: number }
export function cellRect(grid: StageGrid, dot: number, x: number, y: number, w: number, h: number): CellRect;
export const dotOpts: (p: { outline?: boolean | "off" | "in" | "mid" | "out"; keep?: boolean; sharp?: boolean }) => DotOpts;
export interface LayerSlot { dot?: Dot | null; cv?: HTMLCanvasElement | null; p?: object | null }
export function layerDot(slot: LayerSlot, canvas: HTMLCanvasElement, p: object): Dot;
export function dropLayerDot(slot: LayerSlot): void;
