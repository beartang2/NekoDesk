import { describe, expect, it } from "vitest";
import { eyeSliver, pixelate, pixelCell, pixelFine, pixelInner, PIXEL_LOOK } from "./pixelate";

/** w×h 투명 그림에 칠하는 도구 */
function canvas(w: number, h: number) {
  const data = new Uint8ClampedArray(w * h * 4);
  const set = (x: number, y: number, c: [number, number, number], a = 255) => { if (x < 0 || y < 0 || x >= w || y >= h) return; const p = (y * w + x) * 4; data[p] = c[0]; data[p + 1] = c[1]; data[p + 2] = c[2]; data[p + 3] = a; };
  const rect = (x0: number, y0: number, x1: number, y1: number, c: [number, number, number], a = 255) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) set(x, y, c, a); };
  const disc = (cx: number, cy: number, r: number, c: [number, number, number]) => { for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r * r) set(x, y, c); };
  return { data, width: w, height: h, set, rect, disc };
}
const RED: [number, number, number] = [220, 40, 40], BLUE: [number, number, number] = [40, 60, 220], FUR: [number, number, number] = [230, 220, 245], IRIS: [number, number, number] = [142, 197, 236], INK: [number, number, number] = [20, 18, 22];
/** 칸 (i, j)의 색 [r, g, b, a] */
const at = (r: ReturnType<typeof pixelate>, i: number, j: number) => Array.from(r.data.slice((j * r.cols + i) * 4, (j * r.cols + i) * 4 + 4));

describe("pixelate: 칸 색 고르기", () => {
  it("칸에 두 색이 걸치면 넓은 쪽 색을 그대로 쓴다(평균은 섞여 탁해진다)", () => {
    const c = canvas(16, 8); c.rect(0, 0, 16, 8, RED); c.rect(5, 0, 16, 8, BLUE); // 첫 칸(0~8px)은 빨강 5 : 파랑 3
    const mode = pixelate(c, { cell: 8, samples: 4 }), avg = pixelate(c, { cell: 8, samples: 4, pick: "avg" });
    expect(at(mode, 1, 1)).toEqual([...RED, 255]);
    expect(at(mode, 2, 1)).toEqual([...BLUE, 255]);
    const a = at(avg, 1, 1);
    expect(a[0]).toBeLessThan(RED[0] - 30); // 파랑이 섞였다
    expect(a[2]).toBeGreaterThan(RED[2] + 30);
  });

  it("steady: 음영이 번지는 면은 가까운 색을 한 무리로 세어 넓은 쪽이 이긴다 — 색이 잘게 갈려도 경계 칸이 안 뒤집힌다(액자 속지의 톱니)", () => {
    const c = canvas(5, 5); c.rect(0, 0, 2, 5, RED); for (let y = 0; y < 5; y++) c.rect(2, y, 5, y + 1, [246 - y * 9, 246 - y * 9, 246 - y * 9]); // 빨강 10 : 흰 음영 다섯 색 3씩(15)
    const white = (steady: boolean) => at(pixelate(c, { cell: 5, samples: 5, steady }), 1, 1)[1] > 200;
    expect(white(false)).toBe(false);
    expect(white(true)).toBe(true);
  });

  it("절반 넘게 덮인 칸만 몸이 된다 — 반투명 가장자리 없이 또렷하다", () => {
    const c = canvas(24, 8); c.rect(0, 0, 13, 8, RED); // 둘째 칸(8~16px)은 5/8 덮임, 셋째 칸은 빔
    const r = pixelate(c, { cell: 8, samples: 4 });
    expect(at(r, 2, 1)[3]).toBe(255);
    expect(at(r, 3, 1)[3]).toBe(0);
    expect(new Set(Array.from({ length: r.cols * r.rows }, (_, k) => r.data[k * 4 + 3]))).toEqual(new Set([0, 255]));
  });

  it("가까운 색 묶기: 번지는 색이 몇 가지 띠로 줄어든다", () => {
    const c = canvas(128, 8); for (let x = 0; x < 128; x++) c.rect(x, 0, x + 1, 8, [100 + x, 80, 160]); // 옆으로 번지는 색
    const count = (r: ReturnType<typeof pixelate>) => new Set(Array.from({ length: r.cols - 1 }, (_, i) => at(r, i + 1, 1).slice(0, 3).join(","))).size;
    const free = pixelate(c, { cell: 8, samples: 4 }), tied = pixelate(c, { cell: 8, samples: 4, palette: { tol: 40, colors: [] } });
    expect(count(free)).toBe(16);
    expect(count(tied)).toBeLessThanOrEqual(6);
  });
});

describe("pixelate: 윤곽선", () => {
  it("바깥(out): 몸 둘레의 빈 칸 한 줄이 옆 털색을 어둡게 한 선이 되고 몸은 그대로다", () => {
    const c = canvas(40, 40); c.rect(16, 16, 24, 24, FUR); // 가운데 한 칸
    const r = pixelate(c, { cell: 8, samples: 4, outline: "out", shadeAmt: 0.4 });
    expect(at(r, 3, 3)).toEqual([...FUR, 255]);
    for (const [i, j] of [[2, 3], [4, 3], [3, 2], [3, 4]]) { const k = at(r, i, j); expect(k[3]).toBe(255); expect(k[0]).toBeLessThan(FUR[0] * 0.7); }
    expect(at(r, 2, 2)[3]).toBe(0); // 대각선 칸은 비운다
    expect(r.box).toEqual({ x: 2, y: 2, w: 3, h: 3 });
  });
});

describe("pixelate: 눈", () => {
  /** 털 위에 눈 둘(눈 색 원 + 검은 눈동자). 두 눈은 px 로는 똑같이 그려지고(소수 자리가 같다) 칸에는 서로 다른 자리에 걸친다 */
  function face(dx: number) {
    const c = canvas(160, 64); c.rect(0, 0, 160, 64, FUR);
    const eyes = [{ x: 40.5, y: 31.5 }, { x: 104.5 + dx, y: 33.5 }].map((e) => { c.disc(e.x, e.y, 14, IRIS); c.disc(e.x, e.y, 10, INK); return { ...e, r: 14, iris: IRIS, closed: 0, glint: null }; });
    return { c, eyes };
  }
  /** 눈 하나의 모양(가운데 둘레 9×9 칸의 색 무늬) */
  const shapeOf = (r: ReturnType<typeof pixelate>, kind: (k: number[]) => string) => {
    const cells = Array.from({ length: r.cols * r.rows }, (_, k) => kind(at(r, k % r.cols, Math.floor(k / r.cols))));
    const rowsOf = (from: number, to: number) => Array.from({ length: r.rows }, (_, j) => cells.slice(j * r.cols + from, j * r.cols + to).join("")).filter((s) => /[io]/.test(s)).map((s) => s.replace(/^[ f]+|[ f]+$/g, ""));
    const half = Math.floor(r.cols / 2);
    return [rowsOf(0, half), rowsOf(half, r.cols)];
  };
  const kind = (k: number[]) => (k[3] === 0 ? " " : k[0] < 60 ? "o" : Math.abs(k[0] - IRIS[0]) < 30 && Math.abs(k[2] - IRIS[2]) < 30 ? "i" : "f");

  it("격자에 맞추면 두 눈이 같은 모양이다 — 안 맞추면 걸친 자리에 따라 달라진다", () => {
    const { c, eyes } = face(3);
    const [a, b] = shapeOf(pixelate(c, { cell: 4, samples: 4, eyes }), kind);
    expect(a.length).toBeGreaterThan(4);
    expect(b).toEqual(a);
    const [a2, b2] = shapeOf(pixelate(c, { cell: 4, samples: 4, eyes, eyeSnap: false, eyeRing: false }), kind);
    expect(b2).not.toEqual(a2);
  });

  it("눈 색 테두리는 끊기지 않고 한 바퀴 돈다", () => {
    const c = canvas(64, 64); c.rect(0, 0, 64, 64, FUR); c.disc(31.3, 32.6, 14, IRIS); c.disc(33.5, 31, 12.2, INK); // 눈동자가 한쪽으로 쏠려 테두리가 아주 가늘다
    const r = pixelate(c, { cell: 4, samples: 4, eyes: [{ x: 31.3, y: 32.6, r: 14, iris: IRIS, closed: 0, glint: null }] });
    // 눈 색 칸들의 가로·세로 끝이 눈 지름(7칸)만큼 벌어져 있고, 그 사이 줄마다 눈 색 칸이 있다
    const hit: [number, number][] = []; for (let j = 0; j < r.rows; j++) for (let i = 0; i < r.cols; i++) if (kind(at(r, i, j)) === "i") hit.push([i, j]);
    const ys = [...new Set(hit.map((h) => h[1]))].sort((p, q) => p - q), xs = [...new Set(hit.map((h) => h[0]))].sort((p, q) => p - q);
    expect(ys[ys.length - 1] - ys[0]).toBe(6);
    expect(xs[xs.length - 1] - xs[0]).toBe(6);
    expect(ys.length).toBe(7);
    expect(xs.length).toBe(7);
  });

  it("감은 눈은 세로 줄마다 한 칸씩인 선으로 남는다(밝은 털이면 검은 선)", () => {
    const c = canvas(64, 64); c.rect(0, 0, 64, 64, FUR);
    for (let x = 20; x < 44; x++) { const y = 32 + Math.round(((x - 32) / 12) ** 2 * -3); c.rect(x, y, x + 1, y + 2, INK); } // 2px 굵기의 웃는 눈 선(칸의 절반)
    const r = pixelate(c, { cell: 4, samples: 4, eyes: [{ x: 32, y: 31, r: 13, iris: IRIS, closed: 1, glint: null }] });
    const dark = (i: number) => Array.from({ length: r.rows }, (_, j) => at(r, i, j)).filter((k) => k[3] === 255 && k[0] < 60).length;
    const cols = Array.from({ length: r.cols }, (_, i) => dark(i));
    expect(cols.filter((n) => n === 1).length).toBeGreaterThanOrEqual(5); // 이어진 선
    expect(Math.max(...cols)).toBe(1); // 두 칸 굵기로 번지지 않는다
  });

  it("반짝임은 그 자리의 한 칸만 흰색이다", () => {
    const { c, eyes } = face(0);
    const r = pixelate(c, { cell: 4, samples: 4, eyes: [{ ...eyes[0], glint: { x: eyes[0].x - 4, y: eyes[0].y - 4 } }, eyes[1]] });
    const white = Array.from({ length: r.cols * r.rows }, (_, k) => r.data.slice(k * 4, k * 4 + 3).join(",")).filter((s) => s === "255,255,255").length;
    expect(white).toBe(1);
  });
});

describe("pixelCell · pixelFine", () => {
  it("소품의 속은 잔 칸이 기기 2px 은 될 때만 잔 칸으로 그린다(1px 이면 원래 그림과 똑같아 보인다)", () => {
    // 마당 기본 배율: 배율 1 모니터는 세 크기 모두 잔 칸이 1px, 배율 2 화면은 기본·크게만 2px 넘는다
    for (const size of ["small", "normal", "large"]) expect(pixelInner(pixelCell(0.8, 1, size), pixelFine(0.8, 1, size))).toBe(false);
    expect(pixelInner(pixelCell(0.8, 2, "small"), pixelFine(0.8, 2, "small"))).toBe(false);
    expect(pixelInner(pixelCell(0.8, 2, "normal"), pixelFine(0.8, 2, "normal"))).toBe(true);
    expect(pixelInner(pixelCell(0.8, 2, "large"), pixelFine(0.8, 2, "large"))).toBe(true);
    expect(pixelInner(4, 1)).toBe(false);
  });
  it("도트 한 칸은 기기 px 정수이고, 작게 < 기본 < 크게 순서로 굵어진다", () => {
    for (const [S, dpr] of [[0.6, 2], [0.8, 2], [1.2, 2], [0.8, 1]] as const) {
      const [s, n, l] = (["small", "normal", "large"] as const).map((k) => pixelCell(S, dpr, k));
      for (const v of [s, n, l]) { expect(Number.isInteger(v)).toBe(true); expect(v).toBeGreaterThanOrEqual(dpr); } // 기준 화면(배율 2)에서 2px 부터 — 배율 1 모니터는 그 절반
      expect(s).toBeLessThan(n); expect(n).toBeLessThan(l);
    }
    expect(pixelCell(0.8, 2, "모르는 값")).toBe(pixelCell(0.8, 2, "normal"));
  });

  it("세 크기는 겹치지 않는다(방·거실·마당 크기 어디서나 작게 < 기본 < 크게)", () => {
    for (const S of [0.55, 0.6, 0.7, 0.8, 0.81, 1, 1.2, 1.4]) for (const dpr of [1, 2]) {
      const [s, n, l] = (["small", "normal", "large"] as const).map((k) => pixelCell(S, dpr, k));
      expect(n - s, `${S} ${dpr}`).toBeGreaterThanOrEqual(dpr); // 기준 화면에서 2px 넘게 — 다른 화면에선 같은 실제 크기만큼
      expect(l - n, `${S} ${dpr}`).toBeGreaterThanOrEqual(dpr);
    }
  });

  it("네코가 작은 폰 거실에서도 네코 키의 칸 수가 방과 비슷하다 — 기본이 두 배로 굵어 보였다(사용자 2026-12-31)", () => {
    const tall = (S: number, size: string) => (100 * S * 2) / pixelCell(S, 2, size), room = 0.82 * (194 / 240); // 폰 화면은 배율 2 로 그린다
    for (const h of [120, 140]) { // 폰 거실 기본 높이와 조금 키운 것
      const S = Math.max(0.35, 0.7 * ((h - 6) / 240));
      for (const size of ["normal", "large"]) { const k = tall(S, size) / tall(room, size); expect(k, `${h} ${size}`).toBeGreaterThan(0.75); expect(k, `${h} ${size}`).toBeLessThan(1.34); }
      expect(pixelCell(S, 2, "small")).toBe(2); expect(pixelCell(S, 2, "large")).toBe(4);
    }
    expect((["small", "normal", "large"] as const).map((k) => pixelCell(room, 2, k))).toEqual([2, 4, 6]); // 방은 그대로
  });

  it("도트가 굵으면 눈·수염을 2배 가늘게 그리고, 그땐 한 칸이 짝수 px 다(반 칸도 정수)", () => {
    expect(pixelFine(0.8, 2, "small")).toBe(2); // 작게도 켠다(사용자 2026-12-22)
    expect(pixelCell(0.8, 2, "small")).toBe(2); // 2.56 → 3 이지만 기본(4)과 붙지 않게 2
    for (const size of ["normal", "large"] as const) for (const S of [0.7, 0.8, 1.2]) {
      expect(pixelFine(S, 2, size)).toBe(2);
      expect(pixelCell(S, 2, size) % 2).toBe(0);
      expect(pixelCell(S, 2, size)).toBeGreaterThanOrEqual(4);
    }
    expect(pixelCell(0.8, 2, "normal")).toBe(4); // 4.65 → 4
    expect(pixelCell(0.8, 2, "large")).toBe(6); // 6.83 → 6
  });

  it("도트의 실제 크기는 화면 배율이 달라도 같다 — 배율 1 모니터는 배율 2 화면의 절반 px(사용자 2026-12-21: 절대적인 크기로 맞춰줬으면)", () => {
    expect((["small", "normal", "large"] as const).map((k) => pixelCell(0.8, 2, k))).toEqual([2, 4, 6]); // 마당 기본 배율
    expect((["small", "normal", "large"] as const).map((k) => pixelCell(0.8, 1, k))).toEqual([1, 2, 3]); // 같은 고양이에 같은 칸 수(전엔 2·2·4)
    for (const S of [0.55, 0.6, 0.7, 0.8, 1, 1.2, 1.4]) for (const size of ["small", "normal", "large"] as const) {
      const hi = pixelCell(S, 2, size), lo = pixelCell(S, 1, size);
      expect(Math.abs(lo * 2 - hi), `${S} ${size}`).toBeLessThanOrEqual(1); // 홀수 px 는 반올림만큼만 어긋난다
    }
  });

  it("어느 화면·네코 크기에서나 세 크기 모두 세밀 얼굴이 붙는다(잔 칸은 정수 px) — 작게는 네코 크기에 따라 켜졌다 꺼졌다 했다(사용자 2026-12-22). 한 칸이 1px 이면 못 나눠 1", () => {
    for (const dpr of [1, 1.5, 2]) for (const S of [0.55, 0.6, 0.7, 0.8, 1, 1.2, 1.4]) {
      for (const size of ["small", "normal", "large"] as const) {
        const f = pixelFine(S, dpr, size), c = pixelCell(S, dpr, size);
        expect(f, `${S} ${dpr} ${size}`).toBeGreaterThanOrEqual(c === 1 ? 1 : 2);
        expect(c % f, `${S} ${dpr} ${size}`).toBe(0);
      }
    }
  });

  it("작게: 검은 고양이의 뜬 눈·반쯤 감은 눈 테두리가 네코 크기·화면·격자 자리와 상관없이 끊김 없이 이어진다(사용자 2026-12-22)", () => {
    const BLACK: [number, number, number] = [22, 20, 26], GOLD: [number, number, number] = [242, 206, 56];
    for (const dpr of [1, 2]) for (const S of [0.5, 0.65, 0.8, 0.95, 1.1, 1.4]) for (const lid of [0, 0.45]) for (const [dx, dy] of [[0, 0], [0.4, 0.7], [1.3, 1.6]]) {
      const cell = pixelCell(S, dpr, "small"), fine = pixelFine(S, dpr, "small"), q = Math.ceil((2 * fine) / cell), R = 10 * S * dpr * q, m = Math.ceil(R * 2.6);
      const c = canvas(m, m), x = m / 2 + dx, y = m / 2 + dy, top = lid ? -1.08 * R + lid * 1.81 * R : -Infinity;
      c.rect(0, 0, m, m, BLACK); c.disc(x, y, R, GOLD); c.disc(x, y, R * 0.86, BLACK); // 눈 색은 가는 고리로만 보인다(눈동자가 크게 열린 눈)
      if (lid) c.rect(0, 0, m, Math.round(y + top), BLACK);
      const r = pixelate(c, { ...PIXEL_LOOK, cell: cell * q, samples: 3, fine, crisp: true, eyes: [{ x, y, r: R, rx: R, iris: GOLD, glint: null, closed: lid, top }] });
      // 바깥에서 눈 색 아닌 칸만 밟고(네 방향) 눈 안에 들어갈 수 있으면 끊긴 것이다
      const gold = (k: number) => r.data[k * 4] > 120 && r.data[k * 4 + 2] < 90, cf = (cell * q) / fine, ci = Math.floor((x - r.x0) / cf), cj = Math.floor((y + (lid ? 0.4 * R : 0) - r.y0) / cf), goal = cj * r.cols + ci;
      const seen = new Set([0]), todo = [0];
      while (todo.length) { const k = todo.pop()!, i = k % r.cols; for (const n of [i ? k - 1 : -1, i < r.cols - 1 ? k + 1 : -1, k - r.cols, k + r.cols]) if (n >= 0 && n < r.cols * r.rows && !seen.has(n) && !gold(n)) { seen.add(n); todo.push(n); } }
      expect(gold(goal), `${dpr} ${S} ${lid}`).toBe(false);
      expect(seen.has(goal), `배율 ${dpr} · 네코 ${S} · 눈꺼풀 ${lid} · ${dx},${dy}`).toBe(false);
    }
  });
});

describe("감은 눈·웃는 눈: 엔진이 알려 준 가운데 선을 긋는다", () => {
  type RGB = [number, number, number];
  const BLACK: RGB = [24, 22, 28], DEEP = IRIS.map((v) => Math.round(v * 0.6)) as RGB; // DEEP = 진한 눈 색(shutLine 0.6)
  /** 엔진 drawEye·pixelEyes 와 같은 식: 눈 반지름 R, 위 눈꺼풀 lid·웃음 sm(0..1)일 때 눈꺼풀 사이 틈 */
  const sliver = (R: number, lid: number, sm: number) => eyeSliver(R, -1.08 * R + 1.81 * R * lid, 1.08 * R - 0.95 * R * sm, 0.86 * R * sm, 5 * R, 1.35 * R)!;
  /** 털 위에 그 틈(검은 띠)을 그린 그림과 눈 정보. R·가운데는 px */
  function closedEye(fur: RGB, R: number, lid: number, sm: number, x = 60.5, y = 40.5) {
    const c = canvas(120, 80), s = sliver(R, lid, sm); c.rect(0, 0, 120, 80, fur);
    const line = s.pts.map(([px, py]) => [x + px, y + py]);
    for (let i = 1; i < line.length; i++) for (let t = 0; t <= 1; t += 0.05) { const px = line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, py = line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t; c.rect(Math.floor(px), Math.floor(py - 1), Math.floor(px) + 1, Math.floor(py + 2), INK); }
    return { c, eye: { x, y, r: R, rx: R, iris: IRIS, glint: null, closed: 1, top: (-1.08 * R + 1.81 * R * lid), bottom: 1.08 * R - 0.95 * R * sm, line, lineW: 1.5 } };
  }
  const same = (k: number[], rgb: RGB) => Math.abs(k[0] - rgb[0]) + Math.abs(k[1] - rgb[1]) + Math.abs(k[2] - rgb[2]) < 12;
  /** 색이 rgb 인 칸을 가로 줄마다 모은다: [가로 칸, 세로 칸들] */
  const columns = (r: ReturnType<typeof pixelate>, rgb: RGB) => Array.from({ length: r.cols }, (_, i) => [i, Array.from({ length: r.rows }, (_, j) => j).filter((j) => same(at(r, i, j), rgb))] as [number, number[]]).filter(([, js]) => js.length);

  it("틈의 가운데 선: 웃는 눈은 ^(양 끝이 처진다), 감은 눈은 얕은 ‿", () => {
    const R = 20, up = sliver(R, 0, 1).pts, down = sliver(R, 1, 0).pts, mid = (p: number[][]) => p[p.length >> 1][1], end = (p: number[][]) => (p[0][1] + p[p.length - 1][1]) / 2;
    expect(end(up) - mid(up)).toBeGreaterThan(0.25 * R);
    expect(up[up.length - 1][0] - up[0][0]).toBeGreaterThan(1.5 * R); // 눈 너비의 3/4 넘게
    expect(mid(down) - end(down)).toBeGreaterThan(0.05 * R);
    expect(down[down.length - 1][0] - down[0][0]).toBeGreaterThan(1.2 * R);
  });

  it("털색이 눈 색과 같아도(치즈 고양이의 노란 눈) 선 하나만 남는다 — 색으로 고르면 털 칸이 눈 선으로 뽑혔다", () => {
    for (const [lid, sm] of [[0, 1], [1, 0]]) {
      const { c, eye } = closedEye(IRIS, 20, lid, sm);
      c.rect(34, 18, 60, 21, [196, 110, 44]); // 눈 위를 지나는 줄무늬
      const r = pixelate(c, { ...PIXEL_LOOK, cell: 4, samples: 4, eyes: [eye] }), cols = columns(r, DEEP);
      expect(cols.length).toBeGreaterThanOrEqual(6);
      expect(Math.max(...cols.map(([, js]) => js.length))).toBeLessThanOrEqual(2); // 한 칸 굵기(가파른 끝만 두 칸)
      for (let k = 1; k < cols.length; k++) { expect(cols[k][0] - cols[k - 1][0]).toBe(1); expect(Math.abs(cols[k][1][0] - cols[k - 1][1][0])).toBeLessThanOrEqual(2); } // 끊기지 않고 이어진다
      expect(columns(r, INK).length).toBe(0); // 틈에 그려진 검은 띠는 털색으로 메웠다
    }
  });

  it("선 색: 어두운 털 위에선 눈 색, 밝은 털 위에선 진한 눈 색 — 검정으로 찍지 않는다", () => {
    for (const fine of [1, 2]) {
      const dark = closedEye(BLACK, 20, 0, 1), light = closedEye(FUR, 20, 0, 1);
      const rd = pixelate(dark.c, { ...PIXEL_LOOK, cell: 4, samples: 4, fine, eyes: [dark.eye] }), rl = pixelate(light.c, { ...PIXEL_LOOK, cell: 4, samples: 4, fine, eyes: [light.eye] });
      expect(columns(rd, IRIS).length).toBeGreaterThanOrEqual(6 * fine);
      expect(columns(rl, DEEP).length).toBeGreaterThanOrEqual(6 * fine);
      expect(columns(rl, INK).length).toBe(0);
      expect(Math.max(...columns(rl, DEEP).map(([, js]) => js.length))).toBeLessThanOrEqual(2);
    }
  });

  it("도트가 잘아 눈이 열두 칸을 넘어도 웃는 눈 자리에 눈 색이 뭉쳐 남지 않는다(선 한 줄만)", () => {
    const { c, eye } = closedEye(INK, 40, 0, 1, 60.5, 60.5);
    for (const [x, y] of eye.line) c.rect(Math.floor(x) - 4, Math.floor(y) - 4, Math.floor(x) + 4, Math.floor(y) + 4, IRIS); // 눈꺼풀 사이로 눈 색이 두껍게 비친다
    const r = pixelate(c, { ...PIXEL_LOOK, cell: 2, samples: 2, fine: 2, crisp: true, eyes: [eye] });
    const tinted = Array.from({ length: r.cols }, (_, i) => Array.from({ length: r.rows }, (_, j) => at(r, i, j)).filter((p) => p[3] === 255 && p[2] - p[0] > 25).length);
    expect(Math.max(...tinted)).toBeLessThanOrEqual(2);
    expect(Math.max(...tinted)).toBeGreaterThan(0);
  });

  it("세 크기 모두 웃는 눈이 ^ 모양이다(일자로 찢어지지 않는다 — 사용자 2026-12-21: 하회탈처럼 웃는다)", () => {
    const S = 0.8, dpr = 2, R = 10 * S * dpr;
    for (const size of ["small", "normal", "large"] as const) for (const [dx, dy] of [[0, 0], [1.3, 0.7], [2.6, 2.1], [0.4, 3.3]]) { // 눈이 격자에 걸치는 자리를 바꿔 가며
      const { c, eye } = closedEye(FUR, R, 0, 1, 60.5 + dx, 40.5 + dy), cell = pixelCell(S, dpr, size);
      const cols = columns(pixelate(c, { ...PIXEL_LOOK, cell, samples: Math.min(5, cell), fine: pixelFine(S, dpr, size), eyes: [eye] }), DEEP);
      const tops = cols.map(([, js]) => js[0]), rise = Math.min(tops[0], tops[tops.length - 1]) - Math.min(...tops);
      expect(rise, `${size} ${dx},${dy}`).toBeGreaterThanOrEqual(size === "large" ? 1 : 2);
    }
  });

  it("웃음이 번지는 동안(뜬 눈으로 그린다)엔 아래 눈꺼풀 곡선과 내려온 눈 윗선대로 잘라 초승달이 된다 — 곧게 자르면 밑이 평평한 반달", () => {
    const R = 20, sm = 0.7, c = canvas(120, 80); c.rect(0, 0, 120, 80, FUR); c.disc(60.5, 40.5, R, IRIS);
    const eye = { x: 60.5, y: 40.5, r: R, rx: R, iris: IRIS, glint: null, closed: sm, bottom: 1.08 * R - 0.95 * R * sm };
    const last = (js: number[]) => js[js.length - 1];
    const shape = (e: typeof eye & { bottomR?: number; topDrop?: number }) => { const cols = columns(pixelate(c, { ...PIXEL_LOOK, cell: 4, samples: 4, fine: 2, eyes: [e] }), IRIS), m = cols.length >> 1; return { low: [last(cols[2][1]), last(cols[m][1])], high: [cols[2][1][0], cols[m][1][0]] }; };
    const flat = shape(eye), arch = shape({ ...eye, bottomR: 1.35 * R, topDrop: 0.86 * R * sm });
    expect(flat.low[0]).toBe(flat.low[1]); // 곧게 자르면 밑이 평평하다
    expect(arch.low[0]).toBeGreaterThan(arch.low[1]); // 곡선대로: 옆이 가운데보다 처진다
    expect(arch.high[0]).toBeGreaterThan(arch.high[1]); // 윗선도 눈 원을 따라 옆이 낮다
  });
});

describe("가는 것 살리기(thin): 큰 칸에서 사라지는 줄을 잔 칸으로 남긴다", () => {
  /** 큰 네모 하나와 거기서 떨어진 가는 세로 줄(2px — 큰 칸 8px 의 1/4) */
  const scene = () => { const c = canvas(96, 64); c.rect(8, 16, 40, 48, RED); c.rect(66, 4, 68, 60, INK); return c; };
  const filled = (r: ReturnType<typeof pixelate>, i0: number, i1: number) => { let n = 0; for (let j = 0; j < r.rows; j++) for (let i = i0; i < i1; i++) if (at(r, i, j)[3] === 255) n++; return n; };

  it("칸보다 가는 줄은 그냥 줄이면 사라지고, thin 이면 잔 칸 한두 줄로 남는다 — 큰 모양의 가장자리는 그대로", () => {
    const off = pixelate(scene(), { ...PIXEL_LOOK, cell: 8, samples: 4, fine: 2, inner: true }), on = pixelate(scene(), { ...PIXEL_LOOK, cell: 8, samples: 4, fine: 2, inner: true, thin: true });
    const split = Math.round((56 - on.x0) / on.cell); // 네모와 줄 사이(원본 56px)의 잔 칸 번호
    expect(filled(off, split, off.cols)).toBe(0); // 줄이 없다
    const line = Array.from({ length: on.rows }, (_, j) => Array.from({ length: on.cols - split }, (_, k) => at(on, split + k, j)).filter((k) => k[3] === 255).length);
    expect(line.filter((n) => n > 0).length).toBeGreaterThanOrEqual(12); // 세로로 이어진다(56px ÷ 잔 칸 4px)
    expect(Math.max(...line)).toBeLessThanOrEqual(2); // 굵기는 잔 칸 둘까지
    expect(filled(on, 0, split)).toBe(filled(off, 0, split)); // 큰 네모와 그 윤곽선은 한 칸도 안 달라진다
  });
});

describe("pixelate: 넓은 속은 큰 칸, 가는 것만 잔 칸(fineAt)", () => {
  it("fineAt 이 칠해진 큰 칸만 잔 칸으로 채우고 나머지 속은 큰 칸 한 색이다(사용자 2026-12-26: 큰 도트 안에 동그란 게 한 겹 더 있는 느낌)", () => {
    const c = canvas(32, 16); c.rect(0, 0, 32, 16, RED); c.rect(0, 0, 3, 16, BLUE); c.rect(16, 0, 19, 16, BLUE); // 큰 칸(8px) 두 개의 왼쪽 3px 이 파랑
    const mark = canvas(32, 16); mark.rect(16, 0, 19, 16, BLUE);
    const all = pixelate(c, { cell: 8, samples: 4, fine: 2, inner: true }), some = pixelate(c, { cell: 8, samples: 4, fine: 2, inner: true, fineAt: mark });
    const row = (r: ReturnType<typeof pixelate>) => [2, 3, 6, 7].map((i) => at(r, i, 2).slice(0, 3)); // 첫 큰 칸의 잔 칸 둘, 셋째 큰 칸의 잔 칸 둘
    expect(row(all)).toEqual([BLUE, RED, BLUE, RED]);
    expect(row(some)).toEqual([RED, RED, BLUE, RED]);
  });
  it("fineIn 네모 안에 통째로 든 큰 칸만 잔 칸으로 채운다 — 네모 끝에 걸친 칸은 큰 칸 그대로", () => {
    const c = canvas(32, 16); c.rect(0, 0, 32, 16, RED); for (const x of [0, 8, 16, 24]) c.rect(x, 0, x + 3, 16, BLUE);
    const r = pixelate(c, { cell: 8, samples: 4, fine: 2, inner: true, fineIn: { x: 6, y: 0, w: 20, h: 16 } }), i0 = Math.round((0 - r.x0) / r.cell);
    expect([0, 2, 4, 6].map((i) => at(r, i0 + i, 2).slice(0, 3))).toEqual([RED, BLUE, BLUE, RED]);
  });
});
