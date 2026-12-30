// decor-draw.js 의 타입. 설계: docs/neko-gifts.md §4
import type { GiftShape } from "./gift-shape";
import type { NekoDecorSpot, NekoGiftSize } from "./neko-engine";

/** 물건을 얹는 가구 윗면(무대 px): 가구 id·면 번호·가로·면 높이 y */
export interface DecorTop { fid: string; i: number; x0: number; x1: number; y: number }
/** tops = 물건을 얹는 가구 윗면(탁자). 없으면 바닥·벽만 */
export interface DecorGeom { W: number; floorY: number; S: number; tops?: DecorTop[] }
/** 끌어 놓을 때 물건 바닥이 윗면에서 이만큼(S) 안이면 그 위에 얹는다 */
export const ON_TOP_SNAP: number;
/** setDecor 와 같은 모양(엔진 없이 그릴 때도 같은 걸 넘긴다) */
/** frame = 네코가 그린 그림 액자(벽에만 건다, 바닥 자리면 떨어져 누운 것) */
/** t = 놓은 때(ms, 액자만 — 겹치면 나중에 놓은 것이 위) */
export type DecorItem = { id: string; shape: unknown; size?: NekoGiftSize; play?: unknown; lastPlayed?: number; scale?: number; at?: "sidebar" | "dock" | "screen"; frame?: boolean; t?: number } & NekoDecorSpot;
export interface DecorBox { bd: { x0: number; x1: number; y0: number; y1: number; w: number; h: number }; u: number; w: number; h: number }

export const DECOR_SIZE: number;
export const WALL_GAP: number;
export const SIZE_K: Record<NekoGiftSize, number>;
export function sizeK(size: unknown): number;
/** 사용자 배율 범위(새 기본 기준) */
export const SCALE_MIN: number;
export const SCALE_MAX: number;
/** 사용자 배율 0.5~3(이상하면 1) */
export function clampScale(s: unknown): number;
/** 선 고양이 키(S 단위) */
export const CAT_H: number;
/** 자리별 물건 높이 상한(px): 방 0.8×floorY, 거실 floorY, 마당 고양이 키 3배. 장소를 모르면 Infinity */
export function capPx(at: "sidebar" | "dock" | "screen" | undefined, g: { floorY: number; S: number }): number;
/** 그릴 배율 = 크기 × 사용자 배율, 그 자리 상한까지. capped = 상한에 걸림 */
export function decorK(shape: GiftShape, size: unknown, scale: unknown, at: "sidebar" | "dock" | "screen" | undefined, g: { floorY: number; S: number }): { k: number; capped: boolean };
export function decorDims(shape: GiftShape, k: number, S: number): DecorBox;
export function decorM(S: number): number;
/** 가구 칸 수: 방 2·거실 4(마당은 없다) */
export const FURNITURE_SLOTS: { sidebar: number; dock: number };
/** 가구 칸 자리(무대 px): 칸 가운데 x 와 칸 폭 w. 마당·모르는 장소는 빈 배열 */
export function furnitureSlots(at: string, W: number): { x: number; w: number }[];
/** 놓인 가구의 가로 가운데와 칸 폭(복셀 방에서는 자유 자리 u 를 따른다) */
export function furnitureX(place: { at: string; slot: number; u?: number }, W: number): { x: number; w: number } | undefined;
export function wallSpan(h: number, g: DecorGeom): number;
/** 벽에 건 것(at 이 방·거실, 폭 w 를 줄 때)은 날씨 창문과 겹치면 창턱 아래로 내려 그린다 */
export function decorAt(d: { surface: "floor" | "wall" | "furniture"; u: number; v?: number; at?: string; fid?: string; i?: number; fu?: number }, h: number, g: DecorGeom, w?: number): [number, number];
/** 고양이보다 높은 거실(폰 가로 화면)의 기준 바닥 높이와 그때 선물 배율(고양이 대비 70%) */
export const TALL_DOCK_Y: number;
export const TALL_DOCK_K: number;
export function spotOf(x: number, bottom: number, h: number, g: DecorGeom): NekoDecorSpot;
/** 끌어 놓은 벽 자리를 그려질 자리(날씨 창문을 비킨 자리)의 비율로. 벽이 아니면 그대로. w·h = 그릴 칸, at = 장소 */
export function hungSpot(spot: NekoDecorSpot, h: number, g: DecorGeom, w: number, at?: "sidebar" | "dock" | "screen"): NekoDecorSpot;
export function paintDecor(g: CanvasRenderingContext2D, shape: GiftShape, L: DecorBox & { x: number; bottom: number; onFloor: boolean; pin?: boolean }, geom: DecorGeom,
  o?: { shadow?: string; sc?: [number, number]; rot?: number; wob?: number; /** 가장자리 그림자 세기(기본 1, 든 것 LIFT_EDGE) */ edge?: number; /** 움직임 시각(motionNow) */ t?: number | null; /** 떨어지는 중 — 떠 있는 만큼 그림자가 작고 옅다 */ air?: boolean }): void;
/** 끌어 들어 올린 것의 가장자리 그림자 세기 */
export const LIFT_EDGE: number;
/** 끄는 중인 물건(높이 h)을 무대 안에 묶는다(엔진 끌기와 같다). [x, bottom] */
export function clampDrag(h: number, g: DecorGeom, x: number, bottom: number): [number, number];
export const FALL_G: number;
export const FALL_VMAX: number;
export const FALL_BOUNCE: number;
/** 던진 물건 떨어뜨리기 한 걸음(고양이와 같은 중력·튕김). f 를 고친다. 바닥에 내려앉아 멈추면 true */
export function fallStep(f: { x: number; bottom: number; vx: number; vy: number }, dt: number, g: { W: number; floorY: number; S: number }): boolean;
/** 사용자가 끄는 물건: 물건 가운데 x, 바닥 y(css px). 잡은 점과 칸 가운데·바닥의 차이는 창이 기억해 뺀다 */
/** 끄는 물건(들어 올린 모양으로 맨 위). fly = 던져 날아가거나 굴러가는 중(들어 올린 모양 없이 rot 만큼 돈다) */
export interface DecorDrag { id: string; x: number; bottom: number; fly?: boolean; rot?: number; /** 무대 안으로 안 묶는다(모니터 끝에 걸쳤거나 넘어갔다 — carry) */ free?: boolean; /** 걸기 링이 찬 만큼(0~1) */ ring?: number }
/** 벽에 걸기: '가만히'의 허용 거리(css px)·링이 보이기까지(ms)·차는 시간(ms) */
export const HANG_SLOP: number;
export const HANG_WAIT: number;
export const HANG_FILL: number;
export interface HangState { x: number; bottom: number; t0: number; p: number }
/** 끄는 동안 프레임마다: 벽 영역에서 가만히 있으면 p 가 0→1(1 이면 건다). 벽이 아니거나 끌기 전이면 null */
export function hangStep(st: HangState | null, o: { x: number; bottom: number; wall: boolean; started: boolean }, now: number): HangState | null;
export function paintHangRing(g: CanvasRenderingContext2D, L: { x: number; bottom: number; w: number; h: number }, p: number, S: number, dark?: boolean, still?: boolean): void;
interface DecorView { W: number; floorY: number; scale: number; tops?: DecorTop[] }
/**
 * 엔진 없이 선물만 그린다(모니터별 선물 창). 캔버스를 W×H(css px) × dpr 로 맞추고 다 지운 뒤 그린다.
 * 멈춘 모양이다 — 바뀔 때만 부르면 된다. scale 은 엔진 setScale 과 같은 값(0.35~1.4 로 묶임).
 * t: 움직임 시각(motionNow) — 움직이는 물건이 그 시각 모습으로. dirty: 그 칸들만 지우고 다시 그린다(movingBoxes)
 * drag: 끄는 물건을 그 자리(엔진처럼 묶음)에 들어 올린 모양으로 맨 위에.
 * only: "wall" = 벽에 건 것만(끄는 것 빼고), "rest" = 그 밖 — 벽 선물을 가구 밑 캔버스에 따로 그릴 때
 */
/** 바닥에서 굴러간다(감쇠·끝에서 튕김·굴러간 만큼 돎). f = { x, vx, rot } 를 고친다. 서면 true */
export function rollStep(f: { x: number; vx: number; rot?: number }, dt: number, g: { W: number; floorY: number; S: number }, h: number): boolean;
/** 혼자 달리는 물건(shape.run)인가: 바닥에 놓인 것만(벽·가구 위·액자 아님) */
export function isRunner(d: { shape?: unknown; frame?: boolean; surface?: string } | null | undefined): boolean;
/** 한 번 달린 뒤 이만큼(초)은 또 건드려도 안 달린다 */
export const RUN_REST: number;
/** 달리기 첫 빠르기(px/초, 부호 = 방향 — 끝 쪽이면 안쪽으로) */
export function runKick(x: number, g: { W: number; S: number }): number;
/** 달리는 동안 바닥에서 뜨는 높이(px) */
export function runHop(x: number, S: number): number;
/** 놀다 멈춘 각도(placed.rot): (−π, π] 로 접고 0.01 로 반올림. 숫자가 아니거나 이상하면 0 */
export function normRot(r: unknown): number;
/** 던지기: 놓는 순간 이 빠르기(px/초 ÷ S)를 넘으면 날아간다, 이보다 빠르게는 안 날린다 */
export const THROW_MIN: number, THROW_MAX: number;
/** 놓기 전 이만큼(ms) 손이 멈춰 있었으면 빠르기 0(던지지 않는다) */
export const THROW_STILL: number;
export const GLIDE_K: number;
export function glideStep(f: { x: number; bottom: number; vx: number; vy: number }, dt: number, g: { W: number; floorY: number; S: number }, h: number): boolean;
/** 던지는 속도 [vx, vy]: 최고 속도로 묶고, 위로는 물건 꼭대기가 무대 위를 안 넘을 만큼만 */
export function throwVel(vx: number, vy: number, bottom: number, h: number, g: { W: number; floorY: number; S: number }): [number, number];
export function drawDecor(canvas: HTMLCanvasElement, items: DecorItem[],
  o: { W: number; H: number; floorY: number; scale: number; tops?: DecorTop[]; dpr?: number; dark?: boolean; drag?: DecorDrag | DecorDrag[] | null; only?: "wall" | "rest" | null; t?: number | null; dirty?: [number, number, number, number][] | null; pixel?: string | null }): void;
/** 움직이는 물건이 그려지는 칸들(css px, 넉넉히) — drawDecor 의 dirty */
export function movingBoxes(items: DecorItem[], view: DecorView): [number, number, number, number][];
/** 움직이는 물건을 계속 그린다(1초 20장쯤, 움직임 줄이기면 안 부른다). 끄는 함수를 돌려준다 */
export function motionLoop(ids: () => string[], tick: () => void): () => void;
/** 놓인 물건마다 그린 칸(css px, 그린 순서). 누르기 판정·'정리' 버튼 자리(엔진은 x + w, y) */
export function decorBoxes(items: DecorItem[], o: DecorView): { id: string; x: number; y: number; w: number; h: number }[];
/** 이 점(css px)이 놓인 물건 위면 그 id(위에 그린 것부터). drawDecor 와 같은 자리 */
export function hitDecorAt(items: DecorItem[], o: DecorView, x: number, y: number): string | null;
/** 끄는 중: 실제로 그릴 자리(묶음)와 놓을 자리(spot → gifts place). 없는 id 면 null */
export function dragDecor(items: DecorItem[], o: DecorView, id: string, x: number, bottom: number): { x: number; bottom: number; w: number; h: number; spot: NekoDecorSpot } | null;
