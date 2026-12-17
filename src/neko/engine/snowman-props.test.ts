// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FALL_AT, snowBalls, snowLayer, type SnowView } from "./snowman";
import { drawProp, drawSnowmanProps, propParts, propSpots, type PropPart, type SnowProps } from "./weather-play";

/** 눈사람 소품(사용자 2026-12-17): 나뭇가지 팔 둘·당근 코·작은 모자 — 붙는 자리, 자연 색/포인트 색, 녹을 때 떨어지는 차례, 부서질 때 같이 튀기 */
const PROPS: SnowProps = { nose: 1, tilt: 0.06, arm: [0.5, 0.36] };
const V: SnowView = { id: "a", u: 0.5, levels: 3, m: 1, rot: [0.4, 1.1, 2], props: PROPS, melting: false, W: 1000, H: 600, floorY: 560, scale: 1, accent: "#6a4fd3", dark: false };
const g = { W: 1000, floorY: 560, S: 1 };
const balls3 = snowBalls(V, g), balls2 = snowBalls({ ...V, levels: 2 }, g);
const COLS = { hat: "rgb(1,2,3)", hatLo: "rgb(4,5,6)", hatHi: "rgb(7,8,9)" };

let fills: string[] = [];
beforeEach(() => {
  fills = [];
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", () => {});
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (t, k: string) => (k in t ? t[k] : /Gradient$/.test(k) ? () => ({ addColorStop() {} }) : () => {}),
    set: (t, k: string, v) => { t[k] = v; if (k === "fillStyle" || k === "strokeStyle") fills.push(String(v)); return true; },
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("소품이 붙는 자리", () => {
  it("팔은 가운데 눈덩이 옆구리에서 바깥 위로(왼팔은 왼쪽·오른팔은 오른쪽), 당근은 머리 가운데에서 향한 쪽으로, 모자는 머리 꼭대기에", () => {
    const [bottom, mid, head] = balls3, s = propSpots(balls3, PROPS);
    expect(s.arm.map((a) => a.d)).toEqual([-1, 1]);
    expect(s.arm[0].x).toBeLessThan(mid.x - mid.r * 0.8);
    expect(s.arm[1].x).toBeGreaterThan(mid.x + mid.r * 0.8);
    for (const a of s.arm) expect(a.y).toBeLessThan(mid.y); // 옆구리 위쪽
    expect(s.nose.x).toBeGreaterThan(head.x); // nose 1 = 오른쪽
    expect(propSpots(balls3, { ...PROPS, nose: -1 }).nose.x).toBeLessThan(head.x);
    expect(Math.abs(s.nose.y - head.y)).toBeLessThan(head.r * 0.3); // 머리 가운데 높이
    expect(s.hat.y).toBeLessThan(head.y - head.r * 0.7); // 꼭대기
    expect(s.hat.r).toBe(head.r);
    expect(bottom.r).toBeGreaterThan(mid.r);
  });

  it("두 단이면 팔은 아래(큰) 눈덩이에 붙는다", () => {
    const [body, head] = balls2, s = propSpots(balls2, PROPS);
    expect(s.arm[0].x).toBeLessThan(body.x - body.r * 0.8);
    expect(s.arm[0].y).toBeGreaterThan(head.y); // 머리 아래
  });

  it("가지는 눈 속에 박혀 있다: 박힌 끝은 눈덩이 안쪽, 보이는 끝은 바깥. 눈덩이 안쪽은 가린다(cut) — 꽂힌 깊이", () => {
    const mid = balls3[1], arms = propParts(balls3, PROPS).filter((q) => q.kind === "twig"), s = propSpots(balls3, PROPS);
    expect(s.arm[0].dep).toBeGreaterThan(0);
    for (const q of arms) {
      const dx = Math.cos(q.ang!), dy = Math.sin(q.ang!), base = [q.x - (dx * q.len!) / 2, q.y - (dy * q.len!) / 2], tip = [q.x + (dx * q.len!) / 2, q.y + (dy * q.len!) / 2];
      expect(Math.hypot(base[0] - mid.x, base[1] - mid.y)).toBeLessThan(mid.r); // 박힌 끝은 눈 속
      expect(Math.hypot(tip[0] - mid.x, tip[1] - mid.y)).toBeGreaterThan(mid.r * 1.5); // 보이는 끝은 바깥
      expect(q.cut).toEqual({ x: mid.x, y: mid.y, r: mid.r });
    }
    expect(propParts(balls3, PROPS).filter((q) => q.kind !== "twig").every((q) => !q.cut)).toBe(true); // 당근·모자는 안 가린다
  });

  it("밀어 넣는 동안(slide): 가지는 바깥으로 빠진 만큼 가지 길이 방향으로, 당근은 그 방향으로 — 0 이면 박힌 자리", () => {
    const rest = propParts(balls3, PROPS), out = propParts(balls3, PROPS, { arm: [{ slide: 0.2 }, {}], nose: { slide: 0.2 } });
    const d = (a: PropPart, b: PropPart) => [b.x - a.x, b.y - a.y];
    const [a0x, a0y] = d(rest[0], out[0]), [nx, ny] = d(rest[2], out[2]);
    expect(Math.hypot(a0x, a0y)).toBeCloseTo(0.2 * propSpots(balls3, PROPS).arm[0].len);
    expect(a0x * Math.cos(rest[0].ang!) + a0y * Math.sin(rest[0].ang!)).toBeGreaterThan(0); // 바깥쪽(가지가 향한 쪽)
    expect(Math.hypot(nx, ny)).toBeCloseTo(0.2 * propSpots(balls3, PROPS).nose.len);
    expect(d(rest[1], out[1])).toEqual([0, 0]);
  });

  it("눈덩이가 줄면 소품도 같이 줄어든다(길이·크기가 눈덩이 반지름을 따른다)", () => {
    const big = propSpots(balls3, PROPS), small = propSpots(snowBalls(V, g, 0.2), PROPS);
    expect(small.arm[0].len).toBeLessThan(big.arm[0].len);
    expect(small.nose.len).toBeLessThan(big.nose.len);
    expect(small.hat.r).toBeLessThan(big.hat.r);
  });
});

describe("그림 조각(propParts)과 색", () => {
  it("차례대로 팔 둘 → 당근 → 모자. 소품이 없으면(옛 저장분) 아무것도 없다", () => {
    expect(propParts(balls3, PROPS).map((q) => q.key)).toEqual(["arm0", "arm1", "nose", "hat"]);
    expect(propParts(balls3, undefined)).toEqual([]);
    expect(propParts(balls3, null)).toEqual([]);
  });

  it("떨어진(off) 것은 뺀다. 팔 각도(rot)·모자 미끄러짐(dx·rot)이 자리를 바꾼다", () => {
    const base = propParts(balls3, PROPS);
    const m = propParts(balls3, PROPS, { arm: [{ off: true }, { rot: -0.5 }], nose: { off: true }, hat: { dx: 5, rot: 0.3 } });
    expect(m.map((q) => q.key)).toEqual(["arm1", "hat"]);
    expect(m[0].ang).not.toBeCloseTo(base[1].ang!);
    expect(m[1].x).toBeCloseTo(base[3].x + 5);
    expect(m[1].rot).toBeCloseTo(base[3].rot! + 0.3);
  });

  it("가지·당근은 자연 색(포인트 색을 안 쓴다), 모자만 포인트 색", () => {
    const part = (key: string) => propParts(balls3, PROPS).find((q) => q.key === key) as PropPart;
    for (const key of ["arm0", "nose"]) { fills = []; drawProp(document.createElement("canvas").getContext("2d")!, part(key), COLS); expect(fills.length).toBeGreaterThan(0); expect(fills.some((c) => Object.values(COLS).includes(c))).toBe(false); }
    fills = []; drawProp(document.createElement("canvas").getContext("2d")!, part("hat"), COLS);
    expect(fills).toEqual(expect.arrayContaining([COLS.hat, COLS.hatLo, COLS.hatHi]));
    // 눈사람 전체를 그릴 때도 같다
    fills = []; drawSnowmanProps(document.createElement("canvas").getContext("2d")!, balls3, PROPS, COLS);
    expect(fills.filter((c) => Object.values(COLS).includes(c)).length).toBeGreaterThan(0);
  });

  it("뿅(k)이 0 이면 안 그린다", () => {
    fills = [];
    drawProp(document.createElement("canvas").getContext("2d")!, { ...(propParts(balls3, PROPS)[0] as PropPart), k: 0 }, COLS);
    expect(fills).toEqual([]);
  });
});

describe("선물 창 눈사람 층의 소품 — 녹을 때 떨어지고 부서질 때 튄다", () => {
  const make = (o: Parameters<typeof snowLayer>[1] = {}) => snowLayer(document.createElement("canvas"), { manual: true, rand: () => 0.5, ...o });
  const run = (l: ReturnType<typeof snowLayer>, sec: number, dt = 1 / 30) => { for (let t = 0; t < sec - 1e-9; t += dt) l.step(dt); };
  const all = (l: ReturnType<typeof snowLayer>) => [...l.peek().falling, ...l.peek().fallen];

  it("서 있는 동안엔 하나도 안 떨어진다. 소품 없는 눈사람은 아무리 녹아도 떨어질 게 없다", () => {
    const l = make(); l.set(V); run(l, 20);
    expect(all(l)).toEqual([]);
    const bare = make(); bare.set({ ...V, props: undefined, m: 1 }); bare.set({ ...V, props: undefined, m: 0.1 }); run(bare, 10);
    expect(all(bare)).toEqual([]);
  });

  it("눈이 줄어 떨어질 때(FALL_AT)가 되면 모자 → 당근 → 오른팔 → 왼팔 차례로 떨어진다", () => {
    expect(FALL_AT.hat).toBeGreaterThan(FALL_AT.nose);
    expect(FALL_AT.nose).toBeGreaterThan(FALL_AT.arm1);
    expect(FALL_AT.arm1).toBeGreaterThan(FALL_AT.arm0);
    const l = make(); l.set(V); l.set({ ...V, m: 0.2 });
    const order: string[] = [];
    for (let t = 0; t < 6; t += 1 / 60) { l.step(1 / 60); for (const k of all(l)) if (!order.includes(k)) order.push(k); }
    expect(order).toEqual(["hat", "nose", "arm1", "arm0"]);
    expect(l.peek().falling).toEqual([]); // 다 바닥에 누웠다
  });

  it("바닥에 누운 소품: 밑 눈덩이 밖에, 바닥에 닿아, 당근은 앞쪽·모자는 그 반대쪽·팔은 바깥에 — 서로 안 겹친다", () => {
    const l = make(); l.set(V); l.set({ ...V, m: 0.2 }); run(l, 6);
    const { lie } = l.peek(), base = snowBalls({ ...V, m: 0.2 }, g)[0];
    expect(Object.keys(lie).sort()).toEqual(["arm0", "arm1", "hat", "nose"]);
    for (const k of Object.keys(lie)) {
      expect(Math.abs(lie[k][0] - base.x)).toBeGreaterThan(base.r * 0.9); // 눈덩이 밖
      expect(lie[k][1]).toBeGreaterThan(560 - 12); // 바닥 가까이
      expect(lie[k][1]).toBeLessThan(560 + 6);
    }
    expect(Math.sign(lie.nose[0] - base.x)).toBe(1); // nose 1 = 오른쪽
    expect(Math.sign(lie.hat[0] - base.x)).toBe(-1); // 모자는 당근 반대쪽으로 미끄러진다
    expect(lie.arm1[0]).toBeGreaterThan(lie.nose[0]); // 오른팔은 당근보다 바깥
    expect(lie.arm0[0]).toBeLessThan(lie.hat[0]);
  });

  it("이미 많이 녹은 눈사람을 새로 받으면(다시 켰을 때) 떨어질 것들은 처음부터 누운 채로 — 떨어지는 장면이 없다", () => {
    const l = make(); l.set({ ...V, m: 0.45 });
    expect(l.peek().fallen.sort()).toEqual(["hat", "nose"]);
    expect(l.peek().falling).toEqual([]);
    const l2 = make(); l2.set({ ...V, m: 0.3 });
    expect(l2.peek().fallen.sort()).toEqual(["arm0", "arm1", "hat", "nose"]);
  });

  it("움직임 줄이기면 떨어지는 장면 없이 바로 누워 있다", () => {
    const l = make({ still: () => true }); l.set(V); l.set({ ...V, m: 0.2 });
    for (let t = 0; t < 5; t += 1 / 30) { l.step(1 / 30); expect(l.peek().falling).toEqual([]); }
    expect(l.peek().fallen).toHaveLength(4);
  });

  it("누르면 소품도 눈 뭉치와 같이 튄다(서 있던 것은 4개 더, 누워 있던 것도 같이)", () => {
    const base = make(), withProps = make(), melted = make();
    base.set({ ...V, props: undefined }); base.hit(500, 536);
    withProps.set(V); withProps.hit(500, 536);
    expect(withProps.peek().bits - base.peek().bits).toBe(4);
    melted.set(V); melted.set({ ...V, m: 0.2 }); run(melted, 6); // 넷 다 누웠다
    const m0 = snowBalls({ ...V, m: 0.2 }, g)[0];
    melted.hit(m0.x, m0.y);
    expect(melted.peek().bits).toBeGreaterThanOrEqual(4);
    expect(melted.peek().lie).toEqual({}); // 누워 있던 소품은 조각이 되어 튀었다
    run(melted, 3);
    expect(melted.peek().bits).toBe(0); // 다 사라졌다
  });

  it("거의 다 녹아 가라앉을 땐 누운 소품이 웅덩이와 함께 옅어졌다가 사라진다", () => {
    const l = make(); l.set({ ...V, m: 0.28 });
    expect(l.peek().fallen).toHaveLength(4);
    l.set(null);
    expect(l.peek().away).toBe(true);
    expect(l.peek().fallen).toHaveLength(4); // 가라앉는 동안은 그대로 누워 있다
    run(l, 2);
    expect(l.peek().away).toBe(false);
    expect(l.peek().fallen).toEqual([]);
  });

  it("바람(살랑)에 모자·가지가 같이 움직인다: 살랑이는 동안엔 그림이 바뀐다(움직임 줄이기면 안 바뀐다)", () => {
    const l = make(); l.set({ ...V, hold: true }); l.set({ ...V, hold: false });
    let swayed = false;
    for (let t = 0; t < 12 && !swayed; t += 1 / 60) { l.step(1 / 60); swayed = Math.abs(l.peek().sway) > 0.5; }
    expect(swayed).toBe(true); // 소품은 같은 sw 로 따라 돈다(motion(sw)) — 그림이 에러 없이 그려진다
    const s = make({ still: () => true }); s.set(V); run(s, 20);
    expect(s.peek().sway).toBe(0);
  });
});
