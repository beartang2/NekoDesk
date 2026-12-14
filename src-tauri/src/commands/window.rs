//! 창·외부 열기

use super::*;

/// 부팅 화면이 끝나면 화면이 부른다. 작게 뜬 창이 같은 가운데에서 기본 크기로 부드럽게 커지고, 다 커진 뒤에
/// 돌아온다 — 화면은 그때 부팅 화면을 걷는다. 대비 규칙이 먼저 키웠으면 다시 키우지 않고 바로 돌아온다(boot_finish).
#[cfg(desktop)]
#[tauri::command]
pub async fn window_boot_done(window: tauri::WebviewWindow) -> Result<(), AppError> {
    crate::boot_log("window_boot_done 들어옴");
    let done = tauri::async_runtime::spawn_blocking(move || crate::boot_finish(&window, "화면"))
        .await
        .map_err(|e| AppError::msg(e.to_string()))
        .and_then(|r| r);
    crate::boot_log(&format!("window_boot_done 끝({})", if done.is_ok() { "됨" } else { "오류" }));
    done
}

/// 화면 쪽 부팅 단계를 로그에 남긴다. at: 화면이 잰 시각(ms) — 호출이 밀려 늦게 닿아도 화면에서 언제 일어났는지 안다.
/// 켤 때 몇 줄만 받는다(로그를 채우지 못하게).
#[cfg(desktop)]
#[tauri::command(async)]
pub fn boot_step(step: String, at: f64) {
    static LEFT: std::sync::atomic::AtomicI32 = std::sync::atomic::AtomicI32::new(40);
    if LEFT.fetch_sub(1, std::sync::atomic::Ordering::SeqCst) <= 0 {
        return;
    }
    let step: String = step.chars().filter(|c| !c.is_control()).take(200).collect();
    crate::boot_log(&format!("화면(+{}ms) {step}", at.clamp(0.0, 1e9) as u64));
}

/// macOS 이모지 창(문자 뷰어)을 띄운다 — fn+E·⌃⌘스페이스와 같은 창이다(화면의 ⌘E, lib/emojiKey.ts).
/// 고른 글자는 웹뷰에서 커서가 있는 칸에 들어간다. AppKit 이라 main thread 에서 부른다.
#[cfg(target_os = "macos")]
#[tauri::command(async)]
pub fn emoji_picker(app: tauri::AppHandle) -> Result<(), AppError> {
    app.run_on_main_thread(|| unsafe {
        use objc2::msg_send;
        use objc2::runtime::{AnyClass, AnyObject};
        let Some(cls) = AnyClass::get(c"NSApplication") else { return };
        let ns_app: *mut AnyObject = msg_send![cls, sharedApplication];
        let _: () = msg_send![ns_app, orderFrontCharacterPalette: std::ptr::null_mut::<AnyObject>()];
    })
    .map_err(|e| e.to_string())?;
    Ok(())
}

/// macOS URL 스킴 또는 앱을 엽니다 (권한 설정 페이지 열기 등에 사용).
/// 내부 신뢰 호출 전용(x-apple.systempreferences: 등). 미신뢰 링크는 open_external_url.
#[cfg(desktop)]
#[tauri::command(async)]
pub fn open_url(url: String) -> Result<(), AppError> {
    std::process::Command::new("open")
        .arg(&url)
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// 채팅 마크다운의 링크를 기본 브라우저로 연다.
/// 링크 출처가 LLM·웹 스크랩(미신뢰)이라 http/https 스킴만 허용한다.
/// file://·x-apple.systempreferences:·app 스킴 등으로 `open` 이 로컬 리소스를
/// 실행하는 것을 막는다. arg 는 데이터로 전달돼 셸 해석은 없음.
/// 폰은 사파리 등 기본 앱으로(UIApplication openURL).
#[cfg(any(desktop, target_os = "ios"))]
#[tauri::command(async)]
pub fn open_external_url(#[allow(unused)] app: tauri::AppHandle, url: String) -> Result<(), AppError> {
    let lower = url.trim_start().to_ascii_lowercase();
    if !(lower.starts_with("http://") || lower.starts_with("https://")) {
        return Err("http/https 링크만 열 수 있습니다".into());
    }
    #[cfg(target_os = "ios")]
    let opened = crate::perm_ios::open_url(&app, url.trim_start());
    #[cfg(desktop)]
    let opened = std::process::Command::new("open")
        .arg("--")
        .arg(&url)
        .spawn()
        .map(drop)
        .map_err(|e| AppError::msg(e.to_string()));
    opened
}

/// 메인 창: 위쪽 칸이 안 잘리는 최소 높이(제목 막대 + 위쪽 칸 + 거실, src/lib/windowMin.ts 가 잰다). 부팅 중이면
/// 기억만 하고 부팅이 끝날 때 건다.
#[cfg(desktop)]
#[tauri::command]
pub fn main_min_height(app: tauri::AppHandle, h: f64) -> Result<(), AppError> {
    if !(h.is_finite() && (0.0..=10_000.0).contains(&h)) {
        return Err("창 높이 값이 이상해.".into());
    }
    MAIN_MIN_H.store(h.to_bits(), std::sync::atomic::Ordering::SeqCst);
    if BOOT_SETTLED.load(std::sync::atomic::Ordering::SeqCst) {
        if let Some(win) = app.get_webview_window("main") {
            apply_main_min(&win);
        }
    }
    Ok(())
}
