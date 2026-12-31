// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createNeko, type NekoController, type NekoPicker, type NekoTosser } from "./neko-engine";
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
const picker = (over: Partial<NekoPicker> = {}): NekoPicker => ({ pick: () => null, cat: () => false, furnitureAt: () => null, basket: () => false, bubble: () => null, ...over });
const press = (t: string, x: number, y: number) => cv.dispatchEvent(Object.assign(new MouseEvent(t, { clientX: x, clientY: y, bubbles: true, cancelable: true }), { pointerId: 1, pointerType: "mouse" }));
it("복셀: 액자와 벽에 건 것은 눌러도 옮겨지지 않는다(옮기기는 꾸미기 모드). 네코를 누르면 잡힌다", () => {
  cv.setPointerCapture = () => {}; const moved: unknown[] = []; let hold = 0; c.on("decorMove", (m) => moved.push(m)); c.on("hold", () => { hold++; });
  c.setDecor([{ id: "a", shape: validateShape({ parts: [{ t: "circle", x: 0, y: -10, r: 10, c: "red" }] }), surface: "wall", u: 1, v: 0.5 }]); const g = c.stage.gifts[0], at = [g.x, g.bottom - g.h / 2] as const;
  c.setTosser!({ grab: () => { throw new Error("벽에 건 것은 안 든다"); }, drop: () => null, step: () => null }); c.setPicker(picker({ pick: () => "a" })); press("pointerdown", ...at); press("pointermove", at[0] - 60, at[1] - 60); press("pointerup", at[0] - 60, at[1] - 60); expect([moved.length, hold]).toEqual([0, 0]); expect(c.stage.gifts[0].x).toBeCloseTo(g.x);
  c.setPicker(picker({ cat: () => true })); press("pointerdown", 5, 5); expect(hold).toBe(1); press("pointermove", 40, 5); expect(c.stage.cat.mode).toBe("grabbed"); press("pointerup", 40, 5); expect(c.stage.cat.mode).toBe("fall");
});
it("복셀: 물건을 끌면 저쪽 손이 들고, 놓으면 저쪽이 날리고, 다 선 앞뒤 자리를 알린다. 톡 누르면 그대로다", () => {
  cv.setPointerCapture = () => {}; const moved: unknown[] = [], play: unknown[] = []; let drops = 0, n = 0, far = false; c.on("decorMove", (m) => moved.push(m)); c.on("play", (p) => play.push(p));
  const shape = validateShape({ parts: [{ t: "circle", x: 0, y: -10, r: 10, c: "red" }] }), put = () => c.setDecor([{ id: "a", shape, surface: "floor", u: 0.5 }]), look = () => { put(); expect(c.stage.gifts[0].on).toBeNull(); }; look(); c.setPicker(picker({ pick: () => "a" }));
  const hand: NekoTosser = { grab: () => [114, 194], drop: () => { drops++; return far ? { x: 100, bottom: 150, vx: 300, vy: -200, fast: true } : null; }, step: (id, _dt, m) => { expect(id).toBe("a"); n++; m.x += 0.5; m.bottom = Math.min(194, m.bottom + 4); m.vx = 0; return n > 60 ? { at: "rest", z: 0.25, top: null } : { at: m.bottom < 194 ? "air" : "roll" }; } }; c.setTosser!(hand);
  press("pointerdown", 114, 190); press("pointerup", 114, 190); c.advance(0.2); expect([drops, n, moved.length, play.length]).toEqual([1, 0, 0, 0]);
  far = true; press("pointerdown", 114, 190); press("pointermove", 100, 150); expect(c.stage.gifts[0]).toMatchObject({ drag: true, wall: false }); press("pointerup", 100, 150); expect(play).toEqual([{ kind: "chase", id: "a" }]);
  c.advance(0.05); expect(c.stage.gifts[0].bottom).toBeLessThan(194); expect(moved).toEqual([]); for (let i = 0; i < 20; i++) c.advance(0.1); expect(moved).toHaveLength(1); expect(moved[0]).toMatchObject({ id: "a", surface: "floor", z: 0.25, rot: 0 }); expect(c.stage.gifts[0]).toMatchObject({ z: 0.25, drag: false });
  n = 0; look(); press("pointerdown", 114, 190); press("pointerup", 114, 190); c.setTosser!({ ...hand, step: (_i, _d, m) => { m.x = NaN; return { at: "air" }; } }); for (let i = 0; i < 40; i++) c.advance(0.1); expect(Number.isFinite(c.stage.gifts[0].x)).toBe(true); // 숫자가 아닌 값은 안 받는다
});
it("복셀: 비눗방울은 보이는 자리를 눌러야 터진다(2D 자리에는 없다)", () => {
  c.act("bubbles"); let now: { id: object; x: number; y: number }[] = []; const look = () => (now = c.solidProps().items.flatMap((i) => (i.kind === "bubble" ? [i] : []))); for (let i = 0; i < 80 && look().length < 2; i++) c.advance(0.1); expect(now.length).toBeGreaterThan(1);
  const [b] = now, has = () => look().some((i) => i.id === b.id); c.setPicker(picker()); press("pointerdown", b.x, b.y); press("pointerup", b.x, b.y); expect(has()).toBe(true);
  c.setPicker(picker({ bubble: () => b.id })); press("pointerdown", 3, 3); expect(has()).toBe(false);
});
it("올라앉은 네코는 옮겨진 가구에 실려 간다", () => {
  const one = (slot: number) => [{ id: "base:cattower", kind: "cattower", at: "sidebar", slot }]; c.setFurniture(one(0) as never); c.act("cattower"); for (let i = 0; i < 400 && !c.stage.cat!.on; i++) c.advance(0.1); for (let i = 0; i < 20; i++) c.advance(0.1); if (!c.perch) throw new Error("캣타워에 못 올랐다");
  const was = c.stage.cat!.x, f0 = c.stage.furniture[0].x; c.setFurniture(one(1) as never); expect(c.stage.cat!.x - was).toBeCloseTo(c.stage.furniture[0].x - f0, 0); expect(c.stage.cat!.lift).toBeGreaterThan(5);
});
it("입체 몸(setMover)이 있으면 바닥 걸음은 저쪽이 옮기고, 다 왔다고 하면 선다. 어슬렁거릴 곳도 저쪽이 고른다", () => {
  const seen: number[] = []; let left = 5; c.setMover!({ walk: (_dt, x, target) => { seen.push(target); left--; return { x: x + 1, far: 1, done: left <= 0 }; }, pass: () => null, off: (x, want) => Math.abs(x - want) + 500, reach: () => null, roam: () => ({ x: 60, rest: 5 }), leap: (v) => v, over: () => true, gap: (x: number) => Math.abs(x - c.stage.cat.x), mouth: () => [0, 0, 0], wand: () => null });
  const x0 = c.stage.cat.x; c.walkTo(x0 + 40); expect(c.stage.cat.mode).toBe("walk"); c.advance(0.2); expect(c.stage.cat.mode).toBe("idle"); expect(c.stage.cat.x).toBeCloseTo(x0 + 5, 1); expect(seen[0]).toBeCloseTo(x0 + 40, 0);
  left = 1e6; c.setWander(true); for (let i = 0; i < 600 && c.stage.cat.mode !== "walk"; i++) c.advance(0.1); expect(c.stage.cat.mode).toBe("walk"); c.setMover!(null);
});
it("마당에서 나간 채(찾으러 가던 끝 밖·문 너머) 창이 다시 뜨면 화면 안에 선다. 안에 있으면 그대로", () => {
  const y = document.createElement("canvas"); document.body.append(y); const n = createNeko(y, { world: true, transparent: true, scale: 1, wander: false } as never), x = () => n.stage.cat!.x, W = n.stage.W;
  const was = x(); n.comeBack(); expect(x()).toBe(was); n.arrive("left"); expect(x()).toBeLessThan(0); n.comeBack(); expect(x()).toBeCloseTo(W * 0.12, 0); n.arrive("right"); expect(x()).toBeGreaterThan(W); n.comeBack(); expect(x()).toBeCloseTo(W * 0.88, 0);
  n.enterFrom("left"); expect(n.stage.out).toBe(true); n.comeBack(); expect(n.stage.out).toBe(false); expect(n.stage.door).toBeNull();
});
it("눈을 감고 졸면 마우스를 보지 않는다. 깨면 다시 본다", () => {
  const move = () => cv.dispatchEvent(Object.assign(new MouseEvent("pointermove", { clientX: 200, clientY: 10, bubbles: true }), { pointerId: 1, pointerType: "mouse" })), look = () => Math.hypot(...c.stage.cat.look);
  move(); c.advance(1); expect(c.stage.cat.gaze).toBe("mouse"); expect(look()).toBeGreaterThan(1);
  c.setMood("sleepy"); c.advance(1); move(); c.advance(1); expect(c.stage.cat.lid).toBeGreaterThan(0.7); expect(c.stage.cat.gaze).toBeNull(); expect(look()).toBeLessThan(0.05);
  c.setMood("idle"); move(); c.advance(1); expect(c.stage.cat.gaze).toBe("mouse");
});
it("타고 나는 동안 탈것의 모습을 알려 주고, 소품 그림에는 탈것과 그것이 뿌린 것을 안 넣는다", () => {
  const g = document.createElement("canvas").getContext("2d")!, go = (s: number) => { for (let t = 0; t < s; t += 1 / 30) c.advance(1 / 30); }; go(0.5); expect(c.stage.cat.fly).toBeNull();
  for (const [ride, part] of [["chute", "canopy"], ["balloons", "balloons"], ["wings", "wings"], ["star", "star"], ["plane", "plane"], ["boots", "cape"], ["bubble", "bubble"]] as const) {
    const why = ["chute", "balloons", "bubble"].includes(ride) ? "down" : "back"; expect([ride, c.devFlyBlock(ride, why), c.devFly(ride, why)]).toEqual([ride, null, true]); go(0.16); const f = c.stage.cat.fly!; expect(f).toMatchObject({ key: ride, closing: false, gone: false }); expect(f.open).toBeGreaterThan(0.5); expect(f[part]).toBeTruthy(); expect([ride, c.paintProps(g, "back", 1), c.paintProps(g, "front", 1)]).toEqual([ride, false, ride === "star"]); // 별은 지팡이의 별빛만 소품 그림에 남는다
    for (let i = 0; i < 80 && (c.stage.cat.fly || c.stage.cat.mode !== "idle"); i++) go(0.25); expect(c.stage.cat.fly).toBeNull();
  }
});
