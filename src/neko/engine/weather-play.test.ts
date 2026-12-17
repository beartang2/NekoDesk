// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error node 타입은 앱 tsconfig 에 없다
import { readFileSync } from "node:fs";
import { createNeko, type NekoController } from "./neko-engine";
import { MIX } from "./activity-mix";
import { WEATHER_PLAYS, weatherPlays, type NekoWeather, type WeatherPlay } from "./weather-play";
import { SOLO_KEYS, soloBlock } from "../director/needs";
import { ONE_SHOT } from "../director/toolActivity";
import { ACT_LABEL } from "../actLabels";

/**
 * 날씨 놀이(사용자 결정 2026-12-15): 날씨마다 그 놀이만 혼자 놀기 후보에 들고(조건 — 무게 없이), 날씨를 모르면 하나도 없다.
 * 눈사람은 두세 단 쌓고 바라본 뒤 스스로 끝나 바닥에 안 남고, 천둥엔 상자에 숨었다 빼꼼한다. 그린 것은 그림판(마당 = 고양이 둘레,
 * 앱 패널 = 무대) 안에 있다 — 2D 그림 호출로 실제 찍힌 점으로 본다(pane-edge.test 와 같은 흉내). 폰(lite)은 입자가 더 적다
 */
type Bit = { x: number; y: number };
type Act = {
  key: string; ph?: string; stage?: string; levels?: number; glass?: boolean; own?: boolean;
  balls?: { on: boolean }[]; fl?: Bit[]; bits?: Bit[]; rain?: Bit[]; lv?: { pin: number }[]; pd?: { drops: Bit[] };
};
type Engine = NekoController & {
  step(n: number): void; draw(): void; readonly S: number; readonly floorY: number; readonly leftovers: number; readonly activities: string[];
  readonly cat: { x: number; mode: string; act: Act | null }; readonly region: { x: number; y: number };
  debug: { edges(): { pane: [number, number, number, number] } };
};
const SNOW: NekoWeather = { kind: "snow", leaves: false }, RAIN: NekoWeather = { kind: "rain", leaves: false };
const STORM: NekoWeather = { kind: "storm", leaves: false }, LEAVES: NekoWeather = { kind: "clear", leaves: true };

/** 날씨 소품 그림(weather-play.js 의 draw*) 안에서 칠한 것만 본다 — 고양이 몸(벽 가까이에서 뒤로 뻗은 꼬리 등)은 이 시험 몫이 아니다 */
const wp = vi.hoisted(() => ({ on: false }));
vi.mock("./weather-play.js", async (orig) => {
  const m = await orig<Record<string, unknown>>();
  const wrap = (f: (...a: unknown[]) => unknown) => (...a: unknown[]) => { wp.on = true; try { return f(...a); } finally { wp.on = false; } };
  return Object.fromEntries(Object.entries(m).map(([k, v]) => [k, typeof v === "function" && k.startsWith("draw") ? wrap(v as never) : v]));
});

let reduce = false, marks: { x: number; y: number; rx: number; ry: number; alpha: number }[] = [];
beforeEach(() => {
  reduce = false;
  vi.stubGlobal("matchMedia", () => ({ get matches() { return reduce; }, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("Path2D", class { constructor() { return new Proxy(this, { get: () => () => {} }); } });
  // 2D 그림 흉내: 변환·투명도를 따라가며 날씨 소품이 fill()/stroke() 로 칠한 경로의 점(원은 반지름까지)을 캔버스 픽셀로 모은다(clip 은 안 본다 — 더 엄하게)
  type M = [number, number, number, number, number, number];
  let m: M = [1, 0, 0, 1, 0, 0], alpha = 1, shadow = 0, path: { x: number; y: number; rx: number; ry: number }[] = [];
  const stack: { m: M; alpha: number; shadow: number }[] = [];
  const mul = (a: M, b: M): M => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
  const pt = (x: number, y: number, rx = 0, ry = rx) => {
    const k = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])), big = Math.max(rx, ry) * k;
    path.push({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5], rx: big, ry: big });
  };
  const paint = (p?: unknown) => { if (wp.on && (p === undefined || p === "evenodd") && alpha > 0.01 && !shadow) for (const q of path) marks.push({ ...q, alpha }); };
  const fns: Record<string, (...a: number[]) => void> = {
    setTransform: (...a) => { m = a.slice(0, 6) as M; }, resetTransform: () => { m = [1, 0, 0, 1, 0, 0]; },
    translate: (x, y) => { m = mul(m, [1, 0, 0, 1, x, y]); }, scale: (x, y) => { m = mul(m, [x, 0, 0, y, 0, 0]); },
    rotate: (a) => { m = mul(m, [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0]); },
    save: () => { stack.push({ m, alpha, shadow }); }, restore: () => { const s = stack.pop(); if (s) ({ m, alpha, shadow } = s); },
    beginPath: () => { path = []; }, moveTo: (x, y) => pt(x, y), lineTo: (x, y) => pt(x, y),
    quadraticCurveTo: (_a, _b, x, y) => pt(x, y), bezierCurveTo: (_a, _b, _c, _d, x, y) => pt(x, y),
    arc: (x, y, r) => pt(x, y, r), ellipse: (x, y, rx, ry) => pt(x, y, rx, ry),
    rect: (x, y, w, h) => { pt(x, y); pt(x + w, y + h); }, clip: () => { path = []; },
    fill: paint as never, stroke: paint as never,
  };
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (t, k: string) => k === "globalAlpha" ? alpha : k in fns ? fns[k] : k in t ? t[k]
      : /ImageData$/.test(k) ? (...n: number[]) => ({ data: new Uint8ClampedArray(4 * n.slice(-2).reduce((a, b) => a * Math.max(1, b), 1)).fill(255) })
      : /Gradient$/.test(k) ? () => ({ addColorStop() {} })
      : k === "measureText" ? () => ({ width: 10 }) : k === "createPattern" ? () => ({ setTransform() {} })
      : k === "getTransform" ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) : () => {},
    set: (t, k: string, v) => { if (k === "globalAlpha") alpha = v; else if (k === "shadowOffsetX") shadow = v; else t[k] = v; return true; },
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
  let seed = 11;
  vi.spyOn(Math, "random").mockImplementation(() => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

/** world: 마당(모니터 1400×900, 고양이 둘레만 그린다). room: 방(창 하나 — 커튼 열림) */
function engine(where: "world" | "room" | "stage", o: { lite?: boolean } = {}) {
  const cv = document.createElement("canvas");
  let n: Engine;
  if (where === "world") {
    Object.assign(window, { innerWidth: 1400, innerHeight: 900 });
    n = createNeko(cv, { transparent: true, world: true, scale: 1, ...o }) as Engine;
    n.setGround(840);
  } else {
    cv.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: 420, bottom: 300, width: 420, height: 300, toJSON() {} });
    n = createNeko(cv, { wander: false, ...o }) as Engine;
    if (where === "room") n.setRoomWindow("sidebar", true);
  }
  n.setWander(false); n.setChase(false); n.pause(); n.step(240);
  return n;
}
/** 될 때까지 한 스텝씩(못 되면 false) */
const until = (n: Engine, ok: () => boolean, max = 12000) => { for (let i = 0; i < max; i++) { if (ok()) return true; n.step(1); } return ok(); };

describe("날씨마다 그 놀이만", () => {
  it("표: 눈 → 눈송이·눈사람, 비 → 빗방울·나뭇잎 우산, 천둥 → 비 놀이 + 숨기, 낙엽 날 → 낙엽 쫓기, 모르면 없음", () => {
    expect(weatherPlays(SNOW)).toEqual(["snowcatch", "snowman"]);
    expect(weatherPlays(RAIN)).toEqual(["raindrop", "leafbrella"]);
    expect(weatherPlays(STORM)).toEqual(["raindrop", "leafbrella", "thunder"]);
    expect(weatherPlays(LEAVES)).toEqual(["leafchase"]);
    expect(weatherPlays({ kind: "snow", leaves: true })).toEqual(["snowcatch", "snowman", "leafchase"]);
    expect(weatherPlays({ kind: "clear", leaves: false })).toEqual([]);
    expect(weatherPlays(null)).toEqual([]);
  });

  it("혼자 놀기 목록(감독·neko.act)에 무게 없이 들고, 날씨가 맞을 때만 막히지 않는다", () => {
    const keys = Object.keys(WEATHER_PLAYS);
    const where = { hasGifts: false, towerOk: false, furniture: [], furnitureUses: [], lampWant: false };
    for (const k of keys) {
      expect(SOLO_KEYS).toContain(k);
      expect(ACT_LABEL[k]).toBeTruthy();
      expect((MIX as Record<string, { fills?: Record<string, number> }>)[k].fills).toEqual({ energy: 0, curiosity: 0, clean: 0, affection: 0 });
      expect(soloBlock(k, { ...where, weather: null })).toBe("날씨를 몰라");
      expect(soloBlock(k, where)).toBe("날씨를 몰라");
    }
    for (const w of [SNOW, RAIN, STORM, LEAVES]) {
      const ok = SOLO_KEYS.filter((k) => keys.includes(k) && !soloBlock(k, { ...where, weather: w }));
      expect(ok).toEqual(weatherPlays(w));
    }
    expect(soloBlock("snowman", { ...where, weather: RAIN })).toBe("지금 날씨엔 못 해");
    expect(soloBlock("draw", { ...where, weather: null })).toBeNull(); // 날씨 놀이가 아니면 날씨와 상관없다
    expect(ONE_SHOT.has("snowman")).toBe(true);
    expect(readFileSync("src/neko/director/needs.ts", "utf8")).not.toMatch(/snowman|thunder|leafchase/); // 감독에 놀이마다 적힌 무게·확률이 없다
  });

  it("엔진: 날씨를 모르면 시켜도 바로 접고, 날씨가 바뀌어 안 맞으면 하던 날씨 놀이를 접는다", () => {
    const n = engine("stage");
    for (const k of Object.keys(WEATHER_PLAYS)) expect(n.activities).toContain(k);
    n.act("snowcatch"); n.step(2);
    expect(n.activity).toBeNull();
    n.setWeather(SNOW); n.act("snowcatch"); n.step(240);
    expect(n.activity).toBe("snowcatch");
    n.setWeather(RAIN);
    expect(n.activity).toBeNull();
    n.act("leafbrella"); n.step(240);
    expect(n.activity).toBe("leafbrella");
    n.setWeather(null);
    expect(n.activity).toBeNull();
    n.step(120);
    expect(n.leftovers).toBe(0);
  });
});

describe("눈사람", { timeout: 60_000 }, () => {
  it.each(["world", "room"] as const)("%s: 눈덩이를 굴려 와 두세 단으로 쌓고, 바라본 뒤 스스로 끝나 쏙 — 바닥에 안 남는다", (where) => {
    const n = engine(where);
    n.setWeather(SNOW); n.act("snowman");
    let levels = 0, stacked = 0;
    const done = until(n, () => {
      const A = n.cat.act;
      if (A?.key === "snowman") { levels = A.levels!; stacked = A.balls!.filter((b) => b.on).length; }
      return n.activity === null;
    }, 120 * 60);
    expect(done).toBe(true);
    expect([2, 3]).toContain(levels);
    expect(stacked).toBe(levels);
    n.step(120);
    expect(n.leftovers).toBe(0);
  });
});

describe("눈사람은 마당에서 남는다(사용자 2026-12-17)", { timeout: 60_000 }, () => {
  /** 다 쌓고 끝날 때까지 돌리며 알린 것(snowman)과 쌓은 모습을 모은다 */
  function build(where: "world" | "room", w: NekoWeather) {
    const n = engine(where), got: { u: number; levels: number; rot: number[]; accent: string }[] = [], at: { spot: number; r: number[]; rot: number[] }[] = [];
    n.on("snowman" as never, ((e: { u: number; levels: number; rot: number[]; accent: string }) => {
      got.push(e);
      const A = n.cat.act as unknown as { spot: number; balls: { r: number; rot: number }[] };
      at.push({ spot: A.spot, r: A.balls.map((b) => b.r), rot: A.balls.map((b) => b.rot) });
    }) as never);
    n.setWeather(w); n.act("snowman");
    const done = until(n, () => n.activity === null && n.cat.act === null, 120 * 60);
    return { n, got, at, done };
  }

  it("마당: 다 쌓으면 자리(모니터 폭에서)와 단을 한 번 알리고, 끝나도 쏙 안 들어간다(선물 창이 같은 자리에 그린다)", () => {
    const { n, got, at, done } = build("world", SNOW);
    expect(done).toBe(true);
    expect(got).toHaveLength(1);
    expect([2, 3]).toContain(got[0].levels);
    expect(got[0].u).toBeCloseTo(at[0].spot / 1400, 6); // 모니터 폭 1400
    expect(got[0].u).toBeGreaterThan(0);
    expect(got[0].u).toBeLessThan(1);
    expect(at[0].r).toEqual([24, 18, 13].slice(0, got[0].levels).map((r) => r * n.S)); // 선물 창이 그릴 크기와 같다
    expect(got[0].rot).toEqual(at[0].rot); // 눈덩이마다 굴러 온 무늬도 같다 — 넘겨받을 때 반점이 안 튄다
    expect(got[0].rot).toHaveLength(got[0].levels);
    expect(got[0].rot.some((r) => r !== 0)).toBe(true); // 굴려 왔으니 0 이 아니다
    expect(got[0].accent).toMatch(/^#[0-9a-f]{6}$/i); // 꾸밈 색(엔진이 쓴 것)
    expect(n.leftovers).toBe(0); // 끝났는데 쏙 들어가는 소품이 없다
  });

  it("방·거실: 알리지 않고 끝나면 예전처럼 쏙 들어간다", () => {
    const { n, got, done } = build("room", SNOW);
    expect(done).toBe(true);
    expect(got).toEqual([]);
    expect(n.leftovers).toBeGreaterThan(0);
    n.step(120);
    expect(n.leftovers).toBe(0);
  });

  it("마당 12/20~25(xmas): 눈이 안 와도 끝까지 만든다. 그 표시가 없으면 맑은 날엔 바로 접는다", () => {
    const xmas = build("world", { kind: "clear", leaves: false, xmas: true });
    expect(xmas.done).toBe(true);
    expect(xmas.got).toHaveLength(1);
    const n = engine("world");
    n.setWeather({ kind: "clear", leaves: false }); n.act("snowman"); n.step(240);
    expect(n.activity).toBeNull();
    n.setWeather({ kind: "clear", leaves: false, xmas: true }); n.act("snowman"); n.step(240);
    expect(n.activity).toBe("snowman");
  });

  it("다 쌓고 바라보는 중에 끊겨도(날씨가 바뀌어도) 이미 알렸으니 남는다", () => {
    const n = engine("world"), got: unknown[] = [];
    n.on("snowman" as never, ((e: unknown) => got.push(e)) as never);
    n.setWeather(SNOW); n.act("snowman");
    expect(until(n, () => got.length > 0, 120 * 60)).toBe(true);
    expect(n.activity).toBe("snowman"); // 아직 바라보는 중
    n.setWeather(RAIN);
    expect(n.activity).toBeNull();
    expect(n.leftovers).toBe(0);
    expect(got).toHaveLength(1);
  });
});

describe("마당 눈사람 흘끗(사용자 2026-12-17)", { timeout: 60_000 }, () => {
  /** 한가한 고양이의 눈동자가 가장 멀리 간 정도 — 두리번(무작위 ±2.6)보다 멀리 가면 눈사람 쪽을 본 것이다 */
  function reach(u: number | null) {
    const n = engine("world"), pupil = (n.cat as unknown as { pupil: { x: number; y: number } }).pupil;
    if (u != null) n.setSnowman(u);
    let far = 0;
    for (let i = 0; i < 6000; i++) { n.step(1); far = Math.max(far, Math.hypot(pupil.x, pupil.y)); }
    return far;
  }
  it("눈사람이 이 모니터에 서 있으면 한가할 때 가끔 눈동자가 그쪽으로 가고, 없으면 두리번만 한다", () => {
    expect(reach(null)).toBeLessThan(3.2);
    expect(reach(0.05)).toBeGreaterThan(3.3);
  });
});

describe("천둥에 숨기", { timeout: 30_000 }, () => {
  it("방: 창이 번쩍이면(lightning) 쏙 숨었다가 눈만 빼꼼 → 얼굴을 쑥", () => {
    const n = engine("room");
    n.setWeather(STORM); n.act("thunder");
    expect(until(n, () => n.cat.mode === "act" && n.cat.act?.ph === "peek", 600)).toBe(true);
    expect(n.cat.act!.own).toBe(false); // 창이 있으면 먹구름 없이 창 번쩍임을 따른다
    n.step(120 * 3);
    expect(n.cat.act!.ph).toBe("face");
    n.lightning(); n.step(1);
    expect(n.cat.act!.ph).toBe("duck");
    n.step(120 * 1.7);
    expect(n.cat.act!.ph).toBe("peek");
  });

  it("마당: 창이 없으면 상자 위 작은 먹구름이 번쩍이고 그때 숨는다", () => {
    const n = engine("world");
    n.setWeather(STORM); n.act("thunder");
    expect(until(n, () => n.cat.mode === "act", 600)).toBe(true);
    expect(n.cat.act!.own).toBe(true);
    expect(until(n, () => n.cat.act!.ph === "duck", 120 * 8)).toBe(true);
    n.act(null); n.step(120);
    expect(n.leftovers).toBe(0);
  });
});

describe("그림판 안", { timeout: 60_000 }, () => {
  const PLAYS: [WeatherPlay, NekoWeather][] = [["snowcatch", SNOW], ["snowman", SNOW], ["raindrop", RAIN], ["leafbrella", RAIN], ["leafchase", LEAVES], ["thunder", STORM]];
  it.each(["world", "room"] as const)("%s: 날씨 놀이마다 그린 점이 그림판 밖으로 안 나간다(끝나고 쏙 들어갈 때까지)", (where) => {
    const bad: string[] = [];
    for (const [k, w] of PLAYS) {
      const n = engine(where);
      n.setWeather(w); n.act(k);
      let drew = 0;
      for (let i = 0; i < 120 * 14; i++) {
        n.step(1);
        if (i % 4) continue;
        marks = []; n.draw(); drew += marks.length;
        const [x0, x1, y0, y1] = n.debug.edges().pane, R = n.region, tol = 1;
        for (const q of marks) {
          const x = q.x + R.x, y = q.y + R.y;
          if (y > n.floorY - 30 * n.S && x - q.rx >= x0 - tol && x + q.rx <= x1 + tol && y - q.ry >= y0 - tol) continue; // 바닥 높이(발·그림자)는 아래 끝을 안 본다
          if (x - q.rx < x0 - tol || x + q.rx > x1 + tol || y - q.ry < y0 - tol || y + q.ry > y1 + tol) { bad.push(`${k} ${Math.round(x)},${Math.round(y)} r${q.rx.toFixed(1)}`); break; }
        }
        if (bad.length) break;
      }
      if (!drew && !(k === "thunder" && where === "room")) bad.push(`${k} 소품을 안 그렸다`); // 방의 천둥은 창이 번쩍인다(먹구름 없음)
      n.act(null);
      for (let i = 0; i < 180; i++) { n.step(1); marks = []; n.draw(); } // 낙엽은 바람에 날려 가며 1.2초에 옅어진다
      expect(n.leftovers).toBe(0);
    }
    expect(bad).toEqual([]);
  });
});

describe("입자 상한", { timeout: 60_000 }, () => {
  /** 놀이를 10초 돌리며 한꺼번에 떠 있던 입자 수의 최댓값 */
  const peak = (n: Engine, key: WeatherPlay, w: NekoWeather, of: (A: Act) => number) => {
    n.setWeather(w); n.act(key);
    let max = 0;
    for (let i = 0; i < 120 * 10; i++) { n.step(1); const A = n.cat.act; if (A?.key === key) max = Math.max(max, of(A)); }
    return max;
  };
  it("폰(lite)은 맥보다 적고, 움직임 줄이기는 더 적다", () => {
    const mac = peak(engine("world"), "leafbrella", RAIN, (A) => A.rain!.length);
    const phone = peak(engine("world", { lite: true }), "leafbrella", RAIN, (A) => A.rain!.length);
    reduce = true;
    const calm = peak(engine("world"), "leafbrella", RAIN, (A) => A.rain!.length);
    expect(mac).toBeLessThanOrEqual(9);
    expect(phone).toBeLessThan(mac);
    expect(calm).toBeLessThan(phone);
    reduce = false;
    expect(peak(engine("world", { lite: true }), "snowcatch", SNOW, (A) => A.fl!.length)).toBeLessThan(peak(engine("world"), "snowcatch", SNOW, (A) => A.fl!.length));
    expect(peak(engine("world", { lite: true }), "leafchase", LEAVES, (A) => A.lv!.length)).toBe(1);
  });

  it("방·거실의 빗방울·눈송이는 벽 창 유리에(창이 없으면 마당처럼 물웅덩이·둘레 눈송이)", () => {
    const room = engine("room");
    room.setWeather(RAIN); room.act("raindrop"); room.step(240);
    expect(room.cat.act!.glass).toBe(true);
    expect(room.cat.act!.bits!.length).toBeGreaterThan(0);
    const yard = engine("world");
    yard.setWeather(RAIN); yard.act("raindrop"); yard.step(240);
    expect(yard.cat.act!.glass).toBe(false);
    expect(yard.cat.act!.pd).toBeTruthy();
  });
});
