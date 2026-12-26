// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createNeko, type NekoController } from "./neko-engine";

/** 낚싯대 놀이를 엔진째로: 손의 깊이(복셀 방의 mover)에 따라 실이 어디로 가고, 네코가 언제 무나 */
let c: NekoController, cv: HTMLCanvasElement, hand = 100; const CAT_Z = 300, REST = 450;
const at = (type: string, x: number, y: number) => cv.dispatchEvent(Object.assign(new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true }), { pointerId: 1, pointerType: "mouse" }));
const run = (sec: number, see: () => void = () => {}) => { for (let t = 0; t < sec; t += 1 / 60) { c.advance(1 / 60); see(); } };
/** 바구니의 막대를 쥐고 (x, y) 로 */
const grab = (x: number, y: number) => { const [bx, by] = c.basket!; at("pointerdown", bx, by - 10 * c.stage.S); at("pointermove", x, y); };
beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} })); vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} }); vi.stubGlobal("requestAnimationFrame", () => 1); vi.stubGlobal("Path2D", class { constructor() { return new Proxy(this, { get: () => () => {} }); } });
  const ctx: unknown = new Proxy({} as Record<string, unknown>, { get: (t, k: string) => (k in t ? t[k] : /ImageData$/.test(k) ? (...n: number[]) => ({ data: new Uint8ClampedArray(4 * n.slice(-2).reduce((a, b) => a * Math.max(1, b), 1)) }) : /Gradient$|Pattern$/.test(k) ? () => ({ addColorStop() {} }) : k === "measureText" ? () => ({ width: 1 }) : k === "getTransform" ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) : () => {}), set: (t, k: string, v) => { t[k] = v; return true; } });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never); cv = document.createElement("canvas"); cv.setPointerCapture = () => {}; cv.getBoundingClientRect = () => ({ left: 0, top: 0, width: 228, height: 200, right: 228, bottom: 200, x: 0, y: 0 }) as DOMRect; document.body.append(cv);
  c = createNeko(cv, { wander: false }); c.setShown(false); c.setToys!(true); c.advance(0.1);
});
afterEach(() => { c.destroy(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
/** 제자리에서 뛰는 네코. 몸과 입의 깊이는 CAT_Z */
const inRoom = () => c.setMover!({ walk: (_dt, x) => ({ x, far: 0, done: true }), pass: () => null, off: (x, want) => Math.abs(x - want), reach: () => null, roam: () => ({ x: 60, rest: 5 }), leap: () => 0, over: () => true, gap: (x, z) => Math.hypot(x - c.stage.cat!.x, z - CAT_Z), mouth: () => [...c.stage.cat!.head, CAT_Z], wand: () => ({ hand, rest: REST, deep: 500 }) });

it("쥐면 바구니의 깊이에서 손의 깊이로 이어 오고, 놓으면 이어서 돌아간다", () => {
  inRoom(); run(0.5); expect(c.wandLine).toMatchObject({ out: false, held: false }); expect(c.wandLine!.hand[2]).toBe(REST); hand = 100; const S = c.stage.S; let was = c.wandLine!, most = 0;
  const see = () => { const w = c.wandLine!; most = Math.max(most, Math.abs(w.hand[2] - was.hand[2]), Math.abs(w.tip[2] - was.tip[2])); was = w; };
  grab(110, 60); run(6, see); expect(c.wandLine!.held).toBe(true); expect(c.wandLine!.hand[2]).toBeCloseTo(100); expect(Math.abs(c.wandToy!.z - c.wandLine!.tip[2])).toBeLessThan(20 * S); // 실은 막대 끝 밑
  at("pointerup", 110, 60); run(1.2, see); expect(c.wandLine).toMatchObject({ out: false, held: false }); expect(c.wandLine!.hand[2]).toBeCloseTo(REST); expect(most).toBeLessThan(50); // 0.25초에 350: 한 장에 껑충 뛰지 않는다
});
it("장난감이 네코의 앞이나 뒤로 멀리 있으면 가로가 같아도 못 물고, 같은 깊이면 문다", () => {
  inRoom(); vi.spyOn(Math, "random").mockReturnValue(0.1); // 닿기만 하면 무는 눈
  const bites = (z: number) => { let n = 0; const off = c.on("wandBite", () => { n++; }) as unknown; hand = z; c.act("wand"); const s = c.stage; grab(s.cat!.x + 30 * s.S, s.floorY - 105 * s.S); run(8); at("pointerup", 10, 10); run(1); if (typeof off === "function") off(); return n; };
  expect(bites(CAT_Z - 220)).toBe(0); expect(bites(CAT_Z + 190)).toBe(0); expect(bites(CAT_Z)).toBeGreaterThan(0);
});
it("2D 방에서는 앞뒤가 늘 0 이다", () => { grab(110, 120); run(1, () => { const w = c.wandLine!; expect([w.hand[2], w.tip[2], ...w.line.map((p) => p[2])].every((z) => z === 0)).toBe(true); }); });
