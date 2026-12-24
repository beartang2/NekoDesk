import { describe, expect, it } from "vitest";
import { pixelState, pixelWindow } from "./weatherWindowPixel";
import { pixelCell } from "../engine/pixelate";
import { roomWindows } from "../engine/room-window";
import { stageS } from "../engine/stage-scale";
import type { WindowState } from "./weatherWindowDraw";

describe("픽셀 모드의 날씨 창문", () => {
  it("네코와 같은 크기의 칸이 무대 격자(왼쪽 끝·바닥선)에 맞는다 — 방·거실, 세 크기, 두 화면 배율", () => {
    for (const [at, W, H] of [["sidebar", 220, 200], ["sidebar", 283, 231], ["dock", 811, 170]] as const) for (const dpr of [1, 2]) for (const size of ["small", "normal", "large"]) {
      const floorY = H - 6, S = stageS(W, floorY, at);
      for (const r of roomWindows(at, W, H)) {
        const p = pixelWindow(r, S, dpr, size, floorY), whole = (v: number) => Math.abs(v / p.cell - Math.round(v / p.cell)) < 1e-9;
        expect(p.cell).toBe(pixelCell(S, dpr, size));
        expect(whole(p.left * dpr + p.ox), `${at} ${dpr} ${size} 가로`).toBe(true);
        expect(whole(floorY * dpr - (p.top * dpr + p.oy)), `${at} ${dpr} ${size} 세로`).toBe(true);
        expect([p.left, p.width]).toEqual([pixelWindow(r, S, 3 - dpr, size, floorY).left, pixelWindow(r, S, 3 - dpr, size, floorY).width]); // 다른 모니터로 옮겨도 캔버스 자리는 그대로
      }
    }
  });

  it("시계를 끊는다: 간격 안에서는 같은 그림(key), 비는 구름보다 자주", () => {
    const st = (t: number, kind: WindowState["kind"] = "clear"): WindowState => ({ kind, prev: null, fade: 1, light: 1, glow: 0, t, open: 1, dark: false, wide: false });
    expect(pixelState(st(1.01)).key).toBe(pixelState(st(1.2)).key);
    expect(pixelState(st(1.01)).key).not.toBe(pixelState(st(1.26)).key);
    expect(pixelState(st(1.01, "rain")).key).not.toBe(pixelState(st(1.2, "rain")).key);
    expect(pixelState({ ...st(1), open: 0.5 }).key).not.toBe(pixelState(st(1)).key);
  });
});
