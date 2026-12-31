import type { CatDoor, DoorSide, EarFold, FlapSize } from "./cat-door";
type P = [number, number];
/** 고양이 문을 지나는 차례(엔진 안에서만 쓴다 — 밖에서는 stage.door·stage.out). 시험이 몸이 지나는 길을 볼 때 */
export class Doorway {
  door: CatDoor | null; gone: boolean; passing: boolean; near: boolean; side: DoorSide; ears: EarFold; readonly busy: boolean; readonly between: boolean; readonly away: boolean;
  readonly eng: { view(): { W: number; S: number; floorY: number; at: number | null }; line(): P[]; ears(b: number): P[] };
  spot(side?: DoorSide, grow?: number): { x: number; out: 1 | -1; size: FlapSize; high: number };
  step(dt: number): boolean;
}
export const LOST: number;
