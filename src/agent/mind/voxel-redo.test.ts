// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";
const h = vi.hoisted(() => ({ kv: new Map<string, string>(), asked: [] as string[], drawn: [] as string[], pick: null as unknown, fail: new Set<string>(), during: null as null | (() => void), budget: null as string | null }));
vi.mock("../../api/tauri", async (orig) => ({ ...(await orig<object>()), settingsApi: { get: async (k: string) => h.kv.get(k) ?? null, set: async (k: string, v: string) => void h.kv.set(k, v) } }));
vi.mock("../llm-client", () => ({ fetchCompletionMessage: vi.fn(async (m: { content: string }[]) => { h.asked.push(m[1].content); return { text: "", toolCalls: h.pick === null ? [] : [{ id: "1", name: "voxel_pick", params: { ids: h.pick } }] }; }) }));
vi.mock("../walk/voxel-draw", () => ({ drawVoxel: vi.fn(async (title: string) => { h.drawn.push(title); h.during?.(); if (h.fail.has(title)) return null; const shape = { v: 1, parts: [{ t: "ball", x: 0, y: 8, z: 0, rx: 8, ry: 8, rz: 8, c: "red" }] }; return { shape, first: shape }; }) }));
vi.mock("../../stores/claudeBudget", () => ({ autoBlockReason: () => h.budget, budgetBlockReason: () => null }));
import { validateShape } from "../../neko/engine/gift-shape";
import { useNekoApp } from "../../neko/director/stores";
import { BASE_FURNITURE, useNekoFurniture } from "../../neko/furniture/furniture";
import { useNekoGifts, type NekoGift } from "../../neko/gifts";
import { madeOf, useVoxelMade } from "../../neko/voxel/voxelMade";
import { useSettingsStore } from "../../stores/settingsStore";
import { VOXEL_DAY_MAX, redoInBlocks, voxelTodos } from "./voxel-redo";

const shape = (r: number) => validateShape({ parts: [{ t: "circle", x: 0, y: -10, r, c: "red" }] }), g = (id: string, more: object = {}) => ({ id, title: `물건${id}`, body: "", at: "2026-12-01T00:00:00Z", shape: shape(8), ...more }) as NekoGift;
const day = (n: number) => new Date(2026, 11, n, 14);
beforeEach(() => {
  h.kv.clear(); h.asked = []; h.drawn = []; h.pick = null; h.fail.clear(); h.during = null; h.budget = null; useSettingsStore.setState({ llmUrl: "claude://claude-haiku-5-5", modelParams: null });
  useVoxelMade.setState({ made: {}, today: { day: "", n: 0, rest: false }, failed: {}, loaded: false }); useNekoFurniture.setState({ items: BASE_FURNITURE, loaded: true });
  useNekoGifts.setState({ loaded: true, gifts: [..."abcdefg"].map((id) => g(id)) });
});

it("목록: 놓인 것부터, 액자·입을 것·그림 선물·기본 가구는 뺀다", () => {
  useNekoGifts.setState({ gifts: [g("a"), g("b", { placed: { at: "dock", surface: "floor", u: 0.5 } }), g("f", { frame: true }), g("w", { wear: { slot: "head" } })] }); expect(voxelTodos().map((t) => [t.id, t.where])).toEqual([["b", "거실"], ["a", "선물함"]]);
});
it("네코가 고른 것만 그 차례로 만들고, 저장해 두었다가 다시 켜도 쓴다. 그림이 바뀌면 안 쓴다", async () => {
  h.pick = ["c", "없는것", "a", "c"]; expect(await redoInBlocks(undefined, day(1))).toBe(2); expect(h.drawn).toEqual(["물건c", "물건a"]); expect(h.asked[0]).toContain(`${VOXEL_DAY_MAX}개까지`);
  useVoxelMade.setState({ made: {}, loaded: false }); await useVoxelMade.getState().load(); const { made } = useVoxelMade.getState(); expect(madeOf(made, "a", shape(8))).not.toBeNull(); expect(madeOf(made, "a", shape(5))).toBeNull(); expect(voxelTodos().map((t) => t.id)).toEqual(["b", "d", "e", "f", "g"]);
});
it("하루 최대치까지만. 다음 날엔 다시 묻는다", async () => {
  h.pick = [..."abcdefg"]; expect(await redoInBlocks(undefined, day(1))).toBe(VOXEL_DAY_MAX); expect(await redoInBlocks(undefined, day(1))).toBe(0); expect(h.asked).toHaveLength(1); expect(await redoInBlocks(undefined, day(2))).toBe(2); expect(await redoInBlocks(undefined, day(3))).toBe(0); expect(h.asked).toHaveLength(2);
});
it("쉬겠다고 하면 그날은 더 안 묻고, 답을 못 들으면 다음에 다시 묻는다", async () => {
  expect(await redoInBlocks(undefined, day(1))).toBe(0); h.pick = []; await redoInBlocks(undefined, day(1)); await redoInBlocks(undefined, day(1)); expect(h.asked).toHaveLength(2); expect(h.drawn).toEqual([]);
});
it("사용자가 돌아오거나 예산이 막히면 만들던 것까지만", async () => {
  h.pick = ["a", "b"]; h.during = () => useNekoApp.setState({ lastActiveAt: useNekoApp.getState().lastActiveAt + 1 }); expect(await redoInBlocks(undefined, day(1))).toBe(1); h.during = () => { h.budget = "예산"; }; expect(await redoInBlocks(undefined, day(1))).toBe(1); expect(h.drawn).toHaveLength(2);
});
it("두 번 못 만든 것은 그만 해 보고(실패도 최대치에 센다), 없어진 물건의 것은 버린다", async () => {
  h.pick = ["a"]; h.fail.add("물건a"); await redoInBlocks(undefined, day(1)); expect(useVoxelMade.getState().today.n).toBe(1); await redoInBlocks(undefined, day(1)); expect(voxelTodos().some((t) => t.id === "a")).toBe(false);
  h.pick = ["b"]; await redoInBlocks(undefined, day(1)); expect(useVoxelMade.getState().made["b"]).toBeTruthy(); useNekoGifts.setState({ gifts: [g("c")] }); h.pick = []; await redoInBlocks(undefined, day(2)); expect(useVoxelMade.getState().made).toEqual({}); expect(useVoxelMade.getState().failed).toEqual({});
});
