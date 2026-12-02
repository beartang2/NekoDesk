import { describe, expect, it, vi } from "vitest";

/** 선물 그리기 지시엔 그리는 법만 — 본보기 물건·예시 물건 이름이 없다(0.1.25, 사용자: 편향되는 예시는 싫다) */
const h = vi.hoisted(() => ({ sent: [] as string[], extra: {} as Record<string, unknown>, fix: undefined as unknown, parts: undefined as unknown }));
vi.mock("./llm-client", () => ({
  fetchCompletionMessage: async (m: unknown, p: unknown) => {
    h.sent.push(JSON.stringify([m, p]));
    // 고치기 호출(gift_shape_fix): h.fix 가 있으면 그 답, 없으면 못 받은 것
    if (JSON.stringify(p).includes("gift_shape_fix")) return h.fix === undefined ? null : { text: "", toolCalls: [{ name: "gift_shape_fix", params: h.fix }] };
    if (h.parts) return { text: "", toolCalls: [{ name: "gift_draw", params: { gift_shape: { parts: h.parts }, ...h.extra } }] };
    return { text: "", toolCalls: [{ name: "gift_draw", params: { gift_shape: { parts: [{ t: "circle", x: 0, y: -8, r: 8, c: "red" }] }, ...h.extra } }] };
  },
}));

import { DRAW_TOKENS, GIFT_SHAPE_SCHEMA, drawGift, partsCut } from "./gift-draw";

describe("gift_draw 지시", () => {
  it("본보기·예시 물건 없이 그리는 규칙만", async () => {
    const g = await drawGift("은행잎", "노랗다");
    expect(g?.shape.parts).toHaveLength(1);
    const first = h.sent[0];
    expect(first).toContain("그릴 물건: 은행잎");
    expect(first).toContain("도형 8~28개");
    for (const w of ["본보기", "도토리", "단풍잎", "열쇠", "병뚜껑", "솔방울", "반딧불", "등불"]) expect(first).not.toContain(w);
  });
  it("움직임(mv·축)은 그리기·고치기 도구의 도형 칸에 있다 — 종류와 적는 법만. 가구 그리기도 같은 칸을 쓴다", async () => {
    h.sent.length = 0;
    await drawGift("은행잎");
    for (const sent of h.sent) {
      const part = JSON.parse(sent)[1].tools[0].function.parameters.properties.gift_shape.properties.parts.items.properties;
      expect(part.mv.enum).toEqual(["spin", "swing", "bob"]);
      expect(Object.keys(part)).toEqual(expect.arrayContaining(["ax", "ay"]));
    }
    expect(h.sent.length).toBeGreaterThan(0);
    expect(GIFT_SHAPE_SCHEMA.properties.parts.items.properties.mv.enum).toEqual(["spin", "swing", "bob"]);
  });
  it("혼자 달리기(gift_run)는 true 일 때만 모양에 붙는다 — 고친 모양에도. 도구 설명은 뜻만(예시 물건 없이)", async () => {
    h.sent.length = 0;
    h.extra = { gift_run: true };
    expect((await drawGift("은행잎"))?.shape.run).toBe(true);
    const run = JSON.parse(h.sent[0])[1].tools[0].function.parameters.properties.gift_run;
    expect(run.type).toBe("boolean");
    h.extra = { gift_run: "yes" };
    expect(await drawGift("은행잎")).not.toHaveProperty("shape.run");
    h.extra = {};
    expect(await drawGift("은행잎")).not.toHaveProperty("shape.run");
  });
});

/** 고치기 단계는 그린 그림을 보여 줘야 돈다 — 캔버스를 흉내 낸다(그림 내용은 안 본다) */
function withCanvas() {
  const ctx = new Proxy({}, { get: (_, k) => (k === "createLinearGradient" || k === "createRadialGradient" ? () => ({ addColorStop: () => {} }) : k === "getTransform" ? () => ({ a: 1, b: 0 }) : () => {}), set: () => true });
  vi.stubGlobal("document", { createElement: () => ({ getContext: () => ctx, toDataURL: () => "data:image/png;base64,AA" }) });
}

describe("고치기 단계(선물): 그대로 둘지는 모델이 고른다", () => {
  const first = { t: "circle", x: 0, y: -8, r: 8, c: "red" };
  it("keep 을 고르면 처음 그림을 손대지 않고 쓴다(같은 객체) — 모양을 같이 냈어도", async () => {
    withCanvas();
    h.sent.length = 0;
    h.fix = { keep: true };
    const d = (await drawGift("은행잎"))!;
    expect(d.shape).toBe(d.first);
    expect(d.shape.parts).toMatchObject([first]);
    h.fix = { keep: true, gift_shape: { parts: [{ t: "rrect", x: 0, y: -4, w: 8, h: 8, c: "blue" }] } };
    const e = (await drawGift("은행잎"))!;
    expect(e.shape).toBe(e.first);
    // 도구: keep 칸이 있고 gift_shape 는 꼭 내지 않아도 된다. 지시도 keep 을 말한다
    const [msgs, params] = JSON.parse(h.sent[1]);
    const fn = params.tools[0].function.parameters;
    expect(fn.properties.keep.type).toBe("boolean");
    expect(fn.required ?? []).not.toContain("gift_shape");
    expect(JSON.stringify(msgs)).toContain("keep 만 true");
    vi.unstubAllGlobals();
  });
  it("고친 모양을 내면 그것을 쓰고, 고치기를 못 받으면 처음 그림", async () => {
    withCanvas();
    h.fix = { gift_shape: { parts: [{ t: "rrect", x: 0, y: -4, w: 8, h: 8, rad: 1, rot: 0, c: "blue" }] } };
    const d = (await drawGift("은행잎"))!;
    expect(d.shape.parts).toMatchObject([{ t: "rrect", c: "blue" }]);
    expect(d.first.parts).toMatchObject([first]);
    h.fix = undefined;
    const e = (await drawGift("은행잎"))!;
    expect(e.shape).toBe(e.first);
    vi.unstubAllGlobals();
  });
});

describe("도형 상한과 출력 예산", () => {
  it("그리기·다시 그리기 호출만 출력 예산을 올린다(DRAW_TOKENS)", async () => {
    withCanvas();
    h.sent.length = 0;
    h.fix = { keep: true };
    await drawGift("은행잎");
    expect(h.sent.map((s) => JSON.parse(s)[1].max_tokens)).toEqual([DRAW_TOKENS, DRAW_TOKENS]);
    expect(DRAW_TOKENS).toBeGreaterThanOrEqual(4096);
    vi.unstubAllGlobals();
  });
  it("스키마 설명은 상한(40)까지 채우라고 하지 않는다", () => {
    expect(GIFT_SHAPE_SCHEMA.description).toContain("도형 8~28개");
    expect(GIFT_SHAPE_SCHEMA.description).not.toContain("40");
  });
  it("상한에 걸려 버려지면 그 수를 돌려주고 로그에 남긴다. 안 걸리면 조용하다", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const dot = { t: "circle", x: 0, y: -8, r: 8, c: "red" };
    h.parts = Array.from({ length: 46 }, () => dot);
    const d = (await drawGift("은행잎"))!;
    expect(d.shape.parts).toHaveLength(40);
    expect(d.cut).toBe(6);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toMatch(/은행잎.*46개.*6개.*40/);
    warn.mockClear();
    h.parts = Array.from({ length: 40 }, () => dot);
    expect((await drawGift("은행잎"))!.cut).toBe(0);
    expect(partsCut("x", null)).toBe(0);
    expect(warn).not.toHaveBeenCalled();
    h.parts = undefined;
    warn.mockRestore();
  });
});

describe("비침(a) 칸", () => {
  it("도형 칸에 적는 법만 있다(재질·물건 이름 없이). 받은 값은 모양에 남는다", async () => {
    const a = GIFT_SHAPE_SCHEMA.properties.parts.items.properties.a;
    expect(a.type).toBe("number");
    for (const w of ["유리", "물", "빛", "얼음", "병", "창", "예"]) expect(a.description).not.toContain(w);
    h.parts = [{ t: "circle", x: 0, y: -8, r: 8, c: "red" }, { t: "circle", x: 0, y: -8, r: 6, c: "white", a: 0.4 }];
    expect((await drawGift("은행잎"))!.shape.parts[1]).toMatchObject({ a: 0.4 });
    h.parts = undefined;
  });
});
