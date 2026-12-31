/** 네코 도트화 타입. 구현은 pixelate.js (설계: docs/neko-pixel-mode.md) */

/** 눈 하나(원본 px): 가운데·반지름(rx = 고개를 돌려 좁아진 가로 반지름)·눈 색·감긴 정도·반짝임 자리 */
export interface PixelEye {
  x: number;
  y: number;
  r: number;
  rx?: number;
  iris?: [number, number, number] | null;
  /** 0 뜬 눈 … 1 감은 눈(웃는 눈 포함). 0.85 부터 한 칸 굵기 선으로 그린다 */
  closed?: number;
  glint?: { x: number; y: number } | null;
  /** 고개 기울기(라디안): 눈 타원이 그만큼 돈다 */
  rot?: number;
  /** 눈꺼풀 선(눈 가운데에서 잰 높이, 원본 px, 눈의 위아래 방향): top 위·bottom 아래는 가렸다. 없으면 다 뜬 눈 */
  top?: number;
  bottom?: number;
  /** 웃는 눈: 아래 눈꺼풀 곡선의 반지름(옆으로 갈수록 처진다)·눈 윗선이 내려온 만큼. 뜬 눈으로 그리는 동안 이 곡선대로 자른다. 없으면 곧은 선 */
  bottomR?: number;
  topDrop?: number;
  /** 감은 눈·웃는 눈: 눈꺼풀 사이 틈의 가운데 선(원본 px)과 틈의 두께 절반 — 이 선을 한 칸 굵기로 긋는다(eyeSliver). 없으면 색을 보고 선을 고른다(옛 방식) */
  line?: number[][] | null;
  lineW?: number;
  /**
   * 동그랗지 않은 눈(엔진 eye-shape). 없으면 원. u·v 는 고개 기울기를 되돌린 눈 좌표(반지름의 배, u 오른쪽·v 아래):
   * span 가장 멀리 뻗은 반지름 · cover 눈꺼풀을 뺀 윤곽 안인가 · inside 윗눈꺼풀까지 쳐서 보이는 자리인가
   */
  shape?: { span: number; cover(u: number, v: number): boolean; inside(u: number, v: number): boolean } | null;
}

export interface PixelOptions {
  /** 도트 한 칸의 원본 px(소수 가능) */
  cell: number;
  /** 격자 시작 자리(원본 px) */
  ox: number;
  oy: number;
  /** 칸마다 가로·세로로 찍는 수 */
  samples: number;
  /** 칸 색: mode(가장 많은 색) · avg(평균) · center(가운데 한 점) */
  pick: "mode" | "avg" | "center";
  blend: number;
  keep: number;
  fill: number;
  outline: "none" | "out" | "mid" | "in";
  diag: boolean;
  lineColor: "ink" | "shade" | "light";
  shadeAmt: number;
  /** 0.5 면 끔. 작을수록 가늘고 어두운 무늬가 잘 남는다 */
  detail: number;
  /** 칸 색을 고를 때 가까운 색(blend 안)을 한 무리로 센다 — 음영이 번지는 면의 가장자리에 톱니가 안 생긴다(소품용) */
  steady: boolean;
  soft: number;
  softEdge: number;
  shadow: boolean;
  floorY: number | null;
  /** 가까운 색 묶기. colors 는 부르는 쪽이 프레임 사이에 이어 쓴다(새 색이 붙는다) */
  palette: { tol: number; colors: number[][] } | null;
  eyes: PixelEye[] | null;
  eyeSnap: boolean;
  eyeRing: boolean;
  glint: boolean;
  /** fine·crisp 일 때만: 가는 선(수염)의 가운데 선들(원본 px). 잔 칸 한 줄로 긋는다 */
  lines: number[][][] | null;
  /** 반투명한 것을 면으로 된 반투명 도트로 남긴다(불투명도 다섯 단계) */
  ghost: boolean;
  /** fine 일 때만: 눈 윤곽선의 밝기(눈 색에 곱한다, 작을수록 진하다) */
  eyeLine: number;
  /** 감은 눈·웃는 눈의 선(eyes[].line): 밝은 털 위에선 눈 색에 이만큼 곱해 진하게, 어두운 털 위에선 눈 색 그대로 */
  shutLine: number;
  /** fine 일 때만: 속의 색을 잔 칸으로 줄인 것으로 채운다(소품). 바깥 모양과 윤곽선은 큰 칸 그대로 */
  inner: boolean;
  /** fine·crisp 일 때만: 큰 칸으로 줄이면 사라지는 가는 것(줄·막대 — 굵기가 잔 칸 둘까지)을 잔 칸으로 남긴다 */
  /** inner 일 때만: 이 그림이 칠해진 큰 칸만 속을 잔 칸으로(null 이면 속 전부) */
  fineAt: { data: Uint8ClampedArray | Uint8Array; width: number; height: number } | null;
  /** inner 일 때만: 이 네모(원본 px) 안에 통째로 든 큰 칸만 속을 잔 칸으로 */
  fineIn: { x: number; y: number; w: number; h: number } | null;
  thin: boolean;
  /** 도트가 잘 때(작게): 눈 테두리를 눈 모양대로 끊김 없이 잇는다. fine 이 1 이어도(칸이 1px) 눈·수염·가는 줄을 한 칸 굵기로 따로 그린다 */
  crisp: boolean;
  /** 2·3 이면 몸과 바깥 윤곽선은 큰 칸 그대로 두고 눈만 그 배수만큼 잔 칸으로 그린다(눈 둘레에 가는 윤곽선, 결과는 잔 칸 단위). 기본 1 — 앱은 아직 안 쓴다 */
  fine: number;
}

export interface PixelResult {
  /** 칸 수. 첫 칸·첫 줄은 격자 시작 자리 앞의 자투리다 */
  cols: number;
  rows: number;
  /** cols×rows 칸의 RGBA */
  data: Uint8ClampedArray;
  ox: number;
  oy: number;
  cell: number;
  /** 첫 칸의 왼쪽 위(원본 px): 원본 자리 x 는 칸 floor((x - x0) / cell) */
  x0: number;
  y0: number;
  /** 잔 칸 배수(fine). 1 이면 섞지 않은 것 */
  fine: number;
  /** 몸(속·윤곽선)이 있는 칸의 둘레. 하나도 없으면 null */
  box: { x: number; y: number; w: number; h: number } | null;
}

export const PIXEL_DEFAULTS: PixelOptions;
export function pixelate(src: { data: Uint8ClampedArray | Uint8Array; width: number; height: number }, opts?: Partial<PixelOptions>): PixelResult;

/**
 * 눈꺼풀 사이로 보이는 틈의 가운데 선(눈 가운데 기준, 아래가 +). R 눈 반지름 · yU 위 눈꺼풀 · yD 아래 눈꺼풀 · cS 눈 윗선이 내려온 만큼 · rlU·rlD 눈꺼풀 곡선의 반지름.
 * half = 틈이 가장 두꺼운 곳의 절반. 보이는 틈이 없으면 null
 */
export function eyeSliver(R: number, yU: number, yD: number, cS: number, rlU: number, rlD: number, n?: number): { pts: [number, number][]; half: number } | null;

export const PIXEL_DOTS: { small: number; normal: number; large: number };
export const PIXEL_REF: number;
/** 도트 한 칸의 캔버스 px. S = 네코 배율, dpr = 캔버스 배율 */
export function pixelCell(S: number, dpr: number, size?: string | null): number;
/** 눈·수염을 몇 배 가늘게 그리나: 한 칸(px)의 가장 작은 약수(짝수면 2, 3px 면 3). 한 칸이 1px 이면 1 */
export function pixelFine(S: number, dpr: number, size?: string | null): number;
/** 소품의 속을 잔 칸으로 그려도 되나: 잔 칸이 기기 2px 은 될 때만 */
export function pixelTiny(cell: number): number;
export function pixelInner(cell: number, fine: number): boolean;
/** 앱이 쓰는 도트 그림의 기본값(윤곽선·눈·색) */
export const PIXEL_LOOK: Readonly<Partial<PixelOptions>>;
