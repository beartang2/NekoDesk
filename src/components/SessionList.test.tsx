// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

/** 대화 목록 정리(고정·폴더·날짜 묶음·보관함, 이름 바꾸기). 정리 상태는 설정 키 하나 — DB 를 흉내 낸 칸 하나에 쓴다 */
const db = vi.hoisted(() => ({ org: null as string | null, puts: [] as unknown[] }));
const invoke = vi.hoisted(() => vi.fn(async (cmd: string, a: Record<string, unknown>) => {
  if (cmd === "settings_get") return a.key === "session_org" ? db.org : null;
  if (cmd === "settings_set") { if (a.key === "session_org") db.org = a.value as string; return; }
  if (cmd === "session_put") { db.puts.push(a); return; }
  return null;
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke, Channel: class {} }));

import { SessionList, dayGroup, listRows } from "./SessionList";
import { useSessionStore, type Session } from "../stores/sessionStore";
import { __resetOrgChain, isArchived, liveMessages, parseOrg, placed, useSessionOrg } from "../stores/sessionOrg";
import { useMessageStore } from "../stores/messageStore";

// jsdom 에 없는 것(목록 가장자리 페이드·줄 올라오기가 쓴다)
class Quiet { observe() {} unobserve() {} disconnect() {} }
Object.assign(globalThis, { ResizeObserver: Quiet, IntersectionObserver: Quiet });

const NOW = new Date(2026, 11, 10, 15); // 2026-12-10 목요일
const at = (d: number, h = 12) => new Date(2026, 11, d, h).getTime();
const ses = (id: string, title: string, lastAt: number): Session => ({ id, title, date: "", createdAt: lastAt, lastAt });
const SESSIONS = [ses("a", "오늘 대화", at(10)), ses("b", "어제 대화", at(9)), ses("c", "이번 주 대화", at(8)), ses("d", "지난주 대화", at(3))];
const labels = () => [...document.querySelectorAll(".session-group, .session-item")].map((e) => (e.classList.contains("session-group") ? `# ${e.querySelector(".session-group__label")?.textContent}` : e.querySelector(".session-item__title")?.textContent));
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  db.org = null;
  db.puts = [];
  localStorage.clear();
  __resetOrgChain();
  useSessionOrg.setState({ org: { pins: [], archived: [], folders: [] }, folded: ["archive"] });
  useSessionStore.setState({ sessions: SESSIONS, activeId: "a" });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("날짜 묶음", () => {
  it("오늘·어제·이번 주(월요일부터)·이전", () => {
    expect([at(10, 0), at(9, 23), at(7, 0), at(6, 23)].map((t) => dayGroup(t, NOW))).toEqual(["오늘", "어제", "이번 주", "이전"]);
    const monday = new Date(2026, 11, 7, 9);
    expect([at(6, 12), at(5)].map((t) => dayGroup(t, monday))).toEqual(["어제", "이전"]);
  });
});

describe("정리 상태(session_org)", () => {
  it("한 세션은 한 자리에만 있고, 깨진 값은 빈 정리다", () => {
    let o = placed(parseOrg(null), "a", "pin");
    o = placed({ ...o, folders: [{ id: "f1", name: "일", items: [] }] }, "a", { folder: "f1" });
    expect(o).toEqual({ pins: [], archived: [], folders: [{ id: "f1", name: "일", items: ["a"] }] });
    expect(placed(o, "a", "archive").folders[0].items).toEqual([]);
    for (const bad of ["깨진", "[]", '{"pins":"a","folders":[{"id":1}]}']) expect(parseOrg(bad)).toEqual({ pins: [], archived: [], folders: [] });
  });

  it("고칠 때는 DB 의 지금 값(다른 기기 것) 위에 고친다", async () => {
    db.org = JSON.stringify({ pins: ["x"], archived: [], folders: [] }); // 다른 기기가 막 고정한 것
    await useSessionOrg.getState().place("a", "archive");
    expect(JSON.parse(db.org!)).toEqual({ pins: ["x"], archived: ["a"], folders: [] });
    expect(isArchived("a")).toBe(true);
  });

  it("보관한 대화의 메시지는 네코가 읽는 길(첨부 찾기 등)에서 빠진다", () => {
    useMessageStore.setState({ messages: { a: [{ id: "1", role: "user", content: "보임", time: "" }], b: [{ id: "2", role: "user", content: "숨김", time: "" }] } });
    useSessionOrg.setState({ org: { pins: [], archived: ["b"], folders: [] } });
    expect(liveMessages().map((m) => m.content)).toEqual(["보임"]);
  });
});

describe("대화 목록", () => {
  it("평소엔 날짜 묶음만. 고정 → 폴더 → 날짜 → 보관함(접혀 있고 수만) 차례", () => {
    render(<SessionList onDelete={() => {}} isRunning={() => false} />);
    expect(labels()).toEqual(["# 오늘", "오늘 대화", "# 어제", "어제 대화", "# 이번 주", "이번 주 대화", "# 이전", "지난주 대화"]);
    cleanup();
    useSessionOrg.setState({ org: { pins: ["d"], archived: ["b"], folders: [{ id: "f1", name: "일", items: ["c", "b"] }] } });
    render(<SessionList onDelete={() => {}} isRunning={() => false} />);
    expect(labels()).toEqual(["# 고정", "지난주 대화", "# ▾일", "이번 주 대화", "# 오늘", "오늘 대화", "# ▸보관함1"]);
    fireEvent.click(screen.getByRole("button", { name: /보관함/ }));
    expect(labels().slice(-2)).toEqual(["# ▾보관함", "어제 대화"]);
  });

  it("⋯ 메뉴: 고정·보관은 정리에 적고, 삭제는 넘긴다", async () => {
    const deleted: string[] = [];
    render(<SessionList onDelete={(id) => deleted.push(id)} isRunning={() => false} />);
    const more = () => screen.getAllByRole("button", { name: "대화 메뉴" });
    fireEvent.click(more()[1]); // 어제 대화
    fireEvent.click(screen.getByRole("menuitem", { name: "고정" }));
    await flush();
    expect(JSON.parse(db.org!).pins).toEqual(["b"]);
    expect(labels().slice(0, 2)).toEqual(["# 고정", "어제 대화"]);
    fireEvent.click(more()[0]);
    expect(screen.getByRole("menuitem", { name: "고정 풀기" })).toBeTruthy();
    fireEvent.click(screen.getByRole("menuitem", { name: "보관" }));
    await flush();
    expect(JSON.parse(db.org!)).toMatchObject({ pins: [], archived: ["b"] });
    fireEvent.click(more()[0]);
    fireEvent.click(screen.getByRole("menuitem", { name: "삭제" }));
    expect(deleted).toEqual(["a"]);
  });

  it("폴더로 › 새 폴더: 그 대화를 넣어 만들고 바로 이름 칸을 연다. 폴더 지우기는 대화를 날짜 묶음으로 돌린다", async () => {
    render(<SessionList onDelete={() => {}} isRunning={() => false} />);
    fireEvent.click(screen.getAllByRole("button", { name: "대화 메뉴" })[2]); // 이번 주 대화
    fireEvent.click(screen.getByRole("menuitem", { name: "폴더로 ›" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "새 폴더" }));
    await flush();
    const name = screen.getByRole("textbox", { name: "이름" });
    fireEvent.change(name, { target: { value: "회사" } });
    fireEvent.keyDown(name, { key: "Enter" });
    await flush();
    expect(JSON.parse(db.org!).folders).toMatchObject([{ name: "회사", items: ["c"] }]);
    expect(labels().slice(0, 2)).toEqual(["# ▾회사", "이번 주 대화"]);
    fireEvent.click(screen.getByRole("button", { name: "폴더 메뉴" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "폴더 지우기" }));
    await flush();
    expect(JSON.parse(db.org!).folders).toEqual([]);
    expect(labels()).toContain("이번 주 대화");
  });

  it("이름 바꾸기: Enter 면 세션 제목으로 적고(맞추는 sessions 표), Esc·같은 이름이면 그대로", async () => {
    render(<SessionList onDelete={() => {}} isRunning={() => false} />);
    const rename = async (i: number, value: string, key: string) => {
      fireEvent.click(screen.getAllByRole("button", { name: "대화 메뉴" })[i]);
      fireEvent.click(screen.getByRole("menuitem", { name: "이름 바꾸기" }));
      const box = screen.getByRole("textbox", { name: "이름" });
      fireEvent.change(box, { target: { value } });
      fireEvent.keyDown(box, { key });
      await flush();
    };
    await rename(0, "  점심 메뉴 ", "Enter");
    expect(useSessionStore.getState().sessions[0].title).toBe("점심 메뉴");
    expect(db.puts).toEqual([expect.objectContaining({ id: "a", title: "점심 메뉴" })]);
    await rename(1, "버릴 이름", "Escape");
    expect(useSessionStore.getState().sessions[1].title).toBe("어제 대화");
    expect(db.puts).toHaveLength(1);
  });

  it("맥: 대화를 끌어 폴더 머리줄에 놓으면 옮긴다", async () => {
    useSessionOrg.setState({ org: { pins: [], archived: [], folders: [{ id: "f1", name: "일", items: [] }] } });
    db.org = JSON.stringify(useSessionOrg.getState().org);
    render(<SessionList onDelete={() => {}} isRunning={() => false} />);
    const data = new Map<string, string>();
    const dataTransfer = { setData: (k: string, v: string) => data.set(k, v), getData: (k: string) => data.get(k) ?? "", get types() { return [...data.keys()]; }, effectAllowed: "", dropEffect: "" };
    const item = screen.getByText("지난주 대화").closest(".session-item")!;
    const head = screen.getByText("일").closest(".session-group")!;
    fireEvent.dragStart(item, { dataTransfer });
    fireEvent.dragOver(head, { dataTransfer });
    fireEvent.drop(head, { dataTransfer });
    await flush();
    expect(JSON.parse(db.org!).folders[0].items).toEqual(["d"]);
  });

  it("목록 꼴 자체: 끄는 중에는 빈 고정·보관함 머리줄도 놓을 곳으로 보인다", () => {
    const rows = listRows(SESSIONS, { pins: [], archived: [], folders: [] }, ["archive"], true, NOW);
    expect(rows.filter((r) => r.kind === "head").map((r) => (r.kind === "head" ? r.label : ""))).toEqual(["고정", "오늘", "어제", "이번 주", "이전", "보관함"]);
  });
});
