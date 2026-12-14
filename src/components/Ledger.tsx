import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { settingsApi, SYNC_CHANGED, type SyncChanged } from "../api/tauri";
import { followWindowTheme, syncWindowTheme } from "../lib/window-theme";
import {
  ETC, ledgerApi, won,
  type AssetKind, type Assets, type CatSum, type LedgerCategory, type LedgerEntry, type LedgerKind, type LedgerMonth, type LedgerYear, type MonthSum, type Recurring,
} from "../lib/ledger";
import { IS_PHONE } from "../lib/platform";
import { openPhonePanel } from "../neko/panel";
import { motion } from "motion/react";
import { EASE_FAST } from "./ui";
import { FOLD_MS, Fold, Swap, useLeaving } from "./Fold";
import "./Ledger.css";

/**
 * 가계부(docs/neko-ledger.md §7·§9): 월 · 연 · 관리. 맥은 따로 뜨는 창(panel_open "neko-ledger"), 폰은 네코 장과 같은 한 장
 * (PhonePanel) — 본문(LedgerPage)은 둘이 같다.
 * 숫자는 전부 Rust 명령(lib/ledger.ts 의 ledgerApi)이 낸 값을 그대로 그린다 — 여기서 합계를 다시 세지 않는다
 * (막대 길이·눈금처럼 그리는 데 쓰는 비율만 잰다).
 */
export const LEDGER_WINDOW = "neko-ledger";

/** 가계부를 연다(맥은 창 — 떠 있으면 앞으로, 폰은 한 장). 여는 길: 메뉴의 '가계부' 줄, 명령 팔레트, 가계부 도구 단계 칸 */
export function openLedger(): void {
  if (IS_PHONE) openPhonePanel(LEDGER_WINDOW);
  else void invoke("panel_open", { kind: LEDGER_WINDOW }).catch(() => {});
}

type Tab = "month" | "year" | "manage";
const TABS: [Tab, string][] = [["month", "월"], ["year", "연"], ["manage", "관리"]];
interface Data { month: LedgerMonth; year: LedgerYear; cats: LedgerCategory[]; recs: Recurring[]; assets: Assets | null }

const pad = (n: number) => String(n).padStart(2, "0");
const monthOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
const dayOf = (d: Date) => `${monthOf(d)}-${pad(d.getDate())}`;
const shiftMonth = (ym: string, by: number) => monthOf(new Date(Number(ym.slice(0, 4)), Number(ym.slice(5)) - 1 + by, 1));
/** 원을 뗀 금액 글(1,234 · −1,234) */
const num = (n: number) => won(n).slice(0, -1);
const errText = (e: unknown) => String(e).replace(/^Error:\s*/, "");
/** 칸에 적은 금액 글 → 원 정수. 숫자가 아니면 null */
function parseAmount(s: string): number | null {
  const n = Number(s.replace(/[,\s원]/g, "").replace("−", "-"));
  return s.trim() && Number.isInteger(n) ? n : null;
}
/** "12월 5일 토" */
function dayLabel(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  return `${m}월 ${d}일 ${"일월화수목금토"[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}`;
}
/** 막대 눈금에만 쓰는 줄인 글(50만 · 1.5억) */
const short = (n: number) => (n >= 1e8 ? `${+(n / 1e8).toFixed(1)}억` : n >= 1e4 ? `${+(n / 1e4).toFixed(1)}만` : String(n));
/** 눈금 한 칸: 서너 칸이 되게 1·2·5 꼴로 */
function niceStep(max: number): number {
  const raw = Math.max(max, 1) / 4, pow = 10 ** Math.floor(Math.log10(raw));
  return ([1, 2, 5, 10].find((k) => k * pow >= raw) ?? 10) * pow;
}

function Big({ label, n }: { label: string; n: number }) {
  return (
    <div className="ledger__top">
      <span className="ledger__label">{label}</span>
      <strong className="ledger__big">{num(n)}<small>원</small></strong>
    </div>
  );
}

/** 분류: 한 가지 색 가로 막대(받은 순서 = 큰 순서) */
function Cats({ title, items }: { title: string; items: CatSum[] }) {
  if (!items.length) return null;
  const max = Math.max(1, ...items.map((c) => c.amount));
  return (
    <section>
      <h3 className="ledger__label">{title}</h3>
      <ul className="ledger__cats">
        {items.map((c) => (
          <li key={c.id ?? ""}>
            <span className="ledger__cat-name">{c.name}</span>
            <span className="ledger__cat-bar"><i style={{ width: `${(Math.max(0, c.amount) / max) * 100}%` }} /></span>
            <span className="ledger__num">{num(c.amount)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** 지우기는 두 번 눌러야 한다. note 는 지우면 생기는 일(건수) */
function Drop({ note, onYes }: { note?: string; onYes: () => void }) {
  const [ask, setAsk] = useState(false);
  if (!ask) return <button type="button" className="ledger__btn" onClick={() => setAsk(true)}>지우기</button>;
  return (
    <>
      {note && <span className="ledger__note ledger__ask">{note}</span>}
      <button type="button" className="ledger__btn ledger__btn--danger ledger__ask" onClick={onYes}>정말 지우기</button>
    </>
  );
}

/** 줄 안에서 고치는 틀: Esc 로 닫고, 명령이 낸 오류 글을 그대로 보인다 */
/** 닫히는 줄(leaving)은 다시 줄 높이로 접히며 옅어진 뒤 줄로 돌아간다(useLeaving 이 EDIT_OUT_MS 동안 붙든다) */
const EDIT_OUT_MS = 200;
function EditForm({ onSave, onClose, children, actions, leaving }: { onSave: () => Promise<unknown> | string; onClose: () => void; children: ReactNode; actions: (run: (p: Promise<unknown>) => void) => ReactNode; leaving?: boolean }) {
  const [err, setErr] = useState("");
  const run = (p: Promise<unknown>) => void p.then(onClose, (e) => setErr(errText(e)));
  const submit = (ev: FormEvent) => {
    ev.preventDefault();
    const r = onSave();
    if (typeof r === "string") setErr(r);
    else run(r);
  };
  const onKey = (k: KeyboardEvent) => { if (k.key === "Escape") { k.preventDefault(); onClose(); } };
  return (
    <form className={`ledger__edit${leaving ? " ledger__edit--out" : ""}`} onSubmit={submit} onKeyDown={onKey}>
      <div className="ledger__fields">{children}</div>
      <div className="ledger__actions">
        {actions(run)}
        <button type="button" className="ledger__btn" onClick={onClose}>취소</button>
        <button type="submit" className="ledger__btn ledger__btn--main">저장</button>
      </div>
      {err && <p className="ledger__err" role="alert">{err}</p>}
    </form>
  );
}

function EntryEdit({ e, cats, onClose, leaving }: { e: LedgerEntry & { id: number }; cats: LedgerCategory[]; onClose: () => void; leaving?: boolean }) {
  const [title, setTitle] = useState(e.title);
  const [amount, setAmount] = useState(String(e.amount));
  const [category, setCategory] = useState(e.category);
  const save = () => {
    const n = parseAmount(amount);
    return n === null ? "금액은 숫자로 적어" : ledgerApi.edit(e.id, { title, amount: n, category });
  };
  return (
    <EditForm leaving={leaving} onSave={save} onClose={onClose} actions={(run) => <Drop onYes={() => run(ledgerApi.remove([e.id]))} />}>
      <input className="ledger__input ledger__input--grow" aria-label="내용" value={title} onChange={(v) => setTitle(v.target.value)} autoFocus />
      <select className="ledger__input" aria-label="분류" value={category} onChange={(v) => setCategory(v.target.value)}>
        {[...cats.filter((c) => c.kind === e.kind).map((c) => c.name), ETC].map((n) => <option key={n}>{n}</option>)}
      </select>
      <input className="ledger__input ledger__input--num" aria-label="금액" inputMode="numeric" value={amount} onChange={(v) => setAmount(v.target.value)} />
    </EditForm>
  );
}

function MonthView({ m, cats, isNow, reload, toFixed }: { m: LedgerMonth; cats: LedgerCategory[]; isNow: boolean; reload: () => void; toFixed: () => void }) {
  const [editId, setEditId] = useState<number | null>(null);
  // 고정(recurring_id 가 있는 것)은 날짜별 내역에서 뺀다(§11 의 1) — 맨 위 숫자·분류·날짜 합계가 다 변동지출로 맞는다
  const rows = m.entries.filter((e) => !e.recurring_id && e.id !== null);
  const days = [...new Set(rows.map((e) => e.day))];
  // 날짜 줄 합계는 그날 변동지출(by_day) — 수입만 있는 날은 합계가 없다
  const dayTotal = new Map(m.by_day.map((d) => [d.day, d.amount]));
  const close = () => { setEditId(null); reload(); };
  const [shownEdit, closing] = useLeaving(editId, EDIT_OUT_MS);
  return (
    <>
      <Big label={`${isNow ? "이번 달 " : ""}쓴 돈 · 변동지출`} n={m.variable} />
      {m.budget !== null && m.left !== null ? (
        <div className="ledger__budget">
          <span className="ledger__bar"><i style={{ width: `${Math.min(1, Math.max(0, m.variable / m.budget)) * 100}%` }} /></span>
          <span>예산 {won(m.budget)}</span>
          <span className={m.left < 0 ? "ledger__over" : undefined}>{won(Math.abs(m.left))} {m.left < 0 ? "넘음" : "남음"}</span>
        </div>
      ) : (
        <p className="ledger__sub">{isNow ? "지난달 같은 날까지" : "그 앞 달"} {won(m.last_month)}</p>
      )}
      <div className="ledger__cells">
        <div className="ledger__cell"><span>수입</span><b>{num(m.income)}</b></div>
        <button type="button" className="ledger__cell" onClick={toFixed}>
          <span>고정지출</span><b>{num(m.fixed)}</b>
          {m.fixed_all !== m.fixed && <span>이달 모두 {num(m.fixed_all)}</span>}
        </button>
        <div className="ledger__cell"><span>모은 돈(적은 것)</span><b>{num(m.saved)}</b></div>
      </div>
      <Cats title="분류" items={m.by_category} />
      <section>
        <h3 className="ledger__label">내역</h3>
        {!rows.length && <p className="ledger__sub">적은 것이 없어</p>}
        {days.map((day) => (
          <div key={day} className="ledger__day">
            <div className="ledger__day-head"><span>{dayLabel(day)}</span>{dayTotal.has(day) && <span>{num(dayTotal.get(day)!)}</span>}</div>
            {rows.filter((e) => e.day === day).map((e) => e.id === shownEdit ? (
              <EntryEdit key={e.id} e={e as LedgerEntry & { id: number }} cats={cats} onClose={close} leaving={closing} />
            ) : (
              <button key={e.id} type="button" className="ledger__row" onClick={() => setEditId(e.id)}>
                <span className="ledger__row-title">{e.title}</span>
                <span className="ledger__row-cat">{e.category}</span>
                <span className={`ledger__num${e.kind === "income" ? " ledger__num--in" : ""}`}>{e.kind === "income" ? "+" : ""}{num(e.amount)}</span>
              </button>
            ))}
          </div>
        ))}
      </section>
    </>
  );
}

/** 월별 막대: 고정(아래)·변동(위)을 쌓는다. 막대를 누르면 그 달로 */
function YearBars({ months, upto, onPick }: { months: MonthSum[]; upto: number; onPick: (month: string) => void }) {
  const tops = months.map((s) => Math.max(0, s.variable) + Math.max(0, s.fixed));
  const step = niceStep(Math.max(...tops));
  const ceil = Math.max(1, Math.ceil(Math.max(...tops) / step)) * step;
  const ticks = Array.from({ length: ceil / step + 1 }, (_, i) => i * step);
  const pct = (n: number) => `${(Math.max(0, n) / ceil) * 100}%`;
  return (
    <div className="ledger__chart">
      <div className="ledger__plot">
        {ticks.map((t) => <span key={t} className="ledger__tick" style={{ bottom: pct(t) }}><em>{short(t)}</em></span>)}
        <div className="ledger__bars">
          {months.map((s, i) => (
            <button
              key={s.month} type="button" className="ledger__col" disabled={i >= upto} onClick={() => onPick(s.month)}
              aria-label={`${i + 1}월 변동 ${won(s.variable)} 고정 ${won(s.fixed)}`} title={`${i + 1}월 · 변동 ${won(s.variable)} · 고정 ${won(s.fixed)}`}
            >
              <i className="ledger__seg" style={{ height: pct(s.variable) }} />
              <i className="ledger__seg ledger__seg--fixed" style={{ height: pct(s.fixed) }} />
            </button>
          ))}
        </div>
      </div>
      <div className="ledger__months">{months.map((s, i) => <span key={s.month} className={i + 1 === upto ? "is-now" : undefined}>{i + 1}{i + 1 === upto ? "월" : ""}</span>)}</div>
    </div>
  );
}

/** 달마다의 값(1월부터, 값이 없는 달은 null)을 선으로 — 처음 값이 있는 달부터 마지막 값이 있는 달까지(올해 모은 돈의 쌓인 값·모인 돈) */
function MonthLine({ vals }: { vals: (number | null)[] }) {
  const pts = vals.flatMap((v, i) => (v === null ? [] : [[i, v] as const]));
  if (!pts.length) return null;
  const nums = pts.map((p) => p[1]);
  const lo = Math.min(0, ...nums), hi = Math.max(0, ...nums), span = hi - lo || 1;
  const first = pts[0][0], end = pts[pts.length - 1][0];
  const x = (i: number) => (end > first ? ((i - first) / (end - first)) * 100 : 100);
  const y = (v: number) => ((hi - v) / span) * 100;
  const line = pts.map(([i, v]) => `${x(i)},${y(v)}`).join(" ");
  return (
    <div className="ledger__line">
      <div className="ledger__line-plot">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <polygon points={`${x(first)},${y(0)} ${line} ${x(end)},${y(0)}`} />
          <polyline points={line} />
        </svg>
        <i className="ledger__dot" style={{ top: `${y(nums[nums.length - 1])}%` }} />
      </div>
      <div className="ledger__line-ends"><span>{first + 1}월</span>{end > first && <span>{end + 1}월</span>}</div>
    </div>
  );
}

function YearView({ y, upto, isNow, onPick }: { y: LedgerYear; upto: number; isNow: boolean; onPick: (month: string) => void }) {
  return (
    <>
      <Big label={`${isNow ? "올해" : `${y.year}년`} 쓴 돈`} n={y.spent} />
      <p className="ledger__sub ledger__sub--pair"><span>수입 {won(y.income)}</span><span>한 달 평균 지출 {won(y.avg_spent)}</span></p>
      <section>
        <h3 className="ledger__label ledger__label--legend">월별 지출<span><i className="ledger__key" />변동<i className="ledger__key ledger__key--fixed" />고정</span></h3>
        <YearBars months={y.months} upto={upto} onPick={onPick} />
      </section>
      <Cats title="분류 · 변동지출" items={y.by_category} />
      {y.assets ? (
        // 모인 돈(§13): 목돈 + 투자. 적은 수입 − 지출은 작게 남긴다
        <section>
          <h3 className="ledger__label ledger__label--total">모인 돈<strong>{won(y.assets.total)}</strong></h3>
          <MonthLine vals={y.asset_months.slice(0, upto)} />
          <ul className="ledger__assets">
            <li><span>투자</span><span className="ledger__num">{y.assets.invest === null ? "—" : won(y.assets.invest)}</span></li>
            <li><span>목돈</span><span className="ledger__num">{y.assets.cash === null ? "—" : won(y.assets.cash)}</span></li>
          </ul>
          <p className="ledger__sub">{isNow ? "올해" : `${y.year}년`} 모은 돈(적은 것) {won(y.saved)}</p>
        </section>
      ) : (
        <section>
          <h3 className="ledger__label ledger__label--total">{isNow ? "올해" : `${y.year}년`} 모은 돈(적은 것)<strong>{won(y.saved)}</strong></h3>
          <MonthLine vals={y.months.slice(0, upto).map((s) => s.saved_total)} />
        </section>
      )}
    </>
  );
}

/** 예산: 변동지출 한 달 숫자 하나(설정 키 ledger_budget, §11 의 5). 비우면 예산 없음 */
function Budget({ value, reload }: { value: number | null; reload: () => void }) {
  const shown = value ? value.toLocaleString("ko-KR") : "";
  const [v, setV] = useState(shown);
  const [err, setErr] = useState("");
  useEffect(() => setV(shown), [shown]);
  const save = () => {
    const n = parseAmount(v);
    if (v.trim() && (n === null || n < 0)) return setErr("예산은 숫자로 적어");
    setErr("");
    if ((n ?? 0) === (value ?? 0)) return setV(shown);
    void settingsApi.set("ledger_budget", n ? String(n) : "").then(reload, (e) => setErr(errText(e)));
  };
  return (
    <section>
      <h3 className="ledger__label">예산</h3>
      <form className="ledger__item" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <label htmlFor="ledger-budget">변동지출 한 달</label>
        <input id="ledger-budget" className="ledger__input ledger__input--num" inputMode="numeric" placeholder="없음" value={v} onChange={(e) => setV(e.target.value)} onBlur={save} />
      </form>
      {err && <p className="ledger__err" role="alert">{err}</p>}
    </section>
  );
}

/**
 * 자산 한 칸(§13): 목돈은 그날의 잔고(그 뒤 적힌 수입·지출로 바뀐다), 투자는 그날의 금액(가끔 새로 적는다). 날짜는 기본 오늘.
 * 마지막으로 적은 날과 지금 값을 아래에 보인다
 */
function AssetForm({ kind, label, value, day, reload }: { kind: AssetKind; label: string; value: number | null; day: string | null; reload: () => void }) {
  const today = dayOf(new Date());
  const [amount, setAmount] = useState("");
  const [on, setOn] = useState(today);
  const [err, setErr] = useState("");
  const save = (ev: FormEvent) => {
    ev.preventDefault();
    const n = parseAmount(amount);
    if (n === null || n < 0) return setErr("금액은 숫자로 적어");
    setErr("");
    void ledgerApi.assetSet(kind, n, on).then(() => { setAmount(""); reload(); }, (e) => setErr(errText(e)));
  };
  return (
    <form className="ledger__asset" onSubmit={save}>
      <div className="ledger__fields">
        <span className="ledger__asset-name">{label}</span>
        <input className="ledger__input ledger__input--num" aria-label={`${label} 금액`} inputMode="numeric" value={amount} onChange={(v) => setAmount(v.target.value)} />
        <input className="ledger__input" type="date" aria-label={`${label} 날짜`} max={today} value={on} onChange={(v) => setOn(v.target.value || today)} />
        <button type="submit" className="ledger__btn ledger__btn--main">적기</button>
      </div>
      {day && value !== null && <p className="ledger__sub">{dayLabel(day)} {kind === "cash" ? "기준 · 지금" : "적음 ·"} {won(value)}</p>}
      {err && <p className="ledger__err" role="alert">{err}</p>}
    </form>
  );
}

function RecEdit({ r, onClose, leaving }: { r: Recurring; onClose: () => void; leaving?: boolean }) {
  const [title, setTitle] = useState(r.title);
  const [day, setDay] = useState(String(r.day_of_month));
  const [amount, setAmount] = useState(String(r.amount));
  const save = () => {
    const n = parseAmount(amount), d = Number(day);
    if (n === null) return "금액은 숫자로 적어";
    if (!Number.isInteger(d) || d < 1 || d > 31) return "날은 1~31";
    return ledgerApi.recurringEdit(r.id, { title, amount: n, day_of_month: d });
  };
  const note = r.count ? `내역 ${r.count}건${r.kind === "expense" ? "이 변동지출로 돌아가" : "은 그대로 남아"}` : undefined;
  return (
    <EditForm
      leaving={leaving}
      onSave={save} onClose={onClose}
      actions={(run) => (
        <>
          <Drop note={note} onYes={() => run(ledgerApi.recurringDelete(r.id))} />
          <button type="button" className="ledger__btn" onClick={() => run(ledgerApi.recurringStop(r.id, !r.stopped_month))}>{r.stopped_month ? "다시 잇기" : "끊기"}</button>
        </>
      )}
    >
      <input className="ledger__input ledger__input--grow" aria-label="이름" value={title} onChange={(v) => setTitle(v.target.value)} autoFocus />
      <label className="ledger__inline">매달<input className="ledger__input ledger__input--day" aria-label="매달 며칠" inputMode="numeric" value={day} onChange={(v) => setDay(v.target.value)} />일</label>
      <input className="ledger__input ledger__input--num" aria-label="금액" inputMode="numeric" value={amount} onChange={(v) => setAmount(v.target.value)} />
    </EditForm>
  );
}

function RecList({ title, items, editId, setEditId, onClose }: { title: string; items: Recurring[]; editId: string | null; setEditId: (id: string) => void; onClose: () => void }) {
  const [shownEdit, closing] = useLeaving(editId, EDIT_OUT_MS);
  if (!items.length) return null;
  return (
    <section id={`ledger-${items[0].kind}`}>
      <h3 className="ledger__label">{title}</h3>
      {items.map((r) => r.id === shownEdit ? <RecEdit key={r.id} r={r} onClose={onClose} leaving={closing} /> : (
        <button key={r.id} type="button" className={`ledger__row${r.stopped_month ? " is-stopped" : ""}`} onClick={() => setEditId(r.id)}>
          <span className="ledger__row-title">{r.title}</span>
          <span className="ledger__row-cat ledger__row-cat--keep">{r.stopped_month ? "끊음" : `매달 ${r.day_of_month}일`}</span>
          <span className="ledger__num">{r.varies ? "약 " : ""}{num(r.amount)}</span>
        </button>
      ))}
    </section>
  );
}

/** 분류 알약 한 줄(지출·수입 따로). '그 밖'은 행이 없는 기본값이라 고칠 수 없다 */
function CatPills({ kind, cats, reload }: { kind: LedgerKind; cats: LedgerCategory[]; reload: () => void }) {
  /** 고치는 분류 id, "+" 는 새로 넣기 */
  const [sel, setSel] = useState<string | null>(null);
  const [name, setName] = useState("");
  const open = (id: string, n: string) => { setSel(id); setName(n); };
  const close = () => { setSel(null); reload(); };
  // 닫으면 칸이 다 접힌 뒤에 내용을 뺀다
  const [shown] = useLeaving(sel, FOLD_MS);
  const cur = cats.find((c) => c.id === shown);
  return (
    <>
      <div className="ledger__pills">
        {cats.map((c) => <button key={c.id} type="button" className="ledger__pill" aria-pressed={c.id === sel} onClick={() => open(c.id, c.name)}>{c.name}</button>)}
        <span className="ledger__pill ledger__pill--fixed">{ETC}</span>
        <button type="button" className="ledger__pill" aria-label={`${kind === "expense" ? "지출" : "수입"} 분류 더하기`} aria-pressed={sel === "+"} onClick={() => open("+", "")}><Plus size={12} /></button>
      </div>
      <Fold open={sel !== null && (!!cur || sel === "+")}>
        {(cur || shown === "+") && (
        <EditForm
          key={shown} onClose={close}
          onSave={() => (cur ? ledgerApi.categoryRename(cur.id, name) : ledgerApi.categoryAdd(kind, name))}
          actions={(run) => cur && <Drop note={cur.count ? `내역 ${cur.count}건이 '${ETC}'으로 가` : undefined} onYes={() => run(ledgerApi.categoryDelete(cur.id))} />}
        >
          <input className="ledger__input ledger__input--grow" aria-label="분류 이름" value={name} onChange={(v) => setName(v.target.value)} autoFocus />
        </EditForm>
        )}
      </Fold>
    </>
  );
}

function ManageView({ d, reload }: { d: Data; reload: () => void }) {
  const [editId, setEditId] = useState<string | null>(null);
  const close = () => { setEditId(null); reload(); };
  const of = (kind: LedgerKind) => d.recs.filter((r) => r.kind === kind);
  const income = d.cats.filter((c) => c.kind === "income");
  return (
    <>
      <Budget value={d.month.budget} reload={reload} />
      <section>
        <h3 className="ledger__label">자산</h3>
        <AssetForm kind="cash" label="목돈" value={d.assets?.cash ?? null} day={d.assets?.cash_day ?? null} reload={reload} />
        <AssetForm kind="invest" label="투자" value={d.assets?.invest ?? null} day={d.assets?.invest_day ?? null} reload={reload} />
      </section>
      <RecList title="수입" items={of("income")} editId={editId} setEditId={setEditId} onClose={close} />
      <RecList title="고정지출" items={of("expense")} editId={editId} setEditId={setEditId} onClose={close} />
      <section>
        <h3 className="ledger__label">분류</h3>
        <CatPills kind="expense" cats={d.cats.filter((c) => c.kind === "expense")} reload={reload} />
        {income.length > 0 && (<><h3 className="ledger__label">수입 분류</h3><CatPills kind="income" cats={income} reload={reload} /></>)}
      </section>
    </>
  );
}

/** 맥의 가계부 창: 본문 + 창 테마 따르기·Esc 로 닫기 */
export function LedgerWindow() {
  useEffect(() => {
    syncWindowTheme();
    const unfollow = followWindowTheme();
    const onKey = (e: globalThis.KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented && !e.isComposing) void getCurrentWindow().close(); };
    window.addEventListener("keydown", onKey);
    return () => { unfollow(); window.removeEventListener("keydown", onKey); };
  }, []);
  return <LedgerPage />;
}

/** 가계부 본문(맥 창·폰 장이 같이 쓴다) */
export function LedgerPage() {
  const now = monthOf(new Date());
  const [tab, setTab] = useState<Tab>("month");
  const [ym, setYm] = useState(now);
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const year = Number(ym.slice(0, 4)), nowYear = Number(now.slice(0, 4));

  // 늦게 온 답이 새 답을 덮지 않게 차례를 센다
  const seq = useRef(0);
  const load = useCallback(() => {
    const n = ++seq.current;
    Promise.all([ledgerApi.month(ym), ledgerApi.year(year), ledgerApi.categories(), ledgerApi.recurring(), ledgerApi.assets()]).then(
      ([month, y, cats, recs, assets]) => { if (n === seq.current) { setData({ month, year: y, cats, recs, assets }); setErr(""); } },
      (e) => { if (n === seq.current) setErr(errText(e)); },
    );
  }, [ym, year]);
  useEffect(load, [load]);
  // 열려 있는 동안 다시 읽는다: 이 기기에서 적음(ledger-changed), 다른 기기에서 받음(sync-changed 의 ledger_* · 예산은 setting)
  useEffect(() => {
    const offs = [
      listen("ledger-changed", load),
      // 자산(ledger_asset:)은 맞추는 설정이라 setting 으로 온다
      listen<SyncChanged>(SYNC_CHANGED, ({ payload }) => { if (payload.colls.some((c) => c.startsWith("ledger_") || c === "setting")) load(); }),
    ];
    return () => { for (const off of offs) void off.then((f) => f()).catch(() => {}); };
  }, [load]);

  // 앞날은 적을 수 없어 이번 달·올해가 끝이다
  const byYear = tab === "year";
  const move = (by: number) => { const to = shiftMonth(ym, byYear ? by * 12 : by); setYm(to > now ? now : to); };
  const atEnd = byYear ? year >= nowYear : ym >= now;
  const toFixed = () => { setTab("manage"); requestAnimationFrame(() => document.getElementById("ledger-expense")?.scrollIntoView?.({ block: "start" })); };

  return (
    <main className="ledger">
      <header className="ledger__head">
        {/* 관리에선 달 넘기기를 옅게 숨긴다 — 자리는 그대로 두어 탭 줄이 튀지 않는다 */}
        {(
          <div className={`ledger__nav${tab === "manage" ? " ledger__nav--off" : ""}`} inert={tab === "manage"}>
            <button type="button" aria-label={byYear ? "앞 해" : "앞 달"} onClick={() => move(-1)}><ChevronLeft size={16} /></button>
            <h2>{year}년{byYear ? "" : ` ${Number(ym.slice(5))}월`}</h2>
            <button type="button" aria-label={byYear ? "다음 해" : "다음 달"} disabled={atEnd} onClick={() => move(1)}><ChevronRight size={16} /></button>
          </div>
        )}
        <div className="ledger__tabs" role="tablist">
          {TABS.map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>
              {tab === id && <motion.span layoutId="ledger-tab" className="ledger__tab-pill" transition={EASE_FAST} />}
              <span>{label}</span>
            </button>
          ))}
        </div>
      </header>
      {err && <p className="ledger__err" role="alert">{err}</p>}
      <Swap id={tab} className="ledger__swap">
      {data && tab === "month" && <MonthView m={data.month} cats={data.cats} isNow={data.month.month === now} reload={load} toFixed={toFixed} />}
      {data && tab === "year" && (
        <YearView y={data.year} isNow={data.year.year === nowYear} upto={data.year.year < nowYear ? 12 : Number(now.slice(5))} onPick={(month) => { setYm(month); setTab("month"); }} />
      )}
      {data && tab === "manage" && <ManageView d={data} reload={load} />}
      </Swap>
    </main>
  );
}
