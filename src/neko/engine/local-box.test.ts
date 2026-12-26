import { expect, it } from "vitest";
import { boxOf, pointIn } from "./local-box";

const el = (offsetWidth: number, left: number, top: number, width: number, height: number) => ({ offsetWidth, getBoundingClientRect: () => ({ left, top, width, height }) }) as unknown as HTMLElement;
it("글자를 키워도(html zoom) 요소 안의 자리와 크기는 확대 전 px 로 읽는다", () => {
  const big = el(228, 48, 72, 273.6, 240), b = boxOf(big);
  expect(b.z).toBeCloseTo(1.2, 5); expect([b.w, b.h].map(Math.round)).toEqual([228, 200]);
  const [x, y] = pointIn({ clientX: 48 + 136.8, clientY: 72 + 120 }, big); expect(x).toBeCloseTo(114, 3); expect(y).toBeCloseTo(100, 3);
});
it("확대가 없으면 그대로다. 폭의 소수점은 확대로 안 친다", () => {
  expect(boxOf(el(228, 10, 20, 227.6, 200))).toEqual({ left: 10, top: 20, w: 227.6, h: 200, z: 1 }); expect(pointIn({ clientX: 15, clientY: 26 }, el(0, 10, 20, 0, 0))).toEqual([5, 6]);
});
