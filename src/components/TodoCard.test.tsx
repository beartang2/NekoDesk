// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";

/** 맥 패널 할 일 묶음(docs/neko-todo.md): 묶음마다 머리줄·접기(이 기기 기억), 묶음 없는 것은 맨 아래, 미리 알림 목록 이름과 합치기 */
const h = vi.hoisted(() => ({ own: [] as unknown[], rems: [] as unknown[], remOn: false, remGroups: {} as Record<string, string> }));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (cmd: string, a: Record<string, unknown>) => {
    if (cmd === "todo_list") return h.own;
    if (cmd === "todo_list_done") return [];
    if (cmd === "settings_get") return a.key === "apple_rem_on" ? (h.remOn ? "1" : "") : a.key === "apple_rem_ids" ? '["l1","l2"]' : null;
    if (cmd === "apple_rem_list") return h.rems;
    if (cmd === "todo_rem_groups") return h.remGroups;
    if (cmd === "apple_cal_calendars") return [{ id: "l1", title: "집", color: "#0f0", account: "", writable: true }, { id: "l2", title: "장보기", color: "#00f", account: "", writable: true }];
    return null;
  }),
  Channel: class {},
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => {}, emit: async () => {} }));
vi.mock("@crabnebula/tauri-plugin-drag", () => ({ startDrag: async () => {} }));

import { TodoCard, groupTodos } from "./RightPanel";

// jsdom 에 없는 것(목록 가장자리 페이드·줄 올라오기가 쓴다)
class Quiet { observe() {} unobserve() {} disconnect() {} }
Object.assign(globalThis, { ResizeObserver: Quiet, IntersectionObserver: Quiet });

const todo = (id: number, content: string, group_name: string | null = null, due_at: string | null = null) =>
  ({ id, content, status: "open", priority: null, due_at, created_at: "", completed_at: null, group_name });
const rem = (id: string, list: string, due: number | null = null) => ({ id, ext: `x-${id}`, list, title: id, notes: "", due, due_all_day: true, done: false, done_at: null });

/** 목록을 위에서부터: 머리줄은 "#이름 개수", 묶음 없는 것 앞 선은 "—", 할 일은 내용 */
function rows(c: HTMLElement): string[] {
  return [...c.querySelectorAll(".todo-list > li")].map((li) =>
    li.classList.contains("todo-group--none") ? "—"
      : li.classList.contains("todo-group") ? `#${li.querySelector(".todo-group__name")!.textContent} ${li.querySelector(".todo-group__n")!.textContent}`
        : li.querySelector(".todo-item__word")!.textContent!);
}

async function mount() {
  const r = render(<TodoCard />);
  await act(async () => { await new Promise((ok) => setTimeout(ok, 0)); });
  return r;
}

beforeEach(() => { h.own = []; h.rems = []; h.remOn = false; h.remGroups = {}; localStorage.clear(); });
afterEach(cleanup);

describe("할 일 묶음(맥 패널)", () => {
  it("묶음이 하나도 없으면 머리줄·선 없이 지금 그대로", async () => {
    h.own = [todo(1, "가"), todo(2, "나")];
    const { container } = await mount();
    expect(rows(container)).toEqual(["가", "나"]);
  });

  it("묶음마다 머리줄과 개수, 마감 이른 묶음이 위, 묶음 안은 받은 차례, 묶음 없는 것은 맨 아래 선 뒤", async () => {
    h.own = [todo(1, "회의록", "회사", "2026-12-12"), todo(2, "빨래", "집", "2026-12-20"), todo(3, "설거지", "집"), todo(4, "아무거나"), todo(5, "책", "취미")];
    const { container } = await mount();
    expect(rows(container)).toEqual(["#회사 1", "회의록", "#집 2", "빨래", "설거지", "#취미 1", "책", "—", "아무거나"]);
  });

  it("미리 알림은 그 목록 이름이 묶음 — 같은 이름의 앱 할 일 묶음과 하나로", async () => {
    h.remOn = true;
    h.own = [todo(1, "빨래", "집")];
    h.rems = [rem("청소", "l1"), rem("우유", "l2", new Date(2026, 11, 1).getTime())];
    const { container } = await mount();
    expect(rows(container)).toEqual(["#장보기 1", "우유", "#집 2", "빨래", "청소"]);
  });

  it("네코가 미리 알림에 붙인 묶음(앱에만)이 목록 이름보다 앞 — 같은 이름의 앱 할 일 묶음과 하나로", async () => {
    h.remOn = true;
    h.own = [todo(1, "회의록", "회사")];
    h.rems = [rem("청소", "l1"), rem("메일", "l1"), rem("우유", "l2")];
    h.remGroups = { "x-메일": "회사" };
    const { container } = await mount();
    expect(rows(container)).toEqual(["#회사 2", "회의록", "메일", "#집 1", "청소", "#장보기 1", "우유"]);
  });

  it("접고 펴면 이 기기에 기억한다(처음엔 펼침)", async () => {
    h.own = [todo(1, "빨래", "집"), todo(2, "회의록", "회사")];
    const first = await mount();
    const head = () => [...first.container.querySelectorAll<HTMLButtonElement>(".todo-group__head")].find((b) => b.textContent!.startsWith("집"))!;
    expect(head().getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(head());
    expect(head().getAttribute("aria-expanded")).toBe("false");
    // 줄은 높이째 접히는 동안 남아 있다가(todo-item--fold) 다 접힌 뒤 빠진다
    expect(rows(first.container)).toEqual(["#집 1", "빨래", "#회사 1", "회의록"]);
    expect(first.container.querySelector(".todo-item--fold")!.textContent).toContain("빨래");
    await waitFor(() => expect(rows(first.container)).toEqual(["#집 1", "#회사 1", "회의록"]));
    expect(JSON.parse(localStorage.getItem("nekodesk_todo_groups_closed")!)).toEqual(["집"]);
    first.unmount();

    const again = await mount();
    expect(rows(again.container)).toEqual(["#집 1", "#회사 1", "회의록"]);
    fireEvent.click(again.container.querySelector<HTMLButtonElement>(".todo-group__head")!);
    expect(rows(again.container)).toEqual(["#집 1", "빨래", "#회사 1", "회의록"]); // 펼 땐 바로 넣고 높이째 편다
    expect(again.container.querySelector(".todo-item--unfold")!.textContent).toContain("빨래");
    expect(JSON.parse(localStorage.getItem("nekodesk_todo_groups_closed")!)).toEqual([]);
  });

  it("20개 넘게 다 보인다", async () => {
    h.own = Array.from({ length: 25 }, (_, i) => todo(i + 1, `할 일 ${i + 1}`));
    const { container } = await mount();
    expect(rows(container)).toHaveLength(25);
  });

  it("groupTodos: 마감 없는 묶음은 뒤, 같으면 먼저 나온 순", () => {
    const g = groupTodos([todo(1, "a", "B"), todo(2, "b", "A"), todo(3, "c", "C", "2026-12-30"), todo(4, "d")] as never[]);
    expect(g.map((x) => [x.name, x.items.length])).toEqual([["C", 1], ["B", 1], ["A", 1], [null, 1]]);
  });
});
