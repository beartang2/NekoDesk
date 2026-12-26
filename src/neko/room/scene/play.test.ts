import { describe, expect, it } from "vitest";
import type { Floor } from "../../voxel/voxel-body";
import { at3 } from "../../voxel/voxel-gl";
import { cssRgb } from "./frame";
import { Drift, Flutter, Roller, Scurry, Sweep } from "./play";

const floor: Floor = { half: 90, back: 10, front: 120, solids: [] }, DT = 1 / 60;

describe("구르는 공", () => {
  /** 고양이가 from 에서 친 공이 sec 초 동안 구른 길 */
  const roll = (z: number, from: { x: number; z: number }, vx: number, sec = 1.5, on = floor) => { const b = new Roller(z, 3), out: { x: number; z: number }[] = []; let x = 0, v = 0; b.step(DT, x, 0, from, on); for (let t = 0; t < sec; t += DT) { v = t === 0 ? vx : v * Math.exp(-DT * 1.3); x += v * DT; b.step(DT, x, v, from, on); out.push({ x, z: b.z }); } return { b, out }; };
  it("친 쪽에서 공으로 난 빗금을 따라 앞뒤로도 곧게 구른다", () => {
    const { out } = roll(60, { x: -12, z: 54 }, 70), end = out[out.length - 1]; expect(end.x).toBeGreaterThan(20); expect((end.z - 60) / end.x).toBeCloseTo(0.5, 1);
    const straight = roll(60, { x: -12, z: 60 }, 70).out; expect(straight[straight.length - 1].z).toBeCloseTo(60);
  });
  it("끌어당기면 고양이 쪽으로 온다", () => { const { out } = roll(66, { x: -12, z: 60 }, -70), end = out[out.length - 1]; expect(end.z).toBeLessThan(66); });
  it("앞뒤 끝에서 튕겨 바닥을 안 벗어난다", () => { const { out } = roll(112, { x: -6, z: 104 }, 160, 3), z = out.map((p) => p.z); expect(Math.max(...z)).toBeLessThanOrEqual(119.01); expect(z[z.length - 1]).toBeLessThan(Math.max(...z) - 2); });
  it("옆 벽에 튕겨도 앞뒤로 가던 쪽은 그대로다", () => { const b = new Roller(60, 3); b.step(DT, 0, 0, { x: -10, z: 55 }, floor); b.step(DT, 1, 80, { x: -10, z: 55 }, floor); const z0 = b.z; b.step(DT, 1.5, -40, { x: -10, z: 55 }, floor); expect(b.z).toBeGreaterThan(z0); });
  it("구른 만큼 제 몸이 돈다: 오른쪽으로 구르면 꼭대기가 오른쪽으로 넘어간다", () => { const b = new Roller(60, 3); b.step(DT, 0, 0, { x: -10, z: 60 }, floor); b.step(DT, 1.5, 20, { x: -10, z: 60 }, floor); const top = at3(b.turn, [0, 3, 0]); expect(top[0]).toBeGreaterThan(1); expect(top[1]).toBeLessThan(3); });
  it("다음에 칠 자리는 공 옆에서 조금 비켜선 데다", () => { const b = new Roller(60, 3); expect(Math.abs(b.stand(floor) - 60)).toBeGreaterThan(3); expect(Math.abs(b.stand(floor) - 60)).toBeLessThanOrEqual(9); });
});
it("태엽 쥐는 고양이에게서 앞뒤로도 달아나고, 바닥 안에 머문다", () => {
  const m = new Scurry(60); let x = 0; for (let t = 0; t < 0.6; t += DT) m.step(DT, (x += 40 * DT), 40, { x: -20, z: 50 }, floor); expect(m.z).toBeGreaterThan(62);
  for (let t = 0; t < 12; t += DT) { m.step(DT, (x += 40 * DT), 40, { x: x - 20, z: 50 }, floor); expect(m.z).toBeGreaterThanOrEqual(10); expect(m.z).toBeLessThanOrEqual(122); }
});
it("나비는 새 목적지를 고를 때마다 앞뒤로도 옮겨 다니고, 가는 쪽을 본다", () => {
  const b = new Flutter(60), seen: number[] = []; for (let n = 0; n < 8; n++) for (let t = 0; t < 1.5; t += DT) { b.step(DT, { goal: n, near: false, vx: 10, hurry: false }, { x: 0, z: 60 }, floor); seen.push(b.z); }
  expect(Math.max(...seen) - Math.min(...seen)).toBeGreaterThan(8); expect(Math.min(...seen)).toBeGreaterThan(0); expect(Math.max(...seen)).toBeLessThan(130); expect(Math.sin(b.yaw)).toBeGreaterThan(0);
});
describe("로봇청소기", () => {
  it("벽마다 다른 줄로 비스듬히 가로지르고, 바닥 안에 머문다", () => {
    const v = new Sweep(60, 1, 15), rows = [v.z]; let x = -70, dir = 1; for (let n = 0; n < 6; n++, dir = -dir) { for (let t = 0; t < 9; t += DT) v.step(DT, (x += dir * 15 * DT), { vx: dir * 15, dir, spin: 0 }, floor); rows.push(v.z); expect(v.z).toBeGreaterThanOrEqual(18.9); expect(v.z).toBeLessThanOrEqual(113.1); expect(Math.sign(Math.sin(v.yaw))).toBe(dir); }
    expect(Math.max(...rows) - Math.min(...rows)).toBeGreaterThan(12);
  });
  it("제자리 빙글은 정확히 한 바퀴다", () => { expect(Sweep.whirl(0)).toBe(0); expect(Sweep.whirl(1.4)).toBe(0); expect(Sweep.whirl(0.7)).toBeCloseTo(Math.PI); expect(Sweep.whirl(0.001)).toBeCloseTo(Math.PI * 2, 2); });
});
it("튀는 것은 튄 만큼 퍼지다 멎고, 떠오르는 것은 제 빠르기로 흘러간다", () => { const quick = new Drift(60, 0, true, 1), slow = new Drift(3, 6, false, 0.5); expect(quick.at(0)).toBe(0); expect(quick.at(9)).toBeCloseTo(10); expect(slow.at(0)).toBe(3); expect(slow.at(2)).toBe(6); });
it("엔진이 적은 색을 읽는다", () => { expect(cssRgb("#ff8000")).toEqual([255, 128, 0]); expect(cssRgb("rgb(1,2,3)")).toEqual([1, 2, 3]); expect(cssRgb("hsl(48, 100%, 50%)").map(Math.round)).toEqual([255, 204, 0]); });
