//! MCP 서버 명령의 승인: 처음 보는 명령은 macOS 창으로 묻고 나서야 띄운다(사용자 결정 2026-12-28).
//!
//! 명령은 설정 화면(webview)에서 온다. 화면이 묻게 하면 화면이 뚫렸을 때 묻는 것도 건너뛴다. 그래서 창은 여기서 띄우고,
//! 허용한 기록은 화면이 못 쓰는 키(`KEY` — commands::settings 가 거절)에 둔다. 기록은 명령 전체의 지문이라 한 글자만 바뀌어도
//! 다시 묻는다. 기기끼리 맞추지 않는다.

use crate::error::{AppError, AppResult};
use rusqlite::Connection;
use sha2::{Digest, Sha256};
use std::sync::Mutex;
use std::time::Instant;

/// 허용한 명령들의 지문(JSON 배열)
pub const KEY: &str = "mcp_approved";

/// 창에 다 보일 수 있는 길이. 잘라 보이면 가려진 데에 무엇이든 숨길 수 있어, 넘으면 묻지 않고 거절한다.
const MAX_CHARS: usize = 1000;

fn fingerprint(command: &str) -> String {
    Sha256::digest(command.as_bytes()).iter().map(|b| format!("{b:02x}")).collect()
}

fn approved(conn: &Connection) -> AppResult<Vec<String>> {
    let raw = crate::db::settings::get(conn, KEY)?;
    Ok(raw.and_then(|r| serde_json::from_str(&r).ok()).unwrap_or_default())
}

fn approve(conn: &Connection, print: String) -> AppResult<()> {
    let mut all = approved(conn)?;
    all.push(print);
    crate::db::settings::set(conn, KEY, &serde_json::json!(all).to_string())
}

/// 창에 보일 글. 줄바꿈·글자 방향 바꾸기처럼 안 보이거나 순서를 속이는 글자는 부호로 풀어 적는다.
fn shown(command: &str) -> String {
    command
        .chars()
        .map(|c| match c {
            '\u{200b}'..='\u{200f}' | '\u{2028}'..='\u{202e}' | '\u{2060}'..='\u{2069}' | '\u{feff}' => c.escape_unicode().to_string(),
            c if c.is_control() => c.escape_default().to_string(),
            c => c.to_string(),
        })
        .collect()
}

/// 창은 한 번에 하나. 마지막으로 거절한 명령과 때를 든다.
pub struct Asking(Mutex<Option<(String, Instant)>>);

impl Asking {
    pub const fn new() -> Self {
        Self(Mutex::new(None))
    }
}

/// 이 명령을 띄워도 되는가. 허용한 적 없으면 `ask` 로 묻고, 허용하면 적어 둔다. 답할 때까지 기다린다.
pub fn ensure(asking: &Asking, db: &Mutex<Connection>, command: &str, ask: impl FnOnce(&str) -> AppResult<bool>) -> AppResult<bool> {
    let command = command.trim();
    if command.chars().count() > MAX_CHARS {
        return Err(AppError::msg(format!("MCP 명령이 너무 길어. {MAX_CHARS}자까지만 돼.")));
    }
    let print = fingerprint(command);
    let known = || -> AppResult<bool> { Ok(approved(&*db.lock()?)?.contains(&print)) };
    let came = Instant::now();
    if known()? {
        return Ok(true);
    }
    let mut last_no = asking.0.lock()?;
    // 앞 창을 기다리는 사이 같은 명령의 답이 났을 수 있다(불러오기가 겹치거나 두 서버의 명령이 같다)
    if known()? {
        return Ok(true);
    }
    if last_no.as_ref().is_some_and(|(p, at)| *p == print && *at >= came) {
        return Ok(false);
    }
    if !ask(&shown(command))? {
        *last_no = Some((print, Instant::now()));
        return Ok(false);
    }
    approve(&*db.lock()?, print)?;
    Ok(true)
}

/// macOS 가 띄우는 창. 앱 화면 밖이라 화면의 코드가 누를 수 없고, 부른 스레드만 멈춘다(메인 스레드는 그대로 돈다).
/// 엔터에 걸리는 기본 버튼은 "실행 안 함" 이다 — 앱을 켤 때도 뜨니 다른 데 글을 치다 눌릴 수 있다.
#[cfg(target_os = "macos")]
pub fn ask(command: &str) -> AppResult<bool> {
    use objc2_core_foundation::{kCFUserNotificationAlternateResponse, kCFUserNotificationCautionAlertLevel, CFString, CFUserNotification};
    let title = CFString::from_str("NekoDesk에서 MCP 서버를 실행하시겠습니까?");
    let body = CFString::from_str(&format!(
        "{command}\n\n직접 등록한 서버가 아니면 실행하지 마세요. 실행하면 명령이 바뀔 때까지 다시 묻지 않습니다."
    ));
    let (no, yes) = (CFString::from_str("실행 안 함"), CFString::from_str("실행"));
    let mut answer = 0;
    // SAFETY: 글은 모두 살아 있고, answer 는 이 함수의 변수다. 주소 셋(그림·소리·번역)은 없어도 되는 인자다.
    let failed = unsafe {
        CFUserNotification::display_alert(
            0.0, // 답할 때까지
            kCFUserNotificationCautionAlertLevel,
            None,
            None,
            None,
            Some(&title),
            Some(&body),
            Some(&no),
            Some(&yes),
            None,
            &mut answer,
        )
    };
    if failed != 0 {
        return Err(AppError::msg("MCP 서버를 켤지 묻는 창을 못 띄웠어."));
    }
    Ok(answer & 0b11 == kCFUserNotificationAlternateResponse)
}

#[cfg(not(target_os = "macos"))]
pub fn ask(_command: &str) -> AppResult<bool> {
    Err(AppError::msg("이 기기에서는 MCP 서버를 켤지 물을 수 없어."))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;

    fn db() -> Mutex<Connection> {
        let c = Connection::open_in_memory().unwrap();
        crate::db::init_schema(&c).unwrap();
        Mutex::new(c)
    }

    #[test]
    fn asks_once_per_exact_command() {
        let (db, asking, asked) = (db(), Asking::new(), Cell::new(0));
        let yes = |_: &str| { asked.set(asked.get() + 1); Ok(true) };
        assert!(ensure(&asking, &db, "npx -y memo@1.0.0", yes).unwrap());
        assert!(ensure(&asking, &db, " npx -y memo@1.0.0 ", yes).unwrap());
        assert_eq!(asked.get(), 1);
        assert!(ensure(&asking, &db, "npx -y memo@1.0.1", yes).unwrap());
        assert_eq!(asked.get(), 2);
    }

    #[test]
    fn refusing_is_not_remembered_as_approval() {
        let (db, asking) = (db(), Asking::new());
        assert!(!ensure(&asking, &db, "run", |_| Ok(false)).unwrap());
        let asked = Cell::new(false);
        assert!(!ensure(&asking, &db, "run", |_| { asked.set(true); Ok(false) }).unwrap());
        assert!(asked.get(), "나중에 다시 켜면 다시 묻는다");
        assert!(ensure(&asking, &db, "run", |_| Err(AppError::msg("창 없음"))).is_err());
        assert!(approved(&db.lock().unwrap()).unwrap().is_empty());
    }

    #[test]
    fn one_answer_settles_calls_that_were_waiting() {
        for answer in [true, false] {
            let (db, asking, asked) = (db(), Asking::new(), Mutex::new(0));
            std::thread::scope(|s| {
                let call = || {
                    ensure(&asking, &db, "run", |_| {
                        *asked.lock().unwrap() += 1;
                        std::thread::sleep(std::time::Duration::from_millis(300)); // 그사이 둘째가 부른다
                        Ok(answer)
                    })
                };
                let first = s.spawn(call);
                while *asked.lock().unwrap() == 0 {
                    std::thread::yield_now();
                }
                let second = s.spawn(call);
                assert_eq!(first.join().unwrap().unwrap(), answer);
                assert_eq!(second.join().unwrap().unwrap(), answer);
            });
            assert_eq!(*asked.lock().unwrap(), 1);
        }
    }

    #[test]
    fn window_shows_the_whole_command() {
        assert_eq!(shown("npx -y 메모 --key a"), "npx -y 메모 --key a");
        assert_eq!(shown("a\n\u{202e}b\u{200b}"), "a\\n\\u{202e}b\\u{200b}");
        let (db, asking) = (db(), Asking::new());
        let long = "a".repeat(MAX_CHARS + 1);
        assert!(ensure(&asking, &db, &long, |_| panic!("다 못 보일 명령은 묻지 않는다")).is_err());
    }

    #[test]
    fn broken_record_approves_nothing_and_never_syncs() {
        let db = db();
        crate::db::settings::set(&db.lock().unwrap(), KEY, "깨짐").unwrap();
        assert!(!ensure(&Asking::new(), &db, "run", |_| Ok(false)).unwrap());
        assert!(!crate::db::is_synced_setting(KEY));
    }
}
