// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, fireEvent, cleanup, act } from "@testing-library/react";

// 실루엣은 엔진이 그린다(jsdom 엔 캔버스가 없다) — 정해 둔 모양으로
const shape = { url: "data:image/png;base64,", w: 400, h: 300, head: { x: 300, y: 90, r: 50 } };
vi.mock("./NekoPortrait", () => ({ nekoShape: async () => shape }));

import { BRAIN_VIEW, NekoBrain, brainBubbles, brainFrame, bubbleAt, bubbleLayout, regionColor, silhouetteColor } from "./NekoBrain";
import { DEFAULT_APPEARANCE } from "./nekoStore";

afterEach(cleanup);
const lum = (hex: string) => [1, 3, 5].reduce((a, i, n) => a + parseInt(hex.slice(i, i + 2), 16) * [0.299, 0.587, 0.114][n], 0);

describe("머릿속 그림(NekoBrain)", () => {
  it("동그라미 다발: 넓이가 비중을 따르고, 반지름 1 인 원 안에 들고, 이웃과 살짝만 겹치고, 한 덩어리다. 같은 비중이면 늘 같은 그림", () => {
    for (const ws of [[1], [0.7, 0.3], [0.34, 0.22, 0.16, 0.12, 0.09, 0.07], [0.25, 0.2, 0.15, 0.12, 0.1, 0.08, 0.06, 0.04], [0.07, 0.5, 0.43]]) {
      const bs = bubbleLayout(ws) as { x: number; y: number; r: number }[];
      expect(bs.every(Boolean)).toBe(true);
      const area = bs.reduce((a, b) => a + b.r * b.r, 0);
      bs.forEach((b, i) => {
        expect((b.r * b.r) / area).toBeCloseTo(ws[i], 6);
        expect(Math.hypot(b.x, b.y) + b.r).toBeLessThanOrEqual(1 + 1e-6);
        // 누구와도 깊이 겹치지 않고(가운데 사이 ≥ 반지름 합의 0.86), 적어도 하나와는 닿아 있다
        const gaps = bs.filter((_, j) => j !== i).map((o) => Math.hypot(o.x - b.x, o.y - b.y) / (o.r + b.r));
        expect(gaps.every((g) => g >= 0.86 - 1e-6)).toBe(true);
        if (bs.length > 1) expect(Math.min(...gaps)).toBeLessThan(1);
      });
      expect(bubbleLayout(ws)).toEqual(bs);
    }
    expect(bubbleLayout([1])[0]).toEqual({ x: 0, y: 0, r: 1 }); // 하나뿐이면 가운데 큰 동그라미 하나
  });
  it("비중 0·빈 목록은 동그라미가 없다", () => {
    expect(bubbleLayout([])).toEqual([]);
    expect(bubbleLayout([0, 1])).toEqual([null, { x: 0, y: 0, r: 1 }]);
  });
  it("실루엣을 그림 안에 맞추고, 다발은 그 머리 원 밖으로 나가지 않는다(몸집·귀가 달라도). 실루엣이 없으면 그림 가운데", () => {
    for (const s of [shape, { w: 200, h: 420, head: { x: 150, y: 60, r: 22 } }]) {
      const f = brainFrame(s);
      expect(f.ox).toBeGreaterThanOrEqual(0); expect(f.oy).toBeGreaterThanOrEqual(0);
      expect(f.ox + s.w * f.k).toBeLessThanOrEqual(BRAIN_VIEW.w + 1e-6); expect(f.oy + s.h * f.k).toBeLessThanOrEqual(BRAIN_VIEW.h + 1e-6);
      expect(f.head.r).toBeCloseTo(s.head.r * f.k, 6);
      for (const b of brainBubbles([0.4, 0.3, 0.2, 0.1], f.head)) expect(Math.hypot(b!.x - f.head.x, b!.y - f.head.y) + b!.r).toBeLessThan(f.head.r);
    }
    expect(brainFrame(null).head).toMatchObject({ x: BRAIN_VIEW.w / 2, y: BRAIN_VIEW.h / 2 });
  });
  it("같은 id 는 늘 같은 색(#rrggbb — 캔버스에도 그대로 칠한다), 다른 id 는 (대개) 다른 색, '그 밖'은 회색", () => {
    expect(regionColor({ id: "space" })).toBe(regionColor({ id: "space", kind: "grouped" }));
    expect(regionColor({ id: "space" })).toMatch(/^#[0-9a-f]{6}$/);
    expect(regionColor({ id: "space" })).not.toBe(regionColor({ id: "sea" }));
    expect(regionColor({ id: "x", kind: "other" })).toBe(regionColor({ id: "y", kind: "other" }));
  });
  it("실루엣 색: 털색 계열이되 바탕과 구분된다 — 흰 털은 밝은 바탕에서 어둡게, 검은 털은 어두운 바탕에서 밝게, 중간 털은 그대로", () => {
    expect(lum(silhouetteColor("#f2efe9", false))).toBeLessThan(200);
    expect(lum(silhouetteColor("#161418", true))).toBeGreaterThan(70);
    expect(lum(silhouetteColor("#161418", false))).toBeLessThan(60);
    expect(silhouetteColor("#8f8b98", false)).toBe(silhouetteColor("#8f8b98", true));
    expect(Math.abs(lum(silhouetteColor("#8f8b98", false)) - lum("#8f8b98"))).toBeLessThan(3);
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(silhouetteColor("#e2984a", false).slice(i, i + 2), 16));
    expect(r > g && g > b).toBe(true); // 치즈 털은 여전히 주황 쪽
    expect(silhouetteColor("blue", false)).toMatch(/^#[0-9a-f]{6}$/); // 색 글자가 아니어도 그린다
  });
  it("누른 점의 동그라미: 가운데는 그 동그라미, 다발 밖은 없음", () => {
    const bs = brainBubbles([0.5, 0.3, 0.2, 0.01], { x: 100, y: 100, r: 50 });
    bs.forEach((b, i) => expect(bubbleAt(bs, b!.x, b!.y)).toBe(i)); // 아주 작은 것도(큰 것 위에 그린다)
    expect(bubbleAt(bs, 100, 20)).toBe(-1);
    expect(bubbleAt([null], 0, 0)).toBe(-1);
  });
  it("캔버스 그림: 동그라미를 누르면 그 id, 고른 것을 다시 누르면 null, 머리 밖(몸·바탕)을 누르면 아무 일도 없다. 폭에 맞춰 줄어든다", async () => {
    const onPick = vi.fn();
    const regions = [{ id: "a", name: "우주", weight: 0.6 }, { id: "b", name: "바다", weight: 0.4 }];
    const { container, rerender } = render(<NekoBrain regions={regions} picked={null} onPick={onPick} appearance={DEFAULT_APPEARANCE} />);
    await act(async () => {}); // 실루엣을 받았다
    const cv = container.querySelector("canvas.neko-brain") as HTMLCanvasElement;
    expect(cv.getAttribute("aria-label")).toBe("머릿속");
    // 화면에선 반 크기(150×125)로 그려졌다고 치고 누른다
    cv.getBoundingClientRect = () => ({ left: 10, top: 20, width: BRAIN_VIEW.w / 2, height: BRAIN_VIEW.h / 2 }) as DOMRect;
    const f = brainFrame(shape), [pa, pb] = brainBubbles([0.6, 0.4], f.head);
    const at = (p: { x: number; y: number }) => ({ clientX: 10 + p.x / 2, clientY: 20 + p.y / 2 });
    fireEvent.click(cv, at(pa!));
    expect(onPick).toHaveBeenLastCalledWith("a");
    rerender(<NekoBrain regions={regions} picked="a" onPick={onPick} appearance={DEFAULT_APPEARANCE} />);
    fireEvent.click(cv, at(pa!));
    expect(onPick).toHaveBeenLastCalledWith(null);
    fireEvent.click(cv, at(pb!));
    expect(onPick).toHaveBeenLastCalledWith("b");
    onPick.mockClear();
    fireEvent.click(cv, at({ x: f.ox + 100 * f.k, y: f.oy + 200 * f.k })); // 몸
    fireEvent.click(cv, at({ x: 2, y: 2 })); // 바탕
    expect(onPick).not.toHaveBeenCalled();
  });
});
