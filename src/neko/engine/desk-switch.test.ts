// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createNeko, type NekoController } from "./neko-engine";

/**
 * 마당: 데스크탑(Spaces)을 넘기면 네코는 제 데스크탑에 남고, 주인이 사라진 걸 알아채면 두리번 뒤 찾으러 온다(사용자 결정 2026-12-09).
 * 호스트(neko_screen.rs)가 고양이 창이 지금 데스크탑에 있는지 바뀔 때 setOwner, "seek" 를 받으면 창을 옮기고 arrive.
 * 알아채기는 상태로만(자는 중 → 깬 뒤, 활동 → 끝난 뒤, 토라짐 → 풀린 뒤, 한가함 → 3초 뒤) — 난수 없음.
 */
type Engine = NekoController & {
  step(n: number): void;
  readonly floorY: number;
  readonly carrying: boolean;
  readonly S: number;
  readonly W: number;
  readonly cat: { x: number; y: number; vy: number; mode: string; speed: number; face: number; perch: { win: number } | null; trot: boolean; seeking: boolean };
};

let now = 0;
beforeEach(() => {
  now = 1000;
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
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function yard(x: number): Engine {
  Object.assign(window, { innerWidth: 1710, innerHeight: 1112 });
  const n = createNeko(document.createElement("canvas"), { transparent: true, world: true, scale: 1 }) as Engine;
  n.setGround(1112); n.setWander(false); n.step(60);
  Object.assign(n.cat, { x });
  n.step(120);
  return n;
}
/** 걸어 들어오는 동안 가장 빠른 걸음과 끝난 자리 */
function walkIn(n: Engine, secs = 8) {
  let top = 0;
  for (let i = 0; i < secs * 60; i++) { n.step(2); top = Math.max(top, n.cat.speed); }
  return top;
}

/** 주인이 떠난 뒤 "seek" 가 올 때까지 걸린 초(안 오면 null). 호스트처럼 seek 가 오면 창을 옮겼다고 치고 arrive */
function waitSeek(n: Engine, secs: number, arrive = true) {
  let at: number | null = null, t = 0;
  const off = n.on("seek", () => { at ??= t; if (arrive) n.arrive(); });
  for (; t < secs && at === null; t += 1 / 60) n.step(2);
  off();
  return at;
}

test("한가하면 3초쯤 뒤 알아채 두리번(양쪽을 돌아봄)한 뒤 찾으러 온다 — 가까운 끝 밖에서 원래 자리 근처까지 종종걸음", () => {
  const n = yard(1400), labels: string[] = [];
  n.on("label", (l) => labels.push(l));
  n.setOwner(false);
  const faces = new Set<number>();
  for (let i = 0; i < 60 * 2.5; i++) n.step(2); // 2.5초: 아직 모른다
  expect(n.cat.seeking).toBe(false);
  let at: number | null = null, t = 2.5;
  n.on("seek", () => { at ??= t; n.arrive(); });
  for (; t < 8 && at === null; t += 1 / 60) { n.step(2); if (n.cat.seeking) faces.add(n.cat.face); }
  expect(at).toBeGreaterThan(3);
  expect(at).toBeLessThan(3 + 2.5);
  expect(faces.size).toBe(2); // 두리번
  expect(labels).toContain("주인 찾는 중");
  expect(n.cat.x).toBeGreaterThan(n.W); // 가까운(오른쪽) 끝 밖
  const top = walkIn(n);
  expect(Math.abs(n.cat.x - 1400)).toBeLessThan(30);
  expect(top).toBeGreaterThan(74 * n.S * 1.4); // 평소 걸음보다 빠르다 — 종종걸음
  expect(n.cat.trot).toBe(false);
});

test("자는 동안은 모르고, 깨면 알아챈다", () => {
  const n = yard(500);
  n.setPose("lie");
  n.step(240);
  n.setOwner(false);
  expect(waitSeek(n, 20, false)).toBeNull();
  n.setPose("stand");
  const at = waitSeek(n, 8, false);
  expect(at).not.toBeNull();
  expect(at!).toBeGreaterThan(3);
});

test("활동 중이면 끝나고 알아챈다", () => {
  const n = yard(500);
  n.act("typing");
  n.step(60);
  n.setOwner(false);
  expect(waitSeek(n, 15, false)).toBeNull();
  n.act(null);
  expect(waitSeek(n, 8, false)).not.toBeNull();
});

test("토라지면 풀릴 때까지 안 오고, 산책 중이면 돌아와서 알아챈다", () => {
  const n = yard(500);
  n.setSulk(true);
  n.setOwner(false);
  expect(waitSeek(n, 15, false)).toBeNull();
  n.setSulk(false);
  expect(waitSeek(n, 8, false)).not.toBeNull();
  const m = yard(500);
  m.setAway(true);
  m.setOwner(false);
  expect(waitSeek(m, 15, false)).toBeNull();
  m.setAway(false);
  expect(waitSeek(m, 10, false)).not.toBeNull();
});

test("빠른 질문으로 부르면 한가할 땐 기다리지 않는다(자고 있으면 그대로)", () => {
  const n = yard(500);
  n.setOwner(false);
  n.step(20);
  n.call();
  expect(waitSeek(n, 8, false)!).toBeLessThan(2.5); // 두리번만
  const m = yard(500);
  m.setPose("lie"); m.step(240);
  m.setOwner(false); m.call();
  expect(waitSeek(m, 10, false)).toBeNull();
});

test("주인이 먼저 돌아오면 두리번을 멈추고 그 자리에 그대로 있다", () => {
  const n = yard(700);
  n.setOwner(false);
  for (let i = 0; i < 60 * 3.5; i++) n.step(2); // 알아채 두리번 중
  expect(n.cat.seeking).toBe(true);
  n.setOwner(true);
  expect(n.cat.seeking).toBe(false);
  expect(waitSeek(n, 10)).toBeNull();
  expect(Math.abs(n.cat.x - 700)).toBeLessThan(5);
});

test("창 위에 있었으면 내려와 바닥으로 찾아오고, 입에 문 파일은 그대로 물고 온다", () => {
  const n = yard(700);
  n.setPerches({ tops: [{ id: "7:t0", win: 7, x0: 400, x1: 1000, y: 600 }], walls: [] });
  Object.assign(n.cat, { x: 700, y: 450, vy: 0, mode: "fall" });
  n.step(240);
  expect(n.cat.perch?.win).toBe(7);
  n.carry([{ id: "mouth:a", kind: "image", image: document.createElement("img") }]);
  n.setOwner(false);
  expect(waitSeek(n, 8)).not.toBeNull();
  n.setPerches({ tops: [], walls: [] }); // 새 데스크탑엔 그 창이 없다
  walkIn(n);
  expect(n.cat.perch).toBeNull();
  expect(n.floorY).toBe(1112);
  expect(Math.abs(n.cat.x - 700)).toBeLessThan(30);
  expect(n.carrying).toBe(true);
});

test("앉아 있었으면 찾아와 멈춘 뒤 다시 앉는다", () => {
  const n = yard(900);
  n.setPose("sit");
  n.step(240);
  n.setOwner(false);
  expect(waitSeek(n, 8)).not.toBeNull();
  walkIn(n, 10);
  expect(Math.abs(n.cat.x - 900)).toBeLessThan(30);
  expect(n.cat.mode).toBe("sit");
});

test("안 보이는 동안(그리기가 멈춤) advance 로 시간이 흐른다 — 그리는 중이면 아무것도 안 한다", () => {
  vi.spyOn(Date, "now").mockImplementation(() => now); // 마당은 벽시계로 지난 만큼 흐른다(yard-roam.test)
  const n = yard(500);
  n.setOwner(false);
  let seek = false;
  n.on("seek", () => { seek = true; });
  now += 1000; // 마지막으로 그린 지 오래 — 다른 데스크탑
  for (let i = 0; i < 60; i++) { n.advance(0.1); now += 100; }
  expect(seek).toBe(true);
});
