//! 첨부 원본 보관: 앱 데이터 `attachments/<sha256>.<확장자>` 와 바꾼 글 `<sha256>.md`. 대화 DB 에는 해시만 간다(크다).
//! 동기화하지 않는다 — 다른 기기에선 원본이 없다(has = false, 화면이 "만든 기기에서 볼 수 있습니다").
//! ponytail: 대화를 지울 때 같이 지우지 않고, 총량이 MAX_TOTAL 을 넘으면 오래 안 쓴 것부터 지운다. 대화별로 지우려면 해시 → 대화 표가 필요하다.

use super::Kind;
use crate::error::AppError;
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use std::time::SystemTime;
use tauri::Manager;

const MAX_TOTAL: u64 = 500 << 20;

pub fn dir(app: &tauri::AppHandle) -> Result<PathBuf, AppError> {
    let base = app.path().app_data_dir()?;
    // DB·보관함과 같은 규칙: dev 빌드는 따로 둔다
    let base = if cfg!(debug_assertions) { base.parent().unwrap_or(&base).join("nekodesk-dev") } else { base };
    let dir = base.join("attachments");
    std::fs::create_dir_all(&dir)?;
    Ok(dir)
}

/// 해시는 소문자 16진 64자만 받는다(경로에 그대로 쓰니까)
pub fn valid_hash(h: &str) -> bool {
    h.len() == 64 && h.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

pub fn hash_of(bytes: &[u8]) -> String {
    Sha256::digest(bytes).iter().map(|b| format!("{b:02x}")).collect()
}

/// 원본을 넣는다(같은 내용이면 그대로 둔다). 해시를 돌려준다
pub fn put(dir: &Path, kind: Kind, bytes: &[u8]) -> Result<String, AppError> {
    put_new(dir, kind, bytes).map(|(hash, _)| hash)
}

/// put 과 같고, 이번에 새로 넣었는지도 — 넣은 뒤 읽다 실패하면 새로 넣은 것만 지운다(doc_attach 의 PDF)
pub fn put_new(dir: &Path, kind: Kind, bytes: &[u8]) -> Result<(String, bool), AppError> {
    let hash = hash_of(bytes);
    let path = path_of(dir, &hash, kind);
    let created = !path.exists();
    if created {
        std::fs::write(&path, bytes)?;
        prune(dir, MAX_TOTAL);
    }
    touch(&path);
    Ok((hash, created))
}

/// 원본 파일 자리(있는지는 안 본다)
pub fn path_of(dir: &Path, hash: &str, kind: Kind) -> PathBuf {
    dir.join(format!("{hash}.{}", kind.ext()))
}

pub fn put_text(dir: &Path, hash: &str, text: &str) -> Result<(), AppError> {
    std::fs::write(dir.join(format!("{hash}.md")), text)?;
    Ok(())
}

/// 원본 경로와 형식. 없으면 None
pub fn find(dir: &Path, hash: &str) -> Option<(PathBuf, Kind)> {
    if !valid_hash(hash) {
        return None;
    }
    [Kind::Pdf, Kind::Docx, Kind::Xlsx, Kind::Pptx, Kind::Hwpx, Kind::Hwp].into_iter().find_map(|k| {
        let p = dir.join(format!("{hash}.{}", k.ext()));
        p.is_file().then(|| {
            touch(&p);
            (p, k)
        })
    })
}

pub fn text(dir: &Path, hash: &str) -> Option<String> {
    if !valid_hash(hash) {
        return None;
    }
    std::fs::read_to_string(dir.join(format!("{hash}.md"))).ok()
}

/// 쓴 때를 적는다(오래 안 쓴 것부터 지우는 데 쓴다)
fn touch(p: &Path) {
    if let Ok(f) = std::fs::File::options().append(true).open(p) {
        let _ = f.set_modified(SystemTime::now());
    }
}

/// 총량이 max 를 넘으면 오래 안 쓴 원본(과 그 글)부터 지운다
fn prune(dir: &Path, max: u64) {
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    let mut files: Vec<(SystemTime, u64, PathBuf)> = rd
        .filter_map(|e| e.ok())
        .filter_map(|e| {
            let m = e.metadata().ok()?;
            m.is_file().then(|| (m.modified().unwrap_or(SystemTime::UNIX_EPOCH), m.len(), e.path()))
        })
        .collect();
    let mut total: u64 = files.iter().map(|f| f.1).sum();
    if total <= max {
        return;
    }
    files.sort_by_key(|f| f.0);
    for (_, len, p) in files {
        if total <= max {
            break;
        }
        if std::fs::remove_file(&p).is_ok() {
            total = total.saturating_sub(len);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn put_find_text_and_prune() {
        let dir = std::env::temp_dir().join(format!("nekodesk-office-store-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let h = put(&dir, Kind::Docx, b"hello").unwrap();
        assert!(valid_hash(&h));
        assert_eq!(put(&dir, Kind::Docx, b"hello").unwrap(), h);
        // 같은 내용을 또 넣으면 새로 넣은 게 아니다(읽다 실패해도 지우면 안 되는 것)
        assert_eq!(put_new(&dir, Kind::Docx, b"hello").unwrap(), (h.clone(), false));
        let (w, created) = put_new(&dir, Kind::Docx, b"world").unwrap();
        assert!(created);
        assert_eq!(path_of(&dir, &h, Kind::Docx), dir.join(format!("{h}.docx")));
        std::fs::remove_file(path_of(&dir, &w, Kind::Docx)).unwrap(); // 아래 지우는 순서 시험에 끼지 않게
        assert_eq!(find(&dir, &h).map(|f| f.1), Some(Kind::Docx));
        assert!(find(&dir, "../etc").is_none());
        // find 가 찍은 시각(정밀)과 글 파일을 쓴 시각(파일 시스템이 거칠게 찍는다)이 뒤집히지 않게 띄운다
        std::thread::sleep(std::time::Duration::from_millis(20));
        put_text(&dir, &h, "글").unwrap();
        assert_eq!(text(&dir, &h).as_deref(), Some("글"));
        std::thread::sleep(std::time::Duration::from_millis(20));
        let h2 = put(&dir, Kind::Pdf, &[0u8; 64]).unwrap();
        prune(&dir, 70); // 오래된 것부터: docx 원본과 글이 먼저 지워진다
        assert!(find(&dir, &h).is_none());
        assert!(find(&dir, &h2).is_some());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
