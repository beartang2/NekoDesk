import { describe, expect, test } from "vitest";
import { DOT_CSS, LVA, STEPS, alphaPass, dissolve, dotPass, dotSize, type DotMem } from "./pixel-render";

/**
 * 도트 렌더(사용자 결정 2026-12-17 — 렌더 방식만 바꿔 도트 아트처럼): 엔진이 그린 픽셀을 알파 정리 → 톤 → 윤곽선으로 바꾼다.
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
  test("한 칸은 3 CSS px 한 가지(설정은 켜기/끄기뿐) — 늘 기기 픽셀의 정수배(레티나 2배·3배·1배): 반 칸 어긋나면 칸 너비가 들쭉날쭉하다", () => {
    expect(DOT_CSS).toBe(3);
    for (const dpr of [1, 1.5, 2, 3]) expect(Number.isInteger(Math.round(dotSize(dpr) * dpr * 1e6) / 1e6)).toBe(true);
    expect(dotSize(2) * 2).toBe(6); // 레티나
    expect(dotSize(1)).toBe(3); // 1배
    expect(dotSize(0)).toBe(3); // 배율을 모르면 1배로
  });
});

describe("알파 정리", () => {
  test("불투명 몸에서 두 칸 안의 번진 겹은 예전처럼 끊는다: 알파 96 이상은 꽉 채우고, 그 아래는 비운다(번진 그림자가 반투명 테로 남지 않는다)", () => {
    const w = 8, h = 4, d = img(w, h, (x) => [10, 10, 10, [255, 200, 120, 0, 0, 0, 0, 0][x]]), e = img(w, h, (x) => [10, 10, 10, [255, 80, 40, 0, 0, 0, 0, 0][x]]);
    alphaPass(d, w, h); alphaPass(e, w, h);
    for (let i = 3; i < d.length; i += 4) { expect([0, 255]).toContain(d[i]); expect([0, 255]).toContain(e[i]); }
    expect([0, 1, 2, 3].map((x) => px(d, w, x, 1)[3])).toEqual([255, 255, 255, 0]); // 200·120 = 96 위
    expect([0, 1, 2, 3].map((x) => px(e, w, x, 1)[3])).toEqual([255, 0, 0, 0]); // 옅은 번짐(80·40)은 비운다
  });

  test("불투명 몸에서 두 칸 넘게 뻗은 완만한 번짐은 제 단의 반투명으로 이어진다(가는 반투명과 같은 규칙)", () => {
    const w = 8, h = 4, d = img(w, h, (x) => [10, 10, 10, [255, 200, 120, 60, 30, 0, 0, 0][x]]);
    alphaPass(d, w, h);
    expect([0, 1, 2, 3, 4, 5].map((x) => px(d, w, x, 1)[3])).toEqual([255, 255, 255, 43, 43, 0]);
  });

  test("가는 반투명 띠(물웅덩이·빗줄기)는 꽉 채우지 않고 제 단의 반투명으로 — 한 칸 두께여도, 두 칸 두께의 옅은 겹이 있어도", () => {
    // 한 칸 두께의 가로 띠(알파 150 → 4단 170) · 세로 띠(알파 110 → 3단 128) · 두 칸 두께(위 150·아래 60: 옅은 겹도 제 단 1단 43 — 불투명 막대로 남지 않는다)
    const w = 16, h = 12, d = img(w, h, (x, y) => (y === 2 && x >= 2 && x <= 9 ? [120, 170, 230, 150] : x === 13 && y >= 1 && y <= 6 ? [120, 170, 230, 110] : y === 8 && x >= 2 && x <= 9 ? [120, 170, 230, 150] : y === 9 && x >= 2 && x <= 9 ? [120, 170, 230, 60] : [0, 0, 0, 0]));
    alphaPass(d, w, h);
    for (let x = 2; x <= 9; x++) { expect(px(d, w, x, 2)).toEqual([120, 170, 230, 170]); expect(px(d, w, x, 8)[3]).toBe(170); expect(px(d, w, x, 9)[3]).toBe(43); }
    // 두 겹의 아래 겹이 짙어도(알파 200·140) 둘 다 반투명 — 예전엔 아래 겹이 꽉 찬 어두운 줄이 됐다
    const two = img(w, h, (x, y) => (y === 4 && x >= 2 && x <= 9 ? [120, 170, 230, 140] : y === 5 && x >= 2 && x <= 9 ? [40, 60, 110, 200] : [0, 0, 0, 0]));
    dotPass(two, w, h);
    expect([...two].filter((v, i) => i % 4 === 3 && v === 255).length).toBe(0);
    for (let y = 1; y <= 6; y++) expect(px(d, w, 13, y)[3]).toBe(128);
    // 윤곽선까지: 반투명 띠가 어두운 막대가 되지 않는다(불투명 칸이 하나도 없다)
    const e = img(w, h, (x, y) => (y === 2 && x >= 2 && x <= 9 ? [120, 170, 230, 150] : [0, 0, 0, 0]));
    dotPass(e, w, h);
    expect([...e].filter((v, i) => i % 4 === 3 && v === 255).length).toBe(0);
  });

  test("홀로 선 옅은 칸·알파가 들쭉날쭉한 가는 선은 예전 그대로(96 이상 꽉 채움, 아니면 비움) — 가는 불투명 선이 흐려지지 않는다", () => {
    const w = 12, h = 5, al = [200, 120, 210, 100, 190, 60, 180, 130]; // 이웃끼리 28 넘게 다르다
    const d = img(w, h, (x, y) => (y === 2 && x >= 2 && x <= 9 ? [90, 60, 40, al[x - 2]] : [0, 0, 0, 0]));
    alphaPass(d, w, h);
    expect([2, 3, 4, 5, 6, 7, 8, 9].map((x) => px(d, w, x, 2)[3])).toEqual([255, 255, 255, 255, 255, 0, 255, 255]);
  });

  test("평평한 옅은 면(그림자·입자 꼬리)은 점이 아니라 납작한 반투명 면 — 알파를 6등분한 단 하나로 모든 칸이 같다. 0.08 미만은 생략", () => {
    expect(STEPS).toBe(6); expect(LVA).toEqual([0, 43, 85, 128, 170, 213, 255]);
    const w = 16, h = 16, cells = (a: number) => { const d = img(w, h, () => [20, 14, 24, a]); alphaPass(d, w, h); return d; };
    for (const [a, want] of [[46, 43], [82, 85], [128, 128], [190, 170], [225, 213]] as const) { // 그림자 밝은 0.18·어두운 0.32 → 1·2단
      const d = cells(a), al = new Set([...d].filter((_, i) => i % 4 === 3));
      expect([...al]).toEqual([want]); // 구멍·점 없이 전부 한 값
      expect(px(d, w, 5, 5).slice(0, 3)).toEqual([20, 14, 24]); // 색은 그대로
    }
    expect(new Set([...cells(18)].filter((_, i) => i % 4 === 3))).toEqual(new Set([0])); // 맨 아래 단의 반 미만은 비운다
    expect(new Set([...cells(23)].filter((_, i) => i % 4 === 3))).toEqual(new Set([43]));
    expect(new Set([...cells(240)].filter((_, i) => i % 4 === 3))).toEqual(new Set([255])); // 맨 위 단 위는 불투명
  });

  test("알파가 오를수록 단도 오르기만 한다(페이드가 거꾸로 가거나 한꺼번에 튀지 않는다): 0..255 훑으면 0 → 다섯 단 → 255", () => {
    const w = 8, h = 8, seen: number[] = [];
    for (let a = 0; a <= 255; a++) { const d = img(w, h, () => [200, 90, 40, a]); alphaPass(d, w, h); seen.push(px(d, w, 4, 4)[3]); }
    for (let i = 1; i < seen.length; i++) expect(seen[i]).toBeGreaterThanOrEqual(seen[i - 1]);
    expect([...new Set(seen)]).toEqual([0, 43, 85, 128, 170, 213, 255]);
  });

  test("반투명 면의 가장자리 칸은 면과 같은 단으로 — 칸의 절반 이상 덮였을 때만 남는다(면이 칸 모양으로 또렷하게 끝난다), 불투명한 가장자리로 안 번진다", () => {
    const w = 14, h = 8, cov = (x: number) => (x === 3 ? 0.7 : x === 10 ? 0.3 : 1); // 면 가로 4..9, 양 옆 한 겹은 부분 덮임
    const d = img(w, h, (x, y) => (x >= 3 && x <= 10 && y >= 2 && y <= 5 ? [30, 20, 40, Math.round(46 * cov(x))] : [0, 0, 0, 0]));
    alphaPass(d, w, h);
    expect(px(d, w, 5, 3)[3]).toBe(43);
    expect(px(d, w, 3, 3)[3]).toBe(43); // 0.7 덮임 = 남는다, 면과 같은 단
    expect(px(d, w, 10, 3)[3]).toBe(0); // 0.3 덮임 = 비운다
    for (let i = 3; i < d.length; i += 4) expect([0, 43]).toContain(d[i]);
    // 알파 0.5 면의 가장자리(알파 100 = EDGE 위)도 불투명으로 번지지 않는다
    const e = img(w, h, (x, y) => (x >= 3 && x <= 10 && y >= 2 && y <= 5 ? [30, 20, 40, x === 3 || x === 10 ? 100 : 128] : [0, 0, 0, 0]));
    alphaPass(e, w, h);
    expect(new Set([...e].filter((_, i) => i % 4 === 3))).toEqual(new Set([0, 128]));
  });

  test("불투명한 것의 가장자리는 면으로 번지지 않는다: 불투명 몸 곁의 옅은 칸은 예전 그대로(알파 96 이상 꽉 채움, 아니면 비움)", () => {
    const w = 9, h = 7, d = img(w, h, (x, y) => (x >= 2 && x <= 5 && y >= 1 && y <= 5 ? [200, 100, 50, 255] : x === 6 && y >= 1 && y <= 5 ? [200, 100, 50, 150] : x === 7 && y >= 1 && y <= 5 ? [200, 100, 50, 60] : [0, 0, 0, 0]));
    alphaPass(d, w, h);
    expect(px(d, w, 6, 3)[3]).toBe(255); expect(px(d, w, 7, 3)[3]).toBe(0);
    expect(new Set([...d].filter((_, i) => i % 4 === 3))).toEqual(new Set([0, 255]));
  });

  test("정지한 반투명은 가만히: 같은 알파로 거듭 변환해도 같은 면", () => {
    const w = 16, h = 16, run = () => { const d = img(w, h, () => [20, 14, 24, 90]); alphaPass(d, w, h); return [...d]; };
    expect(run()).toEqual(run());
  });

  test("알파가 조금씩 흔들려도 단 경계 칸이 오락가락하지 않는다 — 지난 프레임의 단을 기억(mem)하면 경계에서 한 번만 바뀐다", () => {
    const w = 8, h = 8, run = (a: number, mem?: DotMem) => { const d = img(w, h, () => [20, 14, 24, a]); alphaPass(d, w, h, mem); return px(d, w, 4, 4)[3]; };
    const seq = [60, 67, 61, 66, 62, 68, 63, 65, 64, 66]; // 1단과 2단 경계(63.75) 둘레에서 ±4 흔들림
    const mem: DotMem = { lv: null, w: 0, h: 0 }, withMem = seq.map((a) => run(a, mem)), without = seq.map((a) => run(a));
    const flips = (v: number[]) => v.slice(1).filter((x, i) => x !== v[i]).length;
    expect(flips(without)).toBeGreaterThan(4); // 기억이 없으면 거의 매 프레임 바뀐다
    expect(flips(withMem)).toBeLessThanOrEqual(1); // 있으면 처음 한 번 정도
    // 경계를 충분히 넘으면(히스테리시스 밖) 바뀐다
    expect(run(90, mem)).toBe(85); expect(run(40, mem)).toBe(43);
  });

  test("페이드 중인 물건의 가장자리 칸도 단 경계에서 오락가락하지 않는다 (면과 같은 단을 기억)", () => {
    const w = 12, h = 8, mem: DotMem = { lv: null, w: 0, h: 0 }, kept: number[] = [];
    for (const cover of [0.52, 0.48, 0.53, 0.47, 0.51, 0.49, 0.52, 0.48]) { // 반 칸 둘레에서 흔들리는 가장자리 칸
      const d = img(w, h, (x, y) => (x >= 3 && x <= 8 && y >= 2 && y <= 5 ? [30, 20, 40, x === 3 ? Math.round(128 * cover) : 128] : [0, 0, 0, 0]));
      alphaPass(d, w, h, mem); kept.push(px(d, w, 3, 3)[3]);
    }
    expect(kept.slice(1).filter((x, i) => x !== kept[i]).length).toBeLessThanOrEqual(1);
  });

  test("가는 수염이 한 칸만 살아남은 점은 지운다 — 이웃이 있는 칸은 그대로", () => {
    const w = 7, h = 5, d = img(w, h, (x, y) => (x === 1 && y === 1 ? [200, 200, 200, 255] : x === 4 && y === 2 ? [90, 90, 90, 255] : x === 5 && y === 2 ? [90, 90, 90, 255] : [0, 0, 0, 0]));
    alphaPass(d, w, h);
    expect(px(d, w, 1, 1)[3]).toBe(0); // 홀로 남은 점
    expect([px(d, w, 4, 2)[3], px(d, w, 5, 2)[3]]).toEqual([255, 255]); // 둘이 붙은 점은 남는다
  });
});

describe("맨 아래 단 밑에서 졸아들며 사라진다", () => {
  test("실효 알파가 0.145 이상이면 그대로, 그 밑으론 크기가 매끈히 줄어 0.075 에서 0 — 비움 문턱(알파 21 = 0.082)에선 한 칸도 안 남는다", () => {
    expect(dissolve(0.18)).toBe(1); expect(dissolve(0.32)).toBe(1);
    expect(dissolve(0.075)).toBe(0); expect(dissolve(0)).toBe(0);
    expect(dissolve(21 / 255)).toBeLessThan(0.05);
    let prev = -1; for (let a = 0; a <= 0.2; a += 0.005) { const v = dissolve(a); expect(v).toBeGreaterThanOrEqual(prev); prev = v; }
  });
  test("그림자 알파(밝은 0.18·어두운 0.32 × 높이 배율 k)를 훑으면 그림자 크기는 줄기만 하고(끊김 없이) 알파 단은 한 단씩만 내려간다", () => {
    for (const base of [0.18, 0.32]) {
      const ks = Array.from({ length: 76 }, (_, i) => 1 - i * 0.01);
      const sizes = ks.map((k) => dissolve(base * k)), levels = ks.map((k) => { const w = 12, d = new Uint8ClampedArray(w * w * 4); for (let i = 0; i < w * w; i++) d.set([0, 0, 0, Math.round(255 * base * k)], i * 4); alphaPass(d, w, w); return d[(6 * w + 6) * 4 + 3]; });
      for (let i = 1; i < ks.length; i++) { expect(sizes[i]).toBeLessThanOrEqual(sizes[i - 1]); expect(levels[i]).toBeLessThanOrEqual(levels[i - 1]); }
      for (let i = 0; i < ks.length; i++) if (levels[i] === 0) expect(sizes[i]).toBeLessThan(0.06); // 알파가 비워지는 때엔 이미 거의 0
    }
  });
});

describe("색은 그대로", () => {
  test("알파 정리는 불투명 칸의 색·밝기를 안 건드린다(톤을 끊지 않는다)", () => {
    const w = 3, h = 3, d = img(w, h, () => [0, 0, 0, 255]);
    alphaPass(d, w, h);
    expect(px(d, w, 1, 1)).toEqual([0, 0, 0, 255]);
    const e = img(w, h, () => [200, 90, 30, 255]);
    alphaPass(e, w, h);
    expect(px(e, w, 1, 1)).toEqual([200, 90, 30, 255]);
  });
});

describe("윤곽선(늘 두른다 — 위·왼쪽 안쪽, 아래·오른쪽 바깥)", () => {
  /** 3×3 칸 몸통 하나(200,100,50) — 바깥 7×7 칸 */
  const body = (w = 7, h = 7) => img(w, h, (x, y) => (x >= 2 && x <= 4 && y >= 2 && y <= 4 ? [200, 100, 50, 255] : [0, 0, 0, 0]));
  /** on = 윤곽선까지(dotPass), 아니면 알파 정리만(alphaPass — 윤곽선 앞 단계의 모습) */
  const run = (on: boolean, w = 7, h = 7) => { const d = body(w, h); if (on) dotPass(d, w, h); else alphaPass(d, w, h); return d; };
  const bbox = (d: Uint8ClampedArray) => { let x0 = 99, x1 = -1, y0 = 99, y1 = -1; for (let y = 0; y < 7; y++) for (let x = 0; x < 7; x++) if (d[(y * 7 + x) * 4 + 3]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } return [x0, x1, y0, y1]; };

  test("알파 정리만으론(윤곽선 앞) 아무 칸도 안 바뀐다 — 윤곽선은 그다음 단계가 두른다", () => {
    expect(px(run(false), 7, 1, 3)[3]).toBe(0);
    expect(px(run(false), 7, 2, 3)).toEqual([200, 100, 50, 255]);
  });

  test("위·왼쪽은 그대로 두고 아래·오른쪽에만 한 줄 — 실루엣이 한쪽만 한 칸 커진다", () => {
    expect(bbox(run(false))).toEqual([2, 4, 2, 4]);
    expect(bbox(run(true))).toEqual([2, 5, 2, 5]); // 오른쪽·아래로만 한 칸
  });

  test("색: 위·왼쪽 가장자리 칠한 칸은 윤곽색(×0.4), 아래·오른쪽 가장자리 칠한 칸은 원래 색, 그 바깥 한 줄은 윤곽색 — 안쪽은 그대로", () => {
    const d = run(true);
    expect(px(d, 7, 2, 2).slice(0, 3)).toEqual([80, 40, 20]); // 왼쪽 위 모서리(안쪽 윤곽)
    expect(px(d, 7, 2, 3).slice(0, 3)).toEqual([80, 40, 20]); // 왼쪽 가장자리
    expect(px(d, 7, 3, 2).slice(0, 3)).toEqual([80, 40, 20]); // 위쪽 가장자리
    expect(px(d, 7, 4, 3)).toEqual([200, 100, 50, 255]); // 오른쪽 가장자리(바깥 윤곽이 따로 붙으니 원래 색)
    expect(px(d, 7, 3, 4)).toEqual([200, 100, 50, 255]); // 아래쪽 가장자리
    expect(px(d, 7, 3, 3)).toEqual([200, 100, 50, 255]); // 안
    expect(px(d, 7, 5, 3)).toEqual([80, 40, 20, 255]); // 오른쪽 바깥 한 줄
    expect(px(d, 7, 3, 5)).toEqual([80, 40, 20, 255]); // 아래 바깥 한 줄
    expect(px(d, 7, 5, 5)[3]).toBe(0); // 대각선은 두르지 않는다
    expect(px(d, 7, 1, 3)[3]).toBe(0); expect(px(d, 7, 3, 1)[3]).toBe(0); // 위·왼쪽 바깥은 비어 있다
  });

  test("바깥 한 줄 색은 위·왼쪽 이웃 칸 색의 평균을 어둡게 — 색을 박아 두지 않는다", () => {
    // (3,3) 은 빈 칸: 위에는 빨강 덩어리(2×3), 왼쪽에는 파랑 덩어리(3×2)가 닿는다(둘 다 두 칸 두께)
    const w = 6, h = 6, d = img(w, h, (x, y) => (x >= 3 && x <= 4 && y <= 2 ? [200, 0, 0, 255] : x <= 2 && y >= 3 && y <= 4 ? [0, 0, 200, 255] : [0, 0, 0, 0]));
    dotPass(d, w, h);
    expect(px(d, w, 3, 3)).toEqual([40, 0, 40, 255]); // ((200+0)/2, 0, (0+200)/2) × 0.4
  });

  test("한 칸 두께의 선·끝은 안쪽 윤곽색이 안 되고 원래 색 그대로(수염·귀 끝이 사라지지 않는다) — 바깥 줄도 안 붙는다(제 굵기보다 윤곽선이 커지지 않게)", () => {
    const d = img(9, 9, (x, y) => (y === 3 && x >= 1 && x <= 7 ? [180, 180, 190, 255] : [0, 0, 0, 0]));
    dotPass(d, 9, 9);
    for (const x of [1, 3, 5, 7]) expect(px(d, 9, x, 3)).toEqual([180, 180, 190, 255]);
    expect([...d].filter((v, i) => i % 4 === 3 && v > 0).length).toBe(7); // 선 그대로 — 아래·오른쪽 끝에 붙은 칸이 없다
    // 세로 선도 같다
    const v = img(9, 9, (x, y) => (x === 4 && y >= 1 && y <= 7 ? [180, 180, 190, 255] : [0, 0, 0, 0]));
    dotPass(v, 9, 9);
    for (const y of [1, 3, 5, 7]) expect(px(v, 9, 4, y)).toEqual([180, 180, 190, 255]);
    expect([...v].filter((x, i) => i % 4 === 3 && x > 0).length).toBe(7);
  });

  test("작은 입자(한 칸·대각선으로만 닿은 칸들)에도 바깥 줄이 없고, 두 칸 두께부터 붙는다", () => {
    const one = img(7, 7, (x, y) => ((x === 2 && y === 2) || (x === 3 && y === 3) ? [250, 250, 250, 255] : [0, 0, 0, 0])); // 대각선 두 칸(서로 위·아래·옆 이웃이 아니다 — 홀로 남은 점으로 지워진다)
    dotPass(one, 7, 7);
    expect([...one].filter((v, i) => i % 4 === 3 && v > 0).length).toBe(0);
    const bar = img(8, 7, (x, y) => (y >= 2 && y <= 3 && x >= 1 && x <= 5 ? [250, 250, 250, 255] : [0, 0, 0, 0])); // 두 칸 두께 막대
    dotPass(bar, 8, 7);
    expect(px(bar, 8, 3, 4)[3]).toBe(255); expect(px(bar, 8, 6, 2)[3]).toBe(255); // 아래·오른쪽 한 줄
    // 몸의 아래 가장자리에 한 칸 튀어나온 돌기는 줄을 안 드리운다(돌기 양옆 아래는 그대로)
    const bump = img(8, 8, (x, y) => ((y >= 1 && y <= 3 && x >= 1 && x <= 5) || (x === 3 && y === 4) ? [200, 100, 50, 255] : [0, 0, 0, 0]));
    dotPass(bump, 8, 8);
    expect(px(bump, 8, 3, 5)[3]).toBe(0); expect(px(bump, 8, 2, 4)[3]).toBe(255); expect(px(bump, 8, 4, 4)[3]).toBe(255);
  });

  test("몸 안쪽 경계(눈 같은 다른 색 칸)는 안 건드린다", () => {
    const d = img(9, 9, (x, y) => (x >= 2 && x <= 6 && y >= 2 && y <= 6 ? (x === 4 && y === 4 ? [250, 220, 60, 255] : [30, 28, 34, 255]) : [0, 0, 0, 0]));
    dotPass(d, 9, 9);
    expect(px(d, 9, 4, 4)).toEqual([250, 220, 60, 255]);
    expect(px(d, 9, 3, 4)).toEqual([30, 28, 34, 255]);
  });

  test("코트 색과 상관없이 실루엣 크기가 같다(검은 털도 밝은 털도 아래·오른쪽 한 칸)", () => {
    for (const col of [[12, 10, 14], [200, 100, 50], [240, 235, 225]]) {
      const d = img(7, 7, (x, y) => (x >= 2 && x <= 4 && y >= 2 && y <= 4 ? [col[0], col[1], col[2], 255] : [0, 0, 0, 0]));
      dotPass(d, 7, 7);
      expect([...d].filter((_, i) => i % 4 === 3 && d[i] > 0).length).toBe(9 + 3 + 3); // 몸 3×3 + 아래 3 + 오른쪽 3
    }
  });

  test("옅은 반투명 면(그림자)엔 윤곽선을 두르지 않는다 — 면이 한 겹 커지거나 어두워지지 않는다", () => {
    const w = 12, h = 8, d = img(w, h, (x, y) => (x >= 3 && x <= 8 && y >= 2 && y <= 5 ? [30, 20, 40, 46] : [0, 0, 0, 0]));
    dotPass(d, w, h);
    expect(new Set([...d].filter((_, i) => i % 4 === 3))).toEqual(new Set([0, 43]));
    expect([...d].filter((_, i) => i % 4 === 3 && d[i] > 0).length).toBe(6 * 4);
    expect(px(d, w, 3, 2)).toEqual([30, 20, 40, 43]); // 모서리도 색 그대로
  });

  test("발이 선 그림자 위에는 윤곽선 한 줄이 얹힌다(그림자 칸을 덮어쓴다)", () => {
    const w = 12, h = 9, d = img(w, h, (x, y) => (x >= 2 && x <= 4 && y >= 1 && y <= 3 ? [200, 100, 50, 255] : x >= 1 && x <= 9 && y >= 3 && y <= 6 ? [30, 20, 40, 46] : [0, 0, 0, 0]));
    dotPass(d, w, h);
    expect(px(d, w, 3, 4)).toEqual([80, 40, 20, 255]); // 몸 아래 바깥 한 줄(그림자 자리)
    expect(px(d, w, 7, 5)).toEqual([30, 20, 40, 43]); // 먼 그림자는 그대로
  });
});

describe("페이드 중인 반투명 몸의 윤곽선은 알파에 비례해 옅다", () => {
  const body = (a: number) => { const d = img(9, 9, (x, y) => (x >= 3 && x <= 5 && y >= 3 && y <= 5 ? [200, 100, 50, a] : [0, 0, 0, 0])); dotPass(d, 9, 9); return d; };
  test("바깥 한 줄의 알파는 몸의 알파(단), 안쪽 윤곽 어둡기는 단에 비례 — 불투명으로 가는 끝에서 한꺼번에 튀지 않는다", () => {
    const at = (a: number) => { const d = body(a); return { line: px(d, 9, 6, 4)[3], inner: px(d, 9, 3, 3)[0], mid: px(d, 9, 4, 4)[3] }; };
    expect(at(255)).toEqual({ line: 255, inner: 80, mid: 255 });
    const hi = at(215), mid = at(128); // 5단·3단
    expect(hi.line).toBe(213); expect(hi.mid).toBe(213); expect(mid.line).toBe(128); expect(mid.mid).toBe(128);
    expect(hi.inner).toBeLessThan(mid.inner); expect(mid.inner).toBeLessThan(200); expect(hi.inner).toBeGreaterThanOrEqual(80);
    expect(at(46).line).toBe(0); expect(at(46).mid).toBe(43); // 1단은 그림자: 윤곽선 없음
  });
  test("알파를 훑으면 윤곽선 칸 수·밝기가 한 방향으로만 변한다(깜빡이지 않는다)", () => {
    let prev = -1;
    for (let a = 0; a <= 255; a += 5) { const al = px(body(a), 9, 6, 4)[3]; expect(al).toBeGreaterThanOrEqual(prev); prev = al; }
  });
});

describe("고양이처럼 안티앨리어싱된 가장자리에도 윤곽선이 붙는다", () => {
  /** 5×5 칸 몸통의 가장자리에 알파가 90·170 인 부분 투명 한 겹이 둘린 실루엣(고양이 가장자리처럼) */
  const cat = (w = 11, h = 11) => img(w, h, (x, y) => {
    const dx = Math.max(2 - x, x - 8, 0), dy = Math.max(2 - y, y - 8, 0), r = Math.max(dx, dy);
    return r === 0 ? [200, 100, 50, 255] : r === 1 ? [200, 100, 50, (x + y) % 2 ? 170 : 90] : [0, 0, 0, 0];
  });
  const solid = (d: Uint8ClampedArray) => [...d].filter((_, i) => i % 4 === 3 && d[i] > 0).length;

  test("켜면 몸의 가장자리가 윤곽색(원래 색 × 0.4)을 띤다 — 안티앨리어싱 가장자리여도. 윤곽선 앞 단계(알파 정리)엔 없다", () => {
    const d = cat(); dotPass(d, 11, 11);
    const dark = [...Array(121).keys()].filter((p) => d[p * 4 + 3] === 255 && d[p * 4] <= 90 && d[p * 4 + 1] <= 45).length;
    expect(dark).toBeGreaterThan(8); // 윤곽선 칸이 여럿 있다
    const off = cat(); alphaPass(off, 11, 11);
    expect([...Array(121).keys()].filter((p) => off[p * 4 + 3] === 255 && off[p * 4] <= 90).length).toBe(0);
  });

  test("물건(꽉 찬 칸 실루엣)과 같은 규칙: 두 경우 모두 아래·오른쪽에 한 줄이 는다", () => {
    const solidBody = () => img(11, 11, (x, y) => (x >= 2 && x <= 8 && y >= 2 && y <= 8 ? [200, 100, 50, 255] : [0, 0, 0, 0]));
    for (const mk of [cat, solidBody]) {
      const off = mk(), on = mk();
      alphaPass(off, 11, 11); dotPass(on, 11, 11);
      expect(solid(on)).toBeGreaterThan(solid(off));
    }
  });
});
