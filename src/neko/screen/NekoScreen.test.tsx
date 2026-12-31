// @vitest-environment jsdom
import { describe, afterEach, beforeEach, expect, test, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import type { NekoController } from "../engine/neko-engine";

/**
 * 마당: 파일을 끌어 다른 모니터에 들고 있으면 하던 것을 멈추고 건너와 커서 앞까지 온다(사용자). 화면 창과 엔진은 진짜고,
 * Rust 폴러(neko_screen.rs follow·cross)만 아래 Yard 가 같은 규칙으로 흉내 낸다. 모니터는 사용자 배치 그대로다.
 */
type Payload = { payload: unknown };
const h = vi.hoisted(() => {
  const handlers = new Map<string, (e: Payload) => void>();
  return { handlers, listen: (ev: string, cb: (e: Payload) => void) => { handlers.set(ev, cb); return Promise.resolve(() => {}); }, invoke: vi.fn(), eng: null as unknown, mouthList: vi.fn(async () => []) };
});
vi.mock("@tauri-apps/api/core", () => ({ invoke: h.invoke }));
vi.mock("@tauri-apps/api/event", () => ({ emitTo: async () => {}, listen: h.listen }));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({ label: "neko-screen", listen: h.listen, hide: async () => {} }) }));
vi.mock("@tauri-apps/api/webview", () => ({ getCurrentWebview: () => ({ onDragDropEvent: async () => () => {} }) }));
vi.mock("../../api/tauri", async (orig) => ({ ...(await orig<object>()), shelfApi: {}, mouthApi: { list: h.mouthList, icon: async () => null } }));
vi.mock("../engine/neko-engine", async (orig) => {
  const m = await orig<typeof import("../engine/neko-engine")>();
  return { ...m, createNeko: (...a: Parameters<typeof m.createNeko>) => (h.eng = m.createNeko(...a)) };
});

import { NekoScreen } from "./NekoScreen";

type Engine = NekoController & {
  step(n: number): void;
  readonly W: number;
  readonly cat: { x: number; mode: string; perch: unknown; hopDir: number };
};
type Side = "left" | "right";
type Monitor = { rect: [number, number, number, number]; ground: number };
const A: Monitor = { rect: [0, 0, 1710, 1112], ground: 1112 };
const B: Monitor = { rect: [1710, 32, 1920, 1080], ground: 1080 };
const C: Monitor = { rect: [656, 1112, 1373, 954], ground: 954 };
const inside = ({ rect: [x, y, w, hh] }: Monitor, p: number[]) => p[0] >= x && p[1] >= y && p[0] < x + w && p[1] < y + hh;
const mid = (m: Monitor) => m.rect[0] + m.rect[2] / 2;
const sideOf = (from: Monitor, to: Monitor): Side => (mid(to) < mid(from) ? "left" : "right");

let now = 0;
beforeEach(() => {
  now = 1000;
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.spyOn(Math, "random").mockReturnValue(0.5);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("Path2D", class { constructor() { return new Proxy(this, { get: () => () => {} }); } });
  const ctx = new Proxy({} as Record<string, unknown>, { // 그림은 안 본다
    get: (t, k: string) => k in t ? t[k]
      : /ImageData$/.test(k) ? (...n: number[]) => ({ data: new Uint8ClampedArray(4 * n.slice(-2).reduce((a, b) => a * Math.max(1, b), 1)).fill(255) })
      : /Gradient$/.test(k) ? () => ({ addColorStop() {} })
      : k === "measureText" ? () => ({ width: 10 }) : k === "createPattern" ? () => ({ setTransform() {} }) : () => {},
    set: (t, k: string, v) => { t[k] = v; return true; },
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
  h.handlers.clear();
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

/** 폴러 흉내: 커서와 끌기를 33ms 마다 보고 화면 창에 알린다. 건너가라면 창을 옮긴다 */
class Yard {
  cursor: number[] = [0, 0];
  dragging = false;
  crossed: Monitor[] = [];
  private since = 0; private at: Monitor | null = null; private heldFrom = 0;
  private sent: Record<string, string> = {};
  constructor(public cur: Monitor) {
    h.invoke.mockImplementation(async (cmd: string, a?: { side: Side }) => {
      if (cmd !== "neko_screen_cross") return null;
      const to = this.at;
      if (!to || sideOf(this.cur, to) !== a!.side) return false;
      const from = this.cur;
      this.cur = to; this.at = null; this.crossed.push(to); this.size();
      this.emit("neko-screen-moved", { layout: { w: to.rect[2], h: to.rect[3], ground: to.ground }, shift: [a!.side === "right" ? -from.rect[2] : to.rect[2], to.ground - from.ground] });
      this.eng.resize();
      return true;
    });
    this.size();
    render(<NekoScreen />);
    this.eng.setGround(cur.ground); this.eng.setWander(false); this.eng.setChase(false); this.eng.step(60);
  }
  get eng() { return h.eng as Engine; }
  private size() { Object.assign(window, { innerWidth: this.cur.rect[2], innerHeight: this.cur.rect[3] }); }
  private emit(ev: string, payload: unknown) { act(() => h.handlers.get(ev)!({ payload })); }
  private tell(ev: string, payload: unknown) {
    const k = JSON.stringify(payload);
    if ((this.sent[ev] ?? "null") === k) return;
    this.sent[ev] = k;
    this.emit(ev, payload);
  }
  private follow() {
    const here = inside(this.cur, this.cursor), other = here ? null : [A, B, C].find((m) => inside(m, this.cursor)) ?? null;
    if (other !== this.at) { this.at = other; this.since = now; }
    if (!this.dragging) this.heldFrom = 0; else this.heldFrom ||= now;
    const away = this.at && now - this.since >= 3000 ? sideOf(this.cur, this.at) : null;
    const calls = this.dragging && (here || (!!away && now - this.heldFrom >= 3000));
    this.tell("neko-screen-file-drag", calls ? [this.cursor[0] - this.cur.rect[0], this.cursor[1] - this.cur.rect[1]] : null);
    this.tell("neko-screen-away", away);
  }
  async run(ms: number, until: () => boolean = () => false) {
    for (let t = 0; t < ms && !until(); t += 33) {
      now += 33;
      this.follow();
      this.eng.step(4);
      await act(async () => { await vi.advanceTimersByTimeAsync(33); });
    }
  }
  hold(x: number, y: number) { this.cursor = [x, y]; this.dragging = true; }
  /** Rust 가 NSWorkspace 데스크탑 넘김 알림으로 주는 것: 고양이 창이 지금 데스크탑에 있나(주인이 곁에 있나) */
  space(here: boolean) { this.emit("neko-screen-space", here); }
  /** 입과 끄는 파일의 가로 거리 */
  gap() { const m = this.eng.mouth as { x: number }; return Math.abs(this.cur.rect[0] + m.x - this.cursor[0]); }
  arrive() { return this.run(60_000, () => this.eng.cat.mode === "idle" && inside(this.cur, this.cursor) && this.gap() < 40); }
}

const trips: [string, Monitor, Monitor, [number, number], Side][] = [
  ["내장 → 오른쪽", A, B, [2600, 900], "right"],
  ["오른쪽 → 내장", B, A, [900, 900], "left"],
  ["내장 → 아래", A, C, [1300, 1900], "right"],
  ["아래 → 내장", C, A, [900, 900], "left"],
  ["아래 → 오른쪽", C, B, [2600, 900], "right"],
  ["오른쪽 → 아래", B, C, [1300, 1900], "left"],
];
for (const [name, from, to, at, side] of trips) {
  test.each(["typing", "yarn", "sleep"] as const)(`${name}: 하던 것(%s)을 멈추고 건너가 커서 앞까지`, async (doing) => {
    const y = new Yard(from), out: Side[] = [];
    y.eng.on("edge", (s) => out.push(s));
    if (doing === "sleep") y.eng.setPose("lie"); else y.eng.act(doing);
    await y.run(1500);
    y.hold(...at);
    await y.run(2900);
    expect(doing === "sleep" ? y.eng.cat.mode : y.eng.activity).toBe(doing === "sleep" ? "lie" : doing); // 3초 전엔 그대로
    await y.run(400);
    expect(y.eng.activity).toBeNull();
    await y.arrive();
    expect(out).toEqual([side]);
    expect(y.crossed).toEqual([to]);
    expect(y.gap()).toBeLessThan(40);
  });
}

test("창 위에 있었으면 내려와서 건너간다", async () => {
  const y = new Yard(A);
  y.eng.setPerches({ tops: [{ id: "7:top", win: 7, x0: 500, x1: 1200, y: 700 }], walls: [] });
  Object.assign(y.eng.cat, { x: 850, y: 400, vy: 0, mode: "fall" }); // 창 위로 떨어뜨린다
  await y.run(1500);
  expect(y.eng.cat.perch).not.toBeNull();
  y.hold(700, 1900); // 아래 모니터: 나갈 쪽(오른쪽)과 파일 쪽(왼쪽)이 다르다
  await y.arrive();
  expect(y.crossed).toEqual([C]);
});

test("엔진이 창에서 떨어뜨리면 그 까닭을 Rust 에 같이 알린다(로그) — 한 번만", async () => {
  const y = new Yard(A);
  y.eng.setPerches({ tops: [{ id: "7:top", win: 7, x0: 500, x1: 1200, y: 700 }], walls: [] });
  Object.assign(y.eng.cat, { x: 850, y: 400, vy: 0, mode: "fall" });
  await y.run(1500);
  expect(y.eng.cat.perch).not.toBeNull();
  const cats = () => h.invoke.mock.calls.filter(([c]) => c === "neko_screen_cat").map(([, a]) => a as { perch: number | null; why: string | null });
  const before = cats();
  expect(before[before.length - 1]).toMatchObject({ perch: 7, why: null });
  y.eng.setPerches({ tops: [], walls: [] }); // 그 창 윗변이 사라졌다(닫힘·가림)
  await y.run(1500);
  expect(cats().filter((c) => c.why)).toEqual([expect.objectContaining({ perch: null, why: "윗변 없음" })]);
  // 다시 올라갔다가 제 발로 내려오면(엔진이 떨어뜨린 게 아니다) 까닭이 없다 — 지난 까닭이 다시 붙지 않는다
  y.eng.setPerches({ tops: [{ id: "7:top", win: 7, x0: 500, x1: 1200, y: 700 }], walls: [] });
  Object.assign(y.eng.cat, { x: 850, y: 400, vy: 0, mode: "fall" });
  await y.run(1500);
  expect(y.eng.cat.perch).not.toBeNull();
  Object.assign(y.eng.cat, { x: 300, perch: null, mode: "fall" });
  await y.run(1500);
  const after = cats();
  expect(after[after.length - 1]).toMatchObject({ perch: null, why: null });
  expect(after.filter((c) => c.why)).toHaveLength(1);
});

test("데스크탑(Spaces)을 넘기면 제 데스크탑에서 하던 걸 끝내고 알아채 찾으러 온다 — Rust 가 창을 옮기면 가까운 끝에서 걸어 들어온다", async () => {
  const y = new Yard(A);
  const follow = vi.fn(async () => "moved");
  const base = h.invoke.getMockImplementation()!;
  h.invoke.mockImplementation(async (cmd: string, a?: unknown) => (cmd === "neko_screen_follow" ? follow() : base(cmd, a as never)));
  Object.assign(y.eng.cat, { x: 1400 });
  y.eng.act("typing");
  await y.run(1000);
  const x = y.eng.cat.x;
  y.space(false);
  await y.run(6000);
  expect(follow).not.toHaveBeenCalled(); // 활동 중엔 모른다
  expect(y.eng.cat.x).toBeCloseTo(x, 0); // 옛 데스크탑에 그대로
  y.eng.act(null);
  await y.run(6000, () => follow.mock.calls.length > 0);
  expect(follow).toHaveBeenCalledTimes(1);
  await y.run(200);
  expect(y.eng.cat.x).toBeGreaterThan(A.rect[2]); // 가까운(오른쪽) 끝 밖에서
  await y.run(8000);
  expect(Math.abs(y.eng.cat.x - x)).toBeLessThan(30);
  expect(y.crossed).toEqual([]);
});

test.each([["right", 1400], ["left", 300]] as const)("찾아올 땐 가까운 끝(%s)에서 들어온다(사용자 결정 2026-12-14 — 그대로)", async (side, x0) => {
  const y = new Yard(A);
  const base = h.invoke.getMockImplementation()!;
  h.invoke.mockImplementation(async (cmd: string, a?: unknown) => (cmd === "neko_screen_follow" ? "moved" : base(cmd, a as never)));
  Object.assign(y.eng.cat, { x: x0 });
  await y.run(500);
  y.space(false);
  await y.run(8000, () => y.eng.cat.x < 0 || y.eng.cat.x > A.rect[2]);
  expect(side === "right" ? y.eng.cat.x > A.rect[2] : y.eng.cat.x < 0).toBe(true);
});

/** 사용자 2026-12-16 '가운데 데스크탑 창 위에 있었는데 오른쪽 전체화면 앱으로 갔더니 오른쪽에서 걸어 들어옴': Rust 가 떠날 때 본 미끄럼
 *  쪽("left"·"right")을 주면 가까운 끝이 아니라 그쪽 끝에서 들어와 넘기 전 자리까지 걷는다 */
test.each([["left", 1400], ["right", 300]] as const)("떠날 때 본 미끄럼 쪽(%s) 끝에서 들어온다 — 가까운 끝이 반대여도", async (side, x0) => {
  const y = new Yard(A);
  const base = h.invoke.getMockImplementation()!;
  h.invoke.mockImplementation(async (cmd: string, a?: unknown) => (cmd === "neko_screen_follow" ? side : base(cmd, a as never)));
  Object.assign(y.eng.cat, { x: x0 });
  await y.run(500);
  y.space(false);
  await y.run(8000, () => y.eng.cat.x < 0 || y.eng.cat.x > A.rect[2]);
  expect(side === "left" ? y.eng.cat.x < 0 : y.eng.cat.x > A.rect[2]).toBe(true);
  await y.run(15000, () => Math.abs(y.eng.cat.x - x0) < 30);
  expect(Math.abs(y.eng.cat.x - x0)).toBeLessThan(30);
  expect(y.crossed).toEqual([]);
});

/**
 * 잡기 범위(사용자 2026-12-09 '줄어든 것 같다'): 0.1.61 전과 같다 — 머리 둘레 38·몸 타원 50×34(배율 S 곱). 그 안이면 화면 창이 Rust 에
 * 고양이 위라고 알리고(클릭을 받는다) 그 점은 캔버스(눌림을 받는 곳) 안이다. 밖이면 클릭을 흘린다
 */
test("잡기 범위: 머리 38·몸 50×34(×S) 안은 받고 밖은 흘린다 — 받는 점은 캔버스 안", async () => {
  const y = new Yard(A);
  await y.run(1000);
  const e = y.eng as Engine & { S: number; cat: { y: number; face: number; rot: number } };
  e.cat.rot = 0;
  const S = e.S, hd = e.head, c = e.cat, r = e.region;
  const caught = (x: number, yy: number) => {
    act(() => h.handlers.get("neko-screen-cursor")!({ payload: null })); // 같은 답은 다시 안 보낸다 — 매번 비우고
    h.invoke.mockClear();
    act(() => h.handlers.get("neko-screen-cursor")!({ payload: [x, yy] }));
    const calls = h.invoke.mock.calls.filter(([cmd]) => cmd === "neko_screen_catch"), call = calls[calls.length - 1];
    return (call?.[1] as { on: boolean; cat: boolean } | undefined)?.cat ?? false;
  };
  const back = -c.face; // 꼬리 쪽(머리와 안 겹친다)
  const inPts: [number, number][] = [[hd.x, hd.y - 37 * S], [c.x + back * 49 * S, c.y], [c.x, c.y + 33 * S]];
  const outPts: [number, number][] = [[hd.x, hd.y - 39 * S], [c.x + back * 51 * S, c.y], [c.x, c.y + 35 * S]];
  for (const [px, py] of inPts) {
    expect(caught(px, py), `${px},${py}`).toBe(true);
    expect(px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h).toBe(true);
  }
  for (const [px, py] of outPts) expect(caught(px, py), `${px},${py}`).toBe(false);
});

/**
 * 끊김(사용자 2026-12-09 '엄청 버벅'): 쉬는 fps(15)는 감독이 준 기분·자세(졸림·식빵·눕기)로만 정해, 그 자세인 채 고양이가 스스로
 * 걸으면(찾아와 들어오기·다른 모니터로 걸어 나가기·떨어지기) 2초(WAKE_MS) 뒤 15fps 로 뚝뚝 끊겼다. 쉬는 fps 는 가만있을 때만
 */
test.each([["setPose", "loaf"], ["setMood", "sleepy"]] as const)("%s(%s)여도 스스로 걷는 동안은 쉬는 fps(15)로 안 내린다", async (m, v) => {
  const y = new Yard(A);
  const fps = vi.spyOn(y.eng, "setMaxFps");
  act(() => h.handlers.get("neko-cmd")!({ payload: { m, args: [v] } }));
  await y.run(2500);
  expect(fps.mock.lastCall![0]).toBe(15); // 가만있으면 쉰다
  y.eng.arrive("left"); // 끝 밖에서 걸어 들어온다(찾아오기)
  await y.run(3000);
  expect(y.eng.cat.mode).toBe("walk");
  expect(fps.mock.lastCall![0]).not.toBe(15);
  await y.run(30_000, () => y.eng.cat.mode !== "walk" && y.eng.cat.mode !== "idle");
  await y.run(500);
  expect(fps.mock.lastCall![0]).toBe(15); // 다 와서 다시 쉬면 다시 15
});

test("주인이 먼저 돌아오면(이미 같은 데스크탑) 찾으러 가다 말고 그 자리에 그대로 있다", async () => {
  const y = new Yard(A);
  const base = h.invoke.getMockImplementation()!;
  h.invoke.mockImplementation(async (cmd: string, a?: unknown) => (cmd === "neko_screen_follow" ? "here" : base(cmd, a as never)));
  Object.assign(y.eng.cat, { x: 600 });
  await y.run(500);
  y.space(false);
  await y.run(8000);
  expect(Math.abs(y.eng.cat.x - 600)).toBeLessThan(5);
});

test("네코 뒤 밝기: 둘레를 읽어 엔진에 넘기고, 못 읽으면 null, 마당이 안 보이면 안 읽는다", async () => {
  const y = new Yard(A);
  const base = h.invoke.getMockImplementation()!;
  let read: () => Promise<number | null> = async () => 0.7;
  h.invoke.mockImplementation(async (cmd: string, a?: unknown) =>
    cmd === "neko_screen_backdrop" ? read() : cmd === "neko_screen_follow" ? "away" : base(cmd, a as never));
  const set = vi.fn();
  Object.assign(y.eng, { setBackdrop: set });
  const reads = () => h.invoke.mock.calls.filter(([c]) => c === "neko_screen_backdrop");
  await y.run(1600);
  expect(set.mock.calls).toEqual([[0.7]]);
  const [x, , w, hh] = (reads()[0][1] as { at: number[] }).at, head = y.eng.head;
  expect([w, hh]).toEqual([4 * head.r, 4 * head.r]); // 네코만 한 작은 칸
  expect(Math.abs(x + w / 2 - head.x)).toBeLessThan(head.r);
  read = async () => null; // 권한 없음·못 읽음
  await y.run(1500);
  expect(set).toHaveBeenLastCalledWith(null);
  read = async () => { throw new Error("x"); };
  set.mockClear();
  await y.run(1500);
  expect(set.mock.calls).toEqual([[null]]);

  const quiet = async () => { const n = reads().length; await y.run(4000); return reads().length - n; };
  const active = (on: boolean) => act(() => h.handlers.get("neko-screen-active")!({ payload: on }));
  active(false); // 잠금·숨김
  expect(await quiet()).toBe(0);
  active(true);
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  expect(await quiet()).toBe(0);
  hidden.mockReturnValue(false);
  y.space(false); // 주인이 다른 데스크탑
  expect(await quiet()).toBe(0);
  y.space(true);
  expect(await quiet()).toBeGreaterThan(0);
});

test("파일을 끌지 않으면 활동 중엔 안 간다", async () => {
  const y = new Yard(A);
  y.eng.act("typing");
  y.cursor = [2600, 900];
  await y.run(20_000);
  expect(y.eng.activity).toBe("typing");
  expect(y.crossed).toEqual([]);
});

test("다른 모니터에서 잠깐 끄는 것은 부르지 않는다 — 커서가 거기 오래 있었어도", async () => {
  const y = new Yard(A);
  y.eng.act("typing");
  y.cursor = [2600, 900];
  await y.run(10_000);
  y.hold(2600, 900);
  await y.run(2500);
  y.dragging = false;
  await y.run(5000);
  expect(y.eng.activity).toBe("typing");
  expect(y.crossed).toEqual([]);
});

test("건너기 전에 놓으면 넘어가지 않고, 그사이 감독이 시킨 활동을 한다", async () => {
  const y = new Yard(A);
  y.eng.act("typing");
  y.hold(2600, 900);
  await y.run(4000);
  y.eng.act("typing"); // 감독이 다시 시킴
  expect(y.eng.activity).toBeNull();
  y.dragging = false; y.cursor = [300, 900];
  await y.run(10_000);
  expect(y.eng.activity).toBe("typing");
  expect(y.crossed).toEqual([]);
  expect(y.eng.cat.x).toBeLessThan(1710);
});

test.each([[null, [B]], ["typing", []]] as const)("놓아도 커서가 그대로면 평소 규칙: 그사이 시킨 활동이 %s 이면 건너간 곳 %j", async (doing, to) => {
  const y = new Yard(A);
  y.hold(2600, 900);
  await y.run(4000);
  if (doing) y.eng.act(doing);
  y.dragging = false;
  await y.run(20_000, () => y.crossed.length > 0);
  expect(y.eng.activity).toBe(doing);
  expect(y.crossed).toEqual(to);
});

test("가는 중에 파일이 돌아오면 걸음을 돌려 커서 앞으로 온다", async () => {
  const y = new Yard(A);
  y.hold(2600, 900);
  await y.run(60_000, () => y.eng.cat.x > 1500);
  y.hold(400, 900);
  await y.arrive();
  expect(y.crossed).toEqual([]);
  expect(y.gap()).toBeLessThan(40);
});

test("가는 중에 다른 모니터로 옮기면 거기서 다시 3초 뒤에 그쪽으로 간다", async () => {
  const y = new Yard(A);
  y.hold(2600, 900);
  await y.run(4000);
  y.hold(1300, 1900);
  await y.arrive();
  expect(y.crossed).toEqual([C]);
  y.hold(2600, 900); // 건너온 뒤에 또 옮겨도
  await y.arrive();
  expect(y.crossed).toEqual([C, B]);
});

test("입은 마당 네코 입만 읽는다 — 보관함이 바뀌어도(shelf-changed) 안 듣고, 입이 바뀌면(mouth-changed) 다시 읽는다", async () => {
  h.mouthList.mockClear();
  new Yard(A);
  await act(async () => { await vi.advanceTimersByTimeAsync(0); });
  expect(h.mouthList).toHaveBeenCalledTimes(1);
  expect(h.handlers.has("shelf-changed")).toBe(false);
  await act(async () => h.handlers.get("mouth-changed")!({ payload: null }));
  expect(h.mouthList).toHaveBeenCalledTimes(2);
});

test("다른 모니터로 옮겨진 창은 새 자리 그림이 올라온 뒤(두 프레임 뒤)에 보인다 — 한 프레임 뒤면 옛 그림이 반대쪽 끝에 한 번 비쳤다", () => {
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => { frames.push(cb); return frames.length; });
  h.invoke.mockImplementation(async () => null);
  Object.assign(window, { innerWidth: A.rect[2], innerHeight: A.rect[3] });
  render(<NekoScreen />);
  const tick = () => { const now = frames.splice(0); for (const f of now) f(0); };
  tick(); tick(); // 첫 화면 보이기까지 흘려보낸다
  h.invoke.mockClear();
  act(() => h.handlers.get("neko-screen-moved")!({ payload: { layout: { w: B.rect[2], h: B.rect[3], ground: B.ground }, shift: [-A.rect[2], A.rect[1] - B.rect[1]], monitors: [] } }));
  const revealed = () => h.invoke.mock.calls.some(([cmd]) => cmd === "neko_screen_reveal");
  tick();
  expect(revealed()).toBe(false); // 한 프레임 뒤엔 아직
  tick();
  expect(revealed()).toBe(true);
});

/**
 * 사진 뒤 화면 색(사용자 결정 2026-12-17): 메인 창의 snap 명령이 오면 화면 창이 사진 자리(snapRect)로 Rust 에 8×5 칸 색을 한 번만 묻고,
 * 받은 격자와 함께 엔진 snap 을 부른다. 못 받으면(권한 없음·오류·시간 초과) 격자 없이 — 사진은 늘 찍힌다. 상시 읽기가 아니다
 */
describe("사진 배경 색 읽기", () => {
  const GRID = { cols: 8, rows: 5, rgb: Array.from({ length: 120 }, (_, i) => (i * 7) % 256), frac: [0, 0, 1, 1] };
  const setup = (reply: () => Promise<unknown>) => {
    h.invoke.mockClear();
    const y = new Yard(A);
    const base = h.invoke.getMockImplementation()!;
    h.invoke.mockImplementation(async (cmd: string, a?: unknown) => (cmd === "neko_screen_backdrop_colors" ? reply() : cmd === "neko_screen_follow" ? "away" : base(cmd, a as never)));
    const snap = vi.spyOn(y.eng, "snap").mockReturnValue(true);
    const colors = () => h.invoke.mock.calls.filter(([c]) => c === "neko_screen_backdrop_colors");
    return { y, snap, colors };
  };

  test("찍는 순간 한 번: 사진 자리(snapRect)를 Rust 에 묻고 받은 격자를 snap 에 넘긴다 — 그 전에는 안 읽는다", async () => {
    const { y, snap, colors } = setup(async () => GRID);
    await y.run(3000);
    expect(colors()).toHaveLength(0); // 상시 읽기 없음
    const rect = y.eng.snapRect()!;
    act(() => h.handlers.get("neko-cmd")!({ payload: { m: "snap", args: ["세수"] } }));
    await y.run(100);
    expect(colors()).toHaveLength(1);
    expect((colors()[0][1] as { at: number[] }).at).toEqual([rect.x, rect.y, rect.w, rect.h]);
    expect(snap).toHaveBeenCalledTimes(1);
    expect(snap).toHaveBeenCalledWith("세수", GRID);
    await y.run(3000);
    expect(colors()).toHaveLength(1); // 한 번 찍고 더 안 읽는다
  });

  const REPLIES: [string, () => Promise<unknown>][] = [
    ["못 읽음(null)", async () => null],
    ["오류", async () => { throw new Error("x"); }],
    ["시간 초과", () => new Promise<never>(() => {})],
  ];
  test.each(REPLIES)("%s: 격자 없이(null) 그래도 찍는다", async (_, reply) => {
    const { y, snap } = setup(reply);
    await y.run(500);
    act(() => h.handlers.get("neko-cmd")!({ payload: { m: "snap", args: ["또"] } }));
    await y.run(1000);
    expect(snap).toHaveBeenCalledTimes(1);
    expect(snap).toHaveBeenCalledWith("또", null);
  });

  test("못 찍는 때(snapRect 가 null — 산책·멈춤)는 Rust 에 안 묻는다", async () => {
    const { y, snap, colors } = setup(async () => GRID);
    await y.run(500);
    vi.spyOn(y.eng, "snapRect").mockReturnValue(null);
    act(() => h.handlers.get("neko-cmd")!({ payload: { m: "snap", args: ["안"] } }));
    await y.run(200);
    expect(colors()).toHaveLength(0);
    expect(snap).toHaveBeenCalledWith("안", null);
  });
});

test("방에서 걸어왔으면(door): 가려 둔 채 문 너머에 세워 그린 뒤에 보이고, 문으로 걸어 나온다", async () => {
  const y = new Yard(A), morph = (payload: string) => act(() => h.handlers.get("neko-screen-morph")!({ payload })), cv = document.querySelector("canvas")!, frames: FrameRequestCallback[] = [];
  morph("arm"); expect(cv.style.opacity).toBe("0");
  vi.stubGlobal("requestAnimationFrame", (f: FrameRequestCallback) => frames.push(f));
  morph("door"); expect(y.eng.stage.out).toBe(true); expect(y.eng.stage.door).toMatchObject({ way: 1 }); expect(cv.style.opacity).toBe("0");
  while (frames.length && cv.style.opacity === "0") frames.shift()!(now); expect(cv.style.opacity).toBe("1");
  y.eng.step(120 * 8); expect(y.eng.stage.out).toBe(false); expect(y.eng.stage.door).toBeNull(); expect(y.eng.cat.x).toBeGreaterThan(0); expect(y.eng.cat.x).toBeLessThan(1710);
});
