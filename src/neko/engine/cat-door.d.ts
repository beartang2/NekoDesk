/** H = 경첩 높이, L = 문짝 길이, t = 문짝 두께의 반 */
export interface FlapSize { H: number; L: number; t: number }
/** points = [들어간 거리, 높이] */
export function flapNeed(points: Iterable<readonly [number, number]>, f: FlapSize): number;
export function flapCeil(d: number, a: number, f: FlapSize): number | null;
export function foldNeed(fits: (b: number) => boolean): number;
export class EarFold { b: number; step(dt: number, need: number): number }
export class Flap { a: number; v: number; step(dt: number, need: number, way: number, calm?: boolean): void; readonly still: boolean }
export const DOOR_T: { rise: number; shut: number; sink: number };
export type DoorSide = "left" | "right";
export class CatDoor {
  constructor(side: DoorSide, way: 1 | -1, calm?: boolean);
  readonly side: DoorSide; /** -1 = 나간다, 1 = 들어온다 */ readonly way: 1 | -1; readonly calm: boolean;
  phase: "rise" | "open" | "shut" | "sink"; t: number; /** 솟은 정도 0~1 */ grow: number; flap: Flap; readonly open: boolean;
  pass(): void; step(dt: number): boolean;
}
