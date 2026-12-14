//! 화면 캡처·빠른 질문 창

use super::*;

/// 캡처 막 창이 처음에 받아 간다 — 자기 모니터와, 강조할 수 있는 창들.
#[cfg(target_os = "macos")]
#[tauri::command]
pub fn capture_targets(
    window: tauri::WebviewWindow,
    state: State<'_, crate::capture::CaptureState>,
) -> Result<crate::capture::Targets, AppError> {
    crate::capture::targets_for(window.label(), &state)
}

/// 막 창에서 고른 것(창 또는 영역). 그만두면 null.
#[cfg(target_os = "macos")]
#[tauri::command]
pub fn capture_pick(
    pick: Option<crate::capture::Pick>,
    state: State<'_, crate::capture::CaptureState>,
) -> Result<(), AppError> {
    crate::capture::pick(&state, pick)
}

/// 빠른 질문 창의 📷. 화면 일부를 잘라 data URL 로, 그만두면 None.
#[cfg(desktop)]
#[tauri::command(async)]
pub fn quick_capture(app: tauri::AppHandle) -> Result<Option<String>, AppError> {
    crate::quick::capture(&app)
}

/// 빠른 질문 창 높이. 고른 글을 풀어 본 칸이 붙을 때 늘린다.
#[cfg(desktop)]
#[tauri::command(async)]
pub fn quick_fit(app: tauri::AppHandle, height: f64) -> Result<(), AppError> {
    crate::quick::fit(&app, height.clamp(100.0, 600.0))
}
