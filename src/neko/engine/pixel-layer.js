/**
 * 도트 렌더를 엔진 밖 층(창문·정지 가구·선물 정지 그림)도 같이 타게 하는 격자 계산과 층 하나의 도트 길. 엔진의 벽 층도 여기 식을 쓴다.
 *
 * 한 방(무대 상자 W×H css px)의 모든 층은 같은 칸 격자를 쓴다: 칸 수 = round(길이 / dot), 화면 한 칸 = 상자 / 칸 수(엔진 캔버스가
 * 상자에 늘어나 채우는 만큼). 상자를 꽉 채우는 층(가구·벽 선물·엔진)은 칸 수가 같아 저절로 맞고, 상자 안의 작은 층(창문)은
 * 캔버스를 칸 경계로 넓혀(cellRect) 같은 눈금에 얹는다 — 그림은 엔진과 같이 1/dot 배율로 그리고, 캔버스 안 자리만 칸 경계에서 옮긴다.
 * 꺼져 있으면(pixel null) 호스트는 이 모듈을 부르지 않는다 — 버퍼·리스너·프레임당 일 0.
 */
import { createDot } from "./pixel-render.js";

/** 한 변(css px)의 도트 칸 수 — 엔진 setBacking 의 Math.round(길이 * DPR), DPR = 1/dot 과 같은 식(층마다 어긋나지 않게) */
export const cellsOf = (len, dot) => Math.round(len * (1 / dot));

/** 무대 상자 → 칸 수와 화면 한 칸의 실제 크기(px, 가로·세로) */
export function stageGrid(W, H, dot) {
  const nx = cellsOf(W, dot), ny = cellsOf(H, dot);
  return { nx, ny, px: nx ? W / nx : dot, py: ny ? H / ny : dot };
}

/**
 * 상자 안의 직사각형(무대 css px) 하나를 덮는 캔버스: 칸 경계에 맞춰 넓힌 자리(left·top·width·height, css px)와 칸 수(cw·ch),
 * 그리기 이동량(tx·ty, 칸 단위 — 사각형 왼쪽 위가 캔버스 안에서 놓이는 자리). 그릴 땐 scale(ss/dot) 뒤 translate 대신
 * setTransform(ss/dot, 0, 0, ss/dot, tx * ss, ty * ss) 로 사각형의 (0,0) 을 놓는다
 */
export function cellRect(grid, dot, x, y, w, h) {
  const e = 1e-6, cx0 = Math.floor(x / grid.px + e), cy0 = Math.floor(y / grid.py + e), cx1 = Math.ceil((x + w) / grid.px - e), cy1 = Math.ceil((y + h) / grid.py - e);
  return { left: cx0 * grid.px, top: cy0 * grid.py, width: (cx1 - cx0) * grid.px, height: (cy1 - cy0) * grid.py, cw: cx1 - cx0, ch: cy1 - cy0, tx: x / dot - cx0, ty: y / dot - cy0 };
}

/** setPixel 로 온 설정 → createDot.set 에 넘길 옵션 */
export const dotOpts = (p) => ({ outline: p.outline !== false, keep: !!p.keep, sharp: !!p.sharp }); // 윤곽선: 기본 켬(중간 한 가지), false 만 끔

/**
 * 층 하나(화면 캔버스 하나)의 도트 길을 가져온다. slot 은 호스트가 들고 있는 빈 상자({}) — 처음 쓸 때 만들고,
 * 설정 객체(p)가 바뀌면 set 을 다시 부른다. 반환값으로 size·begin·ctx·end 를 쓴다
 */
export function layerDot(slot, canvas, p, blit = false) {
  // blit: 화면 캔버스는 호스트가 기기 해상도로 정하고, 도트는 정수배로 얹으며 그 밑에 그림(dot.picture)을 매끈하게 둘 수 있다. 아니면 칸 수 캔버스를 CSS 로 키운다(pixelated)
  if (slot.cv !== canvas) { slot.dot = createDot(canvas, null, { layer: true, blit }); slot.cv = canvas; slot.p = null; canvas.style.imageRendering = blit ? "" : "pixelated"; }
  if (slot.p !== p) { slot.dot.set(dotOpts(p)); slot.p = p; }
  return slot.dot;
}

/** 꺼졌다: 도트 길을 놓고 캔버스를 원래대로(호스트가 크기·그림을 다시 정한다) */
export function dropLayerDot(slot) {
  if (slot.cv) slot.cv.style.imageRendering = "";
  slot.dot = slot.cv = slot.p = null;
}
