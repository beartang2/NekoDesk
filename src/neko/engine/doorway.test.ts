// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { flapCeil } from "./cat-door";
import { Doorway, LOST } from "./doorway";
import { validateShape } from "./gift-shape";
import { createNeko, type NekoController } from "./neko-engine";

/** 엔진 안의 문(밖에서는 stage.door 만 보인다): 몸이 어디를 지나는지 보려고 붙잡아 둔다 */
let way: Doorway, calm = false, cv: HTMLCanvasElement;
const step = Doorway.prototype.step;
beforeEach(() => {
  calm = false; vi.stubGlobal("matchMedia", (q: string) => ({ get matches() { return calm && q.includes("reduced-motion"); }, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("Path2D", class { constructor() { return new Proxy(this, { get: () => () => {} }); } });
  const ctx: unknown = new Proxy({} as Record<string, unknown>, { get: (t, k: string) => (k in t ? t[k] : /ImageData$/.test(k) ? (...n: number[]) => ({ data: new Uint8ClampedArray(4 * n.slice(-2).reduce((a, b) => a * Math.max(1, b), 1)) }) : /Gradient$|Pattern$/.test(k) ? () => ({ addColorStop() {} }) : k === "measureText" ? () => ({ width: 1 }) : k === "getTransform" ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) : () => {}), set: (t, k: string, v) => { t[k] = v; return true; } });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
  Doorway.prototype.step = function (dt) { way = this; return step.call(this, dt); };
});
afterEach(() => { Doorway.prototype.step = step; vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const make = (W = 420): NekoController => { cv = document.createElement("canvas"); cv.getBoundingClientRect = () => ({ left: 0, top: 0, width: W, height: 200, right: W, bottom: 200, x: 0, y: 0 }) as DOMRect; document.body.append(cv); const c = createNeko(cv, { wander: false }); c.setShown(false); return c; };
const run = (c: NekoController, s: number, each?: () => boolean | void) => { for (let t = 0; t < s; t += 1 / 120) { c.advance(1 / 120); if (each?.()) return t; } return Infinity; };

it("문이 솟고, 지나가고, 문이 닫힌 뒤에 한 번만 exit 를 알린다. 들어올 때는 문 너머에서 기다렸다 지나 들어온다", () => {
  const c = make(), out: string[] = []; c.on("exit", (s) => out.push(s)); run(c, 0.5); c.leave("right"); c.leave("right"); run(c, 0.1); expect(c.stage.door).toMatchObject({ side: "right", way: -1, phase: "rise" }); expect(c.stage.out).toBe(false);
  expect(run(c, 15, () => c.stage.out)).toBeLessThan(12); expect(out).toEqual([]); c.leave("right"); run(c, 3, () => out.length > 0); expect(out).toEqual(["right"]); expect(c.stage.door).toBeNull(); expect(c.stage.out).toBe(true);
  c.enterFrom("left"); expect(c.stage.door).toMatchObject({ side: "left", way: 1 }); run(c, 0.3); expect(c.stage.out).toBe(true); run(c, 0.5); expect(c.stage.out).toBe(false);
  expect(run(c, 12, () => !c.stage.door)).toBeLessThan(10); run(c, 3); expect(c.stage.cat.x).toBeGreaterThan(70 * c.stage.S); expect(c.stage.cat.x).toBeLessThan(c.stage.W * 0.7); expect(out).toEqual(["right"]); c.destroy();
});
it.each<[string, { wear?: boolean; fur?: string; tail?: string }]>([["맨머리", {}], ["모자", { wear: true }], ["꼬리가 긴 장모", { fur: "long", tail: "fluffy" }]])("%s: 몸은 문짝과 구멍을 안 뚫고, 귀는 접힌다", (_, a) => {
  const c = make(); if (a.wear) c.setWear({ head: validateShape({ parts: [{ t: "rrect", x: 0, y: -12, w: 18, h: 24, rad: 2, rot: 0, c: "red" }] })! } as never); else c.setAppearance(a as never);
  let most = 0, worst = 0; const look = () => {
    if (!way.near || !way.door) return; const d = way.spot(way.side, 1), { S, floorY } = way.eng.view(), dir = -d.out * way.door.way, lean = way.door.flap.a * dir; most = Math.max(most, way.ears.b);
    for (const [x, y] of [...way.eng.line(), ...way.eng.ears(way.ears.b)]) { const u = ((x - d.x) * dir) / S, h = (floorY - y) / S, top = flapCeil(u, lean, d.size); if (Math.abs(u) < 3) worst = Math.max(worst, h - d.size.H); if (top !== null) worst = Math.max(worst, (h - top) * Math.sin(lean)); } // 문짝에 수직으로 잰 깊이
  };
  run(c, 0.5); c.leave("left"); expect(run(c, 15, () => { look(); return c.stage.out; })).toBeLessThan(14); run(c, 3); c.enterFrom("right"); run(c, 8, () => { look(); return !c.stage.door; });
  expect(worst).toBeLessThan(2); expect(most).toBeGreaterThan(a.wear ? 0.1 : 0.25); run(c, 1.5); expect(Math.abs(way.ears.b)).toBeLessThan(0.05); c.destroy();
});
it("문으로 가다 잡히면 문이 도로 닫히고, 놓으면 다시 나선다. 문간에서는 안 잡힌다", () => {
  const c = make(), out: string[] = []; c.on("exit", (s) => out.push(s)); run(c, 0.5); c.leave("right"); run(c, 0.4); expect(way.passing).toBe(true); cv.setPointerCapture = () => {};
  const press = (t: string, x: number, y: number) => cv.dispatchEvent(Object.assign(new MouseEvent(t, { clientX: x, clientY: y, bubbles: true, cancelable: true }), { pointerId: 1, pointerType: "mouse" })), at = () => [c.stage.cat.body[0], c.stage.cat.body[1]] as const;
  press("pointerdown", ...at()); press("pointermove", at()[0], at()[1] - 40); run(c, 0.3); expect(c.stage.cat.mode).toBe("grabbed"); expect(way.passing).toBe(false); press("pointerup", at()[0], at()[1] - 40);
  run(c, 25, () => way.near); expect(way.near).toBe(true); press("pointerdown", ...at()); press("pointermove", at()[0], at()[1] - 40); expect(c.stage.cat.mode).not.toBe("grabbed"); press("pointerup", ...at()); run(c, 8, () => out.length > 0); expect(out).toEqual(["right"]); c.destroy();
});
it("아무도 안 불러들이면 스스로 돌아온다. 방이 바뀌면 서 있던 문은 사라진다", () => {
  const c = make(); run(c, 0.5); c.leave("right"); run(c, 18, () => c.stage.out && !c.stage.door); run(c, LOST - 0.5); expect(c.stage.out).toBe(true); run(c, 1.6); expect(c.stage.out).toBe(false); run(c, 8, () => !c.stage.door); expect(c.stage.door).toBeNull();
  c.leave("left"); run(c, 0.3); expect(c.stage.door).not.toBeNull(); c.setRoomWindow("dock", false); expect(c.stage.door).toBeNull(); expect(c.stage.out).toBe(false); c.destroy();
});
it("물고 들어오면 문을 다 지나서 내려놓는다", () => {
  const c = make(); let put: unknown = null; c.on("put", (p) => { put = p; }); c.carry({ id: "gift:a", kind: "shape", shape: validateShape({ parts: [{ t: "circle", x: 0, y: -10, r: 10, c: "red" }] }), size: 1 } as never); c.enterFrom("left", { put: "gift:a" });
  run(c, 12, () => { if (way.busy) expect(put).toBeNull(); return !!put; }); expect(put).toMatchObject({ surface: "floor" }); c.destroy();
});
it("움직임 줄이기: 문이 바로 서고 바로 사라지며, 흔들리지 않는다", () => {
  calm = true; const c = make(); run(c, 0.5); c.leave("right"); run(c, 0.05); expect(c.stage.door).toMatchObject({ grow: 1, phase: "open" }); run(c, 15, () => c.stage.out); run(c, 0.1); expect(c.stage.door).toBeNull(); expect(c.stage.out).toBe(true); c.destroy();
});
it("누워 있거나 캣타워 위에 있어도: 일어나고 내려와서 문으로 나간다", () => {
  for (const pre of ["lie", "cattower"] as const) {
    const c = make(); c.setRoomWindow("sidebar", false); c.setFurniture([{ id: "t", kind: "cattower", at: "sidebar", slot: 0 }] as never); run(c, 0.5);
    if (pre === "lie") { c.setPose("lie"); run(c, 3); expect(c.stage.cat.mode).toBe("lie"); } else { c.act("cattower"); run(c, 20, () => !!c.stage.cat.on); expect(c.stage.cat.on).toBeTruthy(); run(c, 1); c.act(null); }
    c.leave("right"); expect(run(c, 20, () => { if (way.near) expect(["idle", "walk"]).toContain(c.stage.cat.mode); return c.stage.out; })).toBeLessThan(16); c.destroy();
  }
});
it("놀이 중이거나 답을 쓰는 중에 옮겨도 바로 접고 나서고, 그사이 고른 활동은 들어온 뒤에 한다", () => {
  const c = make(); run(c, 0.5); c.act("typing"); run(c, 2); expect(c.activity).toBe("typing"); c.leave("right"); expect(c.activity).toBeNull();
  expect(run(c, 15, () => { if (!c.stage.out) c.act("typing"); expect(c.activity).toBeNull(); return c.stage.out; })).toBeLessThan(10); // 감독은 계속 타이핑을 고른다
  run(c, 3); c.act("reading"); expect(c.activity).toBeNull(); c.enterFrom("left"); expect(run(c, 12, () => c.activity === "reading")).toBeLessThan(6); expect(way.busy).toBe(false); c.destroy();
});
it("거실이 아주 넓어도 오래 안 걸린다: 멀면 뛰고, 문 앞에서는 총총 걷는다", () => {
  const c = make(1800); run(c, 0.5); expect(c.stage.W).toBe(1800); let far = 0, close = 0, x = c.stage.cat.x; c.leave("left");
  expect(run(c, 25, () => { const v = Math.abs(c.stage.cat.x - x) * 120; x = c.stage.cat.x; if (way.near) close = Math.max(close, v); else far = Math.max(far, v); return c.stage.out; })).toBeLessThan(12); expect(far).toBeGreaterThan(close * 1.6); c.destroy();
});
it("복셀: 저쪽 몸이 문 앞에 다 왔을 때부터만 문간이고, 다 지났다고 하면 나간 것이다", () => {
  const c = make(); let x = 200, n = 0; const mover = { walk: () => ({ x, far: 0, done: true }), pass: () => (n++ < 60 ? { near: false, x: ++x, far: 1, done: false } : { near: true, x, far: 1, done: n > 120 }), off: () => 0, reach: () => null, roam: () => null };
  c.setMover!(mover as never); run(c, 0.5); c.leave("right"); run(c, 3, () => n > 30); expect(way.between).toBe(false); run(c, 3, () => n > 70); expect(way.between).toBe(true); expect(c.stage.out).toBe(false); run(c, 3, () => c.stage.out); expect(c.stage.out).toBe(true); expect(c.stage.cat.x).toBe(x); c.destroy();
});
it("들어오는 도중에 입체 화면이 뒤늦게 떠도: 문도 네코도 안 사라지고 새 무대에서 처음부터 들어온다", () => {
  const c = make(); let n = 0, x = 0; const mover = { walk: (_: number, at: number, to: number) => { x = at + Math.sign(to - at); return { x, far: 1, done: Math.abs(to - at) < 2 }; }, pass: () => { n++; return { near: true, x: 30, far: 1, done: n > 60 }; }, off: (a: number, b: number) => Math.abs(a - b), reach: () => null, roam: () => null };
  for (const late of [0.2, 0.8, 1.2, 1.6]) { // 문이 솟는 중 · 지나는 중 · 거의 다 들어옴
    n = 0; c.setMover!(null); c.leave("right"); run(c, 20, () => c.stage.out && !c.stage.door); c.enterFrom("left"); run(c, late); c.setMover!(mover as never); expect(way.busy || way.door).toBeTruthy();
    run(c, 8, () => { expect(Number.isFinite(c.stage.cat.x)).toBe(true); return !way.busy && !c.stage.door; }); expect(c.stage.door).toBeNull(); expect(c.stage.out).toBe(false); run(c, 5); expect(c.stage.cat.x).toBeGreaterThan(70 * c.stage.S - 1); expect(c.stage.cat.x).toBeLessThan(c.stage.W);
  }
  c.destroy();
});
it("나가는 도중에 그리는 쪽이 바뀌면 안으로 돌아와 다시 나서고, 방이 바뀌면 그만둔다", () => {
  const c = make(); c.setRoomWindow("sidebar", false); run(c, 0.5); c.leave("right"); run(c, 15, () => way.near && c.stage.cat.x > c.stage.W - 20 * c.stage.S); expect(way.near).toBe(true); c.setMover!(null);
  expect(c.stage.cat.mode).toBe("idle"); expect(c.stage.cat.x).toBeLessThan(c.stage.W - 60 * c.stage.S); expect(run(c, 15, () => c.stage.out)).toBeLessThan(10);
  run(c, 4); c.enterFrom("left"); run(c, 8, () => !way.busy); c.leave("right"); run(c, 15, () => way.near); c.setRoomWindow("dock", false); expect(c.stage.cat.mode).toBe("idle"); run(c, 3); expect(way.away).toBe(false); expect(c.stage.out).toBe(false); c.destroy();
});
it("문짝이 멎은 뒤에야 가라앉는다", () => {
  const c = make(); run(c, 0.5); let most = 0, saw = 0; const look = () => { const d = way.door; if (d?.phase === "sink") { saw++; most = Math.max(most, Math.abs(d.flap.a)); } };
  c.leave("right"); run(c, 20, () => { look(); return c.stage.out && !c.stage.door; }); c.enterFrom("left"); run(c, 20, () => { look(); return !way.busy && !way.door; }); expect(saw).toBeGreaterThan(20); expect(most).toBeLessThan(0.035); c.destroy();
});
it("입체 몸이 숫자가 아닌 값을 줘도 네코의 자세와 시선에 섞이지 않는다", () => {
  const c = make(), nan = { x: NaN, far: NaN, near: true, done: false }, bad = (o: object): string[] => Object.entries(o).flatMap(([k, v]) => (typeof v === "number" ? (Number.isFinite(v) ? [] : [k]) : v && typeof v === "object" ? bad(v) : []));
  let n = 0; c.setMover!({ walk: (_: number, at: number) => ({ ...nan, x: at, done: n++ > 5 }), pass: () => ({ ...nan, x: 30, done: n++ > 60 }), off: (a: number, b: number) => Math.abs(a - b), reach: () => null, roam: () => null } as never);
  c.enterFrom("left"); run(c, 6); expect(bad(c.stage.cat)).toEqual([]); c.destroy();
});
