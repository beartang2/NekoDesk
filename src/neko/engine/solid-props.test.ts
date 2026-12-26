// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createNeko, type NekoActivity, type NekoController, type SolidProp } from "./neko-engine";

/** 복셀 방에 입체로 세울 소품(사용자 2026-12-26): 엔진이 활동마다 무엇이 어디에 있는지 적어 준다. 그림으로 읽어야 하는 겹만 flat 으로 남는다 */
type Engine = NekoController & { step(n: number): void }; let now = 0, drawn = 0;
beforeEach(() => {
  now = 1000; drawn = 0; vi.spyOn(performance, "now").mockImplementation(() => now); vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} })); vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("requestAnimationFrame", () => 1); vi.stubGlobal("Path2D", class { constructor() { return new Proxy(this, { get: () => () => {} }); } });
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (t, k: string) => k in t ? t[k] : /ImageData$/.test(k) ? (...n: number[]) => ({ data: new Uint8ClampedArray(4 * n.slice(-2).reduce((a, b) => a * Math.max(1, b), 1)).fill(255) }) : /Gradient$/.test(k) ? () => ({ addColorStop() {} })
      : k === "measureText" ? () => ({ width: 10 }) : k === "createPattern" ? () => ({ setTransform() {} }) : k === "canvas" ? { width: 100, height: 100 } : k === "fill" ? () => { drawn++; } : () => {}, set: (t, k: string, v) => { t[k] = v; return true; },
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function room(): Engine { const box = document.createElement("div"), cv = box.appendChild(document.createElement("canvas")); for (const e of [box, cv]) { Object.defineProperty(e, "clientWidth", { value: 900 }); Object.defineProperty(e, "clientHeight", { value: 300 }); e.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: 900, bottom: 300, width: 900, height: 300 }) as DOMRect; } const n = createNeko(cv, { transparent: true }) as Engine; n.setWander(false); n.setChase(false); n.step(240); return n; }
const after = (n: Engine, act: string, steps: number) => { n.act(act as NekoActivity); n.step(steps); return n.solidProps(); }, one = <K extends SolidProp["kind"]>(items: SolidProp[], kind: K) => items.filter((i): i is Extract<SolidProp, { kind: K }> => i.kind === kind);

test.each([["typing", "laptop"], ["reading", "news"], ["calendar", "calendar"], ["draw", "easel"], ["snack", "bowl"], ["knead", "blanket"], ["box", "box"], ["yarn", "yarn"], ["butterfly", "butterfly"], ["vacuum", "vacuum"]] as const)("%s 는 %s 를 하나만 적는다", (act, kind) => {
  const n = room(), { items } = after(n, act, 200), got = one(items, kind); expect(got).toHaveLength(1); expect(got[0].k).toBeGreaterThan(0.8); expect(Number.isFinite(got[0].x)).toBe(true); n.destroy();
});
test("같은 소품은 매번 같은 id 다: 놓은 자리와 구르던 방향을 잇는다", () => { const n = room(), a = one(after(n, "typing", 150).items, "laptop")[0].id; n.step(60); expect(one(n.solidProps().items, "laptop")[0].id).toBe(a); n.destroy(); });
test("활동이 끝나면 소품은 작아지며 들어가고, 다 들어가면 아무것도 안 적는다", () => { const n = room(); after(n, "snack", 200); n.act(null as never); n.step(24); const left = one(n.solidProps().items, "bowl"); expect(left).toHaveLength(1); expect(left[0].k).toBeLessThan(0.95); n.step(400); expect(n.solidProps().items).toHaveLength(0); n.destroy(); });
test("입체 본이 있는 소품은 그림으로 안 그려서 두 번 나오지 않는다", () => { const n = room(); after(n, "calendar", 200); const { flat } = n.solidProps(); expect(flat.back).toBe(false); drawn = 0; n.paintProps(document.createElement("canvas").getContext("2d")!, "back", 1); expect(drawn).toBe(0); n.destroy(); });
