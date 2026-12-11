//! 파일(files 모듈 위임)

use super::*;

// 정책 판정과 실제 I/O 는 crate::files 안에 있고 거기서 단위 테스트된다.
// 여기서는 승인된 쓰기 루트를 DB 에서 꺼내 넘겨주는 역할만 한다.

/// 사용자가 "항상 허용" 한 쓰기 루트 목록(JSON 배열 문자열).
#[cfg(desktop)]
fn write_roots(db: &State<'_, DbState>) -> Result<String, AppError> {
    let conn = db.0.lock()?;
    Ok(crate::db::settings::get(&conn, "fs_write_roots")?.unwrap_or_else(|| "[]".to_string()))
}

#[cfg(desktop)]
#[tauri::command(async)]
pub fn fs_read(
    path: String,
    offset: Option<usize>,
    limit: Option<usize>,
) -> Result<crate::files::FsReadResult, AppError> {
    crate::files::read(&path, offset, limit)
}

#[cfg(desktop)]
#[tauri::command(async)]
pub fn fs_write(
    db: State<'_, DbState>,
    path: String,
    content: String,
    approved: bool,
) -> Result<crate::files::FsWriteResult, AppError> {
    let roots = write_roots(&db)?;
    crate::files::write(&path, &content, &roots, approved)
}

#[cfg(desktop)]
#[tauri::command(async)]
pub fn fs_edit(
    db: State<'_, DbState>,
    path: String,
    old_string: String,
    new_string: String,
    replace_all: Option<bool>,
    approved: bool,
) -> Result<crate::files::FsEditResult, AppError> {
    let roots = write_roots(&db)?;
    crate::files::edit(
        &path,
        &old_string,
        &new_string,
        replace_all.unwrap_or(false),
        &roots,
        approved,
    )
}

#[cfg(desktop)]
#[tauri::command(async)]
pub fn fs_list(path: String) -> Result<Vec<crate::files::FsEntry>, AppError> {
    crate::files::list(&path)
}

#[cfg(desktop)]
#[tauri::command(async)]
pub fn fs_glob(pattern: String, base: Option<String>) -> Result<Vec<String>, AppError> {
    crate::files::glob(&pattern, base.as_deref())
}

#[cfg(desktop)]
#[tauri::command(async)]
pub fn fs_grep(
    pattern: String,
    base: Option<String>,
    glob: Option<String>,
    max_results: Option<usize>,
) -> Result<Vec<crate::files::FsGrepHit>, AppError> {
    crate::files::grep(&pattern, base.as_deref(), glob.as_deref(), max_results)
}

/// 실제로 건드리기 전에 정책만 물어본다. 프런트엔드가 확인 창을 띄울지 판단한다.
#[cfg(desktop)]
#[tauri::command(async)]
pub fn fs_check(
    db: State<'_, DbState>,
    path: String,
    write: bool,
) -> Result<crate::files::FsDecision, AppError> {
    let roots = write_roots(&db)?;
    crate::files::check(&path, write, &roots)
}
