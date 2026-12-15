// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createNeko, type NekoController } from "./neko-engine";

/**
 * 상자 뒤지기는 상자 구조에 맞는다(사용자 2026-12-15 — 상자를 뚫고 보는 것 같았다): 뒷발로 서서 어깨·팔꿈치가 테두리보다 높고(앞발은
 * 테두리 위를 넘어 안으로), 고개를 넣을 땐 머리가 옆면 안쪽에 있다. 몸을 내밀었다가도 끝나면 제자리. 그림은 안 본다(jsdom) — 자리만
 */
type Leg = { hipW: [number, number]; knee: [number, number]; footW: [number, number] };
type Engine = NekoController & {
  readonly cat: { x: number; face: number; head: { x: number; y: number }; legs: Leg[]; act: { t: number; box: { x: number; w: number; h: number; lean: number; press: number } } | null };
  step(n: number): void; draw(): void; readonly floorY: number; readonly S: number;
};

beforeEach(() => {
  vi.spyOn(Math, "random").mockReturnValue(0.5);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("Path2D", class { constructor() { return new Proxy(this, { get: () => () => {} }); } });
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (t, k: string) => k in t ? t[k]
      : /ImageData$/.test(k) ? (...n: number[]) => ({ data: new Uint8ClampedArray(4 * n.slice(-2).reduce((a, b) => a * Math.max(1, b), 1)).fill(255) })
      : /Gradient$/.test(k) ? () => ({ addColorStop() {} })
      : k === "measureText" ? () => ({ width: 10 }) : k === "createPattern" ? () => ({ setTransform() {} })
      : k === "getTransform" ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 })
      : () => {},
    set: (t, k: string, v) => { t[k] = v; return true; },
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it("뒷발로 서서 테두리 너머로: 어깨·팔꿈치는 테두리 위, 넣은 고개는 옆면 안쪽, 기댄 쪽 날개는 눌리고, 끝나면 제자리", () => {
  const cv = document.createElement("canvas");
  cv.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: 640, bottom: 320, width: 640, height: 320, toJSON() {} });
  const n = createNeko(cv, { wander: false }) as Engine;
  n.pause(); n.step(120);
  const c = n.cat, x0 = c.x;
  n.act("dig");
  const above = () => {
    const b = c.act!.box, rim = n.floorY - b.h;
    for (const i of [1, 3]) { expect(c.legs[i].hipW[1]).toBeLessThan(rim - 4 * n.S); expect(c.legs[i].knee[1]).toBeLessThan(rim); }
    return { rim, near: b.x - (c.face * b.w) / 2, b };
  };
  n.step(Math.round(1.5 * 120)); n.draw(); // 고개를 넣은 때
  const a = above();
  expect((c.head.x - a.near) * c.face).toBeGreaterThan(15 * n.S); // 머리는 옆면 안쪽에서 숙인다
  expect(a.b.lean).toBe(-c.face); expect(a.b.press).toBe(1);      // 고양이 쪽 옆 날개는 눌렸다
  for (const i of [1, 3]) expect((c.legs[i].footW[0] - a.near) * c.face).toBeGreaterThan(0); // 앞발은 상자 안
  n.step(Math.round(1.6 * 120)); // 고개를 뺀 때
  above();
  n.act(null); n.step(120);
  expect(c.x).toBeCloseTo(x0, 3); // 내민 몸이 돌아왔다(쌓이지 않는다)
});
