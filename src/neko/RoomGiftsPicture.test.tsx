// @vitest-environment jsdom

import { describe, it, expect, vi, afterEach, beforeAll } from "vitest";
import { render, cleanup } from "@testing-library/react";

/**
 * 도트 렌더일 때 빈 방(RoomGifts)의 벽 선물 층: 틀·몸체만 도트로 바꾸고 액자 안의 그림은 도트로 안 바꾼다(사용자 지시 2026-12-18).
 * 벽 층 캔버스는 기기 해상도(blit)이고, 그림은 그 밑에 기기 해상도로 얹힌다. 나머지 선물 층은 예전 그대로(칸 수 캔버스)
 */
const h = vi.hoisted(() => ({
  sinks: [] as unknown[], // setImageSink 에 들어온 값(함수 또는 null) — 순서대로
  wallDraws: [] as string[], // drawDecor 가 불린 층
  gifts: [{ id: "g", title: "", body: "", at: "", size: "medium", shape: { v: 1, parts: [{ t: "rrect", x: 0, y: -8, w: 14, h: 14, rad: 1, rot: 0, c: "brown" }] }, placed: { at: "sidebar", surface: "wall", u: 0.5 } }],
}));
vi.mock("./gifts", () => ({
  useNekoGifts: Object.assign((sel: (s: unknown) => unknown) => sel({ gifts: h.gifts }), { getState: () => ({ place: vi.fn() }) }),
  decorItems: (gs: typeof h.gifts, at: string) => gs.filter((g) => g.placed.at === at).map((g) => ({ ...g.placed, id: g.id, shape: g.shape, size: g.size, at })),
}));
vi.mock("./WeatherWindow", () => ({ WeatherWindow: () => null }));
vi.mock("./engine/gift-shape", async (orig) => ({ ...(await orig<object>()), setImageSink: (fn: unknown) => { h.sinks.push(fn); } }));
vi.mock("./engine/decor-draw", async (orig) => ({
  ...(await orig<object>()),
  drawDecor: (_c: unknown, _i: unknown, o: { only?: string }) => {
    h.wallDraws.push(o.only ?? "");
    if (o.only === "wall") (h.sinks[h.sinks.length - 1] as ((...a: unknown[]) => void) | null)?.({ a: 1, b: 0, c: 0, d: 1, e: 10, f: 8 }, PIC, 0, 0, 20, 12); // 벽 층이 그림 하나를 그렸다
  },
}));
const PIC = { width: 40, height: 24 } as unknown as CanvasImageSource;

import { RoomGifts } from "./NekoRoom";
import { useDevTools } from "./devTools";

const draws = new Map<HTMLCanvasElement, ReturnType<typeof vi.fn>>();
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 280 });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => 200 });
  globalThis.ResizeObserver = class { cb: () => void; constructor(cb: () => void) { this.cb = cb; } observe() { this.cb(); } disconnect() {} } as unknown as typeof ResizeObserver;
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
    let dr = draws.get(this);
    if (!dr) { dr = vi.fn(); draws.set(this, dr); }
    return new Proxy({ drawImage: dr, getImageData: (_x: number, _y: number, w: number, hh: number) => ({ data: new Uint8ClampedArray(4 * w * hh).fill(255) }), getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) } as Record<string, unknown>, {
      get: (t, k: string) => (k in t ? t[k] : /Gradient$/.test(k) ? () => ({ addColorStop() {} }) : () => {}), set: () => true,
    }) as never;
  });
});
afterEach(() => { cleanup(); h.sinks.length = 0; h.wallDraws.length = 0; draws.clear(); useDevTools.setState({ pixel: null }); });

describe("RoomGifts 도트 렌더의 벽 선물 층", () => {
  it("켜면 벽 층 캔버스는 기기 해상도이고, 그림은 그 밑에 한 번 얹히며(도트 그림이 그 위), 나머지 층엔 그림 받는 곳이 안 걸린다", () => {
    useDevTools.setState({ pixel: { dot: 1 } });
    const { container } = render(<RoomGifts isDark={false} />);
    const [wall, rest] = [...container.querySelectorAll("canvas")] as HTMLCanvasElement[];
    expect([wall.width, wall.height]).toEqual([280, 200]); // 기기 해상도(jsdom DPR 1)
    expect(wall.style.imageRendering).toBe(""); // CSS 로 키우지 않는다
    expect(rest.style.imageRendering).toBe("pixelated"); // 나머지는 칸 수 캔버스를 키운다(예전 그대로)
    expect(h.wallDraws).toContain("wall"); expect(h.wallDraws).toContain("rest");
    // 그림 받는 곳: 벽 층에서만 걸리고 곧 풀린다(함수 → null)
    expect(typeof h.sinks[0]).toBe("function"); expect(h.sinks[1]).toBeNull();
    // 벽 캔버스에 그림이 한 번, 그 뒤에 도트 그림(low)이 얹힌다
    const calls = draws.get(wall)!.mock.calls;
    expect(calls.length).toBe(2); expect(calls[0][0]).toBe(PIC); expect(calls[1][0]).not.toBe(PIC);
    expect(draws.get(rest)?.mock.calls.every((c) => c[0] !== PIC) ?? true).toBe(true);
  });

  it("꺼져 있으면 예전 길: 그림 받는 곳이 안 걸리고 벽 캔버스에 도트 그림 얹기가 없다", () => {
    const { container } = render(<RoomGifts isDark={false} />);
    expect(h.sinks).toHaveLength(0);
    const wall = container.querySelector("canvas") as HTMLCanvasElement;
    expect(draws.get(wall)?.mock.calls.length ?? 0).toBe(0);
  });
});
