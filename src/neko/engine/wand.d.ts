export type Vec3 = [number, number, number];
export interface RopePoint { x: number; y: number; z: number; ox: number; oy: number; oz: number }
export class Lean { a: number; step(dt: number, z: number, deep: number, fast: number, calm?: boolean): number; reset(): void }
export function rodTip(hand: Vec3, L: number, ang: number, lean: number): Vec3;
export function stepString(P: RopePoint[], tip: Vec3, o: { g: number; seg: number; floor: number; wall?: number | null; bite?: Vec3 | null }): void;
export function biteAt(toy: RopePoint, tip: Vec3, mouth: Vec3, k: number, reach: number, slip: number): Vec3 | null;
export function setDepth(P: RopePoint[], z: number, slack?: number): void;
