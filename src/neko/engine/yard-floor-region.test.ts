// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createNeko, type NekoController } from "./neko-engine";
import type { NekoWeather } from "./weather-play";

/**
 * 마당 바닥 물건이 점프에 안 깜빡인다(사용자 2026-12-17 — 낙엽 쫓기에서 덮치려고 뛰면 바닥 낙엽이 사라졌다 나타났다):
 * 마당 캔버스는 고양이 둘레(600×440)만 그리고 영역이 고양이를 따라 움직이니, 뛰어오르면 영역 아래 끝이 바닥선 위로 떠 낙엽·털실·눈사람·선물·바닥 그림자가 잘렸다.
 * 날지 않을 땐 아래 끝이 바닥 밑 여유를 지키고(고양이 위로 머리 여유가 남는 만큼), 그래도 잘리는 높이에선 낙엽이 아래 끝 가까이에서 천천히 옅어진다
 */
type Cat = { x: number; y: number; mode: string; fly: { phase: string } | null; legs: { footW: number[] }[]; tail: { y: number }[] };
type Engine = NekoController & {
  step(n: number): void; draw(): void; readonly S: number; readonly floorY: number; readonly cat: Cat; readonly H: number;
  readonly region: { x: number; y: number; w: number; h: number }; readonly head: { x: number; y: number; r: number };
};
const LEAVES: NekoWeather = { kind: "clear", leaves: true }, SNOW: NekoWeather = { kind: "snow", leaves: false };
const FLOOR = 32, HEAD = 150; // 엔진 REGION_FLOOR · REGION_HEAD (S)

const leaf = vi.hoisted(() => ({ alpha: [] as number[] }));
vi.mock("./weather-play.js", async (orig) => {
  const m = await orig<Record<string, unknown>>();
  return { ...m, drawFallenLeaf: (...a: unknown[]) => { leaf.alpha.push(a[6] as number); return (m.drawFallenLeaf as (...b: unknown[]) => unknown)(...a); } };
});

beforeEach(() => {
  leaf.alpha = [];
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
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

/** 바닥선이 화면 맨 아래 가까이(H − 6)인 마당 — 앱의 기본 */
function yard() {
  Object.assign(window, { innerWidth: 1400, innerHeight: 900 });
  const n = createNeko(document.createElement("canvas"), { transparent: true, world: true, scale: 1 }) as Engine;
  n.setGround(894); n.setWander(false); n.setChase(false); n.step(240);
  return n;
}

describe("마당 영역과 바닥선", { timeout: 60_000 }, () => {
  test("낙엽 쫓기 덮치기 점프: 영역 아래 끝이 바닥 밑 여유를 지키고 낙엽은 한 번도 옅어지지 않는다", () => {
    const n = yard(), S = n.S;
    n.setWeather(LEAVES); n.act("leafchase");
    const stand = n.cat.y; // 서 있는 높이(아직 안 뛰었다)
    let jumps = 0, up = 0, minGap = Infinity;
    for (let i = 0; i < 120 * 40; i++) {
      n.step(1); n.draw();
      const c = n.cat, R = n.region;
      if (c.mode === "air") { jumps++; up = Math.max(up, stand - c.y); }
      minGap = Math.min(minGap, R.y + R.h - n.floorY);
    }
    expect(jumps).toBeGreaterThan(30); // 실제로 뛰었다
    expect(up).toBeGreaterThan(50 * S); // 이전엔 이만큼 오르면(영역 아래 끝이 바닥 위로 떴다) 잘렸다
    expect(minGap).toBeGreaterThanOrEqual(FLOOR * S - 0.5);
    expect(leaf.alpha.length).toBeGreaterThan(100);
    expect(Math.min(...leaf.alpha)).toBeGreaterThan(0.999); // 깜빡임 = 옅어졌다 돌아옴. 바닥이 화면 끝 가까이여도 옅어지지 않는다
  });

  test("고양이 머리 위 여유가 줄지 않는다(점프 꼭대기에서 귀가 영역 위에 안 잘린다)", () => {
    const n = yard(), S = n.S;
    n.setWeather(LEAVES); n.act("leafchase");
    let head = Infinity, room = Infinity;
    for (let i = 0; i < 120 * 40; i++) {
      n.step(1); n.draw();
      room = Math.min(room, n.cat.y - n.region.y);
      head = Math.min(head, n.head.y - n.region.y);
    }
    expect(room).toBeGreaterThanOrEqual(HEAD * S - 0.5);
    expect(head).toBeGreaterThan(60 * S); // 머리 중심 위로 귀·여유
  });

  test.each([["yarn", LEAVES], ["giftplay", LEAVES], ["snowcatch", SNOW], ["leafchase", LEAVES]] as const)("%s: 날지 않는 동안 바닥이 영역 안에 남거나(아래 끝 여유) 고양이 머리 여유가 한계다", (key, w) => {
    const n = yard(), S = n.S;
    n.setWeather(w); n.act(key);
    let bad = "";
    for (let i = 0; i < 120 * 40 && !bad; i++) {
      n.step(1); n.draw();
      const c = n.cat, R = n.region;
      if (c.fly) continue;
      const floorKept = R.y + R.h >= n.floorY + FLOOR * S - 0.5, headLimit = c.y - R.y <= HEAD * S + 0.5;
      if (!floorKept && !headLimit) bad = `${key} #${i} c.y=${c.y.toFixed(0)} bottom=${(R.y + R.h).toFixed(0)} floor=${n.floorY}`;
    }
    expect(bad).toBe("");
  });

  test("높이 오르면 영역이 고양이를 따라 올라가 머리가 잘리지 않는다(바닥을 놓친다 — 낙엽은 천천히 옅어진다)", () => {
    const n = yard(), S = n.S;
    const c = n.cat, dy = n.floorY - 420 * S - c.y; // 서 있는 고양이를 통째로 420S 위로(발·꼬리도 같이 — 영역은 가장 낮은 발·꼬리 끝도 본다)
    c.y += dy; for (const L of c.legs) L.footW[1] += dy; for (const p of c.tail) p.y += dy;
    n.draw();
    const R = n.region;
    expect(n.cat.y - R.y).toBeCloseTo(HEAD * S, 0);
    expect(R.y + R.h).toBeLessThan(n.floorY); // 바닥은 영역 밖
  });

  test("날 때(탈것)는 예전 그대로: 고양이 위로 영역의 70% 가 남는다", () => {
    const n = yard();
    expect(n.devFly("chute", "down", "soft")).toBe(true);
    let flew = 0, min = Infinity;
    for (let i = 0; i < 120 * 20; i++) {
      n.step(1); n.draw();
      if (!n.cat.fly) { if (flew) break; continue; }
      flew++;
      min = Math.min(min, n.cat.y - n.region.y);
    }
    expect(flew).toBeGreaterThan(60);
    expect(min).toBeGreaterThanOrEqual(0.7 * n.region.h - 1);
  });
  test("영역이 바닥을 놓칠 만큼 높이 오르면 낙엽은 아래 끝 가까이에서 천천히 옅어진다(뚝 사라지지 않는다)", () => {
    const n = yard(), S = n.S, c = n.cat;
    n.setWeather(LEAVES); n.act("leafchase"); n.step(120 * 3);
    let lifted = 0;
    const series: number[] = [];
    for (let up = 0; up <= 400; up += 4) { // 서 있는 고양이를 4S 씩 올려 가며 같은 낙엽의 투명도를 본다
      const dy = -up * S - lifted;
      c.y += dy; for (const L of c.legs) L.footW[1] += dy; for (const p of c.tail) p.y += dy; lifted += dy;
      leaf.alpha = []; n.draw();
      expect(leaf.alpha.length).toBeGreaterThan(0);
      series.push(Math.min(...leaf.alpha));
    }
    expect(series[0]).toBeGreaterThan(0.999);
    expect(series[series.length - 1]).toBeLessThan(0.001); // 아주 높이면 영역 밖이라 안 보인다
    expect(series.some((a) => a > 0.05 && a < 0.95)).toBe(true); // 중간 단계가 있다
    for (let i = 1; i < series.length; i++) { expect(series[i]).toBeLessThanOrEqual(series[i - 1] + 1e-9); expect(series[i - 1] - series[i]).toBeLessThan(0.3); } // 한 걸음(4S)에 크게 안 꺼진다
  });
});
