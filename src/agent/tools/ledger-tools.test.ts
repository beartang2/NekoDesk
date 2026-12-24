// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentTurn, LoopEvent } from "../types";
import type { Candidate, LedgerCategory, LedgerEntry, LedgerLine, LedgerMonth, Recurring } from "../../lib/ledger";

/**
 * 가계부 도구(docs/neko-ledger.md §3). 계산·검사는 Rust 몫이라 명령은 흉내(invoke 가짜)로 — 여기서는 확인 창을 띄우는 조건,
 * 결과에 코드가 낸 숫자를 그대로 싣는지, 거절 기록, 한 차례 한 번만 묻기를 본다. 금액·이름은 지어낸 것이다
 */

const h = vi.hoisted(() => ({
  calls: [] as [string, Record<string, unknown> | undefined][],
  check: [] as unknown[],
  cats: [] as unknown[],
  dismissed: [] as string[],
  entries: new Map<number, unknown>(),
  recurring: [] as unknown[],
  cands: [] as unknown[],
  month: {} as unknown,
  assets: null as unknown,
  yearAssets: null as unknown,
}));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
    h.calls.push([cmd, args]);
    switch (cmd) {
      case "ledger_check": return h.check;
      case "ledger_add": return (h.check as LedgerLine[]).map((l, i) => (l.status === "new" || l.status === "similar" ? { ...l, id: 100 + i } : l));
      case "ledger_month": return h.month;
      case "ledger_year": return { year: args?.year, months: [{ month: "2026-01", variable: 1000, fixed: 0, income: 0, saved: -1000, saved_total: -1000 }], spent: 1000, income: 0, avg_spent: 1000, saved: -1000, by_category: [], assets: h.yearAssets, asset_months: h.yearAssets ? [null, 5_000_000, 6_000_000, ...Array(9).fill(null)] : Array(12).fill(null) };
      case "ledger_assets": return h.assets;
      case "ledger_asset_set": return h.assets;
      case "ledger_categories": return h.cats;
      case "ledger_candidates": return h.cands;
      case "ledger_dismissed": return h.dismissed;
      case "ledger_dismiss": h.dismissed.push(String(args?.key)); return null;
      case "ledger_get": return (args?.ids as number[]).map((id) => h.entries.get(id)).filter(Boolean);
      case "ledger_edit": return { ...(h.entries.get(args?.id as number) as object), ...(args?.patch as object) };
      case "ledger_delete": return (args?.ids as number[]).filter((id) => h.entries.has(id)).length;
      case "ledger_recurring": return h.recurring;
      case "ledger_recurring_add": return { ...(h.recurring[0] as object), title: (args?.item as { title: string }).title, count: 2 };
      case "ledger_recurring_delete": return 3;
      case "ledger_recurring_stop": case "ledger_recurring_edit": case "ledger_category_rename": return true;
      case "ledger_category_add": return { id: "n", kind: "expense", name: args?.name, count: 0 };
      case "ledger_category_delete": case "ledger_category_merge": return 4;
      default: return {};
    }
  }),
}));
vi.mock("../../api/tauri", () => ({
  execHistoryApi: { save: vi.fn(async () => {}) },
  conversationApi: { save: vi.fn() },
  settingsApi: { get: vi.fn(async () => null), set: vi.fn(async () => {}) },
  fsApi: { check: vi.fn(async (path: string) => ({ kind: "allow" as const, path })) },
}));
vi.mock("../../lib/events", () => ({ appEvents: { emit: vi.fn() }, requestWordchainFirstWord: vi.fn() }));
vi.mock("../file-store", () => ({ getFile: vi.fn(), getStoredFileNames: vi.fn(() => []) }));

let nextTurn: (i: number) => AgentTurn = () => ({ text: "끝", toolCalls: [] });
let turnIndex = 0;
vi.mock("../llm-client", () => ({
  getModelContextLength: () => 64_000,
  agentContextPrefix: () => "[현재 날짜/시각: 고정]\n\n",
  agentTurnStream: async function* () {
    yield { type: "turn" as const, turn: nextTurn(turnIndex++) };
  },
  chatStream: async function* () {
    yield { content: "정리", done: true };
  },
}));

import { getAllTools, getTool } from "../tool-registry";
import { captureStored, ledgerDenied, ledgerGate, thisMonth } from "./ledger-tools";
import { setAutoApprove } from "../loop/permissions";
import { useSettingsStore } from "../../stores/settingsStore";
import { MAPPED_TOOLS } from "../../neko/director/toolActivity";

const ln = (title: string, status: LedgerLine["status"], extra: Partial<LedgerLine> = {}): LedgerLine => ({
  day: "2026-12-05", kind: "expense", amount: 9000, title, category: "그 밖", memo: "", status, why: null, unknown_category: null, id: null, fixed: null, etc_hint: false, ...extra,
});
const ent = (id: number, extra: Partial<LedgerEntry> = {}): LedgerEntry => ({
  id, day: "2026-12-03", kind: "expense", amount: 4500, title: `가게${id}`, category_id: null, category: "그 밖", memo: "", recurring_id: null, planned: false, source: "chat", ...extra,
});
const month = (extra: Partial<LedgerMonth> = {}): LedgerMonth => ({
  month: "2026-12", variable: 123_456, fixed: 500_000, fixed_all: 510_000, income: 2_000_000, saved: 1_376_544, budget: null, left: null, last_month: 98_765,
  by_category: [{ id: "c1", name: "식비", amount: 23_456 }, { id: null, name: "그 밖", amount: 100_000 }], by_day: [], entries: [], ...extra,
});
const cat = (id: string, name: string, count = 0, kind: "expense" | "income" = "expense"): LedgerCategory => ({ id, kind, name, count });
const rec = (extra: Partial<Recurring> = {}): Recurring => ({
  id: "r1", kind: "expense", title: "월세", amount: 500_000, varies: false, day_of_month: 25, category_id: null, category: "그 밖", from_month: "2026-11", stopped_month: null, next_day: "2026-12-25", count: 3, ...extra,
});
const cmds = () => h.calls.map(([c]) => c);
const tool = (name: string) => getTool(name as never);
const sum = async (name: string, p: Record<string, unknown>) => tool(name).summarize(await tool(name).execute(p));

beforeEach(() => {
  h.calls = []; h.check = []; h.cats = []; h.dismissed = []; h.entries = new Map(); h.recurring = []; h.cands = []; h.month = month(); h.assets = null; h.yearAssets = null;
  setAutoApprove(false);
});

describe("적기", () => {
  it("한 건은 묻지 않고, 두 건부터 표가 든 창 — 이미 있는 줄은 따로, 다 겹치면 창 없음", async () => {
    h.check = [ln("가게", "new")];
    expect(await ledgerGate("ledger.add", { items: [{}] })).toBeNull();
    h.check = [ln("가게", "new"), ln("다른 가게", "similar", { amount: -2000 }), ln("있던 것", "dup"), ln("수입", "new", { kind: "income", amount: 30_000 })];
    const g = (await ledgerGate("ledger.add", { items: [{}, {}, {}, {}] }))!;
    expect(g).toMatchObject({ language: "가계부에 적기", isDangerous: true, dangerReason: "가계부에 3건을 적는다" });
    expect(g.preview).toContain("12/05 · 그 밖 · 가게 · 9,000원");
    expect(g.preview).toContain("12/05 · 그 밖 · 다른 가게 · −2,000원 (같은 날·금액이 이미 있음)");
    expect(g.preview).toContain("합계: 지출 7,000원 · 수입 30,000원");
    expect(g.preview).toMatch(/이미 있어 안 적음:\n12\/05 · 그 밖 · 있던 것/);
    h.check = [ln("a", "dup"), ln("b", "dup")];
    expect(await ledgerGate("ledger.add", { items: [{}, {}] })).toBeNull();
  });

  it("확인 표시 없이는 안 적고, 적으면 코드가 낸 숫자·분류 목록·후보를 싣는다", async () => {
    h.check = [ln("가게", "new", { unknown_category: "없는 분류", etc_hint: true })];
    await expect(tool("ledger.add").execute({ items: [{ day: "2026-12-05", kind: "expense", amount: 9000, title: "가게" }] })).rejects.toThrow(/확인/);
    h.cands = [{ kind: "expense", title: "구독", amount: 13_500, varies: false, day_of_month: 3, category: null, dismiss_key: "recurring:구독" } satisfies Candidate];
    const text = await sum("ledger.add", { items: [{ day: "2026-12-05", kind: "expense", amount: "9000", title: " 가게 ", category: "없는 분류" }], __approved: true });
    const [, args] = h.calls.find(([c]) => c === "ledger_add")!;
    expect(args).toEqual({ items: [{ day: "2026-12-05", kind: "expense", amount: 9000, title: " 가게 ", category: "없는 분류" }], source: "chat", oldOk: false });
    expect(h.calls.find(([c]) => c === "ledger_month")![1]).toEqual({ month: thisMonth() });
    expect(text).toContain("적음 1건:\n- 12/05 · 그 밖 · 가게 · 9,000원 | id=100");
    expect(text).toContain("2026-12 변동지출 123,456원 · 예산 없음 · 지난달 같은 날까지 98,765원");
    expect(text).toContain("없는 분류라 '그 밖'에 넣음: 없는 분류");
    expect(text).toContain("분류를 제안할 만하다");
    expect(text).toContain("분류: 아직 '그 밖'만 있다");
    expect(text).toContain("- 지출 · 구독 · 매달 3일 · 13,500원");
  });

  it("안 적은 줄은 까닭과 함께 — 겹침·틀린 꼴·오래됨, 다 겹치면 '이미 다 적혀 있다'", async () => {
    h.check = [ln("a", "dup"), ln("b", "invalid", { why: "금액" }), ln("c", "old"), ln("d", "new", { fixed: "월세" })];
    h.cats = [cat("c1", "식비"), cat("c2", "월급", 0, "income")];
    h.month = month({ budget: 100_000, left: -23_456 });
    const text = await sum("ledger.add", { items: [{}, {}, {}, {}], __approved: true });
    expect(text).toContain("안 적음(이미 있음): 12/05 · 그 밖 · a · 9,000원");
    expect(text).toMatch(/안 적음\(꼴이 틀림.*\): b 금액/);
    expect(text).toContain("old_ok");
    expect(text).toContain("(고정 '월세'의 예정을 이 내역으로)");
    expect(text).toContain("예산 100,000원을 23,456원 넘음");
    expect(text).toContain("분류(지출): 식비, 그 밖 / 분류(수입): 월급, 그 밖");
    h.check = [ln("a", "dup")];
    expect(await sum("ledger.add", { items: [{}], __approved: true })).toContain("이미 다 적혀 있다.");
  });
});

describe("캡쳐(이번 요청에 그림)", () => {
  it("한 건이라도 표가 든 창, 다 겹치면 창 없음. 적으면 출처는 capture", async () => {
    h.check = [ln("가게", "new")];
    expect(await ledgerGate("ledger.add", { items: [{}] })).toBeNull();
    const g = (await ledgerGate("ledger.add", { items: [{}], __capture: true }))!;
    expect(g).toMatchObject({ language: "가계부에 적기", isDangerous: true, dangerReason: "캡쳐에서 읽은 1건을 가계부에 적는다" });
    expect(g.preview).toContain("12/05 · 그 밖 · 가게 · 9,000원");
    h.check = [ln("a", "dup")];
    expect(await ledgerGate("ledger.add", { items: [{}], __capture: true })).toBeNull();
    h.check = [ln("가게", "new")];
    const r = await tool("ledger.add").execute({ items: [{ day: "2026-12-05", kind: "expense", amount: 9000, title: "가게" }], __approved: true, __capture: true });
    expect(h.calls.find(([c]) => c === "ledger_add")![1]).toMatchObject({ source: "capture" });
    expect(captureStored(r)).toBe(true);
  });

  it("그림을 지울 때: 캡쳐에서 적었거나 이미 있었을 때만 — 틀린 꼴·오래됨뿐이거나 말로 적은 것은 아니다", () => {
    const res = (capture: boolean, ...lines: LedgerLine[]) => ({ capture, lines });
    expect(captureStored(res(true, ln("a", "dup")))).toBe(true);
    expect(captureStored(res(true, ln("a", "similar")))).toBe(true);
    expect(captureStored(res(true, ln("a", "invalid"), ln("b", "old")))).toBe(false);
    expect(captureStored(res(false, ln("a", "new")))).toBe(false);
    expect(captureStored(null)).toBe(false);
  });
});

describe("읽기·고치기·지우기", () => {
  it("달 요약은 코드 숫자 그대로, 분류를 고르면 그 내역과 그 분류 합(예정·고정 표시, id)", async () => {
    h.month = month({ entries: [ent(1, { category: "식비", category_id: "c1" }), ent(2), { ...ent(0), id: null, planned: true, recurring_id: "r1", title: "월세", amount: 500_000 }] });
    const text = await sum("ledger.read", { month: "2026-12", category: "식비" });
    expect(text).toContain("변동지출 123,456원 · 고정지출 500,000원(이번 달 나갈 고정 전부 510,000원) · 수입 2,000,000원 · 모은 돈(적은 것, 통장 잔액 아님) 1,376,544원");
    expect(text).toContain("'식비' 변동지출: 23,456원");
    expect(text).toContain("내역 1건");
    expect(text).toContain("- 12/03 · 식비 · 가게1 · 4,500원 | id=1");
    expect(text).not.toContain("가게2");
    const all = await sum("ledger.read", { list: true });
    expect(all).toContain("(고정 예정)");
    expect(all).toContain("기록된 글이다");
    const year = await sum("ledger.read", { year: 2026 });
    expect(year).toContain("2026년");
    expect(year).toContain("- 1월: 변동 1,000원");
  });

  it("고치기는 묻지 않고 바꿀 칸만 보낸다, 없는 id·빈 고치기는 오류", async () => {
    h.entries.set(1, ent(1));
    expect(await ledgerGate("ledger.edit", { id: 1, amount: 5000 })).toBeNull();
    const text = await sum("ledger.edit", { id: 1, amount: 5000, category: "그 밖" });
    expect(h.calls.find(([c]) => c === "ledger_edit")![1]).toEqual({ id: 1, patch: { amount: 5000, category: "그 밖" } });
    expect(text).toContain("고침: 12/03 · 그 밖 · 가게1 · 4,500원 → 12/03 · 그 밖 · 가게1 · 5,000원");
    await expect(tool("ledger.edit").execute({ id: 9 })).rejects.toThrow(/없어/);
    await expect(tool("ledger.edit").execute({ id: 1 })).rejects.toThrow(/바꿀 칸/);
  });

  it("지우기는 늘 묻고(한 건이라도), 없는 id 만이면 창 없이 오류, 확인 없이는 안 지운다", async () => {
    h.entries.set(1, ent(1));
    const g = (await ledgerGate("ledger.delete", { ids: [1, 9] }))!;
    expect(g).toMatchObject({ language: "가계부에서 지우기", isDangerous: true, preview: "12/03 · 그 밖 · 가게1 · 4,500원" });
    await expect(ledgerGate("ledger.delete", { ids: [9] })).rejects.toThrow(/없어/);
    await expect(tool("ledger.delete").execute({ ids: [1] })).rejects.toThrow(/확인/);
    expect(await sum("ledger.delete", { ids: [1], __approved: true })).toContain("1건 지움");
  });
});

describe("분류 제안", () => {
  it("한 창에 모아 묻고(건수와 함께), 거절한 것·못 하는 것은 빼고 결과로 알린다", async () => {
    h.cats = [cat("c1", "카페", 3), cat("c2", "간식", 1)];
    h.dismissed = ["category:add:모임"];
    const p = { proposals: [
      { op: "add", name: "식비" }, { op: "add", name: "모임" }, { op: "add", name: "카페" },
      { op: "merge", name: "간식", to: "카페" }, { op: "delete", name: "카페" }, { op: "rename", name: "없음", to: "새" }, { op: "delete", name: "그 밖" },
    ] };
    const g = (await ledgerGate("ledger.category", p))!;
    expect(g.preview.split("\n")).toEqual(["새 분류: 지출 · 식비", "합치기: 지출 · 간식 → 카페 (내역 1건이 카페(으)로)", "지우기: 지출 · 카페 (내역 3건이 '그 밖'(으)로)"]);
    expect(g.isDangerous).toBe(true);
    const text = await sum("ledger.category", { ...p, __approved: true });
    expect(text).toContain("사용자가 승인해 바꿈: 새 분류: 지출 · 식비");
    expect(text).toContain("모임 — 전에 거절함");
    expect(text).toContain("카페 — 이미 있다");
    expect(text).toContain("없음 → 새 — 그 분류가 없다");
    expect(cmds()).toEqual(expect.arrayContaining(["ledger_category_add", "ledger_category_merge", "ledger_category_delete"]));
    expect(cmds()).not.toContain("ledger_category_rename");
    // 거절한 것뿐이면 창 없이
    expect(await ledgerGate("ledger.category", { proposals: [{ op: "add", name: "모임" }] })).toBeNull();
  });

  it("창에서 거절하면 보인 제안을 거절 기록에 남긴다", async () => {
    h.cats = [cat("c1", "카페", 3)];
    await ledgerDenied("ledger.category", { proposals: [{ op: "add", name: "식비" }, { op: "rename", name: "카페", to: "커피" }, { op: "add", name: "카페" }] });
    expect(h.dismissed).toEqual(["category:add:식비", "category:rename:카페:커피"]);
  });
});

describe("고정 항목", () => {
  it("목록·고치기는 묻지 않고, 넣기·끊기·다시·지우기는 묻는다(지우기는 돌아갈 건수)", async () => {
    h.recurring = [rec()];
    expect(await ledgerGate("ledger.recurring", { op: "list" })).toBeNull();
    expect(await ledgerGate("ledger.recurring", { op: "edit", id: "r1", amount: 1 })).toBeNull();
    const add = (await ledgerGate("ledger.recurring", { op: "add", title: "구독", amount: 9900, day_of_month: 3 }))!;
    expect(add.preview).toContain("고정 지출 · 구독 · 매달 3일 · 9,900원");
    await expect(ledgerGate("ledger.recurring", { op: "add", title: "구독", amount: 0, day_of_month: 3 })).rejects.toThrow();
    expect((await ledgerGate("ledger.recurring", { op: "delete", id: "r1" }))!.preview).toContain("이어 둔 내역 3건은 변동지출로");
    expect((await ledgerGate("ledger.recurring", { op: "stop", id: "r1" }))!.preview).toContain("끊기");
    await expect(ledgerGate("ledger.recurring", { op: "resume", id: "x" })).rejects.toThrow(/없어/);
    await expect(tool("ledger.recurring").execute({ op: "stop", id: "r1" })).rejects.toThrow(/확인/);
    const text = await sum("ledger.recurring", { op: "add", title: "구독", amount: 9900, day_of_month: 3, __approved: true });
    expect(text).toContain("지난 내역 2건을 이 고정 항목으로 묶음");
    expect(text).toContain("- 지출 · 월세 · 매달 25일 · 500,000원 · 그 밖 · 다음 12/25 | id=r1");
    expect(await sum("ledger.recurring", { op: "delete", id: "r1", __approved: true })).toContain("이어 둔 내역 3건은 변동지출로");
  });

  it("넣기를 거절하면 그 이름을 거절 기록에(다른 것은 남기지 않는다)", async () => {
    await ledgerDenied("ledger.recurring", { op: "add", title: "구독" });
    await ledgerDenied("ledger.recurring", { op: "stop", id: "r1" });
    expect(h.dismissed).toEqual(["recurring:구독"]);
  });
});

describe("자산(목돈·투자, §13)", () => {
  const ASSETS = { total: 7_654_321, cash: 1_234_321, invest: 6_420_000, cash_day: "2026-12-01", invest_day: "2026-12-05" };

  it("적기는 늘 묻는다(위험 표시) — 창에 적을 것과 지금 모인 돈. 확인 없이는 안 적고, 꼴이 틀리면 묻지도 않는다", async () => {
    h.assets = ASSETS;
    const g = (await ledgerGate("ledger.asset", { kind: "cash", amount: 3_000_000, day: "2026-12-10" }))!;
    expect(g).toMatchObject({ language: "가계부 자산", isDangerous: true });
    expect(g.preview).toContain("목돈 잔고 3,000,000원 · 2026-12-10");
    expect(g.preview).toContain("이날 잔고를 기준으로");
    expect(g.preview).toContain("모인 돈(지금) 7,654,321원 = 목돈 1,234,321원(12/01 잔고에 그 뒤 적힌 수입·지출을 더한 값) + 투자 6,420,000원(12/05 적음)");
    expect((await ledgerGate("ledger.asset", { kind: "invest", amount: 1 }))!.preview).not.toContain("기준");
    for (const bad of [{ kind: "stock", amount: 1 }, { kind: "cash", amount: -1 }, { kind: "cash" }, { kind: "cash", amount: 1, day: "12월 10일" }]) {
      await expect(ledgerGate("ledger.asset", bad)).rejects.toThrow(/kind/);
    }
    await expect(tool("ledger.asset").execute({ kind: "cash", amount: 1 })).rejects.toThrow(/확인/);
    expect(h.calls.some(([c]) => c === "ledger_asset_set")).toBe(false);
  });

  it("확인 뒤 적고(날짜를 안 주면 명령이 오늘로), 결과에 코드가 낸 모인 돈", async () => {
    h.assets = ASSETS;
    const text = await sum("ledger.asset", { kind: "invest", amount: 6_420_000, __approved: true });
    expect(h.calls.find(([c]) => c === "ledger_asset_set")![1]).toEqual({ kind: "invest", amount: 6_420_000 });
    expect(text).toContain("적음: 투자 금액 6,420,000원 · 2026-12-05");
    expect(text).toContain("모인 돈(오늘) 7,654,321원");
    await sum("ledger.asset", { kind: "cash", amount: "1234000", day: "2026-12-01", __approved: true });
    expect(h.calls.filter(([c]) => c === "ledger_asset_set").pop()![1]).toEqual({ kind: "cash", amount: 1_234_000, day: "2026-12-01" });
  });

  it("읽기는 모인 돈도 싣는다(안 적었으면 그 말). 연이면 그해 끝과 달 끝마다의 값", async () => {
    h.month = month({});
    h.assets = null;
    expect(await sum("ledger.read", {})).toContain("모인 돈: 목돈 잔고·투자 금액을 아직 안 적었다");
    h.assets = { ...ASSETS, invest: null, invest_day: null, total: 1_234_321 };
    expect(await sum("ledger.read", {})).toContain("모인 돈(오늘) 1,234,321원 = 목돈 1,234,321원(12/01 잔고에 그 뒤 적힌 수입·지출을 더한 값) + 투자 안 적음");
    h.yearAssets = ASSETS;
    const year = await sum("ledger.read", { year: 2026 });
    expect(year).toContain("모인 돈(2026년 끝 — 올해면 오늘) 7,654,321원");
    expect(year).toContain("달 끝마다 모인 돈: 2월 5,000,000원, 3월 6,000,000원");
  });
});

describe("도구 목록·단계 칸", () => {
  it("여섯 도구가 실리고 설명에 예시가 없다, 네코 동작이 있다", () => {
    const ledger = getAllTools().filter((t) => t.name.startsWith("ledger."));
    expect(ledger.map((t) => t.name)).toEqual(["ledger.add", "ledger.read", "ledger.edit", "ledger.delete", "ledger.category", "ledger.recurring", "ledger.asset"]);
    for (const t of ledger) {
      expect(JSON.stringify(t)).not.toMatch(/예[:)]|예를 들|e\.g\./);
      expect(MAPPED_TOOLS).toContain(t.name);
    }
    expect(getTool("ledger.read").readOnly).toBe(true);
    expect(getTool("ledger.add").changes).toBe(true);
  });
});

describe("루프", () => {
  async function run(onConfirm: (ev: Extract<LoopEvent, { type: "confirm_needed" }>) => void) {
    const { runAgentLoop } = await import("../agent-loop");
    const events: LoopEvent[] = [];
    for await (const ev of runAgentLoop("해줘", [])) {
      if (ev.type === "confirm_needed") onConfirm(ev);
      events.push(ev);
    }
    return events;
  }

  beforeEach(() => {
    turnIndex = 0;
    useSettingsStore.setState({ llmUrl: "claude://claude-haiku-5-5" });
  });

  it("오토모드여도 여러 건 적기는 묻고, 거부하면 안 적는다", async () => {
    setAutoApprove(true);
    h.check = [ln("a", "new"), ln("b", "new")];
    nextTurn = (i) => (i === 0 ? { text: "", toolCalls: [{ id: "c0", name: "ledger.add", params: { items: [{}, {}] } }] } : { text: "안 적었어", toolCalls: [] });
    const asked: string[] = [];
    await run((ev) => { asked.push(ev.language); ev.resolve("deny"); });
    expect(asked).toEqual(["가계부에 적기"]);
    expect(cmds()).not.toContain("ledger_add");
  });

  it("오토모드여도 자산 적기는 묻고, 거부하면 안 적고 허용하면 적는다", async () => {
    setAutoApprove(true);
    nextTurn = (i) => (i === 0 ? { text: "", toolCalls: [{ id: "c0", name: "ledger.asset", params: { kind: "invest", amount: 5_000 } }] } : { text: "끝", toolCalls: [] });
    const asked: string[] = [];
    await run((ev) => { asked.push(ev.language); ev.resolve("deny"); });
    expect(asked).toEqual(["가계부 자산"]);
    expect(cmds()).not.toContain("ledger_asset_set");
    turnIndex = 0;
    await run((ev) => ev.resolve("allow_once"));
    expect(cmds()).toContain("ledger_asset_set");
  });

  it("분류 제안 창은 한 차례에 한 번 — 두 번째는 묻지 않고 오류, 거절은 거절 기록에", async () => {
    nextTurn = (i) =>
      i < 2 ? { text: "", toolCalls: [{ id: `c${i}`, name: "ledger.category", params: { proposals: [{ op: "add", name: `분류${i}` }] } }] } : { text: "끝", toolCalls: [] };
    const asked: string[] = [];
    const events = await run((ev) => { asked.push(ev.code); ev.resolve(asked.length === 1 ? "deny" : "allow_once"); });
    expect(asked).toEqual(["새 분류: 지출 · 분류0"]);
    expect(h.dismissed).toEqual(["category:add:분류0"]);
    const err = events.find((e) => e.type === "step_error" && e.step.tool === "ledger.category" && /이미 물었어/.test(e.step.summary ?? ""));
    expect(err).toBeTruthy();
    expect(cmds()).not.toContain("ledger_category_add");
  });

  it("그림이 붙은 요청이면 한 건이라도 오토모드여도 묻고, 적으면 출처는 capture. 모델이 보낸 __capture 는 실행에 안 간다", async () => {
    setAutoApprove(true);
    h.check = [ln("a", "new")];
    const call = { id: "c0", name: "ledger.add", params: { items: [{ day: "2026-12-05", kind: "expense", amount: 9000, title: "a" }] } };
    nextTurn = (i) => (i === 0 ? { text: "", toolCalls: [call] } : { text: "적었어", toolCalls: [] });
    const { runAgentLoop } = await import("../agent-loop");
    const asked: string[] = [];
    for await (const ev of runAgentLoop("적어 줘", [], [{ type: "text", text: "적어 줘" }, { type: "image_url", image_url: { url: "data:image/png;base64,AAAA" } }])) {
      if (ev.type === "confirm_needed") { asked.push(ev.language); ev.resolve("allow_once"); }
    }
    expect(asked).toEqual(["가계부에 적기"]);
    expect(h.calls.find(([c]) => c === "ledger_add")![1]).toMatchObject({ source: "capture" });
    h.calls = []; turnIndex = 0;
    nextTurn = (i) => (i === 0 ? { text: "", toolCalls: [{ ...call, params: { ...call.params, __capture: true } }] } : { text: "적었어", toolCalls: [] });
    await run((ev) => ev.resolve("allow_once"));
    expect(h.calls.find(([c]) => c === "ledger_add")![1]).toMatchObject({ source: "chat" });
  });

  it("한 건 적기는 창 없이 적는다(확인 표시가 붙는다)", async () => {
    h.check = [ln("a", "new")];
    nextTurn = (i) => (i === 0 ? { text: "", toolCalls: [{ id: "c0", name: "ledger.add", params: { items: [{ day: "2026-12-05", kind: "expense", amount: 9000, title: "a" }] } }] } : { text: "적었어", toolCalls: [] });
    const asked: string[] = [];
    await run((ev) => { asked.push(ev.language); ev.resolve("allow_once"); });
    expect(asked.filter((l) => l.startsWith("가계부"))).toEqual([]);
    expect(cmds()).toContain("ledger_add");
  });
});
