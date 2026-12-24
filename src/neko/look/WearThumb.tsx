import { useEffect, useRef, useState } from "react";
import { drawShape, edgeBlur, onShapeImage, shapeBounds, type GiftShape } from "../engine/gift-shape";
import { GARMENT_SLOTS, WEAR_BODY_OUTLINE, type WearSlot } from "../engine/wear-frame";
import { GARMENT_BOX, GARMENT_HIPS, composeGarment, cutOf } from "../engine/wear-cut";

/** 미리보기의 다리 길이(몸통 로컬)와 굵기 — 서 있는 고양이의 어림 */
const LEG_LEN = 30, LEG_W = 12;
const isGarment = (slot: WearSlot) => (GARMENT_SLOTS as readonly string[]).includes(slot);

/**
 * 입을 것의 미리보기 그림(선물함·옷장). 무대·엔진과 같은 그리기 함수라 그림체가 같다.
 * 소품(머리·목·꼬리)은 선물처럼 모양을 칸 가운데에 맞춰 그린다. 옷(윗옷·아랫옷)은 옅은 고양이 몸(몸통과 네 다리) 위에 입혀 그린다 —
 * 엔진과 같은 그림(wear-cut composeGarment: 본대로 자른 옷감·단·소매·늘어지는 자락)이라 입었을 때의 모양과 본이 그대로 보인다
 */
export function drawWearThumb(ctx: CanvasRenderingContext2D, slot: WearSlot, shape: GiftShape, size: number, cut?: unknown) {
  if (!isGarment(slot)) {
    const b = shapeBounds(shape), u = (size * 0.78) / Math.max(b.w, b.h);
    drawShape(ctx, shape, size / 2 - ((b.x0 + b.x1) / 2) * u, size / 2 + (b.h * u) / 2, u, edgeBlur(ctx, Math.max(b.w, b.h) * u));
    return;
  }
  const box = GARMENT_BOX, k = (size * 0.96) / box.w; // 로컬 1 의 px(옷 그림 상자가 칸 폭의 96%)
  const m = ctx.getTransform ? ctx.getTransform() : null, dpr = m ? Math.hypot(m.a, m.b) || 1 : 1;
  const G = composeGarment(shape, cutOf(cut, slot), k * dpr, (w, h) => { const cv = document.createElement("canvas"); cv.width = w; cv.height = h; return cv; });
  ctx.save();
  ctx.translate(size / 2 - (box.x0 + box.w / 2) * k, size / 2 - (box.y0 + box.h / 2 - 4) * k);
  ctx.scale(k, k);
  const outline = () => {
    const { start, segs } = WEAR_BODY_OUTLINE;
    ctx.beginPath(); ctx.moveTo(start[0], start[1]);
    for (const [a, b, d] of segs) ctx.bezierCurveTo(a[0], a[1], b[0], b[1], d[0], d[1]);
    ctx.closePath();
  };
  /** 다리 한 줄(뿌리에서 아래로 len 만큼) */
  const leg = (i: number, len: number, col: string) => {
    const [x, y] = GARMENT_HIPS[i];
    ctx.strokeStyle = col; ctx.lineWidth = LEG_W; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + len); ctx.stroke();
  };
  const body = "rgba(128, 122, 134, 0.26)";
  const legs = (far: boolean) => {
    for (const i of far ? [0, 1] : [2, 3]) {
      leg(i, LEG_LEN, body);
      const sl = G?.legs[i];
      if (sl) { leg(i, LEG_LEN * sl.reach, sl.cuff); leg(i, Math.max(0, LEG_LEN * sl.reach - 3), sl.col); }
    }
  };
  legs(true);
  outline(); ctx.fillStyle = body; ctx.fill();
  if (G) { ctx.save(); outline(); ctx.clip(); ctx.drawImage(G.on, box.x0, box.y0, box.w, box.h); ctx.restore(); }
  legs(false);
  if (G?.over) ctx.drawImage(G.over, box.x0, box.y0, box.w, box.h);
  ctx.restore();
}

/** 입을 것 그림 한 칸. cut = 옷의 본(옷 자리만) */
export function WearThumb({ slot, shape, cut, size = 56 }: { slot: WearSlot; shape: GiftShape; cut?: unknown; size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const [loaded, setLoaded] = useState(0);
  useEffect(() => (shape.img ? onShapeImage(() => setLoaded((n) => n + 1)) : undefined), [shape.img]);
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);
    drawWearThumb(ctx, slot, shape, size, cut);
  }, [slot, shape, cut, size, dpr, loaded]);
  return <canvas ref={ref} width={size * dpr} height={size * dpr} style={{ width: size, height: size }} aria-hidden />;
}
