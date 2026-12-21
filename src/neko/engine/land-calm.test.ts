// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createNeko, type NekoController } from "./neko-engine";

/**
 * 닿은 뒤 멈칫(사용자 2026-12-21: "네코 착지할 때, 살짝 고개 까딱이면서 터는 거 모션 별로야" → "털고 까딱이는 걸 빼고 멈칫만"):
 * 사뿐히·점프·떨어짐으로 닿으면 몸을 살짝 낮췄다가 되튐 없이 곧바로 일어난다(머리가 위아래로 까딱이지 않고, 귀를 털지 않고, 눈을 찡그리지 않는다).
 * 구르기·짠·엉덩방아·히어로와 잡혔다 놓인 뒤 그루밍은 그대로
 */
type Sp = { x: number };
type Cat = {
  x: number; y: number; vy: number; mode: string; modeT: number; fly: unknown; head: { y: number }; afterGrab: boolean; dropH: number; calm: number; blinkT: number; hardLand?: boolean;
  landFx?: { kind: string } | null; crouch: Sp; squash: Sp; lid: Sp; pupilSize: Sp; ears: Sp[];
};
type Engine = NekoController & { step(n: number): void; draw(): void; readonly S: number; readonly floorY: number; readonly cat: Cat };
type Row = { f: number; mode: string; hy: number; crouch: number; squash: number; lid: number; ps: number; ear: number; calm: number };
let now = 0, reduce = true;
beforeEach(() => {
  now = 1000; reduce = true;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  // 움직임 줄이기로 숨쉬기(몸이 천천히 부풀었다 가라앉는 것)를 끈다 — 되튐만 남겨 잰다(이때 착지는 늘 사뿐히). 다른 착지 시험은 끈다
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
  n.cat.blinkT = 1e9; // 깜빡임(눈꺼풀이 잠깐 닫힘)이 눈 찡그림 재기에 섞이지 않게
  return n;
}
/** 시작시켜 닿은 첫 스텝부터 secs 초까지 스텝마다(f = 닿은 뒤 스텝 수, 120/초) */
function landing(n: Engine, go: (n: Engine) => void, secs = 1.2): Row[] {
  go(n);
  const out: Row[] = [];
  let t0 = -1;
  for (let i = 0; i < 120 * 30; i++) {
    n.step(1); now += 1000 / 120; if (i % 10 === 0) n.draw();
    const c = n.cat;
    if (t0 < 0 && c.mode === "land") t0 = i;
    if (t0 < 0) continue;
    out.push({ f: i - t0, mode: c.mode, hy: (c.head.y - n.floorY) / n.S, crouch: c.crouch.x, squash: c.squash.x, lid: c.lid.x, ps: c.pupilSize.x, ear: Math.max(...c.ears.map((e) => e.x)), calm: c.calm });
    if (i - t0 >= 120 * secs) break;
  }
  return out;
}
const soft = (ride: string, why: "down" | "back" = "down") => (n: Engine) => { expect(n.devFly(ride, why, "soft")).toBe(true); };
const fall = (h: number) => (n: Engine) => { const c = n.cat; c.y -= h * n.S; c.vy = 0; c.mode = "fall"; };
/** 가장 낮아진 뒤 다시 내려간 최대 폭(y 는 아래가 +): 0 이면 낮았다가 올라오기만 했다 */
function redip(rows: Row[], secs = 0.5): number {
  const ys = rows.filter((r) => r.f <= 120 * secs).map((r) => r.hy);
  const low = ys.indexOf(Math.max(...ys));
  let min = Infinity, worst = 0;
  for (const y of ys.slice(low)) { min = Math.min(min, y); worst = Math.max(worst, y - min); }
  return worst;
}
const idleAt = (rows: Row[]) => rows.find((r) => r.mode !== "land")!.f / 120;

describe("닿은 뒤 멈칫", { timeout: 120_000 }, () => {
  test.each([["chute", "down"], ["balloons", "down"], ["wings", "back"]] as const)("사뿐히(%s %s): 한 번 낮아졌다 되튐 없이 올라오고, 귀를 털거나 눈을 찡그리지 않고, 0.3초 안에 idle", (ride, why) => {
    const rows = landing(yard(), soft(ride, why));
    expect(redip(rows)).toBeLessThan(0.5); // 머리가 위아래로 까딱이지 않는다(예전엔 0.7~1.4)
    expect(Math.max(...rows.map((r) => r.lid))).toBeLessThan(0.05); // 눈을 감았다 뜨지 않는다(예전엔 0.35)
    expect(Math.max(...rows.map((r) => r.ps))).toBeGreaterThan(1.1); // 눈동자가 조금 커졌다
    expect(rows[rows.length - 1].ps).toBeLessThan(1.05); // 돌아온다
    const e0 = rows[0].ear;
    expect(Math.max(...rows.filter((r) => r.f < 36).map((r) => Math.abs(r.ear - e0)))).toBeLessThan(0.4); // 귀가 털리지 않는다
    expect(idleAt(rows)).toBeGreaterThan(0.29);
    expect(idleAt(rows)).toBeLessThan(0.36);
  });

  test("점프·떨어짐: 낮췄다가 되튐 없이 일어나고, 0.35초 안에 idle", () => {
    const rows = landing(yard(), fall(100));
    expect(Math.max(...rows.filter((r) => r.f < 60).map((r) => r.hy)) - rows[0].hy).toBeGreaterThan(3); // 낮아진다(멈칫이 보인다)
    expect(redip(rows)).toBeLessThan(0.5); // 예전엔 4
    expect(Math.max(...rows.map((r) => r.lid))).toBeLessThan(0.05);
    expect(idleAt(rows)).toBeLessThan(0.36);
  });

  test("세게 떨어지면 더 낮고 조금 더 오래(무게감) — 그래도 되튐은 없다", () => {
    const light = landing(yard(), fall(100)), hard = landing(yard(), fall(320));
    expect(Math.max(...hard.map((r) => r.crouch))).toBeGreaterThan(Math.max(...light.map((r) => r.crouch)) * 1.5);
    expect(Math.min(...hard.map((r) => r.squash))).toBeLessThan(Math.min(...light.map((r) => r.squash)) - 0.03);
    expect(idleAt(hard)).toBeGreaterThan(0.45); // 웅크린 채 조금 더 버틴다(hardLand)
    expect(redip(hard)).toBeLessThan(0.5); // 예전엔 6.8
    const slow = (rows: Row[]) => rows.find((r) => r.f > 12 && r.squash > 0.97)!.f; // 거의 펴지는 때
    expect(slow(hard)).toBeGreaterThan(slow(light)); // 더 천천히 일어난다
  });

  test("멈칫은 닿은 뒤 한동안만: 1초 안에 평소 스프링으로 돌아간다", () => {
    const rows = landing(yard(), fall(100), 1.2);
    expect(rows[0].calm).toBeGreaterThan(0.6);
    expect(rows[rows.length - 1].calm).toBe(0);
  });

  test("픽셀 모드를 켜고 그려도 같다: 예외 없이, 되튐 없이", () => {
    const n = yard();
    n.setPixel(true);
    const rows = landing(n, soft("balloons"));
    expect(redip(rows)).toBeLessThan(0.5);
    expect(idleAt(rows)).toBeLessThan(0.36);
    const fell = landing((() => { const m = yard(); m.setPixel(true); return m; })(), fall(320));
    expect(redip(fell)).toBeLessThan(0.5);
  });

  test("구르기·짠·엉덩방아·히어로 착지는 그대로: 멈칫 길을 안 탄다", () => {
    reduce = false; // 움직임 줄이기면 다섯 가지가 아니라 사뿐히만이다
    for (const kind of ["hero", "bump", "tada"]) {
      const n = yard();
      const rows = landing(n, (e) => { expect(e.devFly("chute", "down", kind)).toBe(true); }, 0.4);
      expect(rows[2].calm, kind).toBe(0);
      expect(n.cat.landFx?.kind, kind).toBe(kind);
    }
  });

  test("잡혔다 놓인 뒤 착지(그루밍으로 이어진다)도 그대로: 눈을 가늘게 뜨는 것까지 예전 길", () => {
    reduce = false;
    const n = yard();
    const rows = landing(n, (e) => { const c = e.cat; c.afterGrab = true; c.dropH = 40; c.y -= 100 * e.S; c.vy = 0; c.mode = "fall"; }, 0.25);
    expect(rows[2].calm).toBe(0);
    expect(Math.max(...rows.map((r) => r.lid))).toBeGreaterThan(0.3);
  });
});
