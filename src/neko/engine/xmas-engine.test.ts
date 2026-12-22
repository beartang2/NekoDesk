// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createNeko, type NekoController } from "./neko-engine";
import { setShapeAccent } from "./gift-shape";
import { BOX, HAT, TREE } from "../xmasShapes";

/**
 * 크리스마스 꾸밈이 엔진에서 하는 일(사용자 결정 2026-12-17): 트리·상자는 선물함에 없는 물건(id "xmas:…")이라 '정리'는 없고, 안 끌고 떼면 눌러 보기(decorTap — 상자 열기),
 * 끌면 바닥 위로만 놓인다(던지지 않는다 — decorMove 의 floor 자리). 트리는 다른 선물처럼 네코가 곁에서 톡 친다. 처음 생길 땐 네코가 물고 들어오거나(bring)
 * 주머니에서 꺼낸다(bring pocket). 모자는 머리 칸에 입는다(포인트 색이 바뀌면 다시 굽는다 · fx 모자는 툭 얹히고 쏙 들어간다).
 * 그림 자체는 안 본다(jsdom) — 상태와 눌림
 */
type Engine = NekoController & {
  step(n: number): void; draw(): void; readonly floorY: number; readonly cat: object; readonly leftovers: number;
  readonly wear: { head?: { parts: { c: string }[] } };
  debug: { loose(): { decor: { id: string; x: number; bottom: number; h: number; moving: boolean }[] } };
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
function engine(withItems = true) {
  cv = document.createElement("canvas");
  cv.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: 640, bottom: 320, width: 640, height: 320, toJSON() {} }); // jsdom 엔 배치가 없다
  const n = createNeko(cv, { wander: false }) as Engine;
  n.pause(); n.step(120);
  if (withItems) n.setDecor(items as never);
  n.step(2); n.draw();
  return n;
}
const at = (n: Engine, id: string) => { const d = n.debug.loose().decor.find((o) => o.id === id)!; return [d.x, d.bottom - 20] as const; };
const point = (type: string, [x, y]: readonly [number, number]) => cv.dispatchEvent(Object.assign(new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true }), { pointerId: 1, pointerType: "mouse" }));

describe("크리스마스 트리·상자(선물함에 없는 물건)", () => {
  it("안 끌고 떼면 눌러 보기(decorTap)만 한다. 끌면 바닥 위 자리로만 놓이고(decorMove floor) 던져도 날아가지 않는다. 보통 선물은 decorTap 이 없다", () => {
    const n = engine(), tap = vi.fn(), move = vi.fn();
    n.on("decorTap", tap); n.on("decorMove", move);
    for (const id of ["xmas:box", "xmas:tree"]) {
      const p = at(n, id);
      point("pointerdown", p); t += 60; point("pointerup", p);
      expect(tap).toHaveBeenLastCalledWith({ id });
    }
    expect(tap).toHaveBeenCalledTimes(2);
    // 끌어 놓기: 멈춰 있다 놓는다
    const p = at(n, "xmas:tree"), before = n.debug.loose().decor.find((o) => o.id === "xmas:tree")!.x;
    point("pointerdown", p); t += 50; point("pointermove", [p[0] - 120, p[1] - 90]); t += 300; point("pointerup", [p[0] - 120, p[1] - 90]);
    n.step(2); n.draw();
    expect(tap).toHaveBeenCalledTimes(2); // 끌었으니 눌러 보기가 아니다
    expect(move).toHaveBeenCalledTimes(1);
    expect(move.mock.calls[0][0]).toMatchObject({ id: "xmas:tree", surface: "floor" }); // 높이 들어도 바닥 위로
    expect(n.debug.loose().decor.find((o) => o.id === "xmas:tree")!.x).toBeLessThan(before - 60);
    // 세게 던져도 날아가지 않고 그 자리에 놓인다
    const q = at(n, "xmas:box");
    point("pointerdown", q); t += 10; point("pointermove", [q[0] - 160, q[1] - 20]); t += 10; point("pointerup", [q[0] - 160, q[1] - 20]);
    n.step(2);
    expect(move).toHaveBeenCalledTimes(2);
    expect(move.mock.calls[1][0]).toMatchObject({ id: "xmas:box", surface: "floor" });
    expect(n.debug.loose().decor.find((o) => o.id === "xmas:box")!.moving).toBe(false);
    // 보통 선물은 그대로 끌린다
    const g = at(n, "g");
    point("pointerdown", g); t += 50; point("pointermove", [g[0] + 60, g[1]]); t += 300; point("pointerup", [g[0] + 60, g[1]]);
    n.step(2);
    expect(tap).toHaveBeenCalledTimes(2);
    expect(move.mock.calls[2][0]).toMatchObject({ id: "g" });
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

describe("처음 생길 때(bring)", () => {
  /** 아직 안 놓인 물건 하나만 넣는다 */
  const fresh = (id: string, shape: object, u: number) => { const n = engine(false); n.setDecor([{ id, shape, play: "bat", size: "medium", surface: "floor", u, at: "dock", bring: true }] as never); n.step(2); n.draw(); return n; };
  const hitAt = (n: Engine, u: number) => n.hitDecor(16 + u * (640 - 32), n.floorY - 30);

  it("트리: 안 놓인 동안은 안 보이고 눌리지도 않는다. 네코가 물고 들어와 제 자리에 내려놓으면(decorPlayed) 놓인다", () => {
    const n = fresh("xmas:tree", TREE, 0.8), played = vi.fn(), move = vi.fn();
    n.on("decorPlayed", played); n.on("decorMove", move);
    expect(hitAt(n, 0.8)).toBeNull();
    n.aim({ gift: "xmas:tree", play: "carry", bring: true });
    n.act("giftplay");
    let carried = false;
    for (let i = 0; i < 6000 && !played.mock.calls.length; i++) { n.step(1); if (n.carrying) carried = true; if (i % 8 === 0) n.draw(); }
    expect(carried).toBe(true); // 입에 물고 왔다
    expect(played).toHaveBeenCalledWith(expect.objectContaining({ id: "xmas:tree" }));
    expect(move).toHaveBeenCalledWith(expect.objectContaining({ id: "xmas:tree", surface: "floor" })); // 내려놓은 자리가 알려진다
    n.step(60); n.draw();
    expect(n.debug.loose().decor.find((o) => o.id === "xmas:tree")).toBeTruthy();
    expect(n.carrying).toBe(false);
  });

  it("트리를 놓을 땐 뿅 없이: 고개를 들어 입에서 놓으면 위로 튀었다 포물선으로 떨어져 바닥에 닿아 통통 튀고 서며, 서고 나서야 놀이가 끝난다(decorPlayed)", () => {
    const n = fresh("xmas:tree", TREE, 0.8), order: string[] = [];
    n.on("decorMove", () => order.push("move")); n.on("decorPlayed", () => order.push("played"));
    n.aim({ gift: "xmas:tree", play: "carry", bring: true });
    n.act("giftplay");
    const stages = new Set<string>(), air: number[] = [], sizes = new Set<number>();
    let moving = true;
    for (let i = 0; i < 6000 && !order.includes("played"); i++) {
      n.step(1); if (i % 4 === 0) n.draw();
      const st = (n.cat as unknown as { act?: { stage?: string } }).act?.stage;
      if (st) stages.add(st);
      const d = n.debug.loose().decor.find((o) => o.id === "xmas:tree")!;
      sizes.add(Math.round(d.h * 100)); moving = d.moving;
      if (st === "landing") air.push(d.bottom);
    }
    expect([...stages]).toEqual(expect.arrayContaining(["lift", "landing"])); // 고개를 든다 → 놓는다(떨어지는 동안)
    expect(order[0]).toBe("move"); // 내려앉은 자리가 먼저 알려지고, 놀이 끝(decorPlayed)은 그 뒤
    expect(moving).toBe(false); // 다 섰다
    expect(sizes.size).toBe(1); // 물었을 때·떨어질 때·놓였을 때 크기가 같다(뿅으로 커지지 않는다)
    const floor = n.floorY, top = Math.min(...air);
    expect(top).toBeLessThan(floor - 8); // 입에서 위로 튀었다
    expect(air[0]).toBeGreaterThan(top + 4); // 튀어 오르는 동안 올라가고
    const hit = air.findIndex((y) => y >= floor - 0.5);
    expect(hit).toBeGreaterThan(0); // 바닥에 닿는다
    expect(air.slice(hit).some((y) => y < floor - 1)).toBe(true); // 닿은 뒤 한 번 더 튕긴다(무게만큼 통통)
    expect(air[air.length - 1]).toBeCloseTo(floor, 0);
  });

  it("보통 선물을 물어다 놓는 건 그대로다(크리스마스 꾸밈만 입에서 떨어뜨린다)", () => {
    const n = engine(false), played = vi.fn(), stages = new Set<string>();
    n.setDecor([{ id: "g", shape: pebble, play: "carry", size: "small", surface: "floor", u: 0.3, at: "dock" }] as never); n.step(2); n.draw();
    n.on("decorPlayed", played);
    n.aim({ gift: "g", play: "carry" });
    n.act("giftplay");
    for (let i = 0; i < 6000 && !played.mock.calls.length; i++) {
      n.step(1); if (i % 8 === 0) n.draw();
      const st = (n.cat as unknown as { act?: { stage?: string } }).act?.stage; if (st) stages.add(st);
    }
    expect(played).toHaveBeenCalledWith(expect.objectContaining({ id: "g" }));
    expect(stages.has("move")).toBe(true); // 물고 걸어가 놓았다
    expect(stages.has("lift")).toBe(false);
    expect(stages.has("landing")).toBe(false);
  });

  it("상자: 주머니에서 꺼낸다 — 물지 않고 곁에 서서 꺼내면 물건이 놓이고 decorPlayed", () => {
    const n = fresh("xmas:box", BOX, 0.5), played = vi.fn();
    n.on("decorPlayed", played);
    n.aim({ gift: "xmas:box", play: "carry", bring: "pocket" });
    n.act("giftplay");
    let carried = false, pulled = false;
    for (let i = 0; i < 6000 && !played.mock.calls.length; i++) {
      n.step(1); if (n.carrying) carried = true;
      if ((n.cat as unknown as { act?: { stage?: string } }).act?.stage === "pull") pulled = true;
      if (i % 8 === 0) n.draw();
    }
    expect(pulled).toBe(true); // 주머니에 고개를 넣는 때가 있었다
    expect(carried).toBe(false);
    expect(played).toHaveBeenCalledWith(expect.objectContaining({ id: "xmas:box" }));
    for (let i = 0; i < 200; i++) { n.step(1); if (i % 4 === 0) n.draw(); } // 주머니에서 튀어나와 통통 떨어진 뒤
    const b = n.debug.loose().decor.find((o) => o.id === "xmas:box")!;
    expect(b.moving).toBe(false);
    expect(n.hitDecor(b.x, b.bottom - 10)).toBe("xmas:box");
  });

  it("주머니에서 꺼내다 끊겨도 물건은 제 자리에 나오고 처음 놓인 걸 알린다(보이지 않은 채 남지 않는다)", () => {
    const n = fresh("xmas:box", BOX, 0.5), played = vi.fn();
    n.on("decorPlayed", played);
    n.aim({ gift: "xmas:box", play: "carry", bring: "pocket" });
    n.act("giftplay");
    let pulled = false;
    for (let i = 0; i < 6000 && !pulled; i++) { n.step(1); if ((n.cat as unknown as { act?: { stage?: string } }).act?.stage === "pull") pulled = true; if (i % 8 === 0) n.draw(); }
    expect(pulled).toBe(true);
    n.act(null); // 끊긴다(낮잠·다른 일)
    n.setDecor([{ id: "xmas:box", shape: BOX, play: "sniff", size: "small", surface: "floor", u: 0.5, at: "dock" }] as never); // 호스트가 연출 없이 그냥 보이게
    n.step(30); n.draw();
    expect(hitAt(n, 0.5)).toBe("xmas:box");
    expect(played).toHaveBeenCalledWith(expect.objectContaining({ id: "xmas:box" }));
  });

  it("호스트가 bring 를 빼고 다시 넣으면(연출 없이 그냥 보이게) 바로 보인다", () => {
    const n = fresh("xmas:tree", TREE, 0.8);
    expect(hitAt(n, 0.8)).toBeNull();
    n.setDecor([{ id: "xmas:tree", shape: TREE, play: "bat", size: "medium", surface: "floor", u: 0.8, at: "dock" }] as never);
    n.step(2); n.draw();
    expect(hitAt(n, 0.8)).toBe("xmas:tree");
  });
});

describe("상자에서 나온 물건(hop)", () => {
  it("새로 나온 물건은 위로 튀어 올랐다 중력으로 떨어져 통통 튀고 서면 그 자리를 알린다", () => {
    const n = engine(false), move = vi.fn();
    n.on("decorMove", move);
    n.setDecor([{ id: "g2", shape: pebble, play: "roll", size: "small", surface: "floor", u: 0.7, at: "dock", hop: true }] as never);
    n.step(2); n.draw();
    const d0 = n.debug.loose().decor.find((o) => o.id === "g2")!;
    expect(d0.moving).toBe(true); // 떠 있다
    const ys: number[] = [];
    for (let i = 0; i < 400 && !move.mock.calls.length; i++) { n.step(1); ys.push(n.debug.loose().decor.find((o) => o.id === "g2")!.bottom); }
    expect(Math.min(...ys)).toBeLessThan(ys[ys.length - 1] - 20); // 올라갔다 내려왔다
    expect(move).toHaveBeenCalledWith(expect.objectContaining({ id: "g2", surface: "floor" }));
  });
});

describe("산타 모자(머리 칸)", () => {
  it("산타 빨강 도형이 머리 칸 검사를 지나 입혀진다(회색으로 안 떨어진다). 포인트 색이 바뀌어도 그려진다", () => {
    const n = engine();
    setShapeAccent("#e86a92");
    n.setWear({ head: HAT });
    expect(n.wear.head!.parts.some((p) => (p.c as string) === "santa")).toBe(true);
    n.step(2); n.draw();
    n.setTheme({ dark: false, accent: "#4f8ff7" });
    n.step(2); n.draw();
    n.setWear({});
    expect(n.wear.head).toBeUndefined();
  });

  it("fx 모자: 켜고 처음 맞출 땐 이미 쓴 채(연출 없음). 벗으면 제자리에서 사라지지 않고 벗겨 날아올라 바닥에 떨어져 눕다 옅어진다(leftover). 새로 쓰면 툭 얹힌다", () => {
    const n = engine();
    n.setWear({ head: { shape: HAT, fx: true } }); // 켜고 처음: 연출 없이
    n.step(30); n.draw();
    expect(n.leftovers).toBe(0);
    n.setWear({}); // 벗는다
    n.step(1); n.draw();
    expect(n.leftovers).toBe(1);
    expect(n.wear.head).toBeUndefined();
    let max = 0;
    for (let i = 0; i < 120 * 6; i++) { n.step(1); n.draw(); max = Math.max(max, n.leftovers); }
    expect(max).toBe(1);
    expect(n.leftovers).toBe(0); // 한참 누워 있다 옅어지며 치워진다
    n.setWear({ head: { shape: HAT, fx: true } }); // 새로 쓴다
    for (let i = 0; i < 60; i++) { n.step(1); n.draw(); }
    expect(n.wear.head).toBeTruthy();
    expect(n.leftovers).toBe(0);
  });
});
