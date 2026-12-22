//! 네코가 만든 HTML 실험의 저장 버튼(docs/neko-chat-files.md §2.5). 실험은 믿을 수 없는 코드라, 틀에 다운로드를 허락하지 않고
//! 받은 이름·본문을 여기서 확인해 쓴다. 눌렀는지·어느 틀이 보냈는지·연달아 오는지는 화면(components/ExpFrame)이 본다.

use std::io::Write;
use std::path::{Path, PathBuf};

use base64::Engine;

use crate::error::AppError;

/// 저장할 수 있는 크기(바이트). 화면의 SAVE_MAX 와 같다
const SAVE_MAX: usize = 20 * 1024 * 1024;
/// 이름 몸통 길이(바이트). 파일 이름 한도 255 에 번호와 확장자 자리를 남긴다
const STEM_MAX: usize = 180;

/// 받는 형식(확장자, mime). 이름에 확장자가 없을 때만 mime 으로 고른다
const KINDS: [(&str, &str); 11] = [
    ("svg", "image/svg+xml"),
    ("png", "image/png"),
    ("jpg", "image/jpeg"),
    ("jpeg", "image/jpeg"),
    ("gif", "image/gif"),
    ("webp", "image/webp"),
    ("txt", "text/plain"),
    ("csv", "text/csv"),
    ("json", "application/json"),
    ("md", "text/markdown"),
    ("markdown", "text/markdown"),
];

/// 이름과 본문(base64)을 확인해 dir 에 쓴다. 같은 이름이 있으면 번호를 붙인다
pub fn save(dir: &Path, name: &str, mime: &str, data: &str) -> Result<PathBuf, AppError> {
    if data.len() > SAVE_MAX.div_ceil(3) * 4 {
        return Err("20MB가 넘습니다.".into());
    }
    let (stem, ext) = clean_name(name, mime)?;
    let bytes = base64::engine::general_purpose::STANDARD.decode(data).map_err(|_| "내용을 읽을 수 없습니다.")?;
    if bytes.is_empty() {
        return Err("내용이 비어 있습니다.".into());
    }
    if bytes.len() > SAVE_MAX {
        return Err("20MB가 넘습니다.".into());
    }
    if !matches_kind(ext, &bytes) {
        return Err(AppError::msg(format!("{ext} 파일이 아니거나 스크립트가 들어 있습니다.")));
    }
    write_new(dir, &format!("{stem}.{ext}"), &bytes)
}

/// 틀에서 온 이름 → (몸통, 받는 확장자). 폴더 부분·숨김 점·제어 문자·글 방향을 뒤집는 문자(확장자를 속인다)는 버린다
fn clean_name(name: &str, mime: &str) -> Result<(String, &'static str), AppError> {
    let hidden = |c: char| c.is_control() || matches!(c, '\u{200b}'..='\u{200f}' | '\u{2028}'..='\u{202e}' | '\u{2060}'..='\u{206f}' | '\u{feff}');
    let base: String = name.rsplit(['/', '\\']).next().unwrap_or("").chars().filter(|c| !hidden(*c)).collect();
    let base = base.replace(':', "-");
    let base = base.trim_matches(|c: char| c == '.' || c.is_whitespace());
    let (stem, kind) = match base.rsplit_once('.') {
        Some((stem, ext)) => (stem, KINDS.iter().find(|(e, _)| e.eq_ignore_ascii_case(ext))),
        None => {
            let mime = mime.split(';').next().unwrap_or("").trim();
            (base, KINDS.iter().find(|(_, m)| m.eq_ignore_ascii_case(mime)))
        }
    };
    let (ext, _) = kind.ok_or("저장할 수 없는 형식입니다.")?;
    let mut end = stem.len().min(STEM_MAX);
    while !stem.is_char_boundary(end) {
        end -= 1;
    }
    let stem = stem[..end].trim_end_matches(|c: char| c == '.' || c.is_whitespace());
    Ok((if stem.is_empty() { "nekodesk" } else { stem }.to_string(), ext))
}

/// 본문이 그 확장자가 맞는가. 그림은 앞머리, 글은 UTF-8, svg 는 스크립트가 없는지까지
fn matches_kind(ext: &str, b: &[u8]) -> bool {
    match ext {
        "png" => b.starts_with(b"\x89PNG\r\n\x1a\n"),
        "jpg" | "jpeg" => b.starts_with(b"\xFF\xD8\xFF"),
        "gif" => b.starts_with(b"GIF87a") || b.starts_with(b"GIF89a"),
        "webp" => b.starts_with(b"RIFF") && b.get(8..12) == Some(b"WEBP"),
        _ => std::str::from_utf8(b).is_ok_and(|s| !s.contains('\0') && (ext != "svg" || plain_svg(s))),
    }
}

/// 스크립트 없는 svg 인가 — svg 는 브라우저로 열리는 문서라, 스크립트가 있으면 격리 밖에서 도는 HTML 과 같다
fn plain_svg(s: &str) -> bool {
    use quick_xml::events::Event;
    let mut r = quick_xml::Reader::from_str(s.trim_start_matches('\u{feff}'));
    let mut root = false;
    loop {
        match r.read_event() {
            Ok(Event::Start(e) | Event::Empty(e)) => {
                let tag = e.local_name().as_ref().to_ascii_lowercase();
                if !root && tag != "svg" || matches!(tag.as_str(), "script" | "handler" | "listener" | "iframe" | "object" | "embed" | "meta") {
                    return false;
                }
                root = true;
                for a in e.attributes() {
                    let Ok(a) = a else { return false };
                    let Ok(v) = a.normalized_value(quick_xml::XmlVersion::Implicit1_0) else { return false };
                    let v: String = v.chars().filter(|c| !c.is_whitespace() && !c.is_control()).collect();
                    if a.key.local_name().as_ref().to_ascii_lowercase().starts_with("on") || v.to_ascii_lowercase().contains("javascript:") {
                        return false;
                    }
                }
            }
            // 엔티티 정의로 태그를 숨기거나, 스타일시트 지시로 다른 문서로 바꾸는 길
            Ok(Event::DocType(d)) if d.contains('[') => return false,
            Ok(Event::PI(_)) => return false,
            Ok(Event::Decl(d)) if d.encoding().is_some_and(|e| !e.is_ok_and(|e| e.eq_ignore_ascii_case("utf-8"))) => return false,
            Ok(Event::Eof) => return root,
            Ok(_) => {}
            Err(_) => return false,
        }
    }
}

/// 새 파일로만 쓴다(create_new) — 이름을 고르는 사이 생긴 파일을 덮어쓰거나 끊긴 링크를 따라 밖에 쓰지 않는다
fn write_new(dir: &Path, name: &str, bytes: &[u8]) -> Result<PathBuf, AppError> {
    for _ in 0..5 {
        let path = crate::unique_download_path(dir, name);
        match std::fs::OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(mut f) => {
                if let Err(e) = f.write_all(bytes) {
                    let _ = std::fs::remove_file(&path); // 쓰다 만 파일을 남기지 않는다
                    return Err(e.into());
                }
                return Ok(path);
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {}
            Err(e) => return Err(e.into()),
        }
    }
    Err("같은 이름의 파일이 있습니다.".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    const SVG: &str = "<svg xmlns=\"http://www.w3.org/2000/svg\"><rect fill=\"#000\"/></svg>";

    fn b64(b: impl AsRef<[u8]>) -> String {
        base64::engine::general_purpose::STANDARD.encode(b)
    }

    fn tmp(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("neko-exp-save-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn only_listed_kinds_with_matching_content_are_saved() {
        let dir = tmp("kinds");
        let ok: [(&str, &[u8]); 9] = [
            ("a.svg", SVG.as_bytes()),
            ("a.PNG", b"\x89PNG\r\n\x1a\nx"),
            ("a.jpg", b"\xFF\xD8\xFFx"),
            ("a.gif", b"GIF89ax"),
            ("a.webp", b"RIFF\0\0\0\0WEBPx"),
            ("a.txt", "글".as_bytes()),
            ("a.csv", b"\xEF\xBB\xBFa,b"),
            ("a.json", b"{}"),
            ("a.md", b"# a"),
        ];
        for (name, body) in ok {
            assert_eq!(std::fs::read(save(&dir, name, "", &b64(body)).unwrap()).unwrap(), body, "{name}");
        }
        let n = std::fs::read_dir(&dir).unwrap().count();
        for name in ["a.html", "a.htm", "a.sh", "a.command", "a.app", "a.js", "a.py", "a.exe", "a.dmg", "a.pkg", "a.webloc", "a.svg.html", "a"] {
            assert!(save(&dir, name, "text/html", &b64("x")).is_err(), "{name}");
        }
        assert!(save(&dir, "a.png", "image/png", &b64("<html>")).is_err());
        assert!(save(&dir, "a.txt", "", &b64(b"\xCF\xFA\xED\xFE\x07")).is_err()); // 실행 파일을 글이라고
        assert!(save(&dir, "a.txt", "", "??").is_err());
        assert!(save(&dir, "a.txt", "", "").is_err());
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), n);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn svg_with_scripts_is_refused() {
        for s in ["<!DOCTYPE svg PUBLIC \"-//W3C//DTD SVG 1.1//EN\" \"x\"><svg/>", "<?xml version=\"1.0\" encoding=\"UTF-8\"?><!-- a --><svg><text>on javascript</text></svg>"] {
            assert!(plain_svg(s), "{s}");
        }
        for s in [
            "<svg><script>1</script></svg>",
            "<svg><x:SCRIPT xmlns:x=\"http://www.w3.org/2000/svg\"/></svg>",
            "<svg onload=\"x()\"/>",
            "<svg><a href=\"java&#10;script:x()\"/></svg>",
            "<svg><foreignObject><iframe/></foreignObject></svg>",
            "<!DOCTYPE svg [<!ENTITY a \"<script/>\">]><svg>&a;</svg>",
            "<?xml-stylesheet href=\"a.xsl\"?><svg/>",
            "<?xml version=\"1.0\" encoding=\"UTF-7\"?><svg/>",
            "<html/>",
            "글",
        ] {
            assert!(!plain_svg(s), "{s}");
        }
    }

    #[test]
    fn names_cannot_leave_the_folder_or_hide() {
        let name = |n: &str| clean_name(n, "image/svg+xml").map(|(s, e)| format!("{s}.{e}")).unwrap();
        assert_eq!(name("../../etc/a.svg"), "a.svg");
        assert_eq!(name("..\\..\\a.svg"), "a.svg");
        assert_eq!(name("/a/.숨김.svg"), "숨김.svg");
        assert_eq!(name("a\u{202e}\u{0}\n:b.svg"), "a-b.svg");
        for n in ["", "..", "/", "a/.."] {
            assert_eq!(name(n), "nekodesk.svg", "{n}");
        }
        assert_eq!(name("바코드"), "바코드.svg");
        let long = name(&format!("{}.svg", "가".repeat(400)));
        assert!(long.len() <= STEM_MAX + 4 && long.ends_with("가.svg"));
    }

    #[test]
    fn same_names_get_numbers_and_nothing_is_overwritten() {
        let dir = tmp("same");
        for want in ["a.txt", "a (2).txt", "a (3).txt"] {
            assert_eq!(save(&dir, "a.txt", "", &b64(want)).unwrap(), dir.join(want));
        }
        assert_eq!(std::fs::read_to_string(dir.join("a.txt")).unwrap(), "a.txt");
        #[cfg(unix)]
        {
            // 끊긴 링크를 따라 밖에 쓰지 않는다
            let out = dir.join("밖");
            std::os::unix::fs::symlink(&out, dir.join("b.txt")).unwrap();
            assert!(save(&dir, "b.txt", "", &b64("x")).is_err());
            assert!(!out.exists());
        }
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn too_big_is_refused() {
        let dir = tmp("big");
        assert!(save(&dir, "a.txt", "", &b64(vec![b'a'; SAVE_MAX])).is_ok());
        assert!(save(&dir, "b.txt", "", &b64(vec![b'a'; SAVE_MAX + 1])).is_err());
        assert!(!dir.join("b.txt").exists());
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
