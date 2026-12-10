// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 폰: 방에 있는 네코가 닫힌 대화 목록 장 속이면 엔진은 그리지 않고 시간만 흐른다(폰 발열 측정 2026-12-10).
 * 엔진은 가짜로 — 보임(setShown)과 시간 흘리기(advance)가 언제 불리는지만 본다. 엔진 쪽은 engine/fps.test.ts
 */
const h = vi.hoisted(() => {
  const subs = new Set<(s: unknown, prev: unknown) => void>();
  let state = { stage: { placement: "dock" as string } };
  return {
    store: {
      getState: () => state,
      subscribe: (f: (s: unknown, prev: unknown) => void) => { subs.add(f); return () => subs.delete(f); },
      move: (placement: string) => { const prev = state; state = { stage: { placement } }; subs.forEach((f) => f(state, prev)); },
      subs,
    },
  };
});
vi.mock("./nekoStore", () => ({ useNekoStore: h.store }));

import { HIDDEN_TICK_MS, watchRoomHidden } from "./roomHidden";

const root = document.documentElement;
const ctrl = { setShown: vi.fn(), advance: vi.fn() };
/** html 의 속성·class 바뀜(MutationObserver)이 닿게 한 박자 */
const flush = () => Promise.resolve();
let stop = () => {};

beforeEach(() => { vi.useFakeTimers(); ctrl.setShown.mockClear(); ctrl.advance.mockClear(); h.store.move("dock"); });
afterEach(() => { stop(); stop = () => {}; vi.useRealTimers(); root.className = ""; root.removeAttribute("data-drawer"); });

describe("방에 있는 네코와 닫힌 대화 목록 장", () => {
  it("폰 · 방 · 닫힌 장: 엔진에 안 보인다고 알리고, 0.5초마다 0.5초씩 시간만 흘린다", () => {
    root.classList.add("phone");
    h.store.move("sidebar");
    stop = watchRoomHidden(ctrl);
    expect(ctrl.setShown.mock.calls).toEqual([[false]]);
    expect(HIDDEN_TICK_MS).toBe(500);
    vi.advanceTimersByTime(3000);
    expect(ctrl.advance.mock.calls).toEqual(Array(6).fill([0.5])); // 3초에 3초가 흐른다
  });

  it("장을 열면 곧바로 보인다고 알리고 시간 흘리기를 멈춘다. 닫으면 다시", async () => {
    root.classList.add("phone");
    h.store.move("sidebar");
    stop = watchRoomHidden(ctrl);
    root.setAttribute("data-drawer", "");
    await flush();
    expect(ctrl.setShown.mock.calls).toEqual([[false], [true]]);
    ctrl.advance.mockClear();
    vi.advanceTimersByTime(3000);
    expect(ctrl.advance).not.toHaveBeenCalled();
    root.removeAttribute("data-drawer");
    await flush();
    expect(ctrl.setShown.mock.calls).toEqual([[false], [true], [false]]);
    vi.advanceTimersByTime(1000);
    expect(ctrl.advance).toHaveBeenCalledTimes(2);
  });

  it("끌기 시작해도 곧바로 보인다. 상관없는 class 바뀜(테마·설정 장 끌기)에는 다시 알리지 않는다", async () => {
    root.classList.add("phone");
    h.store.move("sidebar");
    stop = watchRoomHidden(ctrl);
    root.classList.add("light"); root.classList.add("drag-sheet");
    await flush();
    expect(ctrl.setShown.mock.calls).toEqual([[false]]);
    vi.advanceTimersByTime(400); // 타이머도 처음부터 다시 걸리지 않는다 — 0.5초에 한 번 그대로
    root.classList.remove("drag-sheet");
    await flush();
    vi.advanceTimersByTime(100);
    expect(ctrl.advance).toHaveBeenCalledTimes(1);
    root.classList.add("drag-drawer");
    await flush();
    expect(ctrl.setShown.mock.calls).toEqual([[false], [true]]);
  });

  it("네코가 거실(dock)로 옮기면 장이 닫혀 있어도 보인다. 방으로 돌아가면 다시 안 보인다", () => {
    root.classList.add("phone");
    h.store.move("sidebar");
    stop = watchRoomHidden(ctrl);
    h.store.move("dock");
    expect(ctrl.setShown.mock.calls).toEqual([[false], [true]]);
    vi.advanceTimersByTime(2000);
    expect(ctrl.advance).not.toHaveBeenCalled();
    h.store.move("sidebar");
    expect(ctrl.setShown.mock.calls).toEqual([[false], [true], [false]]);
  });

  it("폰의 거실 자리는 장과 상관없이 그대로다(알림도 타이머도 없다)", async () => {
    root.classList.add("phone");
    stop = watchRoomHidden(ctrl);
    root.setAttribute("data-drawer", ""); await flush();
    root.removeAttribute("data-drawer"); await flush();
    vi.advanceTimersByTime(3000);
    expect(ctrl.setShown).not.toHaveBeenCalled();
    expect(ctrl.advance).not.toHaveBeenCalled();
  });

  it("맥은 방에 있어도 늘 보인다(장이 없다) — 호스트는 폰에서만 이 감시를 건다", () => {
    h.store.move("sidebar");
    stop = watchRoomHidden(ctrl);
    vi.advanceTimersByTime(3000);
    expect(ctrl.setShown).not.toHaveBeenCalled();
    expect(ctrl.advance).not.toHaveBeenCalled();
    // @ts-expect-error node 타입은 앱 tsconfig 에 없다
    const host = (require("node:fs") as { readFileSync(p: string, e: string): string }).readFileSync("src/neko/nekoHost.ts", "utf8");
    expect(host).toContain("if (IS_PHONE) watchRoomHidden(ctrl);");
  });

  it("끄면 감시·타이머가 멈추고, 안 보이는 채였으면 보이게 돌려놓는다", async () => {
    root.classList.add("phone");
    h.store.move("sidebar");
    const off = watchRoomHidden(ctrl);
    off();
    expect(ctrl.setShown.mock.calls).toEqual([[false], [true]]);
    ctrl.advance.mockClear();
    vi.advanceTimersByTime(3000);
    root.setAttribute("data-drawer", ""); await flush();
    expect(ctrl.advance).not.toHaveBeenCalled();
    expect(ctrl.setShown).toHaveBeenCalledTimes(2);
    expect(h.store.subs.size).toBe(0);
  });
});
