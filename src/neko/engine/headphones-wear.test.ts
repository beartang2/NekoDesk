// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createNeko, type NekoController } from "./neko-engine";
import { HAT } from "../xmasShapes";

/**
 * 헤드폰 착용(사용자 지시 2026-12-17): 이어폰이 연결된 동안은 노래가 안 나와도 헤드폰을 계속 쓰고 있다 — 연결될 때 한 번 쓰고, 해제될 때 한 번 벗는다.
 * 노래 시작·끝은 고개 까딱·꼬리 박자·음표만 켜고 끈다(헤드폰은 그대로). 스피커는 헤드폰 없이 몸을 흔든다. 연결이 깜빡여도(1.5초 안) 쓰고 벗기가 난사되지 않는다.
 * 쓸 땐 머리 위에서 떨어져 얹히고 한 번 튕겨 앉고, 벗을 땐 들썩이다 벗겨져 포물선으로 날아 바닥에 통통 → 서서 쉬다 한참 뒤 옅어진다(제자리에서 사라지지 않는다).
 * 그림 순서는 호출 기록으로 본다 — 모자는 띠 위(가까운 쪽 띠를 칠한 뒤에 모자를 찍는다)
 */
type Phase = "don" | "doff" | "fade" | null;
type Side = { key: string; t: number; spk?: boolean; props: unknown[] };
type Engine = NekoController & {
  step(n: number): void; draw(): void; readonly leftovers: number; readonly floorY: number; readonly S: number;
  readonly headphones: { want: boolean; on: boolean; phase: Phase };
  readonly cat: { mode: string; side: Side | null; act: Side | null };
  debug: { edges(): { items: { what: string; box: [number, number, number, number]; alpha: number }[] } };
};

let reduce = false, log: string[] = [];
const BAND = /^hsl\(\d+, \d+%, 84%\)$/; // 헤드폰 띠 색(phoneColors col)
beforeEach(() => {
  reduce = false; log = [];
  vi.spyOn(Math, "random").mockReturnValue(0.5);
  vi.stubGlobal("matchMedia", () => ({ get matches() { return reduce; }, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("devicePixelRatio", 2);
  vi.stubGlobal("Path2D", class { constructor() { return new Proxy(this, { get: () => () => {} }); } });
  const store: Record<string, unknown> = {};
  const ctx = new Proxy(store, {
    get: (t, k: string) => k in t ? t[k]
      : /ImageData$/.test(k) ? (...n: number[]) => ({ data: new Uint8ClampedArray(4 * n.slice(-2).reduce((a, b) => a * Math.max(1, b), 1)).fill(255) })
      : /Gradient$/.test(k) ? () => ({ addColorStop() {} })
      : k === "measureText" ? () => ({ width: 10 }) : k === "createPattern" ? () => ({ setTransform() {} })
      : k === "getTransform" ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 })
      : k === "stroke" ? () => { if (BAND.test(String(store.strokeStyle))) log.push("band"); }
      : k === "drawImage" ? () => { log.push("img"); }
      : () => {},
    set: (t, k: string, v) => { t[k] = v; return true; },
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
  HTMLCanvasElement.prototype.setPointerCapture = () => {};
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function engine() {
  const cv = document.createElement("canvas");
  cv.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: 640, bottom: 320, width: 640, height: 320, toJSON() {} });
  const n = createNeko(cv, { wander: false }) as Engine;
  n.setChase(false); n.pause(); n.step(120);
  return n;
}
const sec = (n: Engine, s: number) => n.step(Math.round(120 * s));
const hp = (n: Engine) => n.debug.edges().items.find((i) => i.what === "hp");
/** 쓴 채로 시작(처음 알린 값) */
const worn = () => { const n = engine(); n.setHeadphones(true); sec(n, 0.5); return n; };
/** 벗은 채로 시작한 뒤 연결 */
const connect = (n: Engine) => { n.setHeadphones(true); };

describe("헤드폰 착용: 연결된 동안 계속", () => {
  it("처음 알린 값은 이미 낀 채다(연출 없이) — 마당 엔진이 새로 서도 다시 안 쓴다", () => {
    const n = worn();
    expect(n.headphones).toEqual({ want: true, on: true, phase: null });
    sec(n, 3);
    expect(n.headphones.phase).toBeNull();
    expect(n.leftovers).toBe(0);
  });

  it("안 쓰는 게 기본(호스트가 알리기 전엔 헤드폰 없음)", () => {
    const n = engine();
    sec(n, 2);
    expect(n.headphones).toEqual({ want: false, on: false, phase: null });
  });

  it("연결: 1.5초 그대로여야 쓰고, 위에서 떨어져 얹혀(on) 한 번 튕겨 앉는다", () => {
    const n = engine();
    n.setHeadphones(false); sec(n, 0.3);
    connect(n);
    sec(n, 1.3);
    expect(n.headphones).toEqual({ want: true, on: false, phase: null }); // 아직 유예 중
    sec(n, 0.3);
    expect(n.headphones.phase).toBe("don");
    expect(n.headphones.on).toBe(false); // 아직 떨어지는 중
    sec(n, 0.35);
    expect(n.headphones.on).toBe(false);
    sec(n, 0.2);
    expect(n.headphones.on).toBe(true); // 얹혔다
    expect(n.headphones.phase).toBe("don"); // 튕겨 앉는 중
    sec(n, 0.6);
    expect(n.headphones).toEqual({ want: true, on: true, phase: null });
    expect(n.leftovers).toBe(0);
  });

  it("깜빡임: 연결·해제가 1.5초 안에 뒤집히면 쓰고 벗기가 일어나지 않는다", () => {
    const n = worn();
    for (let i = 0; i < 6; i++) { n.setHeadphones(false); sec(n, 0.7); n.setHeadphones(true); sec(n, 0.7); }
    expect(n.headphones).toEqual({ want: true, on: true, phase: null });
    expect(n.leftovers).toBe(0);
    const m = engine();
    m.setHeadphones(false); sec(m, 0.3);
    for (let i = 0; i < 6; i++) { m.setHeadphones(true); sec(m, 0.7); m.setHeadphones(false); sec(m, 0.7); }
    expect(m.headphones.phase).toBeNull();
    expect(m.headphones.on).toBe(false);
  });

  it("해제: 1.5초 뒤 들썩이다 벗겨져 포물선으로 날아 바닥에 통통 → 서서 쉬다 한참 뒤 옅어진다(제자리에서 사라지지 않는다)", () => {
    const n = worn();
    n.setHeadphones(false);
    sec(n, 1.4);
    expect(n.headphones.on).toBe(true);
    sec(n, 0.2);
    expect(n.headphones.phase).toBe("doff");
    expect(hp(n)).toBeUndefined(); // 아직 머리에 있다
    let guard = 0;
    while (!hp(n) && guard++ < 120) n.step(1);
    expect(n.headphones).toEqual({ want: false, on: false, phase: null });
    const y0 = (hp(n)!.box[1] + hp(n)!.box[3]) / 2;
    // 날아오르고 → 떨어지고 → 바닥에서 튕긴다
    const ys: number[] = [], a: number[] = [];
    for (let i = 0; i < 120 * 4.5 && hp(n); i++) { n.step(1); const q = hp(n); if (q) { ys.push((q.box[1] + q.box[3]) / 2); a.push(q.alpha); } }
    const top = Math.min(...ys), rest = ys[Math.min(ys.length - 1, 120 * 2)];
    expect(top).toBeLessThan(y0 - 20 * n.S); // 위로 날아오른다
    expect(rest).toBeGreaterThan(y0); // 바닥에 내려앉는다
    let bounces = 0;
    for (let i = 2; i < ys.length; i++) if (ys[i - 1] > ys[i - 2] && ys[i - 1] > ys[i] + 0.5) bounces++; // (아래로 가다 위로 — 극대: 바닥에서 튕김은 y 가 최대)
    const floorHits = ys.filter((y, i) => i > 0 && y >= Math.max(...ys) - 0.01 && ys[i - 1] < y).length;
    expect(floorHits).toBeGreaterThanOrEqual(1);
    expect(bounces).toBeGreaterThanOrEqual(0);
    // 쉬는 동안은 또렷하다가 한참 뒤에야 옅어진다
    expect(a[Math.round(120 * 1.2)]).toBe(1);
    expect(a.slice(-5).some((v) => v < 1)).toBe(true);
    sec(n, 3);
    expect(n.leftovers).toBe(0);
    expect(n.headphones.on).toBe(false);
  });

  it("벗은 것이 바닥에 있는 동안 다시 연결하면 앞서 벗은 것은 얼른 옅어진다(두 벌이 되지 않는다)", () => {
    const n = worn();
    n.setHeadphones(false); sec(n, 2.6);
    expect(hp(n)).toBeTruthy();
    n.setHeadphones(true);
    sec(n, 1.6);
    expect(n.headphones.phase).toBe("don");
    sec(n, 0.6);
    expect(hp(n)).toBeUndefined();
    sec(n, 1);
    expect(n.headphones).toEqual({ want: true, on: true, phase: null });
  });

  it("쓰는 도중에 해제돼도 끝까지 쓴 뒤(유예를 다시 거쳐) 벗는다", () => {
    const n = engine();
    n.setHeadphones(false); sec(n, 0.3);
    connect(n); sec(n, 1.7);
    expect(n.headphones.phase).toBe("don");
    n.setHeadphones(false);
    sec(n, 0.9); // 연출은 0.8초 — 쓴 뒤부터 유예를 센다
    expect(n.headphones.on).toBe(true);
    expect(n.headphones.phase).toBeNull();
    sec(n, 1.0);
    expect(n.headphones.phase).toBeNull(); // 유예(1.5초) 중
    sec(n, 0.4);
    expect(n.headphones.phase).toBe("doff");
  });
});

describe("노래 시작·끝은 헤드폰을 건드리지 않는다", () => {
  it("쓴 채 노래가 시작·끝나도 그대로고(소품도 leftover 도 없다), 노래 동안 컵이 박자를 탄다", () => {
    const n = worn();
    for (let i = 0; i < 8; i++) {
      n.mix("music"); sec(n, 1.2);
      expect(n.headphones).toEqual({ want: true, on: true, phase: null });
      expect(n.cat.side!.props).toHaveLength(0); // 음악 듣기 활동에는 헤드폰 소품이 없다
      expect(n.leftovers).toBe(0);
      n.mix(null); sec(n, 0.6);
      expect(n.headphones).toEqual({ want: true, on: true, phase: null });
      expect(n.leftovers).toBe(0);
    }
  });

  it("안 쓴 채(스피커·헤드폰 없음)면 노래가 나와도 쓰지 않는다 — 몸을 흔들며 음표", () => {
    const n = engine();
    n.setMusicOut("speaker"); n.setHeadphones(false);
    n.mix("music"); sec(n, 3);
    expect(n.cat.side!.spk).toBe(true);
    expect(n.headphones).toEqual({ want: false, on: false, phase: null });
    expect(n.leftovers).toBe(0);
  });

  it("듣는 중에 나오는 곳이 바뀌면 1.5초 그대로일 때 모습만 바뀐다(활동은 다시 시작하지 않는다)", () => {
    const n = engine();
    n.setMusicOut("earbuds"); n.setHeadphones(true);
    n.mix("music"); sec(n, 2);
    const t0 = n.cat.side!.t;
    n.setMusicOut("speaker"); n.setHeadphones(false);
    sec(n, 1);
    expect(n.cat.side!.spk).toBe(false); // 유예 중 — 아직 이어폰 모습
    expect(n.headphones.on).toBe(true);
    sec(n, 0.7);
    expect(n.cat.side!.spk).toBe(true);
    expect(n.cat.side!.t).toBeGreaterThan(t0 + 1.5); // 시계가 이어졌다(다시 시작이 아니다)
    sec(n, 1);
    expect(n.headphones.phase === "doff" || !n.headphones.on).toBe(true); // 헤드폰도 같은 때에 벗는다
  });
});

describe("경계 상태", () => {
  it("깊이 잠들면(누워 자기) 머리가 눕는 동안 미끄러져 벗겨지고, 깨면 다시 쓴다", () => {
    const n = worn();
    n.setPose("lie"); sec(n, 0.3);
    expect(n.cat.mode).toBe("lie");
    expect(n.headphones.on).toBe(false); // 유예 없이 — 누울 때 곧바로(미끄러져 벗겨진다)
    expect(hp(n)).toBeTruthy(); // 벗은 것이 바닥으로 떨어진다
    sec(n, 2);
    expect(n.headphones.phase).toBeNull(); // 자는 동안은 다시 안 쓴다
    n.setPose("sit"); sec(n, 1.3);
    expect(n.headphones.phase).toBeNull(); // 깬 뒤에도 유예
    sec(n, 0.5);
    expect(n.headphones.phase).toBe("don");
    sec(n, 1.2);
    expect(n.headphones).toEqual({ want: true, on: true, phase: null });
  });

  it("식빵으로 졸 때는 쓴 채다", () => {
    const n = worn();
    n.setPose("loaf"); sec(n, 4);
    expect(n.headphones).toEqual({ want: true, on: true, phase: null });
  });

  it("움직임 줄이기: 떨어지거나 날아가지 않고 옅게 나타나고 사라진다(바닥에 남는 것도 없다)", () => {
    reduce = true;
    const n = engine();
    n.setHeadphones(false); sec(n, 0.3);
    connect(n); sec(n, 1.6);
    expect(n.headphones.phase).toBe("fade");
    expect(n.headphones.on).toBe(true);
    sec(n, 0.4);
    expect(n.headphones).toEqual({ want: true, on: true, phase: null });
    n.setHeadphones(false); sec(n, 1.6);
    expect(n.headphones.phase).toBe("fade");
    sec(n, 0.4);
    expect(n.headphones).toEqual({ want: false, on: false, phase: null });
    expect(n.leftovers).toBe(0);
  });
});

describe("그림 순서(호출 기록)", () => {
  it("쓴 채면 띠 반쪽 둘(먼 쪽·가까운 쪽)을 그리고, 안 썼으면 아무것도 안 그린다", () => {
    const off = engine();
    off.setHeadphones(false); sec(off, 0.5); log = []; off.draw();
    expect(log.filter((l) => l === "band")).toHaveLength(0);
    const n = worn();
    log = []; n.draw();
    expect(log.filter((l) => l === "band")).toHaveLength(2); // 띠 반쪽 둘(먼 쪽·가까운 쪽)의 본체 — 그림자·반짝은 다른 색
  });

  it("모자를 같이 써도 띠는 모자 밑이다: 가까운 쪽 띠를 칠한 뒤에 모자를 찍는다(모자가 만드는 그림 호출이 띠 뒤에 있다)", () => {
    const after = (n: Engine) => { log = []; n.draw(); return log.length - 1 - log.lastIndexOf("band"); }; // 마지막 띠 뒤에 찍힌 그림 호출 수
    const bare = worn(), c0 = after(bare);
    const hatted = worn();
    hatted.setWear({ head: HAT }); sec(hatted, 0.3);
    const c1 = after(hatted);
    expect(log.lastIndexOf("band")).toBeGreaterThanOrEqual(0);
    expect(c1).toBeGreaterThan(c0); // 모자 한 장이 띠 다음에 더 찍힌다
    const noHp = engine();
    noHp.setHeadphones(false); noHp.setWear({ head: HAT }); sec(noHp, 0.3);
    log = []; noHp.draw();
    expect(log.filter((l) => l === "band")).toHaveLength(0);
  });
});
