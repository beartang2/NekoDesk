// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createNeko, type NekoController } from "./neko-engine";

/**
 * 마당 털실 공놀이가 모니터 끝에서 멈추지 않기(사용자 2026-12-15 — 털실이 안 움직이는 곳에 끼어 네코가 무한 발차기).
 * 모니터 왼쪽·오른쪽 끝, 옆 모니터로 열린 끝에서 공을 끝 가까이 둬도 몇 초 안에 공이 끝에서 빠져나오거나 놀이가 끝나고,
 * 쳤는데 공이 거의 안 움직이는 발차기가 이어지는 횟수에 상한이 있다
 */
type Ball = { x: number; vx: number; r: number };
type Act = { key: string; ball: Ball; cool: number };
type Engine = NekoController & { step(n: number): void; draw(): void; readonly cat: { x: number; face: number; mode: string; act: Act | null }; readonly S: number };
const W = 1400;

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("Path2D", class { constructor() { return new Proxy(this, { get: () => () => {} }); } });
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (t, k: string) => k in t ? t[k]
      : /ImageData$/.test(k) ? (...n: number[]) => ({ data: new Uint8ClampedArray(4 * n.slice(-2).reduce((a, b) => a * Math.max(1, b), 1)).fill(255) })
      : /Gradient$/.test(k) ? () => ({ addColorStop() {} })
      : k === "measureText" ? () => ({ width: 10 }) : k === "createPattern" ? () => ({ setTransform() {} }) : () => {},
    set: (t, k: string, v) => { t[k] = v; return true; },
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
  let seed = 3;
  vi.spyOn(Math, "random").mockImplementation(() => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

/** 고양이를 cx 에, 공을 bx 에 두고 털실 놀이를 seconds 초 — 그동안 친 횟수, 공이 거의 안 움직인 발차기가 이어진 가장 긴 수, 끝에서 빠져나왔나 */
function play(cx: number, bx: number, edges: { left?: boolean; right?: boolean } = {}, seconds = 12, pin = false) {
  Object.assign(window, { innerWidth: W, innerHeight: 900 });
  const n = createNeko(document.createElement("canvas"), { transparent: true, world: true, scale: 1 }) as Engine;
  n.setGround(840); n.setWander(false); n.setChase(false); n.setEdges({ left: !!edges.left, right: !!edges.right }); n.step(240);
  n.cat.x = cx; n.cat.face = Math.sign(bx - cx) || 1; n.step(60);
  n.act("yarn");
  const A = n.cat.act!, S = n.S;
  A.ball.x = bx; A.ball.vx = 0;
  const near = (x: number) => Math.min(x, W - x); // 모니터 끝까지
  let kicks = 0, still = 0, stillMax = 0, lastHit: number | null = null, cool = A.cool, out = false, ended = false;
  for (let i = 0; i < 120 * seconds; i++) {
    n.step(1); n.draw(); // 그림판(placeRegion)은 그릴 때 고양이를 따라간다
    if (pin) { A.ball.x = bx; A.ball.vx = 0; } // 어딘가에 끼어 꼼짝 않는 공(어떤 까닭이든)
    if (n.cat.act !== A) { ended = true; break; }
    if (A.cool > cool + 0.3) { // 툭: 친 순간 cool 이 0.5 로 올라간다
      kicks++;
      still = lastHit != null && Math.abs(A.ball.x - lastHit) < 4 * S ? still + 1 : 0;
      stillMax = Math.max(stillMax, still); lastHit = A.ball.x;
    }
    cool = A.cool;
    if (near(A.ball.x) > near(bx) + 60 * S) out = true;
  }
  n.destroy();
  return { kicks, stillMax, out, ended };
}

describe("마당 털실: 모니터 끝에서 끼어 무한 발차기 안 하기", { timeout: 60_000 }, () => {
  test.each([
    ["왼쪽 끝", 180, 60, {}],
    ["오른쪽 끝", W - 180, W - 60, {}],
    ["옆 모니터로 열린 오른쪽 끝", W - 180, W - 60, { right: true }],
    ["왼쪽 끝에 붙은 공", 160, 14, {}],
  ] as const)("%s: 몇 초 안에 공이 끝에서 빠져나오거나 놀이가 끝나고, 헛발질이 이어지지 않는다", (_n, cx, bx, edges) => {
    const r = play(cx, bx, edges);
    expect(r.out || r.ended).toBe(true);
    expect(r.stillMax).toBeLessThanOrEqual(3); // 공이 거의 안 움직인 발차기가 넷 넘게 이어지지 않는다
    expect(r.kicks).toBeLessThan(40); // 12초에 치는 횟수 상한
  });

  test("어디에 끼어 공이 꼼짝 않아도: 둘째 헛발질부터 끌어내고, 넷째면 놀이를 끝낸다", () => {
    const r = play(700, 640, {}, 20, true);
    expect(r.ended).toBe(true);
    expect(r.stillMax).toBeLessThanOrEqual(3);
    expect(r.kicks).toBeLessThanOrEqual(5);
  });
});
