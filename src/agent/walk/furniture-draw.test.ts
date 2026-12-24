import { describe, expect, it, vi } from "vitest";

/** 자유 가구 그리기(docs/neko-furniture-free.md §5): 그리는 법·축척만 준다(예시 물건 없음), 받은 자리는 코드가 검사한다 */
const h = vi.hoisted(() => ({ sent: [] as string[], reply: null as unknown, fix: undefined as unknown }));
vi.mock("../llm-client", () => ({
  fetchCompletionMessage: async (m: unknown, p: unknown) => {
    h.sent.push(JSON.stringify([m, p]));
    // 고치기 호출(furniture_fix): h.fix 가 있으면 그 답, 없으면 못 받은 것
    if (JSON.stringify(p).includes("furniture_fix")) return h.fix === undefined ? null : { text: "", toolCalls: [{ name: "furniture_fix", params: h.fix }] };
    return h.reply;
  },
}));

import { drawFurniture } from "./furniture-draw";

const rr = (x: number, y: number, w: number, h: number) => ({ t: "rrect", x, y, w, h, rad: 0, rot: 0, c: "brown" });

describe("furniture_draw", () => {
  it("고양이 키 축척과 그리는 법만 주고(예시 물건 없음), 대충 짚은 자리를 그림 윤곽에 맞춘다", async () => {
    h.reply = { text: "", toolCalls: [{ name: "furniture_draw", params: {
      furniture_shape: { parts: [rr(0, -10, 24, 2), rr(-10, -4.5, 2, 9), rr(10, -4.5, 2, 9)] },
      furniture_uses: [{ u: "perch", y: -13, x0: -6, x1: 9 }, { u: "inside", x0: -5, x1: 5, rim: -6, front: [] }],
    } }] };
    const d = await drawFurniture("나무 걸상", "낮고 넓다");
    expect(d?.uses).toEqual([{ u: "perch", y: -11, x0: -11.5, x1: 11.5 }]);
    const first = h.sent[0];
    expect(first).toContain("그릴 가구: 나무 걸상");
    expect(first).toContain("고양이 키가 12칸");
    expect(first).toContain("furniture_uses");
    for (const w of ["본보기", "도토리", "단풍잎", "열쇠", "소파", "상자", "캣타워", "의자", "탁자"]) expect(first).not.toContain(w);
  });
  it("못 그렸거나 가구라기엔 너무 낮으면 null", async () => {
    h.reply = null;
    expect(await drawFurniture("x")).toBeNull();
    h.reply = { text: "", toolCalls: [{ name: "furniture_draw", params: { furniture_shape: { parts: [rr(0, -1, 20, 2)] }, furniture_uses: [] } }] };
    expect(await drawFurniture("깔개")).toBeNull();
  });
  it("도형마다 움직임(mv·축)을 적을 수 있다 — 종류와 적는 법만(예시 물건 없이). 받은 움직임은 모양에 남고, 혼자 달리기는 가구에 없다", async () => {
    h.sent.length = 0;
    h.reply = { text: "", toolCalls: [{ name: "furniture_draw", params: {
      furniture_shape: { run: true, parts: [rr(0, -10, 24, 2), rr(-10, -4.5, 2, 9), rr(10, -4.5, 2, 9), { ...rr(14, -15, 6, 1), mv: "spin", ax: 14, ay: -15 }, { ...rr(-14, -13, 2, 2), mv: "hop" }] },
      furniture_uses: [{ u: "perch", y: -11, x0: -8, x1: 8 }],
    } }] };
    const d = await drawFurniture("가구");
    expect(d?.shape.parts[3]).toMatchObject({ mv: "spin", ax: 14, ay: -15 });
    expect(d?.shape.parts[4]).not.toHaveProperty("mv");
    expect(d?.shape).not.toHaveProperty("run");
    expect(d?.uses).toMatchObject([{ u: "perch", y: -11 }]);
    const tool = JSON.parse(h.sent[0])[1].tools[0].function.parameters.properties;
    expect(tool.furniture_shape.properties.parts.items.properties.mv.enum).toEqual(["spin", "swing", "bob"]);
    expect(Object.keys(tool)).not.toContain("furniture_run");
  });
});

describe("고치기 단계(가구): 크기와 쓰임새 자리만 받는다", () => {
  const sofa = { c: "blue", rad: 1 };
  const parts = [{ ...rr(0, -10, 24, 2), ...sofa }, rr(-10, -4.5, 2, 9), rr(10, -4.5, 2, 9), { t: "circle", x: 0, y: -13, r: 2, c: "yellow.light", a: 0.5 }];
  const draw = { text: "", toolCalls: [{ name: "furniture_draw", params: { furniture_shape: { parts }, furniture_uses: [{ u: "perch", y: -11, x0: -8, x1: 8 }] } }] };
  const canvas = () => {
    const ctx = new Proxy({}, { get: (_, k) => (k === "createLinearGradient" || k === "createRadialGradient" ? () => ({ addColorStop: () => {} }) : k === "getTransform" ? () => ({ a: 1, b: 0 }) : () => {}), set: () => true });
    vi.stubGlobal("document", { createElement: () => ({ getContext: () => ctx, toDataURL: () => "data:image/png;base64,AA" }) });
  };

  it("도구에 모양 칸이 없고 배율·자리만 있다. 그리는 법은 다시 주지 않는다(출력 예산도 기본 그대로)", async () => {
    canvas();
    h.sent.length = 0; h.reply = draw; h.fix = { furniture_scale: 1, furniture_uses: [{ u: "perch", y: -11, x0: -8, x1: 8 }] };
    await drawFurniture("가구");
    const [drawMsgs, drawParams] = JSON.parse(h.sent[0]), [fixMsgs, fixParams] = JSON.parse(h.sent[1]);
    const props = fixParams.tools[0].function.parameters.properties;
    expect(Object.keys(props).sort()).toEqual(["furniture_scale", "furniture_uses"]);
    expect(JSON.stringify(drawMsgs)).toContain("그리는 법:");
    expect(JSON.stringify(fixMsgs)).not.toContain("그리는 법:");
    expect(JSON.stringify(fixMsgs)).toContain("모양은 다시 그리지 않는다");
    expect(drawParams.max_tokens).toBeGreaterThanOrEqual(4096);
    expect(fixParams.max_tokens).toBeUndefined();
    expect(drawParams.tools[0].function.parameters.properties.furniture_shape.description).toContain("도형 8~32개");
    vi.unstubAllGlobals();
  });

  it("배율을 바꿔도 도형 수·종류·색·순서·비침은 처음 그림 그대로, 크기와 자리만 바뀐다", async () => {
    canvas();
    h.reply = draw; h.fix = { furniture_scale: 0.5, furniture_uses: [{ u: "perch", y: -11, x0: -8, x1: 8 }] };
    const d = (await drawFurniture("가구"))!;
    expect(d.scale).toBe(0.5);
    expect(d.shape.parts.map((p) => [p.t, p.c, (p as { a?: number }).a])).toEqual(d.first.parts.map((p) => [p.t, p.c, (p as { a?: number }).a]));
    expect(d.shape.parts[0]).toMatchObject({ w: 12, h: 1, y: -5 });
    expect(d.uses).toMatchObject([{ u: "perch", y: -5.5 }]); // 자리는 지금 그림의 칸으로 받아 코드가 같이 옮긴다
    // 모델이 모양을 같이 보내도 안 받는다
    h.fix = { furniture_scale: 1, furniture_uses: [{ u: "perch", y: -11, x0: -8, x1: 8 }], furniture_shape: { parts: [rr(0, -3, 30, 6)] } };
    const e = (await drawFurniture("가구"))!;
    expect(e.scale).toBe(1);
    expect(e.shape.parts).toHaveLength(4);
    expect(e.shape.parts[0]).toMatchObject({ w: 24, c: "blue" });
    vi.unstubAllGlobals();
  });

  it("자리만 고칠 수 있고, 고치기를 못 받거나 고친 것이 가구가 아니게 되면 처음 그린 것으로", async () => {
    canvas();
    h.reply = draw; h.fix = { furniture_scale: 1, furniture_uses: [] };
    expect((await drawFurniture("가구"))!.uses).toEqual([]);
    h.fix = undefined;
    const d = (await drawFurniture("가구"))!;
    expect(d.scale).toBe(1);
    expect(d.uses).toMatchObject([{ u: "perch", y: -11 }]);
    h.fix = { furniture_scale: "big" };
    expect((await drawFurniture("가구"))!).toMatchObject({ scale: 1, uses: [{ u: "perch", y: -11 }] });
    vi.unstubAllGlobals();
  });

  it("상한에 걸려 버려진 도형 수를 돌려주고 로그에 남긴다", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    h.fix = undefined;
    h.reply = { text: "", toolCalls: [{ name: "furniture_draw", params: { furniture_shape: { parts: [...parts, ...Array.from({ length: 40 }, () => rr(0, -1, 2, 2))] }, furniture_uses: [] } }] };
    const d = (await drawFurniture("가구"))!;
    expect(d.cut).toBe(4);
    expect(d.shape.parts).toHaveLength(40);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});
