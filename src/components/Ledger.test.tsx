// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { LedgerCategory, LedgerEntry, LedgerMonth, LedgerYear, Recurring } from "../lib/ledger";
import type { AgentStep } from "../agent/types";

/**
 * 가계부 창(docs/neko-ledger.md §7). 숫자는 Rust 명령이 낸 값을 그대로 그린다 — 그래서 흉내 값은 일부러 서로 안 맞게 둔다
 * (줄을 더해도 맨 위 숫자·날짜 합계가 안 나온다). 금액·이름은 지어낸 것이다
 */
const h = vi.hoisted(() => ({
  calls: [] as { cmd: string; args?: Record<string, unknown> }[],
  on: {} as Record<string, (e: { payload: unknown }) => void>,
  month: null as unknown, year: null as unknown, cats: [] as unknown[], recs: [] as unknown[], fail: "" as string, assets: null as unknown,
}));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
    h.calls.push({ cmd, args });
    if (cmd === "ledger_month") return { ...(h.month as LedgerMonth), month: args?.month };
    if (cmd === "ledger_year") return { ...(h.year as LedgerYear), year: args?.year };
    if (cmd === "ledger_categories") return h.cats;
    if (cmd === "ledger_recurring") return h.recs;
    if (cmd === h.fail) throw "그 내역이 없어";
    if (cmd === "ledger_assets" || cmd === "ledger_asset_set") return h.assets;
    return null;
  }),
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async (ev: string, f: (e: { payload: unknown }) => void) => { h.on[ev] = f; return () => { delete h.on[ev]; }; }),
  emit: vi.fn(async () => {}),
}));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({ label: "neko-ledger", close: vi.fn() }) }));
vi.mock("../lib/window-theme", () => ({ syncWindowTheme: vi.fn(), followWindowTheme: () => () => {} }));
const platform = vi.hoisted(() => ({ IS_PHONE: false }));
vi.mock("../lib/platform", () => platform);

import { LedgerPage, LedgerWindow, openLedger } from "./Ledger";
import { AgentStepAccordion } from "./chat/AgentStepAccordion";
import { usePhonePanel } from "../neko/panel";

const entry = (id: number | null, day: string, title: string, amount: number, over: Partial<LedgerEntry> = {}): LedgerEntry => ({
  id, day, kind: "expense", amount, title, category_id: null, category: "그 밖", memo: "", recurring_id: null, planned: false, source: "chat", ...over,
});
const MONTH: LedgerMonth = {
  month: "2026-10", variable: 111_111, fixed: 22_222, fixed_all: 33_333, income: 444_444, saved: 55_555, budget: 800_000, left: 66_666, last_month: 77_777,
  by_category: [{ id: "c1", name: "식비", amount: 88_888 }, { id: null, name: "그 밖", amount: 9_999 }],
  by_day: [{ day: "2026-10-05", amount: 7_777 }, { day: "2026-10-03", amount: 1_234 }],
  entries: [
    entry(1, "2026-10-05", "점심", 9_000, { category: "식비", category_id: "c1" }),
    entry(2, "2026-10-05", "받은 돈", 30_000, { kind: "income" }),
    entry(3, "2026-10-04", "매달 나가는 것", 17_000, { recurring_id: "r2" }),
    entry(4, "2026-10-03", "편의점", 4_800),
    entry(null, "2026-10-25", "달마다 들어오는 것", 3_000_000, { kind: "income", recurring_id: "r1", planned: true }),
  ],
};
const YEAR: LedgerYear = {
  year: 2026, spent: 1_010_101, income: 2_020_202, avg_spent: 303_030, saved: 404_040, by_category: [{ id: "c1", name: "식비", amount: 505_050 }],
  months: Array.from({ length: 12 }, (_, i) => ({ month: `2026-${String(i + 1).padStart(2, "0")}`, variable: i < 10 ? 100_000 : 0, fixed: i < 10 ? 50_000 : 0, income: 0, saved: 0, saved_total: i * 10 })),
  assets: null, asset_months: Array(12).fill(null),
};
const ASSETS = { total: 7_777_777, cash: 1_111_111, invest: 6_666_666, cash_day: "2026-10-01", invest_day: "2026-10-05" };
const CATS: LedgerCategory[] = [{ id: "c1", kind: "expense", name: "식비", count: 4 }, { id: "c2", kind: "expense", name: "교통", count: 0 }];
const rec = (id: string, kind: "expense" | "income", title: string, over: Partial<Recurring> = {}): Recurring => ({
  id, kind, title, amount: 50_000, varies: false, day_of_month: 10, category_id: null, category: "그 밖", from_month: "2026-01", stopped_month: null, next_day: null, count: 3, ...over,
});
const RECS = [rec("r1", "income", "달마다 들어오는 것"), rec("r2", "expense", "매달 나가는 것", { varies: true }), rec("r3", "expense", "끊은 것", { stopped_month: "2026-09", count: 0 })];

const text = () => document.querySelector(".ledger")?.textContent ?? "";
const called = (cmd: string) => h.calls.filter((c) => c.cmd === cmd).map((c) => c.args);
const last = (cmd: string) => called(cmd).slice(-1)[0];
const open = async (tab?: string) => {
  render(<LedgerWindow />);
  await screen.findByText("111,111");
  if (tab) fireEvent.click(screen.getByRole("tab", { name: tab }));
};
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 9, 8, 12)); // 오늘 = 2026-10-08
  h.calls.length = 0; h.on = {}; h.fail = ""; platform.IS_PHONE = false;
  h.month = MONTH; h.year = YEAR; h.cats = CATS; h.recs = RECS; h.assets = null;
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("가계부 창 — 월", () => {
  it("이번 달을 읽어 명령이 낸 숫자를 그대로 보인다(다시 세지 않는다). 고정·예정은 날짜별 내역에 없다", async () => {
    await open();
    expect(called("ledger_month")).toEqual([{ month: "2026-10" }]);
    const t = text();
    for (const n of ["111,111", "예산 800,000원", "66,666원 남음", "444,444", "22,222", "이달 모두 33,333", "55,555", "88,888", "9,999"]) expect(t).toContain(n);
    // 날짜 줄 합계는 by_day 그대로(줄을 더한 9,000·4,800 이 아니다)
    expect([...document.querySelectorAll(".ledger__day-head")].map((d) => d.textContent)).toEqual(["10월 5일 월7,777", "10월 3일 토1,234"]);
    expect([...document.querySelectorAll(".ledger__row-title")].map((d) => d.textContent)).toEqual(["점심", "받은 돈", "편의점"]);
    expect(t).toContain("+30,000");
    expect(t).not.toContain("매달 나가는 것");
    expect(t).not.toContain("3,000,000");
  });

  it("예산이 없으면 막대 대신 지난달 같은 날까지, 넘으면 '넘음'", async () => {
    h.month = { ...MONTH, budget: null, left: null };
    await open();
    expect(text()).toContain("지난달 같은 날까지 77,777원");
    expect(document.querySelector(".ledger__bar")).toBeNull();
    cleanup();
    h.month = { ...MONTH, left: -4_100 };
    await open();
    expect(text()).toContain("4,100원 넘음");
  });

  it("달을 옮기면 그 달을 읽고, 이번 달보다 앞날로는 못 간다", async () => {
    h.month = { ...MONTH, budget: null, left: null };
    await open();
    expect((screen.getByLabelText("다음 달") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByLabelText("앞 달"));
    await waitFor(() => expect(last("ledger_month")).toEqual({ month: "2026-09" }));
    await waitFor(() => expect(text()).toContain("2026년 9월"));
    expect(text()).toContain("그 앞 달 77,777원");
    expect((screen.getByLabelText("다음 달") as HTMLButtonElement).disabled).toBe(false);
  });

  it("줄을 누르면 그 줄에서 고친다: 내용·분류·금액을 명령에 넘기고 다시 읽는다", async () => {
    await open();
    fireEvent.click(screen.getByText("점심"));
    expect([...(screen.getByLabelText("분류") as HTMLSelectElement).options].map((o) => o.value)).toEqual(["식비", "교통", "그 밖"]);
    type("금액", "가나다");
    fireEvent.click(screen.getByText("저장"));
    expect(screen.getByRole("alert").textContent).toBe("금액은 숫자로 적어");
    expect(called("ledger_edit")).toEqual([]);
    type("내용", "저녁"); type("금액", "12,500"); type("분류", "교통");
    fireEvent.click(screen.getByText("저장"));
    await waitFor(() => expect(called("ledger_edit")).toEqual([{ id: 1, patch: { title: "저녁", amount: 12_500, category: "교통" } }]));
    await waitFor(() => expect(called("ledger_month").length).toBe(2));
    // 고치는 칸은 접히는 동안(ledger__edit--out) 남아 있다가 줄로 돌아간다
    await waitFor(() => expect(screen.queryByLabelText("금액")).toBeNull());
  });

  it("고치는 칸을 닫으면 접히는 모습 뒤에 빠진다. 관리의 분류 칸은 높이째 접힌 뒤 빠진다", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await open();
      fireEvent.click(screen.getByText("점심"));
      fireEvent.click(screen.getByText("취소"));
      expect((screen.getByLabelText("금액").closest("form") as HTMLElement).className).toContain("ledger__edit--out");
      act(() => { vi.advanceTimersByTime(250); });
      expect(screen.queryByLabelText("금액")).toBeNull();
      expect(screen.getByText("점심")).toBeTruthy(); // 줄로 돌아왔다

      fireEvent.click(screen.getByRole("tab", { name: "관리" }));
      const add = await screen.findByLabelText("지출 분류 더하기");
      expect(document.querySelector(".ui-fold--open")).toBeNull();
      fireEvent.click(add);
      expect(screen.getByLabelText("분류 이름").closest(".ui-fold")!.className).toContain("ui-fold--open");
      fireEvent.click(screen.getByText("취소"));
      expect(screen.getByLabelText("분류 이름").closest(".ui-fold")!.className).not.toContain("ui-fold--open"); // 접히는 중: 내용은 아직 있다
      act(() => { vi.advanceTimersByTime(400); });
      expect(screen.queryByLabelText("분류 이름")).toBeNull();
    } finally { vi.useRealTimers(); }
  });

  it("지우기는 두 번 눌러야 지운다. 명령이 낸 오류는 그 줄에 보인다", async () => {
    await open();
    fireEvent.click(screen.getByText("편의점"));
    fireEvent.click(screen.getByText("지우기"));
    expect(called("ledger_delete")).toEqual([]);
    h.fail = "ledger_delete";
    fireEvent.click(screen.getByText("정말 지우기"));
    expect((await screen.findByRole("alert")).textContent).toBe("그 내역이 없어");
    h.fail = "";
    fireEvent.click(screen.getByText("정말 지우기"));
    await waitFor(() => expect(called("ledger_delete")).toEqual([{ ids: [4] }, { ids: [4] }]));
  });

  it("열려 있는 동안 다시 읽는다: ledger-changed, sync-changed 의 ledger_*·setting. 다른 종류는 안 읽는다", async () => {
    await open();
    const n = () => called("ledger_month").length;
    act(() => h.on["ledger-changed"]({ payload: null }));
    await waitFor(() => expect(n()).toBe(2));
    act(() => h.on["sync-changed"]({ payload: { colls: ["memory"], sessions: [], first: false } }));
    act(() => h.on["sync-changed"]({ payload: { colls: ["ledger_entry"], sessions: [], first: false } }));
    await waitFor(() => expect(n()).toBe(3));
    act(() => h.on["sync-changed"]({ payload: { colls: ["setting"], sessions: [], first: false } }));
    await waitFor(() => expect(n()).toBe(4));
  });
});

describe("가계부 창 — 연", () => {
  it("올해 숫자를 그대로 보이고, 아직 안 온 달의 막대는 못 누른다. 막대를 누르면 그 달로 간다", async () => {
    await open("연");
    const t = text();
    for (const n of ["올해 쓴 돈", "1,010,101", "수입 2,020,202원", "한 달 평균 지출 303,030원", "505,050", "올해 모은 돈(적은 것)", "404,040원"]) expect(t).toContain(n);
    const cols = [...document.querySelectorAll<HTMLButtonElement>(".ledger__col")];
    expect(cols.map((c) => c.disabled)).toEqual([...Array(10).fill(false), true, true]);
    expect((screen.getByLabelText("다음 해") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(cols[2]);
    await waitFor(() => expect(text()).toContain("2026년 3월"));
    expect(last("ledger_month")).toEqual({ month: "2026-03" });
  });

  it("자산을 적었으면 '모인 돈'(투자 + 목돈)과 달 끝마다의 선, 그 아래 투자·목돈 두 줄 — 적은 수입 − 지출은 작게 남는다", async () => {
    h.year = { ...YEAR, assets: ASSETS, asset_months: [...Array(7).fill(null), 5_000_000, 6_000_000, 7_777_777, null, null] };
    await open("연");
    const t = text();
    for (const n of ["모인 돈7,777,777원", "투자6,666,666원", "목돈1,111,111원", "올해 모은 돈(적은 것) 404,040원"]) expect(t).toContain(n);
    expect(document.querySelector(".ledger__label--total strong")?.textContent).toBe("7,777,777원");
    // 선은 처음 적은 달(8월)부터 이번 달(10월)까지
    expect(document.querySelector(".ledger__line-ends")?.textContent).toBe("8월10월");
    expect(document.querySelector(".ledger__line polyline")?.getAttribute("points")?.split(" ").length).toBe(3);
  });

  it("자산을 한 번도 안 적었으면 지금 칸 그대로(올해 모은 돈(적은 것) 큰 숫자와 쌓인 선, 1월부터)", async () => {
    await open("연");
    expect(text()).not.toContain("모인 돈");
    expect(document.querySelector(".ledger__label--total")?.textContent).toBe("올해 모은 돈(적은 것)404,040원");
    expect(document.querySelector(".ledger__line-ends")?.textContent).toBe("1월10월");
  });

  it("앞 해로 가면 그 해를 읽는다(열두 달 다 누를 수 있다)", async () => {
    await open("연");
    fireEvent.click(screen.getByLabelText("앞 해"));
    await waitFor(() => expect(last("ledger_year")).toEqual({ year: 2025 }));
    await waitFor(() => expect(text()).toContain("2025년 쓴 돈"));
    expect(document.querySelectorAll(".ledger__col:disabled").length).toBe(0);
  });
});

describe("가계부 창 — 관리", () => {
  it("월의 고정지출 칸을 누르면 관리로 간다. 고정 항목은 여기에만 있다(달라지는 금액은 '약', 끊은 것은 '끊음')", async () => {
    await open();
    fireEvent.click(screen.getByText("고정지출"));
    const t = text();
    expect(t).toContain("매달 나가는 것매달 10일약 50,000");
    expect(t).toContain("끊은 것끊음");
    expect(t).toContain("달마다 들어오는 것");
  });

  it("예산은 설정 키 하나로 적는다. 비우면 예산 없음, 안 바뀌었으면 안 적는다", async () => {
    await open("관리");
    const box = screen.getByLabelText("변동지출 한 달") as HTMLInputElement;
    expect(box.value).toBe("800,000");
    fireEvent.blur(box);
    expect(called("settings_set")).toEqual([]);
    fireEvent.change(box, { target: { value: "900,000" } });
    fireEvent.blur(box);
    await waitFor(() => expect(called("settings_set")).toEqual([{ key: "ledger_budget", value: "900000" }]));
    fireEvent.change(box, { target: { value: "" } });
    fireEvent.blur(box);
    await waitFor(() => expect(last("settings_set")).toEqual({ key: "ledger_budget", value: "" }));
    fireEvent.change(box, { target: { value: "많이" } });
    fireEvent.blur(box);
    expect(screen.getByRole("alert").textContent).toBe("예산은 숫자로 적어");
    expect(called("settings_set").length).toBe(2);
  });

  it("자산: 목돈 잔고·투자 금액을 날짜(기본 오늘)와 함께 적는다. 마지막으로 적은 날과 지금 값이 보인다", async () => {
    h.assets = ASSETS;
    await open("관리");
    await waitFor(() => expect(text()).toContain("10월 1일 목 기준 · 지금 1,111,111원"));
    expect(text()).toContain("10월 5일 월 적음 · 6,666,666원");
    expect((screen.getByLabelText("목돈 날짜") as HTMLInputElement).value).toBe("2026-10-08");
    expect((screen.getByLabelText("목돈 날짜") as HTMLInputElement).max).toBe("2026-10-08");
    type("목돈 금액", "1,234,000");
    fireEvent.click(screen.getAllByRole("button", { name: "적기" })[0]);
    await waitFor(() => expect(called("ledger_asset_set")).toEqual([{ kind: "cash", amount: 1_234_000, day: "2026-10-08" }]));
    // 다 적으면 칸을 비우고 다시 읽는다
    await waitFor(() => expect((screen.getByLabelText("목돈 금액") as HTMLInputElement).value).toBe(""));
    expect(called("ledger_assets").length).toBeGreaterThan(1);
    type("투자 날짜", "2026-09-30");
    type("투자 금액", "0");
    fireEvent.click(screen.getAllByRole("button", { name: "적기" })[1]);
    await waitFor(() => expect(last("ledger_asset_set")).toEqual({ kind: "invest", amount: 0, day: "2026-09-30" }));
  });

  it("자산: 숫자가 아니면 안 적고, 명령이 낸 오류는 그 칸에 보인다. 안 적었으면 날짜 줄이 없다", async () => {
    await open("관리");
    expect(text()).not.toContain("기준 · 지금");
    type("투자 금액", "많이");
    fireEvent.click(screen.getAllByRole("button", { name: "적기" })[1]);
    expect(screen.getByRole("alert").textContent).toBe("금액은 숫자로 적어");
    expect(called("ledger_asset_set")).toEqual([]);
    h.fail = "ledger_asset_set";
    type("투자 금액", "5");
    fireEvent.click(screen.getAllByRole("button", { name: "적기" })[1]);
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("그 내역이 없어"));
  });

  it("고정 항목: 고치기·끊기·다시 잇기, 지우기는 이어 둔 내역 수를 알리고 두 번", async () => {
    await open("관리");
    fireEvent.click(screen.getByText("매달 나가는 것"));
    type("금액", "61000"); type("매달 며칠", "40");
    fireEvent.click(screen.getByText("저장"));
    expect(screen.getByRole("alert").textContent).toBe("날은 1~31");
    type("매달 며칠", "15");
    fireEvent.click(screen.getByText("저장"));
    await waitFor(() => expect(called("ledger_recurring_edit")).toEqual([{ id: "r2", patch: { title: "매달 나가는 것", amount: 61_000, day_of_month: 15 } }]));

    fireEvent.click(await screen.findByText("매달 나가는 것"));
    fireEvent.click(screen.getByText("지우기"));
    expect(text()).toContain("내역 3건이 변동지출로 돌아가");
    fireEvent.click(screen.getByText("정말 지우기"));
    await waitFor(() => expect(called("ledger_recurring_delete")).toEqual([{ id: "r2" }]));

    fireEvent.click(await screen.findByText("매달 나가는 것"));
    fireEvent.click(screen.getByText("끊기"));
    await waitFor(() => expect(called("ledger_recurring_stop")).toEqual([{ id: "r2", stop: true }]));
    fireEvent.click(await screen.findByText("끊은 것"));
    fireEvent.click(screen.getByText("다시 잇기"));
    await waitFor(() => expect(last("ledger_recurring_stop")).toEqual({ id: "r3", stop: false }));
  });

  it("분류: 더하기·이름 바꾸기, 지우기는 '그 밖'으로 갈 건수를 알린다. '그 밖'은 못 고친다", async () => {
    await open("관리");
    expect(screen.getByText("그 밖").tagName).toBe("SPAN");
    fireEvent.click(screen.getByLabelText("지출 분류 더하기"));
    type("분류 이름", "카페");
    fireEvent.click(screen.getByText("저장"));
    await waitFor(() => expect(called("ledger_category_add")).toEqual([{ kind: "expense", name: "카페" }]));

    fireEvent.click(await screen.findByText("식비"));
    type("분류 이름", "밥");
    fireEvent.click(screen.getByText("저장"));
    await waitFor(() => expect(called("ledger_category_rename")).toEqual([{ id: "c1", name: "밥" }]));

    fireEvent.click(await screen.findByText("식비"));
    fireEvent.click(screen.getByText("지우기"));
    expect(text()).toContain("내역 4건이 '그 밖'으로 가");
    fireEvent.click(screen.getByText("정말 지우기"));
    await waitFor(() => expect(called("ledger_category_delete")).toEqual([{ id: "c1" }]));
    // 수입 분류가 없으면 그 줄도 없다
    expect(text()).not.toContain("수입 분류");
  });
});

describe("가계부 창을 여는 길", () => {
  const step = (tool: string, status: AgentStep["status"] = "done"): AgentStep => ({ id: 1, thought: "", tool: tool as AgentStep["tool"], params: {}, result: "ok", summary: "", status });

  it("openLedger 는 panel_open 으로 neko-ledger 창을 연다", () => {
    openLedger();
    expect(called("panel_open")).toEqual([{ kind: "neko-ledger" }]);
  });

  it("가계부 도구가 끝난 단계 칸에만 '가계부 열기'가 있다. 폰에서는 가계부 장을 연다", () => {
    // 칸은 펼쳐야 DOM 에 들어온다(폰 메모리 — docs/neko-perf.md §5.5)
    const open = () => fireEvent.click(document.querySelector(".step-row")!);
    const { rerender, unmount } = render(<AgentStepAccordion isRunning={false} steps={[step("ledger.add")]} />);
    fireEvent.click(document.querySelector(".step-accordion__head--fold")!); // 지난 답은 머리줄부터(맥도)
    open();
    fireEvent.click(screen.getByText("가계부 열기"));
    expect(called("panel_open")).toEqual([{ kind: "neko-ledger" }]);
    rerender(<AgentStepAccordion isRunning={false} steps={[step("todo.list")]} />);
    expect(screen.queryByText("가계부 열기")).toBeNull();
    rerender(<AgentStepAccordion isRunning steps={[step("ledger.add", "running")]} />);
    expect(screen.queryByText("가계부 열기")).toBeNull();
    unmount();
    platform.IS_PHONE = true;
    render(<AgentStepAccordion isRunning={false} steps={[step("ledger.read")]} />);
    fireEvent.click(document.querySelector(".step-accordion__head--fold")!);
    open();
    fireEvent.click(screen.getByText("가계부 열기"));
    expect(usePhonePanel.getState().kind).toBe("neko-ledger");
    expect(called("panel_open")).toHaveLength(1);
    usePhonePanel.getState().close();
  });

  it("폰: openLedger 는 창 대신 가계부 한 장을 연다. 본문(LedgerPage)은 맥 창과 같은 탭 셋·같은 숫자", async () => {
    platform.IS_PHONE = true;
    openLedger();
    expect(usePhonePanel.getState().kind).toBe("neko-ledger");
    expect(called("panel_open")).toEqual([]);
    usePhonePanel.getState().close();
    render(<LedgerPage />);
    await screen.findByText("111,111");
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["월", "연", "관리"]);
    fireEvent.click(screen.getByRole("tab", { name: "연" }));
    expect(text()).toContain("1,010,101");
    fireEvent.click(screen.getByRole("tab", { name: "관리" }));
    expect(text()).toContain("매달 나가는 것");
  });
});
