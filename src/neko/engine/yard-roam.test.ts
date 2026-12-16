// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createNeko, type NekoController } from "./neko-engine";

/**
 * 마당(사용자 결정 2026-12-16 — "여러 모니터 맘대로 돌아다닐 수 있게", "안 그리니까 다시 돌아와도 그대로 굳어 있던 느낌"):
 * - 혼자 걷다(chooseWander) 맞닿은 옆 모니터까지 목표를 고르면 그 끝으로 걸어 나가 "edge" — 호스트(Rust walk_to)가 커서와 상관없이 창을 옮기면
 *   그 목표까지 마저 걷는다. 주인이 다른 데스크탑이면 이 모니터 안에서만, 가다 주인이 떠나면 연 끝을 닫고 돌아선다.
 * - 안 그리는 동안은 벽시계로 지난 만큼 흐른다: 타이머(advance)가 늦게 불려도, 가려졌다(document.hidden) 다시 그려도. 계산은 3초까지,
 *   넘는 몫은 하던 놀이를 끝낸 셈으로 넘기고 다음 상태가 진행 중인 모습으로.
 * 모니터 배치는 사용자 것: 왼쪽 1710×1112, 오른쪽에 맞닿은 1920×1080(32 아래).
 */
type Engine = NekoController & {
  step(n: number): void;
  readonly S: number;
  readonly W: number;
  readonly frames: number;
  readonly cat: { x: number; mode: string; target: number | null; act: { key: string } | null; seeking: boolean; modeT: number };
};

let now = 0, wall = 0, rafs: FrameRequestCallback[] = [];
beforeEach(() => {
  now = 1000; wall = 1_700_000_000_000; rafs = [];
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.spyOn(Date, "now").mockImplementation(() => wall);
  vi.spyOn(Math, "random").mockReturnValue(0.85); // 걷기를 고르고(0.2 ≤ r < 0.9), 넓어진 폭의 오른쪽 끝 가까이
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("requestAnimationFrame", (f: FrameRequestCallback) => { rafs.push(f); return rafs.length; });
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  vi.stubGlobal("Path2D", class { constructor() { return new Proxy(this, { get: () => () => {} }); } });
  const ctx = new Proxy({} as Record<string, unknown>, { // 그림은 안 본다
    get: (t, k: string) => k in t ? t[k]
      : /ImageData$/.test(k) ? (...n: number[]) => ({ data: new Uint8ClampedArray(4 * n.slice(-2).reduce((a, b) => a * Math.max(1, b), 1)).fill(255) })
      : /Gradient$/.test(k) ? () => ({ addColorStop() {} })
      : k === "measureText" ? () => ({ width: 10 }) : k === "createPattern" ? () => ({ setTransform() {} }) : () => {},
    set: (t, k: string, v) => { t[k] = v; return true; },
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const LEFT: [number, number, number, number, number][] = [[0, 0, 1710, 1112, 1112], [1710, 32, 1920, 1080, 1112]];
const RIGHT: [number, number, number, number, number][] = [[-1710, -32, 1710, 1112, 1080], [0, 0, 1920, 1080, 1080]];

function yard(x = 600): Engine {
  Object.assign(window, { innerWidth: 1710, innerHeight: 1112 });
  const n = createNeko(document.createElement("canvas"), { transparent: true, world: true, scale: 1 }) as Engine;
  n.setGround(1112); n.setWander(false); n.step(60);
  n.setMonitors(LEFT);
  Object.assign(n.cat, { x });
  n.step(120);
  return n;
}
/** edge 가 올 때까지(안 오면 null) 1/60 초씩 */
function untilEdge(n: Engine, secs: number) {
  let side: string | null = null;
  const off = n.on("edge", (s) => { side ??= s as string; });
  for (let t = 0; t < secs && side === null; t += 1 / 60) n.step(2);
  off();
  return side;
}
/** 호스트가 하는 대로: Rust 가 창을 오른쪽 모니터로 옮겼다(walk_shift — 바닥 1112 → 1080) */
function movedRight(n: Engine) {
  Object.assign(window, { innerWidth: 1920, innerHeight: 1080 }); n.resize();
  n.shiftWorld(-1710, 1080 - 1112, 1080);
  n.setMonitors(RIGHT);
  n.setEdges({ left: false, right: false });
}

test("혼자 걷다 커서와 상관없이 맞닿은 옆 모니터로 건너가고, 건너서 고른 자리까지 마저 걷는다", () => {
  const n = yard();
  n.setWander(true);
  expect(untilEdge(n, 20)).toBe("right");
  movedRight(n);
  // 고른 자리: 넓어진 폭 [100, 1610 + 1920] 의 0.85 → 3015, 옮긴 모니터에선 3015 - 1710 = 1305
  expect(n.cat.target).toBeCloseTo(1305, -1);
  const x0 = n.cat.x;
  for (let i = 0; i < 60 * 4; i++) n.step(2);
  expect(n.cat.x - x0).toBeGreaterThan(150); // 끝에서 멈추지 않고 그리로 걷는다
});

test("주인이 다른 데스크탑이면 옆 모니터로 안 건너고, 건너던 중에 떠나면 연 끝을 닫고 이 모니터에 남는다", () => {
  const n = yard();
  n.setOwner(false);
  n.setWander(true);
  for (let i = 0; i < 60 * 1.5; i++) n.step(2); // 알아채기(3초) 전에 걷기를 고른다 — 이 모니터 안에서
  expect(n.cat.target).toBeGreaterThan(n.cat.x);
  expect(n.cat.target).toBeLessThan(n.W);

  const m = yard(1500); // 오른쪽 끝 가까이서 걸어 나가기 시작
  m.setWander(true);
  for (let t = 0; t < 20 && !(m.cat.target != null && m.cat.target > m.W); t += 1 / 60) m.step(2); // 오른쪽 끝 밖으로 걸어 나가기 시작
  expect(m.cat.target).toBeGreaterThan(m.W);
  m.setOwner(false);
  m.step(2);
  expect(m.cat.target).toBeLessThan(m.W); // 바로 돌아선다(연 끝을 닫는다)
  expect(untilEdge(m, 6)).toBe(null);
  expect(m.cat.x).toBeLessThan(m.W);
});

test("안 그리는 동안 타이머가 늦게 불려도 벽시계로 지난 만큼 흐른다 — 주인이 떠난 뒤 6초 만에 한 번 불려도 알아채 찾으러 간다", () => {
  const n = yard();
  const seek = vi.fn();
  n.on("seek", seek);
  n.setOwner(false);
  now += 1000; wall += 6000; // 안 보이는 창의 타이머: 6초 뒤에야 한 번
  n.advance(0.1);
  expect(seek).toHaveBeenCalledTimes(1);
  // 그리는 중(최근 0.25초 안)이면 아무것도 안 한다
  const m = yard();
  rafs.splice(0).forEach((f) => f(now));
  wall += 6000;
  const before = m.cat.modeT;
  m.advance(0.1);
  expect(m.cat.modeT).toBe(before);
});

test("가려졌다(그리기가 끊겼다) 다시 그리면 그동안을 따라잡는다 — 오래면 하던 놀이는 끝난 셈, 다음 걸음이 이미 진행 중", () => {
  const n = yard();
  n.act("stretch");
  n.step(30);
  expect(n.cat.act?.key).toBe("stretch");
  rafs.splice(0).forEach((f) => f(now)); // 한 번 그린다
  n.setWander(true);
  wall += 600_000; now += 600_000; // 10분 가려져 있었다(그 사이 그리기 없음)
  n.setMaxFps(60); // 다시 보여 다음 프레임을 건다
  rafs.splice(0).forEach((f) => f(now));
  expect(n.cat.act).toBe(null);
  expect(n.cat.mode).toBe("walk"); // 굳은 채가 아니라 다음 걸음 중에
});

// 다 돌리면 하루 = 1천만 스텝 넘게(수 분) — 3초분만 돌려야 바로 끝난다
test("따라잡는 계산은 3초분까지 — 하루를 비웠다 와도 바로 다시 그린다", { timeout: 3000 }, () => {
  const n = yard();
  rafs.splice(0).forEach((f) => f(now));
  wall += 86_400_000; now += 86_400_000;
  n.setMaxFps(60);
  rafs.splice(0).forEach((f) => f(now)); // 다시 그리는 첫 프레임
  wall += 86_400_000; now += 86_400_000;
  n.advance(0.1); // 안 보이는 동안의 타이머
  expect(n.frames).toBe(2);
});
