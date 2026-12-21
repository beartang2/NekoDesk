export type FurnitureKind = "lamp" | "cattower" | "wheel" | "sofa" | "box" | "table";
/** 그리는 종류: 기본 표 가구, 또는 자유 가구 "free"(모양 shape 을 고양이 키 FREE_U 칸 축척으로) */
export type FurnitureDrawKind = FurnitureKind | "free";
/** 자유 가구 축척: 고양이 키 = 12칸(neko/furnitureUses CAT_U 와 같다) */
export const FREE_U: number;
/** 올라앉는 면. hold = 물건도 얹는다(탁자 윗면·소파 방석·캣타워 발판·자유 가구 perch), off = 이 무대에선 못 쓴다(번호는 그대로), soft = 푹신 */
export interface FurnitureSurface { y: number; x0: number; x1: number; hold?: boolean; off?: boolean; soft?: boolean }
/** 가구마다 기준 크기(고양이 키 단위, by = 키 "h"·폭 "w"), 모양 칸, 올라앉는 면(고양이 키 단위) */
export const FURNITURE_ART: Record<FurnitureKind, { size: number; by: "h" | "w"; span: number; surfaces: FurnitureSurface[] }>;
/** 한 칸 px(u)와 그린 크기(px). slotW 를 주면 폭이 칸의 90% 를 넘지 않게(fit < 1) */
/** 포인트 색 → 같은 계열의 가구 색(채도 상한 sMax, 밝기 l). 없으면 "" */
export function accentTone(hex: string | undefined, sMax: number, l: number): string;
/** 상자 가구의 색: 포인트 색이 있으면 그 계열(#rrggbb), 없으면 골판지 색(팔레트 이름) */
export function boxTones(accent: string | undefined): { wall: string; back: string; inside: string; side: string; flap: string; shade: string; tape: string };
/** 캣휠 바퀴 원(px): 바닥에서 가운데까지 dy(위가 음수)·테 바깥 반지름 r */
/** 상자 입구(px, 가운데·바닥 기준): 앞벽 끝 x0·x1, 테두리 높이 rim(위가 음수) — 안에 든 고양이를 테두리 아래에선 이 폭으로 자른다 */
export function boxOpening(S: number, slotW?: number): { x0: number; x1: number; rim: number };
export function wheelCircle(S: number, slotW?: number): { dy: number; r: number; rIn: number };
/** free 는 shape 로 잰다(없으면 0) */
/** 움직이는 자유 가구를 다시 그릴 칸(css px): 그린 칸 + 흔들림·그림자 몫 + 움직이는 빛무리가 닿는 데까지 */
export function furnitureDirty(box: { x: number; y: number; w: number; h: number }, x: number, bottom: number, u: number, shape: unknown): { x: number; y: number; w: number; h: number };
export function furnitureBox(kind: FurnitureDrawKind, S: number, slotW?: number, shape?: unknown): { u: number; w: number; h: number; fit: number };
/** 올라앉는 면(px, 가운데 x·바닥 y 기준). list = 가구 항목이 준 면 목록(고양이 키 단위) — 있으면 종류 표 대신 */
export function furnitureSurfaces(kind: FurnitureDrawKind, S: number, slotW?: number, list?: FurnitureSurface[], shape?: unknown): FurnitureSurface[];
/** 자유 가구 perch 면(py, FREE_U 칸·위가 음수)에 앉은 고양이(키 0.8)가 무대 위로 안 나가나. u = 그 가구 한 칸 px */
export function perchFits(py: number, u: number, S: number, floorY: number): boolean;
/** 자유 가구의 올라앉는 면(perch 쓰임새, 고양이 키 단위). 물건도 얹는다. 이 무대에서 못 쓰는 면은 off(번호는 그대로) */
export function freeSurfaces(uses: readonly { u: string; y?: number; x0?: number; x1?: number; soft?: boolean }[] | undefined, S: number, slotW: number, shape: unknown, floorY: number): FurnitureSurface[];
export function drawFurniture(
  g: CanvasRenderingContext2D,
  kind: FurnitureDrawKind,
  x: number,
  bottom: number,
  S: number,
  /** shape·front = 자유 가구만(모양, 앞 겹에 다시 그릴 도형 번호). t = 자유 가구의 움직임 시각(motionNow) — 없으면 멈춘 그림 */
  o?: { on?: boolean; accent?: string; spin?: number; layer?: "back" | "front" | "all"; slotW?: number; shadow?: string | null; shape?: unknown; front?: number[]; t?: number | null; /** 앞 겹을 고양이 위에 또 그리는 정도(0~1): 비치는 앞 겹 도형은 뒤 겹에서 그만큼 뺀다 */ inV?: number },
): void;
