//! 화면이 부르는 명령(src/api/tauri.ts docApi). 등록은 lib.rs invoke_handler.

use super::{store, Kind};
use crate::error::AppError;
use serde::Serialize;
use std::sync::{Arc, Mutex};

#[derive(Serialize)]
pub struct DocRef {
    pub hash: String,
    pub kind: Kind,
    pub parts: u32,
}

#[derive(Serialize)]
pub struct Attached {
    #[serde(rename = "ref")]
    pub doc: DocRef,
    pub text: String,
    pub truncated: bool,
    pub warnings: Vec<String>,
}

/// 첨부한 문서를 보관하고 글로 바꾼다. 몸통은 파일 바이트, 이름은 x-name 헤더(encodeURIComponent).
/// 못 읽으면(암호·깨짐·큼) 사용자에게 보일 한 줄로 실패한다 — 그땐 보관하지 않는다
#[tauri::command(async)]
pub fn doc_attach(app: tauri::AppHandle, request: tauri::ipc::Request<'_>) -> Result<Attached, AppError> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err(AppError::msg("파일 내용이 안 왔어."));
    };
    let name = request.headers().get("x-name").and_then(|v| v.to_str().ok()).map(percent_decode).unwrap_or_default();
    let kind = Kind::of(&name).ok_or("읽을 수 있는 문서 형식이 아니야(PDF·워드·엑셀·파워포인트·한글 HWPX).")?;
    let x = super::extract(kind, bytes).map_err(|e| {
        log::warn!("문서 읽기 실패({}): {e}", kind.ext());
        AppError::msg(e)
    })?;
    let dir = store::dir(&app)?;
    let hash = store::put(&dir, kind, bytes)?;
    store::put_text(&dir, &hash, &x.text)?;
    Ok(Attached { doc: DocRef { hash, kind, parts: x.parts }, text: x.text, truncated: x.truncated, warnings: x.warnings })
}

/// 저장해 둔 전체 글(doc.read). 이 기기에 없으면 실패
#[tauri::command(async)]
pub fn doc_text(app: tauri::AppHandle, hash: String) -> Result<String, AppError> {
    store::text(&store::dir(&app)?, &hash).ok_or_else(|| AppError::msg("이 기기에는 그 문서가 없어."))
}

/// 이 기기에 원본이 있나(동기화로 온 다른 기기 대화면 없다)
#[tauri::command(async)]
pub fn doc_has(app: tauri::AppHandle, hash: String) -> Result<bool, AppError> {
    Ok(store::find(&store::dir(&app)?, &hash).is_some())
}

/// Claude 문서 블록에 그대로 실을 원본(base64, 줄바꿈 없음). 이보다 크면 실패 — 부르는 쪽이 글로 보낸다.
/// 매 요청(도구 고리마다) 다시 실리므로 최근 것 몇 개를 메모리에 둔다
pub const BLOCK_MAX_BYTES: u64 = 20 << 20;
const B64_KEEP: usize = 3;
static B64: Mutex<Vec<(String, Arc<String>)>> = Mutex::new(Vec::new());

#[tauri::command(async)]
pub fn doc_base64(app: tauri::AppHandle, hash: String) -> Result<Arc<String>, AppError> {
    use base64::Engine;
    if let Some(hit) = B64.lock().ok().and_then(|c| c.iter().find(|(h, _)| *h == hash).map(|(_, v)| v.clone())) {
        return Ok(hit);
    }
    let (path, _) = store::find(&store::dir(&app)?, &hash).ok_or_else(|| AppError::msg("이 기기에는 그 문서가 없어."))?;
    if std::fs::metadata(&path)?.len() > BLOCK_MAX_BYTES {
        return Err(AppError::msg("문서가 커서 그대로는 못 보내(글로 보낸다)."));
    }
    let b64 = Arc::new(base64::engine::general_purpose::STANDARD.encode(std::fs::read(&path)?));
    if let Ok(mut c) = B64.lock() {
        c.retain(|(h, _)| *h != hash);
        c.push((hash, b64.clone()));
        let over = c.len().saturating_sub(B64_KEEP);
        c.drain(..over);
    }
    Ok(b64)
}

/// 기기 훑어보기로 연다(맥 qlmanage, 폰 QLPreviewController). 한글(HWPX)은 훑어보기가 못 열어 실패한다 — 화면이 글 보기로 연다
#[tauri::command(async)]
pub fn doc_preview(window: tauri::WebviewWindow, app: tauri::AppHandle, hash: String, name: String) -> Result<(), AppError> {
    let (src, kind) = store::find(&store::dir(&app)?, &hash).ok_or_else(|| AppError::msg("이 기기에는 그 문서가 없어."))?;
    if kind == Kind::Hwpx {
        return Err(AppError::msg("한글 문서는 미리보기로 못 열어."));
    }
    let path = super::preview::named_copy(&src, &name, kind.ext())?;
    super::preview::open(&window, &path)
}

/// 코드 실행이 만든 파일 카드(docs/neko-chat-files.md): 대화에 실린 본문(data URL)을 원래 이름으로 임시 폴더에 풀어 기기 훑어보기로 연다.
/// 훑어보기는 앱 밖(맥 qlmanage, 폰 Quick Look 서비스)에서 그려 HTML 도 앱·기기에 손대지 못한다
#[tauri::command(async)]
pub fn made_preview(window: tauri::WebviewWindow, name: String, data: String) -> Result<(), AppError> {
    use base64::{engine::general_purpose, Engine as _};
    let b64 = data.split_once(";base64,").map(|(_, b)| b).ok_or_else(|| AppError::msg("파일 본문이 없어."))?;
    let bytes = general_purpose::STANDARD.decode(b64.trim()).map_err(|_| AppError::msg("파일 본문이 깨졌어."))?;
    let tmp = std::env::temp_dir().join("nekodesk-made.tmp");
    std::fs::write(&tmp, bytes)?;
    let ext = std::path::Path::new(&name).extension().and_then(|e| e.to_str()).unwrap_or("txt").to_string();
    let path = super::preview::named_copy(&tmp, &name, &ext);
    let _ = std::fs::remove_file(&tmp);
    super::preview::open(&window, &path?)
}

/// 맥: 원본 경로(카드 끌어내기)
#[cfg(desktop)]
#[tauri::command(async)]
pub fn doc_path(app: tauri::AppHandle, hash: String) -> Result<String, AppError> {
    let (path, _) = store::find(&store::dir(&app)?, &hash).ok_or_else(|| AppError::msg("이 기기에는 그 문서가 없어."))?;
    Ok(path.to_string_lossy().into_owned())
}

/// 맥: ~/Downloads 에 원래 이름으로 복사하고 경로를 돌려준다(뷰어 '다운로드'와 같은 자리)
#[cfg(desktop)]
#[tauri::command(async)]
pub fn doc_save_download(app: tauri::AppHandle, hash: String, name: String) -> Result<String, AppError> {
    let (src, kind) = store::find(&store::dir(&app)?, &hash).ok_or_else(|| AppError::msg("이 기기에는 그 문서가 없어."))?;
    let dir = dirs::download_dir().ok_or("다운로드 폴더를 찾을 수 없어.")?;
    // 이름이 형식과 안 맞으면 확장자를 붙인다(원본을 다른 이름으로 열지 않게)
    let name = if Kind::of(&name) == Some(kind) { name } else { format!("{name}.{}", kind.ext()) };
    let path = crate::unique_download_path(&dir, &name);
    std::fs::copy(&src, &path)?;
    Ok(path.to_string_lossy().into_owned())
}

// ── Claude Files API(doc.make 만 부른다 — agent/doc-make.ts) ──

/// 원본(as_text 면 바꾼 글)을 올리고 file_id. 1시간 만료, 지울 목록에 적힌다
#[tauri::command]
pub async fn claude_file_upload(app: tauri::AppHandle, hash: String, name: String, as_text: bool) -> Result<String, AppError> {
    super::claude_files::upload(&store::dir(&app)?, &hash, &name, as_text).await
}

/// 만든 파일 id 를 받기 전에 지울 목록에 적는다(받다 실패해도 다음에 지우게)
#[tauri::command(async)]
pub fn claude_file_remember(app: tauri::AppHandle, id: String) -> Result<(), AppError> {
    super::claude_files::remember(&store::dir(&app)?, &id);
    Ok(())
}

/// 만든 파일을 받아 이 기기 보관함에 넣는다(글도 바꿔 둔다)
#[tauri::command]
pub async fn claude_file_download(app: tauri::AppHandle, id: String) -> Result<super::claude_files::DocFile, AppError> {
    super::claude_files::download(&store::dir(&app)?, &id).await
}

#[tauri::command]
pub async fn claude_file_delete(app: tauri::AppHandle, id: String) -> Result<(), AppError> {
    super::claude_files::delete(&store::dir(&app)?, &id).await
}

/// 지난번에 못 지운 것을 지운다. 지운 수
#[tauri::command]
pub async fn claude_files_cleanup(app: tauri::AppHandle) -> Result<usize, AppError> {
    Ok(super::claude_files::cleanup(&store::dir(&app)?).await)
}

/// encodeURIComponent 되돌리기(보관함 shelf::percent_decode 와 같다 — 보관함은 맥 전용이라 따로 둔다)
fn percent_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 3 <= b.len() {
            if let Some(v) = std::str::from_utf8(&b[i + 1..i + 3]).ok().and_then(|h| u8::from_str_radix(h, 16).ok()) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[cfg(test)]
mod tests {
    #[test]
    fn decodes_names() {
        assert_eq!(super::percent_decode("%EB%B3%B4%EA%B3%A0%EC%84%9C.docx"), "보고서.docx");
        assert_eq!(super::percent_decode("a%2"), "a%2");
    }
}
