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
/// 못 읽으면(암호·깨짐·큼) 사용자에게 보일 한 줄로 실패한다 — 그땐 보관하지 않는다.
/// PDF 는 원본을 먼저 보관하고 그 파일을 PDFKit 이 매핑해 연다(받은 바이트를 또 복사하지 않게 — 폰 메모리). 폰은 앞쪽만 읽는다(attach_pages).
/// x-job 헤더가 있으면 PDF 쪽을 읽는 동안 "doc-attach-progress" { job, done, total } 를 1% 마다 보낸다(입력창 칩의 진행 막대)
#[tauri::command(async)]
pub fn doc_attach(app: tauri::AppHandle, request: tauri::ipc::Request<'_>) -> Result<Attached, AppError> {
    use tauri::Emitter;
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err(AppError::msg("파일 내용이 안 왔어."));
    };
    let name = request.headers().get("x-name").and_then(|v| v.to_str().ok()).map(percent_decode).unwrap_or_default();
    let job = request.headers().get("x-job").and_then(|v| v.to_str().ok()).map(str::to_owned);
    let kind = Kind::of(&name).ok_or("읽을 수 있는 문서 형식이 아니야(PDF·워드·엑셀·파워포인트·한글).")?;
    let mut sent = 0;
    let mut progress = |done: u32, total: u32| {
        let pct = done * 100 / total.max(1);
        if let (Some(job), true) = (&job, pct > sent) {
            sent = pct;
            let _ = app.emit("doc-attach-progress", serde_json::json!({ "job": job, "done": done, "total": total }));
        }
    };
    let failed = |e: String| {
        log::warn!("문서 읽기 실패({}): {e}", kind.ext());
        AppError::msg(e)
    };
    let dir = store::dir(&app)?;
    let (hash, x) = if kind == Kind::Pdf {
        if bytes.len() > kind.max_bytes() {
            return Err(failed(super::too_big(kind)));
        }
        let (hash, created) = store::put_new(&dir, kind, bytes)?;
        let path = store::path_of(&dir, &hash, kind);
        // 지난번에 읽다 앱이 꺼졌으면 글 없이 원본만 남아 있다 — 그것도 새로 넣은 것으로 본다
        let fresh = created || store::text(&dir, &hash).is_none();
        match super::extract_pdf_file(&path, bytes.len(), &mut progress) {
            Ok(x) => (hash, x),
            Err(e) => {
                // 못 읽은 것은 보관하지 않는다 — 읽어 둔 글이 있는(예전에 잘 붙은) 원본은 남긴다
                if fresh {
                    let _ = std::fs::remove_file(&path);
                }
                return Err(failed(e));
            }
        }
    } else {
        let x = super::extract_with(kind, bytes, &mut progress).map_err(failed)?;
        (store::put(&dir, kind, bytes)?, x)
    };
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

/// Claude 문서 블록에 그대로 실을 원본(base64, 줄바꿈 없음). 이보다 크면 실패 — 부르는 쪽이 쪽 묶음(doc_pdf_pages)이나 글로 보낸다.
/// 매 요청(도구 고리마다) 다시 실리므로 최근 것 몇 개를 메모리에 둔다(쪽 묶음도 같은 곳 — 열쇠가 "해시:from-to")
pub const BLOCK_MAX_BYTES: u64 = 20 << 20;
const B64_KEEP: usize = 4;
static B64: Mutex<Vec<(String, Arc<String>)>> = Mutex::new(Vec::new());

fn b64_hit(key: &str) -> Option<Arc<String>> {
    B64.lock().ok().and_then(|c| c.iter().find(|(h, _)| h == key).map(|(_, v)| v.clone()))
}

fn b64_keep(key: String, v: Arc<String>) {
    if let Ok(mut c) = B64.lock() {
        c.retain(|(h, _)| *h != key);
        c.push((key, v));
        let over = c.len().saturating_sub(B64_KEEP);
        c.drain(..over);
    }
}

#[tauri::command(async)]
pub fn doc_base64(app: tauri::AppHandle, hash: String) -> Result<Arc<String>, AppError> {
    use base64::Engine;
    if let Some(hit) = b64_hit(&hash) {
        return Ok(hit);
    }
    let (path, _) = store::find(&store::dir(&app)?, &hash).ok_or_else(|| AppError::msg("이 기기에는 그 문서가 없어."))?;
    if std::fs::metadata(&path)?.len() > BLOCK_MAX_BYTES {
        return Err(AppError::msg("문서가 커서 그대로는 못 보내(글로 보낸다)."));
    }
    let b64 = Arc::new(base64::engine::general_purpose::STANDARD.encode(std::fs::read(&path)?));
    b64_keep(hash, b64.clone());
    Ok(b64)
}

/// 큰 PDF 를 Claude 에 보낼 쪽 묶음 하나의 원본 바이트 상한(base64 로 약 10.7MB). 요청 32MB 안에 묶음 둘에 대화가 들어가게
pub const CHUNK_MAX_BYTES: usize = 8 << 20;

#[derive(Serialize)]
pub struct PdfChunk {
    pub from: u32,
    pub to: u32,
    /// 묶음 PDF 의 base64(data 를 원할 때만 — 쪽 범위만 볼 때는 안 싣고 메모리에만 둔다)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data: Option<Arc<String>>,
}

/// 큰 PDF 의 `from`–`to` 쪽을 떼어 새 PDF 로(기기 PDFKit). 묶음이 CHUNK_MAX_BYTES 를 넘으면 뒤쪽을 줄여 맞추고, 실제 범위를 돌려준다.
/// 문서 읽기 도구가 범위를 정할 때(data false)와 전송 계층이 실을 때(data true) 두 번 부르므로 만든 것을 메모리에 둔다
#[tauri::command(async)]
pub fn doc_pdf_pages(app: tauri::AppHandle, hash: String, from: u32, to: u32, data: bool) -> Result<PdfChunk, AppError> {
    use base64::Engine;
    let asked = format!("{hash}:{from}-{to}");
    let hit = B64.lock().ok().and_then(|c| {
        c.iter().find(|(k, _)| *k == asked).and_then(|(_, v)| {
            // 열쇠 옆에 실제 범위를 적어 둔다: "해시:from-to" 에 담긴 값은 "from-to\n" + base64
            let (range, _) = v.split_once('\n')?;
            let (a, b) = range.split_once('-')?;
            Some((a.parse::<u32>().ok()?, b.parse::<u32>().ok()?, v.clone()))
        })
    });
    let (from, to, packed) = match hit {
        Some(h) => h,
        None => {
            let (path, kind) = store::find(&store::dir(&app)?, &hash).ok_or_else(|| AppError::msg("이 기기에는 그 문서가 없어."))?;
            if kind != Kind::Pdf {
                return Err(AppError::msg("PDF 가 아니야."));
            }
            // 원본은 매핑해 연다(통째로 읽어 메모리에 올리지 않는다 — 폰)
            let (a, b, pdf) = super::pdf::subset_fit(super::pdf::Src::File(&path), from, to, CHUNK_MAX_BYTES).map_err(AppError::msg)?;
            let packed = Arc::new(format!("{a}-{b}\n{}", base64::engine::general_purpose::STANDARD.encode(pdf)));
            b64_keep(asked, packed.clone());
            b64_keep(format!("{hash}:{a}-{b}"), packed.clone());
            (a, b, packed)
        }
    };
    let data = data.then(|| Arc::new(packed.split_once('\n').map_or("", |(_, d)| d).to_string()));
    Ok(PdfChunk { from, to, data })
}

/// doc_pdf_text 가 한 번에 읽는 쪽 수(doc.read 의 한 번 범위와 같다)
pub const PDF_TEXT_PAGES: u32 = 20;

#[derive(Serialize)]
pub struct PdfText {
    /// 전체 쪽 수
    pub count: u32,
    /// 실제로 읽은 쪽(끝은 문서 끝·한 번 상한으로 줄인다)
    pub from: u32,
    pub to: u32,
    /// 붙일 때와 같은 꼴: "## 쪽 n" 마다 글
    pub text: String,
}

/// PDF 의 `from`–`to` 쪽 글(기기 PDFKit — 보관한 원본을 매핑해 연다). 폰은 큰 PDF 를 붙일 때 앞쪽만 글로 읽어 두어
/// (attach_pages) doc.read 가 나머지 쪽을 이것으로 읽는다. 한 번에 PDF_TEXT_PAGES 쪽까지. 범위가 문서 밖이면 까닭
#[tauri::command(async)]
pub fn doc_pdf_text(app: tauri::AppHandle, hash: String, from: u32, to: u32) -> Result<PdfText, AppError> {
    let (path, kind) = store::find(&store::dir(&app)?, &hash).ok_or_else(|| AppError::msg("이 기기에는 그 문서가 없어."))?;
    if kind != Kind::Pdf {
        return Err(AppError::msg("PDF 가 아니야."));
    }
    let to = to.max(from).min(from.saturating_add(PDF_TEXT_PAGES - 1));
    let (count, pages) = super::pdf::pages_text(super::pdf::Src::File(&path), from, to).map_err(AppError::msg)?;
    let text = pages.iter().map(|(n, t)| format!("## 쪽 {n}\n{}", t.trim())).collect::<Vec<_>>().join("\n\n");
    let (first, last) = (pages.first().map_or(from, |p| p.0), pages.last().map_or(from, |p| p.0));
    Ok(PdfText { count, from: first, to: last, text })
}

/// 기기 훑어보기로 연다(맥 qlmanage, 폰 QLPreviewController). 한글(HWPX·HWP)은 훑어보기가 못 열어 실패한다 — 화면이 글 보기로 연다
#[tauri::command(async)]
pub fn doc_preview(window: tauri::WebviewWindow, app: tauri::AppHandle, hash: String, name: String) -> Result<(), AppError> {
    let (src, kind) = store::find(&store::dir(&app)?, &hash).ok_or_else(|| AppError::msg("이 기기에는 그 문서가 없어."))?;
    if matches!(kind, Kind::Hwpx | Kind::Hwp) {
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
