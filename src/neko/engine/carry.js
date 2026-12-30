/**
 * 끄는 물건이 모니터를 넘어가는 규칙(사용자 2026-12-30: 네코 옮기듯이 바로 보이게 — 전에는 한 모니터 안에서만 따라오다 놓아야 순간이동했다).
 * 선물 창과 고양이 창(엔진)이 같이 쓴다. 모니터는 [x, y, w, h, 바닥 y] — 끄는 창 왼쪽 위 기준이라 제 모니터는 [0, 0, …]이다
 */
import { clampDrag } from "./decor-draw.js";

/** 커서가 올라간 다른 모니터의 번호. 제 모니터 위거나 어디에도 없으면 -1 */
export const otherAt = (rects, px, py) => rects.findIndex(([x, y, w, h]) => (x !== 0 || y !== 0) && px >= x && py >= y && px < x + w && py < y + h);
/** 물건(가운데 x, 바닥 y)을 커서가 있는 모니터(on, 없으면 제 모니터 g) 안으로 묶는다 */
export function carryTo(on, g, h, x, bottom) {
  if (!on) return clampDrag(h, g, x, bottom);
  const [ox, oy, w, , ground] = on, [cx, cb] = clampDrag(h, { ...g, W: w, floorY: ground - oy }, x - ox, bottom - oy);
  return [cx + ox, cb + oy];
}
/** 크기 w×h 인 물건이 그 모니터에 조금이라도 보이나(들면 조금 커지고 그림자가 있어 여유를 둔다) */
export const reaches = ([x, y, w, h], cx, bottom, iw, ih) => cx + iw * 0.6 > x && cx - iw * 0.6 < x + w && bottom + ih * 0.2 > y && bottom - ih * 1.2 < y + h;
/** 모니터를 건너는 순간 자리가 튄 만큼(slip)을 짧게 미끄러져 없앤다. 아직 남았으면 true */
export function slipStep(slip, dt) {
  const k = Math.exp(-dt * 20); slip[0] *= k; slip[1] *= k;
  if (Math.hypot(slip[0], slip[1]) > 0.5) return true;
  slip[0] = slip[1] = 0; return false;
}
