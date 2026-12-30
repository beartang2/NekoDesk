// snowman.js 의 타입
import type { PropMotion, SnowProps } from "./weather-play";

/** 소품이 떨어지는 때(남은 눈 m 이 이보다 낮아지면) */
export const FALL_AT: { hat: number; scarf: number; st0: number; nose: number; st1: number; arm1: number; st2: number; arm0: number };
export const SNOW_R: number[];
export function stackYs(radii: number[], floorY: number): number[];
export const meltK: (m: number) => number;
export interface Ball { x: number; y: number; r: number; rot: number }
export interface SnowGeom { W: number; floorY: number; S: number }
export function snowBalls(v: { u: number; levels: number; m: number; rot?: number[] }, g: SnowGeom, m?: number, s?: number): Ball[];
/** 선물 창에 넘기는 남은 눈사람(메인 창 remoteNeko) */
export interface SnowView {
  id: string; u: number; levels: number; m: number;
  /** 눈덩이마다 구른 각도(무늬) — 엔진이 쌓을 때 그린 것과 같게 */
  rot?: number[];
  /** 소품(나뭇가지 팔·당근 코·작은 모자) — 없으면 안 단 눈사람 */
  props?: SnowProps;
  /** 녹는 중(영상 기온) — 물방울이 똑 */
  melting?: boolean;
  /** 고양이 창(엔진)이 아직 같은 눈사람을 그리는 동안 — 살랑·반짝·물방울을 시작하지 않는다(가려져 있다 걷힐 때 튀어나오지 않게) */
  hold?: boolean;
  W: number; H: number; floorY: number; scale: number; accent: string; dark: boolean;
  /** 픽셀 모드의 도트 크기 이름(끄면 없거나 null) — 엔진이 쌓는 동안 그린 것과 같은 도트·격자로 그린다(docs/neko-pixel-mode.md) */
  pixel?: "small" | "normal" | "large" | null;
}
/** 눈사람 둘레를 엔진 소품 겹과 같은 도트 격자에 맞춘 상자(격자 배율 px). 캔버스 밖이면 null */
export function pixelBox(g: SnowGeom & { H: number }, reg: [number, number, number, number], dpr: number, size: "small" | "normal" | "large"): { x0: number; y0: number; w: number; h: number; cell: number; fine: number; gd: number; k: number } | null;
export function drawYardSnowman(
  ctx: CanvasRenderingContext2D, balls: Ball[],
  v: { m: number; accent: string; dark: boolean; sw?: number; deco?: number; props?: SnowProps; pm?: PropMotion; wet?: number; puddleA?: number; ripples?: { x: number; t: number }[]; glint?: { x: number; y: number; s: number } | null; lift?: number; tilt?: number; squash?: number; propA?: number },
  g: { floorY: number; S: number },
): void;
export interface SnowLayerOptions { onChange?: () => void; still?: () => boolean; rand?: () => number; manual?: boolean }
export function snowLayer(canvas: HTMLCanvasElement, o?: SnowLayerOptions): {
  set(next: SnowView | null): void;
  boxes(): [number, number, number, number][];
  /** 눈사람을 눌렀나(눌렀으면 아직 아무 일 없다 — 안 끌고 떼면 호스트가 hit 로 부순다). 끌기: move(처음이면 집어 올린다) → release(놓는다: 그 자리 u 를 돌려주고 바닥으로 내려앉는다) 또는 leave(다른 모니터로 건너가 이 창에서 치운다) */
  grab(x: number, y: number): boolean;
  move(x: number, y: number, /** 손이 있는 다른 모니터: 몸이 이 창 밖으로 나간다 */ on?: import("./carry").MonitorRect): void;
  release(): { id: string; u: number } | null;
  leave(): void;
  /** 들고 있는 눈사람(없으면 null) — 잡은 점(몸 바닥 가운데에서의 차이)과 지금 몸 자리·갈 자리([가운데 x, 바닥 y]) */
  holding(): { id: string; gx: number; gy: number; from: [number, number]; to: [number, number] } | null;
  /** 다른 모니터에서 들고 온 눈사람을 보인다(저쪽 창에 있던 몸 자리 from 에서 to 로, 이 창 px). 놓으면 set 이 와서 그 자리에서 내려앉고, 도로 데려가면 unvisit */
  visit(v: SnowView, o: { from: [number, number]; to: [number, number] }): void;
  unvisit(): void;
  /** 다른 모니터에서 끌려 올 눈사람이 떨어질 자리(이 창 x, 바닥 위 높이 px) */
  hint(h: { id: string; x: number; lift: number }): void;
  hit(x: number, y: number): string | null;
  /** 시간을 dt 초 흘린다(manual 일 때 시험·캡처가 부른다) */
  step(dt: number): void;
  peek(): { sway: number; fallen: string[]; falling: string[]; lie: Record<string, [number, number]>; glint: boolean; drops: number; ripples: number; bits: number; ghost: boolean; away: boolean; m: number; held: boolean; dropping: boolean; growing: boolean; lift: number; tilt: number; squash: number; x: number | null };
  destroy(): void;
};
