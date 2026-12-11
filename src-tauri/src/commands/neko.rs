//! 네코 기록(실험·산책 일지·지식·일기)

use super::*;

/// 네코가 만든 HTML 실험 본문을 맡기고 표를 받는다 — 화면이 `nekoexp://localhost/<표>` 를 sandbox 틀로 띄운다(exp_view)
#[tauri::command(async)]
pub fn exp_stage(html: String) -> Result<String, AppError> {
    crate::exp_view::stage(html)
}

/// 실험 탭의 HTML 실험 본문(`proghtml:<선물 id>`)을 지운다 — 그 접두의 키만(선물을 버릴 때)
#[tauri::command(async)]
pub fn prog_html_remove(db: State<'_, DbState>, id: String) -> Result<(), AppError> {
    let conn = db.0.lock()?;
    crate::db::settings::delete(&conn, &format!("{}{id}", crate::db::PROG_HTML_PREFIX))?;
    crate::sync::run::kick();
    Ok(())
}

/// 산책 기록(`walk:<id>`)을 한 번에 읽는다 — 그 접두만 받는다(다른 설정을 접두로 훑지 못하게)
#[tauri::command(async)]
pub fn walk_log_list(db: State<'_, DbState>) -> Result<Vec<String>, AppError> {
    let conn = db.0.lock()?;
    Ok(crate::db::settings::with_prefix(&conn, crate::db::WALK_PREFIX)?.into_iter().map(|(_, v)| v).collect())
}

/// 산책 기록 한 건을 지운다(상한) — 그 접두의 키만
#[tauri::command(async)]
pub fn walk_log_remove(db: State<'_, DbState>, key: String) -> Result<(), AppError> {
    if !key.starts_with(crate::db::WALK_PREFIX) {
        return Err(AppError::msg("산책 기록 키가 아니야"));
    }
    let conn = db.0.lock()?;
    crate::db::settings::delete(&conn, &key)?;
    crate::sync::run::kick();
    Ok(())
}

/// 지식 노트(`know:<id>`)를 한 번에 읽는다 — 그 접두만(docs/neko-knowledge.md §3)
#[tauri::command(async)]
pub fn knowledge_list(db: State<'_, DbState>) -> Result<Vec<String>, AppError> {
    let conn = db.0.lock()?;
    Ok(crate::db::settings::with_prefix(&conn, crate::db::KNOW_PREFIX)?.into_iter().map(|(_, v)| v).collect())
}

/// 지식 노트 한 장을 지운다(상한) — 그 접두의 키만
#[tauri::command(async)]
pub fn knowledge_remove(db: State<'_, DbState>, key: String) -> Result<(), AppError> {
    if !key.starts_with(crate::db::KNOW_PREFIX) {
        return Err(AppError::msg("지식 노트 키가 아니야"));
    }
    let conn = db.0.lock()?;
    crate::db::settings::delete(&conn, &key)?;
    crate::sync::run::kick();
    Ok(())
}

/// 네코 일기(`diary:YYYY-MM-DD`)를 한 번에 읽는다 — 그 접두만(docs/neko-day-close.md)
#[tauri::command(async)]
pub fn diary_list(db: State<'_, DbState>) -> Result<Vec<String>, AppError> {
    let conn = db.0.lock()?;
    Ok(crate::db::settings::with_prefix(&conn, crate::db::DIARY_PREFIX)?.into_iter().map(|(_, v)| v).collect())
}
