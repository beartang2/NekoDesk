import { describe, expect, test } from "vitest";
// @ts-expect-error 타입 선언 없는 엔진 그림 모듈(JS)
import { leafTip, leafTop } from "./weather-play.js";

/**
 * 나뭇잎 우산(사용자 2026-12-16 — 작은 양산 같았다, 개구리가 쓴 큰 잎처럼): 줄기 끝(얼굴 앞) 기준으로 잎이 뒤로 몸 위까지 덮고, 가운데가 둥글게
 * 솟고, 앞끝이 처진다(물이 떨어지는 끝). 빗방울은 이 윗면(leafTop)에서 톡 튄다
 */
const W = 170;
describe("나뭇잎 우산 모양", () => {
  test("고양이 몸보다 길고, 뒤로 몸 위까지 덮는다", () => {
    expect(leafTop(W, -95, 1)).not.toBeNull(); // 얼굴 앞 줄기에서 뒤로 95(몸 가운데 너머)도 잎 아래
    expect(leafTop(W, 70, 1)).not.toBeNull();
    expect(leafTop(W, 90, 1)).toBeNull(); // 앞끝 너머는 잎 밖
  });
  test("가운데가 줄기 끝보다 솟고, 앞끝은 처진다 — 보는 쪽(dir)을 따라 뒤집힌다", () => {
    const peak = Math.min(...[-60, -30, 0, 20].map((dx) => leafTop(W, dx, 1)));
    expect(peak).toBeLessThan(-20); // 위로 20 넘게 솟은 지붕
    const [tx, ty] = leafTip(W, 1);
    expect(ty).toBeGreaterThan(20); // 앞끝은 줄기 끝보다 아래로 처진다
    expect(tx).toBeGreaterThan(60);
    expect(leafTip(W, -1)[0]).toBe(-tx);
    expect(leafTop(W, 40, -1)).toBe(leafTop(W, -40, 1));
  });
});
