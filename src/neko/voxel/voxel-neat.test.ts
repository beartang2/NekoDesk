import { describe, expect, it } from "vitest";
import { rgbFor, validateShape } from "../engine/gift-shape";
import { neatFlat } from "./voxel-flat";
import { Grid, type Chunk } from "./voxel-grid";
import { clad, dressed } from "./voxel-material";
import { neatOf } from "./voxel-neat";
import { cellOf, propOf } from "./voxel-prop";
import { validateVoxel } from "./voxel-shape";
import { sideView, type Side } from "./voxel-views";

const S = cellOf("gift"), neat = (parts: unknown[]) => neatOf(validateVoxel({ parts }), S), box = (o: object) => ({ t: "box", x: 0, y: 6, z: 0, w: 12, h: 12, d: 12, c: "red", ...o });
const cells = (c: Chunk[]) => [...c[0].grid.cells].map(([k, v]) => ({ at: Grid.at(k), v }));
/** 뚫려 보이는 칸(윤곽 안쪽의 빈 칸) */
const holes = (c: Chunk[], side: Side) => { const { rows, w, h } = sideView(c, side), out = rows.map((r) => r.map((q) => !q)), stack: [number, number][] = []; for (let x = 0; x < w; x++) stack.push([x, 0], [x, h - 1]); for (let y = 0; y < h; y++) stack.push([0, y], [w - 1, y]); while (stack.length) { const [x, y] = stack.pop()!; if (x < 0 || y < 0 || x >= w || y >= h || !out[y][x]) continue; out[y][x] = false; stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]); } return out.flat().filter(Boolean).length; };

describe("깔끔하게 쌓기", () => {
  it("속을 판 상자는 크기가 어떻든 네 벽과 바닥이 남고 위가 뚫려 있다", () => {
    for (let w = 10; w <= 30; w += 1.3) for (const thick of [0.6, 1.5, 3]) {
      const c = neat([box({ y: 7, w, h: 14, d: w * 0.8 }), box({ y: 7 + thick, w: w - thick * 2, h: 14, d: w * 0.8 - thick * 2, cut: true })]), g = c[0].grid, b = cells(c).map((q) => q.at), lo = [0, 1, 2].map((a) => Math.min(...b.map((q) => q[a]))), hi = [0, 1, 2].map((a) => Math.max(...b.map((q) => q[a]))), mx = Math.floor((lo[0] + hi[0]) / 2), mz = Math.floor((lo[2] + hi[2]) / 2);
      for (const [i, k] of [[lo[0], mz], [hi[0], mz], [mx, lo[2]], [mx, hi[2]]]) expect(g.get(i, 2, k), `${w}/${thick}`).toBeTruthy();
      if (hi[0] - lo[0] > 1 && hi[2] - lo[2] > 1) { expect(g.get(mx, hi[1], mz), `${w}/${thick}`).toBeUndefined(); expect(g.get(mx, 0, mz)).toBeTruthy(); }
    }
  });
  it("손잡이는 가늘어도 구멍이 보이고, 컵에 담긴 것은 벽을 안 뚫는다", () => {
    for (let r = 2.6; r < 6; r += 0.4) for (let x = 8; x < 12; x += 0.7) expect(holes(neat([{ t: "tube", x: 0, y: 9, z: 0, r: 8, len: 18, c: "blue" }, { t: "tube", x, y: 9, z: 0, r, len: 2, axis: "z", hole: r * 0.5, c: "blue" }]), "front"), `${r}/${x}`).toBeGreaterThan(0);
    const cup = neat([{ t: "tube", x: 0, y: 9, z: 0, r: 8, len: 18, c: "blue" }, { t: "tube", x: 0, y: 11, z: 0, r: 6.6, len: 17, c: "blue", cut: true }, { t: "tube", x: 0, y: 11, z: 0, r: 6.6, len: 3, c: "red" }]), red = (s: Side) => sideView(cup, s).rows.flat().some((q) => q && q[0] > q[2] + 60);
    expect(red("top")).toBe(true); for (const s of ["front", "back", "left", "right"] as const) expect(red(s), s).toBe(false);
  });
  it("좌우가 똑같고, 떨어진 두 눈은 안 붙고 파묻히지 않고 앞에서만 보인다", () => {
    for (let w = 14; w < 30; w += 0.9) for (const x of [2.2, 3, 4.5]) {
      const c = neat([{ t: "ball", x: 0, y: 9, z: 0, rx: w / 2, ry: 9, rz: 8, c: "orange" }, { t: "ball", x, y: 11, z: 6.4, rx: 1, ry: 1, rz: 0.8, c: "black", mirror: true }]), rows = sideView(c, "front").rows, dark = (r: typeof rows) => r.map((q) => q.map((v) => +!!(v && v[0] < 90)).join(""));
      for (const r of rows) expect(r.map((v) => (v ? v[0] : 0)), `${w}/${x}`).toEqual([...r].reverse().map((v) => (v ? v[0] : 0)));
      expect(dark(rows).filter((r) => /^0*1+0+1+0*$/.test(r)).length, `${w}/${x}`).toBe(1); expect(dark(sideView(c, "back").rows).join("")).not.toContain("1");
    }
  });
  it("꼭지처럼 얹은 것은 떠 있지 않고 몸통에 닿는다. 도는 것은 제 가운데로 돈다", () => {
    for (let h = 10; h < 20; h += 0.7) { const at = cells(neat([{ t: "ball", x: 0, y: h / 2, z: 0, rx: 9, ry: h / 2, rz: 9, c: "red" }, { t: "ball", x: 0, y: h + 1.2, z: 0, rx: 0.8, ry: 1.2, rz: 0.8, c: "brown" }])), on = new Set(at.map((q) => q.at[1])); for (let y = 0; y <= Math.max(...on); y++) expect(on.has(y), `${h}`).toBe(true); expect(at.some((q) => q.v.q === 1)).toBe(true); }
    const [, spin] = neat([box({ w: 3, d: 3 }), box({ y: 13, z: 3, w: 18, h: 2, d: 1.5, mv: "spin", ax: 0, ay: 13 })]), b = spin.grid.bounds(); expect(spin.axis[0]).toBeCloseTo((b.min[0] + b.max[0]) / 2); expect(spin.axis[1]).toBeCloseTo((b.min[1] + b.max[1]) / 2);
  });
  it("도형이 하나뿐이어도, 무엇이 와도 빈손이 아니고 바닥 밑으로 안 내려간다", () => {
    for (const p of [box({ w: 0.5, h: 0.5, d: 0.5, y: 0.2 }), { t: "cone", x: 0, y: 6, z: 0, r: 6, r2: 0, h: 12, c: "red" }, { t: "bar", x: -9, y: 1, z: 0, x2: 9, y2: 14, z2: 3, r: 0.4, c: "red" }, { t: "ball", x: 12, y: 2, z: -12, rx: 5, ry: 5, rz: 5, c: "red" }]) { const at = cells(neat([p])); expect(at.length).toBeGreaterThan(0); for (const q of at) expect(q.at[1]).toBeGreaterThanOrEqual(0); }
  });
});

describe("옛 2D 선물도 같은 느낌으로", () => {
  const flat = (parts: unknown[], title: string, body = "") => neatOf(neatFlat(validateShape({ parts }), S, { title, body }), S);
  it("둥근 것은 앞뒤로도 둥글고, 밝은 점은 혹이 아니라 윤기가 된다", () => {
    const c = flat([{ t: "circle", x: 0, y: -10, r: 10, c: "red" }, { t: "circle", x: -4, y: -13, r: 2, c: "red.light" }], "사과"), b = c[0].grid.bounds(); expect(b.max[2] - b.min[2]).toBeCloseTo(b.max[0] - b.min[0]); expect(new Set(cells(c).map((q) => q.v.m))).toEqual(new Set(["shiny"]));
  });
  it("컵은 위가 뚫리고 손잡이에 구멍이 있다. 눈은 앞에만, 귀는 몸통 위로 나온다", () => {
    const mug = flat([{ t: "circle", x: 9, y: -10, r: 6, c: "blue.dark" }, { t: "circle", x: 9, y: -10, r: 3.2, c: "white" }, { t: "rrect", x: -2, y: -10, w: 19, h: 20, rad: 3, c: "blue" }], "머그컵"); expect(holes(mug, "front")).toBeGreaterThan(0); const top = sideView(mug, "top").rows; expect(top[Math.floor(top.length / 2)][3]![3]).toBeGreaterThan(0.5);
    const bear = flat([{ t: "circle", x: -7, y: -21, r: 4, c: "brown" }, { t: "circle", x: 7, y: -21, r: 4, c: "brown" }, { t: "circle", x: 0, y: -12, r: 11.5, c: "brown" }, { t: "dot", x: -4, y: -14, r: 1.5, c: "black" }, { t: "dot", x: 4, y: -14, r: 1.5, c: "black" }], "곰돌이"), rows = sideView(bear, "front").rows, first = rows[0].map((v) => (v ? 1 : 0)).join("");
    expect(first).toMatch(/^0*1+0+1+0*$/); expect(sideView(bear, "back").rows.flat().some((v) => v && v[0] < 90)).toBe(false);
  });
});

describe("받침 위에 선 둥근 것(달 무드등)", () => {
  const moon = { glow: "gold", parts: [{ t: "poly", pts: [[-6, -5.5], [6, -5.5], [8, -2.5], [-8, -2.5]], c: "brown" }, { t: "rrect", x: 0, y: -1.5, w: 21, h: 3, rad: 0.8, c: "brown.dark" }, { t: "circle", x: 0, y: -18.5, r: 12.6, c: "yellow.dark" }, { t: "circle", x: 0, y: -18.5, r: 11, c: "gold.light" }, { t: "circle", x: 4, y: -15, r: 2.8, c: "gold.dark" }] };
  const rim = rgbFor("yellow.dark").join(), size = (p: { min: number[]; max: number[] }, a: number) => p.max[a] - p.min[a];
  for (const kind of ["gift", "furniture"] as const) {
    it(`${kind}: 설명에 스친 낱말이 있어도 공이고, 테두리 색이 옆을 두르지 않고, 구덩이가 튀어나오지 않는다`, () => {
      for (const body of ["", "종이처럼 은은한 빛", "화분 옆에 두는 달"]) { const p = propOf(validateShape(moon), kind, { title: "달 무드등", body }), g = p.parts[0].grid; expect(size(p, 2) / size(p, 0), body).toBeCloseTo(1, 1); expect([...g.cells.values()].some((c) => c.c.join() === rim), body).toBe(false); }
      expect(size(propOf(validateShape(moon), kind, { title: "밤의 선물", body: "종이처럼 은은한 빛" }), 2)).toBeGreaterThan(size(propOf(validateShape(moon), kind, { title: "종이 카드" }), 2) * 4);
    });
    it(`${kind}: 받침은 앞뒤로도 폭만큼 있다`, () => {
      const at = [...propOf(validateShape(moon), kind, { title: "달 무드등" }).parts[0].grid.cells.keys()].map(Grid.at).filter((q) => q[1] === 0), wide = (a: number) => Math.max(...at.map((q) => q[a])) - Math.min(...at.map((q) => q[a])) + 1; expect(Math.abs(wide(0) - wide(2))).toBeLessThanOrEqual(1);
    });
  }
  it("동그라미뿐인 동전은 설명대로 납작하고 테두리가 남는다", () => {
    const p = propOf(validateShape({ parts: [{ t: "circle", x: 0, y: -10, r: 10, c: "yellow.dark" }, { t: "circle", x: 0, y: -10, r: 7.5, c: "gold.light" }] }), "gift", { title: "작은 선물", body: "길에서 주운 동전" }); expect(size(p, 2)).toBeLessThan(size(p, 0) / 5); expect(new Set([...p.parts[0].grid.cells.values()].map((c) => c.c.join())).size).toBeGreaterThan(1);
  });
});

describe("재질", () => {
  const cube = (m: string, n = 8) => { const g = new Grid(1); for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) for (let k = 0; k < n; k++) g.set(i, j, k, { c: [120, 120, 120], a: 1, e: false, m: m as never, q: 0 }); return g; };
  it("여섯 재질이 서로 다르게 보이고, 모양은 안 바꾼다. 유리만 비친다", () => {
    const seen = new Set<string>(); for (const m of ["shiny", "glass", "metal", "cloth", "wood", "fur"] as const) { const g = cube(m), n = g.cells.size; clad(g, [...g.cells.keys()], m); expect(g.cells.size).toBe(n); expect([...g.cells.values()].some((c) => c.a < 1)).toBe(m === "glass"); seen.add([...g.cells.values()].map((c) => c.c.map(Math.round)).join("|")); } expect(seen.size).toBe(6);
  });
  it("스스로 빛나는 것과 작은 장식은 안 칠한다. 재질이 없으면 블록 그대로", () => {
    const g = cube("metal", 2); clad(g, [...g.cells.keys()], "metal"); expect([...g.cells.values()].every((c) => c.c[0] === 120)).toBe(true);
    const plain = new Grid(1); plain.set(0, 0, 0, { c: [9, 9, 9], a: 1, e: false }); expect(dressed(plain, true).i.length / 6).toBe(6); expect(dressed(cube("wood", 1), true).i.length / 6).toBe(24);
  });
  it("선물 하나가 폰에 부담스럽지 않다", () => { expect(propOf(validateVoxel({ parts: [box({ y: 14, w: 28, h: 28, d: 28, m: "fur" })] }), "gift").parts.reduce((n, p) => n + p.mesh.i.length / 3, 0)).toBeLessThan(6000); });
});
