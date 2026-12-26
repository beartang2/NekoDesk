// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import type { NekoAppearance } from "../engine/neko-engine";
import { catMeshes } from "./voxel-cat";
import { boundsOf } from "./voxel-pick";
import { BALLOON, CANOPY, backOf, balloonMesh, bootOf, bubbleMesh, canopyMesh, jetOf, nozzlesOf, packOf, packRings, padOf, padRing, planeMesh, ribbon, seam, starMesh, strapsOf, tint, wingMesh, type RGB } from "./voxel-ride";

const LOOK: NekoAppearance = { coat: "cheese", color: "#e2984a", patterns: [], seed: 3, eye: "green", fur: "short", ear: "pointy", tail: "long", build: "normal", legs: "normal", soft: 0.6 }, INK: RGB = [139, 92, 246];
const inside = (p: readonly number[], { lo, hi }: { lo: readonly number[]; hi: readonly number[] }, pad = 0.6) => p.every((v, a) => v >= lo[a] - pad && v <= hi[a] + pad);

describe("탈것의 덩어리", () => {
  it.each(["slim", "normal", "chubby"] as const)("메는 것은 체형(%s)이 달라도 등에 얹히고, 멜빵은 몸의 겉면을 두른다", (build) => {
    const { body } = catMeshes({ ...LOOK, build }), back = backOf(body), torso = boundsOf(body), straps = boundsOf(strapsOf(body, INK)); expect(back).toBeGreaterThan(torso.lo[1]); expect(back).toBeLessThanOrEqual(torso.hi[1]);
    for (const d of [packOf(back, INK), jetOf(back, INK), padOf(back, INK)]) { const { lo, hi } = boundsOf(d); expect(lo[1]).toBeLessThan(back); expect(hi[1]).toBeGreaterThan(back); } // 등에 걸쳐 있다: 떠 있지도, 파묻히지도 않는다
    expect(straps.lo[1]).toBeLessThan(torso.lo[1] + 3); expect(straps.hi[1]).toBeGreaterThan(back - 1); for (const a of [0, 1]) { expect(straps.lo[a]).toBeGreaterThan(torso.lo[a] - 1); expect(straps.hi[a]).toBeLessThan(torso.hi[a] + 1); }
  });
  it("줄을 매는 고리와 불꽃 자리는 그 덩어리 위에 있다", () => {
    const back = 12, pack = boundsOf(packOf(back, INK)), jet = boundsOf(jetOf(back, INK)), pad = boundsOf(padOf(back, INK)); for (const p of packRings(back)) expect(inside(p, pack)).toBe(true); expect(inside(padRing(back), pad)).toBe(true);
    for (const p of nozzlesOf(back)) { expect(inside(p, jet)).toBe(true); expect(p[2]).toBeCloseTo(jet.lo[2], 0); } for (let i = 0; i < 8; i++) expect(Math.hypot(seam(i)[0], seam(i)[2])).toBeCloseTo(CANOPY * 0.97);
  });
  it("부츠는 발을 다 감싸고, 날개는 옆으로 뻗어 좌우가 대칭이다", () => {
    const foot = catMeshes(LOOK).legs[8], f = boundsOf(foot), b = boundsOf(bootOf(foot, INK)); for (let a = 0; a < 3; a++) { expect(b.lo[a]).toBeLessThan(f.lo[a]); expect(b.hi[a]).toBeGreaterThan(f.hi[a]); }
    for (let i = 0; i < 3; i++) { const r = boundsOf(wingMesh(i, 1, [200, 150, 90], INK)), l = boundsOf(wingMesh(i, -1, [200, 150, 90], INK)); expect(r.hi[0]).toBeGreaterThan(5); expect(l.lo[0]).toBeCloseTo(-r.hi[0], 0); expect(r.lo[2]).toBeCloseTo(l.lo[2]); }
  });
  it("떠 있는 것은 저마다의 기준이 0 이다: 풍선은 매듭, 갓은 아랫단, 별은 앉는 윗면", () => {
    const b = boundsOf(balloonMesh([246, 184, 200])), c = boundsOf(canopyMesh(INK)), s = boundsOf(starMesh([255, 212, 82], [255, 243, 190])); expect(b.lo[1]).toBeGreaterThan(-2); expect(b.hi[1]).toBeGreaterThan(BALLOON.up); expect(c.lo[1]).toBeGreaterThanOrEqual(-0.1); expect(s.hi[1]).toBeLessThan(0.6); expect(boundsOf(planeMesh(INK)).hi[2]).toBeGreaterThan(25);
    const { film, rim } = bubbleMesh(INK); expect(boundsOf(film).hi[2]).toBeGreaterThan(18); expect(boundsOf(rim).hi[2]).toBeLessThan(2); expect(tint([0, 0, 0], 1)).toEqual([255, 255, 255]);
  });
  it("띠는 두 점을 정확히 잇고, 폭은 옆으로 놓인다", () => { const m = ribbon([1, 2, 3], [4, 6, 3], [0, 0, 1], 8, 1), at = (y: number) => [0, 1, 2].map((a) => m[4 + a] * y + m[12 + a]); at(-0.5).forEach((v, a) => expect(v).toBeCloseTo([1, 2, 3][a])); at(0.5).forEach((v, a) => expect(v).toBeCloseTo([4, 6, 3][a])); expect(Math.hypot(m[0], m[1], m[2])).toBeCloseTo(8); expect(Math.abs(m[2])).toBeCloseTo(8); });
});
