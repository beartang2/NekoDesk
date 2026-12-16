/** 유르미가 난다 — 탈것 고르기·리그 물리(fly-rig.js) */
export type FlyWhy = "down" | "up" | "back";
export type RideKey = "chute" | "wings" | "jet" | "balloons" | "magic" | "bubble" | "star";
export const FLY_OPEN_H: number;
export const THROW_BACK_V: number;
export const RIDES: Record<RideKey, Partial<Record<FlyWhy, boolean>>>;
export function ridesFor(why: FlyWhy, rides?: Record<string, Partial<Record<FlyWhy, boolean>>>): string[];
export function pickRide(why: FlyWhy, last: string | null, rnd?: () => number, rides?: Record<string, Partial<Record<FlyWhy, boolean>>>): string | null;
export function shouldOpen(o: { armed: boolean; vy: number; remain: number; S: number }): boolean;
export function steer(x: number, y: number, vx: number, vy: number, gx: number, gy: number, dt: number, o: { vmax: number; amax: number; k?: number }): [number, number];
export type RopePoint = { x: number; y: number; px: number; py: number };
export function makeRope(n: number, x: number, y: number, seg: number, dx?: number, dy?: number): RopePoint[];
export function stepRope(r: RopePoint[], a: [number, number], b: [number, number] | null, dt: number, o: { seg: number; grav?: number; lift?: number; drag?: number; iters?: number; wind?: number }): void;
export function pushApart(balls: { x: number; y: number; r: number }[], k?: number): void;
export function stepSwing(sw: { th: number; w: number }, ax: number, dt: number, o: { len: number; k?: number; d?: number; lim?: number }): void;
export function canopyRest(n: number, cx: number, cy: number, th: number, R: number, open: number, t: number, ripple: number): [number, number][];
export function stepCanopy(pts: { x: number; y: number; vx: number; vy: number }[], rest: [number, number][], dt: number, o: { k?: number; d?: number; mix?: number; maxDev?: number }): void;
export type Wing = { ph: number; a: [number, number, number]; v: [number, number, number] };
export function stepWing(w: Wing, dt: number, o: { rate: number; amp: number; rest?: number[]; k?: number; d?: number }): number;
export function makeWing(rest?: number[]): Wing;

/** 날개 마디 끝 폭(뿌리 → 끝, S) */
export const WING_WIDTH: number[];
/** 뒷가장자리 가운데 깃이 더 긴 만큼(S) */
export const WING_BULGE: number;
/** 뒷가장자리 깃 n 장의 자리·방향·길이·반폭(뿌리 쪽 → 끝 쪽) */
export function wingFeathers(n: number, wdAt: (u: number) => number, k: number): { u: number; kd: number; kn: number; len: number; w: number; base: number }[];
