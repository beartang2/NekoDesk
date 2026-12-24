import { PIXEL_LOOK, pixelCell, pixelFine, pixelInner, pixelate } from "../engine/pixelate";
import { WINDOW_PAD, WINDOW_SILL, drawWindow, type WindowState } from "./weatherWindowDraw";

/**
 * 픽셀 모드의 날씨 창문(docs/neko-pixel-mode.md §4, 사용자 2026-12-22): 네코·가구·바구니와 같은 크기의 도트로, 무대에 붙은 같은 격자(가로는 무대 왼쪽 끝,
 * 세로는 바닥선)에 맞춰 찍는다. 바깥 모양과 윤곽선은 큰 칸, 속(해·구름·빗줄기·창살)은 잔 칸 — 소품과 같다.
 */
export interface WindowRect { x: number; y: number; w: number; h: number }
export interface PixelWindow {
  /** 캔버스 자리(무대 css px). 윤곽선이 창 밖으로 한 칸 나가니 원래 캔버스보다 조금 넓다 */
  left: number; top: number; width: number; height: number;
  /** 도트 한 칸(캔버스 px)·속의 가늘기·캔버스 안에서 격자가 시작하는 자리(캔버스 px) */
  cell: number; fine: number; ox: number; oy: number;
}

export function pixelWindow(r: WindowRect, S: number, dpr: number, size: string, floorY: number): PixelWindow {
  const cell = pixelCell(S, dpr, size), m = pixelCell(S, 2, size); // m: 두 칸(css px) — 화면 배율과 상관없이 같은 자리라 다른 모니터로 옮겨도 캔버스 자리가 그대로다
  const left = r.x - WINDOW_PAD - m, top = r.y - WINDOW_PAD - m, mod = (v: number) => ((v % cell) + cell) % cell;
  return {
    left, top, width: r.w + 2 * (WINDOW_PAD + m), height: r.h + 2 * (WINDOW_PAD + m) + WINDOW_SILL,
    cell, fine: pixelFine(S, dpr, size), ox: mod(Math.round(-left * dpr)), oy: mod(Math.round((floorY - top) * dpr)),
  };
}

/** 창밖이 움직이는 간격(초): 비·천둥은 1초 12장, 눈은 8장, 구름·해·별·안개는 4장이면 한 잔 칸씩 옮겨 간다 */
const STEP_S: Record<WindowState["kind"], number> = { rain: 1 / 12, storm: 1 / 12, snow: 1 / 8, clear: 1 / 4, cloud: 1 / 4, fog: 1 / 4 };
/** 그릴 모습: 시계를 간격에 맞춰 끊고, key 가 같으면 지난번 그림 그대로다(다시 만들지 않는다) */
export function pixelState(st: WindowState): { st: WindowState; key: string } {
  const step = Math.min(STEP_S[st.kind], st.prev ? STEP_S[st.prev] : 1), n = Math.floor(st.t / step + 1e-6);
  const key = [st.kind, st.prev, st.fade.toFixed(2), st.light.toFixed(2), st.glow.toFixed(2), n, st.open.toFixed(3), st.dark, st.wide].join("|");
  return { st: { ...st, t: n * step }, key };
}

let hid: HTMLCanvasElement | null = null, small: HTMLCanvasElement | null = null;
/** 창 하나를 도트로 cv 에 찍는다: 숨은 캔버스에 크게 그려(잔 칸 하나에 3px) 칸으로 줄인다 */
export function paintPixelWindow(cv: HTMLCanvasElement, r: WindowRect, p: PixelWindow, dpr: number, floorY: number, st: WindowState, view?: { x: number; w: number }) {
  const g = cv.getContext("2d"), W = Math.round(p.width * dpr), H = Math.round(p.height * dpr);
  hid ??= document.createElement("canvas"); small ??= document.createElement("canvas");
  const hg = hid.getContext("2d", { willReadFrequently: true }), sg = small.getContext("2d");
  if (!g || !hg || !sg) return;
  // 잔 칸이 기기 1px 이면 속이 원래 그림과 똑같아진다: 그땐 속도 큰 칸으로 — 창 그림이 맞추는 칸(unit)도 같이 커진다
  const fine = pixelInner(p.cell, p.fine) ? p.fine : 1, cf = p.cell / fine, q = Math.max(1, Math.ceil(3 / cf)), w = W * q, h = H * q;
  if (hid.width < w || hid.height < h) { hid.width = Math.max(hid.width, w); hid.height = Math.max(hid.height, h); }
  hg.setTransform(1, 0, 0, 1, 0, 0); hg.clearRect(0, 0, w, h);
  const k = dpr * q;
  hg.setTransform(k, 0, 0, k, (r.x - WINDOW_PAD - p.left) * k, (r.y - WINDOW_PAD - p.top) * k);
  drawWindow(hg, r.w, r.h, st, view, { unit: cf / dpr, ox: r.x, oy: r.y - floorY });
  const cell = p.cell * q;
  const out = pixelate(hg.getImageData(0, 0, w, h), { ...PIXEL_LOOK, cell, ox: p.ox * q, oy: p.oy * q, samples: Math.min(5, Math.max(2, cell)), eyes: null, fine, inner: fine > 1 });
  if (small.width < out.cols || small.height < out.rows) { small.width = Math.max(small.width, out.cols); small.height = Math.max(small.height, out.rows); }
  sg.clearRect(0, 0, small.width, small.height);
  sg.putImageData(new ImageData(out.data as Uint8ClampedArray<ArrayBuffer>, out.cols, out.rows), 0, 0);
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H); g.imageSmoothingEnabled = false;
  g.drawImage(small, 0, 0, out.cols, out.rows, out.x0 / q, out.y0 / q, out.cols * cf, out.rows * cf);
}
