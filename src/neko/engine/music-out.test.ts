// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createNeko, type NekoController } from "./neko-engine";

/**
 * 음악이 나오는 곳(사용자 결정 2026-12-16): 이어폰이면 차분히 고개를 까딱이며 듣고, 스피커면 신나서 몸을 흔들며 둘레로 음표가 퐁퐁.
 * 듣는 중에 바뀌면 1.5초 그대로일 때 모습만 바뀐다(활동은 다시 시작하지 않는다). 움직임 줄이기면 흔들기가 작고 음표가 적다.
 * 헤드폰은 이 활동 몫이 아니다(2026-12-17 — 이어폰이 연결된 동안 늘 쓴다: headphones-wear.test). 그림은 안 본다(jsdom) — 소품·효과·자세 값만
 */
type Act = { key: string; spk?: boolean; props: unknown[] };
type Engine = NekoController & {
  step(n: number): void; draw(): void; readonly leftovers: number;
  readonly cat: { mode: string; act: Act | null; side: Act | null; actP: { tt?: number; tilt?: number; add?: { tt?: number; tilt?: number } } | null };
  debug: { edges(): { items: { what: string }[] } };
};

let reduce = false;
beforeEach(() => {
  reduce = false;
  vi.spyOn(Math, "random").mockReturnValue(0.5);
  vi.stubGlobal("matchMedia", () => ({ get matches() { return reduce; }, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("devicePixelRatio", 2);
  vi.stubGlobal("Path2D", class { constructor() { return new Proxy(this, { get: () => () => {} }); } });
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (t, k: string) => k in t ? t[k]
      : /ImageData$/.test(k) ? (...n: number[]) => ({ data: new Uint8ClampedArray(4 * n.slice(-2).reduce((a, b) => a * Math.max(1, b), 1)).fill(255) })
      : /Gradient$/.test(k) ? () => ({ addColorStop() {} })
      : k === "measureText" ? () => ({ width: 10 }) : k === "createPattern" ? () => ({ setTransform() {} })
      : k === "getTransform" ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) : () => {},
    set: (t, k: string, v) => { t[k] = v; return true; },
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function engine() {
  const cv = document.createElement("canvas");
  cv.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: 640, bottom: 320, width: 640, height: 320, toJSON() {} });
  const n = createNeko(cv, { wander: false }) as Engine;
  n.setChase(false); n.pause(); n.step(120);
  return n;
}
/** 몇 초 동안 떠오른 음표 수(그때그때 떠 있는 것의 최댓값) */
const notes = (n: Engine, secs: number) => {
  let max = 0;
  for (let i = 0; i < 120 * secs; i++) { n.step(1); max = Math.max(max, n.debug.edges().items.filter((e) => e.what === "note").length); }
  return max;
};

describe("음악이 나오는 곳", () => {
  it("기본(호스트가 알리기 전)과 이어폰: 차분히 듣는다 — 헤드폰 소품은 활동에 없다(쓰고 벗기는 setHeadphones)", () => {
    const n = engine();
    n.act("music"); n.step(60);
    expect(n.cat.act!.spk).toBe(false);
    expect(n.cat.act!.props).toHaveLength(0);
    n.setMusicOut("earbuds"); n.step(1);
    expect(n.cat.act!.spk).toBe(false);
    expect(n.cat.act!.props).toHaveLength(0);
  });

  it("스피커: 헤드폰 없이 몸을 흔들고(고개 까딱·앞뒤 흔들기) 둘레로 음표가 자주 퐁퐁", () => {
    const ear = engine();
    ear.act("music");
    const earNotes = notes(ear, 4);
    const n = engine();
    n.setMusicOut("speaker"); n.act("music");
    const spkNotes = notes(n, 4);
    expect(n.cat.act!.spk).toBe(true);
    expect(n.cat.act!.props).toHaveLength(0);
    expect(spkNotes).toBeGreaterThan(earNotes);
    let tilt = 0, tt = 0;
    for (let i = 0; i < 240; i++) { n.step(1); tilt = Math.max(tilt, Math.abs(n.cat.actP?.tilt ?? 0)); tt = Math.max(tt, n.cat.actP?.tt ?? 0); }
    expect(tilt).toBeGreaterThan(0.03);
    expect(tt).toBeGreaterThan(0.15);
  });

  it("듣는 중에 바뀌면(1.5초 그대로일 때) 모습만 바뀐다: 곁들임이면 몸 흔들기 ↔ 까딱, 헤드폰은 건드리지 않는다", () => {
    const n = engine();
    n.mix("music"); n.step(60);
    n.setMusicOut("earbuds"); // 처음 알린 값은 바로
    expect(n.cat.side!.props).toHaveLength(0);
    n.setMusicOut("speaker"); n.step(60);
    expect(n.cat.side!.spk).toBe(false); // 유예 중
    n.step(150);
    expect(n.side).toBe("music");
    expect(n.cat.side!.spk).toBe(true);
    expect(n.cat.side!.props).toHaveLength(0);
    let add = 0;
    for (let i = 0; i < 240; i++) { n.step(1); add = Math.max(add, n.cat.actP?.add?.tt ?? 0); }
    expect(add).toBeGreaterThan(0.1); // 곁들임으로도 크게 까딱
    n.setMusicOut("earbuds"); n.step(200);
    expect(n.cat.side!.spk).toBe(false);
    n.mix(null); n.step(120);
    expect(n.leftovers).toBe(0);
  });

  it("움직임 줄이기: 스피커여도 흔들기가 작고 음표가 적다(없진 않다)", () => {
    const full = engine();
    full.setMusicOut("speaker"); full.act("music");
    const fullNotes = notes(full, 6);
    reduce = true;
    const calm = engine();
    calm.setMusicOut("speaker"); calm.act("music");
    const calmNotes = notes(calm, 6);
    let tt = 0;
    for (let i = 0; i < 240; i++) { calm.step(1); tt = Math.max(tt, calm.cat.actP?.tt ?? 0); }
    expect(calmNotes).toBeGreaterThan(0);
    expect(calmNotes).toBeLessThan(fullNotes);
    expect(tt).toBeLessThan(0.15);
  });
});
