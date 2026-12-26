// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { roomScene } from "./roomScene";

/**
 * 방·거실 사진 배경(사용자 2026-12-22): 엔진 캔버스 밑에 앱이 그린 층(벽·바닥 SVG, 창문·벽 선물·가구 캔버스)을 같은 자리로 한 캔버스에 옮긴다.
 * 엔진 캔버스와 그 위 층은 안 담는다. 못 그리면 null(엔진이 옅은 포인트 색)
 */
type Rec = { c: HTMLCanvasElement; calls: [string, ...unknown[]][] };
let recs: Rec[] = [];
let taint = false;
beforeEach(() => {
  recs = []; taint = false;
  const ctxs = new Map<HTMLCanvasElement, Rec>();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
    let rec = ctxs.get(this);
    if (!rec) { rec = { c: this, calls: [] }; ctxs.set(this, rec); recs.push(rec); }
    const r = rec;
    return new Proxy({} as Record<string, unknown>, {
      get: (t, k: string) => k in t ? t[k]
        : k === "getImageData" ? () => { if (taint) throw new DOMException("tainted", "SecurityError"); return { data: new Uint8ClampedArray(4) }; }
        : k === "createLinearGradient" ? (...a: unknown[]) => { r.calls.push([k, ...a]); return { addColorStop: (...s: unknown[]) => r.calls.push(["stop", ...s]) }; }
        : k === "getTransform" ? () => ({ a: 1 })
        : (...a: unknown[]) => { r.calls.push([k, ...a]); },
      set: (t, k: string, v) => { t[k] = v; if (k === "fillStyle" || k === "globalAlpha") r.calls.push([k, v]); return true; },
    }) as never;
  });
});
afterEach(() => { vi.restoreAllMocks(); document.body.innerHTML = ""; });

const at = (el: Element, x: number, y: number, w: number, h: number) => {
  el.getBoundingClientRect = () => ({ x, y, left: x, top: y, right: x + w, bottom: y + h, width: w, height: h, toJSON() {} });
  return el;
};
const sized = (c: HTMLCanvasElement) => { c.width = 10; c.height = 10; return c; };

/** 방: 벽 SVG(벽 면·바닥 그라데이션) → 창문 캔버스 → 엔진 캔버스 → 그 위 메모 캔버스. 방은 화면 (100, 50) 에 300×200 */
function scene() {
  document.body.innerHTML = `
    <div class="cat-room">
      <div class="neko-room"><svg width="300" height="200">
        <defs><linearGradient id="fl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color: rgb(10, 20, 30)"></stop><stop offset="1" style="stop-color: rgb(40, 50, 60)"></stop></linearGradient></defs>
        <rect x="0" y="0" width="300" height="160" style="fill: rgb(200, 190, 180)"></rect>
        <rect x="0" y="160" width="300" height="40" style="fill: url(#fl)"></rect>
        <ellipse cx="150" cy="190" rx="80" ry="5" style="fill: rgb(1, 2, 3); opacity: 0.5"></ellipse>
      </svg>
      <canvas class="win"></canvas></div>
      <div class="neko-slot"><div class="neko-slot__stage"><canvas class="engine"></canvas></div><canvas class="memo"></canvas></div>
    </div>`;
  const $ = (s: string) => document.querySelector(s)!;
  at($("svg"), 100, 50, 300, 200);
  at(sized($(".win") as HTMLCanvasElement), 140, 60, 50, 70);
  const engine = at(sized($(".engine") as HTMLCanvasElement), 100, 50, 300, 200) as HTMLCanvasElement;
  at(sized($(".memo") as HTMLCanvasElement), 100, 50, 300, 200);
  return engine;
}

describe("roomScene", () => {
  it("엔진 캔버스 밑 층만 그린 순서대로, 무대 좌표에서 사진 자리만큼 옮겨 담는다 — 엔진·그 위(메모)는 안 담는다", () => {
    const engine = scene();
    const out = roomScene(engine, { x: 20, y: 10, w: 180, h: 144 });
    expect(out).not.toBeNull();
    const calls = recs.find((r) => r.c === out)!.calls;
    expect(calls[0]).toEqual(["setTransform", 1, 0, 0, 1, -20, -10]); // 무대 → 사진 자리
    const draws = calls.filter(([k]) => k === "drawImage");
    expect(draws).toHaveLength(1);
    expect((draws[0][1] as Element).className).toBe("win");
    expect(draws[0].slice(2)).toEqual([40, 10, 50, 70]); // 창문: 화면 (140, 60) - 무대 (100, 50)
    // 벽 면 → 바닥(그라데이션) → 러그(반투명) → 창문 차례
    const fills = calls.map(([k, v], i) => [k, v, i] as const).filter(([k]) => k === "fillStyle" || k === "drawImage");
    const iWall = calls.findIndex(([k, v]) => k === "fillStyle" && v === "rgb(200, 190, 180)");
    const iGrad = calls.findIndex(([k]) => k === "createLinearGradient");
    const iRug = calls.findIndex(([k, v]) => k === "fillStyle" && v === "rgb(1, 2, 3)");
    const iWin = calls.indexOf(draws[0]);
    expect(fills.length).toBeGreaterThan(0);
    expect(iWall).toBeGreaterThan(-1);
    expect(iWall).toBeLessThan(iGrad);
    expect(iGrad).toBeLessThan(iRug);
    expect(iRug).toBeLessThan(iWin);
    expect(calls.find(([k]) => k === "createLinearGradient")!.slice(1)).toEqual([0, 160, 0, 200]); // 바닥 상자 위 → 아래
    expect(calls.filter(([k]) => k === "stop")).toHaveLength(2);
    expect(calls.some(([k, v]) => k === "globalAlpha" && v === 0.5)).toBe(true);
  });

  it("사진 자리 밖 층은 건너뛰고, 숨긴 층(display:none·크기 0)도 안 담는다", () => {
    const engine = scene();
    const out = roomScene(engine, { x: 200, y: 100, w: 80, h: 80 })!; // 창문(무대 40~90, 10~80) 밖
    expect(recs.find((r) => r.c === out)!.calls.some(([k]) => k === "drawImage")).toBe(false);
    (document.querySelector(".win") as HTMLElement).style.display = "none";
    const out2 = roomScene(engine, { x: 20, y: 10, w: 180, h: 144 })!;
    expect(recs.find((r) => r.c === out2)!.calls.some(([k]) => k === "drawImage")).toBe(false);
  });

  it("폰: 서랍이 닫혀 방이 통째로 숨어 있어도 벽·창문을 담는다(물려받은 hidden 은 안 본다)", () => {
    const engine = scene(); (document.querySelector(".cat-room") as HTMLElement).style.visibility = "hidden"; const out = roomScene(engine, { x: 20, y: 10, w: 180, h: 144 }), calls = recs.find((r) => r.c === out)!.calls;
    expect(calls.some(([k, v]) => k === "fillStyle" && v === "rgb(200, 190, 180)")).toBe(true); expect(calls.filter(([k]) => k === "drawImage")).toHaveLength(1);
  });

  it("못 그리면 null — 방·거실 밖 캔버스, 크기 없는 자리, 오염된 결과(다른 곳 그림이 섞임)", () => {
    const loose = at(sized(document.createElement("canvas")), 0, 0, 10, 10) as HTMLCanvasElement;
    document.body.appendChild(loose);
    expect(roomScene(loose, { x: 0, y: 0, w: 10, h: 10 })).toBeNull();
    const engine = scene();
    expect(roomScene(engine, { x: 0, y: 0, w: 0, h: 10 })).toBeNull();
    taint = true;
    expect(roomScene(engine, { x: 20, y: 10, w: 180, h: 144 })).toBeNull();
  });

  it("거실(.neko-slot)도 같은 길: 벽 SVG 없이 캔버스 층만 있어도 담는다", () => {
    document.body.innerHTML = `<div class="neko-slot neko-slot--dock"><canvas class="furn"></canvas><div><canvas class="engine"></canvas></div></div>`;
    at(sized(document.querySelector(".furn") as HTMLCanvasElement), 0, 0, 600, 170);
    const engine = at(sized(document.querySelector(".engine") as HTMLCanvasElement), 0, 0, 600, 170) as HTMLCanvasElement;
    const out = roomScene(engine, { x: 100, y: 20, w: 180, h: 144 })!;
    const d = recs.find((r) => r.c === out)!.calls.filter(([k]) => k === "drawImage");
    expect(d).toHaveLength(1);
    expect((d[0][1] as Element).className).toBe("furn");
  });
});
