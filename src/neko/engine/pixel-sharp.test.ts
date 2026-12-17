import { describe, expect, test } from "vitest";
import { bayerAt, dotPass, reduceSS } from "./pixel-render";
import { createPalette, createRamp, labOf, rgbOfLab } from "./pixel-palette";
import { cellRect, cellsOf, dotOpts, stageGrid } from "./pixel-layer";

/**
 * 선명 토글(사용자 지시 2026-12-17): ① 색 보존 톤(곱하기) ② 팔레트 스냅 ③ 선명(pixelfx 방식 — 섞지 않고 고르기·램프 스냅·베이어 반투명).
 * 엔진 밖 층(창문·가구·벽 선물)도 같은 칸 격자를 쓴다(pixel-layer)
 */
type Px = [number, number, number, number];
const img = (w: number, h: number, f: (x: number, y: number) => Px) => {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d.set(f(x, y), (y * w + x) * 4);
  return d;
};
const px = (d: Uint8ClampedArray, w: number, x: number, y: number) => [...d.slice((y * w + x) * 4, (y * w + x) * 4 + 4)];
const dist = (a: number[], b: number[]) => { const l = [0, 0, 0], m = [0, 0, 0]; labOf(a[0], a[1], a[2], l); labOf(b[0], b[1], b[2], m); return Math.hypot(l[0] - m[0], l[1] - m[1], l[2] - m[2]); };

describe("색 보존 톤", () => {
  test("더하지 않고 곱한다: 진한 색이 회색 쪽으로 빠지지 않는다(세 채널 비율이 남는다)", () => {
    const w = 3, h = 3, add = img(w, h, () => [200, 90, 30, 255]), mul = img(w, h, () => [200, 90, 30, 255]);
    dotPass(add, w, h, { tone: true, outline: false });
    dotPass(mul, w, h, { tone: true, outline: false, keep: true });
    const sat = (c: number[]) => (Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2])) / Math.max(1, Math.max(c[0], c[1], c[2]));
    const p0 = px(add, w, 1, 1), p1 = px(mul, w, 1, 1);
    expect(sat(p1)).toBeGreaterThanOrEqual(sat(p0) - 0.001);
    expect(sat(p1)).toBeCloseTo(sat([200, 90, 30]), 1); // 채도가 거의 그대로
    // 밝기는 같은 톤 단계로 맞는다
    const y = (c: number[]) => (c[0] * 299 + c[1] * 587 + c[2] * 114) / 1000;
    expect(Math.abs(y(p1) - y(p0))).toBeLessThan(6);
  });
  test("거의 검정은 곱할 수 없어 더하는 길로 — 바닥 톤 위로 올라온다", () => {
    const w = 3, h = 3, d = img(w, h, () => [1, 1, 1, 255]);
    dotPass(d, w, h, { tone: true, outline: false, keep: true });
    expect(px(d, w, 1, 1)[0]).toBeGreaterThan(10);
  });
});

describe("베이어 4×4 반투명(선명)", () => {
  test("임계값 표: 0..1 사이, 4×4 안에서 모두 다르고 평균이 가운데", () => {
    const t = [] as number[];
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) t.push(bayerAt(x, y));
    expect(new Set(t).size).toBe(16);
    expect(Math.min(...t)).toBeGreaterThan(0); expect(Math.max(...t)).toBeLessThan(1);
    expect(t.reduce((a, b) => a + b, 0) / 16).toBeCloseTo(0.5, 5);
    expect(bayerAt(5, 9)).toBe(bayerAt(1, 1)); // 4 칸마다 되풀이
  });
  test("옅은 칸은 알파가 짙을수록 많이 찍힌다. 같은 알파면 어느 프레임이나 같은 자리(가만히 있는 반투명은 무늬도 가만히)", () => {
    const w = 16, h = 16, count = (a: number) => { const d = img(w, h, () => [20, 20, 20, a]); dotPass(d, w, h, { tone: false, outline: false, sharp: true }); return { d, n: [...d].filter((_, i) => i % 4 === 3 && d[i] === 255).length }; };
    const lo = count(50).n, mid = count(90).n, hi = count(120).n;
    expect(lo).toBeLessThan(mid); expect(mid).toBeLessThan(hi);
    expect(count(90).d).toEqual(count(90).d);
    expect(count(20).n).toBe(0); // 아주 옅은 건 비운다
  });
  test("선명이 아니면 예전 체커 그대로", () => {
    const w = 8, h = 8, d = img(w, h, () => [20, 20, 20, 90]);
    dotPass(d, w, h, { tone: false, outline: false });
    expect([...d].filter((_, i) => i % 4 === 3 && d[i] === 255).length).toBe(32);
  });
});

describe("슈퍼샘플 최빈색(선명)", () => {
  const S = (w: number, h: number, f: (x: number, y: number) => Px) => img(w * 2, h * 2, f);
  test("섞지 않는다: 어느 쪽이든 두 색 중 하나가 그대로 나온다(탁한 올리브가 안 생긴다). 비슷한 채도끼리면 많은 쪽이 이긴다", () => {
    const Y: Px = [240, 200, 40, 255], K: Px = [20, 18, 22, 255], G: Px = [120, 120, 125, 255], o = new Uint8ClampedArray(4);
    reduceSS(S(1, 1, (x, y) => (x === 1 && y === 1 ? G : K)), o, 1, 1);
    expect([...o]).toEqual([20, 18, 22, 255]); // 검정 셋 · 회색 하나 → 검정
    reduceSS(S(1, 1, (x, y) => (x === 0 && y === 0 ? K : Y)), o, 1, 1);
    expect([...o]).toEqual([240, 200, 40, 255]); // 노랑 셋 · 검정 하나 → 노랑
  });
  test("채도 가중 표: 얇은 눈 고리 노랑 한 샘플이 검정 셋을 이긴다(한 칸 두께의 고리가 끊기지 않는다). 동률이면 밝은 쪽", () => {
    const Y: Px = [240, 200, 40, 255], K: Px = [20, 18, 22, 255], o = new Uint8ClampedArray(4);
    reduceSS(S(1, 1, (x, y) => (x === 1 && y === 0 ? Y : K)), o, 1, 1);
    expect([...o]).toEqual([240, 200, 40, 255]);
    reduceSS(S(1, 1, (x) => (x === 0 ? K : Y)), o, 1, 1);
    expect([...o]).toEqual([240, 200, 40, 255]);
    const A: Px = [100, 100, 100, 255], B: Px = [200, 200, 200, 255];
    reduceSS(S(1, 1, (x) => (x === 0 ? A : B)), o, 1, 1);
    expect([...o]).toEqual([200, 200, 200, 255]);
  });
  test("알파는 따로 표결: 불투명이 둘 이상이면 칠함, 하나뿐이면 옅은 칸(평균 알파)으로 남는다", () => {
    const A: Px = [100, 100, 100, 255], C: Px = [0, 0, 0, 0], o = new Uint8ClampedArray(4);
    reduceSS(S(1, 1, (x, y) => (y === 0 ? A : C)), o, 1, 1);
    expect(o[3]).toBe(255);
    reduceSS(S(1, 1, (x, y) => (x === 0 && y === 0 ? A : C)), o, 1, 1);
    expect(o[3]).toBe(64); expect([...o.slice(0, 3)]).toEqual([100, 100, 100]);
    reduceSS(S(1, 1, () => C), o, 1, 1);
    expect([...o]).toEqual([0, 0, 0, 0]);
  });
});

describe("팔레트 스냅", () => {
  const scene = (): { d: Uint8ClampedArray; mask: Uint8Array; w: number; h: number } => {
    const w = 40, h = 40, K: Px = [22, 20, 24, 255], Y: Px = [235, 200, 60, 255], O: Px = [130, 112, 42, 255], N: Px = [230, 150, 170, 255];
    const d = img(w, h, (x, y) => (x < 3 && y < 4 ? Y : x >= 3 && x < 5 && y < 4 ? O : x >= 36 && y < 3 ? N : K));
    return { d, mask: new Uint8Array(w * h).fill(1), w, h };
  };
  test("작은 눈 노랑이 큰 검정에 묻혀 사라지지 않고, 섞인 올리브는 검정이 아니라 노랑으로 간다", () => {
    const { d, mask, w, h } = scene(), pal = createPalette(3); // 네 색 중 셋만 — 올리브는 가까운 노랑으로
    pal.snap(d, mask, w, h);
    const cols = pal.colors();
    expect(cols.some((c) => dist(c, [235, 200, 60]) < 12)).toBe(true);
    expect(px(d, w, 3, 0).slice(0, 3)).toEqual(px(d, w, 0, 0).slice(0, 3)); // 올리브(3,0)는 노랑(0,0)과 같은 팔레트 색
    expect(dist(px(d, w, 3, 0), [235, 200, 60])).toBeLessThan(12);
  });
  test("같은 장면을 거듭 줘도 팔레트가 흔들리지 않는다", () => {
    const pal = createPalette(4), first = (() => { const s = scene(); pal.snap(s.d, s.mask, s.w, s.h); return JSON.stringify(pal.colors()); })();
    for (let i = 0; i < 12; i++) { const s = scene(); pal.snap(s.d, s.mask, s.w, s.h); }
    expect(JSON.stringify(pal.colors())).toBe(first);
  });
  test("장면이 통째로 바뀌면 낡은 장부를 버리고 새 색을 뽑는다", () => {
    const pal = createPalette(4);
    for (let i = 0; i < 6; i++) { const s = scene(); pal.snap(s.d, s.mask, s.w, s.h); }
    const w = 30, h = 30, d = img(w, h, (x) => (x < 15 ? [30, 60, 200, 255] : [20, 180, 60, 255])), mask = new Uint8Array(w * h).fill(1);
    pal.snap(d, mask, w, h);
    expect(dist(px(d, w, 2, 2), [30, 60, 200])).toBeLessThan(14);
    expect(dist(px(d, w, 25, 2), [20, 180, 60])).toBeLessThan(14);
  });
  test("알파·빈 칸은 건드리지 않는다", () => {
    const { d, mask, w, h } = scene(); mask[0] = 0; const before = px(d, w, 0, 0);
    createPalette(4).snap(d, mask, w, h);
    expect(px(d, w, 0, 0)).toEqual(before);
  });
});

describe("램프 스냅(선명)", () => {
  test("Lab 변환이 왕복한다", () => {
    const o = [0, 0, 0], l = [0, 0, 0];
    for (const c of [[10, 20, 30], [200, 100, 50], [250, 250, 250]]) { labOf(c[0], c[1], c[2], l); rgbOfLab(l[0], l[1], l[2], o); expect(dist(o, c)).toBeLessThan(1.5); }
  });
  test("털색에서 어두움→밝음 램프를 만들고, 램프 가까이의 색은 가장 가까운 단계로 붙고, 먼 색(눈 노랑)은 그대로 둔다", () => {
    const r = createRamp(); r.setBases([[226, 152, 74]]);
    const steps = r.steps(); expect(steps.length).toBeGreaterThanOrEqual(3); expect(steps.length).toBeLessThanOrEqual(5);
    const ys = steps.map((c) => c[0] * 299 + c[1] * 587 + c[2] * 114); expect(ys).toEqual([...ys].sort((a, b) => a - b)); // 어두운 것 → 밝은 것
    const w = 4, h = 1, d = img(w, h, (x) => (x === 0 ? [220, 150, 70, 255] : x === 1 ? [200, 135, 60, 255] : x === 2 ? [60, 200, 230, 255] : [0, 0, 0, 0]));
    r.snap(d, new Uint8Array([1, 1, 1, 0]), w, h, false);
    expect(steps.some((c) => c[0] === d[0] && c[1] === d[1] && c[2] === d[2])).toBe(true);
    expect(px(d, w, 2, 0)).toEqual([60, 200, 230, 255]); // 램프에서 먼 색은 그대로
  });
  test("바탕 색이 같으면 램프를 다시 만들지 않는다(깜빡임 방지), 바뀌면 만든다", () => {
    const r = createRamp(); r.setBases([[226, 152, 74]]); const a = JSON.stringify(r.steps());
    r.setBases([[227, 152, 75]]); expect(JSON.stringify(r.steps())).toBe(a);
    r.setBases([[60, 120, 200]]); expect(JSON.stringify(r.steps())).not.toBe(a);
  });
  test("바탕 색을 안 주면 층의 지배색으로 만든다(창문·액자)", () => {
    const r = createRamp(), w = 20, h = 20, d = img(w, h, (x) => (x < 10 ? [40, 100, 210, 255] : [230, 180, 60, 255])), mask = new Uint8Array(w * h).fill(1);
    r.snap(d, mask, w, h);
    expect(r.steps().length).toBeGreaterThan(4);
  });
  test("선명은 톤 단계(더하기) 대신 램프를 쓴다 — 램프 밖 색은 톤도 안 먹는다", () => {
    const r = createRamp(); r.setBases([[22, 20, 24]]);
    const w = 3, h = 3, d = img(w, h, () => [60, 200, 230, 255]);
    dotPass(d, w, h, { tone: true, outline: false, sharp: true }, null, r, false);
    expect(px(d, w, 1, 1)).toEqual([60, 200, 230, 255]);
  });
});

describe("층 격자", () => {
  test("칸 수는 엔진 setBacking 과 같은 식 — Math.round(길이 * (1 / dot))", () => {
    for (const dot of [2, 2.5, 3, 4 / 3]) for (const len of [100, 267.5, 301, 1440.4]) expect(cellsOf(len, dot)).toBe(Math.round(len * (1 / dot)));
  });
  test("무대 상자를 칸으로 나눈 한 칸은 dot 에 가깝다", () => {
    const g = stageGrid(301, 200, 2.5);
    expect(g.nx).toBe(120); expect(g.px).toBeCloseTo(301 / 120, 9); expect(Math.abs(g.px - 2.5)).toBeLessThan(0.02);
  });
  test("상자 안 사각형을 덮는 캔버스는 칸 경계에 서고(left 가 칸 너비의 정수배), 사각형을 다 덮고, 그림 이동량은 칸 단위다", () => {
    const g = stageGrid(301, 200, 2.5);
    for (const [x, y, w, h] of [[10, 5, 40, 80], [33.3, 17.7, 61, 22], [0, 0, 301, 200]]) {
      const r = cellRect(g, 2.5, x, y, w, h);
      expect(r.left / g.px).toBeCloseTo(Math.round(r.left / g.px), 6); expect(r.top / g.py).toBeCloseTo(Math.round(r.top / g.py), 6);
      expect(r.left).toBeLessThanOrEqual(x + 1e-6); expect(r.left + r.width).toBeGreaterThanOrEqual(x + w - 1e-6);
      expect(r.top).toBeLessThanOrEqual(y + 1e-6); expect(r.top + r.height).toBeGreaterThanOrEqual(y + h - 1e-6);
      expect(r.width / g.px).toBeCloseTo(r.cw, 6);
      // 사각형 왼쪽 위의 전체 칸 좌표(x/dot)가 캔버스 안 칸 좌표 tx 에 왼쪽 칸 수를 더한 값과 같다
      expect(r.tx + r.left / g.px).toBeCloseTo(x / 2.5, 6);
      expect(r.tx).toBeGreaterThanOrEqual(0); expect(r.tx).toBeLessThan(1 + 1e-6);
    }
  });
  test("설정 → 옵션: 기본 꺼짐 토글은 꺼진 채", () => {
    expect(dotOpts({ dot: 1 } as never)).toEqual({ tone: true, outline: true, keep: false, pal: false, sharp: false });
    expect(dotOpts({ keep: true, pal: true, sharp: true } as never)).toMatchObject({ keep: true, pal: true, sharp: true });
  });
});
