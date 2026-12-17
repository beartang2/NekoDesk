// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SNOW_R, snowBalls, snowLayer, stackYs, type SnowView } from "./snowman";

/** 마당에 남는 눈사람 그림·클릭(사용자 2026-12-17): 눈덩이 자리는 엔진이 쌓는 식과 같고, 누르면 부서진다 */
const V: SnowView = { id: "a", u: 0.5, levels: 3, m: 1, W: 1000, H: 600, floorY: 560, scale: 1, accent: "#6a4fd3", dark: false };
const g = { W: 1000, floorY: 560, S: 1 };
let raf: ReturnType<typeof vi.fn>;
beforeEach(() => {
  raf = vi.fn(() => 1);
  vi.stubGlobal("requestAnimationFrame", raf);
  vi.stubGlobal("cancelAnimationFrame", () => {});
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (t, k: string) => (k in t ? t[k] : /Gradient$/.test(k) ? () => ({ addColorStop() {} }) : () => {}),
    set: (t, k: string, v) => { t[k] = v; return true; },
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("눈덩이 자리", () => {
  it("다 쌓은 모습(m=1)은 엔진과 같다: 반지름 24·18·13(S 배), 아래 눈덩이는 바닥에 닿고 위는 0.8 겹쳐 올라앉는다", () => {
    const b = snowBalls({ u: 0.5, levels: 3, m: 1 }, g);
    expect(b.map((o) => o.r)).toEqual(SNOW_R);
    expect(b[0].y).toBe(560 - 24);
    expect(b[1].y).toBeCloseTo(b[0].y - (24 + 18) * 0.8);
    expect(b[2].y).toBeCloseTo(b[1].y - (18 + 13) * 0.8);
    expect(new Set(b.map((o) => o.x))).toEqual(new Set([500]));
    expect(stackYs([10, 5], 100)).toEqual([90, 90 - 12]);
    expect(snowBalls({ u: 0.5, levels: 2, m: 1 }, { ...g, S: 2 }).map((o) => o.r)).toEqual([48, 36]);
  });

  it("녹을수록 작아지고 바닥에 붙어 있다", () => {
    const full = snowBalls({ u: 0.5, levels: 3, m: 1 }, g), half = snowBalls({ u: 0.5, levels: 3, m: 0.5 }, g), low = snowBalls({ u: 0.5, levels: 3, m: 0.05 }, g);
    expect(half[0].r).toBeLessThan(full[0].r);
    expect(low[0].r).toBeLessThan(half[0].r);
    for (const b of [full, half, low]) expect(b[0].y + b[0].r).toBeCloseTo(560); // 바닥에 닿아 있다
    expect(half[2].y).toBeGreaterThan(full[2].y); // 키도 낮아진다
  });
});

describe("선물 창의 눈사람 층", () => {
  const make = (o?: { still?: () => boolean }) => {
    const onChange = vi.fn();
    return { onChange, layer: snowLayer(document.createElement("canvas"), { onChange, ...o }) };
  };

  it("눈덩이마다 칸을 준다 — 그 밖은 클릭이 뒤로 지나간다. 칸 모서리라도 눈 밖이면 안 받는다", () => {
    const { layer } = make();
    expect(layer.boxes()).toEqual([]);
    layer.set(V);
    const b = layer.boxes();
    expect(b).toHaveLength(3);
    expect(b[0]).toEqual([500 - 24, 560 - 48, 48, 48]);
    expect(layer.hit(100, 100)).toBeNull();
    expect(layer.hit(500 - 24 + 1, 560 - 48 + 1)).toBeNull(); // 아래 눈덩이 칸의 왼쪽 위 모서리 — 둥근 눈 밖
    expect(layer.boxes()).toHaveLength(3);
    expect(raf).not.toHaveBeenCalled();
  });

  it("누르면 부서진다: 칸이 없어지고(Rust 에 다시 알린다) 조각이 떨어진다. 메인 창이 치우기 전에 다시 온 같은 눈사람은 안 그린다", () => {
    const { layer, onChange } = make();
    layer.set(V);
    onChange.mockClear();
    expect(layer.hit(500, 536)).toBe("a");
    expect(layer.boxes()).toEqual([]);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(raf).toHaveBeenCalledTimes(1); // 부서지는 조각
    layer.set(V); // 아직 안 치운 같은 눈사람
    expect(layer.boxes()).toEqual([]);
    expect(layer.hit(500, 536)).toBeNull();
    layer.set({ ...V, id: "b" }); // 새 눈사람은 그린다
    expect(layer.boxes()).toHaveLength(3);
  });

  it("보이던 눈사람이 없어지면(다 녹음·바뀜) 부서지고, 처음 보는 것·계속 서 있는 것은 안 부서진다", () => {
    const { layer } = make();
    layer.set(V);
    layer.set({ ...V, m: 0.8 }); // 녹는 중
    expect(raf).not.toHaveBeenCalled();
    layer.set(null);
    expect(raf).toHaveBeenCalledTimes(1);
    expect(layer.boxes()).toEqual([]);
    layer.set(null);
    expect(raf).toHaveBeenCalledTimes(1);
  });

  it("움직임 줄이기면 조각 없이 바로 사라진다", () => {
    const { layer } = make({ still: () => true });
    layer.set(V);
    expect(layer.hit(500, 536)).toBe("a");
    expect(raf).not.toHaveBeenCalled();
  });
});
