//! todos 테이블 접근. 전부 순수 함수(`&Connection` 입력) → 인메모리 DB로
//! 단위 테스트 가능. 커맨드는 이 함수들을 얇게 감싸기만 한다.

use crate::db::models::Todo;
use crate::error::AppResult;
use rusqlite::{params, Connection};

const COLS: &str = "id, content, status, priority, due_at, created_at, completed_at, group_name";

/// 열린 할 일 전부(마감 임박순). 예전엔 20개에서 잘라 마감 없는 오래된 것부터 패널·도구·브리핑에서 안 보였다.
pub fn list_open(conn: &Connection) -> AppResult<Vec<Todo>> {
    let sql = format!(
        "SELECT {COLS} FROM todos WHERE status = 'open' AND moved_to IS NULL
         ORDER BY due_at ASC NULLS LAST, created_at DESC"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map([], |r| Todo::try_from(r))?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

/// 완료된 할 일 (최근 완료순, 최대 20개).
pub fn list_done(conn: &Connection) -> AppResult<Vec<Todo>> {
    let sql = format!(
        "SELECT {COLS} FROM todos WHERE status = 'done' AND moved_to IS NULL
         ORDER BY completed_at DESC LIMIT 20"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map([], |r| Todo::try_from(r))?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

/// 추가하고 방금 만든 행을 그대로 반환한다.
pub fn add(conn: &Connection, content: &str, due_at: Option<&str>) -> AppResult<Todo> {
    conn.execute(
        "INSERT INTO todos (content, due_at) VALUES (?1, ?2)",
        params![content, due_at],
    )?;
    let id = conn.last_insert_rowid();
    let sql = format!("SELECT {COLS} FROM todos WHERE id = ?1");
    Ok(conn.query_row(&sql, params![id], |r| Todo::try_from(r))?)
}

/// 완료 처리. 실제로 바뀐 행이 있으면 true.
pub fn complete(conn: &Connection, id: i64) -> AppResult<bool> {
    let n = conn.execute(
        "UPDATE todos SET status = 'done', completed_at = datetime('now') WHERE id = ?1",
        params![id],
    )?;
    Ok(n > 0)
}

/// 내용·마감을 고친다. content 가 없으면 그대로, 마감은 clear_due 면 지우고 아니면 due_at 이 있을 때만 바꾼다.
/// 열린 것·완료한 것 모두. 바뀐 행이 있으면 true. 동기화는 트리거가 찍는다(다른 기기도 고친 값을 받는다).
pub fn update(conn: &Connection, id: i64, content: Option<&str>, due_at: Option<&str>, clear_due: bool) -> AppResult<bool> {
    let content = content.map(str::trim);
    if content == Some("") {
        return Err("할 일 내용이 비었어.".into());
    }
    let n = conn.execute(
        "UPDATE todos SET content = COALESCE(?2, content),
             due_at = CASE WHEN ?4 THEN NULL ELSE COALESCE(?3, due_at) END
         WHERE id = ?1",
        params![id, content, due_at, clear_due],
    )?;
    Ok(n > 0)
}

/// 묶음 이름(docs/neko-todo.md). 앞뒤·줄바꿈 공백은 한 칸으로, 비면 묶음 없음
pub fn group_of(group: Option<&str>) -> Option<String> {
    let g = group?.split_whitespace().collect::<Vec<_>>().join(" ");
    (!g.is_empty()).then_some(g)
}

/// 묶음을 붙이거나(group) 뺀다(None·빈 글). 열린 것·완료한 것 모두. 있는 할 일 수. 동기화는 갱신 트리거가 찍는다
pub fn set_group(conn: &Connection, ids: &[i64], group: Option<&str>) -> AppResult<usize> {
    let g = group_of(group);
    let mut n = 0;
    for id in ids {
        n += conn.execute("UPDATE todos SET group_name = ?2 WHERE id = ?1", params![id, g])?;
    }
    Ok(n)
}

// ── 미리 알림에 붙인 묶음(docs/neko-todo.md §5) ─────────────────────────────────
// 맞추는 설정 `rem_group:<무작위 id>` 한 키 = 미리 알림 하나({ext, group, at}). 미리 알림 앱은 바꾸지 않는다.
// ext 는 기기 사이에 같은 미리 알림 id(apple_cal::Reminder::ext) — 맥에서 붙인 것을 폰도 같은 미리 알림에서 본다

#[derive(serde::Serialize, serde::Deserialize)]
struct RemGroup {
    ext: String,
    group: String,
    /// 붙인 때(UTC, ms 까지) — 두 기기가 같은 미리 알림에 따로 붙였으면 나중 것
    at: String,
}

/// 미리 알림(ext) → 붙인 묶음
pub fn rem_groups(conn: &Connection) -> AppResult<std::collections::HashMap<String, String>> {
    let mut best: std::collections::HashMap<String, RemGroup> = Default::default();
    for (_, v) in crate::db::settings::with_prefix(conn, crate::db::REM_GROUP_PREFIX)? {
        let Ok(r) = serde_json::from_str::<RemGroup>(&v) else { continue };
        let Some(group) = group_of(Some(&r.group)) else { continue };
        if best.get(&r.ext).map_or(true, |o| o.at < r.at) {
            best.insert(r.ext.clone(), RemGroup { group, ..r });
        }
    }
    Ok(best.into_iter().map(|(k, r)| (k, r.group)).collect())
}

/// 미리 알림들에 묶음을 붙인다(group 이 없거나 비면 뺀다). 같은 미리 알림의 기록은 하나로 합친다 — 두 기기가 따로 붙인 것도. 고친 수
pub fn set_rem_group(conn: &Connection, exts: &[String], group: Option<&str>) -> AppResult<usize> {
    let g = group_of(group);
    let at: String = conn.query_row("SELECT strftime('%Y-%m-%d %H:%M:%f', 'now')", [], |r| r.get(0))?;
    let all = crate::db::settings::with_prefix(conn, crate::db::REM_GROUP_PREFIX)?;
    let mut exts: Vec<&String> = exts.iter().filter(|e| !e.is_empty()).collect();
    exts.sort();
    exts.dedup();
    for ext in &exts {
        let same: Vec<&String> = all.iter().filter(|(_, v)| serde_json::from_str::<RemGroup>(v).is_ok_and(|r| &r.ext == *ext)).map(|(k, _)| k).collect();
        let keep = match (&g, same.first()) {
            (None, _) => None,
            (Some(_), Some(k)) => Some((*k).clone()),
            (Some(_), None) => Some(format!("{}{}", crate::db::REM_GROUP_PREFIX, conn.query_row("SELECT lower(hex(randomblob(8)))", [], |r| r.get::<_, String>(0))?)),
        };
        for k in same.iter().filter(|k| Some(**k) != keep.as_ref()) {
            crate::db::settings::delete(conn, k)?;
        }
        if let (Some(k), Some(group)) = (keep, &g) {
            let v = serde_json::to_string(&RemGroup { ext: (*ext).clone(), group: group.clone(), at: at.clone() }).map_err(|e| e.to_string())?;
            crate::db::settings::set(conn, &k, &v)?;
        }
    }
    Ok(exts.len())
}

/// 지운다(열린 것·완료한 것). 지운 개수. 트리거가 지움 표시를 올려 다른 기기에서도 지워진다.
pub fn delete(conn: &Connection, ids: &[i64]) -> AppResult<usize> {
    let mut n = 0;
    for id in ids {
        n += conn.execute("DELETE FROM todos WHERE id = ?1", params![id])?;
    }
    Ok(n)
}

/// 완료를 되돌린다(열린 할 일로). 완료한 것이 아니면 false.
pub fn reopen(conn: &Connection, id: i64) -> AppResult<bool> {
    let n = conn.execute(
        "UPDATE todos SET status = 'open', completed_at = NULL WHERE id = ?1 AND status = 'done'",
        params![id],
    )?;
    Ok(n > 0)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn setup() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        crate::db::init_schema(&c).unwrap();
        c
    }

    #[test]
    fn add_then_list_roundtrip() {
        let c = setup();
        let t = add(&c, "우유 사기 🥛", Some("2026-07-11")).unwrap();
        assert_eq!(t.content, "우유 사기 🥛");
        assert_eq!(t.status, "open");
        assert_eq!(t.due_at.as_deref(), Some("2026-07-11"));

        let open = list_open(&c).unwrap();
        assert_eq!(open.len(), 1);
        assert_eq!(open[0].id, t.id);
    }

    #[test]
    fn complete_moves_open_to_done() {
        let c = setup();
        let t = add(&c, "청소", None).unwrap();
        assert!(complete(&c, t.id).unwrap());

        assert!(list_open(&c).unwrap().is_empty());
        let done = list_done(&c).unwrap();
        assert_eq!(done.len(), 1);
        assert_eq!(done[0].status, "done");
        assert!(done[0].completed_at.is_some());
    }

    #[test]
    fn complete_unknown_id_is_false() {
        let c = setup();
        assert!(!complete(&c, 999).unwrap());
    }

    #[test]
    fn edit_delete_and_reopen() {
        let c = setup();
        let t = add(&c, "우유", Some("2026-07-11")).unwrap();
        // 내용만 → 마감은 그대로
        assert!(update(&c, t.id, Some(" 두유 "), None, false).unwrap());
        assert_eq!(list_open(&c).unwrap()[0].content, "두유");
        assert_eq!(list_open(&c).unwrap()[0].due_at.as_deref(), Some("2026-07-11"));
        // 마감만 바꾸기, 지우기
        assert!(update(&c, t.id, None, Some("2026-08-01"), false).unwrap());
        assert_eq!(list_open(&c).unwrap()[0].due_at.as_deref(), Some("2026-08-01"));
        assert!(update(&c, t.id, None, None, true).unwrap());
        assert_eq!(list_open(&c).unwrap()[0].due_at, None);
        assert!(update(&c, t.id, Some("  "), None, false).is_err(), "빈 내용은 안 된다");
        assert!(!update(&c, 999, Some("x"), None, false).unwrap());

        // 완료 → 되돌리기 → 다시 열림(완료 시각 없음). 열린 걸 되돌리면 false
        complete(&c, t.id).unwrap();
        assert!(reopen(&c, t.id).unwrap());
        let open = list_open(&c).unwrap();
        assert_eq!((open[0].status.as_str(), open[0].completed_at.as_deref()), ("open", None));
        assert!(!reopen(&c, t.id).unwrap());

        let u = add(&c, "청소", None).unwrap();
        complete(&c, u.id).unwrap();
        assert_eq!(delete(&c, &[t.id, u.id, 999]).unwrap(), 2, "열린 것·완료한 것 모두, 없는 id 는 세지 않는다");
        assert!(list_open(&c).unwrap().is_empty() && list_done(&c).unwrap().is_empty());
    }

    #[test]
    fn open_list_has_no_cap() {
        // 예전엔 20개에서 잘렸다 — 마감 없는 오래된 것부터 안 보였다
        let c = setup();
        for i in 0..25 {
            add(&c, &format!("할 일 {i}"), None).unwrap();
        }
        let open = list_open(&c).unwrap();
        assert_eq!(open.len(), 25);
        assert!(open.iter().any(|t| t.content == "할 일 0"), "가장 오래된 것도 나온다");
        assert_eq!(list_done(&c).unwrap().len(), 0);
    }

    #[test]
    fn groups_attach_to_many_and_clear() {
        let c = setup();
        let a = add(&c, "가", None).unwrap();
        let b = add(&c, "나", None).unwrap();
        assert_eq!(a.group_name, None);
        assert_eq!(set_group(&c, &[a.id, b.id, 999], Some("  집\n 안  일 ")).unwrap(), 2, "없는 id 는 세지 않는다");
        assert!(list_open(&c).unwrap().iter().all(|t| t.group_name.as_deref() == Some("집 안 일")), "공백은 한 칸으로");
        complete(&c, a.id).unwrap();
        assert_eq!(list_done(&c).unwrap()[0].group_name.as_deref(), Some("집 안 일"), "완료해도 묶음은 남는다");
        assert_eq!(set_group(&c, &[a.id], Some("  ")).unwrap(), 1);
        assert_eq!(list_done(&c).unwrap()[0].group_name, None, "빈 글은 묶음 없음");
        set_group(&c, &[b.id], None).unwrap();
        assert_eq!(list_open(&c).unwrap()[0].group_name, None);
    }

    #[test]
    fn reminder_groups_one_record_each_and_the_later_one_wins() {
        let c = setup();
        let s = |v: &[&str]| v.iter().map(|x| x.to_string()).collect::<Vec<_>>();
        assert_eq!(set_rem_group(&c, &s(&["E1", "E2", "E1", ""]), Some("  집\n 안 ")).unwrap(), 2, "빈 id 는 건너뛰고 같은 것은 한 번");
        let g = rem_groups(&c).unwrap();
        assert_eq!((g["E1"].as_str(), g["E2"].as_str(), g.len()), ("집 안", "집 안", 2));
        let keys = crate::db::settings::with_prefix(&c, crate::db::REM_GROUP_PREFIX).unwrap();
        assert_eq!(keys.len(), 2);
        assert!(keys.iter().all(|(k, _)| !k.contains("E1") && !k.contains("E2") && !k.contains("집")), "키엔 미리 알림·묶음이 없다");
        // 다시 붙이면 그 기록을 바꾼다(새 키 없음)
        set_rem_group(&c, &s(&["E1"]), Some("장보기")).unwrap();
        assert_eq!(crate::db::settings::with_prefix(&c, crate::db::REM_GROUP_PREFIX).unwrap().len(), 2);
        assert_eq!(rem_groups(&c).unwrap()["E1"], "장보기");
        // 두 기기가 같은 미리 알림에 따로 붙인 기록 — 나중 것, 다시 붙일 때 하나로
        crate::db::settings::set(&c, "rem_group:zz", r#"{"ext":"E2","group":"나중","at":"2999-01-01 00:00:00.000"}"#).unwrap();
        crate::db::settings::set(&c, "rem_group:aa", r#"{"ext":"E2","group":"먼저","at":"2000-01-01 00:00:00.000"}"#).unwrap();
        crate::db::settings::set(&c, "rem_group:bad", "망가진 값").unwrap();
        assert_eq!(rem_groups(&c).unwrap()["E2"], "나중");
        set_rem_group(&c, &s(&["E2"]), Some("다시")).unwrap();
        let e2 = crate::db::settings::with_prefix(&c, crate::db::REM_GROUP_PREFIX).unwrap().into_iter().filter(|(_, v)| v.contains("\"E2\"")).count();
        assert_eq!((e2, rem_groups(&c).unwrap()["E2"].as_str()), (1, "다시"));
        // 빼면 그 미리 알림의 기록이 다 지워진다(목록 이름으로 돌아간다)
        set_rem_group(&c, &s(&["E2"]), None).unwrap();
        set_rem_group(&c, &s(&["E1"]), Some(" ")).unwrap();
        assert!(rem_groups(&c).unwrap().is_empty());
        assert_eq!(crate::db::settings::with_prefix(&c, crate::db::REM_GROUP_PREFIX).unwrap().len(), 1, "망가진 값만 남는다");
    }

    #[test]
    fn open_list_orders_by_due_date() {
        let c = setup();
        add(&c, "나중", Some("2026-12-31")).unwrap();
        add(&c, "먼저", Some("2026-07-11")).unwrap();
        let open = list_open(&c).unwrap();
        assert_eq!(open[0].content, "먼저"); // 마감 임박이 위로
    }
}
