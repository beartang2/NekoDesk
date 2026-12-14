//! 설정·비밀(키체인)

use super::*;

#[tauri::command(async)]
pub fn settings_set(db: State<'_, DbState>, key: String, value: String) -> Result<(), AppError> {
    // 비밀은 표에 안 적는다 — secret_set 으로 키체인에.
    if crate::secrets::is_secret(&key) {
        return Err(AppError::msg("비밀은 secret_set 으로 저장해."));
    }
    let conn = db.0.lock()?;
    crate::db::settings::set(&conn, &key, &value)?;
    crate::sync::run::kick();
    Ok(())
}

#[tauri::command(async)]
pub fn settings_get(db: State<'_, DbState>, key: String) -> Result<Option<String>, AppError> {
    if crate::secrets::is_secret(&key) {
        return Err(AppError::msg("비밀은 화면에 돌려주지 않아."));
    }
    let conn = db.0.lock()?;
    crate::db::settings::get(&conn, &key)
}

/// API 키를 키체인에 넣는다. 빈 값이면 지운다.
#[tauri::command(async)]
pub fn secret_set(key: String, value: String) -> Result<(), AppError> {
    crate::secrets::set(&key, &value)
}

/// 저장된 키가 있는가. 값은 돌려주지 않는다 — 화면엔 "저장됨" 만 보인다.
#[tauri::command(async)]
pub fn secret_has(key: String) -> Result<bool, AppError> {
    Ok(crate::secrets::get(&key)?.is_some_and(|v| !v.is_empty()))
}

/// dev 빌드의 복사 버튼용. 빌드한 앱에선 거절한다 — 화면에서 키를 꺼낼 길을 남기지 않는다.
#[tauri::command(async)]
pub fn secret_dev_get(key: String) -> Result<Option<String>, AppError> {
    if !cfg!(debug_assertions) {
        return Err(AppError::msg("dev 빌드에서만 꺼낼 수 있어."));
    }
    crate::secrets::get(&key)
}
