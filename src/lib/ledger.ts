import { invoke } from "@tauri-apps/api/core";

/**
 * 가계부 명령(docs/neko-ledger.md §12)과 돌려주는 꼴. 숫자는 전부 Rust(db::ledger)가 낸다 — 여기서 다시 세지 않는다.
 * 칸 이름은 Rust 그대로(snake_case), 명령의 맨 위 인자만 camelCase(tauri)
 */

export type LedgerKind = "expense" | "income";

/** 분류 없음의 이름(행이 없다) */
export const ETC = "그 밖";

export interface LedgerEntry {
  /** 아직 안 적힌 고정 항목의 그달 몫(planned)이면 없다 */
  id: number | null;
  day: string;
  kind: LedgerKind;
  amount: number;
  title: string;
  category_id: string | null;
  category: string;
  memo: string;
  recurring_id: string | null;
  planned: boolean;
  source: string;
}

export interface CatSum { id: string | null; name: string; amount: number }

export interface LedgerMonth {
  month: string;
  variable: number;
  fixed: number;
  fixed_all: number;
  income: number;
  saved: number;
  budget: number | null;
  left: number | null;
  last_month: number;
  by_category: CatSum[];
  /** 날마다 변동지출(창의 날짜 줄 합계 — 고정은 빠진다). 변동지출이 있는 날만, 날짜 내림차순 */
  by_day: { day: string; amount: number }[];
  entries: LedgerEntry[];
}

export interface MonthSum { month: string; variable: number; fixed: number; income: number; saved: number; saved_total: number }

/** 모인 돈(자산, docs/neko-ledger.md §13): 목돈(적은 잔고 + 그 뒤 적힌 수입·지출) + 투자(그날 이전 마지막으로 적은 금액) */
export interface Assets {
  total: number;
  cash: number | null;
  invest: number | null;
  /** 목돈 기준(쓰는 잔고)을 적은 날 */
  cash_day: string | null;
  /** 투자 금액을 마지막으로 적은 날 */
  invest_day: string | null;
}

export type AssetKind = "cash" | "invest";

export interface LedgerYear {
  year: number;
  months: MonthSum[];
  spent: number;
  income: number;
  avg_spent: number;
  saved: number;
  by_category: CatSum[];
  /** 그해 끝(올해면 오늘)의 모인 돈. 그때까지 자산을 안 적었으면 null */
  assets: Assets | null;
  /** 1~12월 끝(이번 달은 오늘)의 모인 돈. 처음 적은 달보다 앞·앞날의 달은 null */
  asset_months: (number | null)[];
}

export interface LedgerCategory { id: string; kind: LedgerKind; name: string; count: number }

export interface Recurring {
  id: string;
  kind: LedgerKind;
  title: string;
  amount: number;
  varies: boolean;
  day_of_month: number;
  category_id: string | null;
  category: string;
  from_month: string;
  stopped_month: string | null;
  next_day: string | null;
  /** 이어 둔 실제 내역 수(지우면 변동지출로 돌아갈 건수) */
  count: number;
}

export interface Candidate {
  kind: LedgerKind;
  title: string;
  amount: number;
  varies: boolean;
  day_of_month: number;
  category: string | null;
  dismiss_key: string;
}

export interface LedgerItem { day: string; kind: LedgerKind; amount: number; title: string; category?: string; memo?: string }

export type LineStatus = "new" | "similar" | "dup" | "invalid" | "old";

export interface LedgerLine {
  day: string;
  kind: LedgerKind;
  amount: number;
  title: string;
  category: string;
  memo: string;
  status: LineStatus;
  why: string | null;
  unknown_category: string | null;
  id: number | null;
  fixed: string | null;
  etc_hint: boolean;
}

export interface EntryPatch { day?: string; title?: string; amount?: number; category?: string; memo?: string }
export interface RecurringIn { kind: LedgerKind; title: string; amount: number; varies?: boolean; day_of_month: number; category?: string; from_month?: string }
export interface RecurringPatch { title?: string; amount?: number; varies?: boolean; day_of_month?: number; category?: string }

export type LedgerSource = "chat" | "capture" | "hand";

export const ledgerApi = {
  month: (month: string) => invoke<LedgerMonth>("ledger_month", { month }),
  year: (year: number) => invoke<LedgerYear>("ledger_year", { year }),
  check: (items: LedgerItem[], oldOk = false) => invoke<LedgerLine[]>("ledger_check", { items, oldOk }),
  add: (items: LedgerItem[], source: LedgerSource, oldOk = false) => invoke<LedgerLine[]>("ledger_add", { items, source, oldOk }),
  get: (ids: number[]) => invoke<LedgerEntry[]>("ledger_get", { ids }),
  edit: (id: number, patch: EntryPatch) => invoke<LedgerEntry>("ledger_edit", { id, patch }),
  remove: (ids: number[]) => invoke<number>("ledger_delete", { ids }),
  categories: () => invoke<LedgerCategory[]>("ledger_categories"),
  categoryAdd: (kind: LedgerKind, name: string) => invoke<LedgerCategory>("ledger_category_add", { kind, name }),
  categoryRename: (id: string, name: string) => invoke<boolean>("ledger_category_rename", { id, name }),
  categoryDelete: (id: string) => invoke<number>("ledger_category_delete", { id }),
  categoryMerge: (from: string, into: string) => invoke<number>("ledger_category_merge", { from, into }),
  recurring: () => invoke<Recurring[]>("ledger_recurring"),
  recurringAdd: (item: RecurringIn) => invoke<Recurring>("ledger_recurring_add", { item }),
  recurringEdit: (id: string, patch: RecurringPatch) => invoke<boolean>("ledger_recurring_edit", { id, patch }),
  recurringStop: (id: string, stop: boolean) => invoke<boolean>("ledger_recurring_stop", { id, stop }),
  recurringDelete: (id: string) => invoke<number>("ledger_recurring_delete", { id }),
  candidates: () => invoke<Candidate[]>("ledger_candidates"),
  dismiss: (key: string) => invoke<void>("ledger_dismiss", { key }),
  dismissed: () => invoke<string[]>("ledger_dismissed"),
  /** 오늘의 모인 돈. 한 번도 안 적었으면 null */
  assets: () => invoke<Assets | null>("ledger_assets"),
  /** 목돈 잔고·투자 금액을 적는다(day 가 없으면 오늘). 적은 뒤 오늘의 모인 돈 */
  assetSet: (kind: AssetKind, amount: number, day?: string) => invoke<Assets | null>("ledger_asset_set", { kind, amount, ...(day ? { day } : {}) }),
};

/** 원 금액 글(1,234원). 음수는 앞에 − */
export function won(n: number): string {
  return `${n < 0 ? "−" : ""}${Math.abs(n).toLocaleString("ko-KR")}원`;
}
