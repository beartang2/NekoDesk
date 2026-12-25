// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke, Channel: class {} }));

import { SessionSearch } from "./SessionSearch";
import { useSessionStore } from "../../stores/sessionStore";

/** 세션 목록 위의 대화 검색 칸. 찾기 자체는 Rust(db::conversations 의 테스트)가 한다 — 여기는 화면만 */

const hit = (session_id: string, index: number, snippet: string) => ({ session_id, index, role: "user", created_at: "2026-12-01 03:00:00", snippet });
const type = (text: string) => fireEvent.change(screen.getByRole("searchbox"), { target: { value: text } });
const settle = async (ms = 200) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };

beforeEach(() => {
  vi.useFakeTimers();
  invoke.mockReset();
  useSessionStore.setState({ sessions: [{ id: "s1", title: "저녁 메뉴", date: "어제", createdAt: 1 }, { id: "s2", title: "회의 준비", date: "오늘", createdAt: 2 }], activeId: "s1" });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("대화 검색 칸", () => {
  it("칸이 비어 있으면 평소 목록을 그대로 그리고, 화면에 더하는 것은 칸 하나뿐이다", () => {
    const { container } = render(<SessionSearch onPick={() => {}}><div>평소 목록</div></SessionSearch>);
    expect(screen.getByText("평소 목록")).toBeTruthy();
    expect(container.querySelectorAll("input")).toHaveLength(1);
    expect(container.querySelectorAll("button")).toHaveLength(0);
    expect(invoke).not.toHaveBeenCalled();
  });

  it("치면 잠깐 기다렸다 한 번 찾고, 목록 자리에 결과(제목·날짜·조각)를 보인다. 누르면 그 세션의 그 메시지를 알린다", async () => {
    invoke.mockResolvedValue([hit("s2", 7, "…내일 회의는 10시야…"), hit("s1", 0, "회의 끝나고 카레")]);
    const picked: [string, number][] = [];
    render(<SessionSearch onPick={(s, i) => picked.push([s, i])}><div>평소 목록</div></SessionSearch>);
    type("회");
    type("회의");
    await settle();
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith("conversation_search", { query: "회의", limit: undefined, archived: true });
    expect(screen.queryByText("평소 목록")).toBeNull();
    const rows = screen.getAllByRole("listitem");
    expect(rows.map((r) => r.textContent)).toEqual(["회의 준비12-01…내일 회의는 10시야…", "저녁 메뉴12-01회의 끝나고 카레"]);
    fireEvent.click(rows[0]);
    expect(picked).toEqual([["s2", 7]]);
  });

  it("찾은 것이 없으면 한 줄로 알리고, Esc 나 글자를 지우면 평소 목록으로 돌아온다", async () => {
    invoke.mockResolvedValue([]);
    render(<SessionSearch onPick={() => {}}><div>평소 목록</div></SessionSearch>);
    type("없는말");
    await settle();
    expect(screen.getByText("찾은 대화가 없습니다")).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("searchbox"), { key: "Escape" });
    expect(screen.getByText("평소 목록")).toBeTruthy();
    expect((screen.getByRole("searchbox") as HTMLInputElement).value).toBe("");
  });

  it("보관한 대화도 찾아 '보관' 표시를 단다(꺼낼 수 있게)", async () => {
    invoke.mockResolvedValue([{ ...hit("s2", 0, "회의 메모"), archived: true }, hit("s1", 0, "회의 끝")]);
    render(<SessionSearch onPick={() => {}} />);
    type("회의");
    await settle();
    expect(screen.getAllByRole("listitem").map((r) => r.textContent)).toEqual(["회의 준비보관12-01회의 메모", "저녁 메뉴12-01회의 끝"]);
  });

  it("늦게 온 앞 검색의 답은 버린다", async () => {
    let first!: (v: unknown) => void;
    invoke.mockImplementationOnce(() => new Promise((r) => { first = r; }));
    invoke.mockResolvedValueOnce([hit("s1", 1, "둘째 검색의 답")]);
    render(<SessionSearch onPick={() => {}} />);
    type("하나");
    await settle();
    type("둘째");
    await settle();
    await act(async () => { first([hit("s2", 0, "첫 검색의 늦은 답")]); });
    expect(screen.getAllByRole("listitem").map((r) => r.textContent)).toEqual(["저녁 메뉴12-01둘째 검색의 답"]);
  });
});
