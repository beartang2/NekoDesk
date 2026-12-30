import { describe, expect, it } from "vitest";
import type { GiftShape } from "../engine/gift-shape";
import { validateShape } from "../engine/gift-shape";
import type { NekoAppearance } from "../engine/neko-engine";
import type { Cloth } from "./voxel-wear";
import { EYE_SHAPES } from "../engine/eye-shape";
import { BLOCK, catFace, catMeshes, catPose, catStride, tailMatrices, tailRest } from "./voxel-cat";
import { FURNITURE_SPOTS, voxelFurniture } from "./voxel-furniture";
import { ident, mul, place, viewOf } from "./voxel-gl";
import { formOf, gridOfFlat } from "./voxel-form";
import { Grid, gridOf } from "./voxel-grid";
import { STRIDE, meshOf } from "./voxel-mesh";
import { Chain, VoxelWorld, bodyOf } from "./voxel-physics";
import { SCALE, propMotion, propOf } from "./voxel-prop";
import { DEFAULT_VOXEL, MAX_VOXEL_PARTS, validateVoxel } from "./voxel-shape";
import { sideView } from "./voxel-views";

const LOOK: NekoAppearance = { coat: "custom", color: "#8b5cf6", patterns: ["point", "tabby"], seed: 3, eye: "blue", fur: "long", ear: "round", tail: "fluffy", build: "normal", legs: "normal", soft: 0.6 };
const FLAT = { lift: 0, stance: 3.8 };
const cells = (raw: unknown, s = 1) => gridOf(validateVoxel(raw), s);
const box = (o: object = {}) => ({ t: "box", x: 0, y: 2, z: 0, w: 4, h: 4, d: 4, rad: 0, c: "red", ...o });

describe("형식 검사(validateVoxel)", () => {
  it("모르는 도형은 버리고, 숫자는 범위 안으로, 모르는 색은 회색으로", () => {
    const v = validateVoxel({ parts: [{ t: "sphere" }, null, box({ x: 99, w: NaN, c: "#ff0000", a: 5 })] });
    expect(v.parts).toEqual([{ t: "box", x: 16, y: 2, z: 0, w: 8, h: 4, d: 4, rad: 0, c: "gray" }]);
  });
  it("쌓을 게 없으면 조약돌, 도형은 상한까지만", () => {
    for (const raw of [null, {}, { parts: [] }, { parts: [box({ cut: true })] }]) expect(validateVoxel(raw)).toBe(DEFAULT_VOXEL);
    expect(validateVoxel({ parts: Array.from({ length: 99 }, () => box()) }).parts).toHaveLength(MAX_VOXEL_PARTS);
  });
});

describe("블록 쌓기", () => {
  it("상자는 크기만큼, 파내기는 앞의 도형에서만, 뒤집기는 정확히 짝이 맞는다", () => {
    expect(cells({ parts: [box()] })[0].grid.cells.size).toBe(64);
    expect(cells({ parts: [box(), box({ w: 2, h: 2, d: 2, cut: true })] })[0].grid.cells.size).toBe(56);
    const g = cells({ parts: [box({ x: 5.3, w: 2.4, mirror: true })] })[0].grid;
    for (const k of g.cells.keys()) { const [i, j, z] = Grid.at(k); expect(g.get(-i - 1, j, z)).toBeTruthy(); }
  });
  it("블록보다 얇은 도형도 사라지지 않고, 바닥 밑으로는 안 내려간다", () => {
    for (const p of [box({ w: 0.5, h: 0.5, d: 0.5 }), { t: "ball", x: 0.2, y: 3, z: 0, rx: 0.4, ry: 0.4, rz: 0.4, c: "red" }, { t: "bar", x: -5, y: 1, z: 0, x2: 5, y2: 9, z2: 0, r: 0.3, c: "red" }]) expect(cells({ parts: [p] }, 2)[0].grid.cells.size).toBeGreaterThan(0);
    for (const k of cells({ parts: [{ t: "ball", x: 0, y: 1, z: 0, rx: 5, ry: 5, rz: 5, c: "red" }] })[0].grid.cells.keys()) expect(Grid.at(k)[1]).toBeGreaterThanOrEqual(0);
  });
  it("움직이는 도형은 따로 담고, 빛 색으로 칠한 것만 빛난다", () => {
    const [still, spin] = cells({ glow: "gold", parts: [box({ c: "gold.light" }), box({ x: 8, mv: "spin" })] });
    expect(spin.mv).toBe("spin"); expect(spin.axis).toEqual([8, 2, 0]);
    expect([...still.grid.cells.values()].every((c) => c.e)).toBe(true); expect([...spin.grid.cells.values()].some((c) => c.e)).toBe(false);
  });
});

describe("2D 그림 → 블록: 무엇인지 알고 입체로", () => {
  const as = (parts: unknown[], title = "", body = "", s = 1.2) => gridOfFlat(validateShape({ parts }), s, { title, body })[0].grid;
  const size = (g: Grid) => { const b = g.bounds(); return [0, 1, 2].map((a) => b.max[a] - b.min[a]); };
  const has = (g: Grid, s: "front" | "back" | "left" | "right", dark = 90) => sideView([{ grid: g, axis: [0, 0, 0] }], s).rows.flat().some((c) => c && Math.max(c[0], c[1], c[2]) < dark);

  it("이름으로 가른다 — 다른 낱말을 품은 이름에 안 속는다", () => {
    expect(["머그컵", "컵케이크", "공책", "야구공", "도넛", "생일 카드", "이상한 물건"].map((title) => formOf({ title }))).toEqual(["vessel", "round", "auto", "round", "ring", "flat", "auto"]);
    expect(formOf({ title: "작은 보물", body: "빨간 사과 하나" })).toBe("round");
  });
  it("사과는 앞뒤로도 둥글다", () => {
    const [w, , d] = size(as([{ t: "circle", x: 0, y: -10, r: 9, c: "red" }, { t: "line", pts: [[0, -18], [2, -23]], w: 1, c: "brown" }], "사과"));
    expect(d / w).toBeGreaterThan(0.9);
  });
  it("머그컵은 위에서 보면 뚫렸고 바닥은 막혔고, 손잡이엔 구멍이 있고, 앞의 무늬는 뒤에 없다", () => {
    const mug = [{ t: "circle", x: 9, y: -10, r: 6, c: "blue.dark" }, { t: "circle", x: 9, y: -10, r: 3.2, c: "white" }, { t: "rrect", x: -2, y: -10, w: 19, h: 20, rad: 3, rot: 0, c: "blue" }, { t: "circle", x: -2, y: -10, r: 3, c: "pink" }], g = as(mug, "머그컵");
    const col = (x: number, z: number) => { let n = 0; for (let j = 0; j < 30; j++) if (g.get(Math.floor(x / 1.2), j, z)) n++; return n; };
    expect(col(-2, 0)).toBe(1); expect(col(-2, 7)).toBeGreaterThan(10);
    expect(g.get(Math.floor(11 / 1.2), Math.floor(10 / 1.2), 0)).toBeUndefined();
    const pink = (s: "front" | "back") => sideView([{ grid: g, axis: [0, 0, 0] }], s).rows.flat().some((c) => c && c[0] > 200 && c[1] < 190);
    expect(pink("front")).toBe(true); expect(pink("back")).toBe(false);
    expect(as(mug, "머그컵", "따뜻한 커피가 담긴").cells.size).toBeGreaterThan(g.cells.size);
  });
  it("두 눈은 앞에만, 옆모습의 한 눈은 양옆에, 둘레를 감는 띠는 뒤까지", () => {
    const body = { t: "ellipse", x: 0, y: -10, rx: 10, ry: 9, rot: 0, c: "orange" }, eye = (x: number) => ({ t: "dot", x, y: -12, r: 1.6, c: "black" });
    const face = as([body, eye(-4), eye(4)]), fish = as([body, eye(-6)]), band = as([body, { t: "rrect", x: 0, y: -10, w: 3, h: 18, rad: 0, rot: 0, c: "black" }]);
    expect([has(face, "front"), has(face, "back")]).toEqual([true, false]); expect([has(fish, "front"), has(fish, "back")]).toEqual([true, true]);
    expect([has(band, "front"), has(band, "back")]).toEqual([true, true]);
  });
});

describe("물리", () => {
  const run = (w: VoxelWorld, sec: number) => { for (let t = 0; t < sec; t += 1 / 30) w.step(1 / 30); };
  const table = () => { const w = new VoxelWorld(1), g = new Grid(1).fill([-6, 6, 8, 10, -6, 6], () => ({ c: [0, 0, 0], a: 1, e: false })); w.addStatic(g, ident()); return w; };
  it("떨어지면 바닥이나 탁자 위에 얹히고, 가만히 쉰다", () => {
    const w = table(), a = bodyOf([0, 30, 0], { hx: 2, hz: 2, h: 4 }), b = bodyOf([20, 30, 0], { hx: 2, hz: 2, h: 4 }); w.bodies.push(a, b); run(w, 4);
    expect(a.p[1]).toBeCloseTo(10, 1); expect(b.p[1]).toBeCloseTo(0, 1); expect(a.rest).toBeGreaterThan(0.5);
  });
  it("가구와 겹쳐 놓이면 뚫고 떨어지지 않고 위로 빠져나온다", () => {
    const w = table(), a = bodyOf([0, 9, 0], { hx: 2, hz: 2, h: 4 }); w.bodies.push(a); run(w, 2); expect(a.p[1]).toBeCloseTo(10, 0);
  });
  it("세게 던져도 벽을 안 뚫고, 겹친 둘은 떨어지고, 네코가 밀면 밀린다", () => {
    const w = new VoxelWorld(1); w.addStatic(new Grid(1).fill([20, 21, 0, 30, -30, 30], () => ({ c: [0, 0, 0], a: 1, e: false })), ident());
    const a = bodyOf([0, 1, 0], { hx: 2, hz: 2, h: 4 }, { round: true }); a.v = [900, 0, 0]; w.bodies.push(a); run(w, 1); expect(a.p[0]).toBeLessThan(18.01);
    const cat = bodyOf([-10, 0, 0], { hx: 5, hz: 5, h: 20 }, { mass: 9, pinned: true }), ball = bodyOf([-4, 0, 0], { hx: 2, hz: 2, h: 4 }, { round: true }); w.bodies.splice(0, 9, cat, ball); run(w, 0.5);
    expect(ball.p[0]).toBeGreaterThanOrEqual(-3.01); expect(cat.p).toEqual([-10, 0, 0]);
  });
  it("꼬리는 벽과 바닥을 안 뚫고, 가만두면 제자리로 돌아온다", () => {
    const w = new VoxelWorld(1); w.addStatic(new Grid(1).fill([-9, 9, 0, 30, -12, -8], () => ({ c: [0, 0, 0], a: 1, e: false })), ident());
    const rest = Array.from({ length: 6 }, (_, i) => [0, 6 + i, -i * 3] as [number, number, number]), r = rest.map(() => 1), c = new Chain(rest, r); for (let t = 0; t < 3; t += 1 / 30) c.step(1 / 30, rest, w);
    for (const q of c.p) { expect(w.solidAt(q[0], q[1], q[2])).toBe(false); expect(q[1]).toBeGreaterThan(0); }
    const open = new Chain(rest.map(([x, y, z]) => [x + 4, y, z] as [number, number, number]), r); for (let t = 0; t < 4; t += 1 / 30) open.step(1 / 30, rest); expect(Math.hypot(...open.p[5].map((v, a) => v - rest[5][a]))).toBeLessThan(2.5);
  });
});

describe("면 만들기", () => {
  it("맞닿은 면은 안 그리고, 면마다 바깥을 본다", () => {
    const one = meshOf(cells({ parts: [box({ w: 1, h: 1, d: 1 })] })[0].grid), many = meshOf(cells({ parts: [box()] })[0].grid);
    expect(one.i.length / 6).toBe(6); expect(many.i.length / 6).toBe(96);
    for (let t = 0; t < many.i.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((q) => [...many.v.subarray(many.i[t + q] * STRIDE, many.i[t + q] * STRIDE + 6)]), u = [0, 1, 2].map((q) => b[q] - a[q]), v = [0, 1, 2].map((q) => c[q] - a[q]);
      expect((u[1] * v[2] - u[2] * v[1]) * a[3] + (u[2] * v[0] - u[0] * v[2]) * a[4] + (u[0] * v[1] - u[1] * v[0]) * a[5]).toBeGreaterThan(0);
    }
  });
});

describe("꼬리 관절", () => {
  const dir = (a: readonly number[], b: readonly number[]) => { const d = [0, 1, 2].map((q) => b[q] - a[q]), l = Math.hypot(...d); return d.map((v) => v / l); };
  const angle = (a: number[], b: number[]) => Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
  /** 몸을 이리저리 홱 돌리며 걷는다 */
  const thrash = (see: (c: Chain, rest: [number, number, number][], m: Float32Array[], first: boolean) => void) => {
    const n = 6; let c: Chain | null = null;
    for (let f = 0; f < 240; f++) { const t = f / 30, root = place(Math.sin(t * 3) * 20, 0, Math.cos(t * 2) * 20, Math.sin(t * 2.6) * 3.1), pose = { t, walk: 1 - Math.min(1, Math.max(0, f - 170) / 10), gait: t * 9, sit: Math.min(1, Math.max(0, f - 180) / 12) }, M = catPose(pose, FLAT, root), rest = tailRest(pose, M.hip, n); const first = !c; c ??= new Chain(rest, [0, 2, 2, 2, 2, 2, 2]); c.step(1 / 30, rest); see(c, rest, tailMatrices(c.p, M.hip), first); }
  };
  it("홱 돌아도 관절이 정한 만큼만 꺾이고, 가고 싶은 쪽에서 크게 벗어나지 않는다", () => {
    let bend = 0, off = 0; thrash((c, rest) => { for (let i = 1; i < c.p.length; i++) { const d = dir(c.p[i - 1], c.p[i]); off = Math.max(off, angle(d, dir(rest[i - 1], rest[i]))); if (i > 1) bend = Math.max(bend, angle(d, dir(c.p[i - 2], c.p[i - 1]))); } });
    expect(bend).toBeLessThan(1); expect(off).toBeLessThan(1.35);
  });
  it("마디가 제 축으로 팽이처럼 돌지 않고, 제한에 부딪혀 덜덜 떨지 않는다", () => {
    const up = (lean: number, turn: number): [number, number, number][] => Array.from({ length: 7 }, (_, i) => [Math.sin(turn) * lean * i, 3.3 * i, Math.cos(turn) * lean * i]);
    let was: Float32Array[] | null = null, most = 0; for (let q = 0; q < 60; q++) { const m = tailMatrices(up(0.05, (q / 60) * Math.PI * 2), ident()); if (was) m.forEach((v, i) => { most = Math.max(most, angle([...v.subarray(0, 3)], [...was![i].subarray(0, 3)])); }); was = m; }
    expect(most).toBeLessThan(0.05);
    let last: Float32Array[] | null = null, spin = 0; thrash((_c, _r, m) => { if (last) for (let i = 1; i < m.length; i++) { const rel = (M: Float32Array[]) => [0, 1, 2].map((a) => M[i][0] * M[i - 1][a * 4] + M[i][1] * M[i - 1][a * 4 + 1] + M[i][2] * M[i - 1][a * 4 + 2]); spin = Math.max(spin, angle(rel(m), rel(last))); } last = m; });
    expect(spin).toBeLessThan(0.25);
  });
});

describe("네코와 가구", () => {
  const headPts = (ear: NekoAppearance["ear"]) => { const v = catMeshes({ ...LOOK, ear, fur: "short", patterns: [] }).head.v, o: number[][] = []; for (let i = 0; i < v.length; i += STRIDE) o.push([v[i], v[i + 1], v[i + 2]]); return o; };
  it("뒤통수는 뒤로 갈수록 좁아지고, 귀는 뒤가 볼록하다", () => {
    for (const ear of ["round", "pointy"] as const) {
      const pts = headPts(ear), wide = (a: number, b: number) => Math.max(...pts.filter((p) => p[2] >= a && p[2] < b && p[1] < 24).map((p) => Math.abs(p[0])));
      expect(wide(-3, 0.5)).toBeLessThan(wide(8, 12)); const e = pts.filter((p) => p[1] > 26.6).map((p) => p[2]); expect(Math.max(...e) - Math.min(...e)).toBeGreaterThan(3);
    }
  });
  it("귀의 분홍 속은 앞에서만 보인다(뒤로 비치지 않는다)", () => {
    for (const ear of ["pointy", "round"] as const) {
      const v = catMeshes({ ...LOOK, coat: "black", patterns: [], ear, fur: "short" }).head.v, seen = { front: 0, back: 0 };
      for (let i = 0; i < v.length; i += STRIDE) if (v[i + 1] > 23 && v[i + 6] - v[i + 7] > 0.05) { if (v[i + 5] > 0.5) seen.front++; else if (v[i + 5] < -0.5) seen.back++; }
      expect(seen.front).toBeGreaterThan(0); expect(seen.back, ear).toBe(0);
    }
  });
  it("정면 윤곽이 네모가 아니다: 볼이 가장 넓고 턱은 두 단으로, 귀와 관자놀이는 볼보다 안쪽", () => {
    for (const ear of ["pointy", "round", "fold"] as const) {
      const p = headPts(ear).filter((q) => q[2] < 15.5), wide = (lo: number, hi: number) => Math.max(...p.filter((q) => q[1] > lo - 0.01 && q[1] < hi + 0.01).map((q) => Math.abs(q[0])));
      const [chin, jaw, cheek, temple, top] = [wide(11, 13), wide(13.3, 15.3), wide(15.5, 21.9), wide(22.1, 24.1), wide(24.3, 40)];
      expect(cheek, ear).toBeCloseTo(8.8); expect(jaw).toBeLessThan(cheek - 1); expect(chin).toBeLessThan(jaw - 1); expect(temple).toBeLessThan(cheek - 1); expect(top).toBeLessThan(cheek - 1);
    }
  });
  it("얼굴에서 튀어나오는 건 한 칸짜리 주둥이와 그 위의 코, 수염뿐이고, 수염은 앞으로 뻗고 볼 밖으로 조금만 나간다", () => {
    const out = headPts("pointy").filter((q) => q[2] > 15.6), nose = out.filter((q) => q[2] > 17.55 && Math.abs(q[0]) < 3), snout = out.filter((q) => Math.abs(q[2] - 16.5) < 0.01), hair = out.filter((q) => Math.abs(q[0]) > 5);
    expect(Math.max(...nose.map((q) => q[2]))).toBeCloseTo(17.6); expect(Math.max(...snout.map((q) => Math.abs(q[0])))).toBeCloseTo(4.4); expect(Math.min(...snout.map((q) => q[1]))).toBeCloseTo(13.2); expect(Math.max(...snout.filter((q) => q[1] < 13.3).map((q) => Math.abs(q[0])))).toBeCloseTo(3.3); expect(Math.max(...snout.filter((q) => Math.abs(q[0]) > 2.3).map((q) => q[1]))).toBeCloseTo(16.5); for (const [x, y] of nose) { expect(Math.abs(x)).toBeLessThan(1.2); expect(y).toBeGreaterThan(16.4); expect(y).toBeLessThan(17.7); }
    const reach = hair.map((q) => Math.abs(q[0])); expect(Math.max(...reach)).toBeGreaterThan(8.8); expect(Math.max(...reach)).toBeLessThan(9.6); for (const [, y] of hair) { expect(y).toBeGreaterThan(13); expect(y).toBeLessThan(16.4); }
  });
  it("코와 주둥이가 어느 표정의 눈도 가리지 않는다(코 양옆 칸은 눈의 깎인 귀퉁이에 들어간다)", () => {
    // 앞을 보는 면마다 [x0, x1, y0, y1]
    const fronts = (v: Float32Array, on: (z: number) => boolean) => { const out: number[][] = []; for (let i = 0; i < v.length; i += STRIDE * 4) { if (v[i + 5] < 0.9 || !on(v[i + 2])) continue; const X = [0, 1, 2, 3].map((q) => v[i + q * STRIDE]), Y = [0, 1, 2, 3].map((q) => v[i + q * STRIDE + 1]); out.push([Math.min(...X), Math.max(...X), Math.min(...Y), Math.max(...Y)]); } return out; };
    const snout = fronts(catMeshes(LOOK).head.v, (z) => z > 16.4 && z < 17.7); expect(snout.length).toBeGreaterThan(20);
    for (const eyeShape of EYE_SHAPES) for (const mood of ["basic", "happy", "sleep", "sleepy", "sulk", "wow"] as const) for (const look of [[0, 0], [2, 3], [-2, 3]] as const) for (const e of fronts(catFace({ ...LOOK, eyeShape }, mood, look).v, (z) => Math.abs(z - 15.5) < 0.005)) for (const q of snout) expect(Math.min(e[1], q[1]) - Math.max(e[0], q[0]) > 0.05 && Math.min(e[3], q[3]) - Math.max(e[2], q[2]) > 0.05, `${mood} ${e} / ${q}`).toBe(false);
  });

  it("귀는 셋 다 위로 갈수록 좁아지는 삼각형이고, 뾰족 > 짧은 귀 > 접힘 순으로 높고, 짧은 귀는 끝이 넓다", () => {
    const top = (p: number[][]) => Math.max(...p.map((q) => q[1])), wide = (p: number[][], y: number) => { const x = p.filter((q) => q[0] > 0 && q[2] < 10.5 && Math.abs(q[1] - y) < 0.1).map((q) => q[0]); return Math.max(...x) - Math.min(...x); };
    const [P, R, F] = (["pointy", "round", "fold"] as const).map(headPts), [a, b, c] = [P, R, F].map(top);
    expect(a).toBeGreaterThan(b); expect(b).toBeGreaterThan(c);
    expect(wide(P, a)).toBeLessThan(wide(P, 27.5)); expect(wide(R, b)).toBeLessThan(wide(R, 27.5)); expect(wide(R, b)).toBeGreaterThan(wide(P, a));
  });
  it("접힌 귀가 얼굴과 같은 색이면 닿는 밑선이 있고, 색이 다르거나 선 귀면 없다", () => {
    // 선은 블록 면에서 0.06 띄운 띠라, 블록 격자에 안 맞는 앞면(z)으로 찾는다
    const lines = (o: Partial<NekoAppearance>) => { const v = catMeshes({ ...LOOK, fur: "short", ...o }).head.v; let n = 0; for (let i = 0; i < v.length; i += STRIDE) if (v[i + 5] === 1 && v[i + 1] > 20 && Math.abs(v[i + 2] / 1.1 - Math.round(v[i + 2] / 1.1)) > 0.01) n++; return n; };
    expect(lines({ ear: "fold", coat: "black", patterns: [] })).toBeGreaterThan(0);
    expect(lines({ ear: "fold", coat: "cream", patterns: ["point"] })).toBe(0); expect(lines({ ear: "pointy", coat: "black", patterns: [] })).toBe(0);
  });
  it("꾸미기 값마다 만들어지고, 삼각형이 폰에 부담스럽지 않다", () => {
    for (const o of [{}, { ear: "fold", tail: "bob", build: "chubby", legs: "short", fur: "short" }, { coat: "cheese", patterns: ["calico"], ear: "pointy", legs: "long", build: "slim" }] as Partial<NekoAppearance>[]) {
      const m = catMeshes({ ...LOOK, ...o }), tris = [m.body, m.head, ...m.tail, ...m.legs].reduce((n, d) => n + d.i.length / 3, 0);
      expect(m.legs).toHaveLength(12); expect(tris).toBeGreaterThan(800); expect(tris).toBeLessThan(6000);
    }
  });
  it("털색은 꾸미기 값을 따르고, 표정마다 눈이 다르다", () => {
    const red = (a: NekoAppearance) => { const v = catMeshes(a).body.v; let n = 0; for (let i = 6; i < v.length; i += STRIDE) n += v[i]; return n / (v.length / STRIDE); };
    expect(red({ ...LOOK, coat: "black", patterns: [] })).toBeLessThan(0.2); expect(red({ ...LOOK, coat: "white", patterns: [] })).toBeGreaterThan(0.85);
    const v = (m: Parameters<typeof catFace>[1], g?: [number, number]) => catFace(LOOK, m, g).v.join();
    expect(new Set([v("basic"), v("happy"), v("sleep"), v("sleepy"), v("sulk"), v("wow"), v("basic", [2, 0])]).size).toBe(7);
  });
  it("눈 모양 셋은 평소에 서로 다르고 저마다 표정도 갈린다. 웃는 눈·감은 눈은 셋이 같다. 시크한 눈은 맨 윗줄이 없다가 놀라면 뜬다", () => {
    const face = (eyeShape: NekoAppearance["eyeShape"], m: Parameters<typeof catFace>[1]) => catFace({ ...LOOK, eyeShape }, m).v;
    const top = (v: Float32Array) => { let t = 0; for (let i = 0; i < v.length; i += STRIDE) t = Math.max(t, v[i + 1]); return t; };
    expect(new Set(EYE_SHAPES.map((s) => face(s, "basic").join())).size).toBe(3);
    for (const s of EYE_SHAPES) expect(new Set((["basic", "sleepy", "sulk", "wow"] as const).map((m) => face(s, m).join())).size, s).toBe(4);
    for (const m of ["happy", "sleep"] as const) expect(new Set(EYE_SHAPES.map((s) => face(s, m).join())).size, m).toBe(1);
    expect(top(face("round", "basic")) - top(face("chic", "basic"))).toBeCloseTo(BLOCK / 2, 1);
    expect(top(face("chic", "wow"))).toBeCloseTo(top(face("round", "wow")), 3);
  });
  it("동공은 보는 쪽으로 한 칸 움직이고, 어디를 봐도 외곽선 안에 있다", () => {
    const box = (gz: [number, number], dark: boolean) => { const { v } = catFace(LOOK, "basic", gz), o = [Infinity, -Infinity, Infinity, -Infinity]; for (let i = 0; i < v.length; i += STRIDE) { if (v[i] < 0 || (dark && v[i + 6] > 0.15)) continue; o[0] = Math.min(o[0], v[i]); o[1] = Math.max(o[1], v[i]); o[2] = Math.min(o[2], v[i + 1]); o[3] = Math.max(o[3], v[i + 1]); } return o; };
    const mid = box([0, 0], true);
    for (const [gx, gy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [2, 1]] as const) { const p = box([gx, gy], true), e = box([gx, gy], false); expect(Math.sign(+(p[0] + p[1] - mid[0] - mid[1]).toFixed(3))).toBe(Math.sign(gx)); expect(Math.sign(+(mid[2] + mid[3] - p[2] - p[3]).toFixed(3))).toBe(Math.sign(gy)); expect(p[0] - e[0]).toBeGreaterThan(0.2); expect(e[1] - p[1]).toBeGreaterThan(0.2); expect(e[3] - p[3]).toBeGreaterThan(0.2); expect(p[2] - e[2]).toBeGreaterThan(0.2); }
  });
  describe("다리(2D 네코와 같은 관절)", () => {
    const each = (f: (m: ReturnType<typeof catMeshes>) => void) => { for (const build of ["slim", "normal", "chubby"] as const) for (const legs of ["short", "normal", "long"] as const) f(catMeshes({ ...LOOK, fur: "short", build, legs })); };
    /** 다리 하나의 뿌리·관절·발목 자리(앞뒤 z, 높이 y) */
    const joints = (M: Float32Array[], i: number) => [0, 1, 2].map((q) => [M[i * 3 + q][14], M[i * 3 + q][13]]);
    it("몸통 폭 안에 있다", () => each((m) => { const wide = (v: Float32Array, M?: Float32Array) => { let w = 0; for (let i = 0; i < v.length; i += STRIDE) w = Math.max(w, Math.abs(v[i] + (M ? M[12] : 0))); return w; }, M = catPose({ t: 0, still: true }, m, ident()); m.legs.forEach((l, i) => expect(wide(l.v, M.legs[i])).toBeLessThan(wide(m.body.v))); }));
    it("서 있을 때도 걸을 때도 관절이 뒤로 꺾인다(사람 무릎처럼 앞으로 안 꺾인다)", () => each((m) => { for (let g = -0.3; g < 6.3; g += 0.3) { const M = catPose({ t: 0, still: true, walk: g < 0 ? 0 : 1, gait: g }, m, ident()); for (let i = 0; i < 4; i++) { const [h, k, f] = joints(M.legs, i), t = (k[1] - h[1]) / (f[1] - h[1]); expect(k[0]).toBeLessThan(h[0] + (f[0] - h[0]) * t + 0.01); } } }));
    it("딛는 발은 바닥에 평평하게 붙고, 늘 두 발 넘게 딛고, catStride 만큼 가면 안 미끄러진다", () => each((m) => {
      const n = 60, step = catStride(m.lift) / n, at = (g: number) => catPose({ t: 0, still: true, walk: 1, gait: (g / n) * Math.PI * 2 }, m, place(0, 0, g * step)).legs;
      for (let g = 0; g < n; g++) { const A = at(g), B = at(g + 1); let down = 0; for (let i = 0; i < 4; i++) { const f = A[i * 3 + 2], q = B[i * 3 + 2]; expect(f[13]).toBeGreaterThan(1.05); if (f[13] < 1.25 && q[13] < 1.25) { down++; expect(Math.abs(f[9])).toBeLessThan(0.06); if (m.lift >= 0) expect(Math.abs(q[14] - f[14])).toBeLessThan(0.12); } } expect(down).toBeGreaterThanOrEqual(2); }
    }));
  });
  it("가구는 고양이와 같은 블록이고, 앉는 자리 바로 밑에 받치는 블록이 있다", () => {
    for (const kind of ["lamp", "cattower", "wheel", "sofa", "box", "table"] as const) {
      const p = propOf(voxelFurniture(kind), "furniture"); expect(p.min[1]).toBeCloseTo(0); expect(p.blocks).toBeGreaterThan(20);
      const s = BLOCK / SCALE.furniture, g = new Grid(s); for (const c of gridOf(voxelFurniture(kind), s)) c.grid.cells.forEach((v, q) => g.cells.set(q, v));
      for (const q of FURNITURE_SPOTS[kind]) { let top = Math.floor(q.y / s + 0.6); while (top > 0 && !g.get(Math.floor(q.x / s), top - 1, Math.floor(q.z / s))) top--; expect(Math.abs(top * s - q.y), kind).toBeLessThan(0.8); }
    }
    expect(propOf(voxelFurniture("lamp"), "furniture").glow).toBeTruthy();
  });
});

describe("겹친 면(z 파이팅)", () => {
  type Q = { n: number[]; d: number; c: string; p: number[][] };
  const quads = (m: { v: Float32Array; i: Uint32Array }, M: Float32Array): Q[] => {
    const out: Q[] = [], at = (i: number) => { const x = m.v[i * STRIDE], y = m.v[i * STRIDE + 1], z = m.v[i * STRIDE + 2]; return [0, 1, 2].map((a) => M[a] * x + M[4 + a] * y + M[8 + a] * z + M[12 + a]); };
    for (let q = 0; q < m.i.length; q += 6) { const id = [...new Set(m.i.subarray(q, q + 6))].sort((a, b) => a - b), p = id.map(at), u = p[1].map((v, a) => v - p[0][a]), w = p[3].map((v, a) => v - p[0][a]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n), N = n.map((v) => v / l), o = id[0] * STRIDE + 6; out.push({ n: N, d: N[0] * p[0][0] + N[1] * p[0][1] + N[2] * p[0][2], c: [...m.v.subarray(o, o + 3)].map((v) => Math.round(v * 12)).join(), p }); }
    return out;
  };
  /** 다른 부위의 두 면이 같은 쪽을 보며 거의 같은 자리에 겹치고(0.01 안쪽 — 깊이 눈금의 백 배 넘는 여유. 고개가 흔들리며 스쳐 지나가는 면은 선 하나로 만날 뿐 얼룩지지 않는다) 색이 다르면 화면이 얼룩진다. 밑면은 카메라가 바닥 아래로 안 가서 안 보인다 */
  const fights = (A: Q[], B: Q[]) => { let k = 0; for (const a of A) for (const b of B) {
    if (a.c === b.c || a.n[1] < -0.7 || a.n[0] * b.n[0] + a.n[1] * b.n[1] + a.n[2] * b.n[2] < 0.999 || Math.abs(a.d - b.d) > 0.01) continue;
    const ax = a.n.map(Math.abs), skip = ax.indexOf(Math.max(...ax)), over = [0, 1, 2].filter((q) => q !== skip).every((q) => Math.min(Math.max(...a.p.map((v) => v[q])), Math.max(...b.p.map((v) => v[q]))) - Math.max(Math.min(...a.p.map((v) => v[q])), Math.min(...b.p.map((v) => v[q]))) > 0.05);
    if (over) k++; } return k; };
  it.each([["유르미", {}], ["삼색", { coat: "cheese", patterns: ["calico"], ear: "fold", tail: "long", fur: "short" }], ["치즈", { coat: "cheese", patterns: ["tabby", "white"], ear: "pointy", tail: "long", fur: "short", build: "chubby" }], ["날씬", { coat: "cream", patterns: ["point"], ear: "fold", tail: "long", fur: "medium", build: "slim", legs: "long" }]] as [string, Partial<NekoAppearance>][])("%s: 서고 앉고 자고 걸어도 부위끼리 같은 면이 안 겹친다", (_n, o) => {
    const a = { ...LOOK, ...o }, m = catMeshes(a);
    for (const pose of [{ t: 0, still: true }, { t: 0, still: true, sit: 1 }, { t: 0.8 }, { t: 2.2 }, { t: 0, still: true, nap: 1 }, { t: 1, walk: 1, gait: 0.8 }]) {
      const M = catPose(pose, m, ident()), tm = tailMatrices(tailRest(pose, M.hip, m.tail.length), M.hip), parts: [string, Q[]][] = [["body", quads(m.body, M.body)], ["head", quads(m.head, M.head)], ["face", quads(catFace(a, "basic"), M.head)], ...m.legs.map((l, i) => ["leg" + i, quads(l, M.legs[i])] as [string, Q[]]), ...m.tail.map((l, i) => ["tail" + i, quads(l, tm[i])] as [string, Q[]])];
      const bad: string[] = []; for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) { const k = fights(parts[i][1], parts[j][1]); if (k) bad.push(`${parts[i][0]}-${parts[j][0]}:${k}`); }
      expect(bad).toEqual([]);
    }
  });
  it("꼬리 마디는 앞 마디 속에 끼운 데가 더 가늘다(휘어도 겉면끼리 안 겹친다)", () => {
    for (const tail of ["fluffy", "long"] as const) for (const seg of catMeshes({ ...LOOK, tail }).tail.slice(1)) { let plug = 0, rest = 0; for (let i = 0; i < seg.v.length; i += STRIDE) { const w = Math.max(Math.abs(seg.v[i]), Math.abs(seg.v[i + 1])); if (seg.v[i + 2] > 0.01) plug = Math.max(plug, w); else rest = Math.max(rest, w); } expect(plug).toBeLessThan(rest * 0.92); }
  });
});

describe("변환", () => {
  it("움직임 줄이기(null)면 멈추고, 앉으면 몸이 기운다", () => {
    expect([...propMotion({ mesh: meshOf(new Grid(1)), grid: new Grid(1), mv: "spin", axis: [1, 2, 3] }, null)]).toEqual([...ident()]);
    expect([...catPose({ t: 0, sit: 1 }, FLAT, ident()).body]).not.toEqual([...catPose({ t: 0 }, FLAT, ident()).body]);
  });
  it("카메라가 보는 곳은 화면 가운데에 온다", () => {
    for (const half of [undefined, 40]) { const c = viewOf({ yaw: 0.7, pitch: 0.4, at: [3, 9, -2], dist: 120, aspect: 1.5, half }).m, p = mul(c, place(3, 9, -2)); expect(p[12] / p[15]).toBeCloseTo(0); expect(p[13] / p[15]).toBeCloseTo(0); expect(Math.abs(p[14] / p[15])).toBeLessThan(1); }
  });
});

describe("네모를 블록에 맞추기", () => {
  it("가운데 놓은 네모는 폭이 블록에 안 떨어져도 좌우가 같고, 속을 파도 네 벽이 다 남는다", () => {
    for (let w = 6; w < 22; w += 0.7) for (const size of [0.6, 0.857, 1, 1.7]) {
      const g = gridOf(validateVoxel({ parts: [{ t: "box", x: 0, y: 4, z: 0, w, h: 8, d: w, rad: 0, c: "red" }, { t: "box", x: 0, y: 8, z: 0, w: w - 2 * size, h: 12, d: w - 2 * size, rad: 0, c: "red", cut: true }] }), size)[0].grid, b = g.bounds();
      expect(b.min[0] + b.max[0], `${w}/${size}`).toBeCloseTo(0); const j = Math.floor(5 / size), n = Math.round(b.max[0] / size);
      for (const [i, k] of [[n - 1, 0], [-n, 0], [0, n - 1], [0, -n]]) expect(g.get(i, j, k), `${w}/${size} 벽 ${i},${k}`).toBeTruthy();
    }
  });
  it("종이 상자는 벽도 날개도 넷이다(사용자 2026-12-30 — 날개가 앞에만 있었다): 뒤는 서 있고 앞·양옆은 밖으로 늘어진다. 속은 비어 있다", () => {
    const g = propOf(voxelFurniture("box"), "furniture").parts[0].grid;
    for (const [x, z] of [[7, 0], [-8, 0], [0, 5], [0, -6]]) expect(g.get(x, 5, z), `벽 ${x},${z}`).toBeTruthy();
    for (const [x, y, z] of [[9, 4, 0], [-10, 4, 0], [0, 4, 7], [0, 9, -7]]) expect(g.get(x, y, z), `날개 ${x},${z}`).toBeTruthy();
    expect(g.get(0, 0, 0)).toBeTruthy(); expect(g.get(0, 3, 0)).toBeFalsy();
  });
});

describe("옷(옷 그림을 몸 겉에 입힌다)", () => {
  const RED: [number, number, number] = [220, 30, 30], CUFF: [number, number, number] = [30, 30, 220];
  /** 다 덮는 옷감. 캔버스 없이 본만 바꿔 본다 */
  const cloth = (cut: Cloth["cut"], o: Partial<Cloth> = {}): Cloth => ({ cut, short: false, at: (over) => (over && cut !== "cape" && cut !== "dress" ? null : RED), legs: [null, null, null, null], ...o });
  const red = (v: Float32Array) => { let n = 0; for (let i = 0; i < v.length; i += STRIDE) if (v[i + 6] > 0.75 && v[i + 7] < 0.2 && v[i + 8] < 0.2) n++; return n; };
  const lowest = (v: Float32Array, M: Float32Array) => { let y = Infinity; for (let i = 0; i < v.length; i += STRIDE) y = Math.min(y, M[1] * v[i] + M[5] * v[i + 1] + M[9] * v[i + 2] + M[13]); return y; };
  it("덮는 자리만 옷 색이 되고, 나중 옷이 위에 온다", () => {
    const bare = catMeshes(LOOK), half = catMeshes(LOOK, [cloth("top", { at: (o, x) => (!o && x > 0 ? RED : null) })]);
    expect(red(bare.body.v)).toBe(0); expect(red(half.body.v)).toBeGreaterThan(100); for (let i = 0; i < half.body.v.length; i += STRIDE) if (half.body.v[i + 6] > 0.75 && half.body.v[i + 7] < 0.2) expect(half.body.v[i + 2]).toBeGreaterThan(-4.5);
    expect(red(catMeshes(LOOK, [cloth("pants"), cloth("top", { at: (o) => (o ? null : CUFF) })]).body.v)).toBe(0);
  });
  it("소매는 다리의 그 몫까지만 덮고 끝동이 있다", () => {
    const m = catMeshes({ ...LOOK, legs: "long" }, [cloth("top", { legs: [null, { reach: 0.5, col: RED, cuff: CUFF }, null, { reach: 0.5, col: RED, cuff: CUFF }] })]);
    expect(red(m.legs[0].v) + red(m.legs[1].v)).toBeGreaterThan(0); expect(red(m.legs[2].v)).toBe(0); expect(red(m.legs[6].v) + red(m.legs[7].v)).toBe(0);
    let cuff = 0; for (const l of m.legs.slice(0, 2)) for (let i = 0; i < l.v.length; i += STRIDE) if (l.v[i + 8] > 0.75 && l.v[i + 6] < 0.2) cuff++; expect(cuff).toBeGreaterThan(0);
  });
  it("망토와 치마는 어느 자세에서도 바닥을 안 뚫는다", () => {
    for (const legs of ["short", "normal", "long"] as const) for (const build of ["slim", "normal", "chubby"] as const) {
      const a = { ...LOOK, legs, build }, cape = catMeshes(a, [cloth("cape")]), skirt = catMeshes(a, [cloth("dress")]), bare = catMeshes(a); // 몸은 체형마다 한 번만 만든다(느리다)
      for (const pose of [{ t: 0.7 }, { t: 0, sit: 1 }, { t: 0, sit: 0.5 }, { t: 0, nap: 1 }, { t: 1, walk: 1, gait: 2 }]) {
        const M = catPose(pose, cape, ident()), body = catPose(pose, skirt, ident()).body, say = `${legs} ${build} ${JSON.stringify(pose)}`;
        cape.drape!.rows.forEach((g, i) => expect(lowest(g.v, M.drape[i]), `${say} ${i}`).toBeGreaterThan(-1.3));
        expect(lowest(skirt.body.v, body), `치마 ${say}`).toBeGreaterThan(Math.min(0, lowest(bare.body.v, body)) - 1.3);
      }
    }
    expect(catMeshes(LOOK, [cloth("cape", { short: true })]).drape!.rows.length).toBeLessThan(catMeshes(LOOK, [cloth("cape")]).drape!.rows.length); expect(catPose({ t: 0 }, FLAT, ident()).drape).toEqual([]);
  });
  it("망토는 목에서만 매여 있다: 가만히 있으면 등에 얹히고, 걸으면 목덜미부터 통째로 떠서 날린다", () => {
    const m = catMeshes(LOOK, [cloth("cape")]), D = m.drape!, n = D.rows.length / 3, spine = (M: ReturnType<typeof catPose>) => Array.from({ length: n }, (_, i) => M.drape[i * 3]);
    const local = (M: ReturnType<typeof catPose>, d: Float32Array) => { const I = M.body, a = d[13] - I[13], b = d[14] - I[14]; return { y: a * I[5] + b * I[6], z: a * I[9] + b * I[10] }; };
    const rest = catPose({ t: 0, still: true }, m, ident()), at = (gait: number) => catPose({ t: 0, still: true, walk: 1, gait }, m, ident()), stride = Array.from({ length: 24 }, (_, g) => at((g / 24) * Math.PI * 2));
    expect(n).toBe(7); expect(D.z).toBeGreaterThan(2); expect(D.z - n * D.step).toBeGreaterThan(-13); // 꼬리 뿌리 앞에서 끝난다
    for (const d of spine(rest)) expect(Math.abs(local(rest, d).y - D.y)).toBeLessThan(0.6);
    for (const M of stride) { const h = spine(M).map((d) => local(M, d).y - D.y); expect(Math.abs(h[0])).toBeLessThan(0.05); expect(h[Math.floor(n / 2)]).toBeGreaterThan(1); expect(h[n - 1]).toBeGreaterThan(1); } // 등 가운데도 떠 있다(끝만 날리지 않는다)
    const swing = (i: number) => { const y = stride.map((M) => local(M, spine(M)[i]).y); return Math.max(...y) - Math.min(...y); }; expect(swing(n - 1)).toBeGreaterThan(swing(2) + 0.3);
  });
  it("망토의 띠는 끊기지 않고, 등을 파고들지 않고, 옆자락이 등 띠에 붙어 있다", () => {
    const m = catMeshes(LOOK, [cloth("cape")]), D = m.drape!, n = D.rows.length / 3;
    for (const pose of [{ t: 0 }, { t: 0, sit: 1 }, { t: 0, walk: 1, gait: 1 }, { t: 0, walk: 0.3, gait: 2 }, { t: 0, nap: 1 }, { t: 0, air: 1 }]) {
      const M = catPose(pose, m, ident()), I = M.body;
      for (let i = 0; i < n; i++) {
        const d = M.drape[i * 3], y = (d[13] - I[13]) * I[5] + (d[14] - I[14]) * I[6], z = (d[13] - I[13]) * I[9] + (d[14] - I[14]) * I[10]; if (z > D.back) expect(y).toBeGreaterThan(D.y - 0.2);
        if (i) { const a = M.drape[i * 3 - 3]; expect(Math.hypot(a[13] - a[9] * D.step - d[13], a[14] - a[10] * D.step - d[14])).toBeLessThan(0.01); }
        for (const [q, w] of [[-1, M.drape[i * 3 + 1]], [1, M.drape[i * 3 + 2]]] as const) { expect(w[12]).toBeCloseTo(q * D.half); expect(w[13]).toBeCloseTo(d[13]); expect(w[14]).toBeCloseTo(d[14]); expect(q * w[0] * q).toBeGreaterThan(0); }
      }
    }
  });
});
