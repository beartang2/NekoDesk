// @vitest-environment jsdom
// @ts-expect-error node 타입은 앱 tsconfig 에 없다(vitest 는 node 에서 돈다)
import { readFileSync } from "node:fs";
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
import { useSessionStore, type Session } from "../../stores/sessionStore";
import { __resetOrgChain, folderMoved, isArchived, liveMessages, parseOrg, placed, placedAt, useSessionOrg } from "../../stores/sessionOrg";
import { useMessageStore } from "../../stores/messageStore";

// jsdom 에 없는 것(목록 가장자리 페이드·줄 올라오기가 쓴다)
class Quiet { observe() {} unobserve() {} disconnect() {} }
Object.assign(globalThis, { ResizeObserver: Quiet, IntersectionObserver: Quiet });

const NOW = new Date(2026, 11, 10, 15); // 2026-12-10 목요일
const at = (d: number, h = 12) => new Date(2026, 11, d, h).getTime();
const ses = (id: string, title: string, lastAt: number): Session => ({ id, title, date: "", createdAt: lastAt, lastAt });
const SESSIONS = [ses("a", "오늘 대화", at(10)), ses("b", "어제 대화", at(9)), ses("c", "이번 주 대화", at(8)), ses("d", "지난주 대화", at(3))];
/** 보이는 줄: 머리줄은 '# ▾이름'(펼침)·'# ▸이름수'(접힘 — 개수는 접혔을 때만 보인다), 접히며 닫히는 중인 줄(data-fold="out")은 뺀다 */
const labels = () => [...document.querySelectorAll(".session-group, .session-item:not([data-fold='out'])")].map((e) => {
  if (!e.classList.contains("session-group")) return e.querySelector(".session-item__title")?.textContent;
  const fold = e.querySelector(".session-group__fold");
  const mark = fold ? (fold.getAttribute("aria-expanded") === "true" ? "▾" : "▸") : "";
  return `# ${mark}${e.querySelector(".session-group__name")?.textContent}${e.querySelector(".session-group__count:not(.session-group__count--hide)")?.textContent ?? ""}`;
});
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const wait = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

// 끌어 놓기: jsdom 에는 PointerEvent·화면 자리가 없다. 줄마다 20px 높이로 위에서부터 놓인 것처럼 하고, 손 밑 줄은 그 높이로 찾는다
globalThis.PointerEvent ??= class extends MouseEvent {
  pointerType: string;
  constructor(type: string, init: PointerEventInit = {}) { super(type, init); this.pointerType = init.pointerType ?? "mouse"; }
} as unknown as typeof PointerEvent;
const realRect = HTMLElement.prototype.getBoundingClientRect;
const rowEls = () => [...document.querySelectorAll<HTMLElement>(".sidebar__list > [data-row]")];
const rowEl = (name: string) => rowEls().find((e) => e.querySelector(".session-item__title, .session-group__name")?.textContent === name)!;
const yIn = (name: string, half: "top" | "bottom") => rowEls().indexOf(rowEl(name)) * 20 + (half === "top" ? 5 : 15);
function layout() {
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    const i = rowEls().indexOf(this);
    return (i < 0 ? { top: 0, bottom: 2000, height: 2000 } : { top: i * 20, bottom: i * 20 + 20, height: 20 }) as DOMRect;
  };
  document.elementFromPoint = (_x: number, y: number) => rowEls()[Math.floor(y / 20)] ?? null;
}
/** 마우스로: 누르고 조금 움직여 끌기를 시작하고, 그 이름 줄의 위·아래 절반으로 옮긴다(떼지는 않는다) */
const mouseTo = (from: string, to: string, half: "top" | "bottom") => {
  const el = rowEl(from);
  const y = rowEls().indexOf(el) * 20 + 10;
  fireEvent.pointerDown(el, { pointerType: "mouse", button: 0, clientX: 10, clientY: y });
  fireEvent.pointerMove(document, { clientX: 10, clientY: y + 6 });
  fireEvent.pointerMove(document, { clientX: 10, clientY: yIn(to, half) });
};
const mouseDrag = async (from: string, to: string, half: "top" | "bottom") => {
  mouseTo(from, to, half);
  fireEvent.pointerUp(document);
  await flush();
};
const folders = () => (JSON.parse(db.org!) as { folders: { id: string; items: string[]; ordered?: true }[] }).folders;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  db.org = null;
  db.puts = [];
  localStorage.clear();
  __resetOrgChain();
  useSessionOrg.setState({ org: { pins: [], archived: [], folders: [] }, open: null });
  useSessionStore.setState({ sessions: SESSIONS, activeId: "a" });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  HTMLElement.prototype.getBoundingClientRect = realRect;
  Reflect.deleteProperty(document, "elementFromPoint");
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

  it("옛 접은 것 목록에 펼친 묶음이 여럿이면 불러올 때 가장 위의 것 하나만 펼친다", async () => {
    db.org = JSON.stringify({ pins: [], archived: [], folders: [{ id: "f1", name: "일", items: [] }, { id: "f2", name: "놀이", items: [] }, { id: "f3", name: "책", items: [] }] });
    localStorage.setItem("nekodesk_folded", JSON.stringify(["f1"])); // f2·f3·보관함이 펼쳐져 있었다
    await useSessionOrg.getState().load();
    expect(useSessionOrg.getState().open).toBe("f2");
    expect(localStorage.getItem("nekodesk_open_group")).toBe('"f2"');
    expect(localStorage.getItem("nekodesk_folded")).toBeNull();
    // 한 번 바꾼 뒤에는 다시 안 바꾼다
    useSessionOrg.getState().fold("f3");
    await useSessionOrg.getState().load();
    expect(useSessionOrg.getState().open).toBe("f3");
  });
});

describe("대화 목록", () => {
  it("평소엔 날짜 묶음만. 고정 → 폴더 → 날짜 → 보관함(접혀 있고 수만) 차례. 펼친 묶음은 하나 — 보관함을 펴면 폴더가 접힌다", () => {
    render(<SessionList onDelete={() => {}} isRunning={() => false} />);
    expect(labels()).toEqual(["# 오늘", "오늘 대화", "# 어제", "어제 대화", "# 이번 주", "이번 주 대화", "# 이전", "지난주 대화"]);
    cleanup();
    useSessionOrg.setState({ org: { pins: ["d"], archived: ["b"], folders: [{ id: "f1", name: "일", items: ["c", "b"] }] }, open: "f1" });
    render(<SessionList onDelete={() => {}} isRunning={() => false} />);
    expect(labels()).toEqual(["# 고정", "지난주 대화", "# ▾일", "이번 주 대화", "# 오늘", "오늘 대화", "# ▸보관함1"]);
    fireEvent.click(screen.getByRole("button", { name: /보관함/ }));
    expect(labels()).toEqual(["# 고정", "지난주 대화", "# ▸일1", "# 오늘", "오늘 대화", "# ▾보관함", "어제 대화"]);
    fireEvent.click(screen.getByRole("button", { name: /보관함/ }));
    expect(labels().slice(-2)).toEqual(["오늘 대화", "# ▸보관함1"]);
    expect(useSessionOrg.getState().open).toBeNull();
    expect(localStorage.getItem("nekodesk_open_group")).toBe("null");
  });

  it("접는 폴더의 줄은 높이째 닫히는 동안(FOLD_MS) 남았다가 빠지고 — 그동안 끌기·누르기를 안 받는다, 펴는 묶음의 줄은 열리는 표시를 단다", async () => {
    vi.useFakeTimers();
    try {
      useSessionOrg.setState({ org: { pins: [], archived: ["b"], folders: [{ id: "f1", name: "일", items: ["c"] }] }, open: "f1" });
      render(<SessionList onDelete={() => {}} isRunning={() => false} />);
      fireEvent.click(screen.getByRole("button", { name: /보관함/ }));
      const closing = document.querySelector<HTMLElement>(".session-item[data-fold='out']");
      expect(closing?.textContent).toContain("이번 주 대화");
      expect(closing?.hasAttribute("data-row")).toBe(false);
      expect(document.querySelector(".session-item[data-fold='in']")?.textContent).toContain("어제 대화");
      act(() => { vi.advanceTimersByTime(400); });
      expect(document.querySelector(".session-item[data-fold]")).toBeNull();
      expect(screen.queryByText("이번 주 대화")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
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

  it("⋯ 메뉴는 닫혀도 옅어지는 동안(--out, 누르기 안 받음) 남았다가 빠진다", () => {
    vi.useFakeTimers();
    try {
      render(<SessionList onDelete={() => {}} isRunning={() => false} />);
      fireEvent.click(screen.getAllByRole("button", { name: "대화 메뉴" })[0]);
      fireEvent.keyDown(window, { key: "Escape" });
      expect(screen.getByRole("menu").classList.contains("session-menu--out")).toBe(true);
      act(() => { vi.advanceTimersByTime(200); });
      expect(screen.queryByRole("menu")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("폴더로 › 새 폴더: 그 대화를 넣어 만들고(펼쳐서) 바로 이름 칸을 연다. 폴더 지우기는 대화를 날짜 묶음으로 돌린다", async () => {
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
    layout();
    await mouseDrag("지난주 대화", "일", "top");
    expect(folders()[0].items).toEqual(["d"]);
  });

  it("목록 꼴 자체: 끄는 중에는 빈 고정·보관함 머리줄도 놓을 곳으로 보인다", () => {
    const rows = listRows(SESSIONS, { pins: [], archived: [], folders: [] }, ["archive"], true, NOW);
    expect(rows.filter((r) => r.kind === "head").map((r) => (r.kind === "head" ? r.label : ""))).toEqual(["고정", "오늘", "어제", "이번 주", "이전", "보관함"]);
  });
});

describe("끌어 놓아 차례 바꾸기", () => {
  /** open: 펼친 폴더 하나 */
  const org = (o: object, open: string | null = null) => {
    useSessionOrg.setState({ org: { pins: [], archived: [], folders: [], ...o }, open });
    db.org = JSON.stringify(useSessionOrg.getState().org);
    render(<SessionList onDelete={() => {}} isRunning={() => false} />);
    layout();
  };

  it("폴더 차례: 폴더 칸의 위 절반이면 그 앞, 아래 절반·날짜 묶음이면 뒤로. 놓일 자리는 가는 줄", async () => {
    org({ folders: [{ id: "f1", name: "일", items: ["a"] }, { id: "f2", name: "놀이", items: [] }, { id: "f3", name: "책", items: [] }] }, "f1");
    mouseTo("책", "일", "top");
    expect(rowEl("일").dataset.mark).toBe("before");
    expect(rowEl("책").hasAttribute("data-lifted")).toBe(true);
    fireEvent.pointerUp(document);
    await flush();
    expect(folders().map((f) => f.id)).toEqual(["f3", "f1", "f2"]);
    expect(labels().filter((l) => l?.startsWith("#")).slice(0, 3)).toEqual(["# ▸책", "# ▾일", "# ▸놀이"]);
    // '일' 칸은 머리줄 + 오늘 대화 두 줄 — 그 아래 절반(오늘 대화 줄)이면 다음 폴더 앞
    await mouseDrag("책", "오늘 대화", "bottom");
    expect(folders().map((f) => f.id)).toEqual(["f1", "f3", "f2"]);
    await mouseDrag("일", "지난주 대화", "top"); // 날짜 묶음 위: 맨 뒤
    expect(folders().map((f) => f.id)).toEqual(["f3", "f2", "f1"]);
    expect(folderMoved(parseOrg(db.org), "없음", null)).toEqual(parseOrg(db.org));
  });

  it("옛 자료는 지금처럼 최근 쓴 순으로 보이고, 폴더 안에서 끌면 그 차례가 손으로 정한 차례가 된다", async () => {
    const old = '{"pins":[],"archived":[],"folders":[{"id":"f1","name":"일","items":["c","a"]}]}'; // 새로 넣은 c 가 앞
    expect(parseOrg(old).folders[0]).toEqual({ id: "f1", name: "일", items: ["c", "a"] });
    org(parseOrg(old), "f1");
    expect(labels().slice(0, 3)).toEqual(["# ▾일", "오늘 대화", "이번 주 대화"]); // 바뀌기 전과 같다(활동 순)
    mouseTo("오늘 대화", "이번 주 대화", "bottom");
    expect(rowEl("이번 주 대화").dataset.mark).toBe("after");
    fireEvent.pointerUp(document);
    await flush();
    expect(folders()[0]).toEqual({ id: "f1", name: "일", items: ["c", "a"], ordered: true });
    expect(labels().slice(0, 3)).toEqual(["# ▾일", "이번 주 대화", "오늘 대화"]);
    expect(parseOrg(db.org).folders[0].ordered).toBe(true);
    expect(parseOrg('{"folders":[{"id":"f1","name":"일","items":[],"ordered":"yes"}]}').folders[0]).not.toHaveProperty("ordered");
    // 손으로 정한 폴더에 메뉴로 넣으면 맨 앞, 보이지 않는(보관한) 대화는 뒤에 그대로
    expect(placedAt({ pins: [], archived: ["z"], folders: [{ id: "f1", name: "일", items: ["z", "c"] }] }, "a", "f1", "c", ["c"]).folders[0].items).toEqual(["a", "c", "z"]);
    // 제 앞자리에 놓으면 제자리
    expect(placedAt(parseOrg(db.org), "c", "f1", "c", ["c", "a"]).folders[0].items).toEqual(["c", "a"]);
  });

  it("날짜 묶음으로 끌면 폴더에서 빠지고, 펼친 폴더의 놓은 자리로 끌면 거기 들어간다", async () => {
    org({ folders: [{ id: "f1", name: "일", items: ["a"], ordered: true }, { id: "f2", name: "놀이", items: ["b", "d"], ordered: true }] }, "f2");
    mouseTo("지난주 대화", "이번 주 대화", "top");
    expect(rowEl("이번 주").hasAttribute("data-over")).toBe(true); // 날짜 묶음은 차례가 없어 머리줄이 밝아진다
    expect(rowEls().some((e) => e.dataset.mark)).toBe(false);
    fireEvent.pointerUp(document);
    await flush();
    expect(folders()[1].items).toEqual(["b"]);
    expect(labels().slice(-2)).toEqual(["# 이전", "지난주 대화"]);
    await mouseDrag("이번 주 대화", "어제 대화", "top");
    expect(folders().map((f) => f.items)).toEqual([["a"], ["c", "b"]]);
  });

  it("접힌 폴더 위에 잠깐 머물면 펼쳐지고(펼친 다른 폴더는 접힌다), 머리줄에 놓으면 그 폴더 맨 앞", async () => {
    org({ folders: [{ id: "f1", name: "일", items: ["a"], ordered: true }, { id: "f2", name: "놀이", items: ["b"] }] }, "f2");
    expect(labels()).not.toContain("오늘 대화");
    mouseTo("이번 주 대화", "일", "top");
    expect(rowEl("일").hasAttribute("data-over")).toBe(true);
    await wait(700);
    expect(useSessionOrg.getState().open).toBe("f1");
    expect(labels()).toEqual(expect.arrayContaining(["# ▾일", "오늘 대화", "# ▸놀이1"]));
    expect(labels()).not.toContain("어제 대화");
    fireEvent.pointerUp(document);
    await flush();
    expect(folders()[0].items).toEqual(["c", "a"]);
  });

  it("폰: 길게 눌러야 끌린다 — 그 전에 움직이거나 목록이 구르면 스크롤이고, 끄는 동안은 스크롤을 막고, 뗀 뒤의 누르기는 대화를 안 연다", async () => {
    org({ folders: [{ id: "f1", name: "일", items: [] }] }, "f1");
    const touch = (el: Element, y: number) => fireEvent.pointerDown(el, { pointerType: "touch", button: 0, clientX: 10, clientY: y });
    /** 손가락 움직임(touchmove). 돌려주는 값: 화면이 굴러가는 걸 막았나 */
    const slide = (y: number) => {
      const ev = Object.assign(new Event("touchmove", { cancelable: true, bubbles: true }), { touches: [{ clientX: 10, clientY: y }] });
      document.dispatchEvent(ev);
      return ev.defaultPrevented;
    };
    const lift = () => act(() => { document.dispatchEvent(new Event("touchend", { bubbles: true })); });
    const y0 = yIn("지난주 대화", "top");
    // 짧게 밀기: 스크롤
    touch(rowEl("지난주 대화"), y0);
    expect(slide(y0 + 30)).toBe(false);
    await wait(500);
    expect(rowEl("지난주 대화").hasAttribute("data-lifted")).toBe(false);
    lift();
    // 누른 채 목록이 굴렀다: 스크롤
    touch(rowEl("지난주 대화"), y0);
    fireEvent.scroll(document.querySelector(".sidebar__list")!);
    await wait(500);
    expect(rowEl("지난주 대화").hasAttribute("data-lifted")).toBe(false);
    lift();
    // 길게 누르기: 끌기(손가락 떨림은 괜찮다)
    touch(rowEl("지난주 대화"), y0);
    expect(slide(y0 + 3)).toBe(false);
    await wait(500);
    expect(rowEl("지난주 대화").hasAttribute("data-lifted")).toBe(true);
    let stopped = false;
    act(() => { stopped = slide(yIn("일", "top")); });
    expect(stopped).toBe(true);
    expect(rowEl("일").dataset.mark).toBe("after");
    lift();
    fireEvent.click(rowEl("지난주 대화"));
    await flush();
    expect(folders()[0].items).toEqual(["d"]);
    expect(useSessionStore.getState().activeId).toBe("a");
    expect(slide(0)).toBe(false);
    fireEvent.click(rowEl("지난주 대화")); // 평소 누르기는 연다
    expect(useSessionStore.getState().activeId).toBe("d");
  });
});

describe("날짜와 ⋯ 의 자리", () => {
  const styled = (phone: boolean) => {
    const style = document.createElement("style");
    style.textContent = readFileSync("src/components/sidebar/SessionList.css", "utf8");
    document.head.append(style);
    document.documentElement.classList.toggle("phone", phone);
    const row = document.createElement("div");
    row.className = "session-item";
    row.innerHTML = '<span class="session-item__date">12. 22.</span><button class="session-item__more">⋯</button>';
    document.body.append(row);
    const more = getComputedStyle(row.querySelector("button")!), out = { position: more.position, opacity: more.opacity, events: more.pointerEvents };
    style.remove(); row.remove(); document.documentElement.classList.remove("phone");
    return out;
  };
  it("맥: ⋯ 는 줄 폭을 차지하지 않는다(날짜가 오른쪽 끝, 제목이 일찍 안 잘린다)", () => {
    expect(styled(false)).toEqual({ position: "absolute", opacity: "0", events: "none" });
  });
  it("폰: 올려 둘 마우스가 없어 ⋯ 가 날짜 옆에 늘 보이고 눌린다", () => {
    const s = styled(true);
    expect(s.position).not.toBe("absolute");
    expect(s).toMatchObject({ opacity: "1", events: "auto" });
  });
});
