//! 애플 캘린더·미리 알림으로 옮긴 자체 일정·할 일(docs/neko-apple-calendar.md §5.2, 마이그레이션 23).
//! 옮긴 줄은 지우지 않고 `moved_to`(애플 쪽 id)·`moved_at`(ms)을 적어 목록에서 숨긴다(events::list·todos::list_*). 되돌리면 표시를
//! 지우고, 30일이 지나면 줄을 지운다(지움은 동기화로 다른 기기에도 간다).

use crate::error::AppResult;
use rusqlite::{params, Connection};
use serde::Serialize;

/// 옮길 수 있는 표: 일정·할 일
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Event,
    Todo,
}

impl Kind {
    pub fn parse(s: &str) -> Option<Kind> {
        match s {
            "event" => Some(Kind::Event),
            "todo" => Some(Kind::Todo),
            _ => None,
        }
    }
    fn table(self) -> &'static str {
        match self {
            Kind::Event => "events",
            Kind::Todo => "todos",
        }
    }
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Moved {
    pub id: i64,
    pub to: String,
    pub at: i64,
}

/// 옮겼다고 적는다. 이미 옮긴 줄은 건드리지 않는다(두 번 옮기지 않게). 적었으면 true
pub fn mark(conn: &Connection, kind: Kind, id: i64, to: &str, at: i64) -> AppResult<bool> {
    let sql = format!("UPDATE {} SET moved_to = ?2, moved_at = ?3 WHERE id = ?1 AND moved_to IS NULL", kind.table());
    Ok(conn.execute(&sql, params![id, to, at])? > 0)
}

/// 되돌리기: 표시를 지워 다시 보이게
pub fn unmark(conn: &Connection, kind: Kind, id: i64) -> AppResult<bool> {
    let sql = format!("UPDATE {} SET moved_to = NULL, moved_at = NULL WHERE id = ?1 AND moved_to IS NOT NULL", kind.table());
    Ok(conn.execute(&sql, params![id])? > 0)
}

/// 옮긴 줄(최근 것부터)
pub fn list(conn: &Connection, kind: Kind) -> AppResult<Vec<Moved>> {
    let sql = format!("SELECT id, moved_to, moved_at FROM {} WHERE moved_to IS NOT NULL ORDER BY moved_at DESC", kind.table());
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map([], |r| Ok(Moved { id: r.get(0)?, to: r.get(1)?, at: r.get::<_, Option<i64>>(2)?.unwrap_or(0) }))?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

/// `before`(ms)보다 먼저 옮긴 줄을 지운다(되돌릴 수 있는 30일이 지났다). 지운 수
pub fn prune(conn: &Connection, before: i64) -> AppResult<usize> {
    let mut n = 0;
    for kind in [Kind::Event, Kind::Todo] {
        n += conn.execute(&format!("DELETE FROM {} WHERE moved_to IS NOT NULL AND moved_at < ?1", kind.table()), params![before])?;
    }
    Ok(n)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn moved_rows_hide_come_back_and_expire() {
        let c = Connection::open_in_memory().unwrap();
        crate::db::init_schema(&c).unwrap();
        let ev = crate::db::events::add(&c, "병원", "2099-12-02 10:00", None).unwrap();
        let todo = crate::db::todos::add(&c, "우유", None).unwrap();
        assert!(mark(&c, Kind::Event, ev.id, "eid@1", 1_000).unwrap());
        assert!(!mark(&c, Kind::Event, ev.id, "다시", 2_000).unwrap()); // 두 번 옮기지 않는다
        assert!(mark(&c, Kind::Todo, todo.id, "rid", 5_000).unwrap());
        // 목록에서 숨는다
        assert!(crate::db::events::list(&c, crate::db::events::Range::All).unwrap().is_empty());
        assert!(crate::db::todos::list_open(&c).unwrap().is_empty());
        assert_eq!(list(&c, Kind::Event).unwrap(), [Moved { id: ev.id, to: "eid@1".into(), at: 1_000 }]);
        // 되돌리면 다시 보인다
        assert!(unmark(&c, Kind::Event, ev.id).unwrap());
        assert_eq!(crate::db::events::list(&c, crate::db::events::Range::All).unwrap().len(), 1);
        // 30일이 지난 옮긴 줄만 지운다
        assert_eq!(prune(&c, 3_000).unwrap(), 0);
        assert_eq!(prune(&c, 6_000).unwrap(), 1);
        assert!(list(&c, Kind::Todo).unwrap().is_empty());
        assert_eq!(crate::db::events::list(&c, crate::db::events::Range::All).unwrap().len(), 1);
        assert_eq!(Kind::parse("todo"), Some(Kind::Todo));
        assert_eq!(Kind::parse("x"), None);
    }
}
