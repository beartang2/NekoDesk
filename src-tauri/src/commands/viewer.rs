//! 뷰어·패널 창

use super::*;

/// 그림·파일을 뷰어 창에 띄운다. 창은 하나 — 떠 있으면 내용만 바꾸고 앞으로 가져온다.
/// 창 만들기를 main thread 에서 기다리면 굳을 수 있어 async 로 둔다.
#[cfg(desktop)]
#[tauri::command(async)]
pub fn viewer_open(
    app: tauri::AppHandle,
    state: State<'_, crate::ViewerState>,
    item: crate::ViewerItem,
) -> Result<(), AppError> {
    use tauri::Emitter;
    let title = item.name.clone();
    let is_image = item.data_url.is_some();
    *state.0.lock()? = Some(item);
    if let Some(win) = app.get_webview_window("viewer") {
        win.set_title(&title)?;
        let _ = app.emit_to("viewer", "viewer-open", ());
        let _ = win.unminimize();
        bring_popup(&app, &win)?;
        return Ok(());
    }
    let (w, h) = if is_image { (960.0, 680.0) } else { (780.0, 600.0) };
    let win = tauri::WebviewWindowBuilder::new(&app, "viewer", tauri::WebviewUrl::App("index.html".into()))
        .title(&title)
        .inner_size(w, h)
        .min_inner_size(360.0, 260.0)
        .visible(false)
        .build()?;
    bring_popup(&app, &win)?;
    Ok(())
}

/// 따로 띄우는 창(설정의 네코 꾸미기·선물함, 프로그램 실행 창). 떠 있으면 앞으로 가져온다. 내용은 같은 번들이 창 이름을 보고 그린다(main.tsx).
#[cfg(desktop)]
#[tauri::command]
pub fn panel_open(app: tauri::AppHandle, kind: String) -> Result<(), AppError> {
    let (title, w, h, min_w, min_h) = match kind.as_str() {
        "neko-customize" => ("네코 꾸미기", 780.0, 720.0, 520.0, 520.0),
        "neko-gifts" => ("선물함", 600.0, 640.0, 380.0, 360.0),
        // 네코가 만든 프로그램 실행 창(neko/programWindow.ts). 제목은 창이 프로그램 이름으로 바꾼다
        "neko-program" => ("실험", 720.0, 640.0, 360.0, 320.0),
        // 네코가 만든 HTML 실험 보기 창(neko/ExpWindow.tsx). 틀 속 실험이 멈춰도(무한 반복) 메인 창은 안 멈추게 따로 띄운다
        "neko-exp" => ("실험", 720.0, 640.0, 360.0, 320.0),
        // 가계부 창(components/Ledger.tsx, docs/neko-ledger.md §7)
        "neko-ledger" => ("가계부", 520.0, 720.0, 380.0, 480.0),
        _ => return Err(format!("모르는 창: {kind}").into()),
    };
    if let Some(win) = app.get_webview_window(&kind) {
        let _ = win.unminimize();
        return bring_popup(&app, &win);
    }
    let win = tauri::WebviewWindowBuilder::new(&app, &kind, tauri::WebviewUrl::App("index.html".into()))
        .title(title)
        .inner_size(w, h)
        .min_inner_size(min_w, min_h)
        .visible(false)
        .build()?;
    bring_popup(&app, &win)
}

/// 팝업을 메인 창이 있는 모니터에 보인다. 이미 그 모니터에 있으면 사용자가 둔 자리 그대로,
/// 다른 모니터(또는 처음 띄워 주 모니터 자리)면 그 모니터 가운데로.
#[cfg(desktop)]
fn bring_popup(app: &tauri::AppHandle, win: &tauri::WebviewWindow) -> Result<(), AppError> {
    let main = app.get_webview_window("main");
    let on = main.as_ref().map_or(crate::place::Screen::Cursor, crate::place::Screen::Of);
    crate::place::center(win, on, true);
    win.show()?;
    win.set_focus()?;
    Ok(())
}

/// 뷰어 창이 띄울 것을 가져간다.
#[cfg(desktop)]
#[tauri::command]
pub fn viewer_item(state: State<'_, crate::ViewerState>) -> Result<Option<crate::ViewerItem>, AppError> {
    Ok(state.0.lock()?.clone())
}

/// 뷰어의 "다운로드". 그림은 data URL, 글은 text 로 받아 ~/Downloads 에 쓰고 경로를 돌려준다.
#[cfg(desktop)]
#[tauri::command(async)]
pub fn save_download(name: String, data_url: Option<String>, text: Option<String>) -> Result<String, AppError> {
    use base64::Engine;
    let bytes = match (data_url, text) {
        (Some(url), _) => {
            let b64 = url.split(',').nth(1).ok_or("invalid data URL")?;
            base64::engine::general_purpose::STANDARD.decode(b64).map_err(|e| e.to_string())?
        }
        (None, Some(t)) => t.into_bytes(),
        (None, None) => return Err("저장할 내용이 없어.".into()),
    };
    let dir = dirs::download_dir().ok_or("다운로드 폴더를 찾을 수 없어.")?;
    let path = crate::unique_download_path(&dir, &name);
    std::fs::write(&path, bytes)?;
    Ok(path.to_string_lossy().into_owned())
}

/// HTML 실험의 저장 버튼(components/ExpFrame): 확인을 거친 것만 ~/Downloads 에 쓰고 경로를 돌려준다. 폰은 share::exp_share
#[cfg(desktop)]
#[tauri::command(async)]
pub fn exp_save(name: String, mime: String, data: String) -> Result<String, AppError> {
    let dir = dirs::download_dir().ok_or("다운로드 폴더를 찾을 수 없어.")?;
    Ok(crate::exp_save::save(&dir, &name, &mime, &data)?.to_string_lossy().into_owned())
}

/// Finder 에서 그 파일을 골라 보여준다.
#[cfg(desktop)]
#[tauri::command(async)]
pub fn reveal_in_finder(path: String) -> Result<(), AppError> {
    std::process::Command::new("open").arg("-R").arg(&path).spawn()?;
    Ok(())
}

/// 뷰어의 그림 "복사". 프런트가 PNG 로 바꿔 보낸다 — 다른 앱에 붙일 때 가장 잘 받는 형식.
/// NSPasteboard 는 AppKit 이라 동기 커맨드(main thread)로 둔다.
#[cfg(desktop)]
#[tauri::command]
pub fn copy_image(data_url: String) -> Result<(), AppError> {
    use base64::Engine;
    let b64 = data_url.split(',').nth(1).ok_or("invalid data URL")?;
    let png = base64::engine::general_purpose::STANDARD.decode(b64).map_err(|e| e.to_string())?;
    #[cfg(target_os = "macos")]
    if !unsafe { crate::copy_png_to_pasteboard(&png) } {
        return Err("클립보드에 못 넣었어.".into());
    }
    #[cfg(not(target_os = "macos"))]
    let _ = png;
    Ok(())
}
