//! 할 일·일정(db::todos·db::events 위임)

use super::*;

// todos 커맨드는 DB 잠금만 잡고 db::todos 순수 함수에 위임한다.
// SQL·행 매핑은 db/todos.rs 에 있고 거기서 단위 테스트된다.

#[tauri::command(async)]
pub fn todo_list(db: State<'_, DbState>) -> Result<Vec<Todo>, AppError> {
    let conn = db.0.lock()?;
    crate::db::todos::list_open(&conn)
}

#[tauri::command(async)]
pub fn todo_add(
    db: State<'_, DbState>,
    content: String,
    due_at: Option<String>,
    group: Option<String>,
) -> Result<Todo, AppError> {
    let conn = db.0.lock()?;
    let mut t = crate::db::todos::add(&conn, &content, due_at.as_deref())?;
    if let Some(g) = crate::db::todos::group_of(group.as_deref()) {
        crate::db::todos::set_group(&conn, &[t.id], Some(&g))?;
        t.group_name = Some(g);
    }
    Ok(t)
}

/// 묶음 붙이기·빼기(group 이 없거나 비면 뺀다). 있는 할 일 수.
#[tauri::command(async)]
pub fn todo_set_group(db: State<'_, DbState>, ids: Vec<i64>, group: Option<String>) -> Result<usize, AppError> {
    let conn = db.0.lock()?;
    crate::db::todos::set_group(&conn, &ids, group.as_deref())
}

/// 미리 알림(기기 사이에 같은 id) → 네코가 붙인 묶음(docs/neko-todo.md §5)
#[tauri::command(async)]
pub fn todo_rem_groups(db: State<'_, DbState>) -> Result<std::collections::HashMap<String, String>, AppError> {
    let conn = db.0.lock()?;
    crate::db::todos::rem_groups(&conn)
}

/// 미리 알림에 묶음 붙이기·빼기 — 앱에만 적고 미리 알림 앱은 그대로. 고친 수
#[tauri::command(async)]
pub fn todo_rem_group_set(db: State<'_, DbState>, exts: Vec<String>, group: Option<String>) -> Result<usize, AppError> {
    let conn = db.0.lock()?;
    let n = crate::db::todos::set_rem_group(&conn, &exts, group.as_deref())?;
    crate::sync::run::kick();
    Ok(n)
}

#[tauri::command(async)]
pub fn todo_list_done(db: State<'_, DbState>) -> Result<Vec<Todo>, AppError> {
    let conn = db.0.lock()?;
    crate::db::todos::list_done(&conn)
}

#[tauri::command(async)]
pub fn todo_complete(db: State<'_, DbState>, id: i64) -> Result<bool, AppError> {
    let conn = db.0.lock()?;
    crate::db::todos::complete(&conn, id)
}

/// 내용·마감 고치기. clear_due 면 마감을 지운다.
#[tauri::command(async)]
pub fn todo_update(
    db: State<'_, DbState>,
    id: i64,
    content: Option<String>,
    due_at: Option<String>,
    clear_due: Option<bool>,
) -> Result<bool, AppError> {
    let conn = db.0.lock()?;
    crate::db::todos::update(&conn, id, content.as_deref(), due_at.as_deref(), clear_due.unwrap_or(false))
}

#[tauri::command(async)]
pub fn todo_delete(db: State<'_, DbState>, ids: Vec<i64>) -> Result<usize, AppError> {
    let conn = db.0.lock()?;
    crate::db::todos::delete(&conn, &ids)
}

#[tauri::command(async)]
pub fn todo_reopen(db: State<'_, DbState>, id: i64) -> Result<bool, AppError> {
    let conn = db.0.lock()?;
    crate::db::todos::reopen(&conn, id)
}

#[tauri::command(async)]
pub fn schedule_list(db: State<'_, DbState>, range: String) -> Result<Vec<ScheduleEvent>, AppError> {
    let conn = db.0.lock()?;
    crate::db::events::list(&conn, crate::db::events::Range::parse(&range))
}

#[tauri::command(async)]
pub fn schedule_add(
    db: State<'_, DbState>,
    title: String,
    start_at: String,
    end_at: Option<String>,
) -> Result<ScheduleEvent, AppError> {
    let conn = db.0.lock()?;
    crate::db::events::add(&conn, &title, &start_at, end_at.as_deref())
}

#[tauri::command(async)]
pub fn schedule_delete(db: State<'_, DbState>, ids: Vec<i64>) -> Result<usize, AppError> {
    let conn = db.0.lock()?;
    crate::db::events::delete(&conn, &ids)
}
