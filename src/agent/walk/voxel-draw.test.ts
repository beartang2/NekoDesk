import { beforeEach, expect, it, vi } from "vitest";

const ask = vi.fn();
vi.mock("../llm-client", () => ({ fetchCompletionMessage: (...a: unknown[]) => ask(...a) }));
import { drawVoxel } from "./voxel-draw";
import { validateShape } from "../../neko/engine/gift-shape";

const mug = { parts: [{ t: "tube", x: 0, y: 6, z: 0, r: 6, len: 12, axis: "y", c: "blue" }, { t: "tube", x: 0, y: 8, z: 0, r: 4.5, len: 12, axis: "y", c: "blue", cut: true }] };
const reply = (name: string, params: unknown) => ({ toolCalls: [{ name, params }] });
beforeEach(() => ask.mockReset());

it("이름·설명·전에 그린 그림을 주고, 검사를 거친 입체 모양을 돌려준다", async () => {
  ask.mockResolvedValueOnce(reply("voxel_draw", { voxel_shape: mug }));
  const d = await drawVoxel("머그컵", "하늘색", validateShape({ parts: [{ t: "circle", x: 0, y: -8, r: 8, c: "blue" }] }));
  expect(d!.shape.parts).toHaveLength(2); expect(d!.shape.parts[1].cut).toBe(true);
  const text = (ask.mock.calls[0][0] as { content: string }[])[1].content;
  for (const w of ["머그컵", "하늘색", '"circle"']) expect(text).toContain(w);
});
it("요청이 실패하거나 쓸 도형이 없으면 null", async () => {
  ask.mockRejectedValueOnce(new Error("LLM error 500")); expect(await drawVoxel("컵")).toBeNull();
  ask.mockResolvedValueOnce(reply("voxel_draw", { voxel_shape: { parts: [] } })); expect(await drawVoxel("컵")).toBeNull();
});
