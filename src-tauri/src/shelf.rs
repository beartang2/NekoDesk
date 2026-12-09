//! 임시 보관함과 마당 네코 입. 둘은 앱 데이터 폴더의 다른 폴더(shelf/·mouth/)라 서로의 목록에 안 보인다(사용자 2026-12-09,
//! docs/neko-screen-mode.md §7). 같은 함수를 폴더만 바꿔 쓴다.
//!
//! 보관함: 앱 패널에 놓은 파일을 지우기 전까지 들고 있다. 끌어내도(tauri-plugin-drag) 남는다. 웹뷰 드롭엔 경로가 없어
//! 바이트를 받는 `add` 로 넣는다. 입에서 끌어 온 것은 `from_mouth` 로 찾아 경로로 옮긴다(폴더도).
//! 입: 마당 네코에게 놓은 것만 문다(놓기 이벤트의 경로로 `add_paths`, 폴더도). 아치에서 끌어내면 `take` 로 빠진다(한 번 쓰고 끝).
//! 바뀌면 부른 쪽(lib.rs·neko_screen.rs)이 `shelf-changed`·`mouth-changed` 를 보낸다.

use crate::error::AppError;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime};
use tauri::Manager;

#[derive(Serialize)]
pub struct ShelfItem {
    pub name: String,
    pub path: String,
    /// 폴더면 안의 파일을 다 더한 바이트
    pub size: u64,
    pub dir: bool,
}

/// ponytail: 한 번에 넣는 총량 상한(마당 네코 입). 넘으면 하나도 안 넣는다 — 자주 걸리면 올리거나 설정으로.
pub const MAX_ADD: u64 = 2 << 30;
/// 입에 무는 개수 상한 — 아치 칸 수(NekoFileArch ARCH_MAX). 넘게 놓으면 하나도 안 넣는다(안 보여 못 꺼내는 것이 쌓이지 않게).
pub const MOUTH_MAX: usize = 12;
/// 꺼낸 것(아치에서 끌어내 놓음)을 실제로 지우기까지. 받는 앱(Finder 복사)이 아직 읽는 중일 수 있다.
const TAKE_DELAY: Duration = Duration::from_secs(60);
/// 꺼내서 목록에선 뺐지만 아직 안 지운 것과 꺼낸 때.
static TAKEN: Mutex<Vec<(PathBuf, Instant)>> = Mutex::new(Vec::new());
/// 아치에서 끄는 중인 입의 것(놓기 전). 패널이 놓기를 끌기 끝 알림보다 먼저 받아도 `from_mouth` 가 찾게.
static LEAVING: Mutex<Option<PathBuf>> = Mutex::new(None);

fn taken(path: &Path) -> bool {
    TAKEN.lock().is_ok_and(|t| t.iter().any(|(p, _)| p == path))
}

/// 도로 넣었다 — 꺼낸 표시를 거둔다(지우지 않는다).
fn untake(path: &Path) {
    if let Ok(mut t) = TAKEN.lock() {
        t.retain(|(p, _)| p != path);
    }
}

/// 임시 보관함(패널) 폴더. 예전부터 있던 shelf/ 그대로다 — 나누기 전 것은 다 보관함에 남는다.
pub fn dir(app: &tauri::AppHandle) -> Result<PathBuf, AppError> {
    sub(app, "shelf")
}

/// 마당 네코 입 폴더(나눌 때 새로 — 빈 입으로 시작한다).
pub fn mouth_dir(app: &tauri::AppHandle) -> Result<PathBuf, AppError> {
    sub(app, "mouth")
}

fn sub(app: &tauri::AppHandle, name: &str) -> Result<PathBuf, AppError> {
    let base = app.path().app_data_dir()?;
    // DB 와 같은 규칙: dev 빌드는 따로 둔다.
    let base = if cfg!(debug_assertions) {
        base.parent().unwrap_or(&base).join("nekodesk-dev")
    } else {
        base
    };
    let dir = base.join(name);
    std::fs::create_dir_all(&dir)?;
    Ok(dir)
}

pub fn list(dir: &Path) -> Result<Vec<ShelfItem>, AppError> {
    let mut entries: Vec<(SystemTime, ShelfItem)> = std::fs::read_dir(dir)?
        .filter_map(|e| e.ok())
        .filter(|e| e.file_type().map(|t| t.is_file() || t.is_dir()).unwrap_or(false))
        .filter(|e| !e.file_name().to_string_lossy().starts_with('.')) // .DS_Store
        .filter(|e| !taken(&e.path()))
        .filter_map(|e| Some((e.metadata().ok()?.modified().ok()?, item(&e.path()).ok()?)))
        .collect();
    entries.sort_by(|a, b| b.0.cmp(&a.0)); // 최근에 넣은 것부터
    Ok(entries.into_iter().map(|(_, i)| i).collect())
}

pub fn add(dir: &Path, raw_name: &str, bytes: &[u8]) -> Result<ShelfItem, AppError> {
    let name = safe_name(raw_name)?;
    // 보관함에서 끌어낸 걸 도로 놓으면 같은 파일이 온다. 이름과 내용이 같으면 그걸 돌려준다.
    // 프런트에서 막으려 했지만 macOS 드래그 끝 알림이 drop 보다 먼저 와서 놓쳤다.
    let same = dir.join(&name);
    let same_len = std::fs::metadata(&same).is_ok_and(|m| m.is_file() && m.len() == bytes.len() as u64);
    if same_len && std::fs::read(&same).is_ok_and(|b| b == bytes) {
        return fresh(&same);
    }
    let path = free_path(dir, &name);
    std::fs::write(&path, bytes)?;
    fresh(&path)
}

/// 경로로 바로 복사한다(마당 네코 입에 놓은 파일·폴더, 입에서 보관함으로 옮기는 것). 넣은 순서대로 돌려준다.
/// 같은 것이면(파일: 이름·내용, 폴더: 이름·파일 수·총 바이트) 있던 것을 맨 앞으로 올린다. 그 폴더 안의 경로는 복사하지 않는다.
/// 디스크(볼륨)는 통째로 받지 않는다. 크기는 MAX_ADD 를 넘는 순간 그만 잰다 — 큰 디스크를 끝까지 세느라 한참 아무 반응이 없었다.
/// 넣은 뒤 목록이 `max` 개를 넘으면 하나도 안 넣는다.
pub fn add_paths(dir: &Path, paths: &[PathBuf], max: usize) -> Result<Vec<ShelfItem>, AppError> {
    let home = dir.canonicalize()?;
    let outside: Vec<&PathBuf> = paths.iter().filter(|p| !p.canonicalize().is_ok_and(|c| c.starts_with(&home))).collect();
    if outside.iter().any(|p| is_volume(p)) {
        return Err(AppError::msg("디스크(볼륨)는 통째로 못 넣어.")); // 경로는 오류 글에 안 싣는다 — 로그에 남는다
    }
    let total = outside.iter().fold(0, |acc: u64, p| if acc > MAX_ADD { acc } else { acc + tree(p, MAX_ADD - acc).1 });
    if total > MAX_ADD {
        return Err(AppError::msg(format!("한 번에 {}GB 넘게는 못 넣어.", MAX_ADD >> 30)));
    }
    let sames: Vec<Option<PathBuf>> = outside.iter().map(|p| same_in(dir, p)).collect();
    // 목록에 새로 보일 것: 없던 것, 꺼내 둔 것을 도로 넣은 것
    let adds = sames.iter().filter(|s| s.as_deref().map_or(true, taken)).count() + paths.iter().filter(|p| !outside.contains(p) && taken(p)).count();
    if adds > 0 && list(dir)?.len() + adds > max {
        return Err(AppError::msg(format!("{max}개까지만 물 수 있어.")));
    }
    let mut out = Vec::new();
    for p in paths {
        let Some(i) = outside.iter().position(|o| *o == p) else {
            out.push(fresh(p)?);
            continue;
        };
        let dest = match &sames[i] {
            Some(same) => same.clone(),
            None => {
                let to = free_path(dir, &safe_name(&p.to_string_lossy())?);
                if p.is_dir() {
                    copy_tree(p, &to).inspect_err(|_| {
                        let _ = std::fs::remove_dir_all(&to);
                    })?;
                } else {
                    std::fs::copy(p, &to).inspect_err(|_| {
                        let _ = std::fs::remove_file(&to);
                    })?;
                }
                to
            }
        };
        out.push(fresh(&dest)?);
    }
    Ok(out)
}

/// 그 폴더에 이미 있는 같은 것(파일: 이름·내용, 폴더: 이름·파일 수·총 바이트).
fn same_in(dir: &Path, p: &Path) -> Option<PathBuf> {
    let same = dir.join(safe_name(&p.to_string_lossy()).ok()?);
    let hit = if p.is_dir() {
        same.is_dir() && tree(&same, u64::MAX) == tree(p, u64::MAX)
    } else {
        same.is_file() && same_content(&same, p).unwrap_or(false)
    };
    hit.then_some(same)
}

pub fn remove(dir: &Path, raw_name: &str) -> Result<(), AppError> {
    let path = dir.join(safe_name(raw_name)?);
    untake(&path);
    remove_path(&path)
}

/// 아치에서 끌어내 놓았다(입): 목록에서 바로 빼고 TAKE_DELAY 뒤에 지운다. 그 사이 도로 넣으면 남는다.
/// ponytail: 그 전에 앱을 끄면 지우지 못해 다음에 켤 때 목록에 다시 보인다 — 거슬리면 표시를 파일로 남긴다.
pub fn take(dir: &Path, raw_name: &str) -> Result<(), AppError> {
    let path = path_of(dir, raw_name)?;
    let at = Instant::now();
    TAKEN.lock()?.push((path.clone(), at));
    std::thread::spawn(move || {
        std::thread::sleep(TAKE_DELAY);
        let still = TAKEN.lock().is_ok_and(|mut t| {
            let i = t.iter().position(|(p, when)| *p == path && *when == at);
            i.map(|i| t.remove(i)).is_some()
        });
        if still {
            let _ = remove_path(&path);
        }
    });
    Ok(())
}

/// 아치에서 끄기 시작(Some)·끝(None). 끝은 `take` 뒤에 부른다 — 둘 사이에 `from_mouth` 가 못 찾는 틈이 없게.
pub fn leaving(path: Option<PathBuf>) {
    if let Ok(mut l) = LEAVING.lock() {
        *l = path;
    }
}

/// 패널에 놓은 것이 입에서 끌어 온 것(끄는 중이거나 막 꺼낸 것)이면 입 안의 그 경로. 이름과 종류·크기(폴더는 None)가 맞아야
/// 한다 — 꺼낸 지 얼마 안 돼 Finder 에서 같은 이름의 다른 파일을 끌어 오면 그건 웹뷰가 준 바이트로 넣는다.
pub fn from_mouth(raw_name: &str, size: Option<u64>) -> Option<PathBuf> {
    let name = safe_name(raw_name).ok()?;
    let fits = |p: &PathBuf| {
        p.file_name().is_some_and(|n| n == std::ffi::OsStr::new(&name))
            && std::fs::metadata(p).is_ok_and(|m| match size {
                Some(s) => m.is_file() && m.len() == s,
                None => m.is_dir(),
            })
    };
    let out = LEAVING.lock().ok()?.clone().filter(fits);
    out.or_else(|| TAKEN.lock().ok()?.iter().rev().map(|(p, _)| p.clone()).find(fits))
}

/// 그 폴더 안 그 이름의 경로. 웹뷰가 준 이름은 이름 조각만 쓴다. 없거나 이미 꺼냈으면 오류.
pub fn path_of(dir: &Path, raw_name: &str) -> Result<PathBuf, AppError> {
    let path = dir.join(safe_name(raw_name)?);
    if !path.exists() || taken(&path) {
        return Err(AppError::msg("보관함에 없는 파일이야."));
    }
    Ok(path)
}

fn remove_path(path: &Path) -> Result<(), AppError> {
    if path.is_dir() {
        std::fs::remove_dir_all(path)?;
    } else {
        std::fs::remove_file(path)?;
    }
    Ok(())
}

/// 넣었다(같은 것 포함): 수정 시각을 지금으로 — 목록은 최근 것부터라 방금 넣은 것이 맨 앞이다. 꺼낸 표시도 거둔다.
fn fresh(path: &Path) -> Result<ShelfItem, AppError> {
    let _ = std::fs::File::open(path).and_then(|f| f.set_modified(SystemTime::now()));
    untake(path);
    item(path)
}

/// 디스크(볼륨) 자체인가: 마운트 지점은 부모 폴더와 장치 번호가 다르다(/ 는 부모가 없다).
fn is_volume(p: &Path) -> bool {
    use std::os::unix::fs::MetadataExt;
    let Ok(m) = std::fs::metadata(p) else { return false };
    p.parent().and_then(|q| std::fs::metadata(q).ok()).map_or(true, |q| q.dev() != m.dev())
}

/// 폴더 안 (파일 수, 총 바이트). 파일이면 (1, 크기). 심볼릭 링크는 세지 않는다.
/// 바이트가 cap 을 넘으면 거기서 그만 센다(그때 값은 cap 보다 크기만 하면 된다).
fn tree(path: &Path, cap: u64) -> (u64, u64) {
    let Ok(meta) = std::fs::metadata(path) else { return (0, 0) };
    if !meta.is_dir() {
        return (1, meta.len());
    }
    let mut acc = (0, 0);
    for e in std::fs::read_dir(path).into_iter().flatten().flatten() {
        if acc.1 > cap {
            break;
        }
        match e.file_type() {
            Ok(t) if t.is_dir() => {
                let (n, b) = tree(&e.path(), cap - acc.1);
                acc = (acc.0 + n, acc.1 + b);
            }
            Ok(t) if t.is_file() => acc = (acc.0 + 1, acc.1 + e.metadata().map(|m| m.len()).unwrap_or(0)),
            _ => {}
        }
    }
    acc
}

/// 폴더를 통째로 복사한다(파일은 fs::copy — APFS 면 복제라 빠르다).
/// ponytail: 심볼릭 링크는 건너뛴다(앱 번들 안 링크가 빠질 수 있다) — 필요하면 링크로 다시 만든다.
fn copy_tree(from: &Path, to: &Path) -> Result<(), AppError> {
    std::fs::create_dir(to)?;
    for e in std::fs::read_dir(from)? {
        let e = e?;
        let t = e.file_type()?;
        let dest = to.join(e.file_name());
        if t.is_dir() {
            copy_tree(&e.path(), &dest)?;
        } else if t.is_file() {
            std::fs::copy(e.path(), dest)?;
        }
    }
    Ok(())
}

/// 두 파일 내용이 같은가(크기부터 보고 조금씩 읽어 견준다 — 큰 파일을 통째로 올리지 않는다).
fn same_content(a: &Path, b: &Path) -> Result<bool, AppError> {
    use std::io::Read;
    if std::fs::metadata(a)?.len() != std::fs::metadata(b)?.len() {
        return Ok(false);
    }
    let (mut fa, mut fb) = (std::fs::File::open(a)?, std::fs::File::open(b)?);
    let (mut ba, mut bb) = (vec![0u8; 1 << 16], vec![0u8; 1 << 16]);
    loop {
        let n = fa.read(&mut ba)?;
        if n == 0 {
            return Ok(true);
        }
        fb.read_exact(&mut bb[..n])?;
        if ba[..n] != bb[..n] {
            return Ok(false);
        }
    }
}

/// 헤더엔 ASCII 만 실린다. 프런트가 encodeURIComponent 로 보낸 이름을 되돌린다.
pub fn percent_decode(s: &str) -> String {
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

/// 이름 조각만 남긴다. 웹뷰가 준 이름은 믿지 않는다 — "../x" 로 보관함 밖에 쓰거나 지우지 않게.
fn safe_name(raw: &str) -> Result<String, AppError> {
    Path::new(raw.trim())
        .file_name()
        .and_then(|n| n.to_str())
        .filter(|n| !n.is_empty())
        .map(str::to_string)
        .ok_or_else(|| AppError::msg("파일 이름이 이상해."))
}

/// 같은 이름이 있으면 "이름 (2).확장자" 로 비켜 둔다.
fn free_path(dir: &Path, name: &str) -> PathBuf {
    let first = dir.join(name);
    if !first.exists() {
        return first;
    }
    let p = Path::new(name);
    let stem = p.file_stem().and_then(|s| s.to_str()).unwrap_or(name);
    let ext = p.extension().and_then(|s| s.to_str()).map(|e| format!(".{e}")).unwrap_or_default();
    (2..)
        .map(|n| dir.join(format!("{stem} ({n}){ext}")))
        .find(|p| !p.exists())
        .expect("무한 수열에서 빈 이름을 못 찾을 수 없다")
}

fn item(path: &Path) -> Result<ShelfItem, AppError> {
    let dir = std::fs::metadata(path)?.is_dir();
    Ok(ShelfItem {
        name: path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
        path: path.to_string_lossy().into_owned(),
        size: tree(path, u64::MAX).1,
        dir,
    })
}

/// 그 폴더(입) 안 파일·폴더의 macOS 아이콘(파일 종류 아이콘, 32pt@2x = 64px PNG data URL). 밖 경로는 받지 않는다.
#[cfg(target_os = "macos")]
pub fn icon(app: &tauri::AppHandle, dir: &Path, path: &str) -> Result<String, AppError> {
    use base64::{engine::general_purpose, Engine as _};
    let p = Path::new(path).canonicalize()?;
    if !p.starts_with(dir.canonicalize()?) {
        return Err(AppError::msg("보관함 밖 파일이야."));
    }
    let p = p.to_string_lossy().into_owned();
    let png = crate::capture::on_main(app, move || unsafe { macos::icon_png(&p) })?.ok_or("아이콘을 못 만들었어.")?;
    Ok(format!("data:image/png;base64,{}", general_purpose::STANDARD.encode(png)))
}

#[cfg(target_os = "macos")]
pub(crate) mod macos {
    use objc2::msg_send;
    use objc2::rc::Retained;
    use objc2::runtime::{AnyClass, AnyObject};
    use objc2::AllocAnyThread;
    use objc2_app_kit::{NSBitmapImageFileType, NSBitmapImageRep, NSDeviceRGBColorSpace, NSGraphicsContext, NSImage};
    use objc2_foundation::{NSDictionary, NSPoint, NSRect, NSSize, NSString};

    /// 32pt 아이콘을 2배(64px) 비트맵에 그려 PNG 로. main thread 전용.
    pub unsafe fn icon_png(path: &str) -> Option<Vec<u8>> {
        const PT: f64 = 32.0;
        let ws: *mut AnyObject = msg_send![AnyClass::get(c"NSWorkspace")?, sharedWorkspace];
        let image: Option<Retained<NSImage>> = msg_send![ws, iconForFile: &*NSString::from_str(path)];
        let image = image?;
        let rep = NSBitmapImageRep::initWithBitmapDataPlanes_pixelsWide_pixelsHigh_bitsPerSample_samplesPerPixel_hasAlpha_isPlanar_colorSpaceName_bytesPerRow_bitsPerPixel(
            NSBitmapImageRep::alloc(),
            std::ptr::null_mut(),
            (PT * 2.0) as isize,
            (PT * 2.0) as isize,
            8,
            4,
            true,
            false,
            NSDeviceRGBColorSpace,
            0,
            0,
        )?;
        let size = NSSize::new(PT, PT);
        rep.setSize(size);
        let ctx = NSGraphicsContext::graphicsContextWithBitmapImageRep(&rep)?;
        NSGraphicsContext::saveGraphicsState_class();
        NSGraphicsContext::setCurrentContext(Some(&ctx));
        image.drawInRect(NSRect::new(NSPoint::new(0.0, 0.0), size));
        NSGraphicsContext::restoreGraphicsState_class();
        let data = rep.representationUsingType_properties(NSBitmapImageFileType::PNG, &NSDictionary::new())?;
        Some(data.to_vec())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_stay_inside_and_never_overwrite() {
        assert_eq!(percent_decode("%ED%95%9C%20%EA%B8%80.txt"), "한 글.txt");
        assert_eq!(safe_name("../../etc/passwd").unwrap(), "passwd");
        assert!(safe_name("..").is_err());

        let dir = std::env::temp_dir().join(format!("neko-shelf-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        add(&dir, "a.txt", b"1").unwrap();
        assert_eq!(add(&dir, "a.txt", b"2").unwrap().name, "a (2).txt");
        assert_eq!(add(&dir, "a.txt", b"1").unwrap().name, "a.txt"); // 도로 놓은 같은 파일
        assert_eq!(list(&dir).unwrap().len(), 2);
        remove(&dir, "../a.txt").unwrap(); // 이름만 남아 보관함 안의 a.txt 를 지운다
        assert_eq!(list(&dir).unwrap().len(), 1);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn disks_are_refused_and_sizes_stop_counting_past_the_cap() {
        let root = std::env::temp_dir().join(format!("neko-shelf-cap-{}", std::process::id()));
        std::fs::create_dir_all(root.join("src")).unwrap();
        for n in ["a", "b", "c"] {
            std::fs::write(root.join("src").join(n), [0u8; 10]).unwrap();
        }
        let (n, bytes) = tree(&root.join("src"), 15);
        assert!(n < 3 && bytes > 15, "({n}, {bytes})");
        assert_eq!(tree(&root.join("src"), u64::MAX), (3, 30));
        assert!(is_volume(Path::new("/")) && !is_volume(&root.join("src")));
        // 디스크는 크기를 세지 않고 바로 거절한다
        let err = add_paths(&root, &[PathBuf::from("/")], usize::MAX).err().unwrap().to_string();
        assert!(err.contains("디스크"), "{err}");
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn icons_are_64px_pngs_for_files_and_folders() {
        for p in [std::env::temp_dir(), std::env::current_exe().unwrap()] {
            let png = unsafe { macos::icon_png(&p.to_string_lossy()) }.unwrap();
            assert_eq!(&png[..8], b"\x89PNG\r\n\x1a\n");
            assert_eq!(u32::from_be_bytes(png[16..20].try_into().unwrap()), 64); // IHDR 폭
        }
    }

    #[test]
    fn paths_copy_files_and_folders_newest_first_and_reuse_the_same() {
        let root = std::env::temp_dir().join(format!("neko-shelf-paths-{}", std::process::id()));
        let (dir, src) = (root.join("shelf"), root.join("src"));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::create_dir_all(src.join("폴더/안")).unwrap();
        std::fs::write(src.join("폴더/a.txt"), b"aa").unwrap();
        std::fs::write(src.join("폴더/안/b.txt"), b"bbb").unwrap();
        std::fs::write(src.join("c.txt"), b"c").unwrap();

        let got = add_paths(&dir, &[src.join("폴더"), src.join("c.txt")], usize::MAX).unwrap();
        assert_eq!(got.iter().map(|i| (i.name.as_str(), i.dir, i.size)).collect::<Vec<_>>(), [("폴더", true, 5), ("c.txt", false, 1)]);
        assert_eq!(std::fs::read(dir.join("폴더/안/b.txt")).unwrap(), b"bbb");
        // 같은 것을 또: 새로 안 만들고 맨 앞으로(수정 시각). 이름만 같은 다른 파일은 따로
        std::thread::sleep(std::time::Duration::from_millis(20));
        add_paths(&dir, &[src.join("폴더")], usize::MAX).unwrap();
        assert_eq!(list(&dir).unwrap().iter().map(|i| i.name.as_str()).collect::<Vec<_>>(), ["폴더", "c.txt"]);
        std::fs::write(src.join("c.txt"), b"d").unwrap();
        assert_eq!(add_paths(&dir, &[src.join("c.txt")], usize::MAX).unwrap()[0].name, "c (2).txt");
        // 보관함 안의 것을 도로 놓으면 복사하지 않는다
        assert_eq!(add_paths(&dir, &[dir.join("c.txt")], usize::MAX).unwrap()[0].path, dir.join("c.txt").to_string_lossy());
        assert_eq!(list(&dir).unwrap().len(), 3);

        // 꺼내면 목록에서 바로 빠지고(파일은 남는다), 도로 넣으면 다시 보인다. 지우기는 폴더째
        take(&dir, "c.txt").unwrap();
        assert!(list(&dir).unwrap().iter().all(|i| i.name != "c.txt") && dir.join("c.txt").exists());
        add_paths(&dir, &[dir.join("c.txt")], usize::MAX).unwrap();
        assert!(list(&dir).unwrap().iter().any(|i| i.name == "c.txt"));
        remove(&dir, "폴더").unwrap();
        assert!(!dir.join("폴더").exists());
        std::fs::remove_dir_all(&root).unwrap();
    }

    fn names(dir: &Path) -> Vec<String> {
        let mut n: Vec<String> = list(dir).unwrap().into_iter().map(|i| i.name).collect();
        n.sort();
        n
    }

    /// 보관함(shelf/)과 입(mouth/)은 따로다(사용자 2026-12-09). 옮기기는 끌어 놓기로 — 입→보관함은 옮김(입에서 빠짐),
    /// 보관함→입은 복사(보관함에 남음).
    #[test]
    fn shelf_and_mouth_stay_apart_and_moves_go_both_ways() {
        let root = std::env::temp_dir().join(format!("neko-shelf-apart-{}", std::process::id()));
        let (shelf, mouth, src) = (root.join("shelf"), root.join("mouth"), root.join("src"));
        // 옛 자료: 나누기 전 shelf/ 에 있던 것은 보관함에 그대로, 입은 빈 채로 시작
        std::fs::create_dir_all(&shelf).unwrap();
        std::fs::write(shelf.join("옛.txt"), b"old").unwrap();
        std::fs::create_dir_all(&mouth).unwrap();
        std::fs::create_dir_all(src.join("묶음")).unwrap();
        std::fs::write(src.join("묶음/x.txt"), b"xx").unwrap();
        std::fs::write(src.join("n.txt"), b"nn").unwrap();
        assert_eq!(names(&shelf), ["옛.txt"]);
        assert!(names(&mouth).is_empty());

        // 네코에게 놓은 것은 입에만 보인다
        add_paths(&mouth, &[src.join("묶음"), src.join("n.txt")], MOUTH_MAX).unwrap();
        assert_eq!(names(&mouth), ["n.txt", "묶음"]);
        assert_eq!(names(&shelf), ["옛.txt"]);
        // 패널에서 끌어다 네코에게: 복사돼 물리고 보관함에도 남는다
        add_paths(&mouth, &[shelf.join("옛.txt")], MOUTH_MAX).unwrap();
        assert_eq!(names(&mouth), ["n.txt", "묶음", "옛.txt"]);
        assert_eq!(names(&shelf), ["옛.txt"]);

        // 입에서 끌어다 패널에(파일): 끄는 중이면 찾는다 — 이름·크기가 맞아야(같은 이름의 다른 파일은 웹뷰 바이트로)
        leaving(Some(mouth.join("n.txt")));
        assert_eq!(from_mouth("../n.txt", Some(2)), Some(mouth.join("n.txt")));
        assert_eq!(from_mouth("n.txt", Some(3)), None);
        assert_eq!(from_mouth("n.txt", None), None);
        add_paths(&shelf, &[from_mouth("n.txt", Some(2)).unwrap()], usize::MAX).unwrap();
        take(&mouth, "n.txt").unwrap(); // 끌기가 Dropped 로 끝남
        leaving(None);
        // 입에서 끌어다 패널에(폴더): 끌기 끝(꺼냄)이 놓기보다 먼저 와도 찾는다
        leaving(Some(mouth.join("묶음")));
        take(&mouth, "묶음").unwrap();
        leaving(None);
        add_paths(&shelf, &[from_mouth("묶음", None).unwrap()], usize::MAX).unwrap();
        assert_eq!(std::fs::read(shelf.join("묶음/x.txt")).unwrap(), b"xx");
        // 입에서 꺼낸 것은 입에서만 빠진다
        assert_eq!(names(&mouth), ["옛.txt"]);
        assert_eq!(names(&shelf), ["n.txt", "묶음", "옛.txt"]);
        // 끌고 있지도 꺼내지도 않은 입의 것은 못 찾는다(Finder 에서 같은 이름을 끌어 와도 입 것을 안 쓴다)
        assert_eq!(from_mouth("옛.txt", Some(3)), None);

        // 다시 켜도 입이 남는다: 안 꺼낸 것은 지울 차례에 없고, 목록은 폴더에서 읽는다
        assert!(!taken(&mouth.join("옛.txt")));
        assert_eq!(std::fs::read(mouth.join("옛.txt")).unwrap(), b"old");
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn mouth_holds_twelve_and_refuses_more_as_a_whole() {
        let root = std::env::temp_dir().join(format!("neko-shelf-twelve-{}", std::process::id()));
        let (mouth, src) = (root.join("mouth"), root.join("src"));
        std::fs::create_dir_all(&mouth).unwrap();
        std::fs::create_dir_all(&src).unwrap();
        let f: Vec<PathBuf> = (0..14).map(|i| src.join(format!("f{i}.txt"))).collect();
        for (i, p) in f.iter().enumerate() {
            std::fs::write(p, vec![b'x'; i + 1]).unwrap();
        }
        add_paths(&mouth, &f[..11], MOUTH_MAX).unwrap();
        let err = add_paths(&mouth, &f[11..13], MOUTH_MAX).err().unwrap().to_string();
        assert!(err.contains("12개"), "{err}");
        assert_eq!(list(&mouth).unwrap().len(), 11); // 하나도 안 넣었다
        add_paths(&mouth, &f[11..12], MOUTH_MAX).unwrap();
        add_paths(&mouth, &f[..1], MOUTH_MAX).unwrap(); // 같은 것은 꽉 차도 된다(맨 앞으로)
        assert_eq!(list(&mouth).unwrap().len(), 12);
        // 꺼낸 것은 안 센다. 꺼낸 것을 도로 넣는 것은 다시 보이는 것이라 센다
        take(&mouth, "f0.txt").unwrap();
        add_paths(&mouth, &f[12..13], MOUTH_MAX).unwrap();
        assert!(add_paths(&mouth, &[mouth.join("f0.txt")], MOUTH_MAX).is_err());
        assert!(add_paths(&mouth, &f[..1], MOUTH_MAX).is_err());
        std::fs::remove_dir_all(&root).unwrap();
    }
}
