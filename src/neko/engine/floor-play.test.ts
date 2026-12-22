// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createNeko, type NekoActivity, type NekoController } from "./neko-engine";

/**
 * 바닥 놀이는 내려앉은 뒤에(사용자 신고 2026-12-22): 청소기를 타던 네코를 창 위로 던지면, 잡힌 채·공중에서 다시 온 청소기 타기가
 * 바닥에 청소기를 꺼내 놓고 시작해 창에 내려앉은 몸이 바닥 청소기로 순간이동했다. 잡힘·공중·놓인 뒤 그루밍 동안 온 바닥 놀이는 기다렸다가 시작하고,
 * 창 위면 가장자리에서 뛰어내린 뒤 시작한다
 */
type Cat = { x: number; y: number; vx: number; vy: number; face: number; mode: string; hopDir: number; perch: { id: string } | null; pendingAct: string | null; fly: { why: string } | null;
  act: { key: string; on?: boolean; stage?: string } | null; head: { x: number; y: number }; scruff: { vx: number; vy: number } };
type Engine = NekoController & { step(n: number): void; draw(): void; readonly floorY: number; readonly S: number; readonly cat: Cat };
const DT_MS = 1000 / 120, FLOOR = 840, TOP = { id: "w1", win: 2, x0: 300, x1: 1100, y: 500 };
let now = 0;
beforeEach(() => {
  now = 1000;
  vi.spyOn(performance, "now").mockImplementation(() => now);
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
  let seed = 9;
  vi.spyOn(Math, "random").mockImplementation(() => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function yard(tops: (typeof TOP)[] = [TOP]) {
  Object.assign(window, { innerWidth: 1400, innerHeight: 900 });
  const cv = document.createElement("canvas");
  const n = createNeko(cv, { transparent: true, world: true, scale: 1 }) as Engine;
  n.setGround(FLOOR); n.setWander(false); n.setChase(false); n.setPerches({ tops, walls: [] }); n.step(240);
  const c = n.cat, log: (string | null)[] = [], bad = { jump: 0, at: "", perched: 0 };
  n.on("activity", (a) => log.push(a));
  /** 한 스텝씩: 몸이 한 스텝에 가장 크게 튄 거리, 창 위에 있는데 청소기가 나와 있던 스텝 수 */
  const run = (steps: number, until?: () => boolean) => {
    for (let i = 0; i < steps; i++) {
      const x = c.x, y = c.y, m = c.mode;
      n.step(1); now += DT_MS; if (i % 4 === 0) n.draw();
      const d = Math.hypot(c.x - x, c.y - y);
      if (m !== "grabbed" && d > bad.jump) { bad.jump = d; bad.at = `${m}>${c.mode} ${c.act?.key}`; }
      if (c.perch && c.act?.key === "vacuum") bad.perched++;
      if (until?.()) return true;
    }
    return false;
  };
  const point = (type: string, x: number, y: number) => (type === "pointerdown" ? cv : window).dispatchEvent(Object.assign(new MouseEvent(type, { clientX: x, clientY: y, bubbles: true }), { pointerId: 1, pointerType: "mouse" }));
  const move = (x: number, y: number) => { cv.dispatchEvent(Object.assign(new MouseEvent("pointermove", { clientX: x, clientY: y, bubbles: true }), { pointerId: 1, pointerType: "mouse" })); };
  const grab = () => { point("pointerdown", c.head.x, c.head.y); now += 200; move(c.head.x, c.head.y - 20); run(4); expect(c.mode).toBe("grabbed"); };
  const carry = (x: number, y: number) => { move(x, y); run(150); };
  const drop = (vx = 0, vy = 0) => { c.scruff.vx = vx / 0.85; c.scruff.vy = vy / 0.85; cv.dispatchEvent(Object.assign(new MouseEvent("pointerup", { clientX: c.x, clientY: c.y, bubbles: true }), { pointerId: 1, pointerType: "mouse" })); };
  return { n, c, log, bad, run, grab, carry, drop };
}
/** 날씨 놀이는 맞는 날씨라야 이어진다 */
const weather = (y: Yard, k: string) => y.n.setWeather(k === "raindrop" ? { kind: "rain", leaves: false } : k === "snowcatch" || k === "snowman" ? { kind: "snow", leaves: false } : { kind: "clear", leaves: true });
type Yard = ReturnType<typeof yard>;
/** 청소기를 타다가 잡혀 창 위쪽에 들려 있다 */
const held = (y: Yard) => { y.n.act("vacuum"); y.run(400); expect(y.c.act?.on).toBe(true); y.grab(); y.carry(700, 330); y.log.length = 0; };
/** 몸이 안 튀고(가장 빠른 떨어짐도 한 스텝 20px 안), 창 위에선 청소기가 안 나오고, 결국 바닥에서 탄다 — 시작은 한 번 */
function ridesOnFloor(y: Yard) {
  expect(y.run(120 * 30, () => !!y.c.act?.on && !y.c.perch)).toBe(true);
  y.run(240);
  expect(y.bad.jump, y.bad.at).toBeLessThan(20);
  expect(y.bad.perched).toBe(0);
  expect(y.log.filter((a) => a === "vacuum")).toHaveLength(1);
  expect(y.c.act).toMatchObject({ key: "vacuum", on: true });
}

describe("바닥 놀이는 내려앉은 뒤에", { timeout: 60_000 }, () => {
  test("잡힌 채 온 청소기: 창에 내려 그루밍하고 뛰어내린 뒤 바닥에서 탄다", () => {
    const y = yard(); held(y);
    y.n.act("vacuum"); y.run(20);
    expect(y.c.act).toBeNull();
    y.drop();
    let groomed = false;
    y.run(600, () => (groomed ||= y.c.mode === "shake", y.c.hopDir !== 0));
    expect(groomed).toBe(true);
    ridesOnFloor(y);
  });

  test("던져 올라가는 중·떨어지는 중·창 위에서 온 것도 같다", () => {
    for (const when of ["up", "down", "land", "perch"] as const) {
      const y = yard(); held(y);
      y.drop(0, when === "up" ? -500 : 0);
      y.run(when === "up" ? 6 : when === "down" ? 3 : 600, () => (when === "land" ? y.c.mode === "land" : when === "perch" && y.c.mode === "idle"));
      y.n.act("vacuum");
      ridesOnFloor(y);
    }
  });

  test("세게 던져 날아 돌아오는 중에 온 것: 다 날아 내려앉은 뒤 시작한다", () => {
    const y = yard(); held(y);
    y.drop(1300, -500);
    expect(y.run(240, () => y.c.fly?.why === "back")).toBe(true);
    y.run(20); y.n.act("vacuum"); y.run(10);
    expect(y.c.fly).toBeTruthy(); expect(y.c.act).toBeNull();
    ridesOnFloor(y);
  });

  test("바닥에 내리면 그 자리에서 시작한다(창 없음)", () => {
    const y = yard([]); held(y);
    y.n.act("vacuum"); y.drop();
    ridesOnFloor(y);
  });

  test("기다리는 동안 다른 놀이·없음이 오면 마지막 것", () => {
    const a = yard(); held(a);
    a.n.act("vacuum"); a.drop(); a.run(3); a.n.act("butterfly");
    a.run(120 * 12);
    expect(a.c.act?.key).toBe("butterfly"); expect(a.log).not.toContain("vacuum");
    const b = yard(); held(b);
    b.n.act("vacuum"); b.drop(); b.run(600, () => b.c.mode === "shake"); b.n.act(null);
    b.run(120 * 12);
    expect(b.c.act).toBeNull(); expect(b.log).not.toContain("vacuum"); expect(b.c.perch?.id).toBe("w1");
    const d = yard(); held(d); // 그루밍 중에 온 것 뒤에, 다시 잡힌 동안 온 것이 마지막
    d.drop(); d.run(600, () => d.c.mode === "shake"); d.n.act("yarn"); d.grab(); d.n.act("vacuum"); d.drop();
    ridesOnFloor(d); expect(d.log).not.toContain("yarn");
  });

  test("뛰어내리러 가다 창이 사라져도 놀이는 안 사라진다", () => {
    const y = yard(); held(y);
    y.n.act("vacuum"); y.drop();
    y.run(1200, () => y.c.mode === "walk" && !!y.c.perch);
    y.n.setPerches({ tops: [], walls: [] });
    ridesOnFloor(y);
  });

  const FLOOR_PLAYS: NekoActivity[] = ["butterfly", "yarn", "vacuum", "giftplay", "chase", "wand", "sulk", "snowcatch", "raindrop", "leafchase", "snowman", "climb"];
  test("다른 바닥 놀이도 잡힌 채·공중에서 오면 안 튀고, 창 위에서 하지 않는다", () => {
    for (const k of FLOOR_PLAYS) for (const when of ["held", "air"] as const) {
      const y = yard(); weather(y, k); y.grab(); y.carry(700, 330);
      if (when === "held") y.n.act(k);
      y.drop(0, when === "air" ? -400 : 0); y.run(4);
      if (when === "air") y.n.act(k);
      let on = 0, began = false;
      y.run(120 * 14, () => { began ||= !!y.c.act; if (y.c.perch && y.c.act) on++; return false; });
      expect(y.bad.jump, `${k} ${when} ${y.bad.at}`).toBeLessThan(20);
      expect(on, `${k} ${when}`).toBe(0); expect(began, `${k} ${when}`).toBe(true);
    }
  });

  test("잡아도 이어지는 놀이(공·나비·낙엽)를 하다 창 위로 던져도 뛰어내려 바닥에서 잇는다", () => {
    for (const k of ["yarn", "butterfly", "leafchase"] as NekoActivity[]) {
      const y = yard(); weather(y, k); y.n.act(k); y.run(200); y.grab(); y.carry(700, 330);
      const A = y.c.act; expect(A?.key, k).toBe(k);
      y.drop(); expect(y.run(600, () => !!y.c.perch), k).toBe(true);
      expect(y.run(120 * 20, () => !y.c.perch && y.c.mode === "idle"), k).toBe(true);
      expect(y.c.act, k).toBe(A);
      expect(y.bad.jump, `${k} ${y.bad.at}`).toBeLessThan(20);
    }
  });

  test("던져져 다른 모니터로 넘어가도 받아 둔 놀이를 그 모니터 바닥에서 시작한다", () => {
    const y = yard([]); held(y);
    y.n.act("vacuum"); y.drop(200, -300); y.run(6);
    y.n.shiftWorld(-1400, 0, FLOOR); y.c.x += 1400; y.n.setPerches({ tops: [TOP], walls: [] }); y.bad.jump = 0;
    ridesOnFloor(y);
  });

  test("방: 캣타워 위에 놓아도 발판에서 청소기로 튀지 않고 내려와서 탄다", () => {
    const y = yard([]), cv = document.createElement("canvas");
    cv.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: 700, bottom: 420, width: 700, height: 420, toJSON() {} });
    const n = createNeko(cv, { wander: false }) as Engine; n.setChase(false);
    n.setFurniture([{ id: "t", kind: "cattower", at: "sidebar", slot: 0 }]); n.step(240);
    const p = (type: string, x: number, yy: number) => cv.dispatchEvent(Object.assign(new MouseEvent(type, { clientX: x, clientY: yy }), { pointerId: 1, pointerType: "mouse" }));
    const box = (n as unknown as { furniture: { box: { x: number; y: number; w: number } }[] }).furniture[0]?.box;
    const tx = box ? box.x + box.w / 2 : 120;
    p("pointerdown", n.cat.head.x, n.cat.head.y); now += 200;
    for (let i = 0; i < 200; i++) { p("pointermove", tx, 60); n.step(1); now += DT_MS; }
    expect(n.cat.mode).toBe("grabbed");
    n.act("vacuum"); p("pointerup", tx, 60);
    let jump = 0, perched = 0, sat = false;
    for (let i = 0; i < 120 * 25 && !(n.cat.act?.on); i++) {
      const { x, y: yy } = n.cat; n.step(1); now += DT_MS;
      jump = Math.max(jump, Math.hypot(n.cat.x - x, n.cat.y - yy)); if (n.cat.perch) { sat = true; if (n.cat.act) perched++; }
    }
    expect(sat).toBe(true); expect(n.cat.act?.on).toBe(true); expect(jump).toBeLessThan(20); expect(perched).toBe(0); y.n.destroy();
  });
});
