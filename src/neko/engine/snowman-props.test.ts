// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FALL_AT, snowBalls, snowLayer, type SnowView } from "./snowman";
import { drawProp, drawScarfBack, drawSnowmanDeco, drawSnowmanProps, propParts, propSpots, type PropPart, type SnowProps } from "./weather-play";

/** 눈사람 소품(사용자 2026-12-17): 나뭇가지 팔 둘·당근 코·작은 모자 — 붙는 자리, 자연 색/포인트 색, 녹을 때 떨어지는 차례, 부서질 때 같이 튀기 */
const PROPS: SnowProps = { nose: 1, tilt: 0.06, arm: [0.5, 0.36] };
const V: SnowView = { id: "a", u: 0.5, levels: 3, m: 1, rot: [0.4, 1.1, 2], props: PROPS, melting: false, W: 1000, H: 600, floorY: 560, scale: 1, accent: "#6a4fd3", dark: false };
const g = { W: 1000, floorY: 560, S: 1 };
const balls3 = snowBalls(V, g), balls2 = snowBalls({ ...V, levels: 2 }, g);
const COLS = { hat: "rgb(1,2,3)", hatLo: "rgb(4,5,6)", hatHi: "rgb(7,8,9)", scarf: "rgb(11,12,13)", scarfLo: "rgb(14,15,16)" };
const PROPS2: SnowProps = { ...PROPS, scarf: true, stones: [0.2, 0.55, 0.83] }; // 돌 단추 셋 + 목도리
const V2: SnowView = { ...V, props: PROPS2 };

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

  it("돌 단추: 가운데 눈덩이 세로 중심선에 위에서 아래로 2~3개, 돌마다 크기·납작함·짙기가 조금씩 다르다(저장한 수에서 나온다 — 복원돼도 그대로)", () => {
    const mid = balls3[1], three = propSpots(balls3, PROPS2).stone, two = propSpots(balls3, { ...PROPS, stones: [0.3, 0.7] }).stone;
    expect(three).toHaveLength(3);
    expect(two).toHaveLength(2);
    expect(three[0].y).toBeLessThan(three[1].y);
    expect(three[1].y).toBeLessThan(three[2].y);
    for (const t of three) { expect(Math.abs(t.x - mid.x)).toBeLessThan(mid.r * 0.15); expect(t.y).toBeGreaterThan(mid.y - mid.r); expect(t.y).toBeLessThan(mid.y + mid.r); }
    expect(new Set(three.map((t) => t.r.toFixed(3))).size).toBeGreaterThan(1); // 크기가 제각각
    expect(new Set(three.map((t) => t.sh.toFixed(3))).size).toBe(3); // 짙기도
    expect(propSpots(balls3, PROPS2).stone).toEqual(three); // 같은 수에서 같은 모습
    expect(propSpots(balls3, PROPS).stone).toEqual([]); // 이전 저장분(stones 없음)은 단추 소품이 없다
  });

  it("목도리는 p.scarf 일 때만 목에 두른다(머리와 가운데 눈덩이 사이). 차례: 팔 → 돌 → 목도리 → 당근 → 모자", () => {
    const keys = (p: SnowProps) => propParts(balls3, p).map((q) => q.key);
    expect(keys(PROPS2)).toEqual(["arm0", "arm1", "st0", "st1", "st2", "scarf", "nose", "hat"]);
    expect(keys({ ...PROPS2, scarf: false })).toEqual(["arm0", "arm1", "st0", "st1", "st2", "nose", "hat"]);
    const sc = propParts(balls3, PROPS2).find((q) => q.key === "scarf") as PropPart, head = balls3[2], mid = balls3[1];
    expect(sc.y).toBeGreaterThan(head.y); // 머리 아래쪽
    expect(sc.y).toBeLessThan(mid.y); // 가운데 눈덩이 위쪽
    expect(sc.w).toBeGreaterThan(head.r * 0.9);
  });

  it("돌 단추는 자연 색(포인트 색을 안 쓴다), 목도리는 포인트 색(scarf·scarfLo). 눌려 박힌 돌은 둘레가 패인다(dent)", () => {
    const ctx = document.createElement("canvas").getContext("2d")!, st = propParts(balls3, PROPS2).filter((q) => q.kind === "stone");
    expect(st.every((q) => q.dent)).toBe(true);
    fills = []; for (const q of st) drawProp(ctx, q, COLS);
    expect(fills.length).toBeGreaterThan(0);
    expect(fills.some((c) => Object.values(COLS).includes(c))).toBe(false);
    fills = []; drawProp(ctx, propParts(balls3, PROPS2).find((q) => q.key === "scarf") as PropPart, COLS);
    expect(fills).toEqual(expect.arrayContaining([COLS.scarf, COLS.scarfLo]));
  });

  it("돌 눌러 박기(lift·press)·목도리 두르기(drape·wind): 떠 있으면 위로, 느슨하면 넓고 두툼하다", () => {
    const rest = propParts(balls3, PROPS2), m = propParts(balls3, PROPS2, { stone: [{ lift: 1.5, press: 0 }, {}, { off: true }], scarf: { drape: 1, wind: 0.5, dy: 4 } });
    expect(m.find((q) => q.key === "st0")!.y).toBeLessThan(rest.find((q) => q.key === "st0")!.y); // 떠 있다
    expect(m.find((q) => q.key === "st0")!.press).toBe(0);
    expect(m.map((q) => q.key)).not.toContain("st2");
    const a = rest.find((q) => q.key === "scarf")!, b = m.find((q) => q.key === "scarf")!;
    expect(b.drape).toBe(1);
    expect(b.wind).toBe(0.5);
    expect(b.y - a.y).toBeCloseTo(4);
  });

  it("목도리 뒤쪽 띠(drawScarfBack): 둘렀을 때만 눈덩이 뒤에 그린다 — 앞 띠와 한 쌍으로 앞·뒤 겹을 맞춘다", () => {
    const ctx = document.createElement("canvas").getContext("2d")!;
    fills = []; drawScarfBack(ctx, balls3, PROPS2, COLS);
    expect(fills).toEqual([COLS.scarfLo]); // 짙은 뒷면
    fills = []; drawScarfBack(ctx, balls3, { ...PROPS2, scarf: false }, COLS);
    expect(fills).toEqual([]);
    fills = []; drawScarfBack(ctx, balls3, PROPS2, COLS, { scarf: { off: true } });
    expect(fills).toEqual([]); // 떨어졌으면 없다
  });

  it("소품 눈사람(stones 가 있는 것)은 눈만 꾸밈으로 그린다 — 목도리·포인트 색 단추는 소품으로. 이전 저장분은 예전 꾸밈(목도리·단추) 그대로", () => {
    const col = { eye: "rgb(1,1,1)", scarf: "rgb(2,2,2)", scarfLo: "rgb(3,3,3)", button: "rgb(4,4,4)" };
    const ctx = document.createElement("canvas").getContext("2d")!;
    fills = []; drawSnowmanDeco(ctx, balls3, 1, col, 0, { scarf: false, buttons: false });
    expect(fills).toEqual(["rgb(1,1,1)"]); // 눈
    fills = []; drawSnowmanDeco(ctx, balls3, 1, col);
    expect(fills).toEqual(expect.arrayContaining(["rgb(1,1,1)", "rgb(2,2,2)", "rgb(3,3,3)", "rgb(4,4,4)"]));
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

  it("선물 창이 그리는 꾸밈: 소품 눈사람은 예전 목도리·포인트 색 단추를 안 그리고(소품으로 대신), 이전 저장분(stones 없음)은 그대로 그린다", () => {
    const ptc = (k: number) => { const n = parseInt("6a4fd3", 16), c = [n >> 16, (n >> 8) & 255, n & 255].map((v, i) => Math.round(v + ([40, 30, 50][i] - v) * Math.abs(k))); return `rgb(${c.join(",")})`; };
    const button = ptc(-0.3), scarfLo = ptc(-0.22);
    fills = []; const old = make(); old.set(V); // props 만 있고 stones 없는 저장분
    expect(fills).toEqual(expect.arrayContaining([button, scarfLo]));
    fills = []; const bare = make(); bare.set({ ...V, props: undefined });
    expect(fills).toEqual(expect.arrayContaining([button, scarfLo]));
    fills = []; const neu = make(); neu.set({ ...V2, props: { ...PROPS2, scarf: false } });
    expect(fills).not.toContain(button);
    expect(fills).not.toContain(scarfLo);
    fills = []; const wear = make(); wear.set(V2); // 목도리를 두른 소품 눈사람: 목도리는 소품으로(scarfLo 가 한 번은 그려진다), 포인트 색 단추는 없다
    expect(fills.filter((c) => c === scarfLo).length).toBe(4); // 앞 띠(늘어진 끝·아래 그늘·매듭 셋) + 눈덩이 뒤 띠 하나 — 앞·뒤 겹
    expect(fills).not.toContain(button);
  });

  it("돌 단추·목도리가 달린 눈사람: 녹으면 모자 → 목도리 → 돌 → 당근 → 돌 → 오른팔 → 돌 → 왼팔 차례로 떨어져 눕는다. 돌은 앞 눈 위에 흩어지고 목도리는 펼쳐진다", () => {
    expect(FALL_AT.hat).toBeGreaterThan(FALL_AT.scarf);
    expect(FALL_AT.scarf).toBeGreaterThan(FALL_AT.st0);
    expect(FALL_AT.st0).toBeGreaterThan(FALL_AT.nose);
    expect(FALL_AT.nose).toBeGreaterThan(FALL_AT.st1);
    expect(FALL_AT.st1).toBeGreaterThan(FALL_AT.arm1);
    expect(FALL_AT.arm1).toBeGreaterThan(FALL_AT.st2);
    expect(FALL_AT.st2).toBeGreaterThan(FALL_AT.arm0);
    const l = make(); l.set(V2); l.set({ ...V2, m: 0.2 });
    const order: string[] = [];
    for (let t = 0; t < 8; t += 1 / 60) { l.step(1 / 60); for (const k of all(l)) if (!order.includes(k)) order.push(k); }
    expect(order).toEqual(["hat", "scarf", "st0", "nose", "st1", "arm1", "st2", "arm0"]);
    const { lie } = l.peek(), base = snowBalls({ ...V2, m: 0.2 }, g)[0];
    for (const k of ["st0", "st1", "st2", "scarf"]) { expect(Math.abs(lie[k][0] - base.x)).toBeLessThan(base.r * 2); expect(lie[k][1]).toBeGreaterThan(560 - 12); expect(lie[k][1]).toBeLessThan(560 + 6); }
    expect(new Set(["st0", "st1", "st2"].map((k) => Math.round(lie[k][0]))).size).toBe(3); // 돌은 서로 떨어져 눕는다
    const l2 = make(); l2.set({ ...V2, m: 0.45 }); // 다시 켰을 때 이미 많이 녹은 것
    expect(l2.peek().fallen.sort()).toEqual(["hat", "nose", "scarf", "st0"]);
  });

  it("누르면 돌·목도리도 눈 뭉치와 같이 튄다 — 소품 눈사람은 예전 꾸밈 조각(목도리·단추)이 따로 안 나온다(소품 조각으로 대신)", () => {
    const none = make(), neu = make(), noScarf = make();
    none.set({ ...V, props: undefined }); none.hit(500, 536);
    neu.set(V2); neu.hit(500, 536);
    noScarf.set({ ...V2, props: { ...PROPS2, scarf: false, stones: [0.3, 0.7] } }); noScarf.hit(500, 536);
    // 없는 것: 예전 꾸밈 조각 넷(목도리 둘·단추 둘). 소품 눈사람: 그 넷은 없고 소품 조각이 팔 둘·당근·모자·목도리·돌 셋 = 8
    expect(neu.peek().bits - none.peek().bits).toBe(8 - 4);
    expect(neu.peek().bits - noScarf.peek().bits).toBe(2); // 목도리 하나·돌 하나 차이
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
