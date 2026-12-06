//! PDF → 쪽마다 글. 작은 모델용이다(Claude 에는 원본 PDF 를 문서 블록으로 그대로 보낸다 — agent/claude-messages.ts).
//! 맥·폰 같은 PDFKit(`PDFDocument`)을 objc 로 바로 부른다. 폰은 Xcode 프로젝트에 PDFKit 이 붙어 있어야 한다(정적 라이브러리의
//! 링크 지시는 최종 링크로 안 넘어간다 — gen/apple/project.yml·pbxproj·tauri.ios.conf.json).

#[cfg(target_os = "macos")]
#[link(name = "PDFKit", kind = "framework")]
extern "C" {}

/// (쪽마다 글, 쪽 수). 암호가 걸렸거나 PDF 가 아니면 사용자에게 보일 까닭
#[cfg(any(target_os = "macos", target_os = "ios"))]
pub fn pages(bytes: &[u8]) -> Result<(Vec<String>, u32), String> {
    use objc2::msg_send;
    use objc2::rc::autoreleasepool;
    use objc2::runtime::{AnyClass, AnyObject, Bool};
    use std::ffi::{c_char, c_void, CStr};
    let (Some(data_cls), Some(doc_cls)) = (AnyClass::get(c"NSData"), AnyClass::get(c"PDFDocument")) else {
        return Err("이 기기에서 PDF 를 읽을 수 없어.".into());
    };
    autoreleasepool(|_| unsafe {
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
        let n: usize = msg_send![doc, pageCount];
        let mut out = Vec::with_capacity(n);
        for i in 0..n {
            let page: *mut AnyObject = msg_send![doc, pageAtIndex: i];
            let s: *mut AnyObject = if page.is_null() { std::ptr::null_mut() } else { msg_send![page, string] };
            let text = if s.is_null() {
                String::new()
            } else {
                let p: *const c_char = msg_send![s, UTF8String];
                if p.is_null() { String::new() } else { CStr::from_ptr(p).to_string_lossy().into_owned() }
            };
            out.push(text);
        }
        let _: () = msg_send![doc, release];
        Ok((out, n as u32))
    })
}

#[cfg(not(any(target_os = "macos", target_os = "ios")))]
pub fn pages(_bytes: &[u8]) -> Result<(Vec<String>, u32), String> {
    Err("이 기기에서 PDF 를 읽을 수 없어.".into())
}
