import { describe, expect, it } from "vitest";
import type { GiftShape } from "../engine/gift-shape";
import { validateShape } from "../engine/gift-shape";
import type { NekoAppearance } from "../engine/neko-engine";
import { BLOCK, catFace, catMeshes, catPose } from "./voxel-cat";
import { FURNITURE_SPOTS, voxelFurniture } from "./voxel-furniture";
import { ident, mul, place, viewOf } from "./voxel-gl";
import { Grid, gridOf, gridOfFlat } from "./voxel-grid";
import { STRIDE, meshOf } from "./voxel-mesh";
import { SCALE, propMotion, propOf } from "./voxel-prop";
import { DEFAULT_VOXEL, MAX_VOXEL_PARTS, validateVoxel } from "./voxel-shape";

const LOOK: NekoAppearance = { coat: "custom", color: "#8b5cf6", patterns: ["point", "tabby"], seed: 3, eye: "blue", fur: "long", ear: "round", tail: "fluffy", build: "normal", legs: "normal", soft: 0.6 };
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

describe("2D 그림 → 블록", () => {
  const apple: GiftShape = validateShape({ parts: [{ t: "circle", x: 0, y: -10, r: 9, c: "red" }, { t: "circle", x: -3, y: -12, r: 2.5, c: "white" }, { t: "line", pts: [[0, -18], [2, -23]], w: 1, c: "brown" }] });
  it("둥근 것은 부풀고, 덧그린 색이 앞뒤에 보이고, 위아래가 안 뒤집힌다", () => {
    const g = gridOfFlat(apple, 1)[0].grid, b = g.bounds();
    expect(b.max[2]).toBeGreaterThan(5); expect(b.max[1]).toBeGreaterThan(20); expect(b.min[1]).toBeGreaterThanOrEqual(0);
    const col = (dir: 1 | -1) => { for (let k = 12 * dir; k !== 0; k -= dir) { const c = g.get(-3, 12, k); if (c) return c.c[1]; } return 0; };
    expect(col(1)).toBeGreaterThan(200); expect(col(-1)).toBeGreaterThan(200);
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

describe("네코와 가구", () => {
  it("꾸미기 값마다 만들어지고, 삼각형이 폰에 부담스럽지 않다", () => {
    for (const o of [{}, { ear: "fold", tail: "bob", build: "chubby", legs: "short", fur: "short" }, { coat: "cheese", patterns: ["calico"], ear: "pointy", legs: "long", build: "slim" }] as Partial<NekoAppearance>[]) {
      const m = catMeshes({ ...LOOK, ...o }), tris = [m.body, m.head, m.tail, ...m.legs].reduce((n, d) => n + d.i.length / 3, 0);
      expect(m.legs).toHaveLength(4); expect(tris).toBeGreaterThan(800); expect(tris).toBeLessThan(6000);
    }
  });
  it("털색은 꾸미기 값을 따르고, 표정마다 눈이 다르다", () => {
    const red = (a: NekoAppearance) => { const v = catMeshes(a).body.v; let n = 0; for (let i = 6; i < v.length; i += STRIDE) n += v[i]; return n / (v.length / STRIDE); };
    expect(red({ ...LOOK, coat: "black", patterns: [] })).toBeLessThan(0.2); expect(red({ ...LOOK, coat: "white", patterns: [] })).toBeGreaterThan(0.85);
    const v = (m: Parameters<typeof catFace>[1], g?: [number, number]) => catFace(LOOK, m, g).v.join();
    expect(new Set([v("basic"), v("happy"), v("sleep"), v("sleepy"), v("sulk"), v("wow"), v("basic", [2, 0])]).size).toBe(7);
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

describe("변환", () => {
  it("움직임 줄이기(null)면 멈추고, 앉으면 몸이 기운다", () => {
    expect([...propMotion({ mesh: meshOf(new Grid(1)), mv: "spin", axis: [1, 2, 3] }, null)]).toEqual([...ident()]);
    expect([...catPose({ t: 0, sit: 1 }, 0, ident()).body]).not.toEqual([...catPose({ t: 0 }, 0, ident()).body]);
  });
  it("카메라가 보는 곳은 화면 가운데에 온다", () => {
    for (const half of [undefined, 40]) { const c = viewOf({ yaw: 0.7, pitch: 0.4, at: [3, 9, -2], dist: 120, aspect: 1.5, half }).m, p = mul(c, place(3, 9, -2)); expect(p[12] / p[15]).toBeCloseTo(0); expect(p[13] / p[15]).toBeCloseTo(0); expect(Math.abs(p[14] / p[15])).toBeLessThan(1); }
  });
});
