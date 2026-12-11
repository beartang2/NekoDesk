//! 대화 기록(db::conversations 위임)

use super::*;

/// image.trace 의 선 경로를 출력 폴더에 두고 파일 이름을 돌려준다.
#[cfg(desktop)]
#[tauri::command(async)]
pub fn trace_save(name: String, json: String) -> Result<String, AppError> {
    crate::exec::save_trace(&name, &json)
}

#[tauri::command(async)]
pub fn conversation_save(
    db: State<'_, DbState>,
    session_id: String,
    role: String,
    content: String,
    attachments: Option<String>,
    meta: Option<String>,
) -> Result<(), AppError> {
    let conn = db.0.lock()?;
    crate::db::conversations::save(
        &conn,
        &session_id,
        &role,
        &content,
        attachments.as_deref(),
        meta.as_deref(),
    )?;
    crate::sync::run::kick();
    Ok(())
}

#[tauri::command(async)]
pub fn conversation_load(
    db: State<'_, DbState>,
    session_id: String,
) -> Result<Vec<ConversationMessage>, AppError> {
    let conn = db.0.lock()?;
    crate::db::conversations::load(&conn, &session_id)
}

/// 사용자 말 한 칸의 글·첨부를 바꾼다(가계부 캡쳐를 적은 뒤 그림을 한 줄로 — docs/neko-ledger.md §4). 첨부가 before 와 같은 마지막 칸
#[tauri::command(async)]
pub fn conversation_replace_user(
    db: State<'_, DbState>,
    session_id: String,
    before: String,
    content: String,
    attachments: Option<String>,
) -> Result<bool, AppError> {
    let conn = db.0.lock()?;
    let done = crate::db::conversations::replace_user(&conn, &session_id, &before, &content, attachments.as_deref())?;
    if done {
        crate::sync::run::kick();
    }
    Ok(done)
}

/// 하루 마무리 정리의 재료: 그 사이의 사용자 말·네코 답(세션 가리지 않고, 앱 기록 칸 빼고). 글·시각만(docs/neko-day-close.md §2.2)
#[tauri::command(async)]
pub fn conversation_between(
    db: State<'_, DbState>,
    from: String,
    to: String,
    max: usize,
) -> Result<Vec<crate::db::conversations::DayLine>, AppError> {
    let conn = db.0.lock()?;
    crate::db::conversations::between(&conn, &from, &to, max.min(1000))
}

/// 대화 검색: 세션을 가리지 않고 낱말로 찾아 맞은 곳 둘레의 조각을 준다(사용자의 검색 칸, 네코의 대화 찾기 도구 —
/// db::conversations::search). 검색어·결과는 로그에 남기지 않는다
#[tauri::command(async)]
pub fn conversation_search(
    db: State<'_, DbState>,
    query: String,
    limit: Option<usize>,
    archived: Option<bool>,
) -> Result<Vec<crate::db::conversations::SearchHit>, AppError> {
    let terms = crate::db::conversations::search_terms(&query);
    let conn = db.0.lock()?;
    // 보관한 대화는 사용자 검색 칸만 달라고 한다(네코의 도구는 안 받는다)
    crate::db::conversations::search(&conn, &terms, limit.unwrap_or(30).min(100), archived.unwrap_or(false))
}

#[tauri::command(async)]
pub fn conversation_delete(db: State<'_, DbState>, session_id: String) -> Result<(), AppError> {
    let conn = db.0.lock()?;
    crate::db::conversations::delete(&conn, &session_id)
}

/// 마지막으로 쓴 지 days 일 지난 세션의 대화를 지운다(keep 은 빼고). 지운 세션 id.
/// 동기화가 켜져 있으면 이번 실행에서 한 번 맞춘 뒤에만 지운다 — 다른 기기가 어제 쓴 세션을 모르고
/// 지우지 않게(docs/neko-sync.md §2.5). 그 전엔 빈 목록이고, 화면은 첫 sync-changed 에서 다시 부른다.
#[tauri::command(async)]
pub fn conversation_prune(db: State<'_, DbState>, days: u32, keep: Vec<String>) -> Result<Vec<String>, AppError> {
    let conn = db.0.lock()?;
    if crate::sync::run::prune_blocked(&conn) {
        return Ok(Vec::new());
    }
    let tx = conn.unchecked_transaction()?;
    let gone = crate::db::conversations::prune(&tx, days, &keep)?;
    crate::sync::mark_pruned(&tx, &gone, days)?;
    tx.commit()?;
    Ok(gone)
}
