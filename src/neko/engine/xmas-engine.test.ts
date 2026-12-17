// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createNeko, type NekoController } from "./neko-engine";
import { setShapeAccent } from "./gift-shape";
import { BOX, HAT, TREE } from "../xmasShapes";

/**
 * 크리스마스 꾸밈이 엔진에서 하는 일(사용자 결정 2026-12-17): 트리·상자는 선물함에 없는 물건(id "xmas:…")이라 옮기지도 '정리'하지도 않고
 * 눌러 보기만(decorTap — 상자 열기), 트리는 다른 선물처럼 네코가 곁에서 톡 친다. 모자는 머리 칸에 입는다(포인트 색이 바뀌면 다시 굽는다).
 * 그림 자체는 안 본다(jsdom) — 상태와 눌림
 */
type Engine = NekoController & {
  step(n: number): void; draw(): void;
  readonly wear: { head?: { parts: { c: string }[] } };
  debug: { loose(): { decor: { id: string; x: number; bottom: number; moving: boolean }[] } };
};

let t = 1000;
beforeEach(() => {
  t = 1000;
  vi.spyOn(performance, "now").mockImplementation(() => t);
  vi.spyOn(Math, "random").mockReturnValue(0.5);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("devicePixelRatio", 2);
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
  HTMLCanvasElement.prototype.setPointerCapture = () => {};
  HTMLCanvasElement.prototype.releasePointerCapture = () => {};
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const pebble = { v: 1, parts: [{ t: "circle", x: 0, y: -8, r: 8, c: "red" }] };
const items = [
  { id: "xmas:tree", shape: TREE, play: "bat", size: "medium", surface: "floor", u: 0.85, at: "dock" },
  { id: "xmas:box", shape: BOX, play: "sniff", size: "small", surface: "floor", u: 0.6, at: "dock" },
  { id: "g", shape: pebble, play: "bat", size: "medium", surface: "floor", u: 0.3, at: "dock" },
];
let cv: HTMLCanvasElement;
function engine() {
  cv = document.createElement("canvas");
  cv.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: 640, bottom: 320, width: 640, height: 320, toJSON() {} }); // jsdom 엔 배치가 없다
  const n = createNeko(cv, { wander: false }) as Engine;
  n.pause(); n.step(120);
  n.setDecor(items as never);
  n.step(2); n.draw();
  return n;
}
const at = (n: Engine, id: string) => { const d = n.debug.loose().decor.find((o) => o.id === id)!; return [d.x, d.bottom - 20] as const; };
const point = (type: string, [x, y]: readonly [number, number]) => cv.dispatchEvent(Object.assign(new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true }), { pointerId: 1, pointerType: "mouse" }));

describe("크리스마스 트리·상자(선물함에 없는 물건)", () => {
  it("눌러 보기만 한다: 누르는 순간 decorTap, 끌어도 안 움직이고 decorMove 도 없다. 보통 선물은 그대로 끌린다", () => {
    const n = engine(), tap = vi.fn(), move = vi.fn();
    n.on("decorTap", tap); n.on("decorMove", move);
    for (const id of ["xmas:box", "xmas:tree"]) {
      const p = at(n, id), before = n.debug.loose().decor.find((o) => o.id === id)!.x;
      point("pointerdown", p);
      expect(tap).toHaveBeenLastCalledWith({ id });
      point("pointermove", [p[0] - 120, p[1] - 30]); point("pointerup", [p[0] - 120, p[1] - 30]);
      n.step(2); n.draw();
      expect(n.debug.loose().decor.find((o) => o.id === id)!.x).toBe(before);
    }
    expect(tap).toHaveBeenCalledTimes(2);
    expect(move).not.toHaveBeenCalled();
    const g = at(n, "g");
    point("pointerdown", g); t += 50; point("pointermove", [g[0] + 60, g[1]]); t += 300; point("pointerup", [g[0] + 60, g[1]]); // 멈춰 있다 놓는다(던지지 않는다)
    n.step(2);
    expect(tap).toHaveBeenCalledTimes(2); // 보통 선물은 decorTap 이 없다
    expect(move).toHaveBeenCalledTimes(1);
    expect(move.mock.calls[0][0]).toMatchObject({ id: "g" });
  });

  it("우클릭·꾹 누르기 '정리' 메뉴는 이 물건엔 안 뜬다(선물함에 없다). 보통 선물엔 뜬다", () => {
    const n = engine(), menu = vi.fn();
    n.on("decorMenu", menu);
    for (const id of ["xmas:tree", "xmas:box"]) {
      const p = at(n, id);
      cv.dispatchEvent(new MouseEvent("contextmenu", { clientX: p[0], clientY: p[1], bubbles: true, cancelable: true }));
    }
    expect(menu).not.toHaveBeenCalled();
    const g = at(n, "g");
    cv.dispatchEvent(new MouseEvent("contextmenu", { clientX: g[0], clientY: g[1], bubbles: true, cancelable: true }));
    expect(menu).toHaveBeenCalledTimes(1);
    expect(menu.mock.calls[0][0]).toMatchObject({ id: "g" });
  });

  it("트리는 다른 선물처럼 네코가 곁에서 톡 친다(놀고 나면 decorPlayed — 선물함엔 없는 번호라 호스트가 무시한다)", () => {
    const n = engine(), played = vi.fn();
    n.on("decorPlayed", played);
    n.aim({ gift: "xmas:tree", play: "bat" });
    n.act("giftplay");
    for (let i = 0; i < 6000 && !played.mock.calls.length; i++) n.step(1);
    expect(played).toHaveBeenCalledWith(expect.objectContaining({ id: "xmas:tree" }));
  });
});

describe("산타 모자(머리 칸)", () => {
  it("포인트 색 도형이 머리 칸 검사를 지나 입혀진다. 포인트 색이 바뀌어도 그려진다", () => {
    const n = engine();
    setShapeAccent("#e86a92");
    n.setWear({ head: HAT });
    expect(n.wear.head!.parts.some((p) => p.c.startsWith("accent"))).toBe(true);
    n.step(2); n.draw();
    n.setTheme({ dark: false, accent: "#4f8ff7" });
    n.step(2); n.draw();
    n.setWear({});
    expect(n.wear.head).toBeUndefined();
  });
});
