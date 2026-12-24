// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

/** 네코가 제 모습을 그릴 때 보는 그림(기본 자세 한 장 + 색값). 실제 엔진 그림은 크롬에서 구워 봤다 — 여기선 길만 */
const { create } = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock("./engine/neko-engine", () => ({ createNeko: create }));

import { nekoLookImage, LOOK_PX } from "./look/NekoPortrait";
import { selfPortrait } from "./selfPortrait";
import { DEFAULT_APPEARANCE, useNekoStore } from "./nekoStore";

let opaque = true;
const fills: string[] = [], drawn: number[][] = [];
beforeEach(() => {
  localStorage.clear();
  opaque = true; fills.length = drawn.length = 0;
  create.mockReset();
  create.mockImplementation(() => ({ pause() {}, resume() {}, destroy() {}, mix: vi.fn(), head: { x: 0, y: 0, r: 1 } }));
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement) {
    return {
      getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4).fill(opaque ? 255 : 0) }),
      set fillStyle(v: string) { fills.push(v); }, fillRect() {}, drawImage: (_c: unknown, ...n: number[]) => drawn.push(n.slice(-2)),
    };
  } as never;
  HTMLCanvasElement.prototype.toDataURL = function (this: HTMLCanvasElement) { return `data:image/png;base64,${this.width}x${this.height}`; };
});

describe("제 모습 그림", () => {
  it("448px(28px 칸 16×16 = 256토큰) 한 장 — 소품(헤드폰) 없이, 털과 갈리는 바탕에", async () => {
    expect(LOOK_PX % 28).toBe(0);
    expect(await nekoLookImage({ ...DEFAULT_APPEARANCE, seed: 101, coat: "white" })).toBe("data:image/png;base64,448x448");
    await nekoLookImage({ ...DEFAULT_APPEARANCE, seed: 101, coat: "black" });
    expect(fills).toEqual(["#5f6470", "#f4f1ea"]); // 밝은 털은 어두운 바탕, 어두운 털은 밝은 바탕
    expect(drawn[0]).toEqual([448, 448]);
    expect(create.mock.results.every((r) => r.value.mix.mock.calls.length === 0)).toBe(true);
  });

  it("외형이 바뀌기 전엔 다시 굽지 않는다. 저장소에는 지금 외형 것만 남는다", async () => {
    const a = { ...DEFAULT_APPEARANCE, seed: 102 };
    await nekoLookImage(a); await nekoLookImage({ ...a });
    expect(create).toHaveBeenCalledTimes(1);
    await nekoLookImage({ ...a, eye: "blue" });
    expect(create).toHaveBeenCalledTimes(2);
    expect(Object.keys(localStorage).filter((k) => k.startsWith("neko_look:"))).toHaveLength(1);
  });

  it("neko.self portrait: 그림 + 색값만(모양 글 없이). 못 구우면 글로 쓴 모습", async () => {
    useNekoStore.setState({ appearance: { ...DEFAULT_APPEARANCE, seed: 103, coat: "gray", patterns: ["tabby"], eye: "green" } });
    const r = await selfPortrait();
    expect(r.page_images).toEqual(["data:image/png;base64,448x448"]);
    expect(r.text).toBe("네 모습 그림(기본 자세) 1장. 색값: 몸 #aeaab6, 줄 #66626f, 눈 #c1dc62, 눈동자 #141216");
    useNekoStore.setState({ appearance: { ...useNekoStore.getState().appearance, seed: 104 } });
    opaque = false; // 창이 가려져 엔진이 안 그린다
    vi.useFakeTimers();
    const p = selfPortrait();
    await vi.advanceTimersByTimeAsync(5_000);
    vi.useRealTimers();
    const none = await p;
    expect(none.page_images).toBeUndefined();
    expect(none.text).toMatch(/^모습: 회색 · 줄무늬 · 연두 눈.* 귀 · .* 꼬리 · .*색값: 몸 #aeaab6/);
  });
});
