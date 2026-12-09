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

#[cfg(any(target_os = "macos", target_os = "ios"))]
mod kit {
    use objc2::msg_send;
    use objc2::runtime::{AnyClass, AnyObject, Bool};
    use std::ffi::{c_char, c_void, CStr};

    pub unsafe fn string(s: *mut AnyObject) -> String {
        if s.is_null() {
            return String::new();
        }
        let p: *const c_char = msg_send![s, UTF8String];
        if p.is_null() { String::new() } else { CStr::from_ptr(p).to_string_lossy().into_owned() }
    }

    /// 바이트 → PDFDocument(+1 retain — 부른 쪽이 release). 암호·깨짐은 사용자에게 보일 까닭
    pub unsafe fn open(bytes: &[u8]) -> Result<*mut AnyObject, String> {
        let (Some(data_cls), Some(doc_cls)) = (AnyClass::get(c"NSData"), AnyClass::get(c"PDFDocument")) else {
            return Err("이 기기에서 PDF 를 읽을 수 없어.".into());
        };
        let data: *mut AnyObject = msg_send![data_cls, dataWithBytes: bytes.as_ptr() as *const c_void, length: bytes.len()];
        if data.is_null() {
            return Err("PDF 를 읽지 못했어.".into());
        }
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

    pub unsafe fn bytes_of(data: *mut AnyObject) -> Vec<u8> {
        if data.is_null() {
            return Vec::new();
        }
        let len: usize = msg_send![data, length];
        let p: *const u8 = msg_send![data, bytes];
        if p.is_null() || len == 0 { Vec::new() } else { std::slice::from_raw_parts(p, len).to_vec() }
    }
}

/// 쪽마다 글, 쪽 수, 목차. 암호가 걸렸거나 PDF 가 아니면 사용자에게 보일 까닭. `on_page(읽은 쪽, 전체 쪽)` — 붙이는 칩의 진행 막대
#[cfg(any(target_os = "macos", target_os = "ios"))]
pub fn read(bytes: &[u8], on_page: &mut dyn FnMut(u32, u32)) -> Result<Read, String> {
    use objc2::msg_send;
    use objc2::rc::autoreleasepool;
    use objc2::runtime::AnyObject;
    autoreleasepool(|_| unsafe {
        let doc = kit::open(bytes)?;
        let n: usize = msg_send![doc, pageCount];
        let mut pages = Vec::with_capacity(n);
        for i in 0..n {
            let page: *mut AnyObject = msg_send![doc, pageAtIndex: i];
            let s: *mut AnyObject = if page.is_null() { std::ptr::null_mut() } else { msg_send![page, string] };
            pages.push(kit::string(s));
            on_page(i as u32 + 1, n as u32);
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

/// `from`–`to` 쪽(1부터, 끝은 문서 끝으로 줄인다)을 떼어 새 PDF 로. `max` 바이트를 넘으면 뒤쪽을 반씩 줄인다.
/// (실제 from, 실제 to, PDF 바이트). 한 쪽만으로도 넘거나 범위가 문서 밖이면 까닭
#[cfg(any(target_os = "macos", target_os = "ios"))]
pub fn subset_fit(bytes: &[u8], from: u32, to: u32, max: usize) -> Result<(u32, u32, Vec<u8>), String> {
    use objc2::msg_send;
    use objc2::rc::autoreleasepool;
    use objc2::runtime::{AnyClass, AnyObject};
    let doc_cls = AnyClass::get(c"PDFDocument").ok_or("이 기기에서 PDF 를 읽을 수 없어.")?;
    autoreleasepool(|_| unsafe {
        let doc = kit::open(bytes)?;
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
            let out: *mut AnyObject = msg_send![doc_cls, alloc];
            let out: *mut AnyObject = msg_send![out, init];
            for (j, i) in (from as usize - 1..to).enumerate() {
                let page: *mut AnyObject = msg_send![doc, pageAtIndex: i];
                if page.is_null() {
                    continue;
                }
                // 다른 문서의 쪽은 사본으로 넣는다(원래 문서에서 빼 가지 않게)
                let copy: *mut AnyObject = msg_send![page, copy];
                let _: () = msg_send![out, insertPage: copy, atIndex: j];
                let _: () = msg_send![copy, release];
            }
            let data: *mut AnyObject = msg_send![out, dataRepresentation];
            let pdf = kit::bytes_of(data);
            let _: () = msg_send![out, release];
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
pub fn read(_bytes: &[u8], _on_page: &mut dyn FnMut(u32, u32)) -> Result<Read, String> {
    Err("이 기기에서 PDF 를 읽을 수 없어.".into())
}

#[cfg(not(any(target_os = "macos", target_os = "ios")))]
pub fn subset_fit(_bytes: &[u8], _from: u32, _to: u32, _max: usize) -> Result<(u32, u32, Vec<u8>), String> {
    Err("이 기기에서 PDF 를 읽을 수 없어.".into())
}
