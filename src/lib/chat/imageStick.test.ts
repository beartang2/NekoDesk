// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { watchImageLoads } from "./imageStick";

/**
 * 그림이 늦게 불려도 스크롤 자리를 지킨다. jsdom 은 배치를 안 하니 말풍선의 높이·자리는 값으로 넣고, 크기 바뀜 알림(ResizeObserver)은
 * 가짜로 부른다. 목록의 위쪽 끝은 화면의 100 이다
 */
let fire: (targets: Element[]) => void = () => {};
let observed: Element[] = [];
beforeEach(() => {
  observed = [];
  globalThis.ResizeObserver = class {
    constructor(cb: (entries: { target: Element }[]) => void) { fire = (targets) => cb(targets.map((target) => ({ target }))); }
    observe(el: Element) { observed.push(el); }
    disconnect() { observed = []; fire = () => {}; }
  } as unknown as typeof ResizeObserver;
});
afterEach(() => { document.body.innerHTML = ""; });

function setup(following: boolean, anchors = false) {
  const list = document.createElement("div");
  document.body.append(list);
  list.getBoundingClientRect = () => ({ top: 100, bottom: 700 }) as DOMRect;
  /** 말풍선 하나(안에 그림). top = 화면에서의 자리, height = 그림이 불리기 전 높이 */
  const img = (top: number, height = 0) => {
    const wrap = document.createElement("div");
    wrap.append(document.createElement("img"));
    let h = height;
    Object.defineProperty(wrap, "offsetHeight", { get: () => h });
    wrap.getBoundingClientRect = () => ({ top, bottom: top + h }) as DOMRect;
    return { el: wrap, wrap, grow: (to: number) => { h = to; fire([wrap]); } };
  };
  const toBottom = vi.fn();
  return { list, img, toBottom, watch: () => watchImageLoads(list, { following: () => following, toBottom, anchors }) };
}

describe("그림이 늦게 불릴 때", () => {
  it("바닥을 따라가는 중이면 말풍선이 (그림이 불려) 커질 때마다 다시 바닥으로 — 스크롤 위치를 손으로 옮기지는 않는다", () => {
    const { list, img, toBottom, watch } = setup(true);
    const a = img(300), b = img(-500);
    list.append(a.wrap, b.wrap);
    watch();
    a.grow(240);
    b.grow(400);
    expect(toBottom).toHaveBeenCalledTimes(2);
    expect(list.scrollTop).toBe(0);
  });

  it("위로 올려 읽는 중이면 화면 위쪽 말풍선이 커진 만큼 내려 보던 자리를 지킨다. 화면 안·아래쪽은 그대로 둔다", () => {
    const { list, img, toBottom, watch } = setup(false);
    const above = img(-300), edge = img(50), inside = img(400), below = img(900);
    list.append(above.wrap, edge.wrap, inside.wrap, below.wrap);
    list.scrollTop = 1000;
    watch();
    above.grow(240);
    expect(list.scrollTop).toBe(1240);
    edge.grow(80); // 위쪽 끝에 걸친 말풍선도 아래 글을 민다
    expect(list.scrollTop).toBe(1320);
    inside.grow(300);
    below.grow(300);
    expect(list.scrollTop).toBe(1320);
    expect(toBottom).not.toHaveBeenCalled();
  });

  it("커진 만큼만 센다: 크기가 그대로인 알림·이미 다 불려 있던 말풍선은 아무 일도 없다", () => {
    const { list, img, watch } = setup(false);
    const loaded = img(-200, 180), late = img(-600);
    list.append(loaded.wrap, late.wrap);
    list.scrollTop = 500;
    watch();
    loaded.grow(180); // 처음부터 그 높이였다(크기가 정해진 첨부 미리보기뿐인 말풍선도 같다)
    expect(list.scrollTop).toBe(500);
    late.grow(100);
    late.grow(100); // 그대로
    late.grow(160); // 60 더
    expect(list.scrollTop).toBe(660);
  });

  it("브라우저가 스스로 자리를 고정해 주면 위로 올려 읽는 자리는 맡긴다(두 번 움직이지 않는다). 바닥 따라가기는 그대로 한다", () => {
    const up = setup(false, true);
    const a = up.img(-300);
    up.list.append(a.wrap);
    up.list.scrollTop = 1000;
    up.watch();
    a.grow(240);
    expect(up.list.scrollTop).toBe(1000);
    const down = setup(true, true);
    const b = down.img(300);
    down.list.append(b.wrap);
    down.watch();
    b.grow(240);
    expect(down.toBottom).toHaveBeenCalledTimes(1);
  });

  it("그림이 없는 말풍선이 커지는 것(글 펼치기 등)은 건드리지 않는다", () => {
    const { list, img, toBottom, watch } = setup(true);
    const text = img(300, 40);
    text.wrap.innerHTML = "<p>글만</p>";
    list.append(text.wrap);
    watch();
    text.grow(400);
    expect(toBottom).not.toHaveBeenCalled();
  });

  it("나중에 붙은 말풍선도 듣고, 떼면 더 듣지 않는다", async () => {
    const { list, img, toBottom, watch } = setup(true);
    const off = watch();
    const late = img(300);
    list.append(late.wrap);
    await Promise.resolve(); // MutationObserver 는 다음 차례에 알린다
    await new Promise((r) => setTimeout(r, 0));
    expect(observed).toContain(late.el);
    late.grow(200);
    expect(toBottom).toHaveBeenCalledTimes(1);
    off();
    late.grow(300);
    expect(toBottom).toHaveBeenCalledTimes(1);
  });
});
