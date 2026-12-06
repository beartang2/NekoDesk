//! settings 테이블 접근 (key-value). 순수 함수.

use crate::error::AppResult;
use rusqlite::{params, Connection};

/// upsert: 있으면 갱신, 없으면 삽입.
pub fn set(conn: &Connection, key: &str, value: &str) -> AppResult<()> {
    conn.execute(
        "INSERT INTO settings (key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')",
        params![key, value],
    )?;
    Ok(())
}

/// 없으면 None (에러 아님).
pub fn get(conn: &Connection, key: &str) -> AppResult<Option<String>> {
    match conn.query_row(
        "SELECT value FROM settings WHERE key = ?1",
        params![key],
        |row| row.get::<_, String>(0),
    ) {
        Ok(v) => Ok(Some(v)),
        Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
        Err(e) => Err(e.into()),
    }
}

/// 접두로 시작하는 키와 값(키 차례). 산책 기록(`walk:<id>`)을 한 번에 읽는다
pub fn with_prefix(conn: &Connection, prefix: &str) -> AppResult<Vec<(String, String)>> {
    let mut stmt = conn.prepare("SELECT key, value FROM settings WHERE substr(key, 1, length(?1)) = ?1 ORDER BY key")?;
    let rows = stmt.query_map(params![prefix], |r| Ok((r.get(0)?, r.get(1)?)))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// 키 하나를 지운다(맞추는 키면 트리거가 지움 표시를 남긴다)
pub fn delete(conn: &Connection, key: &str) -> AppResult<()> {
    conn.execute("DELETE FROM settings WHERE key = ?1", params![key])?;
    Ok(())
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
    fn get_missing_is_none() {
        let c = setup();
        assert_eq!(get(&c, "없는키").unwrap(), None);
    }

    #[test]
    fn set_then_get_roundtrip() {
        let c = setup();
        set(&c, "theme", "dark").unwrap();
        assert_eq!(get(&c, "theme").unwrap().as_deref(), Some("dark"));
    }

    #[test]
    fn reads_by_prefix_and_deletes() {
        let c = setup();
        set(&c, "walk:2", "b").unwrap();
        set(&c, "walk:1", "a").unwrap();
        set(&c, "walkman", "x").unwrap();
        set(&c, "theme", "dark").unwrap();
        assert_eq!(with_prefix(&c, "walk:").unwrap(), [("walk:1".into(), "a".into()), ("walk:2".into(), "b".into())]);
        delete(&c, "walk:1").unwrap();
        assert_eq!(with_prefix(&c, "walk:").unwrap().len(), 1);
        assert_eq!(get(&c, "theme").unwrap().as_deref(), Some("dark"));
    }

    #[test]
    fn set_upserts() {
        let c = setup();
        set(&c, "k", "v1").unwrap();
        set(&c, "k", "v2").unwrap();
        assert_eq!(get(&c, "k").unwrap().as_deref(), Some("v2"));
    }
}
