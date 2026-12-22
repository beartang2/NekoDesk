//! 네코가 만든 HTML 실험을 앱 안에서 격리해 띄운다(docs/neko-chat-files.md §2.3, 사용자 결정 2026-12-10). 맥·폰 같은 방식.
//!
//! - 화면이 본문을 맡기면(`stage`) 표 하나를 돌려주고, 앱과 다른 출처 `nekoexp://localhost/<표>` 가 그 본문을 제 CSP 머리와 함께 준다.
//!   앱 CSP(`script-src 'self'`)는 이 문서에 물려 내려가지 않는다 — 다른 출처의 문서라서(srcdoc·blob·data 틀은 물려받아 스크립트가 안 돌았다).
//! - 이 문서의 CSP: 스크립트·인라인 스타일·data:/blob: 그림·소리·글꼴은 되고, 바깥 연결(connect-src)·바깥 스크립트·바깥 그림·폼·틀 안 틀은
//!   없다. `sandbox allow-scripts` 도 같이 걸어 출처가 비어(opaque) 앱 자료(저장소·쿠키)에 못 닿는다. 화면은 이 문서를
//!   `sandbox="allow-scripts"` 틀로만 띄우고(allow-same-origin·팝업·폼·위 창 이동 없음), 앱 CSP 의 frame-src 가 이 출처만 허락해 틀이 바깥
//!   주소로 옮겨 가지도 못한다.
//! - Tauri 호출 통로: Tauri 는 사용자 주소 체계를 '앱 출처'로 치지만, 호출에 드는 열쇠(`__TAURI_INVOKE_KEY__`)와 `__TAURI_INTERNALS__` 를
//!   맨 위 문서에만 심는다(main frame only). 틀 속 문서는 열쇠가 없어 `webkit.messageHandlers.ipc` 로 보내도 Tauri 가 버린다. 그래서 이
//!   문서를 창의 맨 위 문서로는 띄우지 않는다(그러면 열쇠가 심긴다) — 늘 앱 쪽 화면 안의 틀로만.
//! - 틀이 스스로 바깥 주소로 옮겨 가는 것(`location.href = …`)은 앱 CSP 의 frame-src 로 안 막혔다(실기 2026-12-10). 웹뷰의 이동 판정은
//!   맨 위 문서·틀 모두 앱에 묻는다(wry decidePolicyForNavigationAction) — 문지기 플러그인(`nav_guard`)이 바깥 http(s) 이동을 거절한다.
//! - 저장 버튼(`<a download>`): 틀에 다운로드 허락을 주지 않고, 본문 앞에 다리(exp_save.js)를 심어 앱에 부탁하게 한다(exp_save).
//! - 본문은 메모리에만 잠깐(최근 KEEP 개). 실험 탭의 본문은 맞추는 설정 `proghtml:<선물 id>` 에 있고 화면이 읽어 맡긴다.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use tauri::http::{Request, Response};

use crate::error::AppError;

/// 주소 체계 이름(앱 CSP 의 frame-src 와 같다 — tauri.conf.json)
pub const SCHEME: &str = "nekoexp";
/// 맡길 수 있는 본문 크기(바이트). 채팅 파일 카드 하나 1MB(exec MADE_MAX)를 HTML 글로 받는다
pub const STAGE_MAX: usize = 1_000_000;
/// 잡아 두는 본문 수 — 다시 그리거나 같은 걸 또 열 때 쓰고, 오래된 것부터 버린다
const KEEP: usize = 6;

/// 이 문서의 CSP. 스크립트는 돌고(인라인·eval·blob 워커), 바깥으로는 아무것도 못 한다
pub const CSP: &str = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob: data:; style-src 'unsafe-inline' data:; \
img-src data: blob:; media-src data: blob:; font-src data:; worker-src blob:; connect-src 'none'; frame-src 'none'; \
form-action 'none'; base-uri 'none'; sandbox allow-scripts";

static STAGED: Mutex<Vec<(String, Arc<Vec<u8>>)>> = Mutex::new(Vec::new());
static SEQ: AtomicU64 = AtomicU64::new(0);

/// 본문을 맡기고 표를 받는다(같은 본문이어도 새 표 — 틀이 다시 불러 처음부터 돈다)
pub fn stage(html: String) -> Result<String, AppError> {
    if html.len() > STAGE_MAX {
        return Err(AppError::msg("실험 HTML 이 너무 커(1MB 넘음)."));
    }
    let nanos = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_nanos() as u64);
    let token = format!("{nanos:x}{:x}", SEQ.fetch_add(1, Ordering::Relaxed));
    let mut s = STAGED.lock()?;
    s.push((token.clone(), Arc::new(html.into_bytes())));
    let over = s.len().saturating_sub(KEEP);
    s.drain(..over);
    Ok(token)
}

/// 저장 다리. 내보낼 때 심어서 이미 저장된 실험에도 듣는다(맡긴 본문은 그대로)
const BRIDGE: &str = concat!("<script>", include_str!("exp_save.js"), "</script>");

/// 다리를 심을 자리: doctype 바로 뒤(앞에 두면 쿼크 모드가 된다), 없으면 맨 앞
fn bridge_at(html: &[u8]) -> usize {
    let start = if html.starts_with(b"\xEF\xBB\xBF") { 3 } else { 0 };
    let mut at = start;
    loop {
        at += html[at..].iter().take_while(|b| b.is_ascii_whitespace()).count();
        let rest = &html[at..];
        if rest.starts_with(b"<!--") {
            match rest.windows(3).position(|w| w == b"-->") {
                Some(end) => at += end + 3,
                None => return start,
            }
        } else if rest.len() >= 9 && rest[..9].eq_ignore_ascii_case(b"<!doctype") {
            return rest.iter().position(|b| *b == b'>').map_or(start, |end| at + end + 1);
        } else {
            return start;
        }
    }
}

/// `nekoexp://localhost/<표>` 요청에 답한다. 모르는 표면 다시 열라는 짧은 글(같은 CSP)
pub fn respond(req: &Request<Vec<u8>>) -> Response<Vec<u8>> {
    let token = req.uri().path().trim_start_matches('/');
    let body = STAGED.lock().ok().and_then(|s| s.iter().find(|(t, _)| t == token).map(|(_, b)| b.clone()));
    let (status, body) = match body {
        Some(b) => {
            let (head, rest) = b.split_at(bridge_at(&b));
            (200, [head, BRIDGE.as_bytes(), rest].concat())
        }
        None => (404, "<!doctype html><meta charset=utf-8><p style=\"font:14px system-ui;color:#888\">실험을 다시 열어 주세요.</p>".as_bytes().to_vec()),
    };
    Response::builder()
        .status(status)
        .header("Content-Type", "text/html; charset=utf-8")
        .header("Content-Security-Policy", CSP)
        .header("Cache-Control", "no-store")
        .header("X-Content-Type-Options", "nosniff")
        .header("Referrer-Policy", "no-referrer")
        .body(body)
        .unwrap_or_else(|_| Response::new(Vec::new()))
}

/// 웹뷰 이동 문지기: 앱 안 주소만 — 맨 위 문서든 틀이든. 바깥 http(s) 로는 못 옮겨 간다(네코가 만든 HTML 실험 틀이 바깥으로 나가거나
/// 바깥 페이지를 띄우지 못하게). 앱은 바깥 주소로 옮겨 가는 일이 없다 — 링크는 기본 브라우저로 연다(open_external_url).
/// 그 밖의 체계(tauri:·nekoexp:·about:srcdoc·data:·blob:)는 둔다. http(s) 는 Windows·Android 의 앱 출처(tauri.localhost)와 개발 서버만
pub fn nav_allowed(url: &tauri::Url, dev: bool) -> bool {
    match url.scheme() {
        "http" | "https" => match url.host_str() {
            Some("tauri.localhost") => true,
            Some("localhost") => dev,
            _ => false,
        },
        _ => true,
    }
}

/// 문지기 플러그인(모든 웹뷰에 걸린다). 명령이 없어 권한(capabilities)도 없다
pub fn nav_guard<R: tauri::Runtime>() -> tauri::plugin::TauriPlugin<R> {
    tauri::plugin::Builder::new("nav-guard")
        .on_navigation(|_webview, url| {
            let ok = nav_allowed(url, tauri::is_dev());
            if !ok {
                log::warn!(target: "nav", "웹뷰가 바깥 주소로 옮겨 가려 해서 막았다({})", url.scheme()); // 주소는 안 남긴다
            }
            ok
        })
        .build()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_gatekeeper_only_lets_in_app_addresses_through() {
        let ok = |u: &str, dev: bool| nav_allowed(&tauri::Url::parse(u).unwrap(), dev);
        for u in ["tauri://localhost/index.html", "nekoexp://localhost/abc", "about:srcdoc", "about:blank", "data:text/html,x", "http://tauri.localhost/"] {
            assert!(ok(u, false), "{u}");
        }
        assert!(ok("http://localhost:1420/", true)); // 개발 서버
        for u in ["https://example.com/", "http://example.com/x?y=1", "http://localhost:1420/", "http://127.0.0.1:8803/", "https://ipc.localhost/"] {
            assert!(!ok(u, false), "{u}");
        }
    }

    fn get(token: &str) -> Response<Vec<u8>> {
        respond(&Request::builder().uri(format!("{SCHEME}://localhost/{token}")).body(Vec::new()).unwrap())
    }

    #[test]
    fn the_save_bridge_goes_right_after_the_doctype() {
        for (html, want) in [
            ("<!doctype html><html>", 15),
            ("\u{feff}\n<!-- 가 --><!DOCTYPE html>\n<p>", 31),
            ("<p>글", 0),
            ("\u{feff}<p>", 3),
            ("<!-- 안 닫힘", 0),
            ("<!doctype html", 0),
            ("", 0),
        ] {
            assert_eq!(bridge_at(html.as_bytes()), want, "{html}");
        }
        assert_eq!(BRIDGE.matches("</script").count(), 1); // 다리 안에서 태그가 일찍 닫히지 않는다
    }

    // 표 목록이 하나라 한 시험 안에서 차례로 본다(시험이 나란히 돌면 서로의 표를 밀어낸다)
    #[test]
    fn serves_staged_pages_with_their_own_locked_down_csp() {
        let t = stage("<script>document.body.textContent = 1</script>".into()).unwrap();
        let r = get(&t);
        assert_eq!(r.status(), 200);
        assert_eq!(r.body(), format!("{BRIDGE}<script>document.body.textContent = 1</script>").as_bytes());
        let csp = r.headers()["Content-Security-Policy"].to_str().unwrap();
        // 스크립트는 돌고, 바깥 연결·바깥 스크립트·폼·틀은 없고, 출처는 비운다
        for want in ["script-src 'unsafe-inline'", "connect-src 'none'", "default-src 'none'", "form-action 'none'", "frame-src 'none'", "sandbox allow-scripts"] {
            assert!(csp.contains(want), "{want}");
        }
        assert!(!csp.contains("https:") && !csp.contains("http:") && !csp.contains("'self'") && !csp.contains("allow-same-origin"));
        assert_eq!(r.headers()["Content-Type"], "text/html; charset=utf-8");
        // 모르는 표·오래돼 버린 표는 짧은 글, 큰 본문은 안 받는다
        assert_eq!(get("nope").status(), 404);
        for _ in 0..KEEP {
            stage("b".into()).unwrap();
        }
        assert_eq!(get(&t).status(), 404);
        assert!(stage("x".repeat(STAGE_MAX + 1)).is_err());
    }
}
