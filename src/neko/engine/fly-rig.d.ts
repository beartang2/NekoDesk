/** 유르미가 난다 — 탈것 고르기·리그 물리(fly-rig.js) */
export type FlyWhy = "down" | "up" | "back";
export type RideKey = "chute" | "wings" | "jet" | "balloons" | "magic" | "swing" | "boots" | "plane" | "bubble" | "star";
export const FLY_OPEN_H: number;
export const THROW_BACK_V: number;
/** 탈것마다 쓰임(down·up·back). yard: 마당에서만(창 윗변이 있어야 — 개발자 칸이 방·거실에선 버튼을 흐린다) */
export const RIDES: Record<RideKey, Partial<Record<FlyWhy, boolean>> & { yard?: boolean }>;
export function ridesFor(why: FlyWhy, rides?: Record<string, Partial<Record<FlyWhy, boolean>>>, ok?: ((key: string) => boolean) | null): string[];
export function pickRide(why: FlyWhy, last: string | null, rnd?: () => number, rides?: Record<string, Partial<Record<FlyWhy, boolean>>>, ok?: ((key: string) => boolean) | null): string | null;
/** 착지 다섯 가지(사뿐히·데굴데굴·짠·엉덩방아·히어로) */
export type LandKind = "soft" | "roll" | "tada" | "bump" | "hero";
export const LANDS: LandKind[];
export const FAST_LAND: number;
export interface LandWhen { v?: number; back?: boolean; clumsy?: boolean; calm?: boolean }
export function landsFor(o?: LandWhen): LandKind[];
export function pickLand(o: LandWhen, last: string | null, rnd?: () => number, ok?: (k: LandKind) => boolean): LandKind;
export function shouldOpen(o: { armed: boolean; vy: number; remain: number; S: number }): boolean;
export function steer(x: number, y: number, vx: number, vy: number, gx: number, gy: number, dt: number, o: { vmax: number; amax: number; k?: number }): [number, number];
export type RopePoint = { x: number; y: number; px: number; py: number };
export function makeRope(n: number, x: number, y: number, seg: number, dx?: number, dy?: number): RopePoint[];
export function stepRope(r: RopePoint[], a: [number, number], b: [number, number] | null, dt: number, o: { seg: number; grav?: number; lift?: number; drag?: number; iters?: number; wind?: number }): void;
export function pushApart(balls: { x: number; y: number; r: number }[], k?: number): void;
export function stepSwing(sw: { th: number; w: number }, ax: number, dt: number, o: { len: number; k?: number; d?: number; lim?: number }): void;
/** 털실 줄 타기: 걸기 길이(S) */
export const HOOK: { hang: number; reach: number; rise: number; finish: number; climb: number };
/** 걸 모서리를 잇는 가장 적게 거는 길(없으면 null) */
export function hookPath<T extends { x: number; y: number }>(from: [number, number], goal: [number, number], corners: T[], S?: number, most?: number, span?: [number, number] | null): T[] | null;
/** 줄에 매달린 몸 한 스텝(베를레): 새 자리 [x, y] */
export function stepHang(x: number, y: number, px: number, py: number, ax: number, ay: number, len: number, dt: number, g: number, push?: number, drag?: number): [number, number];
/** 포물선 첫 속도와 걸리는 시간 [vx, vy, T] */
export function lob(x0: number, y0: number, x1: number, y1: number, g: number, h: number): [number, number, number];
/** (px, py)에서 방향 (ux, uy)로 쏘아 (tx, ty)를 지나는 빠르기·시간. 그 방향으로 못 닿으면 null */
export function aimShot(px: number, py: number, ux: number, uy: number, tx: number, ty: number, g: number): [number, number] | null;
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
