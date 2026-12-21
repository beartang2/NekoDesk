// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createNeko, type NekoController } from "./neko-engine";

/**
 * 상자 뒤지기는 상자 구조에 맞는다(사용자 2026-12-15 — 상자를 뚫고 보는 것 같았다): 뒷발로 서서 어깨·팔꿈치가 테두리보다 높고(앞발은
 * 테두리 위를 넘어 안으로), 고개를 넣을 땐 목을 빼지 않고 몸이 간다(목이 너무 빠진 느낌이었다) — 어깨가 테두리 위·옆면 안쪽에 오고 머리는
 * 테두리 위에서 조금만 숙인다. 몸을 내밀었다가도 끝나면 제자리. 그림은 안 본다(jsdom) — 자리만
 */
type Leg = { hipW: [number, number]; knee: [number, number]; footW: [number, number] };
type Engine = NekoController & {
  readonly cat: { x: number; face: number; head: { x: number; y: number }; headAnc0: [number, number]; legs: Leg[]; act: { t: number; box: { x: number; w: number; h: number; lean: number; press: number } } | null };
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

it("뒷발로 서서 테두리 너머로: 어깨는 늘 테두리 위, 넣은 고개는 목을 안 빼고 옆면 안쪽에서, 기댄 쪽 날개는 눌리고, 끝나면 제자리", () => {
  const cv = document.createElement("canvas");
  cv.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: 640, bottom: 320, width: 640, height: 320, toJSON() {} });
  const n = createNeko(cv, { wander: false }) as Engine;
  n.pause(); n.step(120);
  const c = n.cat, x0 = c.x;
  n.act("dig");
  const at = () => {
    const b = c.act!.box, rim = n.floorY - b.h, near = b.x - (c.face * b.w) / 2;
    for (const i of [1, 3]) expect(c.legs[i].hipW[1]).toBeLessThan(rim - 3 * n.S); // 어깨는 테두리 위
    return { rim, near, b, inside: (x: number) => (x - near) * c.face, neck: Math.hypot(c.head.x - c.headAnc0[0], c.head.y - c.headAnc0[1]) / n.S };
  };
  n.step(Math.round(1.5 * 120)); n.draw(); // 고개를 넣은 때
  const a = at();
  expect(a.neck).toBeLessThan(34);                               // 목을 빼지 않는다(전엔 한도 50 까지 늘어났다)
  expect(a.inside(c.head.x)).toBeGreaterThan(15 * n.S);          // 머리는 옆면 안쪽에서 숙인다
  expect(c.head.y).toBeLessThan(a.rim - 18 * n.S);               // 테두리 위에서(머리 가운데가 테두리 밑으로 안 내려간다)
  expect(a.b.lean).toBe(-c.face); expect(a.b.press).toBe(1);     // 고양이 쪽 옆 날개는 눌렸다
  for (const i of [1, 3]) { expect(a.inside(c.legs[i].hipW[0])).toBeGreaterThan(0); expect(a.inside(c.legs[i].footW[0])).toBeGreaterThan(0); } // 어깨도 앞발도 옆면 안쪽: 팔이 옆면을 안 지난다
  n.step(Math.round(1.6 * 120)); // 고개를 뺀 때: 일어서서 팔꿈치까지 테두리 위
  const o = at();
  for (const i of [1, 3]) { expect(c.legs[i].knee[1]).toBeLessThan(o.rim); expect(o.inside(c.legs[i].footW[0])).toBeGreaterThan(0); }
  n.act(null); n.step(120);
  expect(c.x).toBeCloseTo(x0, 3); // 내민 몸이 돌아왔다(쌓이지 않는다)
});
