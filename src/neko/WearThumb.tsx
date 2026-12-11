import { useEffect, useRef, useState } from "react";
import { drawShape, edgeBlur, onShapeImage, shapeBounds, type GiftShape } from "./engine/gift-shape";
import { WEAR_BODY_OUTLINE, WEAR_FRAME, type WearSlot } from "./engine/wear-frame";

/**
 * 입을 것의 미리보기 그림(선물함·옷장). 무대·엔진과 같은 그리기 함수(drawShape)라 그림체가 같다.
 * 머리·목·꼬리 것은 선물처럼 모양을 칸 가운데에 맞춰 그린다. 몸에 입는 것은 몸통 모양으로 오려 낸다 — 엔진이 입힐 때 몸통 실루엣으로
 * 자르기 때문에, 도형 그대로(실루엣 밖까지 넉넉히 칠한 네모)가 아니라 입었을 때의 모양으로 보여야 한다
 */
export function drawWearThumb(ctx: CanvasRenderingContext2D, slot: WearSlot, shape: GiftShape, size: number) {
  if (slot !== "body") {
    const b = shapeBounds(shape), u = (size * 0.78) / Math.max(b.w, b.h);
    drawShape(ctx, shape, size / 2 - ((b.x0 + b.x1) / 2) * u, size / 2 + (b.h * u) / 2, u, edgeBlur(ctx, Math.max(b.w, b.h) * u));
    return;
  }
  // 몸통 외곽(로컬)을 칸에 맞춘다: 가로 -46~50(칸 -16~16)이 그림 폭의 88%, 세로 가운데(로컬 0)가 그림 가운데
  const f = WEAR_FRAME.body, k = (size * 0.88) / (32 * f.u), u = f.u * k; // k = 로컬 1 의 px, u = 칸 하나의 px
  const X = (lx: number) => size / 2 + (lx - f.ox) * k, Y = (ly: number) => size / 2 + ly * k;
  const { start, segs } = WEAR_BODY_OUTLINE;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(X(start[0]), Y(start[1]));
  for (const [a, b, d] of segs) ctx.bezierCurveTo(X(a[0]), Y(a[1]), X(b[0]), Y(b[1]), X(d[0]), Y(d[1]));
  ctx.closePath();
  ctx.clip();
  drawShape(ctx, shape, X(f.ox), Y(f.oy), u, 0); // 칸 (0, 0) = 로컬 (ox, oy)
  ctx.restore();
}

/** 입을 것 그림 한 칸 */
export function WearThumb({ slot, shape, size = 56 }: { slot: WearSlot; shape: GiftShape; size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const [loaded, setLoaded] = useState(0);
  useEffect(() => (shape.img ? onShapeImage(() => setLoaded((n) => n + 1)) : undefined), [shape.img]);
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);
    drawWearThumb(ctx, slot, shape, size);
  }, [slot, shape, size, dpr, loaded]);
  return <canvas ref={ref} width={size * dpr} height={size * dpr} style={{ width: size, height: size }} aria-hidden />;
}
