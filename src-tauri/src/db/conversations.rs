//! conversation_messages 테이블 접근. 세션별 최근 N개만 유지한다.

use crate::db::models::ConversationMessage;
use crate::error::AppResult;
use rusqlite::{params, Connection};

/// 세션당 보관할 최대 메시지 수. 초과분은 저장할 때마다 잘라낸다.
///
/// 예전엔 40개라 스무 번쯤 주고받으면 앞부분이 소리 없이 지워졌다. 글은 주고받기
/// 한 번에 1KB 남짓이라 5000개여도 세션당 5MB 안팎이다. 화면은 최근 것부터 나눠 그리고
/// (ChatMessages), 모델에는 자동 요약 뒤쪽만 가서 길어도 무겁지 않다.
const MAX_PER_SESSION: i64 = 5000;

const COLS: &str = "id, session_id, role, content, created_at, attachments, meta";

pub fn save(
    conn: &Connection,
    session_id: &str,
    role: &str,
    content: &str,
    attachments: Option<&str>,
    meta: Option<&str>,
) -> AppResult<()> {
    conn.execute(
        "INSERT INTO conversation_messages (session_id, role, content, attachments, meta)
         VALUES (?1, ?2, ?3, ?4, ?5)",
        params![session_id, role, content, attachments, meta],
    )?;
    trim(conn, session_id)
}

/// 사용자 말 한 칸의 글·첨부를 바꾼다: 그 세션의 사용자 말 중 첨부가 before 와 같은 마지막 칸(가계부 캡쳐를 적은 뒤 그림을 한 줄로 —
/// docs/neko-ledger.md §4). 바꿨으면 true. 트리거가 그 말을 다시 올릴 거리로 찍고, 고침을 받는 서버면 다른 기기의 칸도 바뀐다
/// (docs/neko-sync.md §2.3)
pub fn replace_user(conn: &Connection, session_id: &str, before: &str, content: &str, attachments: Option<&str>) -> AppResult<bool> {
    let n = conn.execute(
        "UPDATE conversation_messages SET content = ?3, attachments = ?4 WHERE id = (
             SELECT id FROM conversation_messages WHERE session_id = ?1 AND role = 'user' AND attachments = ?2 ORDER BY id DESC LIMIT 1)",
        params![session_id, before, content, attachments],
    )?;
    Ok(n > 0)
}

/// 세션당 최근 MAX_PER_SESSION 개만 남긴다. "최근"은 불러오는 순서(ts, 기기, id)로 — 다른 기기에서 늦게 받은
/// 옛 메시지가 id 만 커서 남는 일이 없다. 동기화로 받은 뒤에도 부른다(crate::sync).
pub fn trim(conn: &Connection, session_id: &str) -> AppResult<()> {
    let n: i64 = conn.query_row(
        "SELECT count(*) FROM conversation_messages WHERE session_id = ?1",
        params![session_id],
        |r| r.get(0),
    )?;
    if n <= MAX_PER_SESSION {
        return Ok(());
    }
    conn.execute(
        "DELETE FROM conversation_messages WHERE session_id = ?1 AND id NOT IN (
             SELECT c.id FROM conversation_messages c
             LEFT JOIN sync_meta s ON s.coll = 'msg' AND s.local_key = CAST(c.id AS TEXT)
             WHERE c.session_id = ?1 ORDER BY s.ts DESC, s.device DESC, c.id DESC LIMIT ?2
         )",
        params![session_id, MAX_PER_SESSION],
    )?;
    Ok(())
}

/// 동기화 순서(ts, 기기, id)로 — 두 기기가 따로 쓴 말은 시각순으로 섞인다(docs/neko-sync.md §2.3).
/// 한 기기 안에선 id 순서와 같다.
pub fn load(conn: &Connection, session_id: &str) -> AppResult<Vec<ConversationMessage>> {
    let cols = COLS.split(", ").map(|c| format!("c.{c}")).collect::<Vec<_>>().join(", ");
    let sql = format!(
        "SELECT {cols} FROM conversation_messages c
         LEFT JOIN sync_meta s ON s.coll = 'msg' AND s.local_key = CAST(c.id AS TEXT)
         WHERE c.session_id = ?1 ORDER BY s.ts, s.device, c.id"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params![session_id], |r| ConversationMessage::try_from(r))?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

/// 하루 마무리 정리(docs/neko-day-close.md §2.2)가 읽는 한 줄: 누가·무슨 글·언제(DB 꼴 UTC). meta·첨부는 안 나간다
#[derive(Debug, serde::Serialize, PartialEq)]
pub struct DayLine {
    pub role: String,
    pub content: String,
    pub created_at: String,
}

/// 사용자가 보관한 세션 id 들(SQL 부분 글) — 같이 쓰는 설정 `session_org` 의 archived(대화 목록 정리, src/stores/sessionOrg.ts).
/// 보관한 대화는 다시 꺼내기 전까지 네코에게 안 간다: 대화 찾기 도구·하루 마무리 재료에서 뺀다. 값이 없거나 깨졌으면 빈 목록
const ARCHIVED: &str = "(SELECT value FROM json_each((SELECT COALESCE(CASE WHEN json_valid(value) THEN CASE json_type(value, '$.archived')
     WHEN 'array' THEN json_extract(value, '$.archived') END END, '[]') FROM settings WHERE key = 'session_org')))";

/// `from` 이상 `to` 미만(DB 꼴 "YYYY-MM-DD HH:MM:SS", UTC)에 쓴 사용자 말·네코 답을 세션 가리지 않고 시각순으로, 최근 `max` 개.
/// 앱이 쓴 칸(meta 의 byApp — 아침 브리핑·산책 일지·끝말잇기·하루 마무리)과 보관한 세션은 뺀다
pub fn between(conn: &Connection, from: &str, to: &str, max: usize) -> AppResult<Vec<DayLine>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT role, content, created_at, meta FROM conversation_messages
         WHERE created_at >= ?1 AND created_at < ?2 AND role IN ('user', 'assistant') AND session_id NOT IN {ARCHIVED}
         ORDER BY created_at, id"
    ))?;
    let rows = stmt.query_map(params![from, to], |r| {
        Ok((DayLine { role: r.get(0)?, content: r.get(1)?, created_at: r.get(2)? }, r.get::<_, Option<String>>(3)?))
    })?;
    let mut out = Vec::new();
    for row in rows {
        let (line, meta) = row?;
        let by_app = meta
            .and_then(|m| serde_json::from_str::<serde_json::Value>(&m).ok())
            .is_some_and(|v| v.get("byApp").is_some_and(|b| !b.is_null()));
        if !by_app {
            out.push(line);
        }
    }
    let skip = out.len().saturating_sub(max);
    Ok(out.split_off(skip))
}

// ── 대화 검색 ─────────────────────────────────────────────────────────────────
// 세션을 가리지 않고 낱말로 찾는다(사용자의 검색 칸, 네코의 대화 찾기 도구). 색인을 따로 두지 않고 기억 검색(memories.rs)처럼
// LIKE 로 훑는다: FTS5 는 한국어 두 글자 낱말을 못 잡고(그 파일 머리말), 색인이 없으니 지운 대화·동기화로 받은 대화가 저절로 맞는다.
// 글은 암호화된 DB 안에만 있고 밖에 따로 남는 것이 없다. 검색어·결과는 로그에 적지 않는다.

/// 찾은 메시지 하나. 글 전체가 아니라 맞은 곳 둘레의 조각만 나간다
#[derive(Debug, serde::Serialize, PartialEq)]
pub struct SearchHit {
    pub session_id: String,
    /// 그 세션을 불러온 순서(load)에서 몇 번째 메시지인가(0부터) — 화면이 그 자리로 간다
    pub index: i64,
    pub role: String,
    pub created_at: String,
    pub snippet: String,
    /// 사용자가 보관한 세션의 말(사용자 검색 칸에만 나온다 — 표시를 단다)
    pub archived: bool,
}

/// 검색 칸·도구가 받은 글 → 검색어. 띄어 쓴 낱말을 그대로 쓰고(사용자가 친 말을 불용어로 버리지 않는다), 조사를 뗀 꼴도 같이 찾는다
/// (terms::extract — "회의를" 로 쳐도 "회의가" 를 찾게). 한 글자 낱말은 너무 많이 맞아 빼되, 그것뿐이면 그대로 찾는다
pub fn search_terms(query: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let words = query.split_whitespace().map(str::to_lowercase).filter(|w| w.chars().count() >= 2);
    for term in words.chain(crate::db::terms::extract(query)) {
        if !out.contains(&term) {
            out.push(term);
        }
    }
    if out.is_empty() && !query.trim().is_empty() {
        out.push(query.trim().to_lowercase());
    }
    out.truncate(8);
    out
}

/// 조각의 길이(글자): 맞은 곳 앞과 뒤
const SNIPPET_BEFORE: usize = 30;
const SNIPPET_AFTER: usize = 110;

/// 검색어 가운데 **하나라도** 든 사용자 말·네코 답을, 많이 맞은 순 → 최근 순으로 `limit` 개. 찾는 것은 말풍선의 글(content)이다 —
/// 도구 결과·첨부·그림(meta, attachments)은 안 찾는다(크고, 화면에 보이는 글이 아니다). 보관한 세션은 `with_archived`(사용자 검색 칸)일 때만
pub fn search(conn: &Connection, terms: &[String], limit: usize, with_archived: bool) -> AppResult<Vec<SearchHit>> {
    if terms.is_empty() || limit == 0 {
        return Ok(Vec::new());
    }
    let like = terms.iter().map(|_| "content LIKE ? ESCAPE '\\'").collect::<Vec<_>>();
    let sql = format!(
        "SELECT id, session_id, role, content, created_at, session_id IN {ARCHIVED} FROM conversation_messages
         WHERE role IN ('user', 'assistant') AND ({}){}
         ORDER BY ({}) DESC, created_at DESC, id DESC LIMIT ?",
        like.join(" OR "),
        if with_archived { String::new() } else { format!(" AND session_id NOT IN {ARCHIVED}") },
        like.iter().map(|l| format!("({l})")).collect::<Vec<_>>().join(" + "),
    );
    let patterns: Vec<String> = terms
        .iter()
        .map(|t| format!("%{}%", t.replace('\\', "\\\\").replace('%', "\\%").replace('_', "\\_")))
        .collect();
    let limit = limit as i64;
    let mut values: Vec<&dyn rusqlite::ToSql> = patterns.iter().chain(patterns.iter()).map(|p| p as &dyn rusqlite::ToSql).collect();
    values.push(&limit);
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(values.as_slice(), |r| {
        Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, String>(3)?, r.get::<_, String>(4)?, r.get::<_, bool>(5)?))
    })?;
    let found = rows.collect::<rusqlite::Result<Vec<_>>>()?;

    // 세션마다 불러오는 순서를 한 번만 읽어 자리(index)를 단다
    let mut order: std::collections::HashMap<String, Vec<i64>> = std::collections::HashMap::new();
    let mut out = Vec::with_capacity(found.len());
    for (id, session_id, role, content, created_at, archived) in found {
        if !order.contains_key(&session_id) {
            let mut ids = conn.prepare(
                "SELECT c.id FROM conversation_messages c
                 LEFT JOIN sync_meta s ON s.coll = 'msg' AND s.local_key = CAST(c.id AS TEXT)
                 WHERE c.session_id = ?1 ORDER BY s.ts, s.device, c.id",
            )?;
            let list = ids.query_map(params![session_id], |r| r.get::<_, i64>(0))?.collect::<rusqlite::Result<Vec<_>>>()?;
            order.insert(session_id.clone(), list);
        }
        let index = order[&session_id].iter().position(|x| *x == id).unwrap_or(0) as i64;
        out.push(SearchHit { snippet: snippet(&content, terms), session_id, index, role, created_at, archived });
    }
    Ok(out)
}

/// 글에서 검색어가 처음 나오는 곳 둘레를 잘라 한 줄로. 영문은 대소문자를 안 가린다(LIKE 와 같게)
fn snippet(content: &str, terms: &[String]) -> String {
    let chars: Vec<char> = content.chars().collect();
    let lower: Vec<char> = chars.iter().map(|c| c.to_ascii_lowercase()).collect();
    let at = terms
        .iter()
        .filter_map(|t| {
            let needle: Vec<char> = t.chars().map(|c| c.to_ascii_lowercase()).collect();
            if needle.is_empty() || needle.len() > lower.len() {
                return None;
            }
            (0..=lower.len() - needle.len()).find(|&i| lower[i..i + needle.len()] == needle[..])
        })
        .min()
        .unwrap_or(0);
    let from = at.saturating_sub(SNIPPET_BEFORE);
    let to = (at + SNIPPET_AFTER).min(chars.len());
    let cut: String = chars[from..to].iter().collect();
    let line = cut.split_whitespace().collect::<Vec<_>>().join(" ");
    format!("{}{}{}", if from > 0 { "…" } else { "" }, line, if to < chars.len() { "…" } else { "" })
}

pub fn delete(conn: &Connection, session_id: &str) -> AppResult<()> {
    conn.execute(
        "DELETE FROM conversation_messages WHERE session_id = ?1",
        params![session_id],
    )?;
    Ok(())
}

/// 마지막 메시지가 `days` 일보다 오래된 세션을 통째로 지우고 그 id 를 돌려준다. `keep`(지금 열린 세션)은
/// 빼고. 메시지가 하나도 없는 세션은 언제 썼는지 몰라서 걸리지 않는다.
pub fn prune(conn: &Connection, days: u32, keep: &[String]) -> AppResult<Vec<String>> {
    let mut stmt = conn.prepare(
        "SELECT session_id FROM conversation_messages GROUP BY session_id
         HAVING MAX(created_at) < datetime('now', ?1)",
    )?;
    let old = stmt.query_map(params![format!("-{days} days")], |r| r.get::<_, String>(0))?;
    let gone: Vec<String> = old.collect::<Result<Vec<_>, _>>()?.into_iter().filter(|id| !keep.contains(id)).collect();
    for id in &gone {
        delete(conn, id)?;
    }
    Ok(gone)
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
    fn replace_user_changes_only_the_matching_user_message() {
        let c = setup();
        let pic = r#"[{"name":"a.png","dataUrl":"data:image/png;base64,AA"}]"#;
        save(&c, "s1", "user", "적어 줘", Some(pic), None).unwrap();
        save(&c, "s2", "user", "다른 세션", Some(pic), None).unwrap();
        assert!(replace_user(&c, "s1", pic, "적어 줘\n\n[줄]", None).unwrap());
        let m = &load(&c, "s1").unwrap()[0];
        assert_eq!((m.content.as_str(), m.attachments.as_deref()), ("적어 줘\n\n[줄]", None));
        assert_eq!(load(&c, "s2").unwrap()[0].attachments.as_deref(), Some(pic));
        assert!(!replace_user(&c, "s1", pic, "x", None).unwrap()); // 이미 바뀌었으면 없다
    }

    #[test]
    fn save_load_roundtrip_in_order() {
        let c = setup();
        save(&c, "s1", "user", "안녕", None, None).unwrap();
        save(&c, "s1", "assistant", "반가워 🐱", None, None).unwrap();
        let msgs = load(&c, "s1").unwrap();
        assert_eq!(msgs.len(), 2);
        assert_eq!(msgs[0].content, "안녕"); // id ASC
        assert_eq!(msgs[1].role, "assistant");
    }

    #[test]
    fn between_reads_the_day_across_sessions_without_app_records() {
        let c = setup();
        let at = |id: i64, t: &str| c.execute("UPDATE conversation_messages SET created_at = ?1 WHERE id = ?2", params![t, id]).unwrap();
        save(&c, "s1", "user", "어제 말", None, None).unwrap();
        at(1, "2026-12-04 18:00:00");
        save(&c, "s1", "user", "오늘 말", Some(r#"[{"name":"a.png"}]"#), None).unwrap();
        at(2, "2026-12-04 20:00:00");
        save(&c, "s2", "assistant", "다른 대화의 답", None, Some(r#"{"steps":[{"tool":"fs.read"}]}"#)).unwrap();
        at(3, "2026-12-05 01:00:00");
        save(&c, "s1", "assistant", "산책 다녀왔어", None, Some(r#"{"byApp":"산책 일지"}"#)).unwrap();
        at(4, "2026-12-05 02:00:00");
        save(&c, "s1", "assistant", "내일 말", None, None).unwrap();
        at(5, "2026-12-05 19:00:00");

        let day = between(&c, "2026-12-04 19:00:00", "2026-12-05 19:00:00", 10).unwrap();
        assert_eq!(day.iter().map(|l| l.content.as_str()).collect::<Vec<_>>(), ["오늘 말", "다른 대화의 답"]);
        assert_eq!(day[1], DayLine { role: "assistant".into(), content: "다른 대화의 답".into(), created_at: "2026-12-05 01:00:00".into() });
        // 상한이면 최근 것만
        let last = between(&c, "2026-12-04 00:00:00", "2026-12-06 00:00:00", 2).unwrap();
        assert_eq!(last.iter().map(|l| l.content.as_str()).collect::<Vec<_>>(), ["다른 대화의 답", "내일 말"]);
    }

    #[test]
    fn keeps_attachments_with_the_message() {
        // 껐다 켠 뒤에도 붙였던 이미지가 미리보기로 남아야 한다.
        let c = setup();
        let json = r#"[{"name":"cat.png","type":"image/png","size":1234,"dataUrl":"data:image/png;base64,AA"}]"#;
        save(&c, "s1", "user", "이거 뭐야", Some(json), None).unwrap();
        save(&c, "s1", "assistant", "고양이야", None, None).unwrap();

        let msgs = load(&c, "s1").unwrap();
        assert_eq!(msgs[0].attachments.as_deref(), Some(json));
        assert_eq!(msgs[1].attachments, None);
    }

    #[test]
    fn trims_to_max_per_session() {
        let c = setup();
        let total = MAX_PER_SESSION + 10;
        for i in 0..total {
            save(&c, "s1", "user", &format!("m{i}"), None, None).unwrap();
        }
        let msgs = load(&c, "s1").unwrap();
        assert_eq!(msgs.len(), MAX_PER_SESSION as usize);
        assert_eq!(msgs.last().unwrap().content, format!("m{}", total - 1)); // 최신은 남는다
    }

    #[test]
    fn keeps_meta_with_the_message() {
        // 다시 열어도 도구 기록이 남아야 한다.
        let c = setup();
        let meta = r#"{"steps":[{"tool":"web.search"}]}"#;
        save(&c, "s1", "assistant", "찾았어", None, Some(meta)).unwrap();
        assert_eq!(load(&c, "s1").unwrap()[0].meta.as_deref(), Some(meta));
    }

    #[test]
    fn prunes_sessions_whose_last_message_is_old() {
        let c = setup();
        let at = |s: &str, ago: &str| {
            c.execute(
                "INSERT INTO conversation_messages (session_id, role, content, created_at) VALUES (?1, 'user', 'x', datetime('now', ?2))",
                params![s, ago],
            )
            .unwrap();
        };
        at("old", "-40 days");
        at("old", "-31 days");
        at("revived", "-60 days"); // 옛날에 시작했어도 어제 썼으면 남는다
        at("revived", "-1 days");
        at("open", "-95 days"); // 지금 열린 세션
        at("fresh", "-0 days");
        let gone = prune(&c, 30, &["open".to_string()]).unwrap();
        assert_eq!(gone, vec!["old".to_string()]);
        assert!(load(&c, "old").unwrap().is_empty());
        assert_eq!(load(&c, "revived").unwrap().len(), 2);
        assert_eq!(load(&c, "open").unwrap().len(), 1);
        assert_eq!(prune(&c, 90, &[]).unwrap(), vec!["open".to_string()]);
    }

    #[test]
    fn sessions_are_isolated() {
        let c = setup();
        save(&c, "a", "user", "x", None, None).unwrap();
        save(&c, "b", "user", "y", None, None).unwrap();
        delete(&c, "a").unwrap();
        assert!(load(&c, "a").unwrap().is_empty());
        assert_eq!(load(&c, "b").unwrap().len(), 1);
    }

    fn terms(list: &[&str]) -> Vec<String> {
        list.iter().map(|s| (*s).to_owned()).collect()
    }

    /// 세션을 가리지 않고 찾고, 그 세션에서 몇 번째 메시지인지와 맞은 곳 둘레의 조각을 준다
    #[test]
    fn search_finds_across_sessions_with_position_and_snippet() {
        let c = setup();
        save(&c, "s1", "user", "안녕", None, None).unwrap();
        save(&c, "s1", "assistant", &format!("{} 고양이 사료는 하루 두 번 주면 돼. {}", "앞말 ".repeat(40), "뒷말 ".repeat(60)), None, None).unwrap();
        save(&c, "s2", "user", "회의 일정 알려 줘", None, None).unwrap();
        save(&c, "s2", "assistant", "내일 회의는 10시야", None, Some(r#"{"steps":[{"summary":"사료 검색 결과"}]}"#)).unwrap();

        let hits = search(&c, &terms(&["사료"]), 10, false).unwrap();
        assert_eq!(hits.len(), 1, "도구 결과(meta)는 안 찾는다");
        assert_eq!((hits[0].session_id.as_str(), hits[0].index, hits[0].role.as_str()), ("s1", 1, "assistant"));
        assert!(hits[0].snippet.starts_with('…') && hits[0].snippet.ends_with('…'));
        assert!(hits[0].snippet.contains("고양이 사료는 하루 두 번"));
        assert!(hits[0].snippet.chars().count() <= SNIPPET_BEFORE + SNIPPET_AFTER + 2);

        // 두 글자 한글 낱말, 여러 세션, 최근 것부터
        let hits = search(&c, &terms(&["회의"]), 10, false).unwrap();
        assert_eq!(hits.iter().map(|h| (h.session_id.as_str(), h.index)).collect::<Vec<_>>(), vec![("s2", 1), ("s2", 0)]);
        assert_eq!(hits[1].snippet, "회의 일정 알려 줘");
    }

    /// 검색어가 많이 맞은 것이 앞에 오고, 개수 상한을 지킨다. 영문은 대소문자를 안 가린다
    #[test]
    fn search_ranks_by_matched_terms_and_respects_the_limit() {
        let c = setup();
        save(&c, "s1", "user", "Rust 로 서버를 짰어", None, None).unwrap();
        save(&c, "s1", "user", "rust 서버 배포 얘기", None, None).unwrap();
        save(&c, "s1", "user", "배포는 내일", None, None).unwrap();
        let hits = search(&c, &terms(&["rust", "배포"]), 10, false).unwrap();
        assert_eq!(hits.iter().map(|h| h.index).collect::<Vec<_>>(), vec![1, 2, 0]);
        assert_eq!(search(&c, &terms(&["rust", "배포"]), 2, false).unwrap().len(), 2);
        assert!(search(&c, &terms(&["RUST"]), 10, false).unwrap()[0].snippet.to_lowercase().contains("rust"));
        assert!(search(&c, &[], 10, false).unwrap().is_empty());
    }

    /// 친 낱말은 불용어여도 그대로 찾고, 조사를 뗀 꼴을 더한다. 한 글자뿐이면 그것으로 찾는다
    #[test]
    fn search_terms_keep_typed_words_and_add_stems() {
        assert_eq!(search_terms("어제  회의를"), terms(&["어제", "회의를", "회의"]));
        assert_eq!(search_terms("Rust"), terms(&["rust"]));
        assert_eq!(search_terms("똥"), terms(&["똥"]));
        assert!(search_terms("   ").is_empty());
        assert!(search_terms(&"낱말 ".repeat(30)).len() <= 8);
    }

    /// 와일드카드는 글자 그대로 찾는다. 지운 세션은 안 나온다(색인이 따로 없다)
    #[test]
    fn search_treats_wildcards_literally_and_forgets_deleted_sessions() {
        let c = setup();
        save(&c, "s1", "user", "할인 50% 쿠폰", None, None).unwrap();
        save(&c, "s2", "user", "그냥 글", None, None).unwrap();
        assert_eq!(search(&c, &terms(&["%"]), 10, false).unwrap().len(), 1);
        assert!(search(&c, &terms(&["_"]), 10, false).unwrap().is_empty());
        delete(&c, "s1").unwrap();
        assert!(search(&c, &terms(&["쿠폰"]), 10, false).unwrap().is_empty());
    }

    /// 보관한 세션(설정 session_org 의 archived)은 네코의 대화 찾기·하루 마무리에서 빠지고, 사용자 검색 칸에는 표시와 함께 나온다.
    /// 값이 깨졌거나 꼴이 틀리면 아무것도 안 뺀다
    #[test]
    fn archived_sessions_stay_out_of_what_neko_reads() {
        let c = setup();
        save(&c, "keep", "user", "사료 얘기", None, None).unwrap();
        save(&c, "box", "user", "사료 비밀", None, None).unwrap();
        let org = |v: &str| crate::db::settings::set(&c, "session_org", v).unwrap();
        let found = |with: bool| search(&c, &terms(&["사료"]), 10, with).unwrap().into_iter().map(|h| (h.session_id, h.archived)).collect::<Vec<_>>();
        let day = || between(&c, "2000-01-01 00:00:00", "2999-01-01 00:00:00", 10).unwrap().into_iter().map(|l| l.content).collect::<Vec<_>>();
        org(r#"{"archived":["box"],"pins":[]}"#);
        assert_eq!(found(false), [("keep".to_string(), false)]);
        assert_eq!(found(true).len(), 2);
        assert!(found(true).contains(&("box".to_string(), true)));
        assert_eq!(day(), ["사료 얘기"]);
        for bad in ["깨진 글", r#"{"archived":"box"}"#, "{}"] {
            org(bad);
            assert_eq!((found(false).len(), day().len()), (2, 2), "{bad}");
        }
    }
}
