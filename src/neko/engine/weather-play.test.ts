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
const wp = vi.hoisted(() => ({ on: false, props: [] as { key: string; x: number; y: number }[], logProps: false }));
vi.mock("./weather-play.js", async (orig) => {
  const m = await orig<Record<string, unknown>>();
  const wrap = (f: (...a: unknown[]) => unknown, k: string) => (...a: unknown[]) => {
    if (k === "drawProp" && wp.logProps) { const q = a[1] as { key: string; x: number; y: number }; wp.props.push({ key: q.key, x: q.x, y: q.y }); }
    wp.on = true; try { return f(...a); } finally { wp.on = false; }
  };
  return Object.fromEntries(Object.entries(m).map(([k, v]) => [k, typeof v === "function" && k.startsWith("draw") ? wrap(v as never, k) : v]));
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

describe("눈사람 소품 달기(사용자 2026-12-17)", { timeout: 60_000 }, () => {
  type SnowProps = { nose: number; tilt: number; arm: number[]; scarf?: boolean; stones?: number[] };
  type SnowAct = Act & { sprops: SnowProps | null; pp: Record<string, number>; took: Record<string, number>; queue: string[]; carry: string | null; side: number; pi: number };
  /** 다 쌓고 끝날 때까지 돌리며 단계가 바뀔 때마다·소품이 달릴 때마다·알릴 때를 모은다(한 스텝 = 1/120 초) */
  function run(where: "world" | "room") {
    const n = engine(where), stages: string[] = [], planted: string[] = [], emitted: { props?: SnowProps }[] = [];
    let at = { deco: 0, emit: 0 }, carried: (string | null)[] = [], frames = 0;
    const snap = { atEmit: null as { pp: string[]; stage: string } | null };
    n.on("snowman" as never, ((e: { props?: never }) => { emitted.push(e); at.emit = frames; const A = n.cat.act as unknown as SnowAct; snap.atEmit = { pp: Object.keys(A.pp), stage: A.stage! }; }) as never);
    n.setWeather(SNOW); n.act("snowman");
    let last = "";
    const done = until(n, () => {
      frames++;
      const A = n.cat.act as unknown as SnowAct | null;
      if (A?.key === "snowman") {
        if (A.stage !== last) { stages.push(A.stage!); last = A.stage!; if (A.stage === "fetch" && !at.deco) at.deco = frames; }
        for (const k of Object.keys(A.pp ?? {})) if (!planted.includes(k)) planted.push(k);
        if (A.stage === "carry" && !carried.includes(A.carry)) carried.push(A.carry);
      }
      return n.activity === null && n.cat.act === null;
    }, 180 * 60);
    return { n, stages, planted, emitted, at, atEmit: snap.atEmit, done, carried };
  }

  /** 한 눈사람에 달린 소품의 심부름 차례: 가지 → 돌 단추(하나씩) → 당근 → (목도리) → 모자 */
  const order = (p: SnowProps) => ["arms", ...(p.stones ?? []).map((_, i) => "st" + i), "nose", ...(p.scarf ? ["scarf"] : []), "hat"];

  it("마당: 소품(가지 팔 둘·돌 단추 2~3·당근 코·가끔 목도리·모자)을 하나씩 물어다 단다 — 물어 오기→곁으로→던져 달기를 소품마다, 가지→돌→당근→목도리→모자 차례로", () => {
    const { stages, planted, carried, emitted, done } = run("world");
    expect(done).toBe(true);
    const p = emitted[0].props!, queue = order(p), i = stages.indexOf("fetch");
    expect(i).toBeGreaterThan(stages.indexOf("deco")); // 꾸민 다음에
    expect(stages.slice(i, i + 4 * queue.length)).toEqual(Array.from({ length: queue.length }, () => ["fetch", "take", "carry", "plant"]).flat()); // 심부름 한 번씩(가지는 둘을 한 번에, 돌은 하나씩)
    expect(stages.indexOf("look")).toBeGreaterThan(i + 4 * queue.length - 1); // 다 단 뒤에 물러나 바라본다
    expect(carried).toEqual(queue);
    expect(planted).toHaveLength(queue.length + 1); // 가지가 둘이다
    expect(planted.slice(0, 2).sort()).toEqual(["arm0", "arm1"]);
    expect(planted.slice(2)).toEqual(queue.slice(1));
  });

  it("목도리·돌 개수는 눈사람마다 만들 때 한 번 정해진다(고르는 무게·횟수 제한 없이): 동전이 한쪽이면 목도리를 두르고 돌 둘, 다른 쪽이면 목도리 없이 돌 셋", () => {
    const made = (r: number) => {
      const n = engine("world");
      vi.mocked(Math.random).mockReturnValue(r);
      n.setWeather(SNOW); n.act("snowman"); n.step(1);
      return (n.cat.act as unknown as SnowAct).sprops!;
    };
    expect(made(0.1)).toMatchObject({ scarf: true, stones: [0.1, 0.1] });
    expect(made(0.9)).toMatchObject({ scarf: false, stones: [0.9, 0.9, 0.9] });
  });

  it("눈사람마다 만들 때 한 번 정해지는 겉모습: 돌 단추 2~3개(돌마다 0~1 수), 목도리를 둘렀나. 같은 눈사람 안에선 그대로(알린 모양 = 쌓은 모양)", () => {
    const seen = { scarf: new Set<boolean>(), stones: new Set<number>() };
    for (let k = 0; k < 4; k++) {
      const n = engine("world");
      n.setWeather(SNOW); n.act("snowman"); n.step(1);
      const A = n.cat.act as unknown as SnowAct, p0 = JSON.stringify(A.sprops);
      const p = A.sprops!;
      expect(typeof p.scarf).toBe("boolean");
      expect([2, 3]).toContain(p.stones!.length);
      expect(p.stones!.every((x) => x >= 0 && x < 1)).toBe(true);
      seen.scarf.add(p.scarf!); seen.stones.add(p.stones!.length);
      n.step(120 * 60);
      expect(JSON.stringify((n.cat.act as unknown as SnowAct | null)?.sprops ?? A.sprops)).toBe(p0);
    }
  });

  it("마당: 알릴 때 소품 모양(당근 쪽·모자 기울기·팔 각도)을 같이 알리고, 그때는 소품이 다 달려 있고 바라보는 중이다", () => {
    const { emitted, atEmit, done } = run("world");
    expect(done).toBe(true);
    expect(emitted).toHaveLength(1);
    const p = emitted[0].props!;
    expect([-1, 1]).toContain(p.nose);
    expect(Number.isFinite(p.tilt)).toBe(true);
    expect(p.arm).toHaveLength(2);
    expect(p.arm.every((a) => a > 0.2 && a < 1)).toBe(true);
    expect(typeof p.scarf).toBe("boolean");
    expect([2, 3]).toContain(p.stones!.length);
    expect(atEmit!.pp.sort()).toEqual(["arm0", "arm1", "hat", "nose", ...(p.scarf ? ["scarf"] : []), ...p.stones!.map((_, i) => "st" + i)].sort());
    expect(atEmit!.stage).toBe("look");
  });

  it("소품은 갑자기 나타나거나 순간이동하지 않는다: 더미는 위에서 떨어져 닿고, 물면 입으로 옮겨 가고, 던지면 날아가 붙는다 — 모든 소품의 그린 자리가 프레임마다 이어진다", () => {
    const n = engine("world");
    n.setWeather(SNOW); n.act("snowman");
    wp.props = []; wp.logProps = true;
    const series: Record<string, { x: number; y: number; frame: number; face: number }[]> = {};
    let frame = 0;
    const done = until(n, () => {
      frame++;
      if (frame % 2 === 0) { wp.props = []; n.draw(); const face = (n.cat as unknown as { face: number }).face; for (const q of wp.props) (series[q.key] ??= []).push({ x: q.x, y: q.y, frame, face }); }
      return n.activity === null && n.cat.act === null;
    }, 180 * 120);
    wp.logProps = false;
    expect(done).toBe(true);
    expect(Object.keys(series).length).toBeGreaterThanOrEqual(6); // 가지 둘·돌 둘 이상·당근·모자(+목도리)
    for (const key of Object.keys(series)) {
      const s = series[key];
      expect(s.length).toBeGreaterThan(100);
      let worst = 0;
      for (let i = 1; i < s.length; i++) if (s[i].frame - s[i - 1].frame === 2 && s[i].face === s[i - 1].face) worst = Math.max(worst, Math.hypot(s[i].x - s[i - 1].x, s[i].y - s[i - 1].y)); // 연속한 그림 사이(고양이가 몸을 돌리는 순간은 머리가 같이 뒤집히니 뺀다)
      expect(worst, key).toBeLessThan(14); // 1/60 초에 14px(초속 840) 넘게 건너뛰지 않는다 — 던지는 가장 빠른 순간이 10px 쯤
      // 처음엔 바닥 위 높은 데서 시작해(위에서 떨어진다) 바닥에 닿는다
      expect(s[0].y, key).toBeLessThan(n.floorY - 40 * n.S);
      expect(Math.max(...s.slice(0, 200).map((p) => p.y)), key).toBeGreaterThan(n.floorY - 8 * n.S);
    }
  });

  it("당근은 네코가 서 있는 쪽을 본다(눈사람이 네코를 바라본다)", () => {
    const n = engine("world");
    n.setWeather(SNOW); n.act("snowman");
    n.step(1);
    const A = n.cat.act as unknown as SnowAct;
    expect(A.sprops!.nose).toBe(A.side);
  });

  it("방·거실: 소품은 안 단다(쏙 들어가 안 남는 눈사람 — 예전 그대로)", () => {
    const { stages, emitted, done } = run("room");
    expect(done).toBe(true);
    expect(emitted).toEqual([]);
    expect(stages).not.toContain("fetch");
    expect(stages).not.toContain("plant");
  });

  it("소품을 다는 중에(알리기 전) 끊기면 남지 않는다 — 예전처럼 쏙 들어가고 마당엔 아무것도 안 알린다", () => {
    const n = engine("world"), got: unknown[] = [];
    n.on("snowman" as never, ((e: unknown) => got.push(e)) as never);
    n.setWeather(SNOW); n.act("snowman");
    expect(until(n, () => (n.cat.act as unknown as SnowAct | null)?.stage === "plant", 180 * 120)).toBe(true);
    n.setWeather(RAIN);
    expect(n.activity).toBeNull();
    expect(got).toEqual([]);
    expect(n.leftovers).toBeGreaterThan(0); // 쏙 들어가는 중
    n.step(240);
    expect(n.leftovers).toBe(0);
  });

  it("다 쌓은 뒤 소품 달기는 심부름 한 번에 4.2초 안쪽(+마무리) — 엔진 한 스텝은 1/120 초", () => {
    const { at, emitted, done } = run("world");
    expect(done).toBe(true);
    const trips = order(emitted[0].props!).length, sec = (at.emit - at.deco) / 120;
    expect(sec).toBeLessThan(4.2 * trips + 2);
    expect(sec).toBeGreaterThan(2.2 * trips); // 물어 오고 달아 주는 동작이 눈에 보일 만큼은 걸린다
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
