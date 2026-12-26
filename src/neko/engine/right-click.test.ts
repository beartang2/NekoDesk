// @vitest-environment jsdom
/** 우클릭은 메뉴만 띄운다: 네코도 선물도 안 잡힌다 — 메뉴로 가는 손에 네코가 딸려 와 메뉴가 안 눌렸다(사용자 2026-12-26) */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { validateShape } from "./gift-shape";
import { createNeko, type NekoController } from "./neko-engine";

let cv: HTMLCanvasElement, c: NekoController;
beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("Path2D", class { constructor() { return new Proxy(this, { get: () => () => {} }); } });
  const ctx: unknown = new Proxy({} as Record<string, unknown>, { get: (t, k: string) => (k in t ? t[k] : /ImageData$/.test(k) ? (...n: number[]) => ({ data: new Uint8ClampedArray(4 * n.slice(-2).reduce((a, b) => a * Math.max(1, b), 1)) }) : /Gradient$|Pattern$/.test(k) ? () => ({ addColorStop() {} }) : k === "measureText" ? () => ({ width: 1 }) : k === "getTransform" ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) : () => {}), set: (t, k: string, v) => { t[k] = v; return true; } });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
  cv = document.createElement("canvas"); cv.setPointerCapture = vi.fn(); cv.getBoundingClientRect = () => ({ left: 0, top: 0, width: 420, height: 200, right: 420, bottom: 200, x: 0, y: 0 }) as DOMRect; document.body.append(cv);
  c = createNeko(cv, { wander: false }); c.setShown(false); run(0.5);
});
afterEach(() => { c.destroy(); cv.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const run = (s: number) => { for (let t = 0; t < s; t += 1 / 120) c.advance(1 / 120); };
const send = (type: string, x: number, y: number, o: MouseEventInit = {}) => cv.dispatchEvent(Object.assign(new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true, ...o }), { pointerId: 1, pointerType: "mouse" }));

for (const [name, o] of [["오른쪽 버튼", { button: 2 }], ["⌃클릭", { button: 0, ctrlKey: true }]] as const) {
  it(`네코 위 ${name}: 메뉴가 뜨고, 떼는 신호가 안 와도 메뉴로 가는 손에 안 잡힌다`, () => {
    const menu = vi.fn(), grab = vi.fn(); c.on("catMenu", menu); c.on("grab", grab);
    const [x, y] = c.stage.cat.body;
    send("pointerdown", x, y, o); send("contextmenu", x, y, o); send("pointermove", x + 30, y - 20); run(0.2);
    expect(menu).toHaveBeenCalledTimes(1); expect(cv.setPointerCapture).not.toHaveBeenCalled(); expect(grab).not.toHaveBeenCalled(); expect(c.stage.cat.mode).not.toBe("grabbed");
  });
}
it("왼쪽 버튼은 그대로 잡는다", () => {
  const grab = vi.fn(); c.on("grab", grab); const [x, y] = c.stage.cat.body;
  send("pointerdown", x, y); send("pointermove", x, y - 40); run(0.2);
  expect(grab).toHaveBeenCalledTimes(1); expect(c.stage.cat.mode).toBe("grabbed");
});
it("놓아 둔 선물도 왼쪽 버튼으로만 끌린다", () => {
  c.setDecor([{ id: "g", shape: validateShape({ parts: [{ t: "circle", x: 0, y: -10, r: 10, c: "red" }] }), play: "bat", size: "medium", surface: "floor", u: 0.1, at: "dock" }] as never); run(0.1); c.setShown(true); c.setShown(false);
  let at: [number, number] | null = null; for (let x = 0; x < 420 && !at; x += 4) for (let y = 0; y < 200 && !at; y += 4) if (c.hitDecor(x, y) === "g" && !c.hit(x, y)) at = [x, y];
  expect(at).not.toBeNull(); const hold = vi.fn(); c.on("hold", hold);
  send("pointerdown", ...at!, { button: 2 }); expect(hold).not.toHaveBeenCalled();
  send("pointerdown", ...at!); expect(hold).toHaveBeenLastCalledWith(true);
});
