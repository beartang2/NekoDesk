import type { GiftShape } from "./engine/gift-shape";

/**
 * 크리스마스 꾸미기 그림(사용자 결정 2026-12-17): 산타 모자·작은 트리·선물 상자. 선물과 같은 도형 데이터라 방·거실·마당·빈 방 그림이
 * 다 그린다. 색 "accent" = 고른 포인트 색(gift-shape setShapeAccent), 그 밖은 자연색(잎 초록·나무 갈색·흰 털·눈)만.
 */
type Parts = GiftShape["parts"];
const shape = (parts: unknown[]): GiftShape => ({ v: 1, parts: parts as Parts });
const poly = (pts: number[][], c: string, round = 0) => ({ t: "poly", pts, round, c });
const circle = (x: number, y: number, r: number, c: string) => ({ t: "circle", x, y, r, c });
const oval = (x: number, y: number, rx: number, ry: number, c: string, rot = 0) => ({ t: "ellipse", x, y, rx, ry, rot, c });
const box = (x: number, y: number, w: number, h: number, rad: number, c: string) => ({ t: "rrect", x, y, w, h, rad, rot: 0, c });
const line = (pts: number[][], w: number, c: string) => ({ t: "line", pts, w, c });
const star = (x: number, y: number, r: number, c: string) =>
  poly(Array.from({ length: 10 }, (_, i) => { const a = -Math.PI / 2 + (i * Math.PI) / 5, k = i % 2 ? r * 0.5 : r; return [x + Math.cos(a) * k, y + Math.sin(a) * k]; }), c, 0.3);

/** 산타 모자: 끝이 옆으로 축 처지고 방울이 달랑(머리 칸) */
export const HAT = shape([
  poly([[-11, -4], [11, -4], [9, -11], [11.5, -13], [12.5, -9], [15, -12], [13, -18], [7, -21.5], [0, -21], [-5, -16]], "accent", 1.8),
  line([[6, -19], [11, -16], [12.5, -12]], 0.9, "accent.dark"),
  oval(-3.6, -12, 1.3, 4.6, "accent.light", 0.55),
  box(0, -3.4, 25, 5.4, 2.7, "white"),
  circle(12.4, -7.6, 3.2, "white"),
]);

/** 작은 트리: 화분에 선 삼단 전나무 — 끝에 별, 장식 방울 */
export const TREE = shape([
  box(0, -3, 12, 6, 1.4, "accent"),
  box(0, -6.2, 14, 2.4, 1.2, "accent.light"),
  box(0, -8, 3, 3, 0.6, "brown"),
  poly([[-13, -8], [13, -8], [0, -19]], "green.dark", 2),
  poly([[-11, -13.5], [11, -13.5], [0, -24]], "green", 1.8),
  poly([[-8.5, -19], [8.5, -19], [0, -28]], "green.light", 1.5),
  oval(-8, -9.6, 2.4, 1, "white", -0.15), oval(6, -15, 2.2, 0.9, "white", 0.15), oval(-3.2, -21, 1.8, 0.8, "white", -0.2),
  circle(-6, -11, 1.5, "accent"), circle(5.5, -10.5, 1.5, "accent.light"), circle(0.5, -15.5, 1.4, "white"), circle(-3.5, -17.5, 1.3, "accent"),
  circle(4, -18.5, 1.3, "accent.dark"), circle(-0.5, -23, 1.2, "accent.light"),
  star(0, -28.6, 3.4, "accent.light"),
]);

/** 선물 상자: 포인트 색 상자에 흰 리본 */
const BOX_BODY = [box(0, -9, 22, 18, 2, "accent")];
export const BOX = shape([
  ...BOX_BODY,
  box(0, -18.8, 25, 5.4, 1.6, "accent.light"),
  box(0, -9, 4.4, 18, 0.4, "white"),
  box(0, -18.8, 4.4, 5.4, 0.4, "white"),
  oval(-4.6, -24, 4.8, 2.7, "white", -0.45), oval(4.6, -24, 4.8, 2.7, "white", 0.45),
  oval(-4.6, -24, 2.2, 1.1, "accent.light", -0.45), oval(4.6, -24, 2.2, 1.1, "accent.light", 0.45),
  circle(0, -22.6, 2, "white"),
]);

/** 열리는 중(선물을 고르는 동안): 뚜껑이 비스듬히 열리고 별이 반짝이며 나온다 */
export const BOX_OPEN = shape([
  ...BOX_BODY,
  box(0, -17.6, 20, 3, 1, "accent.dark"),
  box(0, -9, 4.4, 14, 0.4, "white"),
  { t: "rrect", x: 8, y: -22, w: 25, h: 5.4, rad: 1.6, rot: 0.7, c: "accent.light" },
  { t: "rrect", x: 8, y: -22, w: 4.4, h: 5.4, rad: 0.4, rot: 0.7, c: "white" },
  star(-2, -25.5, 3, "white"), star(-9, -27, 2.2, "accent.light"), star(4, -30.5, 2.2, "accent.light"), star(-5, -31, 1.5, "white"),
]);
