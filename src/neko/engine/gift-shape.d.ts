// gift-shape.js 의 타입. 설계: docs/neko-gifts.md §2

type GiftBase =
  | "red" | "orange" | "yellow" | "green" | "teal" | "blue" | "purple" | "pink" | "brown"
  | "gray" | "white" | "black" | "gold" | "silver";
/** 팔레트 색. .dark 는 같은 색의 그늘, .light 는 밝은 쪽 */
export type GiftColor = GiftBase | `${GiftBase}.dark` | `${GiftBase}.light`;

/** 도형의 움직임(선택): 축 둘레로 돌기·축에 매달려 흔들기·위아래 통통. ax·ay = 축(돌기·흔들기) */
export type GiftMove = "spin" | "swing" | "bob";
type Moving = { mv?: GiftMove; ax?: number; ay?: number };
/** 비침(선택): 0.2~0.9, 그만큼만 칠해 뒤가 비쳐 보인다. 없으면 안 비친다 */
type Sheer = { a?: number };
/** 재질(선택). 없으면 재질 없는 면 */
export type GiftMaterial = "shiny" | "glass" | "metal" | "cloth" | "wood" | "fur";
export const MATERIALS: GiftMaterial[];
export type GiftPart = Moving & Sheer & { m?: GiftMaterial } & (
  | { t: "circle"; x: number; y: number; r: number; c: GiftColor }
  | { t: "ellipse"; x: number; y: number; rx: number; ry: number; rot: number; c: GiftColor }
  | { t: "rrect"; x: number; y: number; w: number; h: number; rad: number; rot: number; c: GiftColor }
  | { t: "poly"; pts: [number, number][]; round: number; c: GiftColor; /** 점을 모두 지나는 매끈한 닫힌 곡선 */ curve?: true }
  | { t: "line"; pts: [number, number][]; w: number; c: GiftColor }
  | { t: "dot"; x: number; y: number; r: number; c: GiftColor });

/** 32×32 칸, 가운데 x = 0, 바닥 y = 0(위가 음수) */
export interface GiftShape {
  v: 1;
  parts: GiftPart[];
  /** 그림(작은 PNG data URL)을 칸(x, y 가운데, w×h) 안에 비율 그대로, 도형 위에. 채팅 낙서 액자. 모델에겐 안 알린다 */
  img?: { x: number; y: number; w: number; h: number; src: string };
  /** 스스로 빛나는 물건의 빛 색(팔레트 이름). 둘레에 은은한 빛무리를 그린다. 없으면 빛 없음 */
  glow?: GiftColor;
  /** 혼자 달리는 물건: 바닥에 놓여 있으면 가끔 짧게 달리다 선다(벽·가구 위에선 제자리 움직임만) */
  run?: true;
  /** 칸 높이를 이 y(위가 음수)까지로 고정한다 — 단계마다 모양이 바뀌어도(별이 달림·뚜껑이 솟음) 그림 크기가 변하지 않게. 모델에겐 안 알린다 */
  fit?: number;
  /** 옷의 장식(윗옷·아랫옷 자리의 것만). 없으면 장식 없는 옷 */
  deco?: WearDeco;
}
/** 옷의 장식: 네코가 고른 것만 있다. 본에 안 맞는 것은 그릴 때 빠진다(wear-cut DECO_FOR) */
export interface WearDeco {
  neck?: "rib" | "collar" | "lace" | "hood";
  hem?: "rib" | "wave" | "lace" | "trim";
  close?: "buttons" | "bow" | "clasp";
  pocket?: "patch" | "flap";
  len?: "short";
  /** 장식 색 */
  c?: GiftColor;
}
export const DECO: { neck: string[]; hem: string[]; close: string[]; pocket: string[]; len: string[] };
/** 아는 값만 남긴다. 남는 것이 없으면 null */
export function validDeco(raw: unknown): WearDeco | null;
export function rgbFor(c: string): [number, number, number];

export const GIFT_PALETTE: Record<GiftBase, string>;
/** 툴 스키마에 줄 색 이름 전부(이름 · 이름.dark · 이름.light) */
export const GIFT_COLORS: GiftColor[];
export const DEFAULT_SHAPE: GiftShape;
/** 모델이 적은 값을 그릴 수 있는 꼴로. 쓸 만한 도형이 없으면 DEFAULT_SHAPE */
export function validateShape(raw: unknown): GiftShape;
export function shapeBounds(shape: GiftShape): { x0: number; x1: number; top: number; w: number; h: number };
/** 그린 모양의 맨 위 y(바닥 기준, 음수) — 벽 압정 자리. shapeBounds 의 칸보다 낮을 수 있다 */
export function shapeTop(shape: GiftShape): number;
/** img 의 data URL 길이 상한 */
export const IMG_MAX: number;
/** 그림(img)을 다 읽으면 부른다 — 한 번만 그리는 곳은 여기서 다시 그린다. 끄는 함수를 돌려준다 */
export function onShapeImage(fn: () => void): () => void;
/** 이미 그려 둔 그림(캔버스 등)을 그 data URL 로 넣어 둔다(읽기를 안 기다리게) */
export function primeShapeImage(src: string, source: CanvasImageSource): void;
/** 가장자리 그림자 흐림(캔버스 px): 그린 크기(긴 변, 지금 변환의 좌표)에 비례. k = 세기 */
/** 색 "accent"(.dark·.light)가 쓸 포인트 색(#rrggbb) — 창마다 그리기 전에 넣는다 */
export function setShapeAccent(hex: string): void;
export function edgeBlur(ctx: CanvasRenderingContext2D, size: number, k?: number): number;
/** (x, bottom) 에 그린다. unit = 한 칸의 px. t = 움직임 시각(motionNow) — 없으면 멈춘 그림 */
/** 픽셀 모드: 이 문맥에 그리는 모양을 도트로(cell = 도트 한 칸의 캔버스 px, 0·null 이면 원래대로). 그림(img)은 그대로 */
/** 이 문맥의 도트 한 칸(캔버스 px). 픽셀 모드가 아니면 0 */
export function shapeCell(ctx: CanvasRenderingContext2D): number;
export function setShapePixel(ctx: CanvasRenderingContext2D | null | undefined, cell: number | null | undefined, fine?: number, glow?: "soft" | "steps" | "mix" | "dither"): void;
/** 픽셀 모드에서 잔 칸으로 그릴 도형: 물건에 견줘 작은 무늬와 액자 속 그림. dpu = 한 단위의 도트 수 */
export function fineParts(shape: GiftShape, dpu: number, frame?: boolean): Set<GiftShape["parts"][number]>;
/** 도트로 줄일 캔버스라고 표시한다(dot = 도트 한 칸의 px, 0 이면 뺀다): 여기에 그리는 모양은 음영을 번지지 않고 단계로 칠한다 */
export function setShapeStepped(ctx: CanvasRenderingContext2D, dot: number): void;
/** 픽셀 모드의 빛(조명의 빛 웅덩이): 도트 띠를 얹고, 부드러운 빛에 곱할 세기를 돌려준다(픽셀 모드가 아니면 1) */
export function pixelGlow(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, rgb: string, peak: number): number;
/** 픽셀 모드에서 빛무리를 그리는 기본 방식 */
export const PIXEL_GLOW: "soft" | "steps" | "mix" | "dither";
/** frame = 액자 선물인가: 틀·속지만 입체로, 안의 그림(도형)은 납작하게. 픽셀 모드에선 그림도 도트로(사진·낙서 img 만 원래대로) */
export function drawShape(ctx: CanvasRenderingContext2D, shape: GiftShape, x: number, bottom: number, unit: number, edge?: number, t?: number | null, frame?: boolean, flat?: boolean): void;
/** 움직임 종류 전부(툴 스키마의 enum) */
export const MOVES: GiftMove[];
/** 움직이는 도형이 하나라도 있나 */
export function hasMotion(shape: unknown): boolean;
/** 비치는 도형(a)이 하나라도 있나 */
export function hasSheer(shape: unknown): boolean;
/** 도형 상한(넘는 것은 뒤에서부터 버린다) */
export const MAX_PARTS: number;
/** 빛무리 원(칸, 바닥 기준). t 를 주면 빛을 내는 도형이 움직인 만큼 옮겨 간 자리, 없으면 멈춘 자리. 빛이 없으면 null */
export function glowAt(shape: GiftShape, t?: number | null): { x: number; y: number; r: number } | null;
/** 빛무리가 움직이는 동안 닿는 칸 [x0, y0, x1, y1](칸, 바닥 기준). 빛이 없으면 null */
export function glowBox(shape: GiftShape): [number, number, number, number] | null;
/** 움직임 시각(초, 벽시계 — 창이 달라도 같은 박자). 움직임 줄이기면 null */
export function motionNow(): number | null;

/** 액자에 넣은 그림(앞의 두 도형이 틀·속지, 뒤가 그림)을 틀과 그림으로 가른다. 액자 모양이 아니거나 그림이 사진(img)이면 null */
export function matOf(shape: GiftShape): { x: number; y: number; w: number; h: number } | null;
export function framedOf(shape: GiftShape): { frame: GiftShape; picture: GiftShape } | null;

/** 픽셀 모드의 작은 타원(바닥 그림자·압정): 문맥에 도트 표시가 있으면 그 도트 칸으로 채우고 true, 없으면 false(원래대로 그린다) */
export function pixelEllipse(ctx: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number): boolean;
