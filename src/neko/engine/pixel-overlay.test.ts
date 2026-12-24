import { expect, it } from "vitest";
import { drawWindow } from "../weather/weatherWindowDraw";
import { paintHangRing } from "./decor-draw";
import { setShapePixel } from "./gift-shape";
import { drawSnowmanDeco } from "./weather-play";

/** 픽셀 모드에서 매끈한 그림이 도트 위에 얹히지 않는다(사용자 2026-12-24): 칸으로 직접 찍는 것들 */
type Box = [number, number, number, number];
const rec = () => {
  const fills: Box[] = [], rects: Box[] = [], arcs: number[][] = [];
  const g = new Proxy({} as Record<string, unknown>, { get: (t, k: string) => k in t ? t[k] : k === "fillRect" ? (...a: Box) => { fills.push(a); } : k === "rect" ? (...a: Box) => { rects.push(a); } : k === "arc" ? (...a: number[]) => { arcs.push(a); }
    : k === "getTransform" ? () => ({ a: 2, b: 0, c: 0, d: 2, e: 0, f: 0 }) : /Gradient$/.test(k) ? () => ({ addColorStop() {} }) : () => {}, set: (t, k: string, v) => { t[k] = v; return true; } }) as unknown as CanvasRenderingContext2D;
  return { g, fills, rects, arcs };
};
const onGrid = (v: number, c: number) => Math.abs(v / c - Math.round(v / c)) < 1e-6;

it("걸기 링: 픽셀 모드면 칸으로, 아니면 매끈한 원으로", () => {
  const L = { x: 100, bottom: 120, w: 40, h: 40 }, a = rec(); paintHangRing(a.g, L, 0.5, 1); expect(a.arcs.length).toBe(2); expect(a.fills.length).toBe(0);
  const b = rec(); setShapePixel(b.g, 4, 2); paintHangRing(b.g, L, 0.5, 1); expect(b.arcs.length).toBe(0); expect(b.fills.length).toBeGreaterThan(20);
  for (const [x, y, w, h] of b.fills) expect([onGrid(x, 4), onGrid(y, 4), w, h]).toEqual([true, true, 4, 4]);
});
it("눈사람 눈: 도트가 눈보다 크면 칸 하나에 딱 맞고, 두 눈이 다 남는다", () => {
  const balls = [{ x: 100, y: 180, r: 30 }, { x: 100, y: 135, r: 22 }, { x: 100, y: 100, r: 14 }], col = { eye: "#000", scarf: "#a00", scarfLo: "#800", button: "#222" }, off = { scarf: false, buttons: false };
  const a = rec(); drawSnowmanDeco(a.g, balls, 1, col, 0, off); expect(a.arcs.length).toBe(2);
  const b = rec(); drawSnowmanDeco(b.g, balls, 1, col, 0, { ...off, dot: { c: 3, floorY: 210 } }); expect(b.arcs.length).toBe(0); expect(b.fills.length).toBe(2); expect(b.fills[0][0]).not.toBe(b.fills[1][0]);
  for (const [x, y, w, h] of b.fills) expect([onGrid(x, 3), onGrid(y - 210, 3), w, h]).toEqual([true, true, 3, 3]);
});
it("창문의 해: 칸으로 둥글게 — 네모가 되지 않는다", () => {
  for (const unit of [1, 2, 3]) {
    const { g, rects } = rec(); drawWindow(g, 60, 80, { kind: "clear", prev: null, fade: 1, light: 1, glow: 0, t: 0, open: 1, dark: false, wide: false }, undefined, { unit, ox: 0, oy: 0 });
    const sun = rects.filter((r) => r[2] === unit && r[3] === unit), rows = new Map<number, number>(); for (const [, y] of sun) rows.set(y, (rows.get(y) ?? 0) + 1);
    const w = [...rows.entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1]); expect(w.length).toBeGreaterThanOrEqual(4); expect(w[0]).toBeLessThan(Math.max(...w)); expect(w).toEqual([...w].reverse());
  }
});
