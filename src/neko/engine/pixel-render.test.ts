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
    dotPass(d, w, h, { outline: false });
    for (let i = 3; i < d.length; i += 4) expect([0, 255]).toContain(d[i]);
    expect([0, 1].map((y) => px(d, w, 0, y)[3])).toEqual([255, 255]); // 255
    expect(px(d, w, 2, 1)[3]).toBe(255); // 128 = 컷 위
    expect(px(d, w, 3, 1)[3]).toBe(255); // 100 = 가장자리 기준(96) 위
    expect(px(d, w, 4, 1)[3]).toBe(0); // 60
    expect(px(d, w, 7, 1)[3]).toBe(0); // 0
    expect(px(d, w, 6, 1)[3]).toBe(0); // 20 = 너무 옅다
  });

  test("평평한 옅은 면(그림자·입자 꼬리)은 진짜 알파만큼의 밀도로, 아주 반투명한 점(알파 0.4)으로 — 알파 0.3 은 약 30%, 0.1 미만은 생략", () => {
    const w = 16, h = 16, cells = (a: number) => { const d = img(w, h, () => [20, 14, 24, a]); dotPass(d, w, h, { outline: false }); return d; };
    const d = cells(77), on = [...d].filter((_, i) => i % 4 === 3 && d[i] > 0);
    expect(on.length / (w * h)).toBeGreaterThan(0.26); expect(on.length / (w * h)).toBeLessThan(0.34); // 0.3 → 약 30%
    expect(new Set(on)).toEqual(new Set([102])); // 점은 알파 0.4 로 — 진한 체크무늬가 되지 않는다
    expect([...cells(25)].filter((_, i) => i % 4 === 3 && cells(25)[i] > 0).length).toBe(0); // 0.1 미만은 비운다
    const dens = (a: number) => [...cells(a)].filter((v, i) => i % 4 === 3 && v > 0).length;
    expect(dens(40)).toBeLessThan(dens(77)); expect(dens(77)).toBeLessThan(dens(120)); // 짙을수록 많이
  });

  test("정지한 반투명은 무늬도 가만히: 같은 알파로 거듭 변환해도 같은 점", () => {
    const w = 16, h = 16, run = () => { const d = img(w, h, () => [20, 14, 24, 90]); dotPass(d, w, h, { outline: false }); return [...d]; };
    expect(run()).toEqual(run());
  });

  test("가는 수염이 한 칸만 살아남은 점은 지운다 — 이웃이 있는 칸·체커는 그대로", () => {
    const w = 7, h = 5, d = img(w, h, (x, y) => (x === 1 && y === 1 ? [200, 200, 200, 255] : x === 4 && y === 2 ? [90, 90, 90, 255] : x === 5 && y === 2 ? [90, 90, 90, 255] : [0, 0, 0, 0]));
    dotPass(d, w, h, { outline: false });
    expect(px(d, w, 1, 1)[3]).toBe(0); // 홀로 남은 점
    expect([px(d, w, 4, 2)[3], px(d, w, 5, 2)[3]]).toEqual([255, 255]); // 둘이 붙은 점은 남는다
  });
});

describe("색 보존 톤", () => {
  test("밝기를 단계로 끊되 곱해서 세 색의 비율이 남는다(더하지 않는다 — 진한 색이 회색 쪽으로 빠지지 않는다)", () => {
    const w = 3, h = 3, d = img(w, h, () => [200, 90, 30, 255]);
    dotPass(d, w, h, { keep: true, outline: false });
    const [r, g, b] = px(d, w, 1, 1);
    expect(r / g).toBeCloseTo(200 / 90, 1); expect(g / b).toBeCloseTo(3, 0);
    const y = (c: number[]) => (c[0] * 299 + c[1] * 587 + c[2] * 114) / 1000, y0 = y([200, 90, 30]);
    expect(Math.abs(y([r, g, b]) - y0)).toBeLessThan(0.1 * 255); // 한 톤 단계 안
  });

  test("가장 어두운 톤은 완전 검정보다 살짝 위 — 거의 검정은 곱할 수 없어 바닥 톤으로 올린다", () => {
    const w = 5, h = 5, d = img(w, h, (x, y) => (x >= 1 && x <= 3 && y >= 1 && y <= 3 ? [0, 0, 0, 255] : [0, 0, 0, 0]));
    dotPass(d, w, h, { keep: true, outline: "in" });
    expect(px(d, w, 2, 2)[0]).toBeGreaterThan(10);
  });

  test("끄면(기본) 밝기를 안 건드린다", () => {
    const w = 3, h = 3, d = img(w, h, () => [0, 0, 0, 255]);
    dotPass(d, w, h, { outline: false });
    expect(px(d, w, 1, 1)).toEqual([0, 0, 0, 255]);
  });
});

describe("윤곽선", () => {
  test("빈 칸이 위·아래·왼·오른쪽 중 칠한 칸에 닿으면 그 칸 색을 어둡게 한 색 한 칸 — 대각선은 두르지 않는다", () => {
    const w = 7, h = 7, d = img(w, h, block);
    dotPass(d, w, h, { outline: true });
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
    dotPass(d, w, h, { outline: true });
    expect(px(d, w, 1, 1).slice(0, 3)).toEqual([40, 0, 40]); // ((200+0)/2, 0, (0+200)/2) × 0.4
  });

  test("꺼 두면 두르지 않는다", () => {
    const w = 7, h = 7, d = img(w, h, block);
    dotPass(d, w, h, { outline: false });
    expect(px(d, w, 1, 3)[3]).toBe(0);
  });

  test("옅은 체커 칸(그림자)엔 윤곽선을 두르지 않는다 — 한 겹 두르면 체커가 꽉 찬 덩어리가 된다", () => {
    const w = 8, h = 4, d = img(w, h, (x, y) => ((x + y) & 1 ? [0, 0, 0, 0] : [30, 20, 40, 60]));
    dotPass(d, w, h, { outline: true });
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if ((x + y) & 1) expect(px(d, w, x, y)[3]).toBe(0);
  });
});

describe("안쪽 윤곽선(기본)", () => {
  /** 3×3 칸 몸통 하나(200,100,50) — 바깥 7×7 칸 */
  const body = (w = 7, h = 7) => img(w, h, (x, y) => (x >= 2 && x <= 4 && y >= 2 && y <= 4 ? [200, 100, 50, 255] : [0, 0, 0, 0]));

  test("실루엣이 커지지 않는다: 칠한 칸의 자리는 윤곽선을 끈 것과 똑같다(바깥 방식은 한 줄 늘어난다)", () => {
    const alphas = (o: boolean | "in" | "out") => { const d = body(); dotPass(d, 7, 7, { outline: o }); return Array.from({ length: 49 }, (_, p) => d[p * 4 + 3]); };
    expect(alphas("in")).toEqual(alphas(false));
    expect(alphas("out")).not.toEqual(alphas(false));
    expect(alphas("out").filter((a) => a > 0).length).toBeGreaterThan(alphas("in").filter((a) => a > 0).length);
  });

  test("가장자리 칸(위·아래·왼·오른쪽 중 빈 칸에 닿는 칠한 칸)이 어두워지고, 안쪽 칸은 그대로 — 코트 색과 상관없이 크기가 같다", () => {
    for (const col of [[200, 100, 50], [12, 10, 14], [240, 235, 225]]) {
      const d = img(7, 7, (x, y) => (x >= 2 && x <= 4 && y >= 2 && y <= 4 ? [col[0], col[1], col[2], 255] : [0, 0, 0, 0]));
      dotPass(d, 7, 7, { outline: "in" });
      expect(px(d, 7, 3, 3)).toEqual([col[0], col[1], col[2], 255]); // 가운데(안쪽)
      expect(px(d, 7, 2, 3).slice(0, 3)).toEqual(col.map((v) => Math.round(v * 0.4))); // 왼쪽 가장자리
      expect(px(d, 7, 2, 2).slice(0, 3)).toEqual(col.map((v) => Math.round(v * 0.4))); // 모서리도
      expect(px(d, 7, 1, 3)[3]).toBe(0); // 바깥 빈 칸은 그대로 비어 있다
    }
  });

  test("한 칸 두께의 선·끝(수염·귀 끝)은 원래 색 그대로 — 통째로 윤곽색이 되어 사라지지 않는다", () => {
    // 가로로 5칸 긴 한 칸 두께 선 + 한 칸 두께 세로 선
    const d = img(9, 9, (x, y) => ((y === 3 && x >= 1 && x <= 7) || (x === 4 && y >= 3 && y <= 7) ? [180, 180, 190, 255] : [0, 0, 0, 0]));
    dotPass(d, 9, 9, { outline: "in" });
    for (const [x, y] of [[2, 3], [6, 3], [4, 5], [4, 6]]) expect(px(d, 9, x, y)).toEqual([180, 180, 190, 255]); // 선 가운데
    expect(px(d, 9, 1, 3)).toEqual([180, 180, 190, 255]); // 선 끝(세 쪽이 빔)
    expect(px(d, 9, 4, 7)).toEqual([180, 180, 190, 255]);
  });

  test("몸 안쪽 경계(눈 같은 칠한 칸끼리의 경계)는 안 건드린다 — 실루엣 가장자리만", () => {
    const d = img(7, 7, (x, y) => (x >= 1 && x <= 5 && y >= 1 && y <= 5 ? (x === 3 && y === 3 ? [250, 220, 60, 255] : [30, 28, 34, 255]) : [0, 0, 0, 0]));
    dotPass(d, 7, 7, { outline: "in" });
    expect(px(d, 7, 3, 3)).toEqual([250, 220, 60, 255]); // 눈(안쪽 다른 색 칸)
    expect(px(d, 7, 2, 3)).toEqual([30, 28, 34, 255]); // 눈 옆 칸(안쪽)
  });

  test("옅은 반투명 점 칸은 윤곽선에 안 섞이고, 끄면(false·undefined) 아무 칸도 안 바뀐다", () => {
    const d0 = body(), d1 = body();
    dotPass(d0, 7, 7, {}); dotPass(d1, 7, 7, { outline: false });
    expect([...d0]).toEqual([...d1]);
  });
});

describe("중간 윤곽선(기본)", () => {
  const body = (w = 7, h = 7) => img(w, h, (x, y) => (x >= 2 && x <= 4 && y >= 2 && y <= 4 ? [200, 100, 50, 255] : [0, 0, 0, 0]));
  const alphas = (o: boolean | "in" | "mid" | "out", w = 7, h = 7) => { const d = body(w, h); dotPass(d, w, h, { outline: o }); return d; };

  test("위·왼쪽은 그대로 두고 아래·오른쪽에만 한 줄 — 실루엣이 한쪽만 한 칸 커진다(바깥은 양쪽, 안쪽은 안 커진다)", () => {
    const bbox = (d: Uint8ClampedArray) => { let x0 = 99, x1 = -1, y0 = 99, y1 = -1; for (let y = 0; y < 7; y++) for (let x = 0; x < 7; x++) if (d[(y * 7 + x) * 4 + 3]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } return [x0, x1, y0, y1]; };
    expect(bbox(alphas(false))).toEqual([2, 4, 2, 4]);
    expect(bbox(alphas("in"))).toEqual([2, 4, 2, 4]);
    expect(bbox(alphas("mid"))).toEqual([2, 5, 2, 5]); // 오른쪽·아래로만 한 칸
    expect(bbox(alphas("out"))).toEqual([1, 5, 1, 5]); // 양쪽 한 칸씩
  });

  test("색: 위·왼쪽 가장자리 칠한 칸은 윤곽색(×0.4), 아래·오른쪽 가장자리 칠한 칸은 원래 색, 그 바깥 한 줄은 윤곽색 — 안쪽은 그대로", () => {
    const d = alphas("mid");
    expect(px(d, 7, 2, 2).slice(0, 3)).toEqual([80, 40, 20]); // 왼쪽 위 모서리(안쪽 윤곽)
    expect(px(d, 7, 2, 3).slice(0, 3)).toEqual([80, 40, 20]); // 왼쪽 가장자리
    expect(px(d, 7, 3, 2).slice(0, 3)).toEqual([80, 40, 20]); // 위쪽 가장자리
    expect(px(d, 7, 4, 3)).toEqual([200, 100, 50, 255]); // 오른쪽 가장자리(바깥 윤곽이 따로 붙으니 원래 색)
    expect(px(d, 7, 3, 4)).toEqual([200, 100, 50, 255]); // 아래쪽 가장자리
    expect(px(d, 7, 3, 3)).toEqual([200, 100, 50, 255]); // 안
    expect(px(d, 7, 5, 3)).toEqual([80, 40, 20, 255]); // 오른쪽 바깥 한 줄
    expect(px(d, 7, 3, 5)).toEqual([80, 40, 20, 255]); // 아래 바깥 한 줄
    expect(px(d, 7, 1, 3)[3]).toBe(0); expect(px(d, 7, 3, 1)[3]).toBe(0); // 위·왼쪽 바깥은 비어 있다
  });

  test("한 칸 두께의 선·끝은 안쪽 윤곽색이 안 되고 원래 색 그대로(수염·귀 끝이 사라지지 않는다) — 아래·오른쪽에 한 줄만 붙는다", () => {
    const d = img(9, 9, (x, y) => (y === 3 && x >= 1 && x <= 7 ? [180, 180, 190, 255] : [0, 0, 0, 0]));
    dotPass(d, 9, 9, { outline: "mid" });
    for (const x of [1, 3, 5, 7]) expect(px(d, 9, x, 3)).toEqual([180, 180, 190, 255]);
    expect(px(d, 9, 4, 4)[3]).toBe(255); // 아래 한 줄
    expect(px(d, 9, 4, 2)[3]).toBe(0); // 위는 비어 있다
  });

  test("몸 안쪽 경계(눈 같은 다른 색 칸)는 안 건드린다", () => {
    const d = img(9, 9, (x, y) => (x >= 2 && x <= 6 && y >= 2 && y <= 6 ? (x === 4 && y === 4 ? [250, 220, 60, 255] : [30, 28, 34, 255]) : [0, 0, 0, 0]));
    dotPass(d, 9, 9, { outline: "mid" });
    expect(px(d, 9, 4, 4)).toEqual([250, 220, 60, 255]);
    expect(px(d, 9, 3, 4)).toEqual([30, 28, 34, 255]);
  });

  test("코트 색과 상관없이 실루엣 크기가 같다(검은 털도 밝은 털도 아래·오른쪽 한 칸)", () => {
    for (const col of [[12, 10, 14], [200, 100, 50], [240, 235, 225]]) {
      const d = img(7, 7, (x, y) => (x >= 2 && x <= 4 && y >= 2 && y <= 4 ? [col[0], col[1], col[2], 255] : [0, 0, 0, 0]));
      dotPass(d, 7, 7, { outline: "mid" });
      expect([...d].filter((_, i) => i % 4 === 3 && d[i] > 0).length).toBe(9 + 3 + 3); // 몸 3×3 + 아래 3 + 오른쪽 3
    }
  });
});

describe("고양이처럼 안티앨리어싱된 가장자리에도 윤곽선이 붙는다(네 단계 모두)", () => {
  /** 5×5 칸 몸통의 가장자리에 알파가 90·170 인 부분 투명 한 겹이 둘린 실루엣(고양이 가장자리처럼) */
  const cat = (w = 11, h = 11) => img(w, h, (x, y) => {
    const dx = Math.max(2 - x, x - 8, 0), dy = Math.max(2 - y, y - 8, 0), r = Math.max(dx, dy);
    return r === 0 ? [200, 100, 50, 255] : r === 1 ? [200, 100, 50, (x + y) % 2 ? 170 : 90] : [0, 0, 0, 0];
  });
  const solid = (d: Uint8ClampedArray, w: number) => [...d].filter((_, i) => i % 4 === 3 && d[i] > 0).length;

  test("끔이 아니면 몸의 가장자리가 윤곽색(원래 색 × 0.4)을 띤다 — 안쪽·중간·바깥 모두, 안티앨리어싱 가장자리여도", () => {
    for (const mode of ["in", "mid", "out"] as const) {
      const d = cat(); dotPass(d, 11, 11, { outline: mode });
      const dark = [...Array(121).keys()].filter((p) => d[p * 4 + 3] === 255 && d[p * 4] <= 90 && d[p * 4 + 1] <= 45).length;
      expect(dark).toBeGreaterThan(8); // 윤곽선 칸이 여럿 있다
    }
    const off = cat(); dotPass(off, 11, 11, { outline: false });
    expect([...Array(121).keys()].filter((p) => off[p * 4 + 3] === 255 && off[p * 4] <= 90).length).toBe(0);
  });

  test("물건(꽉 찬 칸 실루엣)과 같은 규칙: 두 경우 모두 중간은 아래·오른쪽에 한 줄이 늘고, 안쪽은 몸이 안 커진다", () => {
    const solidBody = () => img(11, 11, (x, y) => (x >= 2 && x <= 8 && y >= 2 && y <= 8 ? [200, 100, 50, 255] : [0, 0, 0, 0]));
    for (const mk of [cat, solidBody]) {
      const off = mk(), mid = mk(), inn = mk();
      dotPass(off, 11, 11, { outline: false }); dotPass(mid, 11, 11, { outline: "mid" }); dotPass(inn, 11, 11, { outline: "in" });
      expect(solid(inn, 11)).toBe(solid(off, 11));
      expect(solid(mid, 11)).toBeGreaterThan(solid(off, 11));
    }
  });
});
