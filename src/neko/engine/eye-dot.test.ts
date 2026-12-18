import { describe, expect, test } from "vitest";
import { IRIS, LID, PUPIL, SHINE, eyeBox, eyeCells } from "./eye-dot";

/**
 * 도트 눈의 칸 계산(사용자 결정 2026-12-18): 눈을 칸 단위로 — 홍채 원·눈동자 덩어리·하이라이트 한 칸, 눈꺼풀은 세로줄마다 보이는 구간으로.
 * 감기고 뜨는 중간 모습이 한 번에 커지거나 줄지 않고(칸 수·폭이 줄기만), 다 감으면 ‿, 다 웃으면 ^
 */
const R = 2.6; // 한 칸 3px·기본 크기에서 눈 반지름(칸)
const draw = (rx: number, ry: number, lid: number, smile: number, pupil = 0.74, g: [number, number] = [0, 0]) => {
  const b = eyeBox(rx, ry, pupil), px = b.i0 + (b.w - b.pw) / 2 + g[0], py = b.j0 + (b.h - b.ph) / 2 + g[1];
  return { b, cells: eyeCells(rx, ry, b, lid, smile, px, py), px, py };
};
const grid = (cells: [number, number, number][]) => { const rows: string[] = []; for (let j = -4; j < 4; j++) { let s = ""; for (let i = -4; i < 4; i++) { const c = cells.find((q) => q[0] === i && q[1] === j); s += c ? "oP*L"[c[2]] : "."; } rows.push(s); } return rows.filter((r) => /[^.]/.test(r)); };
const width = (cells: [number, number, number][]) => new Set(cells.map((c) => c[0])).size;

describe("뜬 눈", () => {
  test("지름 6칸의 둥근 원(2·4·6·6·4·2), 가운데 4×4 눈동자(네 귀를 깎아 둥글게), 둘레에 홍채 한 칸, 하이라이트는 눈동자 안 왼쪽 위 한 칸", () => {
    expect(grid(draw(R, R, 0, 0).cells)).toEqual(["...oo...", "..oPPo..", ".oP*PPo.", ".oPPPPo.", "..oPPo..", "...oo..."]);
    const { b, cells } = draw(R, R, 0, 0);
    expect([b.w, b.h, b.pw, b.ph]).toEqual([6, 6, 4, 4]);
    expect(cells.filter((c) => c[2] === SHINE)).toHaveLength(1);
    expect(cells.filter((c) => c[2] === PUPIL)).toHaveLength(11); // 4×4 − 네 귀 − 하이라이트
    expect(cells.filter((c) => c[2] === IRIS)).toHaveLength(12);
  });

  test("눈동자는 가장 작아도 2×2칸 — 그때 하이라이트는 그 왼쪽 위 칸", () => {
    const { b, cells, px, py } = draw(R, R, 0, 0, 0.1);
    expect([b.pw, b.ph]).toEqual([2, 2]);
    expect(cells.filter((c) => c[2] === PUPIL).length + cells.filter((c) => c[2] === SHINE).length).toBe(4);
    expect(cells.find((c) => c[2] === SHINE)!.slice(0, 2)).toEqual([px, py]);
  });

  test("눈이 커지거나 작아져도(반지름 2~4칸) 눈동자는 가운데, 둘레에 홍채가 남는다", () => {
    for (const r of [2, 2.5, 3, 3.5, 4]) {
      const { b } = draw(r, r, 0, 0);
      expect(b.pw).toBeGreaterThanOrEqual(2); expect(b.w - b.pw).toBeGreaterThanOrEqual(2); expect((b.w - b.pw) % 2).toBe(0); expect((b.h - b.ph) % 2).toBe(0);
    }
  });

  test("시선: 눈동자를 한 칸 옮기면 하이라이트도 같이 — 늘 같은 간격", () => {
    const a = draw(R, R, 0, 0), b = draw(R, R, 0, 0, 0.74, [1, 0]);
    const sa = a.cells.find((c) => c[2] === SHINE)!, sb = b.cells.find((c) => c[2] === SHINE)!;
    expect([sb[0] - sa[0], sb[1] - sa[1]]).toEqual([1, 0]);
  });
});

describe("눈꺼풀", () => {
  test("감기는 동안(0→1) 칸 수와 폭이 줄기만 한다 — 한 번에 커지지 않고, 끝까지 한 칸도 안 남는 때가 없다", () => {
    let n = Infinity, w = Infinity;
    for (let t = 0; t <= 1.0001; t += 0.005) { const c = draw(R, R, t, 0).cells; expect(c.length).toBeLessThanOrEqual(n); expect(width(c)).toBeLessThanOrEqual(w); expect(c.length).toBeGreaterThan(0); n = c.length; w = width(c); }
  });

  test("다 감으면 가운데가 처진 ‿ 네 칸(양 끝이 한 칸 위) — 전부 눈꺼풀 끝 색", () => {
    const c = draw(R, R, 1, 0).cells;
    expect(grid(c)).toEqual(["..L..L..", "...LL..."]);
    expect(c.every((q) => q[2] === LID)).toBe(true);
  });

  test("웃음도 줄기만 하고, 다 웃으면 가운데가 솟은 ^ 네 칸(양 끝이 한 칸 아래)", () => {
    let n = Infinity, w = Infinity;
    for (let t = 0; t <= 1.0001; t += 0.005) { const c = draw(R, R, 0, t).cells; expect(c.length).toBeLessThanOrEqual(n); expect(width(c)).toBeLessThanOrEqual(w); expect(c.length).toBeGreaterThan(0); n = c.length; w = width(c); }
    expect(grid(draw(R, R, 0, 1).cells)).toEqual(["...LL...", "..L..L.."]);
  });

  test("반쯤 감으면 위에서부터 가려지고(가운데가 먼저), 0.7 쯤부터 보이는 맨 윗칸이 눈꺼풀 끝 색", () => {
    expect(grid(draw(R, R, 0.5, 0).cells)).toEqual([".oP..Po.", ".oPPPPo.", "..oPPo..", "...oo..."]);
    const c = draw(R, R, 0.75, 0).cells;
    for (const i of new Set(c.map((q) => q[0]))) { const col = c.filter((q) => q[0] === i).sort((a, b) => a[1] - b[1]); expect(col[0][2]).toBe(LID); }
  });

  test("위 눈꺼풀도 다 감기고 웃음도 가득이어도 눈이 사라지지 않는다(더 많이 닫힌 쪽으로)", () => {
    expect(draw(R, R, 1, 1).cells.length).toBe(4);
    expect(draw(R, R, 0.9, 1).cells.length).toBeGreaterThan(0);
  });
});

describe("고개를 돌릴 때(가로만 좁아진다)", () => {
  test("눈 폭이 6 → 4칸으로 줄어도 눈동자는 세로 4칸을 지킨다(2×2 로 작아지지 않는다), 가로는 최소 2칸. 거의 옆모습(2칸 폭)에서만 2×2", () => {
    for (const [rx, w, pw, ph] of [[2.6, 6, 4, 4], [2.0, 4, 2, 4], [1.4, 4, 2, 4], [0.8, 2, 2, 2]] as const) {
      const { b } = draw(rx, R, 0, 0);
      expect([b.w, b.pw, b.ph]).toEqual([w, pw, ph]);
    }
  });
  test("옆모습(가로가 거의 0)이면 그릴 칸이 없다 — 오류 없이 빈 목록", () => {
    const { b, cells } = draw(0.05, R, 0, 0);
    expect(b.w).toBe(0); expect(cells).toEqual([]);
  });
});
