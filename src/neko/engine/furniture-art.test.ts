import { describe, it, expect } from "vitest";
import { FURNITURE_ART, accentTone, boxTones, drawFurniture, furnitureBox, furnitureDirty, furnitureSurfaces, type FurnitureKind } from "./furniture-art.js";
import { glowAt, validateShape } from "./gift-shape.js";

const kinds = Object.keys(FURNITURE_ART) as FurnitureKind[];

describe("가구 그림(docs/neko-furniture.md §9·§11)", () => {
  it("기준 크기는 고양이 키 단위라 S 를 따른다(조명 1.5·캣타워 1.8·캣휠 2.0·소파 폭 2.2·상자 0.8)", () => {
    for (const S of [0.35, 0.68, 1.4]) {
      expect(furnitureBox("lamp", S).h / (100 * S)).toBeCloseTo(1.5, 6);
      expect(furnitureBox("cattower", S).h / (100 * S)).toBeCloseTo(1.8, 6);
      expect(furnitureBox("wheel", S).h / (100 * S)).toBeCloseTo(2.0, 6);
      expect(furnitureBox("sofa", S).w / (100 * S)).toBeCloseTo(2.2, 6);
      expect(furnitureBox("sofa", S).h / (100 * S)).toBeCloseTo(0.9, 1);
      expect(furnitureBox("box", S).h / (100 * S)).toBeCloseTo(0.8, 6);
    }
  });
  it("칸 폭의 90% 를 넘으면 칸에 맞게 줄인다(맥 방 소파 178 → 126, 폰 가로 216 → 183)", () => {
    expect(Math.round(furnitureBox("sofa", 0.81, 140).w)).toBe(126);
    expect(Math.round(furnitureBox("sofa", 0.98, 203).w)).toBe(183);
    expect(furnitureBox("sofa", 0.68, 275).fit).toBe(1); // 맥 거실은 그대로
  });
  it("올라앉는 면: 캣타워 1층 0.8·2층 1.5, 소파 쿠션 위, 캣휠 레일 띠 안 — 칸 맞춤으로 줄면 같이", () => {
    const t = furnitureSurfaces("cattower", 1);
    expect(t.map((s) => Math.round(s.y))).toEqual([80, 150]);
    expect(furnitureSurfaces("wheel", 1)[0].y / furnitureBox("wheel", 1).h).toBeCloseTo((16.5 - 12.2) / 32, 2); // 레일 띠 안(앞 턱이 발끝을 덮는다)
    const s1 = furnitureSurfaces("sofa", 0.81), s2 = furnitureSurfaces("sofa", 0.81, 140);
    expect(s2[0].y / s1[0].y).toBeCloseTo(furnitureBox("sofa", 0.81, 140).fit, 6);
  });
  it("다섯 다 그려지고, 상자·캣휠만 앞 겹이 따로 있다(고양이가 안에 든다)", () => {
    const calls: string[] = [];
    const g = new Proxy({}, { get: (_t, k) => (k === "createLinearGradient" || k === "createRadialGradient" ? () => ({ addColorStop() {} }) : (...a: unknown[]) => { calls.push(String(k)); return a; }), set: () => true }) as unknown as CanvasRenderingContext2D;
    for (const k of kinds) {
      calls.length = 0;
      drawFurniture(g, k, 100, 200, 1, { layer: "front" });
      expect(calls.includes("fill")).toBe(k === "box" || k === "wheel");
      calls.length = 0;
      drawFurniture(g, k, 100, 200, 1, { on: true, spin: 1, accent: "#33aa88" });
      expect(calls.includes("fill")).toBe(true);
    }
  });
});

describe("포인트 색 계열(사용자: 강조 색과 같은 계열로 자연스럽게)", () => {
  const hsl = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, l = (mx + mn) / 2;
    const h = !d ? 0 : mx === r ? ((((g - b) / d) % 6) + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return { h: h * 60, s: d ? d / (1 - Math.abs(2 * l - 1)) : 0, l };
  };
  it("색상은 그대로, 채도는 상한까지, 밝기는 정한 값 — 형광 색도 차분하게", () => {
    for (const a of ["#75a7ce", "#ff0000", "#00ff66", "#ffd400", "#8a2be2", "#ff69b4"]) {
      const t = hsl(accentTone(a, 0.45, 0.64)), o = hsl(a);
      expect(Math.abs(t.h - o.h) % 360).toBeLessThan(3);
      expect(t.s).toBeLessThanOrEqual(Math.min(o.s, 0.45) + 0.02);
      expect(t.l).toBeCloseTo(0.64, 1);
    }
    expect(accentTone("", 0.5, 0.6)).toBe("");
    // 상자는 전체가 포인트 색 계열(엔진의 뿅 상자와 같은 섞기): 색마다 달라지고 색상은 포인트 색 그대로. 포인트 색을 모르면 골판지 색
    const pink = boxTones("#e8618c"), blue = boxTones("#3f8fe0");
    for (const k of Object.keys(pink) as (keyof typeof pink)[]) { expect(pink[k]).toMatch(/^#[0-9a-f]{6}$/); expect(pink[k]).not.toBe(blue[k]); }
    expect(pink.wall).toBe("#f2a3bc"); // 앞벽 = 포인트 색을 흰색 쪽으로 0.42
    expect(Math.abs(hsl(blue.flap).h - hsl("#3f8fe0").h)).toBeLessThan(4);
    expect(boxTones(undefined)).toMatchObject({ wall: "brown.light", tape: "white" });
    expect(accentTone("#808080", 0.5, 0.6)).toBe("#999999"); // 회색은 회색
  });
});

describe("자유 가구(kind free, docs/neko-furniture-free.md §7·§8)", () => {
  const shape = { v: 1, parts: [{ t: "rrect", x: 0, y: -6, w: 20, h: 12, rad: 1, rot: 0, c: "brown" }, { t: "rrect", x: 0, y: -12.8, w: 22, h: 1.6, rad: 0.7, rot: 0, c: "red" }] };
  it("고양이 키 12칸 축척, 칠한 칸으로 잰다(돌린 도형 둘레 원 아님), 칸 폭 90% 로 줄인다", () => {
    const b = furnitureBox("free", 1, undefined, shape);
    expect(b.h).toBeCloseTo((13.6 * 100) / 12, 4);
    expect(b.w).toBeCloseTo((22 * 100) / 12, 4);
    const f = furnitureBox("free", 1, 140, shape);
    expect(f.w).toBeCloseTo(126, 4);
    expect(f.fit).toBeLessThan(1);
    expect(furnitureBox("free", 1).w).toBe(0); // 모양이 없으면 그리지 않는다
  });
  it("올라앉는 면은 항목 목록(고양이 키 단위)을 칸 맞춤과 같이 줄인다", () => {
    const list = [{ y: 13.6 / 12, x0: -10 / 12, x1: 10 / 12 }];
    const s1 = furnitureSurfaces("free", 1, undefined, list, shape)[0], s2 = furnitureSurfaces("free", 1, 140, list, shape)[0];
    expect(s1.y).toBeCloseTo(furnitureBox("free", 1, undefined, shape).h, 4);
    expect(s2.y / s1.y).toBeCloseTo(furnitureBox("free", 1, 140, shape).fit, 6);
  });
});


describe("움직이는 빛나는 자유 가구(docs/neko-furniture-free.md §10-1)", () => {
  const rr = (x: number, y: number, w: number, h: number, c: string, o: object = {}) => ({ t: "rrect", x, y, w, h, rad: 1, rot: 0, c, ...o });
  // 가는 대에 매달려 흔들리는 빛
  const shape = validateShape({ glow: "yellow", parts: [rr(0, -14, 2, 28, "brown"), { t: "circle", x: 7, y: -8, r: 3, c: "yellow", mv: "swing", ax: 7, ay: -27 }] });
  const S = 0.9, x = 300, floorY = 400;
  const b = furnitureBox("free", S, 200, shape), box = { x: x - b.w / 2, y: floorY - b.h, w: b.w, h: b.h };

  it("다시 그릴 칸(furnitureDirty)은 그린 칸과 한 바퀴 동안의 빛무리를 다 덮는다. 빛이 없으면 예전 여백", () => {
    const d = furnitureDirty(box, x, floorY, b.u, shape);
    for (let t = 0; t < 12; t += 0.1) {
      const g = glowAt(shape, t)!;
      expect(x + (g.x - g.r) * b.u).toBeGreaterThanOrEqual(d.x); expect(x + (g.x + g.r) * b.u).toBeLessThanOrEqual(d.x + d.w);
      expect(floorY + (g.y - g.r) * b.u).toBeGreaterThanOrEqual(d.y); expect(floorY + (g.y + g.r) * b.u).toBeLessThanOrEqual(d.y + d.h);
    }
    const m = 0.3 * Math.max(box.w, box.h) + 10;
    expect(furnitureDirty(box, x, floorY, b.u, { ...shape, glow: undefined })).toEqual({ x: box.x - m, y: box.y - m, w: box.w + 2 * m, h: box.h + 2 * m });
    expect(d.x).toBeLessThanOrEqual(box.x - m); expect(d.w).toBeGreaterThan(box.w + 2 * m); // 가는 가구라 빛이 여백보다 넓다
  });

  it("그릴 때 빛무리는 그 시각 자리에(t 없으면 멈춘 자리), 앞 겹을 다시 그릴 땐 빛무리를 또 그리지 않는다", () => {
    const at: number[][] = [];
    const grad = { addColorStop: () => {} };
    const g = new Proxy({} as Record<string, unknown>, {
      get: (_, k: string) => (k === "createRadialGradient" ? (cx: number, cy: number) => { at.push([cx, cy]); return grad; }
        : k === "createLinearGradient" ? () => grad : k === "getTransform" ? () => ({ a: 1, b: 0 }) : () => {}),
      set: () => true,
    }) as unknown as CanvasRenderingContext2D;
    drawFurniture(g, "free", x, floorY, S, { slotW: 200, shape, layer: "all", shadow: null });
    drawFurniture(g, "free", x, floorY, S, { slotW: 200, shape, layer: "all", shadow: null, t: 0.75 });
    const rest = glowAt(shape)!, swung = glowAt(shape, 0.75)!;
    expect(at).toEqual([[rest.x, rest.y], [swung.x, swung.y]]);
    at.length = 0;
    drawFurniture(g, "free", x, floorY, S, { slotW: 200, shape, layer: "front", front: [1], shadow: null, t: 0.75 });
    expect(at).toEqual([]);
  });
});

describe("비치는 앞 겹(숨는 가구의 입구 앞 도형)", () => {
  it("앞 겹을 고양이 위에 또 그리는 동안(inV)은 뒤 겹에서 그만큼 빼, 두 번 칠해 덜 비치지 않는다", () => {
    const rr = (x: number, y: number, w: number, h: number, c: string, o: object = {}) => ({ t: "rrect", x, y, w, h, rad: 1, rot: 0, c, ...o });
    const shape = validateShape({ parts: [rr(0, -8, 20, 16, "brown"), rr(0, -6, 16, 12, "white", { a: 0.4 })] });
    const alphas: number[] = [];
    const state: Record<string, unknown> = { globalAlpha: 1 };
    const stack: Record<string, unknown>[] = [];
    const grad = { addColorStop: () => {} };
    const g = new Proxy(state, {
      get: (t, k: string) => (k in t ? t[k]
        : k === "save" ? () => stack.push({ ...t }) : k === "restore" ? () => Object.assign(t, stack.pop())
        : k === "fill" ? () => alphas.push(+(t.globalAlpha as number).toFixed(3))
        : k === "createLinearGradient" || k === "createRadialGradient" ? () => grad : k === "getTransform" ? () => ({ a: 1, b: 0 }) : () => {}),
      set: (t, k: string, v) => { t[k] = v; return true; },
    }) as unknown as CanvasRenderingContext2D;
    const draw = (o: object) => { alphas.length = 0; drawFurniture(g, "free", 100, 200, 1, { slotW: 300, shape, shadow: null, ...o }); return alphas.filter((a) => a !== 1); };
    expect(draw({ layer: "all" })).toEqual([0.4]); // 평소: 한 번, 0.4
    expect(draw({ layer: "all", front: [1], inV: 1 })).toEqual([0]); // 앞 겹이 다 올라왔다: 뒤에서는 뺀다
    expect(draw({ layer: "all", front: [1], inV: 0.5 })).toEqual([0.2]);
    expect(draw({ layer: "all", front: [0], inV: 1 })).toEqual([0.4]); // 안 비치는 앞 겹만이면 그대로
    state.globalAlpha = 0.5; // 엔진이 앞 겹을 서서히 올린다
    alphas.length = 0;
    drawFurniture(g, "free", 100, 200, 1, { slotW: 300, shape, shadow: null, layer: "front", front: [1] });
    expect(alphas[alphas.length - 1]).toBe(0.2); // 앞 겹: 지금 투명도 × 0.4
  });
});
