//! 코드 실행·실행 이력

use super::*;

/// 로컬 코드 실행. 실제 구현과 하드 게이트는 `crate::exec` 안에 있다.
#[cfg(desktop)]
#[tauri::command(async)]
pub fn code_exec(
    code: String,
    language: Option<String>,
    work_dir: Option<String>,
    approved: bool,
) -> Result<CodeExecResult, AppError> {
    crate::exec::run(&code, language.as_deref(), work_dir.as_deref(), approved)
}

// ExecHistoryItem 은 db::models 로 이동(상단 재노출).

#[tauri::command(async)]
pub fn exec_history_save(
    db: State<'_, DbState>,
    language: String,
    code: String,
    stdout: String,
    stderr: String,
    exit_code: i64,
) -> Result<(), AppError> {
    let conn = db.0.lock()?;
    crate::db::exec_history::save(&conn, &language, &code, &stdout, &stderr, exit_code)
}

#[tauri::command(async)]
pub fn exec_history_list(db: State<'_, DbState>) -> Result<Vec<ExecHistoryItem>, AppError> {
    let conn = db.0.lock()?;
    crate::db::exec_history::list(&conn)
}

#[tauri::command(async)]
pub fn exec_history_clear(db: State<'_, DbState>) -> Result<(), AppError> {
    let conn = db.0.lock()?;
    crate::db::exec_history::clear(&conn)
}
