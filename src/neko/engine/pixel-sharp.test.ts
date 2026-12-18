import { describe, expect, test } from "vitest";
import { bayerAt, cleanBlend, dotPass, labOf } from "./pixel-render";
import { cellRect, cellsOf, dotOpts, stageGrid } from "./pixel-layer";

/**
 * 선명(사용자 지시 2026-12-18): 섞인 중간색만 정리 — 눈처럼 작고 얇은 부분이 표결에서 지지 않는다. 옅은 칸은 진짜 알파 밀도의 베이어 점.
 * 엔진 밖 층(창문·가구·벽 선물)도 같은 칸 격자를 쓴다(pixel-layer)
 */
type Px = [number, number, number, number];
const img = (w: number, h: number, f: (x: number, y: number) => Px) => {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d.set(f(x, y), (y * w + x) * 4);
  return d;
};
const px = (d: Uint8ClampedArray, w: number, x: number, y: number) => [...d.slice((y * w + x) * 4, (y * w + x) * 4 + 4)];

describe("베이어 4×4 반투명", () => {
  test("임계값 표: 0..1 사이, 4×4 안에서 모두 다르고 평균이 가운데", () => {
    const t = [] as number[];
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) t.push(bayerAt(x, y));
    expect(new Set(t).size).toBe(16);
    expect(Math.min(...t)).toBeGreaterThan(0); expect(Math.max(...t)).toBeLessThan(1);
    expect(t.reduce((a, b) => a + b, 0) / 16).toBeCloseTo(0.5, 5);
    expect(bayerAt(5, 9)).toBe(bayerAt(1, 1)); // 4 칸마다 되풀이
  });
  test("옅은 칸은 알파가 짙을수록 많이 찍힌다(진짜 알파만큼 — 선명이어도 부풀리지 않는다). 같은 알파면 어느 프레임이나 같은 자리", () => {
    const w = 16, h = 16, count = (a: number) => { const d = img(w, h, () => [20, 20, 20, a]); dotPass(d, w, h, { outline: false, sharp: true }); return { d, n: [...d].filter((_, i) => i % 4 === 3 && d[i] > 0).length }; };
    const lo = count(50).n, mid = count(90).n, hi = count(120).n;
    expect(lo).toBeLessThan(mid); expect(mid).toBeLessThan(hi);
    expect(mid / 256).toBeGreaterThan(0.3); expect(mid / 256).toBeLessThan(0.4); // 알파 90 = 0.35
    expect(count(90).d).toEqual(count(90).d);
    expect(count(20).n).toBe(0); // 아주 옅은 건 비운다
  });
});

describe("섞인 중간색 정리(선명)", () => {
  const Y: Px = [235, 200, 60, 255], K: Px = [22, 20, 24, 255], OL: Px = [128, 110, 42, 255]; // 노랑 · 검정 · 둘이 반씩 섞인 올리브
  const run = (w: number, h: number, f: (x: number, y: number) => Px) => { const d = img(w, h, f), mask = new Uint8Array(w * h).fill(1); const n = cleanBlend(d, mask, w, h); return { d, mask, n }; };

  test("경계 한 칸의 탁한 색(검정|올리브|노랑)은 그 칸만 노랑이나 검정으로 — 더 가까운 쪽, 비슷하면 채도가 높은 쪽(노랑)", () => {
    const { d, n } = run(9, 5, (x) => (x < 4 ? K : x === 4 ? OL : Y));
    expect(n).toBeGreaterThan(0);
    for (let y = 0; y < 5; y++) expect([px(d, 9, 4, y).slice(0, 3)]).toEqual([[235, 200, 60]]); // 올리브 → 노랑(채도 높은 쪽)
    expect(px(d, 9, 3, 2)).toEqual([22, 20, 24, 255]); expect(px(d, 9, 5, 2)).toEqual([235, 200, 60, 255]); // 이웃 두 색은 그대로
  });

  test("한쪽에 훨씬 가까우면 그쪽으로(탁한 색이 검정에 가까우면 검정)", () => {
    const dark: Px = [60, 52, 30, 255];
    const { d } = run(9, 5, (x) => (x < 4 ? K : x === 4 ? dark : Y));
    expect(px(d, 9, 4, 2).slice(0, 3)).toEqual([22, 20, 24]);
  });

  test("이웃에 비슷한 색이 있으면(평평한 면·완만한 명암) 안 건드린다", () => {
    const { d, n } = run(9, 5, (x) => [30 + x * 6, 28 + x * 6, 32 + x * 6, 255]); // 천천히 밝아지는 면
    expect(n).toBe(0);
    expect(px(d, 9, 4, 2)).toEqual([54, 52, 56, 255]);
  });

  test("두 색 사이에 놓이지 않은 고유 색(눈 속 하이라이트 흰 점·홀로 선 한 칸)은 안 건드린다 — 눈 구조가 남는다", () => {
    const W: Px = [250, 250, 250, 255];
    const { d, n } = run(7, 7, (x, y) => (x === 3 && y === 3 ? W : (x - 3) ** 2 + (y - 3) ** 2 <= 5 ? K : Y)); // 노랑 바탕 가운데 검정 눈동자, 그 속 흰 점
    expect(px(d, 7, 3, 3)).toEqual([250, 250, 250, 255]);
    expect(px(d, 7, 3, 2)).toEqual([22, 20, 24, 255]);
    expect(n).toBe(0);
  });

  test("반투명 점·빈 칸은 이웃으로도 대상으로도 안 센다", () => {
    const w = 9, h = 5, d = img(w, h, (x) => (x < 4 ? K : x === 4 ? OL : Y)), mask = new Uint8Array(w * h).fill(1);
    for (let y = 0; y < h; y++) mask[y * w + 4] = 3; // 올리브 칸이 반투명 점이다
    expect(cleanBlend(d, mask, w, h)).toBe(0);
    expect(px(d, w, 4, 2)).toEqual([128, 110, 42, 255]);
  });

  test("zones: 눈 원 안의 칸은 한 칸 두께의 번진 고리여도 그린 그대로 — 밖은 정리한다", () => {
    const Y: Px = [235, 200, 60, 255], mix: Px = [128, 110, 42, 255];
    // 검정 바탕 가운데 노랑 면 · 그 둘레 한 칸 두께의 번진 고리(이웃에 검정과 노랑이 다 있다)
    const w = 9, h = 7, f = (x: number, y: number): Px => (x === 4 && y === 3 ? mix : x <= 3 ? K : Y), mask = new Uint8Array(w * h).fill(1);
    const a = img(w, h, f); cleanBlend(a, mask, w, h);
    expect(px(a, w, 4, 3)).not.toEqual(mix); // 눈 밖이면 정리된다
    const b = img(w, h, f); cleanBlend(b, mask, w, h, [[4.5, 3.5, 1.5]]); // 이 칸을 덮는 눈 원
    expect(px(b, w, 4, 3)).toEqual(mix); // 눈 안이면 그대로
    const c = img(w, h, f); cleanBlend(c, mask, w, h, [[0.5, 0.5, 1]]); // 다른 데 있는 눈 원은 상관없다
    expect(px(c, w, 4, 3)).toEqual(px(a, w, 4, 3));
  });

  test("큰 불투명 면(가구·벽 선물 크기 500×300칸)도 한 프레임 안에 끝난다 — 부드러운 명암·줄무늬 모두(옛 구현은 이 크기에서 수백 ms)", () => {
    const w = 500, h = 300, mask = new Uint8Array(w * h).fill(1);
    for (const f of [(x: number, y: number): Px => [180 + (x * 40) / w, 150 + (y * 40) / h, 120, 255], (x: number): Px => [(x >> 2) & 1 ? 200 : 170, 150, 120, 255]]) {
      const d = img(w, h, f), t = performance.now();
      cleanBlend(d, mask, w, h);
      expect(performance.now() - t).toBeLessThan(1500); // 보통 10~30ms — 느린 기계·부하에서도 넉넉히
    }
  });

  test("dotPass 에서는 선명일 때만, 윤곽선보다 먼저 — 윤곽색은 정리된 색에서 만든다", () => {
    const w = 11, h = 7, f = (x: number, y: number): Px => (y < 1 || y > 5 || x < 1 || x > 9 ? [0, 0, 0, 0] : x < 5 ? K : x === 5 ? OL : Y);
    const off = img(w, h, f), on = img(w, h, f);
    dotPass(off, w, h, { outline: false }); dotPass(on, w, h, { outline: false, sharp: true });
    expect(px(off, w, 5, 3)).toEqual([128, 110, 42, 255]); // 끄면 그대로
    expect(px(on, w, 5, 3).slice(0, 3)).toEqual([235, 200, 60]); // 정리됨
  });

  test("문턱은 상수 한 곳(경계 번짐 1~2칸): 여러 칸에 걸쳐 완만하게 이어지는 띠의 가운데는 안 건드린다(안정된 색이 없다)", () => {
    const w = 14, mk = () => img(w, 3, (x) => { const t = Math.min(1, Math.max(0, (x - 3) / 8)); return [Math.round(22 + t * 213), Math.round(20 + t * 180), Math.round(24 + t * 36), 255]; });
    const d = mk(), before = [...d], mask = new Uint8Array(w * 3).fill(1);
    cleanBlend(d, mask, w, 3);
    for (let x = 5; x <= 11; x++) for (let y = 0; y < 3; y++) expect(px(d, w, x, y)).toEqual(before.slice((y * w + x) * 4, (y * w + x) * 4 + 4));
  });
});

describe("Lab", () => {
  test("흑백은 a·b 가 0 에 가깝고 밝기 L 이 0~100", () => {
    const o = [0, 0, 0]; labOf(255, 255, 255, o); expect(o[0]).toBeCloseTo(100, 0); expect(Math.abs(o[1])).toBeLessThan(0.6);
    labOf(0, 0, 0, o); expect(o[0]).toBeCloseTo(0, 0);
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
    expect(dotOpts({ dot: 1 } as never)).toEqual({ outline: "mid", keep: false, sharp: false }); // 윤곽선 기본은 중간
    expect(dotOpts({ outline: false } as never).outline).toBe(false); expect(dotOpts({ outline: "off" } as never).outline).toBe(false);
    expect(dotOpts({ outline: true } as never).outline).toBe("out"); expect(dotOpts({ outline: "out" } as never).outline).toBe("out");
    expect(dotOpts({ outline: "in" } as never).outline).toBe("in"); expect(dotOpts({ outline: "mid" } as never).outline).toBe("mid");
    expect(dotOpts({ keep: true, sharp: true } as never)).toMatchObject({ keep: true, sharp: true });
  });
});
