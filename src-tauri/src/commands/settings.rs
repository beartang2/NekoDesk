//! 설정·비밀(키체인)

use super::*;

#[tauri::command(async)]
pub fn settings_set(db: State<'_, DbState>, key: String, value: String) -> Result<(), AppError> {
    writable(&key)?;
    let conn = db.0.lock()?;
    crate::db::settings::set(&conn, &key, &value)?;
    crate::sync::run::kick();
    Ok(())
}

/// 화면이 이 키에 적어도 되는가
fn writable(key: &str) -> Result<(), AppError> {
    // 비밀은 표에 안 적는다 — secret_set 으로 키체인에.
    if crate::secrets::is_secret(key) {
        return Err(AppError::msg("비밀은 secret_set 으로 저장해."));
    }
    // MCP 명령을 허용한 기록. 화면이 적을 수 있으면 맥의 확인 창을 건너뛴다
    #[cfg(desktop)]
    if key == crate::mcp::approval::KEY {
        return Err(AppError::msg("MCP 허용 기록은 화면에서 못 바꿔."));
    }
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn screen_cannot_write_secrets_or_mcp_approvals() {
        assert!(writable("nekodesk_mcp_servers").is_ok());
        assert!(writable("anthropic_api_key").is_err());
        #[cfg(desktop)]
        assert!(writable(crate::mcp::approval::KEY).is_err());
    }
}
