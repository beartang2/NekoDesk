//! 주변 소리·음악

use super::*;

/// 다른 앱 따라 하기: 맨 앞 앱과 마지막으로 키를 누른 뒤 지난 초.
#[cfg(target_os = "macos")]
#[tauri::command(async)]
pub fn ambient_probe(app: tauri::AppHandle) -> Result<crate::ambient::Probe, AppError> {
    crate::ambient::probe(&app)
}

/// 다른 앱 따라 하기: 켜져 있는 음악 앱이 재생 중인가(처음 한 번 '자동화' 권한 창).
#[cfg(target_os = "macos")]
#[tauri::command(async)]
pub fn ambient_music(app: tauri::AppHandle) -> Result<bool, AppError> {
    crate::ambient::music(&app)
}

/// 폰: 다른 앱에서 소리가 나오는 중인가(네코가 헤드폰을 낀다).
#[cfg(target_os = "ios")]
#[tauri::command(async)]
pub fn ambient_music() -> bool {
    crate::ios_other_audio_playing()
}

/// 폰: 음악 앱 다루기(도구 music.control). action = play·pause·next·previous·now·search
#[cfg(target_os = "ios")]
#[tauri::command(async)]
pub fn music_control(app: tauri::AppHandle, action: String, query: Option<String>, kind: Option<String>) -> Result<String, AppError> {
    crate::music_ios::control(&app, &action, query, kind)
}

/// 폰: 지금 듣는 곡(음악 앱, 권한이 있을 때만). 산책이 출발 전 상태로 가져간다
#[cfg(target_os = "ios")]
#[tauri::command(async)]
pub fn ambient_track(app: tauri::AppHandle) -> Option<crate::music_ios::Track> {
    crate::music_ios::track(&app)
}

/// 지금 듣는 곡 제목·가수(재생 중인 첫 음악 앱). 재생 중이 아니거나 권한이 없으면 null.
#[cfg(target_os = "macos")]
#[tauri::command(async)]
pub fn ambient_track(app: tauri::AppHandle) -> Result<Option<crate::ambient::Track>, AppError> {
    crate::ambient::track(&app)
}
