import { dice, flight } from "../voxel/voxel-burst";

/**
 * 마당 쪽 변신(neko/morph): 엔진이 그린 네코 그림을 칸으로 읽어, 방에서 날아온 블록이 그 칸들로 모인다(나갈 때는 거꾸로 흩어진다). 픽셀 모드면 그 도트
 * 그림을 읽으니 픽셀 네코가 된다. 네코가 움직여도 칸은 매 프레임 다시 읽는다. 끝나면 진짜 그림과 자리를 바꾼다
 */
const CELL = 5, BLOCK = 9, REACH = 230, PAD = 260;
export interface Cell { x: number; y: number; h: number; c: [number, number, number]; n: number }
/** 작게 줄인 그림(w×h 칸)에서 네코가 있는 칸만. 옅은 그림자는 뺀다 */
export function cellsOf(px: Uint8ClampedArray, w: number, h: number): Cell[] {
  const out: Cell[] = []; let lo = Infinity, hi = -Infinity;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const q = (y * w + x) * 4; if (px[q + 3] < 130) continue; lo = Math.min(lo, y); hi = Math.max(hi, y); out.push({ x, y, h: 0, c: [px[q], px[q + 1], px[q + 2]], n: y * 197 + x }); }
  for (const c of out) c.h = (hi - c.y) / Math.max(1, hi - lo);
  return out;
}
/** 칸 하나가 t(0 네코 ~ 1 흩어짐)에 있을 자리(칸 가운데에서 px)와 한 변(px) */
export function cellAt(c: Cell, t: number): { dx: number; dy: number; size: number } {
  const f = flight(c.n, c.h, t), away = Math.min(1, Math.hypot(f.side, f.up)); return { dx: f.side * REACH, dy: -f.up * REACH, size: (CELL + (BLOCK - CELL) * Math.min(1, away * 3) * (0.7 + 0.6 * dice(c.n, 5))) * f.size };
}
export function playYardMorph(canvas: HTMLCanvasElement, region: () => { x: number; y: number; w: number; h: number }, dir: "in" | "out", ms: number): Promise<void> {
  const over = document.createElement("canvas"), g = over.getContext("2d"), small = document.createElement("canvas"), s = small.getContext("2d", { willReadFrequently: true });
  const end = () => { over.remove(); canvas.style.opacity = dir === "in" ? "1" : "0"; }; if (!g || !s) { end(); return Promise.resolve(); }
  Object.assign(over.style, { position: "fixed", left: "0", top: "0", pointerEvents: "none" }); canvas.after(over); canvas.style.opacity = "0";
  const dpr = Math.min(2, window.devicePixelRatio || 1), t0 = performance.now();
  return new Promise((ok) => {
    const frame = () => {
      const k = Math.min(1, (performance.now() - t0) / ms), t = dir === "in" ? 1 - k : k, r = region(), w = Math.max(1, Math.round(r.w / CELL)), h = Math.max(1, Math.round(r.h / CELL)), W = Math.round((r.w + PAD * 2) * dpr), H = Math.round((r.h + PAD * 2) * dpr);
      if (k >= 1) { end(); ok(); return; }
      if (small.width !== w || small.height !== h) { small.width = w; small.height = h; } else s.clearRect(0, 0, w, h);
      if (over.width !== W || over.height !== H) { over.width = W; over.height = H; Object.assign(over.style, { width: `${W / dpr}px`, height: `${H / dpr}px` }); }
      over.style.transform = `translate(${r.x - PAD}px, ${r.y - PAD}px)`; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
      if (canvas.width && canvas.height) s.drawImage(canvas, 0, 0, w, h);
      for (const c of cellsOf(s.getImageData(0, 0, w, h).data, w, h)) {
        const f = cellAt(c, t); if (f.size < 0.4) continue; const x = PAD + (c.x + 0.5) * (r.w / w) + f.dx - f.size / 2, y = PAD + (c.y + 0.5) * (r.h / h) + f.dy - f.size / 2, e = f.size > CELL + 0.5 ? f.size * 0.24 : 0, [a, b, d] = c.c;
        // 날 때는 윗면이 밝고 옆이 어두운 블록, 다 모이면 납작한 칸
        g.fillStyle = `rgb(${a},${b},${d})`; g.fillRect(x, y, f.size + 0.3, f.size + 0.3); if (e) { g.fillStyle = "rgba(255,255,255,.28)"; g.fillRect(x, y, f.size, e); g.fillStyle = "rgba(40,28,60,.22)"; g.fillRect(x + f.size - e, y + e, e, f.size - e); }
      }
      // 마지막에 진짜 그림이 배어 나온다(처음엔 배어 들어간다)
      canvas.style.opacity = String(Math.max(0, Math.min(1, (0.14 - t) / 0.12))); requestAnimationFrame(frame);
    };
    frame();
  });
}
