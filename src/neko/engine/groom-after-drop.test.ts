// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createNeko, type NekoController } from "./neko-engine";

/**
 * 잡았다 놓인 뒤의 머쓱한 그루밍(사용자 결정 2026-12-18: 몸 털기를 빼고 고양이스러운 그루밍). 개발자 칸의 흉내(devDrop)로 세 상황을 만든다:
 * 가볍게(한 번만 핥음) · 높이(겁: 멈칫이 길고 한 번만, 꼬리 내림) · 자주(화: 핥지 않고 외면, 꼬리 세워 부풀림). 그림은 안 본다(jsdom) — 자세 값과 흐름
 */
type Pose = { ear?: number; lid?: number; dy?: number; tt?: number; look?: unknown } | null;
type Tidy = { kind: string; licks: number; total: number; freeze: number; glance: number };
type Engine = NekoController & {
  step(n: number): void; draw(): void; readonly floorY: number;
  readonly cat: { mode: string; modeT: number; x: number; dropH: number; shakeRot: number; tidy: Tidy | null; actP: Pose; tailEp: { key: string } | null };
};

let t = 1000;
beforeEach(() => {
  t = 1000;
  vi.spyOn(performance, "now").mockImplementation(() => t);
  vi.spyOn(Math, "random").mockReturnValue(0.5);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("devicePixelRatio", 2);
  vi.stubGlobal("Path2D", class { constructor() { return new Proxy(this, { get: () => () => {} }); } });
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (t, k: string) => k in t ? t[k]
      : /ImageData$/.test(k) ? (...n: number[]) => ({ data: new Uint8ClampedArray(4 * n.slice(-2).reduce((a, b) => a * Math.max(1, b), 1)).fill(255) })
      : /Gradient$/.test(k) ? () => ({ addColorStop() {} })
      : k === "measureText" ? () => ({ width: 10 }) : k === "createPattern" ? () => ({ setTransform() {} })
      : k === "getTransform" ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 })
      : () => {},
    set: (t, k: string, v) => { t[k] = v; return true; },
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
  HTMLCanvasElement.prototype.setPointerCapture = () => {};
  HTMLCanvasElement.prototype.releasePointerCapture = () => {};
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });


function engine() {
  const cv = document.createElement("canvas");
  cv.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: 640, bottom: 320, width: 640, height: 320, toJSON() {} });
  const n = createNeko(cv, { wander: false }) as Engine;
  n.pause(); n.step(120); n.draw();
  return n;
}
/** 떨어뜨려 내려앉아 그루밍이 시작될 때까지(모드 shake) */
function dropped(kind: "light" | "high" | "often", dropH?: number) {
  const n = engine();
  expect(n.devDrop(kind)).toBe(true);
  if (dropH != null) n.cat.dropH = dropH;
  for (let i = 0; i < 4000 && n.cat.mode !== "shake"; i++) { n.step(1); if (i % 8 === 0) n.draw(); }
  expect(n.cat.mode).toBe("shake");
  return n;
}
/** 그루밍이 끝날 때까지 자세를 모은다 */
function run(n: Engine) {
  const poses: { t: number; p: NonNullable<Pose> }[] = [], x0 = n.cat.x, rots: number[] = [];
  for (let i = 0; i < 1200 && n.cat.mode === "shake"; i++) {
    n.step(1); if (i % 4 === 0) n.draw();
    if (n.cat.mode === "shake" && n.cat.actP) poses.push({ t: n.cat.modeT, p: { ...n.cat.actP } });
    rots.push(n.cat.shakeRot);
  }
  return { poses, x0, rots, moved: Math.abs(n.cat.x - x0) };
}
const at = (r: ReturnType<typeof run>, t: number) => r.poses.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a)).p;

describe("놓인 뒤 그루밍", () => {
  it("가볍게 놓으면: 멈칫(귀 눕고 눈 큼) → 곧바로 한 번 핥고(눈 감김·고개 숙임, 눈을 딴 데로 돌리지 않는다) → 꼬리 탁탁. 몸을 털지 않는다(회전 없음)·발은 그 자리", () => {
    const n = dropped("light"), T = n.cat.tidy!;
    expect(T).toMatchObject({ kind: "calm", licks: 1 });
    const r = run(n);
    expect(n.cat.mode).not.toBe("shake");
    expect(r.rots.every((v) => v === 0)).toBe(true); // 몸 전체를 흔들던 털기 회전은 없다
    expect(r.moved).toBeLessThan(1); // 발을 붙인 채
    const freeze = at(r, 0.1), bow = at(r, T.freeze + T.licks * 0.27 * 0.5);
    expect(T.glance).toBe(0); // 멈칫 다음이 바로 핥기(사용자 지시 2026-12-18)
    expect(freeze.ear!).toBeGreaterThan(0.25); // 귀가 눕는다
    expect(freeze.lid!).toBeLessThan(0.05); // 눈이 크다
    expect(freeze.dy!).toBeGreaterThan(0.3); // 몸을 낮춘다
    expect(r.poses.every((s) => !s.p.look)).toBe(true); // 눈을 딴 데로 돌리는 사이 동작이 없다
    expect(bow.lid!).toBeGreaterThan(0.6); // 핥는 동안 눈이 감긴다
    expect(bow.tt!).toBeGreaterThan(0.4); // 고개를 어깨·가슴 쪽으로 숙인다
    expect(n.cat.tailEp?.key).toBe("thump");
  });

  it("높이서 떨어졌으면(겁): 멈칫이 더 길고 몸을 더 낮추고 한 번만 핥으며 꼬리를 멈칫부터 내린다", () => {
    const light = dropped("light"), high = dropped("high");
    const a = light.cat.tidy!, b = high.cat.tidy!;
    expect(b).toMatchObject({ kind: "fear", licks: 1 });
    expect(b.freeze).toBeGreaterThan(a.freeze * 2);
    expect(high.cat.tailEp?.key).toBe("down"); // 시작부터
    const rl = run(light), rh = run(high);
    expect(at(rh, 0.3).dy!).toBeGreaterThan(at(rl, 0.15).dy!);
    expect(high.cat.tailEp?.key).toBe("down");
  });

  it("자주 잡혔으면(화): 핥지 않고 귀를 젖힌 채 외면하며 꼬리를 세워 부풀린다", () => {
    const n = dropped("often"), T = n.cat.tidy!;
    expect(T).toMatchObject({ kind: "angry", licks: 0 });
    expect(n.cat.tailEp?.key).toBe("angry");
    const r = run(n);
    expect(Math.max(...r.poses.map((s) => s.p.lid ?? 0))).toBeLessThan(0.3); // 눈을 감고 핥지 않는다
    expect(Math.max(...r.poses.map((s) => s.p.tt ?? 0))).toBeLessThan(0.25); // 고개를 숙이지 않는다
    expect(at(r, 0.3).ear!).toBeGreaterThan(0.5);
    expect(at(r, 0.5).look).toBeTruthy(); // 홱 외면
    expect(n.cat.tailEp?.key).toBe("angry");
  });

  it("핥는 횟수: 아주 가볍게 1 · 조금 높으면 2 · 보통 3(겁은 늘 1)", () => {
    expect(dropped("light", 10).cat.tidy!.licks).toBe(1);
    expect(dropped("light", 40).cat.tidy!.licks).toBe(2);
    expect(dropped("light", 100).cat.tidy!.licks).toBe(3);
    expect(dropped("high").cat.tidy!.licks).toBe(1);
  });

  it("그루밍 동안 감독이 보낸 활동은 끝난 뒤에 시작한다(도중에 끊지 않는다)", () => {
    const n = dropped("light");
    n.act("groom");
    expect(n.cat.mode).toBe("shake"); // 끊기지 않았다
    expect(n.activity).toBeNull();
    for (let i = 0; i < 1200 && n.cat.mode === "shake"; i++) { n.step(1); if (i % 4 === 0) n.draw(); }
    for (let i = 0; i < 30; i++) n.step(1);
    expect(n.activity).toBe("groom");
  });
});
