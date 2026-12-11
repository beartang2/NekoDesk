//! 날씨·위치

use super::*;

#[tauri::command]
pub async fn weather_get(location: String) -> Result<String, AppError> {
    crate::http::weather::run(&location).await
}

/// 위치 권한 상태(묻지 않는다): "allowed"·"denied"·"ask"
#[cfg(any(target_os = "macos", target_os = "ios"))]
#[tauri::command(async)]
pub fn location_permission() -> &'static str {
    crate::location::permission()
}

/// 위치 서비스로 지금 자리를 찾는다. `"현재 위치 (37.5000,127.0364)"` 꼴.
#[cfg(any(target_os = "macos", target_os = "ios"))]
#[tauri::command]
pub async fn location_current(app: tauri::AppHandle) -> Result<String, AppError> {
    // 실패 까닭만 로그에(성공 글엔 좌표가 있어 적지 않는다)
    crate::location::current(&app).await.inspect_err(|e| log::warn!("위치 찾기 실패: {e}"))
}

#[tauri::command]
pub async fn weather_now(location: String) -> Result<crate::http::weather::WeatherNow, AppError> {
    crate::http::weather::now(&location).await
}
