//! PDF → 쪽마다 글과 목차(작은 모델용, 그리고 큰 PDF 의 안내), 쪽 묶음 떼기(큰 PDF 를 Claude 에 쪽 묶음으로 보낼 때 —
//! docs/neko-office-docs.md §1.4). 맥·폰 같은 PDFKit(`PDFDocument`)을 objc 로 바로 부른다. 폰은 Xcode 프로젝트에 PDFKit 이 붙어
//! 있어야 한다(정적 라이브러리의 링크 지시는 최종 링크로 안 넘어간다 — gen/apple/project.yml·pbxproj·tauri.ios.conf.json).

#[cfg(target_os = "macos")]
#[link(name = "PDFKit", kind = "framework")]
extern "C" {}

/// 목차에 싣는 항목 수 상한
#[cfg(any(target_os = "macos", target_os = "ios"))]
const OUTLINE_MAX: usize = 200;

pub struct Read {
    pub pages: Vec<String>,
    pub count: u32,
    /// 목차(깊이 0·1, 이름, 쪽 번호 — 쪽을 모르면 0)
    pub outline: Vec<(u32, String, u32)>,
}

/// PDF 를 어디서 여나. 저장한 파일은 매핑해서 연다(NSDataReadingMappedIfSafe) — 파일 내용을 메모리에 또 복사하지 않아,
/// 큰 PDF 를 붙이거나 쪽을 뗄 때 폰 앱 메모리가 덜 찬다(88MB·38MB PDF 두 개를 같이 붙이다 iOS 가 앱을 껐다, 2026-12-09).
/// 바이트는 NSData 로 복사한다(시험·Files API 에서 받은 결과처럼 파일이 없을 때)
#[derive(Clone, Copy)]
#[cfg_attr(not(any(target_os = "macos", target_os = "ios")), allow(dead_code))]
pub enum Src<'a> {
    Bytes(&'a [u8]),
    File(&'a std::path::Path),
}

#[cfg(any(target_os = "macos", target_os = "ios"))]
mod kit {
    use super::Src;
    use objc2::msg_send;
    use objc2::runtime::{AnyClass, AnyObject, Bool};
    use std::ffi::{c_char, c_void, CStr, CString};

    pub unsafe fn string(s: *mut AnyObject) -> String {
        if s.is_null() {
            return String::new();
        }
        let p: *const c_char = msg_send![s, UTF8String];
        if p.is_null() { String::new() } else { CStr::from_ptr(p).to_string_lossy().into_owned() }
    }

    /// NSData(오토릴리스). 파일은 매핑, 바이트는 복사
    unsafe fn data_of(src: &Src<'_>) -> Result<*mut AnyObject, String> {
        let data_cls = AnyClass::get(c"NSData").ok_or("이 기기에서 PDF 를 읽을 수 없어.")?;
        let data: *mut AnyObject = match src {
            Src::Bytes(bytes) => msg_send![data_cls, dataWithBytes: bytes.as_ptr() as *const c_void, length: bytes.len()],
            Src::File(path) => {
                let str_cls = AnyClass::get(c"NSString").ok_or("이 기기에서 PDF 를 읽을 수 없어.")?;
                let c = CString::new(path.to_string_lossy().into_owned()).map_err(|_| "PDF 를 읽지 못했어.".to_string())?;
                let ns: *mut AnyObject = msg_send![str_cls, stringWithUTF8String: c.as_ptr()];
                if ns.is_null() {
                    return Err("PDF 를 읽지 못했어.".into());
                }
                // NSDataReadingMappedIfSafe = 1 << 0
                let no_error: *mut *mut AnyObject = std::ptr::null_mut();
                msg_send![data_cls, dataWithContentsOfFile: ns, options: 1usize, error: no_error]
            }
        };
        if data.is_null() { Err("PDF 를 읽지 못했어.".into()) } else { Ok(data) }
    }

    /// PDFDocument(+1 retain — 부른 쪽이 release). 암호·깨짐은 사용자에게 보일 까닭
    pub unsafe fn open(src: &Src<'_>) -> Result<*mut AnyObject, String> {
        let doc_cls = AnyClass::get(c"PDFDocument").ok_or("이 기기에서 PDF 를 읽을 수 없어.")?;
        let data = data_of(src)?;
        let doc: *mut AnyObject = msg_send![doc_cls, alloc];
        let doc: *mut AnyObject = msg_send![doc, initWithData: data];
        if doc.is_null() {
            return Err("PDF 파일을 읽지 못했어(깨졌거나 PDF 가 아니야).".into());
        }
        let locked: Bool = msg_send![doc, isLocked];
        if locked.as_bool() {
            let _: () = msg_send![doc, release];
            return Err("암호가 걸린 PDF 라 못 읽었어.".into());
        }
        Ok(doc)
    }

    /// i 번째(0부터) 쪽의 글. 부르는 쪽이 쪽마다 오토릴리스 풀로 감싼다
    pub unsafe fn page_text(doc: *mut AnyObject, i: usize) -> String {
        let page: *mut AnyObject = msg_send![doc, pageAtIndex: i];
        if page.is_null() {
            return String::new();
        }
        let s: *mut AnyObject = msg_send![page, string];
        string(s)
    }

    pub unsafe fn bytes_of(data: *mut AnyObject) -> Vec<u8> {
        if data.is_null() {
            return Vec::new();
        }
        let len: usize = msg_send![data, length];
        let p: *const u8 = msg_send![data, bytes];
        if p.is_null() || len == 0 { Vec::new() } else { std::slice::from_raw_parts(p, len).to_vec() }
    }
}

/// 앞에서 `max_pages` 쪽까지의 글, 전체 쪽 수, 목차. 암호가 걸렸거나 PDF 가 아니면 사용자에게 보일 까닭.
/// `on_page(읽은 쪽, 읽을 쪽)` — 붙이는 칩의 진행 막대. 쪽마다 오토릴리스 풀을 비운다(전엔 문서 끝까지 쌓였다)
#[cfg(any(target_os = "macos", target_os = "ios"))]
pub fn read(src: Src<'_>, max_pages: u32, on_page: &mut dyn FnMut(u32, u32)) -> Result<Read, String> {
    use objc2::msg_send;
    use objc2::rc::autoreleasepool;
    use objc2::runtime::AnyObject;
    autoreleasepool(|_| unsafe {
        let doc = kit::open(&src)?;
        let n: usize = msg_send![doc, pageCount];
        let upto = n.min(max_pages as usize);
        let mut pages = Vec::with_capacity(upto);
        for i in 0..upto {
            pages.push(autoreleasepool(|_| kit::page_text(doc, i)));
            on_page(i as u32 + 1, upto as u32);
        }
        let mut outline = Vec::new();
        let root: *mut AnyObject = msg_send![doc, outlineRoot];
        let mut stack: Vec<(*mut AnyObject, u32)> = if root.is_null() { Vec::new() } else { vec![(root, 0)] };
        // 깊이 우선(차례대로): 노드의 아이들을 거꾸로 쌓는다
        while let Some((node, depth)) = stack.pop() {
            if node != root {
                let label: *mut AnyObject = msg_send![node, label];
                let dest: *mut AnyObject = msg_send![node, destination];
                let page: *mut AnyObject = if dest.is_null() { std::ptr::null_mut() } else { msg_send![dest, page] };
                let at: usize = if page.is_null() { usize::MAX } else { msg_send![doc, indexForPage: page] };
                let label = kit::string(label).split_whitespace().collect::<Vec<_>>().join(" ");
                if !label.is_empty() {
                    outline.push((depth - 1, label, if at < n { at as u32 + 1 } else { 0 }));
                }
                if outline.len() >= OUTLINE_MAX {
                    break;
                }
            }
            if depth < 2 {
                let k: usize = msg_send![node, numberOfChildren];
                for i in (0..k).rev() {
                    let c: *mut AnyObject = msg_send![node, childAtIndex: i];
                    if !c.is_null() {
                        stack.push((c, depth + 1));
                    }
                }
            }
        }
        let _: () = msg_send![doc, release];
        Ok(Read { pages, count: n as u32, outline })
    })
}

/// `from`–`to` 쪽(1부터, 끝은 문서 끝으로 줄인다)의 글: (전체 쪽 수, [(쪽 번호, 글)]). 붙일 때 앞쪽만 읽은 큰 PDF 의 나머지를
/// doc.read 가 쪽 범위로 읽는 길(폰). 범위가 문서 밖이면 까닭
#[cfg(any(target_os = "macos", target_os = "ios"))]
pub fn pages_text(src: Src<'_>, from: u32, to: u32) -> Result<(u32, Vec<(u32, String)>), String> {
    use objc2::msg_send;
    use objc2::rc::autoreleasepool;
    autoreleasepool(|_| unsafe {
        let doc = kit::open(&src)?;
        let n: usize = msg_send![doc, pageCount];
        let got = if from < 1 || from as usize > n {
            Err(format!("쪽 범위가 문서 밖이야(1–{n}쪽)."))
        } else {
            let to = (to as usize).clamp(from as usize, n);
            Ok((from as usize - 1..to).map(|i| (i as u32 + 1, autoreleasepool(|_| kit::page_text(doc, i)))).collect())
        };
        let _: () = msg_send![doc, release];
        got.map(|pages| (n as u32, pages))
    })
}

/// `from`–`to` 쪽(1부터, 끝은 문서 끝으로 줄인다)을 떼어 새 PDF 로. `max` 바이트를 넘으면 뒤쪽을 반씩 줄인다.
/// (실제 from, 실제 to, PDF 바이트). 한 쪽만으로도 넘거나 범위가 문서 밖이면 까닭
#[cfg(any(target_os = "macos", target_os = "ios"))]
pub fn subset_fit(src: Src<'_>, from: u32, to: u32, max: usize) -> Result<(u32, u32, Vec<u8>), String> {
    use objc2::msg_send;
    use objc2::rc::autoreleasepool;
    use objc2::runtime::{AnyClass, AnyObject};
    let doc_cls = AnyClass::get(c"PDFDocument").ok_or("이 기기에서 PDF 를 읽을 수 없어.")?;
    autoreleasepool(|_| unsafe {
        let doc = kit::open(&src)?;
        let n: usize = msg_send![doc, pageCount];
        let done = |r| {
            let _: () = msg_send![doc, release];
            r
        };
        if from < 1 || from as usize > n {
            return done(Err(format!("쪽 범위가 문서 밖이야(1–{n}쪽).")));
        }
        let mut to = (to as usize).clamp(from as usize, n);
        loop {
            // 줄여 가며 다시 만들 때마다 풀을 비운다(만든 PDF 바이트가 줄일 때마다 쌓이지 않게)
            let pdf = autoreleasepool(|_| {
                let out: *mut AnyObject = msg_send![doc_cls, alloc];
                let out: *mut AnyObject = msg_send![out, init];
                // 넣은 수로 자리를 센다 — 빈 쪽을 건너뛰고 쪽 번호로 넣으면 범위 밖 자리라 PDFKit 예외로 앱이 죽는다
                let mut at = 0usize;
                for i in from as usize - 1..to {
                    let page: *mut AnyObject = msg_send![doc, pageAtIndex: i];
                    if page.is_null() {
                        continue;
                    }
                    // 다른 문서의 쪽은 사본으로 넣는다(원래 문서에서 빼 가지 않게)
                    let copy: *mut AnyObject = msg_send![page, copy];
                    let _: () = msg_send![out, insertPage: copy, atIndex: at];
                    let _: () = msg_send![copy, release];
                    at += 1;
                }
                let data: *mut AnyObject = msg_send![out, dataRepresentation];
                let pdf = kit::bytes_of(data);
                let _: () = msg_send![out, release];
                pdf
            });
            if pdf.is_empty() {
                return done(Err("PDF 쪽을 떼어 내지 못했어.".into()));
            }
            if pdf.len() <= max {
                return done(Ok((from, to as u32, pdf)));
            }
            if to == from as usize {
                return done(Err(format!("{from}쪽은 너무 커서 원본으로는 못 보내(글로 보낸다).")));
            }
            to = from as usize + (to - from as usize) / 2;
        }
    })
}

#[cfg(not(any(target_os = "macos", target_os = "ios")))]
pub fn read(_src: Src<'_>, _max_pages: u32, _on_page: &mut dyn FnMut(u32, u32)) -> Result<Read, String> {
    Err("이 기기에서 PDF 를 읽을 수 없어.".into())
}

#[cfg(not(any(target_os = "macos", target_os = "ios")))]
pub fn pages_text(_src: Src<'_>, _from: u32, _to: u32) -> Result<(u32, Vec<(u32, String)>), String> {
    Err("이 기기에서 PDF 를 읽을 수 없어.".into())
}

#[cfg(not(any(target_os = "macos", target_os = "ios")))]
pub fn subset_fit(_src: Src<'_>, _from: u32, _to: u32, _max: usize) -> Result<(u32, u32, Vec<u8>), String> {
    Err("이 기기에서 PDF 를 읽을 수 없어.".into())
}
