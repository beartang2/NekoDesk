//! 임시 보관함·마당 입

use super::*;

#[cfg(desktop)]
#[tauri::command(async)]
pub fn shelf_list(app: tauri::AppHandle) -> Result<Vec<crate::shelf::ShelfItem>, AppError> {
    crate::shelf::list(&crate::shelf::dir(&app)?)
}

/// 마당 네코 입(§7) — 네코에게 놓은 것만. 보관함과 따로다
#[cfg(desktop)]
#[tauri::command(async)]
pub fn mouth_list(app: tauri::AppHandle) -> Result<Vec<crate::shelf::ShelfItem>, AppError> {
    crate::shelf::list(&crate::shelf::mouth_dir(&app)?)
}

/// 보관함에 놓은 것(이름, 파일이면 크기 · 폴더면 None — 웹뷰 드롭엔 경로가 없다)
#[cfg(desktop)]
#[derive(serde::Deserialize)]
pub struct Dropped {
    name: String,
    size: Option<u64>,
}

/// 보관함에 놓은 것 중 마당 네코 입에서 끌어 온 것을 입에서 경로로 바로 복사한다(폴더·큰 파일도 — 웹뷰 드롭은 폴더 내용이
/// 없고 큰 파일은 바이트로 나르기 무겁다). 입에서는 끌기가 끝나며 빠진다(neko_screen drag_out). 옮긴 이름들 — 나머지 파일은 웹뷰가 바이트로 넣는다
#[cfg(desktop)]
#[tauri::command(async)]
pub fn shelf_from_mouth(app: tauri::AppHandle, items: Vec<Dropped>) -> Result<Vec<String>, AppError> {
    let (names, paths): (Vec<String>, Vec<std::path::PathBuf>) =
        items.into_iter().filter_map(|d| Some((d.name.clone(), crate::shelf::from_mouth(&d.name, d.size)?))).unzip();
    if !paths.is_empty() {
        crate::shelf::add_paths(&crate::shelf::dir(&app)?, &paths, usize::MAX)?;
        shelf_changed(&app);
    }
    Ok(names)
}

/// 보관함에 넣는다. 몸통은 파일 바이트 그대로, 이름은 x-name 헤더(encodeURIComponent).
#[cfg(desktop)]
#[tauri::command(async)]
pub fn shelf_add(app: tauri::AppHandle, request: tauri::ipc::Request<'_>) -> Result<crate::shelf::ShelfItem, AppError> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err(AppError::msg("파일 내용이 안 왔어."));
    };
    let name = request
        .headers()
        .get("x-name")
        .and_then(|v| v.to_str().ok())
        .map(crate::shelf::percent_decode)
        .unwrap_or_default();
    let item = crate::shelf::add(&crate::shelf::dir(&app)?, &name, bytes)?;
    shelf_changed(&app);
    Ok(item)
}

#[cfg(desktop)]
#[tauri::command(async)]
pub fn shelf_remove(app: tauri::AppHandle, name: String) -> Result<(), AppError> {
    crate::shelf::remove(&crate::shelf::dir(&app)?, &name)?;
    shelf_changed(&app);
    Ok(())
}

/// 마당 네코 입 안 파일·폴더의 macOS 아이콘(64px PNG data URL).
#[cfg(target_os = "macos")]
#[tauri::command(async)]
pub fn file_icon(app: tauri::AppHandle, path: String) -> Result<String, AppError> {
    crate::shelf::icon(&app, &crate::shelf::mouth_dir(&app)?, &path)
}

/// 임시 보관함이 바뀌었다 — 앱 보관함 목록이 다시 읽는다.
#[cfg(desktop)]
pub(crate) fn shelf_changed(app: &tauri::AppHandle) {
    use tauri::Emitter;
    let _ = app.emit("shelf-changed", ());
}

/// 마당 네코 입이 바뀌었다(물림·꺼냄) — 마당 창이 다시 문다.
#[cfg(desktop)]
pub(crate) fn mouth_changed(app: &tauri::AppHandle) {
    use tauri::Emitter;
    let _ = app.emit("mouth-changed", ());
}
