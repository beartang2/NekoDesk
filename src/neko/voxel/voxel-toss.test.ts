import { expect, it } from "vitest";
import { lean, midOf, quatMat, righted, tossStep, turned, UPRIGHT, type Arena, type Block, type Loose, type Lump, type Rest } from "./voxel-toss";

const ball: Lump = { hw: 6, hz: 6, tall: 12, yaw: 0, round: true }, crate: Lump = { ...ball, round: false };
const arena = (blocks: Block[] = []): Arena => ({ lim: 80, back: 8, front: 92, gravity: 600, still: 2.4, blocks });
const at = (o: Partial<Loose> = {}): Loose => ({ x: 0, y: 0, z: 50, vx: 0, vy: 0, vz: 0, q: UPRIGHT, ...o });
const sofa: Block = { id: "s", x: 0, z: 20, hw: 25, hz: 12, tall: 22, tops: [] };
const table: Block = { ...sofa, id: "t", tops: [{ fid: "t", i: 0, y: 18, x0: -20, x1: 20, hz: 12, z: 2, at: { x: 0, z: 20, yaw: 0 } }] };
/** 설 때까지 돌리며 매 스텝을 본다 */
function run(o: Loose, b: Lump, a: Arena, see: (o: Loose, was: Loose) => void = () => {}): { rest: Rest; t: number } {
  for (let t = 0; t < 20; t += 1 / 120) { const was = { ...o }, r = tossStep(o, b, a, 1 / 120); expect(Object.values(o).flat().every(Number.isFinite)).toBe(true); see(o, was); if (typeof r !== "string") return { rest: r, t }; } throw new Error(`안 선다 ${JSON.stringify(o)}`);
}

it("던지면 앞뒤로도 날아가 굴러가다 바닥에 똑바로 선다", () => {
  const o = at({ y: 20, vx: 60, vy: 80, vz: -30 }); let high = 0, spun = 0; const { rest, t } = run(o, ball, arena(), (n) => { high = Math.max(high, n.y); spun = Math.max(spun, lean(n.q)); });
  expect(rest).toEqual({ top: null }); expect(high).toBeGreaterThan(24); expect(spun).toBeGreaterThan(1); expect([o.y, o.q]).toEqual([0, UPRIGHT]); expect(o.x).toBeGreaterThan(20); expect(o.z).toBeLessThan(42); expect(t).toBeLessThan(6);
});
it("뒷벽·앞 끝·옆 끝에서 튕기고 방 밖으로 안 나간다", () => {
  for (const [vx, vz] of [[0, -400], [0, 400], [500, 0], [-500, 300]]) { const o = at({ y: 15, vx, vz }); run(o, ball, arena(), (n) => { expect(Math.abs(n.x)).toBeLessThanOrEqual(80); expect(n.z).toBeGreaterThanOrEqual(8); expect(n.z).toBeLessThanOrEqual(92); }); }
  const o = at({ z: 20, vz: -200 }); for (let i = 0; i < 20; i++) tossStep(o, ball, arena(), 1 / 120); expect(o.vz).toBeGreaterThan(0);
});
it("가구 옆으로 굴러가면 되튕기고, 어디로 던져도 가구 안에 서지 않는다", () => {
  const o = at({ vz: -150 }); run(o, ball, arena([sofa]), (n) => expect(n.z).toBeGreaterThan(20 + 12 + 6 - 1.5));
  for (const yaw of [0, Math.PI / 4, 1.9]) for (let i = 0; i < 12; i++) { const a = arena([{ ...sofa, yaw }]), q = at({ x: -60 + i * 10, y: 30, z: 60, vx: (i % 5) * 40 - 80, vy: 60, vz: -120 }); run(q, i % 2 ? ball : crate, a); expect(q.y).toBe(0); const c = Math.cos(yaw), s = Math.sin(yaw), dx = q.x, dz = q.z - 20; expect(Math.abs(dx * c - dz * s) < 25 && Math.abs(dx * s + dz * c) < 12).toBe(false); }
});
it("얹는 윗면에 떨어지면 거기 서고, 얹는 면이 아니면 미끄러져 내린다. 어느 쪽도 한 번에 튀지 않는다", () => {
  const smooth = (n: Loose, was: Loose) => expect(Math.hypot(n.x - was.x, n.y - was.y, n.z - was.z)).toBeLessThan(6);
  const o = at({ y: 45, x: 8, z: 24 }), { rest } = run(o, crate, arena([table]), smooth); expect(rest.top).toMatchObject({ fid: "t", i: 0 }); expect(rest.top!.fu).toBeCloseTo(0.7, 1); expect(o.y).toBe(18); expect(o.z).toBeCloseTo(22, 0);
  const p = at({ y: 45, x: 8, z: 24 }); expect(run(p, crate, arena([sofa]), smooth).rest.top).toBeNull(); expect(p.y).toBe(0);
});
it("가구와 겹친 채 놓아도 옆으로 밀려 나온다", () => { const o = at({ x: 5, y: 4, z: 26 }); run(o, crate, arena([sofa])); expect(o.z).toBeGreaterThanOrEqual(37); });
it("돌리기: 둥근 것은 간 만큼 구르고, 어떻게 돌아가도 가까운 쪽으로 선다. 모서리로 서면 가운데가 높다", () => {
  expect(lean(turned(UPRIGHT, 1, 0, 1))).toBeCloseTo(1); expect(turned(UPRIGHT, 0, 0, 1)).toBe(UPRIGHT); expect(quatMat(UPRIGHT)[5]).toBe(1);
  let q = turned(turned(UPRIGHT, 1, 0, 2.5), 0, 1, 2); const a = lean(q); q = righted(q, 0.5); expect(lean(q)).toBeCloseTo(a / 2, 3); for (let i = 0; i < 40; i++) q = righted(q, 0.4); expect(lean(q)).toBeLessThan(1e-3);
  expect(midOf(UPRIGHT, crate)).toBeCloseTo(6); expect(midOf(turned(UPRIGHT, 1, 0, Math.PI / 4), crate)).toBeCloseTo(6 * Math.SQRT2); expect(midOf(turned(UPRIGHT, 1, 0, 0.7), ball)).toBeCloseTo(6);
  const m = quatMat(turned(UPRIGHT, 0, -1, 0.5)); expect(m[4]).toBeGreaterThan(0); // 오른쪽으로 가면 위가 오른쪽으로 넘어간다
});
