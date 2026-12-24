// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

/** 입을 것 그리기(docs/neko-wear.md §3): 그 자리의 칸에 그리고, 코드가 검사·보정한 뒤 한 번 고치게 한다. 모델은 흉내 */
const h = vi.hoisted(() => ({ completion: vi.fn() }));
vi.mock("../llm-client", () => ({ fetchCompletionMessage: (...a: unknown[]) => h.completion(...a) }));

import { cutsFor, drawWear, wearProblems } from "./wear-draw";
import { DEFAULT_SHAPE, MAX_PARTS, validateShape } from "../../neko/engine/gift-shape";
import { WEAR_CUT_GUIDE, WEAR_GUIDE } from "../../neko/look/wearSlots";

const call = (name: string, params: Record<string, unknown>) => ({ text: "", reasoning: "", toolCalls: [{ id: "x", name, params }] });
const part = (x: number, y: number) => ({ t: "rrect", x, y, w: 10, h: 4, rad: 1, rot: 0, c: "red" });
const SHAPE = { parts: [part(0, -10), part(0, -16)] };
/** 캔버스가 있는 척(그림을 보여 주는 고치기 호출이 가게) */
const withCanvas = () => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(new Proxy({}, { get: () => () => ({ addColorStop() {} }), set: () => true }) as never);
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/png;base64,AA==");
};

beforeEach(() => { h.completion.mockReset(); vi.restoreAllMocks(); });

describe("검사·보정", () => {
  it("칸 밖 도형·상한 넘친 도형·쓸 만한 도형 없음을 글로 — 문제없으면 빈 목록", () => {
    expect(wearProblems(SHAPE, validateShape(SHAPE))).toEqual([]);
    const off = { parts: [part(30, -10), { t: "poly", pts: [[0, 0], [5, -40], [-5, -5]], c: "red" }, part(0, -10)] };
    expect(wearProblems(off, validateShape(off))).toEqual([expect.stringContaining("칸 밖으로 나간 도형 2개")]);
    const many = { parts: Array.from({ length: MAX_PARTS + 3 }, () => part(0, -10)) };
    expect(wearProblems(many, validateShape(many))).toEqual([expect.stringContaining(`뒤의 3개가 버려졌다`)]);
    const dots = { parts: [{ t: "dot", x: 0, y: -4, r: 1, c: "red" }] };
    expect(validateShape(dots)).toBe(DEFAULT_SHAPE);
    expect(wearProblems(dots, validateShape(dots))[0]).toContain("쓸 만한 도형이 없다");
  });
});

describe("그리기", () => {
  it("그 자리 설명을 싣고(시스템 프롬프트·예시 물건 없음) 그린 뒤, 그림과 검사 결과로 한 번 고친다", async () => {
    withCanvas();
    const fixed = { parts: [part(0, -12), part(0, -20), part(0, -6)] };
    h.completion.mockResolvedValueOnce(call("wear_draw", { wear_shape: { parts: [part(40, -10), part(0, -16)] } }));
    h.completion.mockResolvedValueOnce(call("wear_fix", { wear_shape: fixed }));
    const d = await drawWear("목둘레", "neck", "골목에서 찾았어");
    expect(d!.shape).toEqual(validateShape(fixed));
    expect(d!.problems).toEqual([expect.stringContaining("칸 밖으로 나간 도형 1개")]);
    const [first, second] = h.completion.mock.calls;
    const ask = JSON.stringify(first[0]);
    expect(ask).toContain(JSON.stringify(WEAR_GUIDE.neck).slice(1, -1));
    expect(ask).toContain("그릴 것: 목둘레");
    expect(ask).not.toMatch(/예:|예시|예\)/);
    expect(JSON.stringify(first[1])).toContain("wear_draw");
    const fix = JSON.stringify(second[0]);
    expect(fix).toContain("앱이 검사하다 고친 것");
    expect(fix).toContain("image_url");
  });

  it("고칠 데가 없으면(keep) 처음 것, 고친 것이 쓸 만하지 않으면 처음 것, 둘 다 안 되면 null", async () => {
    withCanvas();
    h.completion.mockResolvedValueOnce(call("wear_draw", { wear_shape: SHAPE }));
    h.completion.mockResolvedValueOnce(call("wear_fix", { keep: true }));
    expect((await drawWear("a", "head"))!.shape).toEqual(validateShape(SHAPE));
    h.completion.mockResolvedValueOnce(call("wear_draw", { wear_shape: SHAPE }));
    h.completion.mockResolvedValueOnce(call("wear_fix", { wear_shape: { parts: [{ t: "dot", x: 0, y: -2, r: 1, c: "red" }] } }));
    expect((await drawWear("a", "head"))!.shape).toEqual(validateShape(SHAPE));
    h.completion.mockResolvedValueOnce(call("wear_draw", { wear_shape: { parts: [] } }));
    h.completion.mockResolvedValueOnce(call("wear_fix", { keep: true }));
    expect(await drawWear("a", "top")).toBeNull();
    h.completion.mockResolvedValueOnce(null);
    expect(await drawWear("a", "tail")).toBeNull();
  });

  it("윗옷·아랫옷 자리면 본(wear_cut)도 고른다 — 그 자리를 차지하는 본만, 본 이름과 덮는 곳만(예시 없음). 다른 자리엔 본 칸이 없다", async () => {
    expect(cutsFor("top")).toEqual(["full", "top", "jacket", "cape", "dress", "free"]);
    expect(cutsFor("bottom")).toEqual(["full", "pants", "dress", "free"]);
    expect(cutsFor("head")).toEqual([]);
    h.completion.mockResolvedValueOnce(call("wear_draw", { wear_shape: SHAPE, wear_cut: "jacket" })); // 캔버스가 없어 고치기 호출은 안 간다
    const d = await drawWear("겉옷", "top");
    expect(d).toMatchObject({ slot: "top", wearCut: "jacket", problems: [] });
    const tool = JSON.stringify(h.completion.mock.calls[0][1]);
    expect(tool).toContain('"wear_cut"');
    expect(tool).toContain('"enum":["full","top","jacket","cape","dress","free"]');
    expect(tool).toContain(JSON.stringify(WEAR_CUT_GUIDE.jacket).slice(1, -1));
    expect(tool).not.toMatch(/예:|예시|예\)/);
    h.completion.mockResolvedValueOnce(call("wear_draw", { wear_shape: SHAPE }));
    const hat = await drawWear("모자", "head");
    expect(hat).toMatchObject({ slot: "head" });
    expect(hat!.wearCut).toBeUndefined();
    expect(JSON.stringify(h.completion.mock.calls[1][1])).not.toContain("wear_cut");
  });

  it("장식(wear_deco)은 골라도 되고 안 골라도 된다 — 아는 값만 모양의 deco 에 남고, 고치기에서 다시 고르면 그것. 그 자리의 본에 달 수 있는 칸만 보여 준다", async () => {
    withCanvas();
    h.completion.mockResolvedValueOnce(call("wear_draw", { wear_shape: SHAPE, wear_cut: "cape", wear_deco: { neck: "hood", hem: "zigzag", c: "gold" } }));
    h.completion.mockResolvedValueOnce(call("wear_fix", { keep: true, wear_deco: { neck: "lace" } }));
    expect((await drawWear("망토", "top"))!.shape).toEqual({ ...validateShape(SHAPE), deco: { neck: "hood", c: "gold" } }); // 그대로 두기면 처음 것
    expect(JSON.stringify(h.completion.mock.calls[1][0])).toContain("지금 장식");
    h.completion.mockResolvedValueOnce(call("wear_draw", { wear_shape: SHAPE, wear_cut: "pants", wear_deco: { hem: "rib" } }));
    h.completion.mockResolvedValueOnce(call("wear_fix", { wear_deco: { pocket: "flap" } }));
    expect((await drawWear("바지", "bottom"))!.shape.deco).toEqual({ pocket: "flap" });
    h.completion.mockResolvedValueOnce(call("wear_draw", { wear_shape: SHAPE, wear_cut: "top" }));
    h.completion.mockResolvedValueOnce(call("wear_fix", { keep: true }));
    expect((await drawWear("옷", "top"))!.shape).not.toHaveProperty("deco");
    const props = (h.completion.mock.calls[0][1] as { tools: { function: { parameters: { required: string[]; properties: { wear_deco: { properties: object } } } } }[] }).tools[0].function.parameters;
    expect(Object.keys(props.properties.wear_deco.properties)).toEqual(["neck", "hem", "close", "pocket", "len", "c"]);
    expect(props.required).not.toContain("wear_deco");
    expect(JSON.stringify(props)).not.toMatch(/예:|예시|예\)/);
  });

  it("본이 없거나 자리에 안 맞으면 검사가 고칠 거리로 알리고, 고치기에서 고른 본을 따른다 — 못 고르면 그 자리의 기본 본. 두 자리 본이면 윗옷 자리에 놓인다", async () => {
    withCanvas();
    h.completion.mockResolvedValueOnce(call("wear_draw", { wear_shape: SHAPE, wear_cut: "jacket" })); // 아랫옷 자리에 자켓
    h.completion.mockResolvedValueOnce(call("wear_fix", { keep: true, wear_cut: "dress" }));
    const d = await drawWear("옷", "bottom");
    expect(d!.problems).toEqual([expect.stringContaining("본(wear_cut)이 없거나 아랫옷 자리에 안 맞는다")]);
    expect(JSON.stringify(h.completion.mock.calls[1][0])).toContain("앱이 검사하다 고친 것");
    expect(d).toMatchObject({ slot: "top", wearCut: "dress" }); // 치마 달린 옷은 윗옷 자리에 놓이고 아랫옷도 차지한다
    h.completion.mockResolvedValueOnce(call("wear_draw", { wear_shape: SHAPE }));
    h.completion.mockResolvedValueOnce(call("wear_fix", { keep: true }));
    expect(await drawWear("옷", "bottom")).toMatchObject({ slot: "bottom", wearCut: "pants" });
  });
});
