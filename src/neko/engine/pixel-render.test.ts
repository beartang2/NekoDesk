import { describe, expect, test } from "vitest";
import { DOT_CSS, dotPass, dotSize } from "./pixel-render";

/**
 * 도트 렌더(사용자 결정 2026-12-17 — 렌더 방식만 바꿔 도트 아트처럼): 엔진이 그린 픽셀을 알파 컷 → 톤 → 윤곽선으로 바꾼다.
 * 색을 박아 두지 않으므로(털색·무늬·옷·포인트색이 그대로 따라온다) 색은 입력 픽셀과 이웃에서만 나온다
 */
const img = (w: number, h: number, f: (x: number, y: number) => [number, number, number, number]) => {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d.set(f(x, y), (y * w + x) * 4);
  return d;
};
const px = (d: Uint8ClampedArray, w: number, x: number, y: number) => [...d.slice((y * w + x) * 4, (y * w + x) * 4 + 4)];
const block = (x: number, y: number) => (x >= 2 && x <= 4 && y >= 2 && y <= 4 ? [200, 100, 50, 255] as [number, number, number, number] : [0, 0, 0, 0] as [number, number, number, number]);

describe("도트 크기", () => {
  test("한 칸은 늘 기기 픽셀의 정수배(레티나 2배·3배·1배) — 반 칸 어긋나면 칸 너비가 들쭉날쭉하다", () => {
    for (const dpr of [1, 2, 3]) for (let l = 0; l < DOT_CSS.length; l++) expect(Number.isInteger(dotSize(l, dpr) * dpr)).toBe(true);
    expect([0, 1, 2].map((l) => dotSize(l, 2) * 2)).toEqual([4, 5, 6]);
    expect(dotSize(9, 2)).toBe(dotSize(1, 2)); // 모르는 단계는 보통
  });
});

describe("알파 컷", () => {
  test("가장자리(평평하지 않은 옅은 칸)는 점선이 되지 않는다: 알파 96 이상은 꽉 채우고, 그 아래·아주 옅은 건 비운다", () => {
    const w = 8, h = 4, d = img(w, h, (x) => [10, 10, 10, [255, 200, 128, 100, 60, 36, 20, 0][x]]);
    dotPass(d, w, h, { tone: false, outline: false });
    for (let i = 3; i < d.length; i += 4) expect([0, 255]).toContain(d[i]);
    expect([0, 1].map((y) => px(d, w, 0, y)[3])).toEqual([255, 255]); // 255
    expect(px(d, w, 2, 1)[3]).toBe(255); // 128 = 컷 위
    expect(px(d, w, 3, 1)[3]).toBe(255); // 100 = 가장자리 기준(96) 위
    expect(px(d, w, 4, 1)[3]).toBe(0); // 60
    expect(px(d, w, 7, 1)[3]).toBe(0); // 0
    expect(px(d, w, 6, 1)[3]).toBe(0); // 20 = 너무 옅다
  });

  test("평평한 옅은 면(그림자·입자 꼬리)은 진짜 알파만큼의 밀도로, 아주 반투명한 점(알파 0.4)으로 — 알파 0.3 은 약 30%, 0.1 미만은 생략", () => {
    const w = 16, h = 16, cells = (a: number) => { const d = img(w, h, () => [20, 14, 24, a]); dotPass(d, w, h, { tone: false, outline: false }); return d; };
    const d = cells(77), on = [...d].filter((_, i) => i % 4 === 3 && d[i] > 0);
    expect(on.length / (w * h)).toBeGreaterThan(0.26); expect(on.length / (w * h)).toBeLessThan(0.34); // 0.3 → 약 30%
    expect(new Set(on)).toEqual(new Set([102])); // 점은 알파 0.4 로 — 진한 체크무늬가 되지 않는다
    expect([...cells(25)].filter((_, i) => i % 4 === 3 && cells(25)[i] > 0).length).toBe(0); // 0.1 미만은 비운다
    const dens = (a: number) => [...cells(a)].filter((v, i) => i % 4 === 3 && v > 0).length;
    expect(dens(40)).toBeLessThan(dens(77)); expect(dens(77)).toBeLessThan(dens(120)); // 짙을수록 많이
  });

  test("정지한 반투명은 무늬도 가만히: 같은 알파로 거듭 변환해도 같은 점", () => {
    const w = 16, h = 16, run = () => { const d = img(w, h, () => [20, 14, 24, 90]); dotPass(d, w, h, { tone: false, outline: false }); return [...d]; };
    expect(run()).toEqual(run());
  });

  test("가는 수염이 한 칸만 살아남은 점은 지운다 — 이웃이 있는 칸·체커는 그대로", () => {
    const w = 7, h = 5, d = img(w, h, (x, y) => (x === 1 && y === 1 ? [200, 200, 200, 255] : x === 4 && y === 2 ? [90, 90, 90, 255] : x === 5 && y === 2 ? [90, 90, 90, 255] : [0, 0, 0, 0]));
    dotPass(d, w, h, { tone: false, outline: false });
    expect(px(d, w, 1, 1)[3]).toBe(0); // 홀로 남은 점
    expect([px(d, w, 4, 2)[3], px(d, w, 5, 2)[3]]).toEqual([255, 255]); // 둘이 붙은 점은 남는다
  });
});

describe("톤", () => {
  test("색은 그대로 두고 밝기만 끊는다: 색 차이(채널 사이 간격)가 유지된다", () => {
    const w = 3, h = 3, d = img(w, h, () => [180, 120, 60, 255]);
    dotPass(d, w, h, { tone: true, outline: false });
    const [r, g, b] = px(d, w, 1, 1);
    expect(r - g).toBe(60);
    expect(g - b).toBe(60);
  });

  test("가장 어두운 톤은 완전 검정보다 살짝 위 — 검은 털이 윤곽선과 구분된다", () => {
    const w = 5, h = 5, d = img(w, h, (x, y) => (x >= 1 && x <= 3 && y >= 1 && y <= 3 ? [0, 0, 0, 255] : [0, 0, 0, 0]));
    dotPass(d, w, h, { tone: true, outline: true });
    const fur = px(d, w, 2, 2), rim = px(d, w, 0, 2);
    expect(fur[0]).toBeGreaterThan(10);
    expect(rim[3]).toBe(255);
    expect(rim[0]).toBeLessThan(fur[0]); // 윤곽선이 털보다 어둡다
  });

  test("끄면 밝기를 안 건드린다", () => {
    const w = 3, h = 3, d = img(w, h, () => [0, 0, 0, 255]);
    dotPass(d, w, h, { tone: false, outline: false });
    expect(px(d, w, 1, 1)).toEqual([0, 0, 0, 255]);
  });
});

describe("윤곽선", () => {
  test("빈 칸이 위·아래·왼·오른쪽 중 칠한 칸에 닿으면 그 칸 색을 어둡게 한 색 한 칸 — 대각선은 두르지 않는다", () => {
    const w = 7, h = 7, d = img(w, h, block);
    dotPass(d, w, h, { tone: false, outline: true });
    const edge = px(d, w, 1, 3); // 왼쪽 가운데 위
    expect(edge[3]).toBe(255);
    expect(edge.slice(0, 3)).toEqual([80, 40, 20]); // (200,100,50) × 0.4
    expect(px(d, w, 1, 1)[3]).toBe(0); // 모서리 대각선
    expect(px(d, w, 0, 3)[3]).toBe(0); // 한 칸만 두른다
    expect(px(d, w, 3, 3)).toEqual([200, 100, 50, 255]); // 안은 그대로
  });

  test("서로 다른 색 이웃이면 그 둘의 평균을 어둡게 — 색을 박아 두지 않는다", () => {
    // (1,1) 은 빈 칸: 왼쪽 빨강·오른쪽 파랑이 닿는다(둘 다 위아래로 두 칸이라 홀로 남은 점이 아니다)
    const w = 3, h = 2, d = img(w, h, (x) => (x === 0 ? [200, 0, 0, 255] : x === 2 ? [0, 0, 200, 255] : [0, 0, 0, 0]));
    dotPass(d, w, h, { tone: false, outline: true });
    expect(px(d, w, 1, 1).slice(0, 3)).toEqual([40, 0, 40]); // ((200+0)/2, 0, (0+200)/2) × 0.4
  });

  test("꺼 두면 두르지 않는다", () => {
    const w = 7, h = 7, d = img(w, h, block);
    dotPass(d, w, h, { tone: false, outline: false });
    expect(px(d, w, 1, 3)[3]).toBe(0);
  });

  test("옅은 체커 칸(그림자)엔 윤곽선을 두르지 않는다 — 한 겹 두르면 체커가 꽉 찬 덩어리가 된다", () => {
    const w = 8, h = 4, d = img(w, h, (x, y) => ((x + y) & 1 ? [0, 0, 0, 0] : [30, 20, 40, 60]));
    dotPass(d, w, h, { tone: false, outline: true });
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if ((x + y) & 1) expect(px(d, w, x, y)[3]).toBe(0);
  });
});
