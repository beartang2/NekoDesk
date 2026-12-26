import { describe, it, expect } from "vitest";
import { DEFAULT_SHAPE, drawShape, edgeBlur, fineParts, framedOf, hasMotion, shapeBounds, shapeTop, validateShape, setShapeStepped } from "./gift-shape.js";

describe("validateShape", () => {
  it("멀쩡한 모양은 그대로 둔다", () => {
    const cap = { v: 1, parts: [
      { t: "circle", x: 0, y: -4, r: 6, c: "gold" },
      { t: "line", pts: [[-2, -6], [0, -8]], w: 0.6, c: "gold.dark" },
      { t: "dot", x: -2, y: -7, r: 0.5, c: "white.light" },
    ] };
    expect(validateShape(cap)).toEqual(cap);
  });

  it("칸 밖 숫자는 자르고, 모르는 색은 회색, 모르는 도형은 버린다", () => {
    const got = validateShape({ parts: [
      { t: "circle", x: 99, y: 5, r: 999, c: "neon" },
      { t: "script", code: "alert(1)" },
      { t: "rrect", x: 0, y: -8, w: 10, h: 6, rad: 2, rot: 0, c: "blue" },
    ] });
    expect(got.parts).toEqual([
      { t: "circle", x: 16, y: 0, r: 16, c: "gray" },
      { t: "rrect", x: 0, y: -8, w: 10, h: 6, rad: 2, rot: 0, c: "blue" },
    ]);
  });

  it("프로토타입 이름(constructor·toString·__proto__)은 색으로 치지 않는다", () => {
    for (const c of ["constructor", "toString", "__proto__", "hasOwnProperty"]) {
      expect(validateShape({ parts: [{ t: "circle", x: 0, y: -4, r: 4, c }] }).parts[0]).toMatchObject({ c: "gray" });
    }
  });

  it("도형은 40개까지, 다각형 꼭짓점은 24개까지(3개 미만은 버림), 둥글기 기본 1.2", () => {
    const many = Array.from({ length: 50 }, () => ({ t: "circle", x: 0, y: -4, r: 2, c: "red" }));
    expect(validateShape({ parts: many }).parts).toHaveLength(40);
    const poly = validateShape({ parts: [
      { t: "poly", pts: Array.from({ length: 30 }, (_, i) => [i / 2 - 7, -i / 2]), c: "green" },
      { t: "poly", pts: [[0, 0], [1, -1]], c: "green" },
    ] });
    expect(poly.parts).toHaveLength(1);
    expect(poly.parts[0]).toMatchObject({ round: 1.2 });
    expect((poly.parts[0] as { pts: unknown[] }).pts).toHaveLength(24);
  });

  it("색은 팔레트 이름에 .dark·.light 까지만 받는다", () => {
    const got = validateShape({ parts: ["red.dark", "red.light", "red.neon", "red.dark.x", "nope.dark"].map((c) => ({ t: "circle", x: 0, y: -4, r: 3, c })) });
    expect(got.parts.map((p) => p.c)).toEqual(["red.dark", "red.light", "red", "gray", "gray"]);
  });

  it("선·점만 있으면 조약돌", () => {
    expect(validateShape({ parts: [{ t: "line", pts: [[0, 0], [1, -4]], c: "red" }] })).toBe(DEFAULT_SHAPE);
  });

  it("쓸 만한 도형이 없으면(비었거나 점뿐이거나 깨짐) 조약돌", () => {
    expect(validateShape(null)).toBe(DEFAULT_SHAPE);
    expect(validateShape({ parts: "x" })).toBe(DEFAULT_SHAPE);
    expect(validateShape({ parts: [{ t: "dot", x: 0, y: -2, c: "red" }] })).toBe(DEFAULT_SHAPE);
  });
});

describe("재질(m)과 곡선(curve)", () => {
  const poly = { t: "poly", pts: [[-6, 0], [6, 0], [0, -12]], c: "red" };
  it("아는 재질과 다각형의 곡선만 남기고, 모르는 값은 칸을 두지 않는다", () => {
    const got = validateShape({ parts: [
      { ...poly, m: "wood", curve: true }, { ...poly, m: "constructor", curve: "yes" }, { t: "circle", x: 0, y: -4, r: 4, c: "red", m: "glass", curve: true },
    ] }).parts;
    expect(got[0]).toMatchObject({ m: "wood", curve: true });
    expect(got[1]).not.toHaveProperty("m"); expect(got[1]).not.toHaveProperty("curve");
    expect(got[2]).toMatchObject({ m: "glass" }); expect(got[2]).not.toHaveProperty("curve");
  });
  it("모든 점이 한자리인 다각형은 버린다(칸 밖을 자른 뒤 뭉친 것도). 이미 저장된 것이 들어와도 칸은 유한하다", () => {
    const ok = { t: "circle", x: 0, y: -4, r: 4, c: "red" };
    for (const pts of [[[1, -1], [1, -1], [1, -1]], [[90, 5], [99, 9], [70, 1]]]) {
      expect(validateShape({ parts: [ok, { ...poly, pts, curve: true }] }).parts).toHaveLength(1);
      const b = shapeBounds({ v: 1, parts: [{ ...poly, pts, curve: true, round: 1 }] } as never);
      expect(Object.values(b).every(Number.isFinite)).toBe(true);
    }
  });
  it("곡선의 칸은 적은 점을 모두 품는다", () => {
    const b = shapeBounds(validateShape({ parts: [{ ...poly, curve: true }] }));
    expect(b.x0).toBeLessThanOrEqual(-6); expect(b.x1).toBeGreaterThanOrEqual(6); expect(b.top).toBeLessThanOrEqual(-12);
  });
});

describe("옷의 장식(deco)", () => {
  it("아는 값만 남긴다. 장식이 하나도 없으면(색만 있어도) 칸을 두지 않는다", () => {
    const parts = [{ t: "circle", x: 0, y: -4, r: 4, c: "red" }];
    expect(validateShape({ parts, deco: { neck: "hood", hem: "constructor", len: 3, c: "neon", x: 1 } }).deco).toEqual({ neck: "hood" });
    for (const deco of [null, "hood", [], { c: "gold" }, { neck: "toString" }]) expect(validateShape({ parts, deco })).not.toHaveProperty("deco");
    const once = validateShape({ parts, deco: { close: "bow", c: "gold" } });
    expect(validateShape(JSON.parse(JSON.stringify(once)))).toEqual(once); // 저장했다 읽어도 그대로
  });
});

describe("빛(glow)", () => {
  const lamp = { parts: [{ t: "rrect", x: 0, y: -8, w: 10, h: 14, rad: 2, rot: 0, c: "orange" }] };

  it("팔레트 이름이면 남기고, 잘못된 색·프로토타입 이름·글자가 아닌 값은 버린다(회색으로 바꾸지 않는다)", () => {
    expect(validateShape({ ...lamp, glow: "yellow.light" }).glow).toBe("yellow.light");
    expect(validateShape({ ...lamp, glow: "gold" }).glow).toBe("gold");
    for (const glow of ["#ff0", "neon", "yellow.bright", "red.dark.x", "constructor", "toString", 3, null, {}]) {
      expect(validateShape({ ...lamp, glow })).not.toHaveProperty("glow");
    }
    expect(validateShape(lamp)).not.toHaveProperty("glow");
  });

  it("빛나는 물건은 둘레에 빛무리(radial gradient)를 도형보다 먼저 그리고, 아니면 안 그린다", () => {
    const log: string[] = [];
    const grad = { addColorStop: () => {} };
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (_, k: string) => (k === "createRadialGradient" ? () => { log.push("radial"); return grad; }
        : k === "createLinearGradient" ? () => { log.push("linear"); return grad; }
        : () => {}),
      set: () => true,
    }) as unknown as CanvasRenderingContext2D;
    drawShape(ctx, validateShape({ ...lamp, glow: "yellow" }), 50, 50, 2);
    expect(log).toEqual(["radial", "linear"]);
    log.length = 0;
    drawShape(ctx, validateShape(lamp), 50, 50, 2);
    expect(log).toEqual(["linear"]);
  });
});

describe("shapeTop(벽 압정 자리)", () => {
  it("fit: 칸 높이를 그 y 까지로 고정한다(범위 밖·숫자 아님은 버린다)", () => {
    const base = { v: 1, parts: [{ t: "circle", x: 0, y: -8, r: 6, c: "red" }] };
    const top = shapeBounds(validateShape(base)).top;
    expect(shapeBounds(validateShape({ ...base, fit: top - 10 })).top).toBeCloseTo(top - 10, 6);
    expect(shapeBounds(validateShape({ ...base, fit: top + 4 })).top).toBeCloseTo(top, 6); // 도형이 더 높으면 도형
    for (const bad of [5, 0, -999, "x", NaN]) expect(validateShape({ ...base, fit: bad })).not.toHaveProperty("fit");
  });

  it("칠한 맨 위 — 회전한 네모·타원을 둘레 원으로 잡는 칸보다 낮다", () => {
    // 기본 모양: 타원(가로 9, 세로 6, y -6) → 맨 위 -12. 칸은 -15
    expect(shapeTop(DEFAULT_SHAPE)).toBeCloseTo(-12, 6);
    expect(shapeBounds(DEFAULT_SHAPE).top).toBeCloseTo(-15, 6);
    // 낙서 액자: 26×22 네모(가운데 y -11) → 맨 위 -22. 칸은 대각선 반(17)만큼 위 -28
    const frame = validateShape({ v: 1, parts: [{ t: "rrect", x: 0, y: -11, w: 26, h: 22, rad: 1, rot: 0, c: "brown" }] });
    expect(shapeTop(frame)).toBeCloseTo(-22, 6);
    expect(shapeBounds(frame).top).toBeLessThan(-27);
    // 90° 돌린 네모는 가로가 세로가 된다
    const turned = validateShape({ v: 1, parts: [{ t: "rrect", x: 0, y: -13, w: 26, h: 10, rad: 1, rot: Math.PI / 2, c: "brown" }] });
    expect(shapeTop(turned)).toBeCloseTo(-26, 4);
  });
});

describe("edgeBlur(가장자리 그림자 흐림)", () => {
  const ctx = (k: number) => ({ getTransform: () => ({ a: k, b: 0 }) }) as unknown as CanvasRenderingContext2D;
  it("그린 크기에 비례한다(3%, 1~5 로 묶음) — 작은 것만 뿌옇지 않게. 변환 배율(DPR)과 세기를 곱한다", () => {
    expect(edgeBlur(ctx(1), 100)).toBeCloseTo(3);
    expect(edgeBlur(ctx(1), 50) / 50).toBeCloseTo(edgeBlur(ctx(1), 100) / 100); // 같은 그림을 줄이면 흐림도 같이 준다
    expect(edgeBlur(ctx(1), 10)).toBe(1);
    expect(edgeBlur(ctx(1), 1000)).toBe(5);
    expect(edgeBlur(ctx(2), 100)).toBeCloseTo(6);
    expect(edgeBlur(ctx(2), 100, 1.75)).toBeCloseTo(10.5);
    expect(edgeBlur({} as CanvasRenderingContext2D, 100)).toBeCloseTo(3); // 변환을 못 읽는 곳
  });
});

describe("움직이는 도형(mv)", () => {
  const body = { t: "rrect", x: 0, y: -8, w: 10, h: 14, rad: 2, rot: 0, c: "red" };
  it("돌기·흔들기·통통과 축을 받는다. 축을 안 적으면 돌기는 도형 가운데, 흔들기는 도형 맨 위 가운데. 통통은 축이 없다", () => {
    const s = validateShape({ parts: [body,
      { t: "ellipse", x: 2, y: -20, rx: 6, ry: 2, c: "blue", mv: "spin", ax: 1, ay: -19 },
      { t: "circle", x: 3, y: -10, r: 2, c: "blue", mv: "spin" },
      { t: "line", pts: [[4, -30], [4, -22]], c: "gray", mv: "swing" },
      { t: "dot", x: 1, y: -3, c: "white", mv: "bob", ax: 3, ay: -3 },
    ] });
    expect(s.parts[0]).not.toHaveProperty("mv");
    expect(s.parts[1]).toMatchObject({ mv: "spin", ax: 1, ay: -19 });
    expect(s.parts[2]).toMatchObject({ mv: "spin", ax: 3, ay: -10 });
    expect(s.parts[3]).toMatchObject({ mv: "swing", ax: 4 });
    expect(s.parts[3].ay).toBeCloseTo(-30.4); // 선 굵기 반만큼 위
    expect(s.parts[4]).toEqual({ t: "dot", x: 1, y: -3, r: 1.2, c: "white", mv: "bob" });
    expect(hasMotion(s)).toBe(true);
    expect(validateShape(s)).toEqual(s); // 저장한 것을 다시 읽어도 그대로
  });
  it("잘못된 움직임은 버리고 도형은 그대로 그린다. 축은 칸 안으로 자른다. 움직임이 없는 모양은 예전과 똑같다", () => {
    for (const mv of ["fly", "constructor", 3, null, {}, ["spin"]]) {
      const s = validateShape({ parts: [{ ...body, mv, ax: 1, ay: -2 }] });
      expect(s.parts).toEqual([body]);
      expect(hasMotion(s)).toBe(false);
    }
    expect(validateShape({ parts: [{ ...body, mv: "spin", ax: 99, ay: 5 }] }).parts[0]).toMatchObject({ ax: 16, ay: 0 });
    expect(validateShape({ parts: [{ ...body, mv: "spin", ax: "x" }] }).parts[0]).toMatchObject({ ax: 0, ay: -8 });
    expect(validateShape({ parts: [body] })).toEqual({ v: 1, parts: [body] });
    expect(hasMotion(null)).toBe(false);
  });
  it("도는 도형의 칸은 축 둘레로 쓸고 지나가는 원(크기 맞추기·누르기·압정 자리)", () => {
    const s = validateShape({ parts: [{ t: "rrect", x: 6, y: -10, w: 4, h: 2, rad: 0, rot: 0, c: "red", mv: "spin", ax: 0, ay: -10 }] });
    const b = shapeBounds(s), r = Math.hypot(6 + Math.hypot(4, 2) / 2, Math.hypot(4, 2) / 2);
    expect(b.x0).toBeCloseTo(-r); expect(b.x1).toBeCloseTo(r);
    expect(shapeTop(s)).toBeCloseTo(-10 - r);
  });
  it("시각을 주면 움직이는 도형만 움직이고(그림자 실루엣도 같이), 없으면 멈춘 그림", () => {
    const log: string[] = [];
    const grad = { addColorStop: () => {} };
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (_, k: string) => (k === "rotate" ? (a: number) => { log.push(`rotate ${a.toFixed(3)}`); }
        : k === "translate" ? (x: number, y: number) => { log.push(`translate ${x.toFixed(2)} ${y.toFixed(2)}`); }
        : k === "createLinearGradient" || k === "createRadialGradient" ? () => grad : k === "getTransform" ? () => ({ a: 1, b: 0 }) : () => {}),
      set: () => true,
    }) as unknown as CanvasRenderingContext2D;
    const s = validateShape({ parts: [{ t: "circle", x: 0, y: -4, r: 4, c: "red" }, { t: "circle", x: 0, y: -12, r: 3, c: "blue", mv: "spin", ax: 0, ay: -10 }, { t: "circle", x: 5, y: -4, r: 2, c: "blue", mv: "bob" }] });
    drawShape(ctx, s, 0, 0, 1, 2);
    expect(log.filter((l) => l.startsWith("rotate"))).toEqual([]);
    expect(log).toEqual(["translate 0.00 0.00"]); // 자리 잡기뿐
    log.length = 0;
    drawShape(ctx, s, 0, 0, 1, 2, 1); // 1초: 돌기는 4초에 한 바퀴 → 90°, 통통은 2초 주기의 꼭대기(1.4칸 위)
    expect(log.filter((l) => l.startsWith("rotate"))).toEqual(["rotate 1.571", "rotate 1.571"]); // 그림자 실루엣 + 도형
    expect(log.filter((l) => l === "translate 0.00 -1.40")).toHaveLength(2);
    log.length = 0;
    drawShape(ctx, s, 0, 0, 1, 0, 12); // 12초에 처음 모습으로 돌아온다(이어진다)
    expect(log.filter((l) => l.startsWith("rotate")).map((l) => Math.abs(Math.sin(+l.split(" ")[1])) < 1e-3)).toEqual([true]);
  });
});

describe("혼자 달리기(run)", () => {
  const body = { parts: [{ t: "circle", x: 0, y: -6, r: 6, c: "red" }] };
  it("true 만 남긴다. 그 밖(글자·숫자·없음)은 칸을 두지 않는다 — 달리지 않는 물건은 예전과 똑같다", () => {
    expect(validateShape({ ...body, run: true }).run).toBe(true);
    for (const run of ["true", 1, "run", null, {}, false]) expect(validateShape({ ...body, run })).not.toHaveProperty("run");
    expect(validateShape(body)).not.toHaveProperty("run");
    expect(validateShape(validateShape({ ...body, run: true })).run).toBe(true); // 저장한 것을 다시 읽어도
  });
});


describe("움직이는 빛무리(glowAt·glowBox)", () => {
  const rr = (x: number, y: number, w: number, h: number, c: string, o: object = {}) => ({ t: "rrect", x, y, w, h, rad: 1, rot: 0, c, ...o });
  // 대(안 움직임) + 매달려 흔들리는 노란 갓: 빛은 갓을 따라간다
  const hang = validateShape({ glow: "yellow", parts: [rr(0, -14, 2, 28, "brown"), { t: "circle", x: 6, y: -8, r: 4, c: "yellow.light", mv: "swing", ax: 6, ay: -26 }] });
  const far = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

  it("멈춘 자리(t 없음)는 예전 그대로 모양 칸의 가운데, 안 움직이는 모양은 t 를 줘도 그대로", async () => {
    const { glowAt, glowBox } = await import("./gift-shape.js");
    const b = shapeBounds(hang);
    expect(glowAt(hang)).toEqual({ x: (b.x0 + b.x1) / 2, y: -b.h / 2, r: Math.max(b.w, b.h) * 0.85 });
    expect(glowAt(hang, null)).toEqual(glowAt(hang));
    const still = validateShape({ glow: "yellow", parts: [rr(0, -14, 2, 28, "brown"), { t: "circle", x: 6, y: -8, r: 4, c: "yellow" }] });
    for (const t of [0, 0.7, 3.3, 9]) expect(glowAt(still, t)).toEqual(glowAt(still));
    expect(glowAt(validateShape({ parts: [rr(0, -5, 8, 8, "red", { mv: "bob" })] }), 1)).toBeNull(); // 빛이 없으면 없다
    expect(glowBox(validateShape({ parts: [rr(0, -5, 8, 8, "red", { mv: "bob" })] }))).toBeNull();
  });

  it("빛을 내는 도형이 움직이면 그만큼 따라간다(같은 변환): 흔들기·돌기·통통", async () => {
    const { glowAt } = await import("./gift-shape.js");
    const rest = glowAt(hang)!;
    // 흔들기(3초 주기, ±0.2 라디안): 0.75초에 한쪽 끝 — 갓 가운데(6, -8)가 축(6, -26) 둘레로 0.2 돌아간 만큼
    const at = glowAt(hang, 0.75)!;
    expect(at.x - rest.x).toBeCloseTo(-18 * Math.sin(0.2), 5); // 아래에 매달린 것이 +각으로 돌면 왼쪽으로
    expect(at.y - rest.y).toBeCloseTo(18 * (Math.cos(0.2) - 1), 5);
    expect(at.r).toBe(rest.r);
    expect(glowAt(hang, 2.25)!.x - rest.x).toBeCloseTo(18 * Math.sin(0.2), 5); // 반대쪽 끝
    expect(far(glowAt(hang, 0)!, rest)).toBeCloseTo(0, 9); // 가운데를 지날 땐 멈춘 자리
    // 돌기(4초 주기): 축에서 떨어진 도형은 원을 그린다 — 반 바퀴(2초)면 축 반대편
    const orbit = validateShape({ glow: "blue", parts: [rr(0, -10, 20, 20, "gray"), { t: "circle", x: 6, y: -10, r: 2, c: "blue", mv: "spin", ax: 0, ay: -10 }] });
    expect(glowAt(orbit, 2)!.x - glowAt(orbit)!.x).toBeCloseTo(-12, 5);
    expect(glowAt(orbit, 2)!.y - glowAt(orbit)!.y).toBeCloseTo(0, 5);
    // 통통(2초 주기): 1초에 가장 높이(1.4칸)
    const hop = validateShape({ glow: "pink", parts: [rr(0, -5, 8, 8, "pink", { mv: "bob" })] });
    expect(glowAt(hop, 1)!.y - glowAt(hop)!.y).toBeCloseTo(-1.4, 5);
    expect(glowAt(hop, 1)!.x).toBe(glowAt(hop)!.x);
  });

  it("어느 도형이 빛을 내는지: 빛 색인 움직이는 도형 > 빛 색인 도형이 안 움직이면 제자리 > 빛 색이 없으면 가장 큰 움직이는 도형", async () => {
    const { glowAt } = await import("./gift-shape.js");
    const moved = (raw: object, t: number) => { const s = validateShape(raw); return far(glowAt(s, t)!, glowAt(s)!); };
    const bulb = { t: "circle", x: 0, y: -20, r: 4, c: "yellow" }, tassel = { t: "line", pts: [[8, -20], [8, -8]], w: 1, c: "red", mv: "swing" };
    // 빛 색 전구는 안 움직이고 빨간 술만 흔들린다: 빛은 제자리
    expect(moved({ glow: "yellow", parts: [rr(0, -8, 6, 16, "brown"), bulb, tassel] }, 0.75)).toBe(0);
    // 빛 색 도형이 없다: 움직이는 것 가운데 큰 쪽(통통 뛰는 큰 네모)을 따른다
    expect(moved({ glow: "yellow", parts: [rr(0, -8, 6, 16, "brown"), tassel, rr(-10, -6, 10, 10, "blue", { mv: "bob" })] }, 1)).toBeCloseTo(1.4, 5);
    // 빛 색인 것이 둘 다 있으면 움직이는 쪽
    expect(moved({ glow: "yellow", parts: [bulb, { ...bulb, x: 10, y: -6, c: "yellow.dark", mv: "bob" }] }, 1)).toBeCloseTo(1.4, 5);
  });

  it("drawShape 는 빛무리를 glowAt 자리에 그린다(t 없으면 멈춘 자리)", async () => {
    const { glowAt } = await import("./gift-shape.js");
    const at: number[][] = [];
    const grad = { addColorStop: () => {} };
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (_, k: string) => (k === "createRadialGradient" ? (x: number, y: number) => { at.push([x, y]); return grad; } : k === "createLinearGradient" ? () => grad : () => {}),
      set: () => true,
    }) as unknown as CanvasRenderingContext2D;
    drawShape(ctx, hang, 0, 0, 1);
    drawShape(ctx, hang, 0, 0, 1, 0, null);
    drawShape(ctx, hang, 0, 0, 1, 0, 0.75);
    const rest = glowAt(hang)!, swung = glowAt(hang, 0.75)!;
    expect(at).toEqual([[rest.x, rest.y], [rest.x, rest.y], [swung.x, swung.y]]);
    expect(far(rest, swung)).toBeGreaterThan(3);
  });

  it("glowBox 는 한 바퀴 동안의 빛무리를 다 덮는다(그 칸만 다시 그려도 안 잘린다)", async () => {
    const { glowAt, glowBox } = await import("./gift-shape.js");
    const orbit = validateShape({ glow: "blue", parts: [rr(0, -10, 20, 20, "gray"), { t: "circle", x: 6, y: -10, r: 2, c: "blue", mv: "spin", ax: 0, ay: -10 }] });
    const hop = validateShape({ glow: "pink", parts: [rr(0, -5, 8, 8, "pink", { mv: "bob" })] });
    for (const s of [hang, orbit, hop]) {
      const [x0, y0, x1, y1] = glowBox(s)!;
      for (let t = 0; t < 12; t += 0.05) {
        const g = glowAt(s, t)!;
        expect(g.x - g.r).toBeGreaterThanOrEqual(x0 - 1e-9); expect(g.x + g.r).toBeLessThanOrEqual(x1 + 1e-9);
        expect(g.y - g.r).toBeGreaterThanOrEqual(y0 - 1e-9); expect(g.y + g.r).toBeLessThanOrEqual(y1 + 1e-9);
      }
    }
  });
});

describe("비침(a)", () => {
  const ball = (o: object = {}) => ({ t: "circle", x: 0, y: -8, r: 8, c: "blue", ...o });
  it("0.2~0.9 를 0.05 단위로 받는다. 안 비침(0.9 초과)·숫자 아님은 칸을 안 둔다 — 옛 값은 그대로", async () => {
    const { hasSheer, MAX_PARTS } = await import("./gift-shape.js");
    expect(MAX_PARTS).toBe(40);
    const a = (v: unknown) => (validateShape({ parts: [ball({ a: v })] }).parts[0] as { a?: number }).a;
    expect(a(0.5)).toBe(0.5);
    expect(a(0.33)).toBe(0.35);
    expect(a(0.9)).toBe(0.9);
    expect(a(0.05)).toBe(0.2); // 너무 옅으면 안 보인다
    expect(a(-3)).toBe(0.2);
    for (const v of [1, 0.95, 7, "0.5", null, NaN, undefined, {}]) expect(validateShape({ parts: [ball({ a: v })] }).parts[0]).not.toHaveProperty("a");
    const s = validateShape({ parts: [ball(), ball({ a: 0.4, mv: "bob" })] });
    expect(s.parts[1]).toMatchObject({ a: 0.4, mv: "bob" }); // 움직임과 같이 쓸 수 있다
    expect(hasSheer(s)).toBe(true);
    expect(hasSheer(validateShape({ parts: [ball()] }))).toBe(false);
    expect(validateShape(s)).toEqual(s); // 다시 검사해도 같다(저장 → 읽기)
    expect(shapeBounds(s)).toEqual(shapeBounds(validateShape({ parts: [ball(), ball({ mv: "bob" })] }))); // 칸은 그대로
  });

  it("그릴 때 그 도형만 그만큼 옅게 칠하고(지금 투명도에 곱한다), 가장자리 그림자 밑칠은 안 비치는 도형에만 깐다", () => {
    const fills: { alpha: number; shadow: boolean; style: unknown }[] = [];
    const grad = { addColorStop: () => {} };
    const state: Record<string, unknown> = { globalAlpha: 0.5, shadowBlur: 0, fillStyle: "" };
    const stack: Record<string, unknown>[] = [];
    const ctx = new Proxy(state, {
      get: (t, k: string) => (k in t ? t[k]
        : k === "save" ? () => stack.push({ ...t }) : k === "restore" ? () => Object.assign(t, stack.pop())
        : k === "fill" ? () => fills.push({ alpha: t.globalAlpha as number, shadow: (t.shadowBlur as number) > 0, style: t.fillStyle })
        : k === "createLinearGradient" || k === "createRadialGradient" ? () => grad : k === "getTransform" ? () => ({ a: 1, b: 0 }) : () => {}),
      set: (t, k: string, v) => { t[k] = v; return true; },
    }) as unknown as CanvasRenderingContext2D;
    const shape = validateShape({ parts: [ball({ c: "brown" }), ball({ a: 0.4 })] });
    drawShape(ctx, shape, 0, 0, 1, 3);
    // 밑칠(그림자)은 안 비치는 도형 하나만, 그 뒤 두 도형을 칠한다: 안 비치는 것은 지금 투명도 그대로, 비치는 것은 0.5 × 0.4
    expect(fills.map((f) => [f.shadow, +f.alpha.toFixed(3)])).toEqual([[true, 0.5], [false, 0.5], [false, 0.2]]);
    expect(state.globalAlpha).toBe(0.5); // 그리고 나면 원래대로
    fills.length = 0;
    drawShape(ctx, validateShape({ parts: [ball({ c: "brown" }), ball()] }), 0, 0, 1, 3);
    expect(fills.map((f) => [f.shadow, f.alpha])).toEqual([[true, 0.5], [true, 0.5], [false, 0.5], [false, 0.5]]); // 옛 값은 예전 그대로
  });
});

describe("액자에 넣은 그림 가르기(framedOf — 틀·속지는 입체로, 그림은 납작하게)", () => {
  const frame = { t: "rrect", x: 0, y: -11, w: 26, h: 22, rad: 1.2, rot: 0, c: "brown" }, mat = { t: "rrect", x: 0, y: -11, w: 22, h: 18, rad: 0.4, rot: 0, c: "white" }, sun = { t: "circle", x: -3, y: -12, r: 4, c: "yellow" };
  it("네코가 그린 그림 액자: 앞의 두 도형이 틀·속지, 뒤가 그림", () => {
    const f = framedOf(validateShape({ v: 1, parts: [frame, mat, sun] }));
    expect(f?.frame.parts.length).toBe(2);
    expect(f?.picture.parts.map((p) => p.t)).toEqual(["circle"]);
  });
  it("사진·낙서 액자(img)와 액자 모양이 아닌 것은 가르지 않는다", () => {
    expect(framedOf(validateShape({ v: 1, parts: [frame, mat], img: { x: 0, y: -11, w: 18, h: 14, src: "data:image/png;base64,AAAA" } }))).toBeNull();
    expect(framedOf(validateShape({ v: 1, parts: [sun, frame, mat] }))).toBeNull();
    expect(framedOf(validateShape({ v: 1, parts: [frame, { ...mat, x: 3 }, sun] }))).toBeNull();
  });
});

describe("도트로 줄일 캔버스의 음영(setShapeStepped)", () => {
  /** 칠한 그라디언트의 색 자리들(캔버스가 없는 시험이라 납작하게 칠하는 길 — 음영을 나누는 규칙은 같다) */
  const stopsOf = (stepped: boolean) => {
    const stops: [number, string][] = [];
    const grad = { addColorStop: (k: number, c: string) => { stops.push([k, c]); } };
    const ctx = new Proxy({} as Record<string, unknown>, { get: (_, k: string) => (k === "createLinearGradient" ? () => grad : k === "getTransform" ? undefined : () => {}), set: () => true }) as unknown as CanvasRenderingContext2D;
    if (stepped) setShapeStepped(ctx, 1);
    drawShape(ctx, validateShape({ parts: [{ t: "circle", x: 0, y: -10, r: 8, c: "yellow" }] }), 0, 0, 1);
    return stops;
  };
  it("색이 바뀌는 자리마다 뚝 끊긴다 — 두 색 사이로 번지는 구간이 없다(사용자 2026-12-26: 달이 2D 그림으로 보인다)", () => {
    const s = stopsOf(true);
    expect(new Set(s.map(([, c]) => c)).size).toBe(3);
    for (let i = 1; i < s.length; i++) if (s[i][1] !== s[i - 1][1]) expect(s[i][0]).toBe(s[i - 1][0]);
    expect(s[0][0]).toBeGreaterThan(0); expect(s[s.length - 1][0]).toBe(1);
  });
  it("표시하지 않은 캔버스는 예전처럼 번진다", () => {
    expect(stopsOf(false).map(([k]) => k)).toEqual([0, 0.45, 1]);
  });
});

describe("픽셀 모드에서 잔 칸으로 그릴 도형(fineParts)", () => {
  const moon = validateShape({ parts: [{ t: "circle", x: 0, y: -10, r: 10, c: "yellow" }, { t: "circle", x: 0, y: -10, r: 8.6, c: "yellow.light" }, { t: "circle", x: -3, y: -13, r: 2.6, c: "yellow.dark" }, { t: "dot", x: 4, y: -8, r: 0.6, c: "yellow" }] });
  it("큰 원은 도트가 굵어도 큰 칸이고 구덩이·점만 잔 칸이다(사용자 2026-12-26: 2개 그림 겹쳐둔 거 같다)", () => {
    for (const dpu of [0.76, 0.5]) expect([...fineParts(moon, dpu)]).toEqual(moon.parts.slice(2)); // 기본·굵은 도트
    expect([...fineParts(moon, 1.5)]).toEqual([moon.parts[3]]); // 자잘한 도트: 구덩이도 여덟 칸이라 큰 칸으로 충분하다
    for (const dpu of [0.1, 0.25, 0.5, 1, 2]) for (const big of moon.parts.slice(0, 2)) expect(fineParts(moon, dpu).has(big)).toBe(false);
  });
  it("액자는 안의 그림만", () => {
    const r = (w: number, h: number, c: string) => ({ t: "rrect", x: 0, y: -11, w, h, rad: 0.5, rot: 0, c });
    const f = validateShape({ parts: [r(26, 22, "brown"), r(21, 17, "white"), r(19, 15, "blue")] });
    expect([...fineParts(f, 0.76, true)]).toEqual([f.parts[2]]);
  });
});
