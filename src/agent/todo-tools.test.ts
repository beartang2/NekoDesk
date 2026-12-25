// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";

const api = vi.hoisted(() => ({
  list: vi.fn(async (): Promise<unknown[]> => [{ id: 7, content: "우유", status: "open", priority: null, due_at: "2026-12-01", created_at: "", completed_at: null }]),
  add: vi.fn(async (content: string, due_at: string | null, group: string | null) => ({ id: 8, content, status: "open", priority: null, due_at, created_at: "", completed_at: null, group_name: group })),
  setGroup: vi.fn(async (ids: number[]) => ids.length),
  update: vi.fn(async () => true),
  delete: vi.fn(async () => 0),
  reopen: vi.fn(async () => false),
}));
vi.mock("../api/tauri", async (orig) => ({ ...(await orig<typeof import("../api/tauri")>()), todosApi: api }));

import { getTool } from "./tool-registry";

describe("할 일 고치기·지우기·되돌리기 도구", () => {
  it("목록에 id 가 보여야 고칠 수 있다", async () => {
    const t = getTool("todo.list");
    // 이름이 앞, id 는 줄 끝 따로 떨어진 칸(사용자: 답에 "(id 33, 1014)" 가 나왔다)
    expect(t.summarize(await t.execute({}))).toBe("- 우유 [open] (마감: 2026-12-01) | id=7");
    expect(t.description).toContain("사용자에게 말하지 않는다");
  });

  it("todo.edit 는 준 것만 넘기고 clear_due 로 마감을 지운다", async () => {
    await getTool("todo.edit").execute({ id: 7, content: "두유" });
    expect(api.update).toHaveBeenLastCalledWith(7, { content: "두유", dueAt: undefined, clearDue: false });
    await getTool("todo.edit").execute({ id: 7, clear_due: true });
    expect(api.update).toHaveBeenLastCalledWith(7, { content: undefined, dueAt: undefined, clearDue: true });
    expect(getTool("todo.edit").summarize(false)).toContain("실패");
  });

  it("없는 id 는 실패로 알린다(schedule.delete 와 같게)", async () => {
    expect(getTool("todo.delete").summarize(await getTool("todo.delete").execute({ ids: [99] }))).toContain("삭제 실패");
    expect(getTool("todo.delete").summarize(2)).toBe("할 일 2개 삭제됨");
    expect(getTool("todo.reopen").summarize(await getTool("todo.reopen").execute({ id: 99 }))).toContain("실패");
  });
});

describe("할 일 묶음 도구(docs/neko-todo.md)", () => {
  it("todo.list 는 20개 넘게 다 보이고, 줄에 묶음 이름", async () => {
    api.list.mockResolvedValueOnce([
      { id: 1, content: "빨래", status: "open", priority: null, due_at: null, created_at: "", completed_at: null, group_name: "집" },
      ...Array.from({ length: 24 }, (_, i) => ({ id: i + 2, content: `할 일 ${i + 2}`, status: "open", priority: null, due_at: null, created_at: "", completed_at: null, group_name: null })),
    ]);
    const t = getTool("todo.list");
    const out = t.summarize(await t.execute({}));
    expect(out.split("\n")[0]).toBe("- 빨래 [open] (묶음: 집) | id=1");
    expect(out).toContain("id=25");
    expect(out).not.toContain("더 있음");
  });

  it("todo.add 는 묶음을 넘기고 결과에 보인다", async () => {
    const t = getTool("todo.add");
    const r = await t.execute({ content: "빨래", group: "집" });
    expect(api.add).toHaveBeenLastCalledWith("빨래", null, "집");
    expect(t.summarize(r)).toBe("할 일 추가됨: 빨래 (묶음: 집) | id=8");
    await t.execute({ content: "청소" });
    expect(api.add).toHaveBeenLastCalledWith("청소", null, null);
  });

  it("todo.edit 는 ids 여럿에 묶음을 한 번에 붙이고 clear_group 으로 뺀다", async () => {
    const t = getTool("todo.edit");
    api.update.mockClear();
    expect(t.summarize(await t.execute({ ids: [1, 2, 3], group: "집" }))).toBe("할 일 3개 고침");
    expect(api.setGroup).toHaveBeenLastCalledWith([1, 2, 3], "집");
    expect(api.update).not.toHaveBeenCalled();
    await t.execute({ id: 4, clear_group: true });
    expect(api.setGroup).toHaveBeenLastCalledWith([4], null);
    // 마감과 묶음을 같이
    await t.execute({ ids: [1, 2], due_at: "2026-12-20", group: "집" });
    expect(api.update).toHaveBeenCalledTimes(2);
    expect(api.update).toHaveBeenLastCalledWith(2, { content: undefined, dueAt: "2026-12-20", clearDue: false });
  });

  it("todo.edit 가 못 하는 것은 까닭과 함께 거절한다", async () => {
    const t = getTool("todo.edit");
    await expect(t.execute({ id: 7 })).rejects.toThrow("바꿀 칸이 없어");
    await expect(t.execute({ ids: [1, 2], content: "같은 내용" })).rejects.toThrow("id 하나씩");
    api.setGroup.mockClear();
    await expect(t.execute({ ids: [1, -1234567], group: "집" })).rejects.toThrow("본 미리 알림이 아니야");
    expect(api.setGroup).not.toHaveBeenCalled(); // 앱 할 일도 안 바꾼다
    await expect(t.execute({ group: "집" })).rejects.toThrow("id");
  });
});

it("todo.complete: 없는 id 면 완료했다고 하지 않는다", () => {
  const t = getTool("todo.complete"); expect(t.summarize(true)).toBe("완료 처리됨"); expect(t.summarize(false)).toContain("완료 실패");
});
