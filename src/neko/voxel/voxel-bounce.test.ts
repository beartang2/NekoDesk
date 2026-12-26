import { describe, expect, it } from "vitest";
import { Bounce, type Feel } from "./voxel-bounce";
const REST: Feel = { y: 0, air: false, held: false, walk: 0, gait: 0, mood: "basic" }, DT = 1 / 30;
const run = (b: Bounce, sec: number, f: (t: number) => Partial<Feel> = () => ({})) => { const out: number[] = []; for (let t = 0; t < sec; t += DT) { b.step(DT, { ...REST, ...f(t) }); out.push(b.tall); } return out; };
/** 높이 h 만큼 뛰었다 내려온다(0.5초) */
const hop = (h: number) => (t: number) => (t < 0.5 ? { air: true, y: h * 4 * (t / 0.5) * (1 - t / 0.5) } : {});

describe("뽀잉뽀잉", () => {
  it("가만히 있으면 꿈쩍도 안 한다", () => { const b = new Bounce(); expect(Math.max(...run(b, 2).map((v) => Math.abs(v - 1)))).toBe(0); expect(b.alive).toBe(false); });
  it("뛰면 길쭉해지고, 닿으면 눌렸다가 다시 늘고, 1초 남짓이면 잦아든다", () => {
    const b = new Bounce(); run(b, 0.2); const s = run(b, 2.4, hop(20)), at = Math.round(0.5 / DT); expect(Math.max(...s.slice(0, at))).toBeGreaterThan(1.05); const low = Math.min(...s.slice(at, at + 12)), i = s.indexOf(low); expect(low).toBeLessThan(0.88); expect(Math.max(...s.slice(i, i + 14))).toBeGreaterThan(1.02); expect(b.alive).toBe(false);
  });
  it("높은 데서 떨어질수록 더 눌리지만 끝이 있고, 눌린 만큼 옆으로 퍼진다", () => {
    const low = [4, 14, 40, 300].map((h) => { const b = new Bounce(); run(b, 0.2); return Math.min(...run(b, 1.5, hop(h))); }); expect(low[0]).toBeGreaterThan(low[1]); expect(low[1]).toBeGreaterThanOrEqual(low[2]); for (const v of low) expect(v).toBeGreaterThanOrEqual(0.76 - 1e-9);
    const b = new Bounce(); run(b, 0.1); b.poke(); b.step(0.05, REST); expect(b.tall).toBeLessThan(1); expect(b.wide).toBeGreaterThan(1);
  });
  it("프레임이 들쭉날쭉하거나 자리를 확 옮겨도 튀지 않는다", () => {
    const b = new Bounce(); run(b, 0.1); let last = b.tall; for (const dt of [0.016, 0.1, 0.4, 0.033, 0.2, 0.016]) { b.step(dt, { ...REST, y: Math.random() * 1 }); expect(Number.isFinite(b.tall)).toBe(true); last = b.tall; } b.step(DT, { ...REST, y: 500 }); expect(Math.abs(b.tall - last)).toBeLessThan(0.03);
  });
  it("표정이 바뀌면 눈이 깜빡 접혔다 펴지고, 발밑은 제자리다", () => {
    const b = new Bounce(); run(b, 0.1); const eye: number[] = []; for (let t = 0; t < 1.2; t += DT) { b.step(DT, { ...REST, mood: "happy" }); eye.push(b.eye); } expect(Math.min(...eye)).toBeLessThan(0.8); expect(eye[eye.length - 1]).toBeCloseTo(1, 1);
    b.poke(2); b.step(0.05, { ...REST, mood: "happy" }); const m = b.frame(3, 5, 7), y = m[1] * 3 + m[5] * 5 + m[9] * 7 + m[13]; expect(y).toBeCloseTo(5);
  });
  it("눈을 감았다 떠도 몸과 눈이 튀지 않고, 다른 표정으로 바뀔 때도 몸은 가만히 있다", () => {
    const b = new Bounce(); run(b, 0.1); const body = [...run(b, 0.2, () => ({ mood: "sleepy" })), ...run(b, 0.2, () => ({ mood: "sleep" })), ...run(b, 1)]; expect(Math.max(...body.map((v) => Math.abs(v - 1)))).toBe(0); expect(b.eye).toBe(1);
    expect(Math.max(...run(b, 1, () => ({ mood: "happy" })).map((v) => Math.abs(v - 1)))).toBe(0);
  });
});
