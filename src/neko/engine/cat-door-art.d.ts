import type { DoorSide, FlapSize } from "./cat-door";
type P = [number, number];
/** 2D 방의 고양이 문 그림(cat-door-art.js) */
export interface DoorSpot { P(u: number, y: number): P; S: number; out: 1 | -1; x: number; top: number; high: number; grow: number; floorY: number; size: FlapSize }
export const DOOR_HIGH: number;
export function doorAt(side: DoorSide, view: { W: number; S: number; floorY: number; /** 홀로 선 문의 가로 자리(마당) */ at?: number | null }, high?: number, grow?: number): DoorSpot;
export function doorClip(g: CanvasRenderingContext2D, d: DoorSpot, a: number, dir: number): void;
