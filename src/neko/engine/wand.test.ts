import { expect, it } from "vitest";
import { Lean, biteAt, rodTip, setDepth, stepString, type RopePoint, type Vec3 } from "./wand";

const SEG = 7, N = 9, DT = 1 / 120, FLOOR = 200, rope = (tip: Vec3): RopePoint[] => Array.from({ length: N + 1 }, (_, i) => ({ x: tip[0], y: tip[1] + i * SEG, z: tip[2], ox: tip[0], oy: tip[1] + i * SEG, oz: tip[2] }));
const run = (P: RopePoint[], sec: number, tip: (t: number) => Vec3, more: object = {}, see: (t: number) => void = () => {}) => { for (let t = 0; t < sec; t += DT) { stepString(P, tip(t), { g: 900 * DT * DT, seg: SEG, floor: FLOOR, ...more }); see(t); } };
const toy = (P: RopePoint[]) => P[N];

it("앞뒤로 옮기면 장난감이 늦게 따라와 지나쳤다가 그 밑에 멎는다. 가로로 옮긴 것과 똑같다", () => {
  const swing = (axis: 0 | 2) => { const P = rope([0, 20, 0]), out: number[] = []; run(P, 6, (t) => { const s = Math.min(1, t / 0.25) * 60, p: Vec3 = [0, 20, 0]; p[axis] = s; return p; }, {}, () => out.push(axis ? toy(P).z : toy(P).x)); return out; };
  const z = swing(2), x = swing(0); z.forEach((v, i) => expect(v).toBeCloseTo(x[i], 6)); expect(z[Math.round(0.12 / DT)]).toBeLessThan(15); expect(Math.max(...z)).toBeGreaterThan(66); expect(z[z.length - 1]).toBeCloseTo(60, 0);
});
it("깊이를 안 쓰는 2D 방에서는 앞뒤가 늘 0 이다", () => { const P = rope([0, 20, 0]); run(P, 2, (t) => [40 * Math.sin(t * 5), 20, 0]); for (const p of P) expect(p.z).toBe(0); });
it("실 길이는 어느 쪽으로 흔들어도 그대로고, 바닥 밑이나 뒷벽 속으로 안 들어간다", () => {
  const P = rope([0, 150, 30]); run(P, 4, (t) => [30 * Math.sin(t * 4), 150, 30 + 28 * Math.sin(t * 6)], { wall: 3 }, () => { for (const p of P.slice(1)) { expect(p.y).toBeLessThanOrEqual(FLOOR); expect(p.z).toBeGreaterThanOrEqual(3); } });
  const Q = rope([0, 20, 50]); run(Q, 3, (t) => [0, 20, 50 + 30 * Math.sin(t * 5)]); const L = Q.slice(1).reduce((s, p, i) => s + Math.hypot(p.x - Q[i].x, p.y - Q[i].y, p.z - Q[i].z), 0); expect(L).toBeGreaterThan(N * SEG * 0.98); expect(L).toBeLessThan(N * SEG * 1.12);
});
it("물고 있으면 입으로 깊이까지 끌려온다. 한 번에 튀지 않는다", () => { const P = rope([0, 20, 50]); let most = 0, was = toy(P).z; run(P, 1, () => [0, 20, 50], { bite: [10, 70, 30] }, () => { most = Math.max(most, Math.abs(toy(P).z - was)); was = toy(P).z; }); expect(toy(P).z).toBeCloseTo(30, 0); expect(most).toBeLessThan(21); setDepth(P, 5); expect(P.every((p) => p.z === 5 && p.oz === 5)).toBe(true); });
it("막대가 실보다 낮으면 남는 실이 앞으로 눕는다", () => { const P = rope([0, 150, 0]); setDepth(P, 20, 0.5); run(P, 2, () => [0, 150, 20]); expect(toy(P).y).toBeGreaterThan(FLOOR - 3); expect(toy(P).z).toBeGreaterThan(22); });
it("문 자리는 실이 닿는 데까지만이다. 입이 너무 멀면 놓친다", () => {
  const p = rope([0, 0, 0])[N], tip: Vec3 = [0, 0, 0]; expect(biteAt(p, tip, [0, 40, 20], 1, 63, 50)).toEqual([0, 40, 20]); expect(biteAt(p, tip, [0, 40, 20], 0, 63, 50)).toEqual([p.x, p.y, p.z]);
  const far = biteAt(p, tip, [0, 0, 100], 1, 63, 50)!; expect(far[2]).toBeCloseTo(63); expect(biteAt(p, tip, [0, 0, 120], 1, 63, 50)).toBeNull();
});
it("막대는 가는 쪽으로 기울고, 벽 앞에서는 앞으로·앞 끝에서는 뒤로 기운다. 길이는 그대로다", () => {
  const lean = (z: (t: number) => number, calm = false) => { const l = new Lean(); let a = 0; for (let t = 0; t < 0.6; t += DT) a = l.step(DT, z(t), 400, 200, calm); return a; };
  expect(lean(() => 200)).toBeCloseTo(0); expect(lean((t) => 100 + t * 200)).toBeGreaterThan(0.4); expect(lean((t) => 300 - t * 200)).toBeLessThan(-0.4); expect(lean(() => 10)).toBeGreaterThan(0.2); expect(lean(() => 390)).toBeLessThan(-0.2);
  expect(Math.abs(lean((t) => 200 + (t - 0.6) * 200, true))).toBeLessThan(0.1); const h: Vec3 = [3, 90, 40]; for (const [a, b] of [[0.6, 0.5], [-0.3, -0.8], [0, 0]]) { const p = rodTip(h, 60, a, b); expect(Math.hypot(p[0] - 3, p[1] - 90, p[2] - 40)).toBeCloseTo(60); }
});
