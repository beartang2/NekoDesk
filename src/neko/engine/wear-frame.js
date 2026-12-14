// @ts-nocheck
/**
 * 입을 것(옷·소품)의 자리와 좌표계(docs/neko-wear-look.md). 엔진(neko-engine.js)과 앱(neko/wearSlots.ts)이 같이 쓴다.
 *
 * 자리는 다섯, 자리마다 하나: 머리 위(head) · 목(neck) · 윗옷(top) · 아랫옷(bottom) · 꼬리(tail). 엔진이 부위마다 따로 그리는
 * 덩이(머리·몸통·꼬리)와 그 사이(목)를 따라간다. 몸통에는 옷 자리가 둘이다(사용자 결정 2026-12-11: 자켓과 바지를 같이 입게) —
 * 둘 다 몸통 좌표를 쓰고, 어디를 덮는지는 옷 본이 정한다(wear-cut.js). 전신 옷·치마 달린 옷은 두 자리를 다 차지한다.
 *
 * 입을 것의 모양은 선물과 같은 도형(gift-shape: 가로 -16~16, 세로 -32~0 칸, 위가 음수)이다. 자리마다 그 칸이 고양이 몸의 어디에
 * 얼마만 한 크기로 놓이는지를 여기서 정한다 — 칸 (0, 0)이 놓이는 곳(ox, oy)과 칸 하나의 크기(u), 단위는 그 부위의 로컬 좌표
 * (오른쪽을 보는 고양이 기준, 엔진의 H2W·L2W 가 받는 값). 칸 전체(32×32)가 그 자리의 크기 한도다(도형 검사가 칸 밖을 잘라 낸다).
 *
 * - head: 머리 로컬. 칸 바닥이 머리 꼭대기(y -27)보다 조금 아래(y -21)라, 바닥 가까이에 그린 것이 머리 위에 얹힌다.
 * - neck: 머리 로컬. 턱 바로 아래(턱 끝 y 27 — 칸 가운데의 y -24 가 그 선). 칸을 목둘레 호로 휘어 입힌다(WEAR_NECK_ARC).
 *   머리(턱 밑)를 따라간다(사용자 2026-12-11: 몸통에 두면 앉거나 엎드릴 때 턱에 매달린 것처럼 보였다): 어느 자세에서도 턱 밑에 있고,
 *   머리보다 먼저 칠해 위쪽은 턱에 가려진다. 턱을 바닥에 대면(눕기) 바닥에서 잘린다.
 * - top · bottom: 몸통 로컬(둘이 같다). 칸 가로가 몸통 길이(엉덩이 -46 ~ 가슴 50)와 같다. 칸에 그린 것은 옷감이고, 옷의 모양은 본이 정한다.
 * - tail: 꼬리 길 위 한 점(뿌리에서 보이는 길이의 WEAR_TAIL_AT)이 칸 가운데, 칸의 위(-y)가 꼬리 끝 쪽.
 */
export const WEAR_SLOTS = ["head", "neck", "top", "bottom", "tail"];
const BODY_FRAME = { u: 3, ox: 2, oy: 48 };
export const WEAR_FRAME = {
  head: { u: 1.5, ox: 0, oy: -21 },
  neck: { u: 0.9, ox: 2, oy: 48.6 },
  top: BODY_FRAME,
  bottom: BODY_FRAME,
  tail: { u: 1, ox: 0, oy: 16 },
};
/**
 * 목 칸은 털 길이를 따른다(사용자 결정 2026-12-11 — 장모는 턱 밑 털 다발이 덮어 목에 건 것이 거의 안 보였다. 털에 가려지는 것은
 * 그대로 두되 어떤 모양인지는 보이게: 털 위에 덧그리지 않고 조금 키우고 내린다).
 * 털이 길수록 칸이 크고 낮다 — 머리 둘레 털이 덮는 만큼 내려서 칸 위쪽만 털 끝에 가려진다.
 * 단모는 WEAR_FRAME.neck 그대로. 칸 안의 좌표(모델이 그리는 칸)는 털 길이와 상관없이 같다
 */
export const WEAR_NECK_FUR = {
  short: WEAR_FRAME.neck,
  medium: { u: 1.05, ox: 2, oy: 57 },
  long: { u: 1.25, ox: 2, oy: 69 },
};
/**
 * 목 것은 목둘레를 따라 둥글게 휘어 입힌다(엔진 bendNeck — 사용자 2026-12-11: 목을 감은 것처럼 보이게 호에 맞게 그린다).
 * 칸의 세로줄마다 반지름 WEAR_NECK_ARC(칸 단위)인 원의 호만큼 위로 올린다: 가운데(x 0)는 0, 칸 끝(x ±16)에서 10칸쯤.
 * 좌우 끝까지 닿게 그린 띠는 양 끝이 말려 올라가 머리 밑에 가려진다 — 목을 두른 것으로 보인다
 */
export const WEAR_NECK_ARC = 18;
/** 칸 세로줄 gx(-16~16)를 위로 올리는 높이(칸 단위) */
export function neckLift(gx) {
  const x = Math.min(Math.abs(gx), 16);
  return WEAR_NECK_ARC - Math.sqrt(WEAR_NECK_ARC * WEAR_NECK_ARC - x * x);
}
/** 그 자리의 칸 좌표. 목만 털 길이(fur: short·medium·long)를 본다 — 없거나 모르면 단모 */
export function wearFrame(slot, fur) {
  return (slot === "neck" && Object.hasOwn(WEAR_NECK_FUR, fur) && WEAR_NECK_FUR[fur]) || WEAR_FRAME[slot];
}
/** 몸통에 입는 옷 자리(옷 본을 쓰는 자리) */
export const GARMENT_SLOTS = ["top", "bottom"];
/** 꼬리에 다는 자리: 뿌리(0)~끝(1) 사이, 보이는 꼬리 길이의 이만큼 */
export const WEAR_TAIL_AT = 0.62;
/**
 * 몸통 외곽(몸통 로컬, 오른쪽을 보는 기준): 시작점과 3차 베지어 조각들. 엔진의 BODY_PTS 와 같은 숫자다(시험이 엔진 소스와 견준다).
 * 옷의 미리보기 그림을 이 몸통 위에 입혀 그린다 — 입었을 때처럼 보이게(neko/WearThumb)
 */
export const WEAR_BODY_OUTLINE = {
  start: [-45, 2],
  segs: [
    [[-46, -18], [-33, -29], [-14, -29]],
    [[4, -29], [22, -31], [36, -25]],
    [[47, -20], [50, -2], [44, 14]],
    [[38, 28], [22, 31], [2, 31]],
    [[-18, 31], [-36, 30], [-42, 20]],
    [[-45, 15], [-45, 8], [-45, 2]],
  ],
};
/** 그 자리의 칸 전체가 차지하는 로컬 상자(왼쪽 위 x0·y0, 크기 w·h) */
export function wearBox(slot, fur) {
  const f = wearFrame(slot, fur);
  return { x0: f.ox - 16 * f.u, y0: f.oy - 32 * f.u, w: 32 * f.u, h: 32 * f.u };
}
/** 그 자리에 미리 구워 두는 그림의 로컬 상자. 칸 상자와 같고, 목만 호로 휜 그림을 담게 위로 길다(칸 끝이 올라가는 만큼) */
export function wearTexBox(slot, fur) {
  const b = wearBox(slot, fur);
  if (slot !== "neck") return b;
  const up = neckLift(16) * wearFrame(slot, fur).u;
  return { x0: b.x0, y0: b.y0 - up, w: b.w, h: b.h + up };
}
