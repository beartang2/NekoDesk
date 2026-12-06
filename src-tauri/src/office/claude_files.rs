//! Claude Files API(docs/neko-office-docs.md §2): doc.make 가 원본을 올리고, 만든 파일을 받고, 다 쓰면 지운다.
//!
//! 키는 키체인에서 여기서만 붙이고 호스트·경로는 박아 둔다(claude.rs 와 같은 원칙). 파일은 바이너리라 메시지 중계(글 조각)로
//! 못 보내서 따로 둔다. 올린 id 는 지울 때까지 앱 데이터의 목록(.claude-files.json)에 적어 두고, 지우기가 실패했으면 다음
//! doc.make 때 다시 지운다(cleanup). 올릴 때 1시간 만료도 단다(안전망 — 공식 문서: 만료는 확실한 삭제 수단이 아니다).
//! 로그엔 까닭(상태 코드)만 남긴다 — 파일 이름·id·내용은 안 적는다.

use super::{store, Kind};
use crate::error::AppError;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

const HOST: &str = "https://api.anthropic.com";
/// SDK(@anthropic-ai/sdk)가 메시지 요청에 보내는 값과 같게
const API_VERSION: &str = "2026-10-21";
/// 올린 파일의 만료(초). 다 쓰면 바로 지우고, 이건 지우기를 못 했을 때의 안전망
const EXPIRES_IN: u32 = 3600;
/// 받는 파일 상한
const MAX_DOWNLOAD: usize = 64 << 20;

fn client() -> &'static reqwest::Client {
    static C: OnceLock<reqwest::Client> = OnceLock::new();
    C.get_or_init(|| {
        reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(10))
            .timeout(Duration::from_secs(180))
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .expect("failed to build Claude files client")
    })
}

fn key() -> Result<String, AppError> {
    crate::secrets::get(crate::claude::KEY_NAME)?
        .map(|k| k.trim().to_string())
        .filter(|k| !k.is_empty())
        .ok_or_else(|| AppError::msg("Claude API 키가 없어. 설정 → 모델 프로필에서 넣어줘."))
}

/// `file_` 로 시작하는 영숫자만(경로에 그대로 쓰니까)
pub fn valid_id(id: &str) -> bool {
    id.len() <= 128 && id.strip_prefix("file_").is_some_and(|r| !r.is_empty() && r.bytes().all(|b| b.is_ascii_alphanumeric()))
}

fn req(method: reqwest::Method, path: &str) -> Result<reqwest::RequestBuilder, AppError> {
    Ok(client().request(method, format!("{HOST}{path}")).header("x-api-key", key()?).header("anthropic-version", API_VERSION))
}

/// HTTP 오류를 사용자에게 보일 한 줄로. 로그엔 무엇을 하다 몇 번이 왔는지만
fn fail(what: &str, status: reqwest::StatusCode) -> AppError {
    log::warn!("Claude 파일 {what} 실패: {}", status.as_u16());
    AppError::msg(match status.as_u16() {
        401 | 403 => "Claude API 키가 맞지 않아. 설정 → 모델 프로필에서 다시 넣어줘.".to_string(),
        413 => "파일이 너무 커서 못 올렸어.".to_string(),
        429 => "Claude 서버가 잠깐 막았어. 조금 있다가 다시 해줘.".to_string(),
        s => format!("Claude 파일 서버 오류({s})."),
    })
}

fn net(what: &str, e: reqwest::Error) -> AppError {
    log::warn!("Claude 파일 {what} 실패: 연결({})", if e.is_timeout() { "시간 초과" } else { "끊김" });
    AppError::msg("Claude 서버에 닿지 않아. 인터넷 연결을 확인해줘.")
}

// ── 지울 목록 ──

static PENDING_LOCK: Mutex<()> = Mutex::new(());

fn pending_path(dir: &Path) -> PathBuf {
    dir.join(".claude-files.json")
}

fn pending_edit(dir: &Path, f: impl FnOnce(&mut Vec<String>)) {
    let _g = PENDING_LOCK.lock();
    let p = pending_path(dir);
    let mut ids: Vec<String> = std::fs::read(&p).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    f(&mut ids);
    ids.retain(|i| valid_id(i));
    ids.dedup();
    let _ = std::fs::write(&p, serde_json::to_vec(&ids).unwrap_or_default());
}

fn pending_list(dir: &Path) -> Vec<String> {
    let _g = PENDING_LOCK.lock();
    std::fs::read(pending_path(dir)).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

/// 지울 것으로 적어 둔다(만든 파일 id 도 받은 뒤 지우려고 적는다)
pub fn remember(dir: &Path, id: &str) {
    if valid_id(id) {
        pending_edit(dir, |v| v.push(id.to_string()));
    }
}

// ── 올리기·받기·지우기 ──

#[derive(Deserialize)]
struct Uploaded {
    id: String,
}

/// multipart 이름 칸에 넣을 수 있게: API 가 금하는 글자(< > : " | ? * \ / 와 제어 문자)를 _ 로, 1–255자
fn safe_filename(name: &str) -> String {
    let s: String = name.chars().map(|c| if "<>:\"|?*\\/".contains(c) || (c as u32) < 32 { '_' } else { c }).collect();
    let s = s.trim();
    let s: String = if s.is_empty() { "document".into() } else { s.chars().take(200).collect() };
    s
}

/// 원본(또는 as_text 면 바꾼 글 .md)을 올리고 file_id 를 돌려준다. 1시간 만료, 지울 목록에 적는다
pub async fn upload(dir: &Path, hash: &str, name: &str, as_text: bool) -> Result<String, AppError> {
    let (bytes, filename, mime) = if as_text {
        let text = store::text(dir, hash).ok_or_else(|| AppError::msg("이 기기에는 그 문서가 없어."))?;
        let stem = name.rsplit_once('.').map_or(name, |(s, _)| s);
        (text.into_bytes(), format!("{stem}.md"), "text/plain")
    } else {
        let (path, kind) = store::find(dir, hash).ok_or_else(|| AppError::msg("이 기기에는 그 문서가 없어."))?;
        (std::fs::read(&path)?, name.to_string(), kind.mime())
    };
    let boundary = format!("nekodesk{}", &store::hash_of(&bytes)[..24]);
    let mut body = Vec::with_capacity(bytes.len() + 512);
    body.extend_from_slice(
        format!(
            "--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{}\"\r\nContent-Type: {mime}\r\n\r\n",
            safe_filename(&filename)
        )
        .as_bytes(),
    );
    body.extend_from_slice(&bytes);
    body.extend_from_slice(format!("\r\n--{boundary}\r\nContent-Disposition: form-data; name=\"expires_in_seconds\"\r\n\r\n{EXPIRES_IN}\r\n--{boundary}--\r\n").as_bytes());
    let res = req(reqwest::Method::POST, "/v1/files")?
        .header("content-type", format!("multipart/form-data; boundary={boundary}"))
        .body(body)
        .send()
        .await
        .map_err(|e| net("올리기", e))?;
    if !res.status().is_success() {
        return Err(fail("올리기", res.status()));
    }
    let up: Uploaded = res.json().await.map_err(|e| net("올리기", e))?;
    if !valid_id(&up.id) {
        return Err(AppError::msg("Claude 파일 서버 답을 못 읽었어."));
    }
    remember(dir, &up.id);
    Ok(up.id)
}

#[derive(Deserialize, Serialize)]
pub struct Meta {
    pub filename: String,
    #[serde(default)]
    pub size_bytes: u64,
    #[serde(default)]
    pub downloadable: bool,
}

pub async fn meta(id: &str) -> Result<Meta, AppError> {
    if !valid_id(id) {
        return Err(AppError::msg("파일 id 가 이상해."));
    }
    let res = req(reqwest::Method::GET, &format!("/v1/files/{id}"))?.send().await.map_err(|e| net("정보", e))?;
    if !res.status().is_success() {
        return Err(fail("정보", res.status()));
    }
    res.json().await.map_err(|e| net("정보", e))
}

#[derive(Serialize)]
pub struct DocFile {
    pub hash: String,
    pub kind: Kind,
    pub parts: u32,
    pub name: String,
    pub size: u64,
}

/// 만든 파일을 받아 이 기기 보관함에 넣고(글도 바꿔 둔다) 돌려준다. 이 앱이 여는 형식(PDF·docx·xlsx·pptx)만 받는다
pub async fn download(dir: &Path, id: &str) -> Result<DocFile, AppError> {
    let m = meta(id).await?;
    let kind = Kind::of(&m.filename).ok_or_else(|| AppError::msg("만든 파일이 이 앱에서 열 수 없는 형식이야."))?;
    let res = req(reqwest::Method::GET, &format!("/v1/files/{id}/content"))?.send().await.map_err(|e| net("받기", e))?;
    if !res.status().is_success() {
        return Err(fail("받기", res.status()));
    }
    if res.content_length().is_some_and(|n| n > MAX_DOWNLOAD as u64) {
        return Err(AppError::msg("만든 파일이 너무 커서 못 받았어."));
    }
    let bytes = res.bytes().await.map_err(|e| net("받기", e))?;
    if bytes.len() > MAX_DOWNLOAD {
        return Err(AppError::msg("만든 파일이 너무 커서 못 받았어."));
    }
    let hash = store::put(dir, kind, &bytes)?;
    // 글로 바꿔 두면 대화에서 다시 읽을 수 있다(doc.read). 못 바꿔도 파일은 준다
    let parts = match super::extract(kind, &bytes) {
        Ok(x) => {
            let _ = store::put_text(dir, &hash, &x.text);
            x.parts
        }
        Err(_) => 0,
    };
    Ok(DocFile { hash, kind, parts, name: m.filename, size: bytes.len() as u64 })
}

/// 지운다. 없으면(이미 지움·만료) 지운 것으로 친다. 지우면 목록에서 뺀다
pub async fn delete(dir: &Path, id: &str) -> Result<(), AppError> {
    if !valid_id(id) {
        return Err(AppError::msg("파일 id 가 이상해."));
    }
    let res = req(reqwest::Method::DELETE, &format!("/v1/files/{id}"))?.send().await.map_err(|e| net("지우기", e))?;
    if res.status().is_success() || res.status() == reqwest::StatusCode::NOT_FOUND {
        pending_edit(dir, |v| v.retain(|x| x != id));
        Ok(())
    } else {
        Err(fail("지우기", res.status()))
    }
}

/// 지난번에 못 지운 것을 다시 지운다. 지운 수
pub async fn cleanup(dir: &Path) -> usize {
    let mut n = 0;
    for id in pending_list(dir) {
        if delete(dir, &id).await.is_ok() {
            n += 1;
        }
    }
    n
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ids_names_and_pending_list() {
        assert!(valid_id("file_011CNha8iCJcU1wXNR6q4V8w"));
        for bad in ["file_", "file_../x", "abc", "file_a/b", "file_a b"] {
            assert!(!valid_id(bad), "{bad}");
        }
        assert_eq!(safe_filename("보고서: 1/2 \"초안\".docx"), "보고서_ 1_2 _초안_.docx");
        assert_eq!(safe_filename("  "), "document");
        let dir = std::env::temp_dir().join(format!("nekodesk-claude-files-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        remember(&dir, "file_a1");
        remember(&dir, "file_b2");
        remember(&dir, "bad id");
        assert_eq!(pending_list(&dir), vec!["file_a1".to_string(), "file_b2".to_string()]);
        pending_edit(&dir, |v| v.retain(|x| x != "file_a1"));
        assert_eq!(pending_list(&dir), vec!["file_b2".to_string()]);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
