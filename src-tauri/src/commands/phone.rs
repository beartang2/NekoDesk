//! 폰 기기(테마·권한·진동·붙여넣기)

use super::*;

// 가속도계(macimu Python subprocess)는 제거됨. M4 실증 결과 non-root 로는
// HID 데이터를 못 받고 root 데몬이 필요해, 트랙패드 쓰다듬기 + haptic_feedback 으로 대체.

/// 트랙패드에 촉각 피드백을 준다. 고양이를 쓰다듬을 때 실제로 트랙패드가 떨린다.
///
/// pattern: 0=generic, 1=alignment(또렷한 탁), 2=levelChange.
/// NSHapticFeedbackManager 는 AppKit 이라 main thread 에서 호출한다.
#[tauri::command(async)]
pub fn haptic_feedback(app: tauri::AppHandle, pattern: Option<i64>) -> Result<(), AppError> {
    #[cfg(target_os = "macos")]
    {
        let p = pattern.unwrap_or(1) as isize;
        app.run_on_main_thread(move || unsafe { perform_haptic(p) })
            .map_err(|e| e.to_string())?;
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (app, pattern);
    }
    Ok(())
}

/// 폰: 가로 화면(네코만 보기)에서만 화면 아래 끝의 시스템 손짓(홈 막대 쓸어 올리기)을 한 번 미룬다 — 처음 쓸면 막대만
/// 나오고(앱이 손가락을 받는다) 한 번 더 쓸어야 홈으로 나간다. 바닥이 화면 끝까지라 물건·고양이를 잡다 홈으로 나가던 것.
/// 세로는 한 번에 홈으로(사용자). 회전할 때마다 화면(lib/phone.ts watchStandby)이 부른다. UIRectEdgeBottom = 4 — tao 의 뷰
/// 컨트롤러(창의 root)가 받아 갱신(setNeedsUpdate…)까지 한다. 홈 막대 숨기기(prefersHomeIndicatorAutoHidden)는 쓰지 않는다:
/// 켜면 iOS 가 이 미루기를 무시해 한 번에 홈으로 나간다(0.1.27)
#[cfg(target_os = "ios")]
#[tauri::command]
pub fn phone_edge_guard(window: tauri::WebviewWindow, on: bool) -> Result<(), AppError> {
    window.with_webview(move |webview| unsafe {
        use objc2::msg_send;
        use objc2::runtime::AnyObject;
        let controller = webview.view_controller() as *mut AnyObject;
        if !controller.is_null() {
            let _: () = msg_send![controller, setPreferredScreenEdgesDeferringSystemGestures: if on { 4usize } else { 0 }];
        }
    })?;
    Ok(())
}

/// 폰: 테마를 창에 건다(style 0 시스템·1 밝게·2 어둡게, UIWindow overrideUserInterfaceStyle) — 상태 막대 글자·키보드·
/// 웹뷰의 prefers-color-scheme 가 따라온다. 웹뷰·창 바탕은 앱 바탕색 bg(0–1 RGB)로. iOS 가 어두운지(창에 건 값과 상관없이)를
/// 돌려준다. 동기 커맨드라 main thread 에서 돈다.
#[cfg(target_os = "ios")]
#[tauri::command]
pub fn phone_theme(window: tauri::WebviewWindow, style: isize, bg: [f64; 3]) -> Result<bool, AppError> {
    use objc2::msg_send;
    use objc2::runtime::{AnyClass, AnyObject};
    window.with_webview(move |webview| unsafe {
        let view = webview.inner() as *mut AnyObject;
        let Some(color_cls) = AnyClass::get(c"UIColor") else { return };
        let color: *mut AnyObject = msg_send![color_cls, colorWithRed: bg[0], green: bg[1], blue: bg[2], alpha: 1.0f64];
        let scroll: *mut AnyObject = msg_send![view, scrollView];
        crate::ios_paint(view, scroll, color);
        let win: *mut AnyObject = msg_send![view, window];
        if !win.is_null() {
            let _: () = msg_send![win, setOverrideUserInterfaceStyle: style];
        }
        let controller = webview.view_controller() as *mut AnyObject;
        if !controller.is_null() {
            let _: () = msg_send![controller, setNeedsStatusBarAppearanceUpdate];
        }
    })?;
    // UIUserInterfaceStyle: 2 = 어둡게. 화면(UIScreen)의 값은 창에 건 값을 타지 않는다
    let dark = unsafe {
        AnyClass::get(c"UIScreen").is_some_and(|cls| {
            let screen: *mut AnyObject = msg_send![cls, mainScreen];
            if screen.is_null() {
                return false;
            }
            let traits: *mut AnyObject = msg_send![screen, traitCollection];
            let style: isize = if traits.is_null() { 0 } else { msg_send![traits, userInterfaceStyle] };
            style == 2
        })
    };
    Ok(dark)
}

/// 폰: 클립보드의 글(기기 연결 코드 붙여넣기 버튼). 동기 커맨드라 main thread 에서 돈다.
#[cfg(target_os = "ios")]
#[tauri::command]
pub fn paste_text() -> Option<String> {
    crate::ios_pasteboard_text()
}

/// 폰: 화면 밝기·소리 크기(도구 device.level). what = brightness·volume, set(0~100) 또는 by(±), 둘 다 없으면 읽기만
#[cfg(target_os = "ios")]
#[tauri::command(async)]
pub fn device_level(app: tauri::AppHandle, what: String, set: Option<f64>, by: Option<f64>) -> Result<String, AppError> {
    match what.as_str() {
        "brightness" => crate::device_ios::brightness(&app, set, by),
        "volume" => crate::device_ios::volume(&app, set, by),
        _ => Err(AppError::msg(format!("모르는 항목: {what}"))),
    }
}

/// 폰: 권한 상태(위치·음악 보관함·카메라·붙여넣기)
#[cfg(target_os = "ios")]
#[tauri::command(async)]
pub fn phone_permissions() -> crate::perm_ios::Permissions {
    crate::perm_ios::status()
}

/// 폰: 아직 안 물은 권한을 묻는다(iOS 권한 창). 새 상태
#[cfg(target_os = "ios")]
#[tauri::command]
pub async fn phone_permission_ask(app: tauri::AppHandle, kind: String) -> Result<crate::perm_ios::Permissions, AppError> {
    crate::perm_ios::ask(&app, &kind).await
}

/// 폰: 설정 앱의 이 앱 화면
#[cfg(target_os = "ios")]
#[tauri::command]
pub fn phone_open_settings(app: tauri::AppHandle) -> Result<(), AppError> {
    crate::perm_ios::open_settings(&app)
}
