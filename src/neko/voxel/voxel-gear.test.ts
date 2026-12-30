// @vitest-environment jsdom
import { expect, it } from "vitest";
import { validateShape } from "../engine/gift-shape";
import { STRIDE } from "./voxel-mesh";
import { crownOf, phonesOf, standing } from "./voxel-gear";
import { catMeshes, catPose, tailRest } from "./voxel-cat";
import { place } from "./voxel-gl";
import type { NekoAppearance } from "../engine/neko-engine";

const box = (v: Float32Array) => { const lo = [9e9, 9e9, 9e9], hi = [-9e9, -9e9, -9e9]; for (let i = 0; i < v.length; i += STRIDE) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], v[i + a]); hi[a] = Math.max(hi[a], v[i + a]); } return { lo, hi }; };
const LOOK: NekoAppearance = { coat: "cheese", color: "#e2984a", patterns: [], seed: 3, eye: "green", fur: "short", ear: "pointy", tail: "long", build: "normal", legs: "normal", soft: 0.6 };
const m = catMeshes(LOOK);

it("모자: 칸 바닥에서 위로 서고 앞뒤 가운데가 0. 꼬리 것은 칸 가운데가 0", () => {
  const s = validateShape({ parts: [{ t: "rrect", x: 0, y: -16, w: 20, h: 32, rad: 0, rot: 0, c: "red" }] }), hat = box(standing("head", s)!.v), bow = box(standing("tail", s)!.v);
  expect(hat.lo[1]).toBeCloseTo(0, 0); expect(hat.hi[1]).toBeGreaterThan(10); expect(hat.lo[2] + hat.hi[2]).toBeCloseTo(0, 3); expect(bow.lo[1] + bow.hi[1]).toBeCloseTo(0, 0);
});
it("헤드폰: 띠는 정수리 위로 지나고 컵은 볼 밖에 있다", () => {
  const top = crownOf(m.head), p = box(phonesOf([80, 120, 200], top).v); expect(p.hi[1]).toBeGreaterThan(top.y); expect(p.hi[0]).toBeGreaterThan(11); expect(p.lo[0]).toBeCloseTo(-p.hi[0], 3);
});
it.each(["pointy", "round", "fold"] as const)("헤드폰(%s 귀): 컵은 옆에서 본 머리 한가운데에 붙어 있다 — 목덜미에 걸리지 않는다", (ear) => {
  const { head } = catMeshes({ ...LOOK, ear }), v = phonesOf([80, 120, 200], crownOf(head)).v, cup = Float32Array.from(Array.from({ length: v.length / STRIDE }, (_, i) => v.slice(i * STRIDE, (i + 1) * STRIDE)).filter((q) => q[0] > 11.5).flatMap((q) => [...q])), c = box(cup), h = box(head.v);
  const mid = (c.lo[2] + c.hi[2]) / 2, face = 16.2, back = h.lo[2]; expect(mid).toBeGreaterThan((face + back) / 2 - 0.5); expect(mid).toBeLessThan((face + back) / 2 + 2);
  const inner = Math.min(...Array.from({ length: v.length / STRIDE }, (_, i) => (v[i * STRIDE + 1] < 18 ? Math.abs(v[i * STRIDE]) : 99))); expect(inner).toBeLessThanOrEqual(8.8); // 볼 겉면 안쪽까지 들어간다(틈이 없다)
});
it("꼬리로 하는 말: 반가우면 바짝 서고, 시무룩하면 내려간다", () => {
  const pose = { t: 0, still: true }, hip = catPose(pose, m, place(0, 0, 0)).hip, end = (say?: Parameters<typeof tailRest>[3]) => tailRest(pose, hip, 6, say)[6][1], none = { up: 0, down: 0, shake: 0, wag: 0 };
  expect(end(none)).toBe(end()); expect(end({ ...none, up: 1 })).toBeGreaterThan(end() + 1); expect(end({ ...none, down: 1 })).toBeLessThan(end() - 5);
});
