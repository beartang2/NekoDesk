import { expect, it } from "vitest";
import { BOWL, CALENDAR, KIBBLES, LAPTOP, NEWS, blanketMesh, bowlMesh, calendarMesh, canvasMesh, cartonMesh, codeLine, dayAt, flapPlate, laptopBase, laptopLid, newsPage } from "./voxel-desk";
import { STRIDE, type MeshData } from "./voxel-mesh";
import { boundsOf } from "./voxel-pick";
import { ROBOT, YARN_R, mouseMesh, robotMesh, wingPair, yarnMesh } from "./voxel-playthings";
import type { RGB } from "./voxel-ride";

const ink: RGB = [139, 92, 246], size = (m: MeshData) => { const { lo, hi } = boundsOf(m); return hi.map((v, a) => v - lo[a]); };
it("소품은 옆모습 판이 아니라 앞뒤로도 두께가 있다", () => {
  const [bw, bh, bd] = size(bowlMesh(ink)); expect(bd).toBeCloseTo(bw); expect(bh).toBeLessThan(bw); expect(size(yarnMesh(ink))[2]).toBeGreaterThan(YARN_R * 1.7); expect(size(robotMesh(ink))[2]).toBeGreaterThan(ROBOT.r * 1.9);
  expect(size(laptopBase(ink))[2]).toBeGreaterThan(8); expect(size(laptopLid(ink))[1]).toBeGreaterThan(8); expect(size(mouseMesh(ink))[2]).toBeGreaterThan(6); expect(size(cartonMesh(18, 9, 20, ink))[2]).toBeGreaterThan(18);
});
it("포인트 색이 바뀌면 그릇·노트북·담요·상자의 색도 바뀐다", () => { for (const make of [bowlMesh, laptopBase, laptopLid, calendarMesh, robotMesh, yarnMesh, (c: RGB) => blanketMesh(c, [false, false]), (c: RGB) => cartonMesh(18, 9, 20, c), (c: RGB) => flapPlate(18, c), (c: RGB) => canvasMesh(14, 12, c)]) expect(Array.from(make([200, 40, 40]).v)).not.toEqual(Array.from(make(ink).v)); });
it("사료는 그릇 안에 담긴다", () => { for (const [x, y, z] of KIBBLES) { expect(Math.hypot(x, z)).toBeLessThan(BOWL.r - 2); expect(y).toBeLessThan(BOWL.h + 1); } });
it("달력 칸은 판 안에 있고, 0 번 줄은 네코가 선 쪽이다", () => { for (let c = 0; c < 5; c++) for (let r = 0; r < 4; r++) for (const s of [1, -1]) { const [x, y] = dayAt(c, r, s); expect(Math.abs(x)).toBeLessThan(CALENDAR.w / 2 - 0.5); expect(y).toBeGreaterThan(CALENDAR.y); expect(y).toBeLessThan(CALENDAR.y + CALENDAR.h - 5 * 0.42); } expect(dayAt(0, 0, 1)[0]).toBeLessThan(0); expect(dayAt(0, 0, -1)[0]).toBeGreaterThan(0); });
it("화면의 글줄은 뚜껑을 안 넘친다", () => { for (let i = 0; i < 6; i++) { const q = codeLine(i, { w: 0.95, ind: 2 }); expect(q.x - q.len).toBeGreaterThan(-LAPTOP.w / 2); expect(q.y).toBeGreaterThan(1.2); expect(q.y).toBeLessThan(LAPTOP.lid); } });
it("담요는 앞발이 누른 데만 꺼진다", () => { const flat = blanketMesh(ink, [false, false]), left = blanketMesh(ink, [true, false]), low = (m: MeshData, x: number) => { let n = 0; for (let i = 0; i < m.v.length; i += STRIDE) if (m.v[i + 4] === 1 && Math.sign(m.v[i]) === x && m.v[i + 1] < 1.6 && Math.abs(m.v[i]) < 6) n++; return n; }; expect(low(left, -1)).toBeGreaterThan(low(flat, -1)); expect(low(left, 1)).toBe(low(flat, 1)); });
it("신문의 면과 나비 날개는 접힌 데·몸에서 옆으로 뻗는다", () => { const p = boundsOf(newsPage(2)); expect(p.lo[0]).toBeCloseTo(0); expect(p.hi[0]).toBeGreaterThan(NEWS.w - 1); expect(boundsOf(wingPair(1, ink, ink)).lo[0]).toBeGreaterThanOrEqual(0); expect(boundsOf(wingPair(-1, ink, ink)).hi[0]).toBeLessThanOrEqual(0); });
