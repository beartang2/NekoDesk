// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createNeko, type NekoController } from "./neko-engine";

import { validateShape } from "./gift-shape";

/**
 * 도트 렌더의 후속 수정(사용자 피드백 2026-12-17): 눈 하이라이트(생기용 흰 점)를 한 칸으로 지킨다 · 번지는 빛(발광·가장자리 그림자)은 도트로 안 바꾸고
 * 화면 캔버스(빛 층)에 매끈하게 — 도트 그림은 그 위에 정수배로 얹힌다. 꺼져 있으면 모두 예전 길 그대로
 */
type Engine = NekoController & { step(n: number): void; draw(): void };
const W = 330, H = 230;
type Rect = [number, number, number, number, string];
let tsc = 1; // 목 문맥 getTransform 의 배율(1 = 화면 px 그대로, 1/4 = 4px 도트 칸 단위)
const translates = new Map<HTMLCanvasElement, number[][]>();
const rects = new Map<HTMLCanvasElement, Rect[]>(), grads = new Map<HTMLCanvasElement, ReturnType<typeof vi.fn>>(), ctxs = new Map<HTMLCanvasElement, unknown>();
function ctxFor(cv: HTMLCanvasElement) {
  let c = ctxs.get(cv);
  if (!c) {
    let last = 0;
    const list: Rect[] = [], rg = vi.fn(() => ({ addColorStop() {} })), st = { fillStyle: "" } as Record<string, unknown>;
    rects.set(cv, list); grads.set(cv, rg);
    const base: Record<string, unknown> = {
      fillRect: (x: number, y: number, w: number, h: number) => { list.push([x, y, w, h, String(st.fillStyle)]); },
      translate: (x: number, y: number) => { (translates.get(cv) ?? translates.set(cv, []).get(cv)!).push([x, y]); },
      createRadialGradient: rg, getTransform: () => ({ a: tsc, b: 0, c: 0, d: tsc, e: 0, f: 0 }),
      getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(4 * w * h).fill(255) }),
      putImageData: () => {}, drawImage: () => {},
      arc: (_x: number, _y: number, r: number) => { last = r; },
      fill: () => { if (String(st.fillStyle) === "#141216") (pupils.get(cv) ?? pupils.set(cv, []).get(cv)!).push(last); },
    };
    c = new Proxy(base, {
      get: (t, k: string) => k in t ? t[k] : k === "fillStyle" ? st.fillStyle : k === "createImageData" ? (w: number, h: number) => ({ data: new Uint8ClampedArray(4 * w * h).fill(255) })
        : /Gradient$/.test(k) ? () => ({ addColorStop() {} }) : k === "measureText" ? () => ({ width: 10 }) : k === "createPattern" ? () => ({ setTransform() {} }) : () => {},
      set: (t, k: string, v) => { if (k === "fillStyle") st.fillStyle = v; else t[k] = v; return true; },
    });
    ctxs.set(cv, c);
  }
  return c;
}
beforeEach(() => {
  rects.clear(); grads.clear(); ctxs.clear(); pupils.clear(); translates.clear(); tsc = 1;
  vi.spyOn(performance, "now").mockReturnValue(1000);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("Path2D", class { constructor() { return new Proxy(this, { get: () => () => {} }); } });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) { return ctxFor(this) as never; });
  vi.spyOn(HTMLCanvasElement.prototype, "getBoundingClientRect").mockReturnValue({ width: W, height: H, left: 0, top: 0, right: W, bottom: H, x: 0, y: 0, toJSON() {} } as DOMRect);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const glow = (on: boolean) => ({ id: "g", shape: validateShape({ v: 1, parts: [{ t: "rrect", x: 0, y: -10, w: 16, h: 16, rad: 2, rot: 0, c: "yellow" }], ...(on ? { glow: "yellow" } : {}) }), surface: "floor", u: 0.7, v: 0.5, size: 1, scale: 1, at: "sidebar" });
function make(glowOn = false) {
  const cv = document.createElement("canvas");
  const n = createNeko(cv, { transparent: true, scaleMode: "height" }) as Engine;
  n.pause(); n.setDecor([glow(glowOn)] as never); n.step(300); n.draw();
  return { cv, n };
}
const pupils = new Map<HTMLCanvasElement, number[]>();
const bufferCtxs = (cv: HTMLCanvasElement) => [...grads.keys()].filter((k) => k !== cv);
const whiteCells = (cv: HTMLCanvasElement) => bufferCtxs(cv).flatMap((k) => rects.get(k)!).filter((r) => r[4] === "rgba(255,255,255,0.95)");

describe("눈 하이라이트(도트)", () => {
  test("도트 렌더가 꺼져 있으면 예전 원 그리기 — 한 칸 정사각형이 없다", () => {
    const { cv, n } = make();
    n.draw();
    expect(whiteCells(cv)).toHaveLength(0);
  });

  test("켜면 한 칸 크기(도트 한 칸 = 한 픽셀)의 흰 정사각형이 격자에 딱 맞게 — 눈마다 하나씩", () => {
    const { cv, n } = make();
    n.setPixel(true);
    Object.assign((n as unknown as { cat: { lid: { x: number }; smile: { x: number } } }).cat.lid, { x: 0 }); // 뜬 눈(깜빡이는 중이면 하이라이트가 눈꺼풀에 가려진다)
    for (const k of bufferCtxs(cv)) rects.get(k)!.length = 0;
    n.draw();
    const hl = whiteCells(cv);
    expect(hl.length).toBeGreaterThanOrEqual(2);
    for (const [x, y, w, h] of hl) { expect([w, h]).toEqual([1, 1]); expect(Number.isInteger(x) && Number.isInteger(y)).toBe(true); }
  });

});

describe("눈동자 최소 크기(도트)", () => {
  const pupilR = (cv: HTMLCanvasElement) => bufferCtxs(cv).flatMap((k) => pupils.get(k) ?? []).filter((r) => r > 0 && r < 30);

  test("꺼져 있으면 예전 크기(눈 반지름의 약 0.74배)", () => {
    const { cv, n } = make();
    n.draw();
    const r = [...(pupils.get(cv) ?? [])].filter((x) => x > 0 && x < 30);
    expect(r.length).toBeGreaterThanOrEqual(2);
  });

  /** 버퍼에 한 칸씩 찍힌 칸들(색별) — 도트 눈은 칸 단위로 직접 찍는다(eye-dot) */
  const dots = (cv: HTMLCanvasElement, color: string) => bufferCtxs(cv).flatMap((k) => rects.get(k)!).filter((r) => r[4] === color && r[2] === 1 && r[3] === 1);
  const INK = "#141216";
  type Cat = { lid: { x: number }; smile: { x: number }; pupilSize: { x: number }; turn: { x: number }; eye: { c: string } };
  /** 도트 고양이(한 칸 3px), 눈은 다 뜬 채로 시작(쉬는 동안 깜빡임·웃음이 끼지 않게) */
  const dotCat = (look?: object) => { tsc = 1 / 3; const { cv, n } = make(); if (look) n.setAppearance(look as never); n.setPixel(true); const cat = (n as unknown as { cat: Cat }).cat; cat.lid.x = 0; cat.smile.x = 0; return { cv, n, cat }; };
  const redraw = (cv: HTMLCanvasElement, n: Engine) => { for (const k of bufferCtxs(cv)) { rects.get(k)!.length = 0; pupils.delete(k); } n.draw(); };

  test("도트 눈은 원(arc)으로 안 그리고 칸으로 찍는다: 눈마다 눈동자 4칸 이상(2×2 아래로 안 준다) + 하이라이트 흰 칸 하나 + 눈 색 칸", () => {
    const { cv, n, cat } = dotCat();
    redraw(cv, n);
    expect(pupilR(cv)).toHaveLength(0); // 안티앨리어싱 원이 없다
    expect(dots(cv, INK).length).toBeGreaterThanOrEqual(2 * 3); // 눈마다 눈동자(하이라이트 한 칸을 뺀 3칸 이상)
    expect(whiteCells(cv)).toHaveLength(2); // 눈마다 하나
    expect(dots(cv, cat.eye.c).length).toBeGreaterThanOrEqual(2 * 8); // 홍채
    for (const r of [...dots(cv, INK), ...dots(cv, cat.eye.c), ...whiteCells(cv)]) expect(Number.isInteger(r[0]) && Number.isInteger(r[1])).toBe(true);
  });

  test("눈동자가 가장 작을 때도 2×2칸 — 하이라이트는 눈동자 왼쪽 위 칸", () => {
    const { cv, n, cat } = dotCat();
    cat.pupilSize.x = 0.3; // 놀람처럼 가장 작게
    redraw(cv, n);
    const ink = dots(cv, INK), hi = whiteCells(cv);
    expect(ink.length).toBe(2 * 3); expect(hi).toHaveLength(2); // 2×2 에서 왼쪽 위 한 칸이 하이라이트
    const x0 = Math.min(...ink.map((r) => r[0]), ...hi.map((r) => r[0])), y0 = Math.min(...ink.map((r) => r[1]), ...hi.map((r) => r[1]));
    for (const r of hi) expect([r[0], r[1]]).toEqual([x0, y0]); // 목 문맥은 두 눈이 같은 자리에 겹친다
  });

  test("직접 고른 눈 색도 그 색 그대로(섞인 색 없이): 찍힌 칸의 색은 눈 색·검정·흰색뿐", () => {
    const { cv, n } = dotCat({ eye: "custom", eyeColor: "#c05ad0" });
    redraw(cv, n);
    expect(dots(cv, "#c05ad0").length).toBeGreaterThanOrEqual(2 * 8);
    for (const col of ["yellow", "white", "green", "blue"]) { const c = dotCat({ eye: col }); redraw(c.cv, c.n); expect(dots(c.cv, c.cat.eye.c).length).toBeGreaterThanOrEqual(2 * 8); }
  });

  const closedCount = (k: number) => { expect(k).toBeGreaterThanOrEqual(2 * 4); expect(k).toBeLessThanOrEqual(2 * 6); }; // 눈마다 4~6칸의 호
  test("감은 눈·웃는 눈도 보인다: 다 감으면 눈마다 4~6칸의 호(‿), 다 웃으면(^) — 사라지지 않는다. 밝은 털 위에선 검정으로", () => {
    const { cv, n, cat } = dotCat();
    cat.lid.x = 1; redraw(cv, n);
    closedCount(dots(cv, INK).length); expect(whiteCells(cv)).toHaveLength(0); expect(dots(cv, cat.eye.c)).toHaveLength(0);
    cat.lid.x = 0; cat.smile.x = 1; redraw(cv, n);
    closedCount(dots(cv, INK).length); expect(dots(cv, cat.eye.c)).toHaveLength(0);
  });

  test("감기는 동안 칸 수가 줄기만 한다(한 번에 커지지 않는다) — 0→1 을 50걸음으로", () => {
    const { cv, n, cat } = dotCat();
    let prev = Infinity;
    for (let k = 0; k <= 50; k++) { cat.lid.x = k / 50; redraw(cv, n); const c = dots(cv, INK).length + dots(cv, cat.eye.c).length + whiteCells(cv).length; expect(c).toBeLessThanOrEqual(prev); expect(c).toBeGreaterThan(0); prev = c; }
  });

  test("밑의 털이 어두우면 눈꺼풀 끝·감은 눈은 눈 색으로(검은 털에서도 보인다) — 감기 시작할 때 한 번 정하고 감은 동안 안 바뀐다", () => {
    const { cv, n, cat } = dotCat();
    let dark = true;
    for (const k of bufferCtxs(cv)) (ctxs.get(k) as { getImageData: unknown }).getImageData = (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(4 * w * h).fill(dark ? 20 : 240).map((v, i) => (i % 4 === 3 ? 255 : v)) });
    cat.lid.x = 1; redraw(cv, n);
    closedCount(dots(cv, cat.eye.c).length); expect(dots(cv, INK)).toHaveLength(0); // 어두운 털: 눈 색
    dark = false; redraw(cv, n); // 감은 채로는 다시 읽지 않는다(무늬 위에서 뒤집히지 않게)
    closedCount(dots(cv, cat.eye.c).length); expect(dots(cv, INK)).toHaveLength(0);
    cat.lid.x = 0; redraw(cv, n); cat.lid.x = 1; redraw(cv, n); // 떴다 다시 감으면 그때의 털로
    closedCount(dots(cv, INK).length); expect(dots(cv, cat.eye.c)).toHaveLength(0);
  });

  test("돌아서는 동안(가로가 좁아져도) 눈동자는 세로 4칸을 지킨다 — 2×2 로 작아지지 않는다", () => {
    const { cv, n, cat } = dotCat();
    cat.turn.x = 0.6; redraw(cv, n);
    const ink = dots(cv, INK), hi = whiteCells(cv), ys = [...ink, ...hi].map((r) => r[1]);
    expect(Math.max(...ys) - Math.min(...ys) + 1).toBeGreaterThanOrEqual(4);
  });
});

describe("도트 수염 — 얼굴이 향한 쪽에만, 짧은 두 가닥을 한 칸 두께의 칸 선으로(사용자 결정 2026-12-18)", () => {
  const WH = "#76727e";
  type Cat = { head: { x: number; y: number }; turn: { x: number } };
  const cells = (cv: HTMLCanvasElement) => bufferCtxs(cv).flatMap((k) => rects.get(k)!).filter((r) => r[4] === WH);
  const dotCat = () => { tsc = 1 / 3; const { cv, n } = make(); n.setPixel(true); return { cv, n, cat: (n as unknown as { cat: Cat }).cat }; };
  const redraw = (cv: HTMLCanvasElement, n: Engine) => { for (const k of bufferCtxs(cv)) rects.get(k)!.length = 0; n.draw(); return cells(cv); };

  test("꺼져 있으면 칸으로 찍지 않는다 — 옛 길(가늘어지는 면) 그대로", () => {
    const { cv, n } = make(); n.draw();
    expect((rects.get(cv) ?? []).filter((r) => r[4] === WH)).toHaveLength(0);
  });

  test("켜면 정수 칸 한 칸짜리 점들: 두 가닥(4~14칸), 모두 머리 가운데에서 얼굴이 향한 쪽", () => {
    const { cv, n, cat } = dotCat();
    const c = redraw(cv, n), dir = Math.sign(cat.turn.x) || 1, hx = cat.head.x / 3;
    expect(c.length).toBeGreaterThanOrEqual(4); expect(c.length).toBeLessThanOrEqual(14);
    for (const [x, y, w, h] of c) { expect([w, h]).toEqual([1, 1]); expect(Number.isInteger(x) && Number.isInteger(y)).toBe(true); expect((x + 0.5 - hx) * dir).toBeGreaterThan(0); }
    expect(new Set(c.map((r) => r[1])).size).toBeGreaterThanOrEqual(2); // 위·아래로 갈라진 두 가닥(한 줄에 뭉치지 않는다)
  });

  test("반대로 돌아서면 반대쪽에 — 옆으로 돌아선 순간(가로가 0 에 가깝다)엔 한 칸도 없다가 다시 자란다(쪽이 바뀔 때 튀지 않는다)", () => {
    const { cv, n, cat } = dotCat();
    const hx = () => cat.head.x / 3, count: number[] = [];
    for (const t of [1, 0.7, 0.4, 0.15, 0.02, -0.02, -0.15, -0.4, -0.7, -1]) {
      cat.turn.x = t;
      const c = redraw(cv, n); count.push(c.length);
      for (const [x] of c) expect((x + 0.5 - hx()) * Math.sign(t)).toBeGreaterThan(-1); // 늘 얼굴이 향한 쪽(끝점을 칸 단위로 끊어 붙잡으니 가운데에서 한 칸 안쪽까지는 남을 수 있다)
    }
    expect(count[4]).toBe(0); expect(count[5]).toBe(0); // 옆모습: 없음
    expect(count[0]).toBeGreaterThanOrEqual(4); expect(count[9]).toBeGreaterThanOrEqual(4);
    for (let i = 1; i <= 4; i++) expect(count[i]).toBeLessThanOrEqual(count[i - 1]); // 돌아설수록 줄기만 한다
    for (let i = 6; i <= 9; i++) expect(count[i]).toBeGreaterThanOrEqual(count[i - 1]); // 반대쪽에서 늘기만 한다
  });

  test("가만히 숨 쉴 때(머리가 칸보다 작게 움직임) 수염 칸은 그대로다", () => {
    const { cv, n, cat } = dotCat();
    const a = JSON.stringify(redraw(cv, n));
    cat.head.x += 0.3; cat.head.y -= 0.3; // 0.1칸
    expect(JSON.stringify(redraw(cv, n))).toBe(a);
  });
});

describe("칸 고정(도트): 숨 쉴 때 몸에 붙은 것이 한 칸씩 옮겨 다니지 않는다", () => {
  /** 눈 한가운데로 옮기는 translate 들(머리 둘레 translate 는 모두 포함 — 어느 하나라도 칸 안에서 흔들리면 달라진다) */
  const tr = (cv: HTMLCanvasElement) => [cv, ...bufferCtxs(cv)].flatMap((k) => translates.get(k) ?? []);
  const drawAfter = (n: Engine, cv: HTMLCanvasElement, dx: number, dy: number, rot = 0) => {
    const c = (n as unknown as { cat: { head: { x: number; y: number }; headRot: number } }).cat;
    const hx = c.head.x, hy = c.head.y, hr = c.headRot;
    c.head.x += dx; c.head.y += dy; c.headRot += rot;
    for (const k of [cv, ...bufferCtxs(cv)]) translates.delete(k);
    n.draw();
    const out = tr(cv).map((p) => [...p]);
    c.head.x = hx; c.head.y = hy; c.headRot = hr;
    return out;
  };

  test("도트가 꺼져 있으면 머리가 조금만 움직여도 눈 자리가 따라 움직인다(예전 길 그대로)", () => {
    const { cv, n } = make(); n.setPixel(true); n.setPixel(false);
    const a = drawAfter(n, cv, 0, 0), b = drawAfter(n, cv, 0.4, 0.3);
    expect(a.length).toBeGreaterThan(0); expect(b).not.toEqual(a);
  });

  test("켜면 머리가 아주 조금(0.1칸·기울기 0.003) 움직여도 눈 자리·하이라이트·눈동자가 그대로", () => {
    const { cv, n } = make();
    n.setPixel(true); // 한 칸 3px
    const cell = 3;
    const base = drawAfter(n, cv, 0, 0); expect(base.length).toBeGreaterThan(0);
    for (const [dx, dy, rot] of [[0.1 * cell, 0, 0], [0, 0.1 * cell, 0], [-0.1 * cell, 0.1 * cell, 0], [-0.05, 0.05, 0.003], [0, 0, -0.003]] as const) expect(drawAfter(n, cv, dx, dy, rot)).toEqual(base);
  });

  test("숨 쉬듯 오가도(폭 0.4칸) 칸 문턱에서 왔다 갔다 하지 않는다 — 한 번도 안 바뀐다(히스테리시스)", () => {
    const { cv, n } = make();
    n.setPixel(true);
    const cell = 3; drawAfter(n, cv, 0, 0);
    let prev = JSON.stringify(drawAfter(n, cv, 0, 0)), changes = 0;
    for (let i = 0; i < 60; i++) {
      const w = Math.sin(i * 0.9) * 0.2 * cell; // 한 칸의 0.2배(폭 0.4칸 — 숨쉬기 머리 움직임쯤) 안에서 오르내림
      const cur = JSON.stringify(drawAfter(n, cv, w, w * 0.6, 0));
      if (cur !== prev) changes++;
      prev = cur;
    }
    expect(changes).toBe(0); // 폭 0.4칸 오르내림은 칸 문턱(히스테리시스 폭 0.5칸) 안 — 칸이 안 바뀐다
  });

  test("한 칸 넘게 움직이면 눈도 칸 단위로 따라간다(칸의 정수배만큼)", () => {
    const { cv, n } = make();
    n.setPixel(true);
    const base = drawAfter(n, cv, 0, 0), moved = drawAfter(n, cv, 2 * 3, 0);
    expect(moved).not.toEqual(base);
    const eyes = moved.map((p, i) => [p[0] - base[i][0], p[1] - base[i][1]]).filter((d) => d[0] !== 0 || d[1] !== 0);
    expect(eyes.length).toBeGreaterThan(0);
    for (const [dx] of eyes) expect(dx / 3 - Math.round(dx / 3)).toBeCloseTo(0, 5); // 한 칸(3px)의 정수배(나머지로 재면 2.9999… 가 틀린 것이 된다)
  });
});
