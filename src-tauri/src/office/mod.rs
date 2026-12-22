//! 오피스 문서 읽기·고치기(docs/neko-office-docs.md). 맥·폰 같은 코드다.
//!
//! - 읽기: 첨부한 원본을 앱 데이터 `attachments/` 에 두고(store), 글과 표(마크다운)로 바꾼다. PDF 는 작은 모델용 글과 목차만 뽑는다
//!   (Claude 에는 원본 PDF 를 문서 블록으로 보낸다 — 크면 쪽 묶음으로 떼어서, commands::doc_pdf_pages). 옛 한글(HWP)은 hwp.rs.
//! - 고치기·만들기(doc.make)는 Claude Files API 로 원본을 올리고 결과를 받는다(claude_files).
//!
//! 로그에는 까닭만 남긴다. 파일 이름·경로·내용·file_id 는 적지 않는다.

mod chart;
pub mod claude_files;
pub mod commands;
mod hwp;
mod md;
mod ooxml;
mod pdf;
mod preview;
pub mod store;
mod xlsx;

use serde::Serialize;
use std::io::Cursor;

#[derive(Serialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Pdf,
    Docx,
    Xlsx,
    Pptx,
    Hwpx,
    /// 옛 한글(HWP 5.x). 읽기만 — 만들기·고치기는 Word 로(doc.make)
    Hwp,
}

impl Kind {
    /// 확장자로(대소문자 무시). 다른 형식이면 None
    pub fn of(name: &str) -> Option<Kind> {
        let ext = name.rsplit_once('.')?.1.to_ascii_lowercase();
        Some(match ext.as_str() {
            "pdf" => Kind::Pdf,
            "docx" => Kind::Docx,
            "xlsx" => Kind::Xlsx,
            "pptx" => Kind::Pptx,
            "hwpx" => Kind::Hwpx,
            "hwp" => Kind::Hwp,
            _ => return None,
        })
    }
    pub fn ext(self) -> &'static str {
        match self {
            Kind::Pdf => "pdf",
            Kind::Docx => "docx",
            Kind::Xlsx => "xlsx",
            Kind::Pptx => "pptx",
            Kind::Hwpx => "hwpx",
            Kind::Hwp => "hwp",
        }
    }
    pub fn mime(self) -> &'static str {
        match self {
            Kind::Pdf => "application/pdf",
            Kind::Docx => "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            Kind::Xlsx => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            Kind::Pptx => "application/vnd.openxmlformats-officedocument.presentationml.presentation",
            Kind::Hwpx => "application/hwp+zip",
            Kind::Hwp => "application/x-hwp",
        }
    }
    /// 받는 파일 크기 상한. PDF 는 원본을 이 기기에 두고 Claude 에는 쪽 묶음으로 떼어 보내므로(요청 32MB 와 따로) 크게 받는다 —
    /// 이 기기 보관함 총량(store MAX_TOTAL 500MB)에 서넛은 들어간다. 폰 메모리는 파일을 매핑해 열고 앞쪽만 읽어 맞춘다(attach_pages)
    pub fn max_bytes(self) -> usize {
        if self == Kind::Pdf { PDF_MAX_BYTES } else { 20 << 20 }
    }
}

pub const PDF_MAX_BYTES: usize = 150 << 20;

/// 폰에서 큰 PDF 를 붙일 때 글로 읽어 두는 앞쪽 수 — 20MB 넘는 파일은 40쪽, 그보다 작아도 100쪽까지.
/// 나머지 쪽은 doc.read 가 쪽 범위로 원본에서 읽는다(commands::doc_pdf_text). 쪽을 읽을수록 PDFKit 이 붙잡는 메모리가 늘어,
/// 수백 쪽을 한 번에 읽다 iOS 가 앱을 껐다(88MB·38MB 문제집 PDF 두 개, 2026-12-09). 맥은 다 읽는다
pub fn attach_pages(size: usize) -> u32 {
    if !cfg!(target_os = "ios") {
        u32::MAX
    } else if size > 20 << 20 {
        40
    } else {
        100
    }
}

pub fn too_big(kind: Kind) -> String {
    format!("파일이 너무 커({}MB 까지 읽어).", kind.max_bytes() >> 20)
}

/// 저장 글 상한(글자). 넘으면 자르고 truncated. 모델에 얼마나 싣는지는 화면이 정한다
pub const MAX_TEXT_CHARS: usize = 2_000_000;

#[derive(Serialize, Debug)]
pub struct Extracted {
    pub text: String,
    /// 쪽·시트·슬라이드 수(docx 는 0, hwpx·hwp 는 구역 수)
    pub parts: u32,
    pub truncated: bool,
    /// 사용자에게 보일 한 줄씩(글이 없는 스캔 PDF 등). 못 읽은 것은 Err 로 간다
    pub warnings: Vec<String>,
}

/// 원본 바이트 → 마크다운 글. 실패는 사용자에게 보일 한 줄
pub fn extract(kind: Kind, bytes: &[u8]) -> Result<Extracted, String> {
    extract_with(kind, bytes, &mut |_, _| {})
}

/// extract 에 진행 알림을 단 것 — PDF 만 쪽마다 `on_page(읽은 쪽, 전체 쪽)`(붙이는 칩의 진행 막대). 다른 형식은 금방 끝나 안 부른다
pub fn extract_with(kind: Kind, bytes: &[u8], on_page: &mut dyn FnMut(u32, u32)) -> Result<Extracted, String> {
    if bytes.len() > kind.max_bytes() {
        return Err(too_big(kind));
    }
    let mut warnings = Vec::new();
    let (text, parts) = match kind {
        Kind::Pdf => pdf_text(pdf::read(pdf::Src::Bytes(bytes), u32::MAX, on_page)?, &mut warnings),
        Kind::Hwp => hwp::read(bytes)?,
        Kind::Xlsx => {
            unpacked_ok(bytes).ok_or_else(|| "엑셀 파일을 읽지 못했어(깨졌거나 풀면 너무 커).".to_string())?;
            xlsx::read(bytes)?
        }
        Kind::Docx | Kind::Pptx | Kind::Hwpx => {
            unpacked_ok(bytes).ok_or_else(|| not_readable(kind))?;
            let mut z = zip::ZipArchive::new(Cursor::new(bytes)).map_err(|_| not_readable(kind))?;
            // 암호 건 오피스 문서는 zip 이 아니라 OLE 묶음이라 위에서 걸린다. 한글 배포용(HWPX)은 본문이 암호화돼 글이 안 나온다
            let got = match kind {
                Kind::Docx => ooxml::docx(&mut z).map(|t| (t, 0)),
                Kind::Pptx => ooxml::pptx(&mut z),
                _ => ooxml::hwpx(&mut z),
            };
            got.ok_or_else(|| not_readable(kind))?
        }
    };
    Ok(finish(kind, text, parts, warnings))
}

/// 웹에서 받은 문서의 앞부분(http/scrape). PDF 는 WEB_PDF_PAGES 쪽까지만 연다 — 앞 2만 자만 쓰는데 수백 쪽을 다 읽으면 메모리만 찬다
/// (attach_pages 참고). 글이 없으면(스캔 PDF·빈 문서) None
pub fn extract_web(kind: Kind, bytes: &[u8]) -> Result<Option<String>, String> {
    const WEB_PDF_PAGES: u32 = 40;
    if kind != Kind::Pdf {
        return Ok(Some(extract(kind, bytes)?.text).filter(|t| !t.trim().is_empty()));
    }
    let r = pdf::read(pdf::Src::Bytes(bytes), WEB_PDF_PAGES, &mut |_, _| {})?;
    if r.pages.iter().all(|p| p.trim().is_empty()) {
        return Ok(None);
    }
    Ok(Some(r.pages.iter().enumerate().map(|(i, p)| format!("## 쪽 {}\n{}", i + 1, p.trim())).collect::<Vec<_>>().join("\n\n")))
}

/// 보관한 PDF 원본 파일을 글로(붙일 때 — commands::doc_attach). PDFKit 이 파일을 매핑해 열고, 폰은 앞쪽만 읽는다(attach_pages)
pub fn extract_pdf_file(path: &std::path::Path, size: usize, on_page: &mut dyn FnMut(u32, u32)) -> Result<Extracted, String> {
    if size > Kind::Pdf.max_bytes() {
        return Err(too_big(Kind::Pdf));
    }
    let mut warnings = Vec::new();
    let (text, parts) = pdf_text(pdf::read(pdf::Src::File(path), attach_pages(size), on_page)?, &mut warnings);
    Ok(finish(Kind::Pdf, text, parts, warnings))
}

/// PDF 쪽 글 → 마크다운: 목차(있으면), 앞쪽만 읽었으면 그 안내 한 줄, "## 쪽 n" 마다 글
fn pdf_text(r: pdf::Read, warnings: &mut Vec<String>) -> (String, u32) {
    if r.pages.iter().all(|p| p.trim().is_empty()) {
        warnings.push("PDF 에 글이 없어(스캔한 그림 PDF 같아). 글로는 못 읽었어.".into());
    }
    // 목차가 있으면 맨 앞에(쪽 머리 앞 — doc.read 가 범위 없이 읽을 때와 큰 PDF 의 안내에 실린다)
    let toc = (!r.outline.is_empty()).then(|| {
        let lines = r.outline.iter().map(|(d, label, page)| {
            format!("{}- {label}{}", "  ".repeat(*d as usize), if *page > 0 { format!(" (쪽 {page})") } else { String::new() })
        });
        format!("## 목차\n{}", lines.collect::<Vec<_>>().join("\n"))
    });
    // 폰이 앞쪽만 읽었으면 쪽 머리 앞에 적는다(모델이 없는 쪽을 없는 줄 알지 않게)
    let read = r.pages.len() as u32;
    let rest = (read < r.count).then(|| format!("(붙일 때 앞 {read}쪽만 글로 읽어 뒀다 — 전체 {}쪽. 다른 쪽은 doc.read 에 쪽 범위로)", r.count));
    let pages = r.pages.iter().enumerate().map(|(i, p)| format!("## 쪽 {}\n{}", i + 1, p.trim()));
    (toc.into_iter().chain(rest).chain(pages).collect::<Vec<_>>().join("\n\n"), r.count)
}

/// 글자 수 상한으로 자르고, 글이 없는 문서(PDF 말고)는 알린다
fn finish(kind: Kind, text: String, parts: u32, mut warnings: Vec<String>) -> Extracted {
    let (text, truncated) = cap(text, MAX_TEXT_CHARS);
    if text.trim().is_empty() && kind != Kind::Pdf {
        warnings.push("문서에 읽을 글이 없어.".into());
    }
    Extracted { text, parts, truncated, warnings }
}

/// 묶음(zip)을 풀었을 때의 크기: 파일 하나 64MB, 합 256MB, 파일 수 1만 개까지. 넘으면 None(압축 폭탄으로 메모리가 차지 않게).
/// 적힌 크기는 믿지 않고 실제로 풀어 세되, 상한을 넘는 순간 멈춘다(메모리에 담지 않고 버린다). 묶음이 아니어도 None
fn unpacked_ok(bytes: &[u8]) -> Option<()> {
    use std::io::Read;
    const ONE: u64 = 64 << 20;
    const ALL: u64 = 256 << 20;
    let mut z = zip::ZipArchive::new(Cursor::new(bytes)).ok()?;
    if z.len() > 10_000 {
        return None;
    }
    let mut total = 0u64;
    for i in 0..z.len() {
        let f = z.by_index(i).ok()?;
        let n = std::io::copy(&mut f.take(ONE.min(ALL - total) + 1), &mut std::io::sink()).ok()?;
        total += n;
        if n > ONE || total > ALL {
            return None;
        }
    }
    Some(())
}

fn not_readable(kind: Kind) -> String {
    match kind {
        Kind::Docx => "워드 파일을 읽지 못했어(암호가 걸렸거나 깨졌어. 옛 .doc 은 못 읽어).".into(),
        Kind::Pptx => "파워포인트 파일을 읽지 못했어(암호가 걸렸거나 깨졌어. 옛 .ppt 는 못 읽어).".into(),
        Kind::Hwpx => "한글(HWPX) 파일을 읽지 못했어(암호가 걸렸거나 깨졌어).".into(),
        _ => "파일을 읽지 못했어.".into(),
    }
}

/// 글자 수 상한으로 자른다(글자 경계)
fn cap(text: String, max: usize) -> (String, bool) {
    match text.char_indices().nth(max) {
        Some((at, _)) => (text[..at].to_string(), true),
        None => (text, false),
    }
}

#[cfg(test)]
mod tests;
