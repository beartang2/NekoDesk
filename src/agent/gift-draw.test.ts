import { describe, expect, it, vi } from "vitest";

/** 선물 그리기 지시엔 그리는 법만 — 본보기 물건·예시 물건 이름이 없다(0.1.25, 사용자: 편향되는 예시는 싫다) */
const h = vi.hoisted(() => ({ sent: [] as string[], extra: {} as Record<string, unknown> }));
vi.mock("./llm-client", () => ({
  fetchCompletionMessage: async (m: unknown, p: unknown) => {
    h.sent.push(JSON.stringify([m, p]));
    return { text: "", toolCalls: [{ name: "gift_draw", params: { gift_shape: { parts: [{ t: "circle", x: 0, y: -8, r: 8, c: "red" }] }, ...h.extra } }] };
  },
}));

import { GIFT_SHAPE_SCHEMA, drawGift } from "./gift-draw";

describe("gift_draw 지시", () => {
  it("본보기·예시 물건 없이 그리는 규칙만", async () => {
    const g = await drawGift("은행잎", "노랗다");
    expect(g?.shape.parts).toHaveLength(1);
    const first = h.sent[0];
    expect(first).toContain("그릴 물건: 은행잎");
    expect(first).toContain("도형 8~20개");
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
