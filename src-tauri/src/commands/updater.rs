//! 업데이트

use super::*;

#[cfg(desktop)]
#[derive(serde::Serialize)]
pub struct UpdateInfo {
    version: String,
    /// Release 본문. 변경 내역과 설치 안내가 `---` 로 나뉘어 있다.
    notes: Option<String>,
}

/// 깃헙 Release 에 더 새 버전이 있으면 그 정보. dev 실행은 늘 없음 —
/// 손으로 띄운 개발본을 배포본으로 덮어쓰면 안 된다.
#[cfg(desktop)]
#[tauri::command]
pub async fn update_check(app: tauri::AppHandle) -> Result<Option<UpdateInfo>, AppError> {
    if tauri::is_dev() {
        return Ok(None);
    }
    use tauri_plugin_updater::UpdaterExt;
    let update = app.updater().map_err(|e| e.to_string())?.check().await.map_err(|e| e.to_string())?;
    Ok(update.map(|u| UpdateInfo { version: u.version, notes: u.body }))
}

/// 받아서 설치하고 다시 켠다. 확인한 뒤 더 새 버전이 나왔으면 그걸 받는다.
///
/// `restart` 가 아니라 `request_restart` 다. 이벤트 루프를 정상으로 빠져나가야
/// `RunEvent::Exit` 가 돌아 앱이 띄운 llama-server 를 정리한다.
#[cfg(desktop)]
#[tauri::command]
pub async fn update_install(app: tauri::AppHandle) -> Result<(), AppError> {
    use tauri_plugin_updater::UpdaterExt;
    let update = app.updater().map_err(|e| e.to_string())?.check().await.map_err(|e| e.to_string())?;
    let Some(update) = update else { return Ok(()) };
    update.download_and_install(|_, _| {}, || {}).await.map_err(|e| e.to_string())?;
    app.request_restart();
    Ok(())
}
