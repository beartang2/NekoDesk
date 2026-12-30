// @vitest-environment jsdom
import { stir } from "../engine/stir";
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { render, cleanup, act } from "@testing-library/react";

/** 마당 선물 창(NekoDecorScreen): 액자만 걸고 나머지는 떨어지고, 빨리 놓으면 던진다(사용자: 마당에선 물건이 다 액자처럼 걸린다) */
const h = vi.hoisted(() => ({ handlers: new Map<string, (e: { payload: unknown }) => void>(), emitTo: vi.fn(async () => {}), invoke: vi.fn(async () => null), label: "neko-decor-M", draw: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: h.invoke }));
vi.mock("@tauri-apps/api/event", () => ({ emitTo: h.emitTo }));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({ label: h.label, listen: (ev: string, cb: (e: { payload: unknown }) => void) => { h.handlers.set(ev, cb); return Promise.resolve(() => {}); } }),
}));
vi.mock("../engine/decor-draw", async (orig) => ({ ...(await orig<object>()), drawDecor: h.draw })); // jsdom 엔 캔버스 그리기가 없다

import { NekoDecorScreen } from "./NekoDecorScreen";
import { decorBoxes, type DecorItem } from "../engine/decor-draw";

const shape = { v: 1, parts: [{ t: "circle", x: 0, y: -8, r: 8, c: "red" }] };
/** 오른쪽에 맞닿은 모니터 N(이 모니터 1000×600 의 오른쪽, 바닥이 더 낮다) */
const N = { id: "N", decor: "neko-decor-N", rect: [1000, 0, 1600, 900, 860] };
const frameOf = (items: DecorItem[]) => ({ items, others: [N], W: 1000, H: 600, floorY: 560, scale: 1, dark: false, screen: "M" });
const toy: DecorItem = { id: "a", shape, size: "small", surface: "floor", u: 0.3, at: "screen" };
const pic: DecorItem = { id: "p", shape, size: "small", surface: "floor", u: 0.6, at: "screen", frame: true };

let clock = 0;
beforeAll(() => {
  window.matchMedia = (() => ({ addEventListener() {}, removeEventListener() {}, matches: false })) as unknown as typeof window.matchMedia;
  globalThis.PointerEvent = class extends MouseEvent {
    pointerId: number; pointerType: string;
    constructor(type: string, init: PointerEventInit = {}) { super(type, init); this.pointerId = init.pointerId ?? 1; this.pointerType = init.pointerType ?? "mouse"; }
  } as unknown as typeof PointerEvent;
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "requestAnimationFrame", "cancelAnimationFrame"] });
  clock = 1000;
  vi.spyOn(performance, "now").mockImplementation(() => clock);
  h.emitTo.mockClear();
  h.invoke.mockClear();
  h.draw.mockClear();
  h.label = "neko-decor-M";
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

const items = (list: DecorItem[]) => act(() => h.handlers.get("neko-decor-items")!({ payload: frameOf(list) }));
const pe = (type: string, x: number, y: number) => act(() => { window.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, button: 0, pointerId: 1 })); });
/** 그 선물 칸 가운데를 잡아 dx·dy 만큼 n 번에 끌고(한 번에 ms) pause 만큼 멈췄다 놓는다 */
function drag(it: DecorItem, dx: number, dy: number, n: number, ms: number, pause = 0) {
  const [b] = decorBoxes([it], { W: 1000, floorY: 560, scale: 1 }), x = b.x + b.w / 2, y = b.y + b.h / 2;
  pe("pointerdown", x, y);
  for (let k = 1; k <= n; k++) { clock += ms; pe("pointermove", x + (dx * k) / n, y + (dy * k) / n); }
  clock += pause;
  pe("pointerup", x + dx, y + dy);
}
const sent = (ev: string) => h.emitTo.mock.calls.filter((c) => (c as unknown[])[1] === ev).map((c) => (c as unknown[])[2] as Record<string, unknown>);
const sentTo = (to: string, ev: string) => h.emitTo.mock.calls.filter((c) => (c as unknown[])[0] === to && (c as unknown[])[1] === ev).map((c) => (c as unknown[])[2] as Record<string, unknown>);
/** 그 선물 칸 가운데를 잡아 dx·dy 만큼 끌어 가서 놓지 않고 그대로 든다(잡은 점을 돌려준다) */
function hold(it: DecorItem, dx: number, dy: number) {
  const [b] = decorBoxes([it], { W: 1000, floorY: 560, scale: 1 }), x = b.x + b.w / 2, y = b.y + b.h / 2;
  pe("pointerdown", x, y);
  for (let k = 1; k <= 4; k++) { clock += 60; pe("pointermove", x + (dx * k) / 4, y + (dy * k) / 4); }
  return [x + dx, y + dy] as const;
}
const run = (ms: number) => act(() => { for (let t = 0; t < ms; t += 16) { clock += 16; vi.advanceTimersByTime(16); } });

describe("마당 선물 창의 물리(0.1.32)", () => {
  it("빨리 놓으면 날아가 굴러가다 선 자리·각도를 저장하고, 고양이가 쫓게 알린다(모니터를 넘지 않는다)", () => {
    render(<NekoDecorScreen />);
    items([toy]);
    drag(toy, 240, -120, 4, 16);
    expect(sent("neko-decor-move")).toEqual([]); // 날아가는 중
    run(8000);
    const [m] = sent("neko-decor-move");
    expect(m).toMatchObject({ id: "a", screen: "M", surface: "floor" });
    expect(Math.abs((m.u as number) - 0.3)).toBeGreaterThan(0.05); // 놓은 자리에서 굴러갔다(오른쪽 끝에서 튕겨 돌아올 수도)
    expect(m.u as number).toBeGreaterThanOrEqual(0);
    expect(m.u as number).toBeLessThanOrEqual(1); // 모니터 안
    expect(Math.abs(m.rot as number)).toBeGreaterThan(0.1);
    const [thrown] = sent("neko-decor-thrown");
    expect(thrown).toMatchObject({ id: "a", screen: "M" });
    expect(Math.abs((thrown.from as number) - (m.u as number) * 1000)).toBeGreaterThan(30); // 던진(손을 놓은) 자리 — 멈춘 자리가 아니다
  });

  it("천천히 공중에 놓으면 바닥으로 떨어져 그 가로 자리에 선다(던지기 아님 — 쫓지 않는다)", () => {
    render(<NekoDecorScreen />);
    items([toy]);
    drag(toy, 0, -300, 6, 60, 200); // 잠깐 멈췄다 놓았다
    run(3000);
    const [m] = sent("neko-decor-move");
    expect(m).toMatchObject({ surface: "floor" });
    expect(m.u as number).toBeCloseTo(0.3, 1);
    expect(sent("neko-decor-thrown")).toEqual([]);
  });

  it("들고 공중의 한 자리에서 가만히 있으면(0.8초) 그 자리에 걸린다 — 액자든 아니든. 손을 떼지 않아도 걸리고, 뗄 때 또 옮기지 않는다", () => {
    for (const it of [toy, pic]) {
      h.emitTo.mockClear();
      const { unmount } = render(<NekoDecorScreen />);
      items([it]);
      const [x, y] = hold(it, 0, -300);
      run(600);
      expect(sent("neko-decor-move")).toEqual([]); // 아직 차는 중
      run(400);
      expect(sent("neko-decor-move")).toMatchObject([{ id: it.id, screen: "M", surface: "wall" }]);
      pe("pointerup", x, y);
      run(1000);
      expect(sent("neko-decor-move")).toHaveLength(1);
      unmount();
    }
  });

  it("움직이는 동안은 안 걸린다: 조금이라도(8px 넘게) 움직이면 링이 처음부터 다시 찬다. 액자는 링이 차기 전에 놓아도 그 자리에 걸린다(떨어지지 않는다)", () => {
    render(<NekoDecorScreen />);
    items([pic]);
    const [x, y] = hold(pic, 0, -300);
    for (let k = 1; k <= 6; k++) { run(500); pe("pointermove", x + k * 12, y); } // 0.5초마다 12px 씩: 3초를 들고 있어도 안 걸린다
    expect(sent("neko-decor-move")).toEqual([]);
    run(300);
    pe("pointerup", x + 72, y); // 링이 차기 전에 놓았다
    run(3000);
    expect(sent("neko-decor-move")).toMatchObject([{ id: "p", surface: "wall" }]); // 떨어지는 건 고양이가 쳤을 때만(사용자)
    expect(sent("neko-decor-thrown")).toEqual([]);
  });

  it("액자도 던질 수 있다 — 중력 없이 미끄러지다 선 자리에 걸리고(놓은 자리보다 더 간다), 고양이가 쫓지 않는다", () => {
    render(<NekoDecorScreen />);
    items([pic]);
    drag(pic, 200, -200, 6, 16);
    run(4000);
    const [m] = sent("neko-decor-move");
    expect(m).toMatchObject({ id: "p", surface: "wall" });
    expect(m.u).toBeGreaterThan(0.82); // 놓은 자리(u ≈ 0.8)보다 더 미끄러졌다
    expect(m.rot).toBeUndefined();
    expect(sent("neko-decor-thrown")).toEqual([]);
  });

  it("걸린 것을 누르고 떼기만 하면 그대로 걸려 있다. 잡아 들고 옮긴 뒤 링 없이 놓으면 떨어진다(잡으면 벽에서 떨어진 것)", () => {
    h.label = "neko-wall-M";
    render(<NekoDecorScreen />);
    const hung: DecorItem = { ...toy, surface: "wall", v: 0.5 };
    items([hung]);
    drag(hung, 3, 2, 2, 60, 300); // 누르고 조금 떨다 뗐다(끌기 아님)
    run(2000);
    expect(sent("neko-decor-move")).toEqual([]);
    drag(hung, 120, 0, 4, 60, 200);
    run(3000);
    expect(sent("neko-decor-move")).toMatchObject([{ id: "a", surface: "floor" }]);
  });

  it("액자 창(앱 창 아래 층)에서 끄는 동안만 앱 창 위로 올리고 놓거나 걸리면 내린다(사용자: 액자는 다른 창 뒤로)", () => {
    h.label = "neko-wall-M";
    render(<NekoDecorScreen />);
    const wallPic: DecorItem = { ...pic, surface: "wall", v: 0.5 };
    items([wallPic]);
    const lifts = () => h.invoke.mock.calls.filter((c) => (c as unknown[])[0] === "neko_wall_lift").map((c) => ((c as unknown[])[1] as { on: boolean }).on);
    drag(wallPic, 120, 0, 4, 60, 200);
    expect(lifts()).toEqual([true, false]);
    run(3000);
    h.invoke.mockClear();
  h.draw.mockClear();
    items([wallPic]); // 다시 걸려 있다
    hold(wallPic, 120, 0);
    run(1000); // 걸렸다
    expect(lifts()).toEqual([true, false]);
    expect(sent("neko-decor-move").slice(-1)[0]).toMatchObject({ id: "p", surface: "wall" });
  });

  it("선물 창(앱 창 위 층)은 올리고 내리지 않는다", () => {
    render(<NekoDecorScreen />);
    items([toy]);
    drag(toy, 40, 0, 4, 60, 200);
    expect(h.invoke.mock.calls.some((c) => (c as unknown[])[0] === "neko_wall_lift")).toBe(false);
  });

  it("메인 창이 알린 떨어질 점(선물함·다른 모니터에서 공중에 놓음)은 보이기만 한다 — 이미 바닥 자리로 저장돼 다시 저장하지 않는다", () => {
    render(<NekoDecorScreen />);
    items([toy]);
    act(() => h.handlers.get("neko-decor-fall")!({ payload: { id: "a", x: 300, y: 100 } }));
    run(3000);
    expect(sent("neko-decor-move")).toEqual([]);
  });

  it("혼자 달리는 물건(shape.run): 건드리면(고양이가 친 것은 다른 창이 알린다) 이 모니터 바닥을 짧게 달리다 서고, 선 자리를 저장하고 고양이가 보면 쫓게 알린다(구르지 않는다·모니터를 넘지 않는다)", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5); // 달리기 빠르기 300
    render(<NekoDecorScreen />);
    const runner: DecorItem = { ...toy, id: "r", u: 0.1, rot: 0.4, shape: { ...shape, run: true } } as DecorItem;
    items([runner, { ...pic, surface: "wall", v: 0.5 } as DecorItem]);
    run(200_000);
    expect(sent("neko-decor-move")).toEqual([]); // 안 건드리면 가만히 있는다
    act(() => stir("p", { kick: true })); run(3000); expect(sent("neko-decor-move")).toEqual([]); // 달리는 물건이 아니다
    act(() => stir("r", { kick: true, far: true })); run(6000);
    const [m] = sent("neko-decor-move");
    expect(m).toMatchObject({ id: "r", screen: "M", surface: "floor", rot: 0.4 }); // 각도 그대로(구르지 않는다)
    expect(m.u as number).toBeGreaterThan(0.15); // 왼쪽 끝이라 오른쪽(안쪽)으로 갔다
    expect(m.u as number).toBeLessThan(0.6); // 짧게
    expect(sent("neko-decor-thrown")).toEqual([expect.objectContaining({ id: "r", screen: "M", self: true })]);
    act(() => stir("r", { kick: true, far: true })); run(6000);
    expect(sent("neko-decor-move")).toHaveLength(1); // 달리고 나서 잠깐은 또 건드려도 안 달린다(쫓아가 친 고양이가 끝없이 달리게 하지 않게)
  });

  it("달리지 않는 물건·벽에 건 것·액자는 가만히 있는다", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    render(<NekoDecorScreen />);
    items([toy, { ...pic, surface: "wall", v: 0.5, shape: { ...shape, run: true } } as DecorItem]);
    run(200_000);
    expect(sent("neko-decor-move")).toEqual([]);
  });
});

describe("크리스마스 트리 끌기 — 선물처럼 모니터에 붙는다(사용자 2026-12-21)", () => {
  const tree: DecorItem = { id: "xmas:tree", shape, size: "medium", surface: "floor", u: 0.92, at: "screen" };
  const boxes = () => (h.invoke.mock.calls as unknown as [string, { boxes: number[][] }][]).filter(([c]) => c === "neko_decor_boxes").pop()?.[1].boxes;

  it("같은 모니터 안: 바닥에서 옆으로 끌어 놓으면 그 자리를 바로 저장한다(던지지도 걸지도 않는다)", () => {
    render(<NekoDecorScreen />);
    items([tree]);
    drag(tree, -400, 0, 4, 40);
    const [m] = sent("neko-decor-move");
    expect(m).toMatchObject({ id: "xmas:tree", screen: "M", surface: "floor" });
    expect(m.u as number).toBeGreaterThan(0.3); expect(m.u as number).toBeLessThan(0.6); // 92% 에서 왼쪽으로 400px
    expect(sent("neko-decor-thrown")).toEqual([]);
    expect(sent("neko-decor-tap")).toEqual([]);
  });

  it("공중에서 놓으면 내려앉는다 — 순간이동 없이: 떨어지는 동안은 저장하지 않고(칸도 없다), 선 뒤에 그 자리를 저장한다. 빨리 놓아도 던지지 않는다", () => {
    render(<NekoDecorScreen />);
    items([tree]);
    drag(tree, -300, -200, 4, 16); // 빨리 놓는다
    expect(sent("neko-decor-move")).toEqual([]);
    run(50);
    expect(boxes()).toEqual([]); // 떨어지는 동안 칸이 없다(선 뒤에 다시 알린다)
    run(4000);
    const moves = sent("neko-decor-move");
    expect(moves).toHaveLength(1);
    expect(moves[0]).toMatchObject({ id: "xmas:tree", screen: "M", surface: "floor" });
    expect(Math.abs((moves[0].u as number) - 0.62)).toBeLessThan(0.06); // 놓은 자리 바로 아래(옆으로 흐르지 않는다)
    expect(sent("neko-decor-thrown")).toEqual([]);
    expect(boxes()).toHaveLength(1);
  });

  it("공중에 가만히 들고 있어도 벽에 걸리지 않는다(걸기 링이 안 찬다) — 놓을 때까지 든 채", () => {
    render(<NekoDecorScreen />);
    items([tree]);
    hold(tree, -100, -250);
    run(2000); // 링이 찰 시간
    expect(sent("neko-decor-move")).toEqual([]);
    pe("pointerup", 0, 0);
    run(4000);
    expect(sent("neko-decor-move")).toHaveLength(1);
  });

  it("다른 모니터 위에서 놓으면 그 모니터로 옮긴다: 저장은 메인 창이 하게 neko-screen-put-on 만 보내고 이 창에선 치운다", () => {
    render(<NekoDecorScreen />);
    items([tree]);
    const [b] = decorBoxes([tree], { W: 1000, floorY: 560, scale: 1 }), x = b.x + b.w / 2, y = b.y + b.h / 2;
    pe("pointerdown", x, y);
    for (let k = 1; k <= 4; k++) { clock += 40; pe("pointermove", x + (1120 - x) * k / 4, y + (300 - y) * k / 4); }
    pe("pointerup", 1120, 300);
    expect(sent("neko-screen-put-on")).toEqual([{ id: "xmas:tree", screen: "N", x: expect.closeTo(120, 3), y: expect.closeTo(300, 3) }]); // 물건 가운데가 있던 자리(그 모니터 기준)
    expect(sent("neko-decor-move")).toEqual([]);
    expect(boxes()).toEqual([]); // 이 창에선 사라졌다(메인 창이 다음 목록에서 뺀다)
  });

  it("안 끌고 뗐으면 눌러 보기(상자 열기) 그대로", () => {
    render(<NekoDecorScreen />);
    items([tree]);
    drag(tree, 0, 0, 1, 16);
    expect(sent("neko-decor-tap")).toEqual(["xmas:tree"] as never);
    expect(sent("neko-decor-move")).toEqual([]);
  });

  it("다른 모니터에서 끌려 온 트리(neko-decor-fall)는 놓은 높이에서 내려앉는다 — 떨어지는 동안은 칸이 없고 다시 저장하지 않는다", () => {
    render(<NekoDecorScreen />);
    act(() => h.handlers.get("neko-decor-fall")!({ payload: { id: "xmas:tree", x: 300, y: 100 } }));
    items([tree]);
    run(50);
    expect(boxes()).toEqual([]);
    run(4000);
    expect(boxes()).toHaveLength(1);
    expect(sent("neko-decor-move")).toEqual([]);
  });
});

describe("모니터 사이로 끌기 — 네코 옮기듯이 바로 보인다(사용자 2026-12-30)", () => {
  type Lift = { id: string; x: number; bottom: number; free?: boolean };
  const lifts = () => ((h.draw.mock.calls.slice(-1)[0] as unknown[])[2] as { drag: Lift[] }).drag;
  const carried = () => sentTo("neko-decor-N", "neko-decor-carry");
  const tell = (ev: string, payload: unknown) => act(() => h.handlers.get(ev)!({ payload }));

  it("놓기 전에 그 모니터 창이 그리고, 끝에 걸치면 두 창이 같은 자리를 저마다 그린다", () => {
    render(<NekoDecorScreen />); items([toy]);
    const [b] = decorBoxes([toy], { W: 1000, floorY: 560, scale: 1 }), x = b.x + b.w / 2, y = b.y + b.h / 2;
    pe("pointerdown", x, y); clock += 40; pe("pointermove", 700, 300); run(64);
    expect(carried()).toEqual([]); // 이 모니터 한가운데: 옆 창은 그릴 것이 없다
    pe("pointermove", 999, 300); run(400);
    const here = lifts()[0], there = carried().pop()!;
    expect(here.x).toBeGreaterThan(1000 - b.w); expect(there.x as number).toBeCloseTo(here.x - 1000, 3); expect(there.bottom).toBeCloseTo(here.bottom, 3);
    pe("pointermove", 1400, 300); run(400);
    expect(carried().pop()).toMatchObject({ item: { id: "a" }, x: expect.closeTo(400, 0) }); expect(sent("neko-screen-put-on")).toEqual([]);
    pe("pointerup", 1400, 300);
    expect(sent("neko-screen-put-on")).toEqual([{ id: "a", screen: "N", x: expect.closeTo(400, 3), y: expect.closeTo(300, 3) }]); expect(carried().pop()).toMatchObject({ stay: true });
  });
  it("모니터를 건너는 순간 튀지 않고 미끄러진다. 도로 데려오면 저쪽 창은 바로 치운다", () => {
    render(<NekoDecorScreen />); items([toy]);
    const [b] = decorBoxes([toy], { W: 1000, floorY: 560, scale: 1 });
    pe("pointerdown", b.x + b.w / 2, b.y + b.h / 2); clock += 40; pe("pointermove", 999, 300); run(400);
    const before = lifts()[0].x; pe("pointermove", 1001, 300);
    let last = before; for (let k = 0; k < 20; k++) { run(16); const now = lifts()[0].x; expect(now).toBeGreaterThanOrEqual(last - 1e-6); expect(now - last).toBeLessThan(12); last = now; }
    expect(last).toBeGreaterThan(before + 25);
    pe("pointermove", 500, 300); run(400); expect(carried().pop()).toMatchObject({ stay: false }); expect(lifts()[0].x).toBeCloseTo(500, 0);
    pe("pointerup", 500, 300); expect(sent("neko-screen-put-on")).toEqual([]);
  });
  it("다른 모니터 위에서도 가만히 들고 있으면 거기에 걸린다", () => {
    render(<NekoDecorScreen />); items([toy]);
    const [b] = decorBoxes([toy], { W: 1000, floorY: 560, scale: 1 });
    pe("pointerdown", b.x + b.w / 2, b.y + b.h / 2); clock += 40; pe("pointermove", 1700, 300); run(2000);
    expect(sent("neko-decor-move")).toEqual([expect.objectContaining({ id: "a", screen: "N", surface: "wall" })]);
  });
  it("받는 창: 들려 온 것을 그대로 그리고, 여기에 놓으면 놓인 물건이 올 때까지 두고, 늦게 닿은 옛 소식은 흘린다", () => {
    render(<NekoDecorScreen />); items([]);
    tell("neko-decor-carry", { n: 5, item: toy, x: -8, bottom: 300, ring: 0 });
    expect(lifts()).toEqual([expect.objectContaining({ id: "a", x: -8, bottom: 300, free: true })]);
    tell("neko-decor-carry", { n: 4, item: toy, x: -40, bottom: 300, ring: 0 }); tell("neko-decor-carry", { n: 7, stay: true });
    expect(lifts()).toEqual([expect.objectContaining({ x: -8 })]);
    items([toy]); expect(lifts()).toEqual([]);
    tell("neko-decor-carry", { n: 8, item: pic, x: 90, bottom: 300, ring: 0 }); tell("neko-decor-carry", { n: 9, stay: false }); expect(lifts()).toEqual([]);
    tell("neko-decor-carry", { n: 10, item: pic, x: 90, bottom: 300, ring: 0 }); tell("neko-decor-carry", { n: 11, stay: true }); run(1200); expect(lifts()).toEqual([]); // 안 오면 치운다
  });
});

describe("마당 눈사람 끌기 — 선물처럼 옮긴다(사용자 2026-12-21)", () => {
  const view = { id: "s1", u: 0.5, levels: 3, m: 1, W: 1000, H: 600, floorY: 560, scale: 1, accent: "#6a4fd3", dark: false };
  const snow = (v: unknown) => act(() => h.handlers.get("neko-snowman")!({ payload: v }));
  const boxes = () => (h.invoke.mock.calls as unknown as [string, { boxes: number[][] }][]).filter(([c]) => c === "neko_decor_boxes").pop()?.[1].boxes;
  beforeEach(() => {
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (t, k: string) => (k in t ? t[k] : /Gradient$/.test(k) ? () => ({ addColorStop() {} }) : () => {}),
      set: (t, k: string, v) => { t[k] = v; return true; },
    });
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
  });
  const dragSnow = (dx: number, dy: number, n = 6) => {
    pe("pointerdown", 500, 536);
    for (let k = 1; k <= n; k++) { clock += 30; pe("pointermove", 500 + (dx * k) / n, 536 + (dy * k) / n); }
    pe("pointerup", 500 + dx, 536 + dy);
  };

  it("안 끌고 떼면(8px 이하) 예전처럼 눌러서 부순다 — 눌렀을 때가 아니라 뗄 때", () => {
    render(<NekoDecorScreen />);
    items([]); snow(view);
    pe("pointerdown", 500, 536);
    expect(sent("neko-snowman-broke")).toEqual([]);
    pe("pointermove", 504, 538);
    pe("pointerup", 504, 538);
    expect(sent("neko-snowman-broke")).toEqual([{ id: "s1" }]);
  });

  it("끌면 부수지 않고 옮긴다: 놓은 자리(u)를 이 모니터 이름과 함께 메인 창에 알린다(저장은 메인 창)", () => {
    render(<NekoDecorScreen />);
    items([]); snow(view);
    dragSnow(250, -80);
    expect(sent("neko-snowman-broke")).toEqual([]);
    const [m] = sent("neko-snowman-move");
    expect(m).toMatchObject({ id: "s1", screen: "M" });
    expect(m.u as number).toBeGreaterThan(0.6); expect(m.u as number).toBeLessThan(0.8); // 500 → 750 쯤(몸이 손을 조금 늦게 따라온다)
    expect(sent("neko-screen-put-on")).toEqual([]);
  });

  it("다른 모니터 위에서 놓으면 그 모니터로 옮긴다: 잡은 점과 함께 neko-screen-put-on, 이 창에선 부서지지 않고 사라진다", () => {
    render(<NekoDecorScreen />);
    items([]); snow(view);
    pe("pointerdown", 500, 536);
    for (let k = 1; k <= 3; k++) { clock += 30; pe("pointermove", 500 + 100 * k, 536 - 33 * k); }
    expect(sentTo("neko-decor-N", "neko-snowman-carry")).toEqual([]); // 아직 이 모니터 안
    clock += 30; pe("pointermove", 1640, 200);
    const [c] = sentTo("neko-decor-N", "neko-snowman-carry"); // 놓기 전에 그 모니터에 보인다
    expect((c.to as number[])[0]).toBeCloseTo(640, 0); // 몸이 손 밑으로
    expect(c).toMatchObject({ view: { id: "s1", W: 1600, H: 900, floorY: 860 } });
    expect((c.from as number[])[0]).toBeLessThan(0); // 이 창에 있던 몸 자리(N 의 왼쪽 밖)에서 이어진다
    pe("pointerup", 1640, 200);
    expect(sentTo("neko-decor-N", "neko-snowman-carry").pop()).toMatchObject({ stay: true });
    const [p] = sent("neko-screen-put-on");
    expect(p).toMatchObject({ id: "s1", screen: "N", x: 640, y: 200 });
    expect(typeof p.gx).toBe("number"); expect(typeof p.gy).toBe("number");
    expect(sent("neko-snowman-move")).toEqual([]);
    expect(sent("neko-snowman-broke")).toEqual([]);
    expect(boxes()).toEqual([]);
  });

  it("눈사람 밖을 누르면 아무 일 없다(끌어도 옮겨지지 않는다)", () => {
    render(<NekoDecorScreen />);
    items([]); snow(view);
    pe("pointerdown", 100, 100);
    pe("pointermove", 300, 100);
    pe("pointerup", 300, 100);
    expect(sent("neko-snowman-move")).toEqual([]);
    expect(sent("neko-snowman-broke")).toEqual([]);
  });
});

describe("마당에 남은 눈사람(사용자 2026-12-17)", () => {
  const view = { id: "s1", u: 0.5, levels: 3, m: 1, W: 1000, H: 600, floorY: 560, scale: 1, accent: "#6a4fd3", dark: false };
  const snow = (v: unknown) => act(() => h.handlers.get("neko-snowman")!({ payload: v }));
  /** Rust 에 마지막으로 알린 클릭 칸 */
  const boxes = () => (h.invoke.mock.calls as unknown as [string, { boxes: number[][] }][]).filter(([c]) => c === "neko_decor_boxes").pop()?.[1].boxes;
  beforeEach(() => {
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (t, k: string) => (k in t ? t[k] : /Gradient$/.test(k) ? () => ({ addColorStop() {} }) : () => {}),
      set: (t, k: string, v) => { t[k] = v; return true; },
    });
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
  });

  it("눈덩이마다 칸을 Rust 에 알려 거기서만 클릭을 받고(나머지는 뒤로), 누르면 부서져 메인 창에 알리고 칸을 거둔다", () => {
    render(<NekoDecorScreen />);
    items([]);
    snow(view);
    expect(boxes()).toHaveLength(3);
    pe("pointerdown", 100, 100); // 눈사람 밖
    pe("pointerup", 100, 100);
    expect(sent("neko-snowman-broke")).toEqual([]);
    pe("pointerdown", 500, 536); // 아래 눈덩이
    pe("pointerup", 500, 536);
    expect(sent("neko-snowman-broke")).toEqual([{ id: "s1" }]);
    expect(boxes()).toEqual([]);
    pe("pointerdown", 500, 536); // 부서진 자리는 다시 안 받는다
    pe("pointerup", 500, 536);
    expect(sent("neko-snowman-broke")).toHaveLength(1);
    snow(view); // 메인 창이 치우기 전에 다시 온 같은 눈사람
    expect(boxes()).toEqual([]);
    snow(null);
    expect(boxes()).toEqual([]);
  });

  it("픽셀 모드 눈사람(pixel 이 넘어온다)도 같은 칸을 알리고 누르면 부서진다 — 완성 뒤에도 도트로 그리고, 끄면 원래 그림으로 돌아온다", () => {
    const drawn: string[] = [];
    vi.stubGlobal("ImageData", class { constructor(public data: Uint8ClampedArray, public width: number, public height: number) {} });
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (t, k: string) => (k in t ? t[k] : /Gradient$/.test(k) ? () => ({ addColorStop() {} }) : k === "getImageData" ? (_x: number, _y: number, w: number, h: number) => { drawn.push("pixelate"); return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h }; } : () => {}),
      set: (t, k: string, v) => { t[k] = v; return true; },
    });
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
    try {
      render(<NekoDecorScreen />);
      items([]);
      snow({ ...view, pixel: "normal" });
      expect(drawn).toContain("pixelate"); // 눈사람 층이 도트로 줄였다(원래 그림이면 숨은 캔버스를 안 읽는다)
      expect(boxes()).toHaveLength(3);
      drawn.length = 0;
      snow({ ...view, pixel: null }); // 설정에서 껐다
      expect(drawn).toEqual([]);
      snow({ ...view, pixel: "large" });
      pe("pointerdown", 500, 536);
      pe("pointerup", 500, 536);
      expect(sent("neko-snowman-broke")).toEqual([{ id: "s1" }]);
      expect(boxes()).toEqual([]);
    } finally { vi.unstubAllGlobals(); }
  });

  it("선물이 눈사람 위에 겹쳐 있으면 선물이 먼저 잡힌다(눈사람은 안 부서진다)", () => {
    render(<NekoDecorScreen />);
    items([{ ...toy, u: 0.5 }]);
    snow(view);
    const [b] = decorBoxes([{ ...toy, u: 0.5 }], { W: 1000, floorY: 560, scale: 1 });
    pe("pointerdown", b.x + b.w / 2, b.y + b.h / 2);
    pe("pointerup", b.x + b.w / 2, b.y + b.h / 2);
    expect(sent("neko-snowman-broke")).toEqual([]);
    expect(boxes()!.length).toBeGreaterThan(3); // 선물 칸 + 눈사람 칸
  });

  it("눈사람 없이 선 선물 창(다른 모니터)은 아무 칸도 더하지 않는다", () => {
    render(<NekoDecorScreen />);
    items([]);
    snow(null);
    expect(boxes() ?? []).toEqual([]);
    pe("pointerdown", 500, 536);
    expect(sent("neko-snowman-broke")).toEqual([]);
  });
});
