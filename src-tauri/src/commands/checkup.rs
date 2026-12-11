//! 보안 점검·프로세스

use super::*;

/// 읽기 전용(`remember` 면 자동 실행 목록만 기억). 명령은 DB 잠금 밖에서 돌리고, 목록을 견줄 때만 잠근다.
#[cfg(desktop)]
#[tauri::command(async)]
pub fn security_check(db: State<'_, DbState>, remember: bool) -> Result<crate::security::Report, AppError> {
    let checks = crate::security::checks();
    let autostart = crate::security::autostart();
    let conn = db.0.lock()?;
    let new_autostart = crate::security::new_autostart(&conn, &autostart, remember)?;
    Ok(crate::security::Report { checks, autostart, new_autostart })
}

/// 열린 포트를 쓰는 프로세스와 CPU·메모리를 많이 쓰는 프로세스. 읽기 전용.
#[cfg(desktop)]
#[tauri::command(async)]
pub fn process_list(port: Option<u16>) -> crate::procs::Snapshot {
    crate::procs::snapshot(port)
}
