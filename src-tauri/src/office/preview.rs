//! 기기 훑어보기(Quick Look, 사용자 결정 2026-12-06): 맥·폰의 OS 가 PDF·Word·Excel·PowerPoint 를 그린다. 저장·공유는 그 창의 단추다.
//! 원본은 해시 이름이라 원래 이름으로 임시 폴더에 복사해 연다(창 제목·공유 이름이 해시가 아니게).
//! - 맥: qlmanage -p 로 훑어보기 창을 띄운다.
//!   ponytail: 따로 뜨는 창이다. 앱 안 패널(QLPreviewPanel)은 응답 고리에 컨트롤러를 세워야 해서 미뤘다 — 창이 뒤로 숨는 일이 보이면 그때 바꾼다
//! - 폰: QLPreviewController 를 앱 화면 위에 띄운다(공유 단추로 '파일에 저장'). Xcode 프로젝트에 QuickLook 을 붙였다.

use crate::error::AppError;
use std::path::{Path, PathBuf};

/// 원래 이름으로 임시 폴더에 복사한다. 지난 미리보기 파일은 지운다
pub fn named_copy(src: &Path, name: &str, ext: &str) -> Result<PathBuf, AppError> {
    let dir = std::env::temp_dir().join("nekodesk-preview");
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir)?;
    let base: String = Path::new(name)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("")
        .chars()
        .map(|c| if "/\\:".contains(c) || (c as u32) < 32 { '_' } else { c })
        .collect();
    let base = base.trim().trim_start_matches('.');
    let base = if base.is_empty() { "document" } else { base };
    let file = if base.to_lowercase().ends_with(&format!(".{ext}")) { base.to_string() } else { format!("{base}.{ext}") };
    let dst = dir.join(file);
    std::fs::copy(src, &dst)?;
    Ok(dst)
}

#[cfg(target_os = "macos")]
pub fn open(_window: &tauri::WebviewWindow, path: &Path) -> Result<(), AppError> {
    std::process::Command::new("/usr/bin/qlmanage")
        .arg("-p")
        .arg(path)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn()
        .map_err(|_| AppError::msg("미리보기 창을 못 띄웠어."))?;
    Ok(())
}

#[cfg(target_os = "ios")]
mod ios {
    use objc2::rc::Retained;
    use objc2::runtime::{AnyObject, NSObject};
    use objc2::{define_class, msg_send, AllocAnyThread, DefinedClass};

    pub struct Ivars {
        pub url: Retained<AnyObject>,
    }

    define_class!(
        // QLPreviewControllerDataSource: 파일 하나(NSURL 이 QLPreviewItem 이다)
        #[unsafe(super(NSObject))]
        #[name = "NekoDocPreviewSource"]
        #[ivars = Ivars]
        pub struct Source;

        impl Source {
            #[unsafe(method(numberOfPreviewItemsInPreviewController:))]
            fn count(&self, _controller: *mut AnyObject) -> isize {
                1
            }

            #[unsafe(method(previewController:previewItemAtIndex:))]
            fn item(&self, _controller: *mut AnyObject, _index: isize) -> *mut AnyObject {
                Retained::as_ptr(&self.ivars().url) as *mut AnyObject
            }
        }
    );

    impl Source {
        pub fn new(url: Retained<AnyObject>) -> Retained<Self> {
            let this = Self::alloc().set_ivars(Ivars { url });
            unsafe { msg_send![super(this), init] }
        }
    }

    thread_local! {
        /// 미리보기 창의 dataSource 는 약한 참조라 다음 미리보기까지 붙잡아 둔다(메인 스레드)
        pub static KEEP: std::cell::RefCell<Option<Retained<Source>>> = const { std::cell::RefCell::new(None) };
    }
}

#[cfg(target_os = "ios")]
pub fn open(window: &tauri::WebviewWindow, path: &Path) -> Result<(), AppError> {
    use objc2::msg_send;
    use objc2::rc::Retained;
    use objc2::runtime::{AnyClass, AnyObject, Bool};
    let c_path = std::ffi::CString::new(path.to_string_lossy().as_bytes()).map_err(|e| AppError::msg(e.to_string()))?;
    let (tx, rx) = std::sync::mpsc::channel::<bool>();
    window
        .with_webview(move |webview| unsafe {
            let controller = webview.view_controller() as *mut AnyObject;
            let classes = (AnyClass::get(c"NSURL"), AnyClass::get(c"NSString"), AnyClass::get(c"QLPreviewController"));
            let (Some(url_cls), Some(str_cls), Some(ql_cls)) = classes else { let _ = tx.send(false); return };
            let text: *mut AnyObject = msg_send![str_cls, stringWithUTF8String: c_path.as_ptr()];
            let url: Option<Retained<AnyObject>> = msg_send![url_cls, fileURLWithPath: text];
            let (Some(url), false) = (url, controller.is_null()) else { let _ = tx.send(false); return };
            let source = ios::Source::new(url);
            let ql: *mut AnyObject = msg_send![ql_cls, new];
            if ql.is_null() {
                let _ = tx.send(false);
                return;
            }
            let _: () = msg_send![ql, setDataSource: Retained::as_ptr(&source) as *mut AnyObject];
            let _: () = msg_send![controller, presentViewController: ql, animated: Bool::YES, completion: std::ptr::null_mut::<AnyObject>()];
            let _: () = msg_send![ql, release];
            ios::KEEP.with(|k| *k.borrow_mut() = Some(source));
            let _ = tx.send(true);
        })
        .map_err(|e| AppError::msg(e.to_string()))?;
    if rx.recv_timeout(std::time::Duration::from_secs(5)).unwrap_or(false) {
        Ok(())
    } else {
        Err(AppError::msg("미리보기 창을 못 띄웠어."))
    }
}

#[cfg(not(any(target_os = "macos", target_os = "ios")))]
pub fn open(_window: &tauri::WebviewWindow, _path: &Path) -> Result<(), AppError> {
    Err(AppError::msg("이 기기에서는 미리보기를 못 해."))
}

#[cfg(test)]
mod tests {
    #[test]
    fn copies_under_the_real_name() {
        let src = std::env::temp_dir().join(format!("nekodesk-prev-src-{}", std::process::id()));
        std::fs::write(&src, b"x").unwrap();
        let p = super::named_copy(&src, "../보고서 (네코 수정)", "docx").unwrap();
        assert_eq!(p.file_name().unwrap().to_str().unwrap(), "보고서 (네코 수정).docx");
        let p = super::named_copy(&src, "a.DOCX", "docx").unwrap();
        assert_eq!(p.file_name().unwrap().to_str().unwrap(), "a.DOCX");
        let _ = std::fs::remove_file(&src);
    }
}
