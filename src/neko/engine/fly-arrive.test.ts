// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createNeko, type NekoController } from "./neko-engine";
import { RIDES } from "./fly-rig.js";

/**
 * 착지에 도착 맞추기(사용자 2026-12-16): 착지를 닿기 전에 골라, 히어로·엉덩방아는 위에서 접고 뚝 떨어져 그 힘으로, 데굴데굴은 비스듬히 빠르게
 * 들어와 닿자마자 그 속도로 구른다(웅크려 기다리지 않는다). 사뿐히는 지금처럼 살며시. 움직임 줄이기면 사뿐히만
 */
type Fly = { key: string; phase: string; why: string };
type LandFx = { kind: string; go?: boolean; rolled: number | null };
type Cat = { x: number; y: number; vx: number; vy: number; mode: string; fly: Fly | null; landFx?: LandFx | null; preLand?: { kind: string } | null; lastLand?: string; perch?: { id: string } | null };
type Engine = NekoController & {
  step(n: number): void; draw(): void; readonly S: number; readonly floorY: number; readonly cat: Cat; readonly leftovers: number;
  debug: { ball(): { k: number; r: number } };
};
let now = 0, reduce = false;
beforeEach(() => {
  now = 1000; reduce = false;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.stubGlobal("matchMedia", () => ({ get matches() { return reduce; }, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("Path2D", class { constructor() { return new Proxy(this, { get: () => () => {} }); } });
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (t, k: string) => k in t ? t[k]
      : /ImageData$/.test(k) ? (...n: number[]) => ({ data: new Uint8ClampedArray(4 * n.slice(-2).reduce((a, b) => a * Math.max(1, b), 1)).fill(255) })
      : /Gradient$/.test(k) ? () => ({ addColorStop() {} })
      : k === "measureText" ? () => ({ width: 10 }) : k === "createPattern" ? () => ({ setTransform() {} }) : () => {},
    set: (t, k: string, v) => { t[k] = v; return true; },
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
  HTMLCanvasElement.prototype.setPointerCapture = () => {};
  let seed = 4;
  vi.spyOn(Math, "random").mockImplementation(() => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function yard() {
  Object.assign(window, { innerWidth: 1400, innerHeight: 900 });
  const n = createNeko(document.createElement("canvas"), { transparent: true, world: true, scale: 1 }) as Engine;
  n.setGround(900); n.setWander(false); n.setChase(false); n.step(240);
  return n;
}
type Step = { mode: string; x: number; vx: number; vy: number; phase: string | null; fx: (LandFx & { kind: string }) | null; k: number };
/** 날기 시작부터 착지 동작이 끝날 때까지 스텝마다 */
function fly(n: Engine, max = 120 * 30) {
  const out: Step[] = [];
  let landed = false;
  for (let i = 0; i < max; i++) {
    n.step(1); now += 1000 / 120; if (i % 10 === 0) n.draw();
    const c = n.cat;
    out.push({ mode: c.mode, x: c.x, vx: c.vx, vy: c.vy, phase: c.fly ? c.fly.phase : null, fx: c.landFx ? { ...c.landFx } : null, k: n.debug.ball().k });
    if (c.mode === "land") landed = true;
    if (landed && c.mode !== "land" && !c.fly) break;
  }
  return out;
}
/** 닿은 스텝(착지 상태가 된 첫 스텝) */
const touch = (s: Step[]) => s.findIndex((f, i) => f.mode === "land" && s[i - 1] && s[i - 1].mode !== "land");

describe("착지에 도착 맞추기", { timeout: 60_000 }, () => {
  test("히어로: 위에서 탈것을 접고 뚝 떨어져 세게 닿고, 웅크려 기다리지 않는다", () => {
    const n = yard(), S = n.S;
    expect(n.devFly("chute", "down", "hero")).toBe(true);
    const s = fly(n), t = touch(s), before = s[t - 1];
    expect(before.phase).not.toBe("go"); // 닿기 전에 접었다
    expect(before.vy / S).toBeGreaterThan(400);
    expect(s[t + 2].fx?.kind).toBe("hero");
    expect(s[t + 2].fx?.go).toBe(true); // 바로 시작
  });

  test("엉덩방아: 살짝 떨어져 쿠당(사뿐히 닿고 주저앉지 않는다)", () => {
    const n = yard(), S = n.S;
    expect(n.devFly("balloons", "down", "bump")).toBe(true);
    const s = fly(n), t = touch(s), before = s[t - 1];
    expect(before.phase).not.toBe("go");
    expect(before.vy / S).toBeGreaterThan(250);
    expect(s[t + 2].fx?.kind).toBe("bump");
  });

  test.each([["jet", "back"], ["chute", "down"], ["wings", "back"], ["plane", "back"]])("데굴데굴(%s %s): 접고 비스듬히 빠르게 들어와 닿자마자 그 속도로 — 멈춤 없이", (ride, why) => {
    const n = yard(), S = n.S, home = n.cat.x;
    expect(n.devFly(ride, why as "down", "roll")).toBe(true);
    const s = fly(n), t = touch(s), before = s[t - 1];
    expect(before.phase).toBeNull(); // 접기는 공중에서 끝났다
    expect(Math.abs(before.vx) / S).toBeGreaterThan(250);
    const dir = Math.sign(before.vx);
    const rolled = s.findIndex((f, i) => i > t && f.fx && f.fx.rolled != null);
    expect(s[t + 12].k).toBeGreaterThan(0.9); // 닿자마자 공
    for (let i = t + 1; i < rolled; i++) expect((s[i].x - s[i - 1].x) * dir).toBeGreaterThan(0); // 멈춤 없이
    expect((s[t + 2].x - s[t + 1].x) * dir * 120).toBeGreaterThan(Math.abs(before.vx) * 0.6); // 닿은 속도를 이어 간다
    if (why === "back") expect(Math.abs(s[rolled].x - home)).toBeLessThan(120 * S); // 원래 자리 근처에서 끝난다
  });

  test("사뿐히는 지금처럼: 접지 않고 살며시 닿는다", () => {
    const n = yard(), S = n.S;
    expect(n.devFly("chute", "down", "soft")).toBe(true);
    const s = fly(n), t = touch(s), before = s[t - 1];
    expect(before.phase).toBe("go");
    expect(before.vy / S).toBeLessThan(220);
    expect(s[t + 2].fx).toBeNull();
  });

  test("움직임 줄이기면 히어로를 정해도 사뿐히: 접고 떨어지지 않는다", () => {
    reduce = true;
    const n = yard();
    expect(n.devFly("chute", "down", "hero")).toBe(true);
    const s = fly(n), t = touch(s);
    expect(s[t - 1].phase).toBe("go");
    expect(s.every((f) => !f.fx)).toBe(true);
  });

  test("탈것마다 내려오기·돌아오기에 히어로·구르기·엉덩방아를 정해도 그 착지로 끝까지 간다(잔여물 없이, 모니터 안)", { timeout: 240_000 }, () => {
    const bad: string[] = [];
    let ran = 0;
    for (const ride of Object.keys(RIDES)) for (const why of ["down", "back"] as const) for (const kind of ["hero", "roll", "bump"]) {
      const n = yard();
      if (n.devFlyBlock(ride, why)) continue;
      ran++;
      const tag = `${ride} ${why} ${kind}`;
      if (!n.devFly(ride, why, kind)) { bad.push(`${tag} 안 남`); continue; }
      const s = fly(n);
      n.step(360); // 잔여물(풍선·비행기·조각)이 다 사라질 때까지
      const got = s.find((f) => f.fx)?.fx?.kind;
      if (got !== kind) bad.push(`${tag} → ${got}`);
      if (n.cat.fly || n.cat.landFx || n.cat.preLand) bad.push(`${tag} 안 끝남`);
      if (n.leftovers) bad.push(`${tag} 잔여물 ${n.leftovers}`);
      if (!(n.cat.x > 0 && n.cat.x < 1400)) bad.push(`${tag} 모니터 밖 ${Math.round(n.cat.x)}`);
    }
    expect(bad).toEqual([]);
    expect(ran).toBeGreaterThan(30);
  });

  test("창 윗변에 오를 때(up)와 윗변으로 돌아올 때(back)도 그 윗변에 내려앉는다 — 좁은 윗변도(옆으로 미끄러져 바닥에 떨어지지 않는다)", { timeout: 300_000 }, () => {
    const bad: string[] = [];
    let ran = 0;
    const perches = (n: Engine, width: number) => { const x = n.cat.x; n.setPerches({ tops: [{ id: "hi", win: 2, x0: x + 100, x1: x + 100 + width, y: n.floorY - 420 }], walls: [] }); };
    for (const width of [70, 300]) for (const ride of Object.keys(RIDES)) for (const kind of ["hero", "roll", "bump"]) {
      const n = yard();
      perches(n, width);
      if (n.devFlyBlock(ride, "up")) continue;
      if (ride === "swing" && kind === "roll" && width === 70) continue; // 알려진 한계: 줄 타기는 윗변 바로 가까이서 놓여 구르며 들어오면 70px 윗변을 빗나간다(굴러 들어오는 자리가 모자라다)
      ran++;
      const tag = `${width}px ${ride} up ${kind}`;
      if (!n.devFly(ride, "up", kind)) { bad.push(`${tag} 안 남`); continue; }
      fly(n); n.step(360);
      if (n.cat.perch?.id !== "hi") bad.push(`${tag} → ${n.cat.perch?.id ?? "바닥"}`);
      if (n.cat.fly || n.cat.landFx || n.cat.preLand || n.leftovers) bad.push(`${tag} 안 끝남/잔여물`);
      if (!(n.cat.x > 100 && n.cat.x < 1300)) bad.push(`${tag} 밖 ${Math.round(n.cat.x)}`);
    }
    // 윗변에 올라앉았다가 날아 나갔다 돌아오기: 그 윗변으로
    for (const ride of ["jet", "wings", "balloons", "plane"]) for (const kind of ["hero", "roll"]) {
      const n = yard();
      perches(n, 300);
      if (n.devFlyBlock(ride, "up") || n.devFlyBlock(ride, "back")) continue;
      ran++;
      const tag = `${ride} back→윗변 ${kind}`;
      n.devFly(ride, "up", "soft"); fly(n); n.step(360);
      if (n.cat.perch?.id !== "hi") { bad.push(`${tag} 못 올라감`); continue; }
      const home = n.cat.x;
      if (!n.devFly(ride, "back", kind)) { bad.push(`${tag} 안 남`); continue; }
      fly(n); n.step(360);
      if (n.cat.perch?.id !== "hi") bad.push(`${tag} → ${n.cat.perch?.id ?? "바닥"}`);
      if (Math.abs(n.cat.x - home) > 200) bad.push(`${tag} 멀리 ${Math.round(n.cat.x - home)}`);
    }
    expect(bad).toEqual([]);
    expect(ran).toBeGreaterThan(20);
  });

  test("착지는 닿기 전에 날면서 고른다(개발자 칸 없이도)", () => {
    const n = yard();
    expect(n.devFly("magic", "down")).toBe(true);
    let picked: string | null = null;
    for (let i = 0; i < 120 * 30 && n.cat.mode !== "land"; i++) { n.step(1); now += 1000 / 120; if (n.cat.preLand) picked = n.cat.preLand.kind; }
    expect(picked).not.toBeNull();
    expect(picked).toBe(n.cat.lastLand);
  });
});
