// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createNeko, type NekoController } from "./neko-engine";
import { validateShape } from "./gift-shape";

/** 복셀 무대가 읽는 stage 와 누른 자리 바꾸기(setPointMap). 그리기는 쉬고(setShown false) 시간만 흘린 채로 본다 */
let c: NekoController, cv: HTMLCanvasElement;
beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("Path2D", class { constructor() { return new Proxy(this, { get: () => () => {} }); } });
  const ctx: unknown = new Proxy({} as Record<string, unknown>, { get: (t, k: string) => (k in t ? t[k] : /ImageData$/.test(k) ? (...n: number[]) => ({ data: new Uint8ClampedArray(4 * n.slice(-2).reduce((a, b) => a * Math.max(1, b), 1)) }) : /Gradient$|Pattern$/.test(k) ? () => ({ addColorStop() {} }) : k === "measureText" ? () => ({ width: 1 }) : k === "getTransform" ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) : () => {}), set: (t, k: string, v) => { t[k] = v; return true; } });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
  cv = document.createElement("canvas"); cv.getBoundingClientRect = () => ({ left: 0, top: 0, width: 228, height: 200, right: 228, bottom: 200, x: 0, y: 0 }) as DOMRect; document.body.append(cv);
  c = createNeko(cv, { wander: false }); c.setShown(false);
});
afterEach(() => { c.destroy(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it("네코의 자리·자세와 놓인 물건을 알려 준다", () => {
  c.setDecor([{ id: "a", shape: validateShape({ parts: [{ t: "circle", x: 0, y: -10, r: 10, c: "red" }] }), surface: "floor", u: 0.8 }, { id: "w", shape: validateShape({ parts: [{ t: "rrect", x: 0, y: -10, w: 20, h: 20, rad: 1, rot: 0, c: "blue" }] }), surface: "wall", u: 0.5, v: 0.6 }] as never);
  const s = c.stage; expect([s.W, s.H, s.floorY]).toEqual([228, 200, 194]); expect(s.cat.lift).toBe(0); expect(s.cat.x).toBeGreaterThan(0); expect(Math.abs(s.cat.turn)).toBeLessThanOrEqual(1.2);
  const [a, w] = s.gifts; expect(a).toMatchObject({ id: "a", wall: false, drag: false, hidden: false, on: null }); expect(a.bottom).toBeCloseTo(194); expect(a.u).toBeGreaterThan(0); expect(w.wall).toBe(true); expect(w.bottom).toBeLessThan(150);
});
it("누른 자리를 바꿔 읽고, null 이면 그대로다", () => {
  const seen: [number, number][] = []; c.setPointMap((x, y) => { seen.push([x, y]); return [x, y]; });
  cv.dispatchEvent(new MouseEvent("pointerdown", { clientX: 40, clientY: 50, bubbles: true })); expect(seen).toContainEqual([40, 50]); const n = seen.length;
  c.setPointMap(null); cv.dispatchEvent(new MouseEvent("pointerdown", { clientX: 41, clientY: 50, bubbles: true })); expect(seen.length).toBe(n);
});
it("복셀: 끄는 물건은 가리킨 자리(setPlacer)에 놓이고, 던져지거나 링을 기다리지 않는다. 그냥 누르면 안 옮긴다", () => {
  const moved: unknown[] = [], calls: string[] = [], spot = { surface: "floor" as const, u: 0.3, z: 0.75 }; c.on("decorMove", (m) => moved.push(m));
  c.setDecor([{ id: "a", shape: validateShape({ parts: [{ t: "circle", x: 0, y: -10, r: 10, c: "red" }] }), surface: "floor", u: 1 }]); let g = c.stage.gifts[0]; const at = [g.x, g.bottom - g.h / 2];
  c.setPlacer({ pick: () => "a", cat: () => false, start: (id) => { calls.push("start " + id); }, move: () => { calls.push("move"); return spot; }, end: () => { calls.push("end"); }, furnitureAt: () => null, grab: () => false, slide() {}, settle() {} });
  const fire = (t: string, x: number, y: number) => cv.dispatchEvent(Object.assign(new MouseEvent(t, { clientX: x, clientY: y, bubbles: true }), { pointerId: 1, pointerType: "mouse" }));
  fire("pointerdown", at[0], at[1]); fire("pointerup", at[0], at[1]); expect(moved).toEqual([]); expect(calls).toEqual(["start a", "end"]);
  fire("pointerdown", at[0], at[1]); fire("pointermove", at[0] - 60, at[1] - 80); expect(c.stage.gifts[0].drag).toBe(true); fire("pointerup", at[0] - 60, at[1] - 80);
  expect(moved).toEqual([{ id: "a", ...spot, rot: 0 }]); g = c.stage.gifts[0]; expect(g).toMatchObject({ drag: false, z: 0.75, wall: false }); expect(g.bottom).toBeCloseTo(194); c.advance(1); expect(moved.length).toBe(1);
  c.setPlacer(null);
});
it("복셀: 가구를 누르면 끌기가 저쪽(placer)으로 가고, 놓으면 끝을 알린다. 올라앉은 네코는 옮겨진 가구에 실려 간다", () => {
  const calls: string[] = [], one = (slot: number) => [{ id: "base:cattower", kind: "cattower", at: "sidebar", slot }]; c.setFurniture(one(0) as never);
  c.setPlacer({ pick: () => null, start() {}, move: () => null, end() {}, furnitureAt: () => "base:cattower", grab: () => { calls.push("grab"); return true; }, slide: (x) => { calls.push(`slide ${x}`); }, settle: (keep) => { calls.push(`settle ${keep}`); } });
  const fire = (t: string, x: number, y: number) => cv.dispatchEvent(Object.assign(new MouseEvent(t, { clientX: x, clientY: y, bubbles: true }), { pointerId: 1, pointerType: "mouse" }));
  fire("pointerdown", 3, 3); fire("pointermove", 60, 5); fire("pointerup", 60, 5); expect(calls).toEqual(["grab", "slide 60", "settle true"]); fire("pointermove", 90, 5); expect(calls.length).toBe(3); c.setPlacer(null);
  c.act("cattower"); for (let i = 0; i < 400 && !c.stage.cat!.on; i++) c.advance(0.1); for (let i = 0; i < 20; i++) c.advance(0.1);
  if (c.perch) { const was = c.stage.cat!.x, f0 = c.stage.furniture[0].x; c.setFurniture(one(1) as never); expect(c.stage.cat!.x - was).toBeCloseTo(c.stage.furniture[0].x - f0, 0); expect(c.stage.cat!.lift).toBeGreaterThan(5); } else throw new Error("캣타워에 안 올라갔다");
});
it("마당에서 걸어 나간 채 창이 다시 뜨면 화면 안에 선다. 안에 있으면 그대로", () => {
  const y = document.createElement("canvas"); document.body.append(y); const n = createNeko(y, { world: true, transparent: true, scale: 1, wander: false } as never), x = () => n.stage.cat!.x, W = n.stage.W;
  const was = x(); n.comeBack(); expect(x()).toBe(was); n.enterFrom("left"); expect(x()).toBeLessThan(0); n.comeBack(); expect(x()).toBeCloseTo(W * 0.12, 0); n.enterFrom("right"); expect(x()).toBeGreaterThan(W); n.comeBack(); expect(x()).toBeCloseTo(W * 0.88, 0);
});
it("복셀: 물건이 네코보다 앞에 있으면 겹친 데를 눌러도 네코가 아니라 물건 쪽이다", () => {
  cv.setPointerCapture = () => {}; let hold = 0, front = false; c.on("hold", () => { hold++; }); const cat = c.stage.cat!, at = [cat.x, 150], down = () => cv.dispatchEvent(Object.assign(new MouseEvent("pointerdown", { clientX: at[0], clientY: at[1], bubbles: true }), { pointerId: 2, pointerType: "mouse" })), up = () => cv.dispatchEvent(Object.assign(new MouseEvent("pointerup", { clientX: at[0], clientY: at[1], bubbles: true }), { pointerId: 2, pointerType: "mouse" }));
  expect(c.hit(at[0], at[1])).toBe(true); const grabs: number[] = []; c.setPlacer({ pick: () => null, cat: () => !front, start() {}, move: () => null, end() {}, furnitureAt: () => null, grab: () => { grabs.push(1); return false; }, slide() {}, settle() {} });
  down(); up(); expect(grabs).toEqual([]); expect(hold).toBeGreaterThan(0); front = true; down(); up(); expect(grabs).toEqual([1]);
});
