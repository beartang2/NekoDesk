// @ts-nocheck
/**
 * 입을 것(옷·소품)의 자리와 좌표계(docs/neko-wear-look.md). 엔진(neko-engine.js)과 앱(neko/wearSlots.ts)이 같이 쓴다.
 *
 * 자리는 넷, 자리마다 하나: 머리 위(head) · 목(neck) · 몸(body) · 꼬리(tail). 엔진이 부위마다 따로 그리는 덩이(머리·몸통·꼬리)와
 * 그 사이(목)라, 자리마다 붙는 기준이 하나씩이고 서로 겹치지 않는다.
 *
 * 입을 것의 모양은 선물과 같은 도형(gift-shape: 가로 -16~16, 세로 -32~0 칸, 위가 음수)이다. 자리마다 그 칸이 고양이 몸의 어디에
 * 얼마만 한 크기로 놓이는지를 여기서 정한다 — 칸 (0, 0)이 놓이는 곳(ox, oy)과 칸 하나의 크기(u), 단위는 그 부위의 로컬 좌표
 * (오른쪽을 보는 고양이 기준, 엔진의 H2W·L2W 가 받는 값). 칸 전체(32×32)가 그 자리의 크기 한도다(도형 검사가 칸 밖을 잘라 낸다).
 *
 * - head: 머리 로컬. 칸 바닥이 머리 꼭대기(y -27)보다 조금 아래(y -21)라, 바닥 가까이에 그린 것이 머리 위에 얹힌다.
 * - neck: 몸통 로컬. 턱 아래 가슴 앞. 칸 위쪽은 머리에 가려진다.
 * - body: 몸통 로컬. 칸 가로가 몸통 길이(엉덩이 -46 ~ 가슴 50)와 같다. 몸통 실루엣으로 잘라 그린다.
 * - tail: 꼬리 길 위 한 점(뿌리에서 보이는 길이의 WEAR_TAIL_AT)이 칸 가운데, 칸의 위(-y)가 꼬리 끝 쪽.
 */
export const WEAR_SLOTS = ["head", "neck", "body", "tail"];
export const WEAR_FRAME = {
  head: { u: 1.5, ox: 0, oy: -21 },
  neck: { u: 0.9, ox: 38, oy: 14.4 },
  body: { u: 3, ox: 2, oy: 48 },
  tail: { u: 1, ox: 0, oy: 16 },
};
/** 꼬리에 다는 자리: 뿌리(0)~끝(1) 사이, 보이는 꼬리 길이의 이만큼 */
export const WEAR_TAIL_AT = 0.62;
/** 그 자리의 칸 전체가 차지하는 로컬 상자(왼쪽 위 x0·y0, 크기 w·h) */
export function wearBox(slot) {
  const f = WEAR_FRAME[slot];
  return { x0: f.ox - 16 * f.u, y0: f.oy - 32 * f.u, w: 32 * f.u, h: 32 * f.u };
}
