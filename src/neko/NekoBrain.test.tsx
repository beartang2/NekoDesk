// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, fireEvent, cleanup } from "@testing-library/react";
import { NekoBrain, brainLayout, inBrain, regionColor } from "./NekoBrain";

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
  it("같은 id 는 늘 같은 색, 다른 id 는 (대개) 다른 색, '그 밖'은 회색", () => {
    expect(regionColor({ id: "space" })).toBe(regionColor({ id: "space", kind: "grouped" }));
    expect(regionColor({ id: "space" })).not.toBe(regionColor({ id: "sea" }));
    expect(regionColor({ id: "x", kind: "other" })).toBe(regionColor({ id: "y", kind: "other" }));
  });
  it("조각은 버튼이다: 누르면 그 id, 고른 것을 다시 누르면 null. 키보드(Enter)도. 고르면 나머지는 흐리게", () => {
    const onPick = vi.fn();
    const regions = [{ id: "a", name: "우주", weight: 0.6 }, { id: "b", name: "바다", weight: 0.4 }];
    const { container, rerender } = render(<NekoBrain regions={regions} picked={null} onPick={onPick} appearance={cat} />);
    const piece = (name: string) => container.querySelector(`polygon[aria-label="${name}"]`)!;
    fireEvent.click(piece("우주"));
    expect(onPick).toHaveBeenLastCalledWith("a");
    rerender(<NekoBrain regions={regions} picked="a" onPick={onPick} appearance={cat} />);
    expect(piece("우주").getAttribute("aria-pressed")).toBe("true");
    expect(piece("바다").classList.contains("neko-brain__piece--dim")).toBe(true);
    fireEvent.click(piece("우주"));
    expect(onPick).toHaveBeenLastCalledWith(null);
    fireEvent.keyDown(piece("바다"), { key: "Enter" });
    expect(onPick).toHaveBeenLastCalledWith("b");
    // 큰 조각엔 이름을 그림 안에 쓴다
    expect([...container.querySelectorAll("text")].map((t) => t.textContent)).toEqual(["우주", "바다"]);
  });
  it("털색·눈 색·귀 모양을 옆모습에 쓴다. 직접 고른 색도", () => {
    const { container } = render(<NekoBrain regions={[]} picked={null} onPick={() => {}} appearance={{ coat: "custom", color: "#336699", eye: "blue", ear: "fold" }} />);
    expect(container.querySelector(".neko-brain__head")!.getAttribute("fill")).toBe("#336699");
    expect(container.querySelector(".neko-brain__head")!.getAttribute("d")).toContain("L 108 18");
    expect(container.querySelector("svg")!.getAttribute("viewBox")).toBe("0 0 300 210"); // 폭에 맞춰 줄어든다(CSS width 100%)
  });
});
