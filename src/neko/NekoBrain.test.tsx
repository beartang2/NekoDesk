// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, fireEvent, cleanup } from "@testing-library/react";
import { BRAIN_VIEW, NekoBrain, brainLayout, inBrain, pieceAt, regionColor } from "./NekoBrain";

afterEach(cleanup);
const cat = { coat: "black", color: "#000000", eye: "yellow", ear: "pointy" } as const;

describe("머릿속 그림(NekoBrain)", () => {
  it("뇌 안을 비중대로 나눈다: 조각 넓이 몫이 비중과 2% 안, 합 1, 받은 순서 그대로. 같은 비중이면 늘 같은 그림", () => {
    for (const ws of [[1], [0.7, 0.3], [0.34, 0.22, 0.16, 0.12, 0.09, 0.07], [0.25, 0.2, 0.15, 0.12, 0.1, 0.08, 0.06, 0.04], [0.07, 0.5, 0.43]]) {
      const ps = brainLayout(ws);
      expect(ps.every(Boolean)).toBe(true);
      ps.forEach((p, i) => expect(Math.abs(p!.share - ws[i])).toBeLessThan(0.02));
      expect(ps.reduce((a, p) => a + p!.share, 0)).toBeCloseTo(1, 6);
      expect(ps.every((p) => inBrain(p!.cx, p!.cy) || p!.share < 0.2)).toBe(true); // 가운데가 뇌 안(가는 조각은 굽은 가장자리에서 벗어날 수 있다)
      expect(brainLayout(ws)).toEqual(ps);
    }
  });
  it("비중 0·빈 목록은 조각이 없다", () => {
    expect(brainLayout([])).toEqual([]);
    expect(brainLayout([0, 1])[0]).toBeNull();
    expect(brainLayout([0, 1])[1]!.share).toBeCloseTo(1, 6);
  });
  it("같은 id 는 늘 같은 색(#rrggbb — 캔버스에도 그대로 칠한다), 다른 id 는 (대개) 다른 색, '그 밖'은 회색", () => {
    expect(regionColor({ id: "space" })).toBe(regionColor({ id: "space", kind: "grouped" }));
    expect(regionColor({ id: "space" })).toMatch(/^#[0-9a-f]{6}$/);
    expect(regionColor({ id: "space" })).not.toBe(regionColor({ id: "sea" }));
    expect(regionColor({ id: "x", kind: "other" })).toBe(regionColor({ id: "y", kind: "other" }));
  });
  it("누른 점의 조각: 조각 가운데는 그 조각, 뇌 밖(귀·코·바탕)은 없음. 뇌 안의 점은 모두 어느 한 조각", () => {
    const ps = brainLayout([0.5, 0.3, 0.2]);
    ps.forEach((p, i) => expect(pieceAt(ps, p!.cx, p!.cy)).toBe(i));
    expect(pieceAt(ps, 112, 20)).toBe(-1); // 귀
    expect(pieceAt(ps, 235, 150)).toBe(-1); // 코
    for (let x = 50; x <= 185; x += 7) for (let y = 76; y <= 170; y += 7) expect(pieceAt(ps, x, y) >= 0).toBe(inBrain(x, y));
  });
  it("캔버스 그림: 조각을 누르면 그 id, 고른 것을 다시 누르면 null, 뇌 밖을 누르면 아무 일도 없다. 폭에 맞춰 줄어든다", () => {
    const onPick = vi.fn();
    const regions = [{ id: "a", name: "우주", weight: 0.6 }, { id: "b", name: "바다", weight: 0.4 }];
    const { container, rerender } = render(<NekoBrain regions={regions} picked={null} onPick={onPick} appearance={cat} />);
    const cv = container.querySelector("canvas.neko-brain") as HTMLCanvasElement;
    expect(cv.getAttribute("aria-label")).toBe("머릿속");
    // 화면에선 반 크기(150×125)로 그려졌다고 치고 누른다
    cv.getBoundingClientRect = () => ({ left: 10, top: 20, width: BRAIN_VIEW.w / 2, height: BRAIN_VIEW.h / 2 }) as DOMRect;
    const [pa, pb] = brainLayout([0.6, 0.4]);
    const at = (p: { cx: number; cy: number }) => ({ clientX: 10 + p.cx / 2, clientY: 20 + p.cy / 2 });
    fireEvent.click(cv, at(pa!));
    expect(onPick).toHaveBeenLastCalledWith("a");
    rerender(<NekoBrain regions={regions} picked="a" onPick={onPick} appearance={cat} />);
    fireEvent.click(cv, at(pa!));
    expect(onPick).toHaveBeenLastCalledWith(null);
    fireEvent.click(cv, at(pb!));
    expect(onPick).toHaveBeenLastCalledWith("b");
    onPick.mockClear();
    fireEvent.click(cv, { clientX: 10 + 235 / 2, clientY: 20 + 150 / 2 }); // 코
    expect(onPick).not.toHaveBeenCalled();
  });
});
