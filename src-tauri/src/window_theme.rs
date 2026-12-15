//! 메인 창을 앱 테마 설정(nekodesk_theme — 라이트·다크·시스템)에 맞는 바탕·틀로 띄운다.
//!
//! 창은 웹 페이지가 뜨기 전에 보인다(lib.rs setup — 마우스가 있는 모니터 가운데로 옮긴 뒤 show). 그동안 보이는 건 창 바탕이라,
//! tauri.conf.json 의 다크(#0f0f11)로만 두면 라이트 모드로 켤 때 한순간 어둡게 깜빡였다(사용자 2026-12-15: 부팅은 라이트·다크
//! 모드에 맞게 창 색이 맞아야). 설정은 웹(localStorage)에 있어 Rust 가 못 읽으니, 웹이 바꿀 때마다 앱 데이터 폴더에 적어 두고
//! (save_window_theme) 다음 부팅엔 창을 보이기 전에 그 값으로 칠한다. 바탕색은 App.css --bg-base 와 같은 색이다.

use tauri::{window::Color, Manager, Theme};

/// 앱 데이터 폴더에 적어 두는 파일: "light" | "dark" | "system"
const FILE: &str = "window-theme";
/// App.css --bg-base: 다크 oklch(0.165 0.008 285), 라이트 oklch(0.958 0.006 85)
const DARK_BG: Color = Color(14, 14, 18, 255);
const LIGHT_BG: Color = Color(243, 241, 237, 255);

/// 적어 둔 값 → 창 틀 테마(시스템이면 None — 틀이 macOS 를 따른다). 모르는 값·없음이면 Some(None)이 아니라 None(손대지 않는다)
fn theme_of(pref: &str) -> Option<Option<Theme>> {
    match pref.trim() {
        "light" => Some(Some(Theme::Light)),
        "dark" => Some(Some(Theme::Dark)),
        "system" => Some(None),
        _ => None,
    }
}

/// 어둡냐에 따른 창 바탕
fn bg(dark: bool) -> Color {
    if dark { DARK_BG } else { LIGHT_BG }
}

/// 창 틀·바탕을 설정에 맞춘다. 시스템이면 틀을 풀고 나서 창에 지금 모양을 묻는다
fn apply(win: &tauri::WebviewWindow, pref: &str) {
    let Some(theme) = theme_of(pref) else { return };
    let _ = win.set_theme(theme);
    let dark = match theme {
        Some(t) => t == Theme::Dark,
        None => win.theme().map(|t| t == Theme::Dark).unwrap_or(true),
    };
    let _ = win.set_background_color(Some(bg(dark)));
}

/// 부팅: 창을 보이기 전에, 지난번에 적어 둔 설정으로 칠한다(없으면 tauri.conf.json 의 다크 그대로)
pub fn apply_saved(app: &tauri::AppHandle, win: &tauri::WebviewWindow) {
    let Ok(dir) = app.path().app_data_dir() else { return };
    if let Ok(pref) = std::fs::read_to_string(dir.join(FILE)) {
        apply(win, &pref);
    }
}

/// 웹이 테마 설정을 바꾸거나 켤 때: 적어 두고(다음 부팅용) 메인 창 바탕도 바로 맞춘다 — 부팅 화면에서 창을 키울 때 새로 드러난
/// 자리도 앱 바탕색이다
#[tauri::command]
pub fn save_window_theme(app: tauri::AppHandle, pref: String) -> Result<(), crate::error::AppError> {
    if theme_of(&pref).is_none() {
        return Ok(());
    }
    let dir = app.path().app_data_dir()?;
    std::fs::create_dir_all(&dir)?;
    std::fs::write(dir.join(FILE), &pref)?;
    if let Some(win) = app.get_webview_window("main") {
        apply(&win, &pref);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn 설정값을_창_틀로() {
        assert_eq!(theme_of("light"), Some(Some(Theme::Light)));
        assert_eq!(theme_of("dark\n"), Some(Some(Theme::Dark)));
        assert_eq!(theme_of("system"), Some(None));
        assert_eq!(theme_of("weird"), None); // 모르는 값은 손대지 않는다
        assert_eq!(theme_of(""), None);
    }

    #[test]
    fn 바탕은_앱_바탕색() {
        assert_eq!(bg(true), Color(14, 14, 18, 255));
        assert_eq!(bg(false), Color(243, 241, 237, 255));
    }
}
