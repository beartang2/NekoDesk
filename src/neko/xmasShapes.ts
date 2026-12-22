import { shapeBounds, validateShape, type GiftShape } from "./engine/gift-shape";

/**
 * 크리스마스 꾸미기 그림(사용자 결정 2026-12-17): 산타 모자·작은 트리·선물 상자. 선물과 같은 도형 데이터라 방·거실·마당·빈 방 그림이
 * 다 그린다. 색 "accent" = 고른 포인트 색(gift-shape setShapeAccent), 그 밖은 자연색(잎 초록·나무 갈색·흰 털·눈)만.
 * 움직임(mv — gift-shape: 흔들기 swing·돌기 spin·통통 bob)은 도형 데이터라 방·거실·마당 선물 창이 다 같은 박자로 그리고, 움직임 줄이기면 멈춘다.
 * 폰은 가볍게 still() 로 움직임을 뺀다(호스트)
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


/** 도형 하나에 움직임을 붙인다(같은 축을 적은 도형은 같이 움직인다 — 축이 없으면 돌기는 가운데, 흔들기는 맨 위 가운데) */
const mv = (p: object, kind: "swing" | "spin" | "bob", ax?: number, ay?: number) => ({ ...p, mv: kind, ...(ax != null ? { ax, ay } : {}) });
const prune = (p: Record<string, unknown>) => { const { mv: _m, ax: _x, ay: _y, ...rest } = p; return rest; };
/** 움직임을 뺀 같은 그림(폰·가벼운 곳) */
export const still = (s: GiftShape): GiftShape => ({ ...s, parts: s.parts.map((p) => prune(p as unknown as Record<string, unknown>)) as unknown as Parts });
/** 앞의 n 개 도형만(장식을 하나씩 다는 연출 — 도형 차례가 그리는 차례) */
export const upTo = (s: GiftShape, n: number): GiftShape => ({ ...s, parts: s.parts.slice(0, n) });

/**
 * 산타 모자: 끝이 옆으로 축 처지고 방울이 달랑(머리 칸). 천은 포인트 색이 아니라 늘 빨강("santa") — 새 소품은 포인트 색을 따른다는 규칙의 예외로
 * 사용자가 정했다(2026-12-22: "산타 코스튬은 빨강으로"). accent 로 되돌리지 말 것. 트리·상자는 포인트 색 그대로
 */
export const HAT = shape([
  poly([[-11, -4], [11, -4], [9, -11], [11.5, -13], [12.5, -9], [15, -12], [13, -18], [7, -21.5], [0, -21], [-5, -16]], "santa", 1.8),
  line([[6, -19], [11, -16], [12.5, -12]], 0.9, "santa.dark"),
  oval(-3.6, -12, 1.3, 4.6, "santa.light", 0.55),
  box(0, -3.4, 25, 5.4, 2.7, "white"),
  circle(12.4, -7.6, 3.2, "white"),
]);

/** 트리의 몸(화분·줄기·세 단·눈) — 장식을 달기 전 */
const TREE_BODY = [
  box(0, -3, 12, 6, 1.4, "accent"),
  box(0, -6.2, 14, 2.4, 1.2, "accent.light"),
  box(0, -8, 3, 3, 0.6, "brown"),
  poly([[-13, -8], [13, -8], [0, -19]], "green.dark", 2),
  poly([[-11, -13.5], [11, -13.5], [0, -24]], "green", 1.8),
  poly([[-8.5, -19], [8.5, -19], [0, -28]], "green.light", 1.5),
  oval(-8, -9.6, 2.4, 1, "white", -0.15), oval(6, -15, 2.2, 0.9, "white", 0.15), oval(-3.2, -21, 1.8, 0.8, "white", -0.2),
];
/** 매달린 장식 하나: 끈과 방울이 한 축(끈 위쪽)에 매달려 같이 살랑 */
const hung = (x: number, y: number, r: number, c: string) => {
  const top = y - r - 1.8;
  return [mv(line([[x, top], [x, y - r + 0.3]], 0.5, "accent.dark"), "swing", x, top), mv(circle(x, y, r, c), "swing", x, top)];
};
/** 장식(차례대로 단다): 방울 일곱 */
export const TREE_ORNAMENTS = [
  hung(-7, -10.8, 1.5, "accent"), hung(6, -10.6, 1.5, "accent.light"), hung(0.8, -13.6, 1.3, "white"), hung(-4, -17.2, 1.3, "accent.dark"),
  hung(4.4, -17.6, 1.3, "accent"), hung(-1.4, -20.4, 1.2, "white"), hung(1.2, -23.6, 1.2, "accent.light"),
];
/** 꼭대기 별과 반짝이(돈다) */
const TREE_TOP = [
  mv(star(0, -28.6, 3.4, "accent.light"), "spin"),
  { ...mv(star(-10, -24, 1.7, "white"), "spin"), a: 0.85 }, { ...mv(star(10.5, -18, 1.5, "white"), "spin"), a: 0.85 },
];
/** 작은 트리: 화분에 선 삼단 전나무 — 끝에 별(반짝), 장식 방울(살랑) */
/** 칸 맞춤(gift-shape fit): 장식·별이 달리는 단계마다 칸 높이가 달라 크기가 변하던 것(별이 켜질 때 몸이 줄었다)을 막는다 — 맨 위가 가장 높은 완성 모습에 모든 단계를 맞춘다 */
const topOf = (s: GiftShape) => shapeBounds(validateShape(s)).top as number;
const TREE_FULL = shape([...TREE_BODY, ...TREE_ORNAMENTS.flat(), ...TREE_TOP]);
const TREE_FIT = topOf(TREE_FULL);
export const TREE: GiftShape = { ...TREE_FULL, fit: TREE_FIT };
/** 장식을 k 개까지 단 모습(k = 0 이면 맨 트리, 장식 수 + 1 이면 별까지 — 완성) */
export const treeUpTo = (k: number): GiftShape => {
  const n = TREE_ORNAMENTS.length;
  if (k > n) return TREE;
  const base = upTo(TREE, TREE_BODY.length + 2 * Math.max(0, k));
  if (k < 1) return base;
  // 방금 단 장식 곁에 반짝이 하나(달리는 순간의 빛 — 갑자기 생긴 것처럼 보이지 않게)
  const last = TREE_ORNAMENTS[k - 1][1] as unknown as { x: number; y: number };
  return { ...base, parts: [...base.parts, { ...mv(star(last.x + 2.2, last.y - 2.6, 1.7, "white"), "spin"), a: 0.9 }] as unknown as Parts };
};

/** 선물 상자: 포인트 색 상자에 흰 리본(리본이 들썩), 가끔 반짝 */
const BOX_BODY = [box(0, -9, 22, 18, 2, "accent")];
const BOW = [oval(-4.6, -24, 4.8, 2.7, "white", -0.45), oval(4.6, -24, 4.8, 2.7, "white", 0.45), oval(-4.6, -24, 2.2, 1.1, "accent.light", -0.45), oval(4.6, -24, 2.2, 1.1, "accent.light", 0.45), circle(0, -22.6, 2, "white")];
const BOX0 = shape([
  ...BOX_BODY,
  box(0, -18.8, 25, 5.4, 1.6, "accent.light"),
  box(0, -9, 4.4, 18, 0.4, "white"),
  box(0, -18.8, 4.4, 5.4, 0.4, "white"),
  ...BOW.map((p) => mv(p, "bob")),
  { ...mv(star(10, -27, 2, "white"), "spin"), a: 0.9 },
]);

/** 누른 순간: 리본이 풀려 늘어지고 매듭이 벌어진다 */
const BOX_UNTIE0 = shape([
  ...BOX_BODY,
  box(0, -18.8, 25, 5.4, 1.6, "accent.light"),
  box(0, -9, 4.4, 18, 0.4, "white"),
  box(0, -18.8, 4.4, 5.4, 0.4, "white"),
  oval(-8.4, -22.4, 4.8, 2.2, "white", -0.95), oval(8.4, -22.4, 4.8, 2.2, "white", 0.95),
  poly([[-2, -21], [-5, -12], [-3.2, -11]], "white", 0.6), poly([[2, -21], [5, -13], [3.2, -12]], "white", 0.6),
  star(-9, -27, 2.2, "accent.light"), star(9, -28, 1.8, "white"),
]);

/** 뚜껑이 튕겨 솟는 순간: 뚜껑이 똑바로 떠 있고 리본 끈이 풀려 늘어진다 */
const BOX_POP0 = shape([
  ...BOX_BODY,
  box(0, -17.6, 20, 3, 1, "accent.dark"),
  box(0, -9, 4.4, 14, 0.4, "white"),
  { t: "rrect", x: 0, y: -27, w: 25, h: 5.4, rad: 1.6, rot: 0.08, c: "accent.light" },
  { t: "rrect", x: 0, y: -27, w: 4.4, h: 5.4, rad: 0.4, rot: 0.08, c: "white" },
  oval(-8, -31.5, 4.2, 2, "white", -0.7), oval(8, -31.5, 4.2, 2, "white", 0.7),
  poly([[-2, -24.5], [-4, -17], [-2.4, -16.5]], "white", 0.6), poly([[2, -24.5], [4, -17], [2.4, -16.5]], "white", 0.6),
  star(-9, -25, 2, "white"), star(9, -24, 2, "accent.light"),
]);

/** 열리는 중(선물을 고르는 동안): 뚜껑이 비스듬히 튕겨 열리고 별이 반짝이며 나온다 */
const BOX_OPEN0 = shape([
  ...BOX_BODY,
  box(0, -17.6, 20, 3, 1, "accent.dark"),
  box(0, -9, 4.4, 14, 0.4, "white"),
  { t: "rrect", x: 8, y: -22, w: 25, h: 5.4, rad: 1.6, rot: 0.7, c: "accent.light" },
  { t: "rrect", x: 8, y: -22, w: 4.4, h: 5.4, rad: 0.4, rot: 0.7, c: "white" },
  mv(star(-2, -25.5, 3, "white"), "bob"), mv(star(-9, -27, 2.2, "accent.light"), "spin"), mv(star(4, -30.5, 2.2, "accent.light"), "bob"), mv(star(-5, -31, 1.5, "white"), "spin"),
]);
/** 상자도 같게(뚜껑이 솟고 비스듬히 열릴 때 몸이 줄지 않게): 네 단계 가운데 가장 높은 칸에 맞추고, 닫힌 상자는 예전 크기 그대로(BOX_K 배율을 호스트가 준다) */
const BOX_FIT = Math.min(topOf(BOX0), topOf(BOX_UNTIE0), topOf(BOX_POP0), topOf(BOX_OPEN0));
const fitBox = (s: GiftShape): GiftShape => ({ ...s, fit: BOX_FIT });
export const BOX = fitBox(BOX0), BOX_UNTIE = fitBox(BOX_UNTIE0), BOX_POP = fitBox(BOX_POP0), BOX_OPEN = fitBox(BOX_OPEN0);
export const BOX_K = BOX_FIT / topOf(BOX0);
