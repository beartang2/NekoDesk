//! 알림·일정 알림 예약

use super::*;

/// macOS 알림.
///
/// dev 실행(`tauri dev`)에서는 앱 번들이 없어 알림 플러그인이 "터미널" 이름으로
/// 보낸다. 터미널이 알림 권한을 받은 적이 없으면 macOS 가 **조용히** 버린다 —
/// 실제로 이 맥에서 그래서 개발 중엔 알림이 한 번도 안 왔다. dev 에서만
/// osascript 로 보낸다(스크립트 편집기 이름으로 뜬다). 빌드한 앱은 제 번들 ID 로
/// 플러그인이 보낸다 — osascript 로 보내면 빌드한 앱에서도 스크립트 편집기
/// 아이콘으로 뜬다.
///
/// `sound` 는 일정·타이머처럼 놓치면 안 되는 알림에만 켠다.
#[tauri::command(async)]
pub fn notify_user(
    app: tauri::AppHandle,
    title: String,
    body: String,
    sound: Option<bool>,
) -> Result<(), AppError> {
    let sound = sound.unwrap_or(false).then_some("Glass");
    #[cfg(target_os = "macos")]
    if tauri::is_dev() {
        use std::process::{Command, Stdio};
        // 본문은 모델이 쓴 글이다. 스크립트 문자열에 이어 붙이면 따옴표 하나로
        // 임의 AppleScript 가 실행된다. 코드는 고정하고 글은 argv 로만 넘긴다.
        let line = match sound {
            Some(s) => format!("display notification (item 2 of argv) with title (item 1 of argv) sound name \"{s}\""),
            None => "display notification (item 2 of argv) with title (item 1 of argv)".into(),
        };
        Command::new("osascript")
            .args(["-e", "on run argv", "-e", &line, "-e", "end run"])
            .arg(&title)
            .arg(&body)
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| AppError::msg(format!("알림 실패: {e}")))?;
        return Ok(());
    }
    use tauri_plugin_notification::NotificationExt;
    let mut builder = app.notification().builder().title(title).body(body);
    if let Some(s) = sound {
        builder = builder.sound(s);
    }
    builder
        .show()
        .map_err(|e| AppError::msg(format!("알림 실패: {e}")))
}

#[cfg(target_os = "ios")]
#[derive(serde::Deserialize)]
pub struct Alert {
    id: i32,
    /// 띄울 때(ms)
    at: i64,
    title: String,
    body: String,
}

/// 폰: 다가오는 일정의 '15분 전' 알림을 iOS 에 예약한다 — 앱이 꺼져 있어도 iOS 가 띄운다(사용자 결정
/// 2026-12-11, src/lib/eventAlerts.ts). 부를 때마다 예약을 다 지우고 받은 것으로 다시 건다 — 예약은 이것만 쓴다.
/// 권한은 걸 것이 생길 때 처음 한 번 묻는다
#[cfg(target_os = "ios")]
#[tauri::command(async)]
pub fn alerts_schedule(app: tauri::AppHandle, alerts: Vec<Alert>) -> Result<(), AppError> {
    use tauri_plugin_notification::{NotificationExt, PermissionState, Schedule};
    let n = app.notification();
    let err = |e: tauri_plugin_notification::Error| AppError::msg(format!("알림 예약 실패: {e}"));
    n.cancel_all().map_err(err)?;
    if alerts.is_empty() {
        return Ok(());
    }
    let mut state = n.permission_state().map_err(err)?;
    if state != PermissionState::Granted {
        state = n.request_permission().map_err(err)?;
    }
    if state != PermissionState::Granted {
        return Ok(());
    }
    for a in alerts {
        let Ok(date) = time::OffsetDateTime::from_unix_timestamp_nanos(i128::from(a.at) * 1_000_000) else { continue };
        n.builder()
            .id(a.id)
            .title(a.title)
            .body(a.body)
            .sound("default")
            .schedule(Schedule::At { date, repeating: false, allow_while_idle: false })
            .show()
            .map_err(err)?;
    }
    Ok(())
}
