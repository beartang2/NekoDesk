import { describe, expect, it } from "vitest";
import { EYE_SHAPES, edgeAt, eyeShapeOf, lidDrop, lidRest, tailLen } from "./eye-shape";
import { PIXEL_LOOK, pixelate } from "./pixelate";

/** 눈 모양(사용자 2026-12-30): 동그란 눈 · 올라간 눈(내려온 눈꺼풀 + 눈꼬리) · 시크한 눈(내려온 눈꺼풀만) */
describe("눈 모양", () => {
  it("없거나 모르는 값은 동그란 눈", () => {
    expect(eyeShapeOf({})).toBe("round");
    expect(eyeShapeOf({ eyeShape: "square" as never })).toBe("round");
    for (const s of EYE_SHAPES) expect(eyeShapeOf({ eyeShape: s })).toBe(s);
  });
  it("평소 윗눈꺼풀: 동그란 눈은 눈 밖, 나머지는 눈동자 위쪽을 살짝 덮는다. 놀라면 다 뜬다", () => {
    expect(lidRest("round")).toBeLessThan(-1);
    for (const s of ["up", "chic"] as const) { expect(lidRest(s)).toBeGreaterThan(-0.74); expect(lidRest(s)).toBeLessThan(-0.55); expect(lidRest(s, 1)).toBe(lidRest("round")); }
  });
  it("눈꼬리는 올라간 눈에만, 바깥쪽 위에 있다. 감거나 웃으면 없어진다(중간에 튀지 않는다)", () => {
    const deg = Math.PI / 180, len = tailLen("up", 0, 0), y = lidRest("up");
    expect(tailLen("round", 0, 0)).toBe(0); expect(tailLen("chic", 0, 0)).toBe(0);
    expect(edgeAt(-22 * deg, len, y)).toBeGreaterThan(1.25);
    for (const a of [90, 180, -110]) expect(edgeAt(a * deg, len, y)).toBeCloseTo(1, 2);
    expect(tailLen("up", 1, 0)).toBe(0); expect(tailLen("up", 0, 1)).toBe(0);
    for (let k = 0, was = [len, len]; k <= 1; k += 0.02) { const now = [tailLen("up", k, 0), tailLen("up", 0, k)]; now.forEach((v, i) => { expect(v).toBeLessThanOrEqual(was[i]); expect(was[i] - v).toBeLessThan(0.03); }); was = now; }
  });
  it("올라간 눈의 윗선은 안쪽이 바깥쪽보다 더 처졌고, 눈꺼풀이 반쯤 내려오면 곧다", () => {
    expect(lidDrop("up", -1, 0)).toBeGreaterThan(lidDrop("up", 1, 0) + 0.15);
    expect(lidDrop("up", -1, 0.5)).toBe(0);
    for (const u of [-1, 0, 1]) expect(lidDrop("chic", u, 0)).toBe(0);
  });
});

describe("픽셀 모드의 눈 모양", () => {
  const FUR = [120, 110, 130], IRIS: [number, number, number] = [240, 200, 60], R = 28, W = 120;
  /** 동그란 눈을 그린 그림을 shape 대로 자른다. rot = 고개 기울기 */
  const shot = (inside: (u: number, v: number) => boolean, span: number, cover: (u: number, v: number) => boolean, rot = 0) => {
    const data = new Uint8ClampedArray(W * W * 4), c = W / 2 + 0.5;
    for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) { const d = Math.hypot(x + 0.5 - c, y + 0.5 - c); data.set([...(d < R * 0.7 ? [20, 18, 22] : d < R ? IRIS : FUR), 255], (y * W + x) * 4); }
    const r = pixelate({ data, width: W, height: W }, { ...PIXEL_LOOK, cell: 8, samples: 4, fine: 2, eyes: [{ x: c, y: c, r: R, rx: R, iris: IRIS, closed: 0, rot, glint: null, shape: { span, cover, inside } }] });
    const gold = (i: number, j: number) => { const p = (j * r.cols + i) * 4; return Math.abs(r.data[p] - IRIS[0]) + Math.abs(r.data[p + 1] - IRIS[1]) + Math.abs(r.data[p + 2] - IRIS[2]) < 12; };
    const mid = Math.floor((c - r.x0) / 4), tops = Array.from({ length: 7 }, (_, k) => { const i = mid - 3 + k; for (let j = 0; j < r.rows; j++) if (gold(i, j)) return j; return -1; });
    let right = 0; for (let j = 0; j < r.rows; j++) for (let i = 0; i < r.cols; i++) if (gold(i, j)) right = Math.max(right, i);
    return { tops, right };
  };
  const disc = (u: number, v: number) => u * u + v * v <= 1.04, flat = (u: number, v: number) => disc(u, v) && v >= -0.6;
  it("내려온 눈꺼풀 밑에 눈 색 한 줄이 반듯하게 이어진다 — 고개가 조금 기울어도 가운데서 꺾이지 않는다", () => {
    for (const rot of [0, 0.08, -0.11]) { const { tops } = shot(flat, 1, disc, rot); expect(tops[0], `기울기 ${rot}`).toBeGreaterThan(0); expect(new Set(tops).size, `기울기 ${rot}`).toBe(1); }
    expect(shot(flat, 1, disc).tops[3]).toBeGreaterThan(shot(disc, 1, disc).tops[3]);
  });
  it("원 밖으로 나온 눈꼬리도 눈 색으로 찍힌다", () => {
    const tail = (u: number, v: number) => disc(u, v) || (u > 0 && u < 1.3 && Math.abs(v + 0.3) < 0.12);
    expect(shot(tail, 1.3, tail).right).toBeGreaterThan(shot(disc, 1, disc).right);
  });
  it("반짝임 둘레의 흰색과 섞인 칸은 눈동자색이다 — 눈 한가운데에 테두리 색이 찍히지 않는다(사용자 2026-12-30)", () => {
    const data = new Uint8ClampedArray(W * W * 4), c = W / 2, gx = c - 7, gy = c - 9;
    for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) { const d = Math.hypot(x + 0.5 - c, y + 0.5 - c); data.set([...(Math.hypot(x + 0.5 - gx, y + 0.5 - gy) < R * 0.16 ? [230, 230, 230] : d < R * 0.75 ? [20, 18, 22] : d < R ? IRIS : FUR), 255], (y * W + x) * 4); }
    for (const pick of ["mode", "avg"] as const) {
      const r = pixelate({ data, width: W, height: W }, { ...PIXEL_LOOK, pick, cell: 8, samples: 4, fine: 2, eyes: [{ x: c, y: c, r: R, rx: R, iris: IRIS, closed: 0, glint: { x: gx, y: gy } }] });
      for (let j = 0; j < r.rows; j++) for (let i = 0; i < r.cols; i++) { const x = r.x0 + (i + 0.5) * 4 - c, y = r.y0 + (j + 0.5) * 4 - c, p = (j * r.cols + i) * 4; if (Math.hypot(x, y) < R * 0.55) expect(r.data[p] - r.data[p + 2], `${pick} ${i},${j}`).toBeLessThan(40); }
    }
  });
});
