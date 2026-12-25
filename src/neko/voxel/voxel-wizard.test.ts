import { expect, it } from "vitest";
import type { NekoAppearance } from "../engine/neko-engine";
import { ACT_CELL, inflate } from "./voxel-act";
import { catMeshes } from "./voxel-cat";
import { STRIDE, type MeshData } from "./voxel-mesh";
import { castAt, wizardOf } from "./voxel-wizard";

const LOOK: NekoAppearance = { coat: "cheese", color: "#e2984a", patterns: [], seed: 3, eye: "green", fur: "short", ear: "pointy", tail: "long", build: "normal", legs: "normal", soft: 0.6 };
const span = (m: MeshData, a: number) => { let lo = Infinity, hi = -Infinity; for (let i = a; i < m.v.length; i += STRIDE) { lo = Math.min(lo, m.v[i]); hi = Math.max(hi, m.v[i]); } return [lo, hi]; };
it("마법: 처음엔 아무것도 안 바뀐 네코고, 끝에는 모자를 쓰고 빛에 감싸인다. 도중에 튀지 않는다", () => {
  const a = castAt(0), z = castAt(1); expect([a.sit, a.hat, a.staff.size, a.flash, a.sparks.length]).toEqual([0, 0, 0, 0, 0]); expect(z.hat).toBeCloseTo(1); expect(z.staff.size).toBeCloseTo(1); expect(z.flash).toBeCloseTo(1); expect(z.drop).toBeCloseTo(0);
  let was = castAt(0), most = 0; for (let u = 0.01; u <= 1.0001; u += 0.01) { const c = castAt(u); expect(Math.abs(c.sit - was.sit)).toBeLessThan(0.08); expect(Math.hypot(c.staff.x - was.staff.x, c.staff.y - was.staff.y)).toBeLessThan(3); expect(c.staff.y).toBeGreaterThan(4); most = Math.max(most, c.sparks.length); was = c; } expect(most).toBeGreaterThan(8);
});
it("모자는 귀 사이 정수리에 앉고, 털색마다 색이 다르다", () => {
  for (const ear of ["pointy", "round", "fold"] as const) for (const fur of ["short", "long"] as const) { const a = { ...LOOK, ear, fur }, m = catMeshes(a), w = wizardOf(a, m.head), [, hi] = span(m.head, 1); expect(w.at[1]).toBeGreaterThan(20); expect(w.at[1]).toBeLessThan(hi + 0.1); expect(span(w.hat, 0)[1]).toBeLessThan(12); }
  const tone = (a: NekoAppearance) => [...wizardOf(a, catMeshes(a).head).hat.v.slice(6, 9)].join(); expect(tone(LOOK)).not.toBe(tone({ ...LOOK, coat: "gray" }));
});
it("활동 소품: 진한 칸만 블록이 되고 가운데가 더 두툼하다. 바닥 칸이 y 0 에서 시작한다", () => {
  const w = 12, h = 10, px = new Uint8ClampedArray(w * h * 4), dot = (x: number, y: number, a: number) => px.set([200, 80, 40, a], (y * w + x) * 4); expect(inflate(px, w, h, 0, h)).toBeNull();
  dot(0, 0, 60); expect(inflate(px, w, h, 0, h)).toBeNull(); // 옅은 그림자
  for (let y = 3; y < 10; y++) for (let x = 2; x < 9; x++) dot(x, y, 255);
  const m = inflate(px, w, h, 0, h)!, [x0, x1] = span(m, 0), [y0, y1] = span(m, 1), thick = (x: number) => { let d = 0; for (let i = 0; i < m.v.length; i += STRIDE) if (Math.abs(m.v[i] - x * ACT_CELL) < 0.01) d = Math.max(d, m.v[i + 2]); return d; };
  expect(x0).toBeCloseTo(2 * ACT_CELL); expect(x1).toBeCloseTo(9 * ACT_CELL); expect(y0).toBeCloseTo(0); expect(y1).toBeCloseTo(7 * ACT_CELL); expect(thick(5)).toBeGreaterThan(thick(2) * 2);
});
