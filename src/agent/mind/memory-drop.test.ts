import { beforeEach, expect, it, vi } from "vitest";
const h = vi.hoisted(() => ({ gone: [] as number[], sent: [] as unknown[] }));
vi.mock("../../api/tauri", () => ({ memoryApi: { delete: vi.fn(async (id: number) => { h.gone.push(id); return id !== 9; }) } }));
vi.mock("../../lib/events", () => ({ appEvents: { emit: (...a: unknown[]) => h.sent.push(a) } }));
import { forgetGate, forgetMemories, noteSeen } from "./memory-drop";
beforeEach(() => { h.gone = []; h.sent = []; });

it("찾아 본 기억만: 확인 창엔 저장된 글이 뜨고, '항상'이 없는 위험 표시다", () => {
  noteSeen([{ id: 3, content: "커피를 싫어한다" }]); const g = forgetGate({ ids: [3, 3] }); expect(g).toMatchObject({ preview: "- 커피를 싫어한다", isDangerous: true });
  expect(() => forgetGate({ ids: [4] })).toThrow(/찾아 본 기억이 아니야/); expect(() => forgetGate({})).toThrow(/ids/);
});
it("확인을 받아야 지우고, 지운 것은 다시 못 지운다", async () => {
  noteSeen([{ id: 5, content: "A" }, { id: 9, content: "B" }]); await expect(forgetMemories({ ids: [5] })).rejects.toThrow(/확인/); expect(h.gone).toEqual([]);
  expect(await forgetMemories({ ids: [5, 9], __approved: true })).toEqual({ gone: ["A"], missing: ["B"] }); expect(h.gone).toEqual([5, 9]); expect(h.sent).toHaveLength(1);
  await expect(forgetMemories({ ids: [5], __approved: true })).rejects.toThrow(/찾아 본/);
});
