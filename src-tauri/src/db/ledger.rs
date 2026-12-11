//! 가계부(docs/neko-ledger.md). 표 넷(내역·분류·고정 항목·거절한 제안)과 숫자 계산이 전부 여기 있다 —
//! 창과 네코 도구가 같은 값을 쓰고, 모델은 합계를 세지 않는다. 순수 함수(`&Connection`)라 인메모리 DB 로 시험한다.
//!
//! - 금액은 원 단위 정수. 지출의 음수 = 환불·취소. 한 건의 절댓값은 1억까지.
//! - 날짜는 'YYYY-MM-DD'(적은 기기의 그날, 시간대 변환 없음). 오늘은 부르는 쪽이 준다(명령은 SQLite 의 localtime).
//! - 분류·고정 항목의 id 는 글자(기기마다 같은 값 — 내역이 그 id 를 가리키고 동기화로 오간다). '그 밖'은 행이 없다(category_id NULL).
//! - 고정 항목의 '예정'은 행으로 적지 않는다. 그달 몫의 실제 내역(recurring_id + for_month)이 없으면 계산할 때 예정 한 건으로 끼운다 —
//!   두 기기가 같은 예정을 두 번 적을 일이 없고, 끊으면 그 달부터 저절로 사라진다(§6.3).

use crate::error::AppResult;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/// 분류 없음의 이름(행이 없다)
pub const ETC: &str = "그 밖";
/// 한 건의 절댓값 상한(잘못 읽은 자릿수 막기)
pub const MAX_AMOUNT: i64 = 100_000_000;
/// 예산(변동지출 한 달) 설정 키 — 맞추는 설정
pub const BUDGET_KEY: &str = "ledger_budget";
const KINDS: [&str; 2] = ["expense", "income"];
const SOURCES: [&str; 3] = ["chat", "capture", "hand"];

// ── 날짜 ─────────────────────────────────────────────────────────────────────

type Ymd = (i32, u32, u32);

fn month_len(y: i32, m: u32) -> u32 {
    match m {
        2 if (y % 4 == 0 && y % 100 != 0) || y % 400 == 0 => 29,
        2 => 28,
        4 | 6 | 9 | 11 => 30,
        _ => 31,
    }
}

/// 'YYYY-MM-DD' → 실제 있는 날만
fn ymd(s: &str) -> Option<Ymd> {
    let b = s.as_bytes();
    if b.len() != 10 || b[4] != b'-' || b[7] != b'-' {
        return None;
    }
    let (y, m, d) = (s[0..4].parse().ok()?, s[5..7].parse().ok()?, s[8..10].parse().ok()?);
    (1..=12).contains(&m).then_some(())?;
    (d >= 1 && d <= month_len(y, m)).then_some((y, m, d))
}

/// 'YYYY-MM'
fn ym(s: &str) -> Option<(i32, u32)> {
    let b = s.as_bytes();
    if b.len() != 7 || b[4] != b'-' {
        return None;
    }
    let (y, m) = (s[0..4].parse().ok()?, s[5..7].parse().ok()?);
    (1..=12).contains(&m).then_some((y, m))
}

fn ym_str(y: i32, m: u32) -> String {
    format!("{y:04}-{m:02}")
}

fn day_str((y, m, d): Ymd) -> String {
    format!("{y:04}-{m:02}-{d:02}")
}

/// k 달 뒤(음수면 앞)
fn shift(y: i32, m: u32, k: i32) -> (i32, u32) {
    let n = y * 12 + m as i32 - 1 + k;
    (n.div_euclid(12), n.rem_euclid(12) as u32 + 1)
}

/// 1970-01-01 부터 날 수(days_from_civil)
fn days((y, m, d): Ymd) -> i64 {
    let y = (if m <= 2 { y - 1 } else { y }) as i64;
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let mp = (m as i64 + 9) % 12;
    let doy = (153 * mp + 2) / 5 + d as i64 - 1;
    era * 146_097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719_468
}

/// 고정 항목이 그 달에 나가는 날(그 달에 없으면 말일)
fn due((y, m): (i32, u32), dom: u32) -> Ymd {
    (y, m, dom.min(month_len(y, m)))
}

// ── 이름 꼴 ──────────────────────────────────────────────────────────────────

/// 한 줄로(줄바꿈·제어 문자 없이) 자른다
fn clean(s: &str, max: usize) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ").chars().filter(|c| !c.is_control()).take(max).collect()
}

/// 이름을 견주는 꼴(§6.1): 법인 표기·끝의 숫자 꼬리(결제 번호·날짜)를 빼고 글자·숫자만 소문자로.
/// 꼬리는 띄어 쓴 조각만 뺀다 — 'GS25' 같은 이름의 숫자는 남는다
pub fn match_key(title: &str) -> String {
    let t = title.replace("주식회사", " ").replace("(주)", " ").replace('㈜', " ");
    let mut parts: Vec<&str> = t.split_whitespace().collect();
    while parts.len() > 1 && parts.last().is_some_and(|p| !p.chars().any(char::is_alphabetic)) {
        parts.pop();
    }
    parts.concat().chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).collect()
}

/// 고정 항목의 금액 허용 범위: 기준의 ±15% 또는 ±5,000원(큰 쪽)
fn near(amount: i64, base: i64) -> bool {
    (amount - base).abs() <= (base.abs() * 15 / 100).max(5_000)
}

fn new_id(conn: &Connection) -> AppResult<String> {
    Ok(conn.query_row("SELECT lower(hex(randomblob(8)))", [], |r| r.get(0))?)
}

/// 이 기기의 오늘(명령이 쓴다)
pub fn today(conn: &Connection) -> AppResult<String> {
    Ok(conn.query_row("SELECT date('now', 'localtime')", [], |r| r.get(0))?)
}

fn kind_ok(kind: &str) -> AppResult<()> {
    if KINDS.contains(&kind) { Ok(()) } else { Err("종류는 expense 나 income 이야".into()) }
}

/// 금액 꼴: 0 아님, 상한 안, 수입은 양수
fn amount_ok(kind: &str, amount: i64) -> Option<&'static str> {
    if amount == 0 || amount.abs() > MAX_AMOUNT {
        Some("금액")
    } else if kind == "income" && amount < 0 {
        Some("수입은 양수")
    } else {
        None
    }
}

// ── 분류 ─────────────────────────────────────────────────────────────────────

#[derive(Serialize, Debug, Clone)]
pub struct Category {
    pub id: String,
    pub kind: String,
    pub name: String,
    /// 이 분류의 내역 수(지울 때 '그 밖'으로 갈 건수)
    pub count: i64,
}

/// 분류 전부(종류·이름 순). '그 밖'은 없다(행이 없는 기본값)
pub fn categories(conn: &Connection) -> AppResult<Vec<Category>> {
    let mut st = conn.prepare(
        "SELECT c.id, c.kind, c.name, (SELECT count(*) FROM ledger_entries e WHERE e.category_id = c.id)
         FROM ledger_categories c ORDER BY c.kind, c.name",
    )?;
    let rows = st.query_map([], |r| Ok(Category { id: r.get(0)?, kind: r.get(1)?, name: r.get(2)?, count: r.get(3)? }))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// 이름으로 분류 id 를 찾는다. 비었거나 '그 밖'이면 Ok(None), 없는 이름이면 Err(이름)
fn find_category(conn: &Connection, kind: &str, name: Option<&str>) -> AppResult<Result<Option<String>, String>> {
    let name = clean(name.unwrap_or(""), 20);
    if name.is_empty() || name == ETC {
        return Ok(Ok(None));
    }
    let id: Option<String> = conn
        .query_row("SELECT id FROM ledger_categories WHERE kind = ?1 AND name = ?2 ORDER BY id LIMIT 1", params![kind, name], |r| r.get(0))
        .optional()?;
    Ok(id.map(Some).ok_or(name))
}

fn category_name_ok(conn: &Connection, kind: &str, name: &str, except: Option<&str>) -> AppResult<String> {
    let name = clean(name, 20);
    if name.is_empty() || name == ETC {
        return Err(format!("'{ETC}'·빈 이름은 분류로 만들 수 없어").into());
    }
    let taken: bool = conn.query_row(
        "SELECT EXISTS (SELECT 1 FROM ledger_categories WHERE kind = ?1 AND name = ?2 AND id IS NOT ?3)",
        params![kind, name, except],
        |r| r.get(0),
    )?;
    if taken {
        return Err("같은 이름의 분류가 있어".into());
    }
    Ok(name)
}

/// 분류를 만든다. 같은 이름을 거절한 기록은 지운다(사용자가 직접 만들었다)
pub fn category_add(conn: &Connection, kind: &str, name: &str) -> AppResult<Category> {
    kind_ok(kind)?;
    let name = category_name_ok(conn, kind, name, None)?;
    let id = new_id(conn)?;
    conn.execute("INSERT INTO ledger_categories (id, kind, name) VALUES (?1, ?2, ?3)", params![id, kind, name])?;
    undismiss(conn, &format!("category:add:{name}"))?;
    Ok(Category { id, kind: kind.to_owned(), name, count: 0 })
}

/// 이름 바꾸기(내역은 id 로 묶여 그대로). 없으면 false
pub fn category_rename(conn: &Connection, id: &str, name: &str) -> AppResult<bool> {
    let Some(kind) = conn.query_row("SELECT kind FROM ledger_categories WHERE id = ?1", [id], |r| r.get::<_, String>(0)).optional()? else {
        return Ok(false);
    };
    let name = category_name_ok(conn, &kind, name, Some(id))?;
    Ok(conn.execute("UPDATE ledger_categories SET name = ?2 WHERE id = ?1", params![id, name])? > 0)
}

/// 지운다. 그 분류의 내역·고정 항목은 '그 밖'으로. '그 밖'으로 간 내역 수
pub fn category_delete(conn: &Connection, id: &str) -> AppResult<usize> {
    let tx = conn.unchecked_transaction()?;
    let n = tx.execute("UPDATE ledger_entries SET category_id = NULL WHERE category_id = ?1", [id])?;
    tx.execute("UPDATE ledger_recurring SET category_id = NULL WHERE category_id = ?1", [id])?;
    tx.execute("DELETE FROM ledger_categories WHERE id = ?1", [id])?;
    tx.commit()?;
    Ok(n)
}

/// from 을 into 로 합친다(같은 종류만). 옮긴 내역 수
pub fn category_merge(conn: &Connection, from: &str, into: &str) -> AppResult<usize> {
    let kind = |id: &str| conn.query_row("SELECT kind FROM ledger_categories WHERE id = ?1", [id], |r| r.get::<_, String>(0)).optional();
    match (kind(from)?, kind(into)?) {
        (Some(a), Some(b)) if a == b && from != into => {}
        _ => return Err("합칠 분류가 없거나 종류가 달라".into()),
    }
    let tx = conn.unchecked_transaction()?;
    let n = tx.execute("UPDATE ledger_entries SET category_id = ?2 WHERE category_id = ?1", params![from, into])?;
    tx.execute("UPDATE ledger_recurring SET category_id = ?2 WHERE category_id = ?1", params![from, into])?;
    tx.execute("DELETE FROM ledger_categories WHERE id = ?1", [from])?;
    tx.commit()?;
    Ok(n)
}

// ── 거절한 제안 ──────────────────────────────────────────────────────────────

/// 'category:add:<이름>', 'recurring:<이름>' 같은 키를 남긴다(다시 묻지 않게). recurring 은 이름을 견주는 꼴로 바꿔 적는다
/// (후보의 dismiss_key 는 이미 그 꼴이라 그대로다)
pub fn dismiss(conn: &Connection, key: &str) -> AppResult<()> {
    let key = match key.strip_prefix("recurring:") {
        Some(title) => format!("recurring:{}", match_key(title)),
        None => clean(key, 120),
    };
    conn.execute("INSERT INTO ledger_dismissed (key, at) VALUES (?1, datetime('now')) ON CONFLICT (key) DO NOTHING", [key])?;
    Ok(())
}

pub fn undismiss(conn: &Connection, key: &str) -> AppResult<()> {
    conn.execute("DELETE FROM ledger_dismissed WHERE key = ?1", [key])?;
    Ok(())
}

pub fn dismissed(conn: &Connection) -> AppResult<Vec<String>> {
    let mut st = conn.prepare("SELECT key FROM ledger_dismissed ORDER BY key")?;
    let rows = st.query_map([], |r| r.get(0))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

// ── 내역 ─────────────────────────────────────────────────────────────────────

/// 적을 한 건(도구·창이 보낸다). category 는 이름(없거나 모르는 이름이면 '그 밖')
#[derive(Deserialize, Debug, Clone)]
pub struct Item {
    pub day: String,
    pub kind: String,
    pub amount: i64,
    pub title: String,
    #[serde(default)]
    pub category: Option<String>,
    #[serde(default)]
    pub memo: Option<String>,
}

#[derive(Serialize, Debug, Clone, Copy, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum Status {
    /// 적는다(적었다)
    New,
    /// 같은 날·금액인데 이름이 다른 것이 있다 — 그래도 적는다
    Similar,
    /// 같은 날·금액·이름 꼴이 이미 있다 — 안 적는다
    Dup,
    /// 꼴이 틀렸다(why) — 안 적는다
    Invalid,
    /// 400일보다 오래됐다 — 사용자에게 되묻고 old_ok 로 다시
    Old,
}

/// 한 건을 검사한(적은) 결과. 날짜는 고친 뒤 값(연도 없는 캡쳐를 올해로 읽어 앞날이 된 것은 작년으로)
#[derive(Serialize, Debug, Clone)]
pub struct Line {
    pub day: String,
    pub kind: String,
    pub amount: i64,
    pub title: String,
    /// 들어갈 분류 이름('그 밖' 포함)
    pub category: String,
    pub memo: String,
    pub status: Status,
    /// Invalid 의 까닭
    pub why: Option<String>,
    /// 없는 분류라 '그 밖'에 넣은 이름
    pub unknown_category: Option<String>,
    /// 적은 내역 id(ledger_add)
    pub id: Option<i64>,
    /// 고정 항목의 예정을 이 내역으로 바꿔치기했다 — 그 고정 항목 이름
    pub fixed: Option<String>,
    /// '그 밖'에 같은 이름 꼴이 3건 이상 — 분류를 제안할 만하다(§5.1)
    pub etc_hint: bool,
    #[serde(skip)]
    category_id: Option<String>,
}

/// 앞날이면 작년으로(올해로 적힌 것만), 그래도 앞날이면 틀림
fn fix_day(s: &str, today: Ymd) -> Result<Ymd, &'static str> {
    let (y, m, d) = ymd(s).ok_or("날짜")?;
    if days((y, m, d)) <= days(today) {
        return Ok((y, m, d));
    }
    let back = (y - 1, m, d.min(month_len(y - 1, m)));
    if y == today.0 && days(back) <= days(today) { Ok(back) } else { Err("앞날") }
}

/// 적기 전에 본다(확인 창의 표). 쓰지 않는다
pub fn check(conn: &Connection, items: &[Item], today: &str, old_ok: bool) -> AppResult<Vec<Line>> {
    let t = ymd(today).ok_or("오늘 날짜가 이상해")?;
    let mut out: Vec<Line> = Vec::with_capacity(items.len());
    for it in items {
        let title = clean(&it.title, 60);
        let mut l = Line {
            day: clean(&it.day, 10), kind: it.kind.clone(), amount: it.amount, title: title.clone(), category: ETC.into(),
            memo: clean(it.memo.as_deref().unwrap_or(""), 300), status: Status::New, why: None, unknown_category: None,
            id: None, fixed: None, etc_hint: false, category_id: None,
        };
        let bad = if !KINDS.contains(&it.kind.as_str()) {
            Some("종류")
        } else if title.is_empty() {
            Some("내용")
        } else {
            amount_ok(&it.kind, it.amount)
        };
        let day = match bad {
            Some(why) => Err(why),
            None => fix_day(&it.day, t),
        };
        let day = match day {
            Ok(d) => d,
            Err(why) => {
                l.status = Status::Invalid;
                l.why = Some(why.into());
                out.push(l);
                continue;
            }
        };
        l.day = day_str(day);
        match find_category(conn, &l.kind, it.category.as_deref())? {
            Ok(id) => {
                if let Some(id) = &id {
                    l.category = it.category.as_deref().map(|c| clean(c, 20)).unwrap_or_default();
                    l.category_id = Some(id.clone());
                }
            }
            Err(name) => l.unknown_category = Some(name),
        }
        // 겹침: 이미 적힌 것과 이 묶음의 앞줄
        let key = match_key(&l.title);
        let mut st = conn.prepare_cached("SELECT title FROM ledger_entries WHERE day = ?1 AND kind = ?2 AND amount = ?3")?;
        let mut same: Vec<String> = st.query_map(params![l.day, l.kind, l.amount], |r| r.get(0))?.collect::<Result<_, _>>()?;
        same.extend(
            out.iter()
                .filter(|o| matches!(o.status, Status::New | Status::Similar | Status::Old))
                .filter(|o| o.day == l.day && o.kind == l.kind && o.amount == l.amount)
                .map(|o| o.title.clone()),
        );
        l.status = if same.iter().any(|s| match_key(s) == key) {
            Status::Dup
        } else if !old_ok && days(t) - days(day) > 400 {
            Status::Old
        } else if !same.is_empty() {
            Status::Similar
        } else {
            Status::New
        };
        out.push(l);
    }
    Ok(out)
}

/// 적는다(한 트랜잭션). New·Similar 만 적고 id 를 채운다. 적은 것마다 고정 항목의 예정을 찾아 바꿔치기한다
pub fn add(conn: &Connection, items: &[Item], today: &str, source: &str, old_ok: bool) -> AppResult<Vec<Line>> {
    if !SOURCES.contains(&source) {
        return Err("source 는 chat·capture·hand".into());
    }
    let mut lines = check(conn, items, today, old_ok)?;
    let tx = conn.unchecked_transaction()?;
    for l in lines.iter_mut().filter(|l| matches!(l.status, Status::New | Status::Similar)) {
        tx.execute(
            "INSERT INTO ledger_entries (day, kind, amount, title, category_id, memo, source) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![l.day, l.kind, l.amount, l.title, l.category_id, l.memo, source],
        )?;
        let id = tx.last_insert_rowid();
        l.id = Some(id);
        l.fixed = link(&tx, id)?;
        if l.fixed.is_some() {
            // 고정 항목의 분류를 따랐을 수 있다
            l.category = entry(&tx, id)?.map(|e| e.category).unwrap_or_default();
        } else if l.category_id.is_none() {
            let key = match_key(&l.title);
            let mut st = tx.prepare_cached("SELECT title FROM ledger_entries WHERE kind = ?1 AND category_id IS NULL")?;
            let n = st.query_map([&l.kind], |r| r.get::<_, String>(0))?.filter(|t| t.as_ref().is_ok_and(|t| match_key(t) == key)).count();
            l.etc_hint = n >= 3;
        }
    }
    tx.commit()?;
    Ok(lines)
}

/// 화면·도구가 보는 내역 한 줄. planned = 아직 안 적힌 고정 항목의 그달 몫(id 없음)
#[derive(Serialize, Debug, Clone)]
pub struct Entry {
    pub id: Option<i64>,
    pub day: String,
    pub kind: String,
    pub amount: i64,
    pub title: String,
    pub category_id: Option<String>,
    pub category: String,
    pub memo: String,
    pub recurring_id: Option<String>,
    pub planned: bool,
    pub source: String,
}

const ENTRY_SQL: &str = "SELECT e.id, e.day, e.kind, e.amount, e.title, e.category_id, c.name, e.memo, e.recurring_id, e.source
     FROM ledger_entries e LEFT JOIN ledger_categories c ON c.id = e.category_id";

fn entry_row(r: &rusqlite::Row) -> rusqlite::Result<Entry> {
    Ok(Entry {
        id: r.get(0)?,
        day: r.get(1)?,
        kind: r.get(2)?,
        amount: r.get(3)?,
        title: r.get(4)?,
        category_id: r.get(5)?,
        category: r.get::<_, Option<String>>(6)?.unwrap_or_else(|| ETC.into()),
        memo: r.get(7)?,
        recurring_id: r.get(8)?,
        planned: false,
        source: r.get(9)?,
    })
}

pub fn entry(conn: &Connection, id: i64) -> AppResult<Option<Entry>> {
    Ok(conn.query_row(&format!("{ENTRY_SQL} WHERE e.id = ?1"), [id], entry_row).optional()?)
}

/// 여러 건(지우기 확인 창·고치기 전후). 없는 id 는 빠진다
pub fn entries(conn: &Connection, ids: &[i64]) -> AppResult<Vec<Entry>> {
    ids.iter().filter_map(|id| entry(conn, *id).transpose()).collect()
}

/// 고칠 칸(없는 칸은 그대로). category 는 이름('그 밖'·빈 글이면 분류 없음)
#[derive(Deserialize, Debug, Default)]
pub struct Patch {
    pub day: Option<String>,
    pub title: Option<String>,
    pub amount: Option<i64>,
    pub category: Option<String>,
    pub memo: Option<String>,
}

/// 한 건 고치기. 고친 뒤 값
pub fn edit(conn: &Connection, id: i64, p: &Patch, today: &str) -> AppResult<Entry> {
    let cur = entry(conn, id)?.ok_or("그 내역이 없어")?;
    let t = ymd(today).ok_or("오늘 날짜가 이상해")?;
    let day = match &p.day {
        Some(d) => match ymd(d) {
            Some(x) if days(x) <= days(t) => day_str(x),
            Some(_) => return Err("앞날은 적을 수 없어".into()),
            None => return Err("날짜 꼴이 이상해".into()),
        },
        None => cur.day,
    };
    let title = p.title.as_deref().map(|s| clean(s, 60)).unwrap_or(cur.title);
    if title.is_empty() {
        return Err("내용이 비었어".into());
    }
    let amount = p.amount.unwrap_or(cur.amount);
    if amount_ok(&cur.kind, amount).is_some() {
        return Err("금액은 0 이 아니고 절댓값 1억까지(수입은 양수)".into());
    }
    let category_id = match &p.category {
        Some(name) => find_category(conn, &cur.kind, Some(name))?.map_err(|n| format!("'{n}' 분류가 없어"))?,
        None => cur.category_id,
    };
    let memo = p.memo.as_deref().map(|s| clean(s, 300)).unwrap_or(cur.memo);
    conn.execute(
        "UPDATE ledger_entries SET day = ?2, title = ?3, amount = ?4, category_id = ?5, memo = ?6 WHERE id = ?1",
        params![id, day, title, amount, category_id, memo],
    )?;
    Ok(entry(conn, id)?.ok_or("그 내역이 없어")?)
}

/// 지운다. 지운 수
pub fn delete(conn: &Connection, ids: &[i64]) -> AppResult<usize> {
    let tx = conn.unchecked_transaction()?;
    let mut n = 0;
    for id in ids {
        n += tx.execute("DELETE FROM ledger_entries WHERE id = ?1", [id])?;
    }
    tx.commit()?;
    Ok(n)
}

// ── 고정 항목 ────────────────────────────────────────────────────────────────

struct Rec {
    id: String,
    title: String,
    amount: i64,
    varies: bool,
    dom: u32,
    category_id: Option<String>,
    from_month: String,
    stopped_month: Option<String>,
}

impl Rec {
    fn active(&self, month: &str) -> bool {
        self.from_month.as_str() <= month && self.stopped_month.as_deref().is_none_or(|s| month < s)
    }
}

fn filled(conn: &Connection, rec: &str, month: &str) -> AppResult<bool> {
    Ok(conn.query_row(
        "SELECT EXISTS (SELECT 1 FROM ledger_entries WHERE recurring_id = ?1 AND for_month = ?2)",
        params![rec, month],
        |r| r.get(0),
    )?)
}

fn recs(conn: &Connection, kind: &str, key: &str) -> AppResult<Vec<Rec>> {
    let mut st = conn.prepare_cached(
        "SELECT id, title, amount, varies, day_of_month, category_id, from_month, stopped_month
         FROM ledger_recurring WHERE kind = ?1 AND match_key = ?2",
    )?;
    let rows = st.query_map(params![kind, key], |r| {
        Ok(Rec {
            id: r.get(0)?, title: r.get(1)?, amount: r.get(2)?, varies: r.get(3)?, dom: r.get(4)?,
            category_id: r.get(5)?, from_month: r.get(6)?, stopped_month: r.get(7)?,
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// 실제 내역 하나를 고정 항목의 예정과 잇는다(§6.3): 같은 종류·이름 꼴, 아직 안 채운 달의 나가는 날 ±5일, 금액이 범위 안
/// (금액이 달라지는 항목은 금액을 안 본다). 이으면 그 고정 항목의 금액을 실제 것으로 고치고 이름을 돌려준다
fn link(conn: &Connection, id: i64) -> AppResult<Option<String>> {
    let Some(e) = entry(conn, id)? else { return Ok(None) };
    let Some((y, m, d)) = ymd(&e.day) else { return Ok(None) };
    if e.recurring_id.is_some() || e.amount <= 0 {
        return Ok(None);
    }
    let mut best: Option<(i64, Rec, String)> = None;
    for r in recs(conn, &e.kind, &match_key(&e.title))? {
        if !r.varies && !near(e.amount, r.amount) {
            continue;
        }
        for k in -1..=1 {
            let (yy, mm) = shift(y, m, k);
            let month = ym_str(yy, mm);
            let gap = (days((y, m, d)) - days(due((yy, mm), r.dom))).abs();
            if gap <= 5 && r.active(&month) && !filled(conn, &r.id, &month)? && best.as_ref().is_none_or(|b| gap < b.0) {
                best = Some((gap, r, month));
                break;
            }
        }
    }
    let Some((_, r, month)) = best else { return Ok(None) };
    conn.execute(
        "UPDATE ledger_entries SET recurring_id = ?2, for_month = ?3, category_id = COALESCE(category_id, ?4) WHERE id = ?1",
        params![id, r.id, month, r.category_id],
    )?;
    if e.amount != r.amount {
        conn.execute("UPDATE ledger_recurring SET amount = ?2 WHERE id = ?1", params![r.id, e.amount])?;
    }
    Ok(Some(r.title))
}

#[derive(Serialize, Debug, Clone)]
pub struct Recurring {
    pub id: String,
    pub kind: String,
    pub title: String,
    /// 마지막으로 나간 금액
    pub amount: i64,
    /// 달마다 금액이 다르다(창에 "약")
    pub varies: bool,
    pub day_of_month: u32,
    pub category_id: Option<String>,
    pub category: String,
    pub from_month: String,
    pub stopped_month: Option<String>,
    /// 다음에 나갈 날(아직 안 채운 이번 달 몫이 오늘이나 뒤면 그날, 아니면 다음 달). 끊었으면 없음
    pub next_day: Option<String>,
    /// 이어 둔 실제 내역 수(지우면 변동지출로 돌아갈 건수)
    pub count: i64,
}

/// 고정 항목 전부(종류, 날 순)
pub fn recurring(conn: &Connection, today: &str) -> AppResult<Vec<Recurring>> {
    let t = ymd(today).ok_or("오늘 날짜가 이상해")?;
    let mut st = conn.prepare(
        "SELECT r.id, r.kind, r.title, r.amount, r.varies, r.day_of_month, r.category_id, c.name, r.from_month, r.stopped_month,
                (SELECT count(*) FROM ledger_entries e WHERE e.recurring_id = r.id)
         FROM ledger_recurring r LEFT JOIN ledger_categories c ON c.id = r.category_id ORDER BY r.kind, r.day_of_month, r.title",
    )?;
    let mut out: Vec<Recurring> = st
        .query_map([], |r| {
            Ok(Recurring {
                id: r.get(0)?, kind: r.get(1)?, title: r.get(2)?, amount: r.get(3)?, varies: r.get(4)?, day_of_month: r.get(5)?,
                category_id: r.get(6)?, category: r.get::<_, Option<String>>(7)?.unwrap_or_else(|| ETC.into()),
                from_month: r.get(8)?, stopped_month: r.get(9)?, next_day: None, count: r.get(10)?,
            })
        })?
        .collect::<Result<_, _>>()?;
    for r in &mut out {
        let rec = Rec {
            id: r.id.clone(), title: String::new(), amount: 0, varies: false, dom: r.day_of_month, category_id: None,
            from_month: r.from_month.clone(), stopped_month: r.stopped_month.clone(),
        };
        for k in 0..=1 {
            let (y, m) = shift(t.0, t.1, k);
            let month = ym_str(y, m);
            let day = due((y, m), r.day_of_month);
            if rec.active(&month) && !filled(conn, &r.id, &month)? && days(day) >= days(t) {
                r.next_day = Some(day_str(day));
                break;
            }
        }
    }
    Ok(out)
}

/// 넣을 고정 항목. category 는 이름. from_month 가 없으면: 이 이름 꼴의 지난 내역을 이어 붙이고 그 마지막 달부터, 없으면 이번 달부터
#[derive(Deserialize, Debug, Clone)]
pub struct RecIn {
    pub kind: String,
    pub title: String,
    pub amount: i64,
    #[serde(default)]
    pub varies: bool,
    pub day_of_month: u32,
    #[serde(default)]
    pub category: Option<String>,
    #[serde(default)]
    pub from_month: Option<String>,
}

pub fn recurring_add(conn: &Connection, r: &RecIn, today: &str) -> AppResult<Recurring> {
    kind_ok(&r.kind)?;
    let t = ymd(today).ok_or("오늘 날짜가 이상해")?;
    let title = clean(&r.title, 60);
    let key = match_key(&title);
    if key.is_empty() {
        return Err("이름이 비었어".into());
    }
    if r.amount <= 0 || r.amount > MAX_AMOUNT {
        return Err("금액은 1원~1억".into());
    }
    if !(1..=31).contains(&r.day_of_month) {
        return Err("날은 1~31".into());
    }
    if let Some(f) = &r.from_month {
        ym(f).ok_or("from_month 는 YYYY-MM")?;
    }
    if recs(conn, &r.kind, &key)?.iter().any(|x| x.stopped_month.is_none()) {
        return Err("같은 이름의 고정 항목이 있어".into());
    }
    let category_id = find_category(conn, &r.kind, r.category.as_deref())?.map_err(|n| format!("'{n}' 분류가 없어"))?;
    let id = new_id(conn)?;
    let this = ym_str(t.0, t.1);
    let tx = conn.unchecked_transaction()?;
    // 지난 내역을 잇는 동안은 처음부터 살아 있게 두고, 다 이은 뒤 시작 달을 정한다
    tx.execute(
        "INSERT INTO ledger_recurring (id, kind, title, match_key, amount, varies, day_of_month, category_id, from_month)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        params![id, r.kind, title, key, r.amount, r.varies, r.day_of_month, category_id, r.from_month.as_deref().unwrap_or("0000-00")],
    )?;
    let ids: Vec<(i64, String)> = tx
        .prepare("SELECT id, title FROM ledger_entries WHERE kind = ?1 AND recurring_id IS NULL AND amount > 0 ORDER BY day, id")?
        .query_map([&r.kind], |x| Ok((x.get(0)?, x.get(1)?)))?
        .collect::<Result<_, _>>()?;
    for (eid, _) in ids.iter().filter(|(_, t)| match_key(t) == key) {
        link(&tx, *eid)?;
    }
    if r.from_month.is_none() {
        let last: Option<String> = tx.query_row("SELECT max(for_month) FROM ledger_entries WHERE recurring_id = ?1", [&id], |x| x.get(0))?;
        tx.execute("UPDATE ledger_recurring SET from_month = ?2 WHERE id = ?1", params![id, last.unwrap_or(this)])?;
    }
    undismiss(&tx, &format!("recurring:{key}"))?;
    tx.commit()?;
    recurring(conn, today)?.into_iter().find(|x| x.id == id).ok_or_else(|| "고정 항목을 못 찾았어".into())
}

/// 고칠 칸(없는 칸은 그대로). 이름을 바꾸면 견주는 꼴도 바뀐다
#[derive(Deserialize, Debug, Default)]
pub struct RecPatch {
    pub title: Option<String>,
    pub amount: Option<i64>,
    pub varies: Option<bool>,
    pub day_of_month: Option<u32>,
    pub category: Option<String>,
}

pub fn recurring_edit(conn: &Connection, id: &str, p: &RecPatch) -> AppResult<bool> {
    let Some(kind) = conn.query_row("SELECT kind FROM ledger_recurring WHERE id = ?1", [id], |r| r.get::<_, String>(0)).optional()? else {
        return Ok(false);
    };
    let title = p.title.as_deref().map(|s| clean(s, 60));
    if title.as_deref().is_some_and(|t| match_key(t).is_empty()) {
        return Err("이름이 비었어".into());
    }
    if p.amount.is_some_and(|a| a <= 0 || a > MAX_AMOUNT) {
        return Err("금액은 1원~1억".into());
    }
    if p.day_of_month.is_some_and(|d| !(1..=31).contains(&d)) {
        return Err("날은 1~31".into());
    }
    let cat = match &p.category {
        Some(name) => Some(find_category(conn, &kind, Some(name))?.map_err(|n| format!("'{n}' 분류가 없어"))?),
        None => None,
    };
    conn.execute(
        "UPDATE ledger_recurring SET title = COALESCE(?2, title), match_key = COALESCE(?3, match_key), amount = COALESCE(?4, amount),
             varies = COALESCE(?5, varies), day_of_month = COALESCE(?6, day_of_month),
             category_id = CASE WHEN ?7 THEN ?8 ELSE category_id END
         WHERE id = ?1",
        params![id, title, title.as_deref().map(match_key), p.amount, p.varies, p.day_of_month, cat.is_some(), cat.flatten()],
    )?;
    Ok(true)
}

/// 끊기(해지, month 부터 예정이 안 생긴다 — 지난 내역은 고정으로 남는다) 또는 None 이면 다시 살리기
pub fn recurring_stop(conn: &Connection, id: &str, month: Option<&str>) -> AppResult<bool> {
    if let Some(m) = month {
        ym(m).ok_or("달은 YYYY-MM")?;
    }
    Ok(conn.execute("UPDATE ledger_recurring SET stopped_month = ?2 WHERE id = ?1", params![id, month])? > 0)
}

/// 지우기(처음부터 고정이 아니었다): 이어 둔 실제 내역은 변동지출로 돌리고, 그 이름 꼴은 다시 묻지 않게 남긴다. 돌린 내역 수
pub fn recurring_delete(conn: &Connection, id: &str) -> AppResult<usize> {
    let Some(key) = conn.query_row("SELECT match_key FROM ledger_recurring WHERE id = ?1", [id], |r| r.get::<_, String>(0)).optional()? else {
        return Ok(0);
    };
    let tx = conn.unchecked_transaction()?;
    let n = tx.execute("UPDATE ledger_entries SET recurring_id = NULL, for_month = NULL WHERE recurring_id = ?1", [id])?;
    tx.execute("DELETE FROM ledger_recurring WHERE id = ?1", [id])?;
    dismiss(&tx, &format!("recurring:{key}"))?;
    tx.commit()?;
    Ok(n)
}

/// 고정 항목 후보(§6.2) — 사용자에게 물을 거리. dismiss_key 로 거절을 남긴다
#[derive(Serialize, Debug, Clone)]
pub struct Candidate {
    pub kind: String,
    pub title: String,
    pub amount: i64,
    pub varies: bool,
    pub day_of_month: u32,
    pub category: Option<String>,
    pub dismiss_key: String,
}

/// 같은 이름 꼴의 지출·수입이 서로 다른 두 달에 한 번씩, 25~35일 간격, 달 안 날짜가 5일 안(말일 밀림 포함).
/// 마지막 것이 45일 안이어야 한다. 금액이 ±15%/5,000원 밖이면 금액이 달라지는 항목(varies)으로.
/// 이미 고정 항목이거나 거절한 이름 꼴은 뺀다. 한 달에 여러 번 나오는 이름(자주 가는 가게)은 고정이 아니다
pub fn candidates(conn: &Connection, today: &str) -> AppResult<Vec<Candidate>> {
    let t = ymd(today).ok_or("오늘 날짜가 이상해")?;
    let (fy, fm) = shift(t.0, t.1, -3);
    let since = day_str((fy, fm, 1));
    let mut st = conn.prepare(
        &format!("{ENTRY_SQL} WHERE e.recurring_id IS NULL AND e.amount > 0 AND e.day >= ?1 ORDER BY e.day, e.id"),
    )?;
    let rows: Vec<Entry> = st.query_map([&since], entry_row)?.collect::<Result<_, _>>()?;
    let mut groups: BTreeMap<(String, String), Vec<(Ymd, Entry)>> = BTreeMap::new();
    for e in rows {
        if let Some(d) = ymd(&e.day) {
            groups.entry((e.kind.clone(), match_key(&e.title))).or_default().push((d, e));
        }
    }
    let gone: Vec<String> = dismissed(conn)?;
    let mut out = Vec::new();
    for ((kind, key), list) in groups {
        if key.is_empty() || gone.contains(&format!("recurring:{key}")) || !recs(conn, &kind, &key)?.is_empty() {
            continue;
        }
        let Some((ld, last)) = list.last() else { continue };
        if days(t) - days(*ld) > 45 {
            continue;
        }
        let in_month = |y: i32, m: u32| list.iter().filter(|(d, _)| d.0 == y && d.1 == m).count();
        if in_month(ld.0, ld.1) != 1 {
            continue;
        }
        let prev = list.iter().rev().find(|(pd, _)| {
            let gap = days(*ld) - days(*pd);
            let next = shift(pd.0, pd.1, 1);
            (pd.0, pd.1) != (ld.0, ld.1)
                && (25..=35).contains(&gap)
                && (days(*ld) - days(due(next, pd.2))).abs() <= 5
                && in_month(pd.0, pd.1) == 1
        });
        let Some((_, p)) = prev else { continue };
        out.push(Candidate {
            kind,
            title: last.title.clone(),
            amount: last.amount,
            varies: !near(p.amount, last.amount),
            day_of_month: ld.2,
            category: last.category_id.as_ref().map(|_| last.category.clone()),
            dismiss_key: format!("recurring:{key}"),
        });
    }
    Ok(out)
}

// ── 계산(§2) ─────────────────────────────────────────────────────────────────

#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct CatSum {
    pub id: Option<String>,
    pub name: String,
    pub amount: i64,
}

#[derive(Serialize, Debug)]
pub struct Month {
    pub month: String,
    /// 변동지출(셀 지출 중 고정 아님, 환불은 빼진다)
    pub variable: i64,
    /// 고정지출(셀 것: 실제 + 그날이 지난 예정)
    pub fixed: i64,
    /// 이번 달 나갈 고정 전부(아직 안 지난 예정 포함)
    pub fixed_all: i64,
    pub income: i64,
    /// 모은 돈(적은 것) = 수입 − (변동 + 고정)
    pub saved: i64,
    pub budget: Option<i64>,
    /// 예산 − 변동지출(음수면 넘음)
    pub left: Option<i64>,
    /// 지난달 1일~같은 날(그 달에 없으면 말일)의 변동지출. 지난 달을 볼 때는 지난달 전부
    pub last_month: i64,
    /// 변동지출을 분류로 묶어 큰 순서
    pub by_category: Vec<CatSum>,
    /// 날마다 변동지출(창의 날짜 줄 합계 — 고정은 날짜별 내역에서 뺀다, §11 의 1). 변동지출이 있는 날만, 날짜 내림차순
    pub by_day: Vec<DaySum>,
    /// 그달 내역 전부, 날짜 내림차순(고정 예정은 planned, id 없음)
    pub entries: Vec<Entry>,
}

#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct DaySum {
    pub day: String,
    pub amount: i64,
}

#[derive(Default)]
struct Sums {
    variable: i64,
    fixed: i64,
    fixed_all: i64,
    income: i64,
    cats: BTreeMap<Option<String>, (String, i64)>,
    days: BTreeMap<String, i64>,
}

fn month_entries(conn: &Connection, month: &str) -> AppResult<Vec<Entry>> {
    let mut st = conn.prepare_cached(&format!("{ENTRY_SQL} WHERE substr(e.day, 1, 7) = ?1 ORDER BY e.day DESC, e.created_at DESC, e.id DESC"))?;
    let mut out: Vec<Entry> = st.query_map([month], entry_row)?.collect::<Result<_, _>>()?;
    let Some(m) = ym(month) else { return Ok(out) };
    // 아직 안 채운 고정 항목의 그달 몫
    let mut st = conn.prepare_cached(
        "SELECT r.id, r.kind, r.title, r.amount, r.day_of_month, r.category_id, c.name
         FROM ledger_recurring r LEFT JOIN ledger_categories c ON c.id = r.category_id
         WHERE r.from_month <= ?1 AND (r.stopped_month IS NULL OR ?1 < r.stopped_month)
           AND NOT EXISTS (SELECT 1 FROM ledger_entries e WHERE e.recurring_id = r.id AND e.for_month = ?1)",
    )?;
    let planned = st.query_map([month], |r| {
        Ok(Entry {
            id: None,
            day: day_str(due(m, r.get(4)?)),
            kind: r.get(1)?,
            amount: r.get(3)?,
            title: r.get(2)?,
            category_id: r.get(5)?,
            category: r.get::<_, Option<String>>(6)?.unwrap_or_else(|| ETC.into()),
            memo: String::new(),
            recurring_id: Some(r.get(0)?),
            planned: true,
            source: "auto".into(),
        })
    })?;
    out.extend(planned.collect::<Result<Vec<_>, _>>()?);
    out.sort_by(|a, b| b.day.cmp(&a.day));
    Ok(out)
}

fn sums(entries: &[Entry], today: &str) -> Sums {
    let mut s = Sums::default();
    for e in entries {
        let counted = !e.planned || e.day.as_str() < today;
        match (e.kind.as_str(), e.recurring_id.is_some()) {
            ("expense", true) => {
                s.fixed_all += e.amount;
                if counted {
                    s.fixed += e.amount;
                }
            }
            ("expense", false) => {
                s.variable += e.amount;
                *s.days.entry(e.day.clone()).or_default() += e.amount;
                let c = s.cats.entry(e.category_id.clone()).or_insert_with(|| (e.category.clone(), 0));
                c.1 += e.amount;
            }
            ("income", _) if counted => s.income += e.amount,
            _ => {}
        }
    }
    s
}

fn by_category(cats: BTreeMap<Option<String>, (String, i64)>) -> Vec<CatSum> {
    let mut v: Vec<CatSum> = cats.into_iter().filter(|(_, (_, a))| *a != 0).map(|(id, (name, amount))| CatSum { id, name, amount }).collect();
    v.sort_by(|a, b| b.amount.cmp(&a.amount).then_with(|| a.name.cmp(&b.name)));
    v
}

pub fn budget(conn: &Connection) -> AppResult<Option<i64>> {
    Ok(crate::db::settings::get(conn, BUDGET_KEY)?.and_then(|v| v.trim().parse::<i64>().ok()).filter(|b| *b > 0))
}

/// 한 달(§2). month = 'YYYY-MM'
pub fn month(conn: &Connection, month: &str, today: &str) -> AppResult<Month> {
    let (y, m) = ym(month).ok_or("달은 YYYY-MM")?;
    let t = ymd(today).ok_or("오늘 날짜가 이상해")?;
    let entries = month_entries(conn, month)?;
    let s = sums(&entries, today);
    // 지난달 같은 날까지(그 달에 없으면 말일). 이번 달이 아니면 지난달 전부
    let (py, pm) = shift(y, m, -1);
    let plen = month_len(py, pm);
    let cut = if (t.0, t.1) == (y, m) { t.2.min(plen) } else { plen };
    let last_month: i64 = conn.query_row(
        "SELECT COALESCE(sum(amount), 0) FROM ledger_entries
         WHERE kind = 'expense' AND recurring_id IS NULL AND day >= ?1 AND day <= ?2",
        params![day_str((py, pm, 1)), day_str((py, pm, cut))],
        |r| r.get(0),
    )?;
    let budget = budget(conn)?;
    Ok(Month {
        month: ym_str(y, m),
        variable: s.variable,
        fixed: s.fixed,
        fixed_all: s.fixed_all,
        income: s.income,
        saved: s.income - s.variable - s.fixed,
        budget,
        left: budget.map(|b| b - s.variable),
        last_month,
        by_category: by_category(s.cats),
        by_day: s.days.into_iter().rev().map(|(day, amount)| DaySum { day, amount }).collect(),
        entries,
    })
}

#[derive(Serialize, Debug)]
pub struct MonthSum {
    pub month: String,
    pub variable: i64,
    pub fixed: i64,
    pub income: i64,
    pub saved: i64,
    /// 1월부터 쌓은 모은 돈(선)
    pub saved_total: i64,
}

#[derive(Serialize, Debug)]
pub struct Year {
    pub year: i32,
    /// 1~12월(앞날의 달은 0)
    pub months: Vec<MonthSum>,
    /// 올해 쓴 돈(변동 + 고정)
    pub spent: i64,
    pub income: i64,
    /// 한 달 평균 지출: 처음 적은 달부터 이번 달(오늘까지)까지의 달 수로 나눈다
    pub avg_spent: i64,
    /// 올해 모은 돈(적은 것)
    pub saved: i64,
    pub by_category: Vec<CatSum>,
    /// 모인 돈(자산, §13) — 그해 끝(올해면 오늘)의 값. 그때까지 자산을 한 번도 안 적었으면 없다
    pub assets: Option<Assets>,
    /// 1~12월 끝(이번 달은 오늘)의 모인 돈. 처음 적은 달보다 앞·앞날의 달은 없다
    pub asset_months: Vec<Option<i64>>,
}

pub fn year(conn: &Connection, year: i32, today: &str) -> AppResult<Year> {
    let t = ymd(today).ok_or("오늘 날짜가 이상해")?;
    let mut months = Vec::with_capacity(12);
    let mut cats: BTreeMap<Option<String>, (String, i64)> = BTreeMap::new();
    let (mut spent, mut income, mut total) = (0, 0, 0);
    let mut first: Option<u32> = None;
    for m in 1..=12u32 {
        let month = ym_str(year, m);
        let entries = month_entries(conn, &month)?;
        let s = sums(&entries, today);
        if first.is_none() && entries.iter().any(|e| !e.planned || e.day.as_str() < today) {
            first = Some(m);
        }
        for (id, (name, a)) in s.cats {
            cats.entry(id).or_insert_with(|| (name, 0)).1 += a;
        }
        let saved = s.income - s.variable - s.fixed;
        total += saved;
        spent += s.variable + s.fixed;
        income += s.income;
        months.push(MonthSum { month, variable: s.variable, fixed: s.fixed, income: s.income, saved, saved_total: total });
    }
    let upto = match year.cmp(&t.0) {
        std::cmp::Ordering::Less => 12,
        std::cmp::Ordering::Equal => t.1,
        std::cmp::Ordering::Greater => 0,
    };
    let n = first.filter(|f| *f <= upto).map_or(0, |f| upto - f + 1) as i64;
    let recs = asset_recs(conn)?;
    let end = |m: u32| if (year, m) == (t.0, t.1) { today.to_owned() } else { day_str((year, m, month_len(year, m))) };
    let mut asset_months = Vec::with_capacity(12);
    for m in 1..=12u32 {
        asset_months.push(if m <= upto { assets_on(conn, &recs, &end(m), today)?.map(|a| a.total) } else { None });
    }
    let assets = if upto > 0 { assets_on(conn, &recs, &end(upto), today)? } else { None };
    Ok(Year { year, months, spent, income, avg_spent: if n > 0 { spent / n } else { 0 }, saved: total, by_category: by_category(cats), assets, asset_months })
}

// ── 자산(목돈·투자, §13) ─────────────────────────────────────────────────────
// 맞추는 설정 `ledger_asset:<무작위 id>` 한 키 = 기록 한 건({kind, day, amount, at}). 키에 날짜·종류를 안 넣어 서버에 평문으로 안 간다.
// 목돈은 적은 날의 잔고(기준)에 그 뒤 적힌 수입·지출을 더하고 뺀다. 투자는 시세로 바뀌어 그날 이전 마지막 기록을 쓴다

/// 자산 한 건의 상한(1조 — 잘못 적은 자릿수 막기)
pub const ASSET_MAX: i64 = 1_000_000_000_000;
const ASSET_KINDS: [&str; 2] = ["cash", "invest"];

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct AssetRec {
    /// "cash" 목돈 잔고 · "invest" 투자 평가액
    pub kind: String,
    pub day: String,
    pub amount: i64,
    /// 적은 때(UTC 'YYYY-MM-DD HH:MM:SS', 내역의 created_at 과 같은 꼴) — 기준일 당일 내역 중 이 뒤에 적힌 것만 목돈에 셈한다
    pub at: String,
}

#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct Assets {
    /// 모인 돈 = 목돈 + 투자(적은 쪽만)
    pub total: i64,
    pub cash: Option<i64>,
    pub invest: Option<i64>,
    /// 목돈 기준(그때 쓰는 잔고)을 적은 날
    pub cash_day: Option<String>,
    /// 투자 금액을 마지막으로 적은 날
    pub invest_day: Option<String>,
}

/// 맞는 꼴의 기록만(키 차례). 같은 종류·같은 날이 둘이면(두 기기가 따로 적음) 나중에 적은 것
fn asset_recs(conn: &Connection) -> AppResult<Vec<(String, AssetRec)>> {
    let mut out: Vec<(String, AssetRec)> = Vec::new();
    for (key, value) in crate::db::settings::with_prefix(conn, crate::db::LEDGER_ASSET_PREFIX)? {
        let Ok(r) = serde_json::from_str::<AssetRec>(&value) else { continue };
        if !ASSET_KINDS.contains(&r.kind.as_str()) || ymd(&r.day).is_none() || !(0..=ASSET_MAX).contains(&r.amount) {
            continue;
        }
        match out.iter_mut().find(|(_, o)| o.kind == r.kind && o.day == r.day) {
            Some(o) if o.1.at < r.at => *o = (key, r),
            Some(_) => {}
            None => out.push((key, r)),
        }
    }
    Ok(out)
}

/// 그 종류의 d 이전(그날 포함) 마지막 기록
fn last_rec<'a>(recs: &'a [(String, AssetRec)], kind: &str, d: &str) -> Option<&'a AssetRec> {
    recs.iter().map(|(_, r)| r).filter(|r| r.kind == kind && r.day.as_str() <= d).max_by(|a, b| a.day.cmp(&b.day))
}

/// 목돈 기준 뒤 d 까지 적힌 수입 − 지출(셀 내역 — 그날이 지난 고정 예정 포함, §2). 기준일 당일은 기준을 적은 뒤 적힌 실제 내역만
fn flow_since(conn: &Connection, base: &AssetRec, d: &str, today: &str) -> AppResult<i64> {
    let actual: i64 = conn.query_row(
        "SELECT COALESCE(sum(CASE kind WHEN 'income' THEN amount ELSE -amount END), 0) FROM ledger_entries
         WHERE (day > ?1 AND day <= ?2) OR (day = ?1 AND created_at > ?3)",
        params![base.day, d, base.at],
        |r| r.get(0),
    )?;
    let has_rec: bool = conn.query_row("SELECT EXISTS (SELECT 1 FROM ledger_recurring)", [], |r| r.get(0))?;
    let (Some((by, bm, _)), Some((dy, dm, _))) = (ymd(&base.day), ymd(d)) else { return Ok(actual) };
    let mut planned = 0;
    let (mut y, mut m) = (by, bm);
    while has_rec && (y, m) <= (dy, dm) {
        for e in month_entries(conn, &ym_str(y, m))?.iter().filter(|e| e.planned) {
            if e.day.as_str() > base.day.as_str() && e.day.as_str() <= d && e.day.as_str() < today {
                planned += if e.kind == "income" { e.amount } else { -e.amount };
            }
        }
        (y, m) = shift(y, m, 1);
    }
    Ok(actual + planned)
}

/// d 끝의 모인 돈. 그때까지 목돈·투자를 한 번도 안 적었으면 없다(거꾸로 셈하지 않는다)
fn assets_on(conn: &Connection, recs: &[(String, AssetRec)], d: &str, today: &str) -> AppResult<Option<Assets>> {
    let (base, inv) = (last_rec(recs, "cash", d), last_rec(recs, "invest", d));
    if base.is_none() && inv.is_none() {
        return Ok(None);
    }
    let cash = match base {
        Some(b) => Some(b.amount + flow_since(conn, b, d, today)?),
        None => None,
    };
    let invest = inv.map(|r| r.amount);
    Ok(Some(Assets {
        total: cash.unwrap_or(0) + invest.unwrap_or(0),
        cash,
        invest,
        cash_day: base.map(|b| b.day.clone()),
        invest_day: inv.map(|r| r.day.clone()),
    }))
}

/// 오늘의 모인 돈(관리 탭·도구)
pub fn assets(conn: &Connection, today: &str) -> AppResult<Option<Assets>> {
    assets_on(conn, &asset_recs(conn)?, today, today)
}

/// 자산을 적는다. 같은 종류·같은 날이 있으면 그 기록을 바꾼다(목돈이면 그날이 다시 기준이 되고, 적은 때도 지금으로).
/// 앞날·음수·상한 넘음은 오류. at 은 적은 때(명령은 지금)
pub fn asset_set(conn: &Connection, kind: &str, amount: i64, day: &str, today: &str, at: &str) -> AppResult<AssetRec> {
    if !ASSET_KINDS.contains(&kind) {
        return Err("종류는 cash(목돈) 나 invest(투자) 야".into());
    }
    if ymd(day).is_none() {
        return Err("날짜는 YYYY-MM-DD".into());
    }
    if day > today {
        return Err("앞날은 적을 수 없어".into());
    }
    if !(0..=ASSET_MAX).contains(&amount) {
        return Err("금액은 0 이상 1조 이하 원 정수".into());
    }
    let rec = AssetRec { kind: kind.into(), day: day.into(), amount, at: at.into() };
    let same: Vec<String> = crate::db::settings::with_prefix(conn, crate::db::LEDGER_ASSET_PREFIX)?
        .into_iter()
        .filter(|(_, v)| serde_json::from_str::<AssetRec>(v).is_ok_and(|r| r.kind == kind && r.day == day))
        .map(|(k, _)| k)
        .collect();
    let key = match same.first() {
        Some(k) => k.clone(),
        None => format!("{}{}", crate::db::LEDGER_ASSET_PREFIX, new_id(conn)?),
    };
    // 두 기기가 따로 적어 같은 날이 둘이면 하나로(지움도 맞춰진다)
    for k in same.iter().skip(1) {
        crate::db::settings::delete(conn, k)?;
    }
    crate::db::settings::set(conn, &key, &serde_json::to_string(&rec).map_err(|e| e.to_string())?)?;
    Ok(rec)
}

// ── 명령 ─────────────────────────────────────────────────────────────────────
// 쓰는 명령은 'ledger-changed' 를 알린다(가계부 창이 다시 읽는다). 다른 기기에서 받은 것은 'sync-changed'(colls 에 ledger_*)

pub mod cmd {
    use super::*;
    use crate::error::AppError;
    use crate::DbState;
    use tauri::{AppHandle, Emitter, State};

    fn changed(app: &AppHandle) {
        let _ = app.emit("ledger-changed", ());
    }

    #[tauri::command(async)]
    pub fn ledger_month(db: State<'_, DbState>, month: String) -> Result<Month, AppError> {
        let c = db.0.lock()?;
        super::month(&c, &month, &today(&c)?)
    }

    #[tauri::command(async)]
    pub fn ledger_year(db: State<'_, DbState>, year: i32) -> Result<Year, AppError> {
        let c = db.0.lock()?;
        super::year(&c, year, &today(&c)?)
    }

    /// 적기 전에 보기(확인 창의 표)
    #[tauri::command(async)]
    pub fn ledger_check(db: State<'_, DbState>, items: Vec<Item>, old_ok: Option<bool>) -> Result<Vec<Line>, AppError> {
        let c = db.0.lock()?;
        check(&c, &items, &today(&c)?, old_ok.unwrap_or(false))
    }

    #[tauri::command(async)]
    pub fn ledger_add(app: AppHandle, db: State<'_, DbState>, items: Vec<Item>, source: String, old_ok: Option<bool>) -> Result<Vec<Line>, AppError> {
        let c = db.0.lock()?;
        let out = add(&c, &items, &today(&c)?, &source, old_ok.unwrap_or(false))?;
        changed(&app);
        Ok(out)
    }

    #[tauri::command(async)]
    pub fn ledger_edit(app: AppHandle, db: State<'_, DbState>, id: i64, patch: Patch) -> Result<Entry, AppError> {
        let c = db.0.lock()?;
        let out = edit(&c, id, &patch, &today(&c)?)?;
        changed(&app);
        Ok(out)
    }

    #[tauri::command(async)]
    pub fn ledger_get(db: State<'_, DbState>, ids: Vec<i64>) -> Result<Vec<Entry>, AppError> {
        entries(&*db.0.lock()?, &ids)
    }

    #[tauri::command(async)]
    pub fn ledger_delete(app: AppHandle, db: State<'_, DbState>, ids: Vec<i64>) -> Result<usize, AppError> {
        let c = db.0.lock()?;
        let n = delete(&c, &ids)?;
        changed(&app);
        Ok(n)
    }

    #[tauri::command(async)]
    pub fn ledger_categories(db: State<'_, DbState>) -> Result<Vec<Category>, AppError> {
        categories(&*db.0.lock()?)
    }

    #[tauri::command(async)]
    pub fn ledger_category_add(app: AppHandle, db: State<'_, DbState>, kind: String, name: String) -> Result<Category, AppError> {
        let out = category_add(&*db.0.lock()?, &kind, &name)?;
        changed(&app);
        Ok(out)
    }

    #[tauri::command(async)]
    pub fn ledger_category_rename(app: AppHandle, db: State<'_, DbState>, id: String, name: String) -> Result<bool, AppError> {
        let out = category_rename(&*db.0.lock()?, &id, &name)?;
        changed(&app);
        Ok(out)
    }

    #[tauri::command(async)]
    pub fn ledger_category_delete(app: AppHandle, db: State<'_, DbState>, id: String) -> Result<usize, AppError> {
        let out = category_delete(&*db.0.lock()?, &id)?;
        changed(&app);
        Ok(out)
    }

    #[tauri::command(async)]
    pub fn ledger_category_merge(app: AppHandle, db: State<'_, DbState>, from: String, into: String) -> Result<usize, AppError> {
        let out = category_merge(&*db.0.lock()?, &from, &into)?;
        changed(&app);
        Ok(out)
    }

    #[tauri::command(async)]
    pub fn ledger_recurring(db: State<'_, DbState>) -> Result<Vec<Recurring>, AppError> {
        let c = db.0.lock()?;
        recurring(&c, &today(&c)?)
    }

    #[tauri::command(async)]
    pub fn ledger_recurring_add(app: AppHandle, db: State<'_, DbState>, item: RecIn) -> Result<Recurring, AppError> {
        let c = db.0.lock()?;
        let out = recurring_add(&c, &item, &today(&c)?)?;
        changed(&app);
        Ok(out)
    }

    #[tauri::command(async)]
    pub fn ledger_recurring_edit(app: AppHandle, db: State<'_, DbState>, id: String, patch: RecPatch) -> Result<bool, AppError> {
        let out = recurring_edit(&*db.0.lock()?, &id, &patch)?;
        changed(&app);
        Ok(out)
    }

    /// stop = true 면 이번 달부터 끊고, false 면 다시 살린다
    #[tauri::command(async)]
    pub fn ledger_recurring_stop(app: AppHandle, db: State<'_, DbState>, id: String, stop: bool) -> Result<bool, AppError> {
        let c = db.0.lock()?;
        let month = today(&c)?[..7].to_owned();
        let out = recurring_stop(&c, &id, stop.then_some(month.as_str()))?;
        changed(&app);
        Ok(out)
    }

    #[tauri::command(async)]
    pub fn ledger_recurring_delete(app: AppHandle, db: State<'_, DbState>, id: String) -> Result<usize, AppError> {
        let out = recurring_delete(&*db.0.lock()?, &id)?;
        changed(&app);
        Ok(out)
    }

    #[tauri::command(async)]
    pub fn ledger_candidates(db: State<'_, DbState>) -> Result<Vec<Candidate>, AppError> {
        let c = db.0.lock()?;
        candidates(&c, &today(&c)?)
    }

    #[tauri::command(async)]
    pub fn ledger_dismiss(db: State<'_, DbState>, key: String) -> Result<(), AppError> {
        dismiss(&*db.0.lock()?, &key)
    }

    #[tauri::command(async)]
    pub fn ledger_dismissed(db: State<'_, DbState>) -> Result<Vec<String>, AppError> {
        dismissed(&*db.0.lock()?)
    }

    /// 오늘의 모인 돈(목돈·투자). 한 번도 안 적었으면 null
    #[tauri::command(async)]
    pub fn ledger_assets(db: State<'_, DbState>) -> Result<Option<Assets>, AppError> {
        let c = db.0.lock()?;
        assets(&c, &today(&c)?)
    }

    /// 목돈 잔고(cash)·투자 금액(invest)을 적는다. day 가 없으면 오늘. 적은 뒤 오늘의 모인 돈을 돌려준다
    #[tauri::command(async)]
    pub fn ledger_asset_set(app: AppHandle, db: State<'_, DbState>, kind: String, amount: i64, day: Option<String>) -> Result<Option<Assets>, AppError> {
        let c = db.0.lock()?;
        let t = today(&c)?;
        let at: String = c.query_row("SELECT datetime('now')", [], |r| r.get(0))?;
        asset_set(&c, &kind, amount, day.as_deref().unwrap_or(&t), &t, &at)?;
        changed(&app);
        assets(&c, &t)
    }
}

#[cfg(test)]
mod tests;
