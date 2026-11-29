//! 뉴스 쓰기(docs/neko-news.md §2·§4): 사용자 사이트 뉴스 탭의 글을 읽고, 올리고, 내린다.
//!
//! 토큰은 키체인 묶음(`news_token`, secrets)에서 여기서만 꺼내 헤더에 붙인다. 반환값·오류 글·로그에는 넣지 않는다 —
//! 서버가 토큰을 되돌려 적어 보내도 지우고 넘긴다. 사이트 주소도 같은 묶음에서 꺼낸다(secrets::set_news_site — 주소가
//! 바뀌면 토큰이 지워진다). 화면이 주소를 넘기지 않으니 화면 쪽 코드가 토큰을 다른 곳으로 실어 보낼 수 없다.

use crate::error::AppError;
use crate::http::{client, validate_public_url};
use serde_json::Value;
use std::future::Future;
use std::time::Duration;

const TOKEN: &str = "news_token";
/// 응답 본문 상한. 넘으면 읽기를 멈추고 본문 없음으로 본다
const MAX_BODY: usize = 1024 * 1024;
/// 서버 문제(5xx·연결 실패)면 이만큼 기다렸다 한 번만 다시 보낸다
const RETRY_AFTER: Duration = Duration::from_secs(30);
/// 멱등 키 헤더(IETF draft-ietf-httpapi-idempotency-key-header). 값은 Structured Field 문자열(RFC 8941)이라 따옴표로 감싼다
const IDEMPOTENCY_KEY: &str = "Idempotency-Key";

/// 서버가 준 상태와 본문(JSON 이 아니거나 너무 크면 Null)
#[derive(Debug)]
struct Reply {
    status: u16,
    body: Value,
}

/// 이미 올린 글 목록(인증 없음). 본문 JSON 을 그대로 돌려준다 — 줄이는 건 화면 쪽 도구 요약이 한다.
pub async fn list() -> Result<Value, AppError> {
    let url = format!("{}/news/index.json", site()?);
    let reply = with_retry(|| fetch(client().get(&url)), RETRY_AFTER).await?;
    match reply.status {
        200 => Ok(reply.body),
        s => Err(status_error(s, &reply.body, "")),
    }
}

/// 글 한 편을 올린다. 시험 모드면 서버가 검사만 하고 올리지 않는다(`?dry=1`).
///
/// 올리기 한 번에 멱등 키 하나. 아래 재시도도 같은 키로 간다 — 서버가 첫 요청을 이미 처리했는데 응답만 늦거나
/// 끊겼으면, 서버는 그 키의 첫 응답을 다시 돌려주고 글을 또 만들지 않는다(docs/neko-news.md §2).
pub async fn publish(dry: bool, article: Value) -> Result<Value, AppError> {
    let url = publish_url(&site()?, dry);
    let token = token()?;
    let key = idempotency_key()?;
    let reply = with_retry(|| fetch(publish_request(&url, &token, &key, &article)), RETRY_AFTER)
        .await
        .map_err(|e| unsure(&e.to_string()))?;
    match reply.status {
        200 | 201 => Ok(scrub(reply.body, &token)),
        s if s >= 500 => Err(unsure(&status_error(s, &reply.body, &token).to_string())),
        s => Err(status_error(s, &reply.body, &token)),
    }
}

fn publish_request(url: &str, token: &str, key: &str, article: &Value) -> reqwest::RequestBuilder {
    client().post(url).bearer_auth(token).header(IDEMPOTENCY_KEY, format!("\"{key}\"")).json(article)
}

/// 두 번 보내고도 답을 못 받았다 — 첫 요청이 올라갔을 수 있다. 모델이 새로 부르면 새 키라 서버가 같은 요청으로 못 알아본다
fn unsure(msg: &str) -> AppError {
    AppError::msg(format!("{msg} 올라갔는지 알 수 없다 — 다시 올리기 전에 news.list 로 먼저 확인해."))
}

/// 무작위 16바이트 → UUID v4 글자(버전·변형 비트를 맞춘다)
fn uuid_v4(mut b: [u8; 16]) -> String {
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    let h: String = b.iter().map(|x| format!("{x:02x}")).collect();
    format!("{}-{}-{}-{}-{}", &h[0..8], &h[8..12], &h[12..16], &h[16..20], &h[20..32])
}

#[cfg(any(target_os = "macos", target_os = "ios"))]
fn idempotency_key() -> Result<String, AppError> {
    let mut b = [0u8; 16];
    security_framework::random::SecRandom::default()
        .copy_bytes(&mut b)
        .map_err(|e| AppError::msg(format!("멱등 키를 못 만들었다: {e}")))?;
    Ok(uuid_v4(b))
}

#[cfg(not(any(target_os = "macos", target_os = "ios")))]
fn idempotency_key() -> Result<String, AppError> {
    Err(AppError::msg("멱등 키는 macOS·iOS 에서만 만든다."))
}

/// 올린 글 한 편을 내린다. id 는 경로에 들어가므로 영문 소문자·숫자·하이픈만 받는다.
pub async fn delete(id: &str) -> Result<Value, AppError> {
    if !valid_id(id) {
        return Err(AppError::msg("글 id 는 영문 소문자·숫자·하이픈만 된다. news.list 의 id 를 그대로 넣어."));
    }
    let url = format!("{}/api/news/{id}", site()?);
    let token = token()?;
    let reply = with_retry(|| fetch(client().delete(&url).bearer_auth(&token)), RETRY_AFTER).await?;
    match reply.status {
        200..=204 => Ok(scrub(reply.body, &token)),
        s => Err(status_error(s, &reply.body, &token)),
    }
}

fn token() -> Result<String, AppError> {
    crate::secrets::get(TOKEN)?
        .filter(|t| !t.trim().is_empty())
        .ok_or_else(|| AppError::msg("뉴스 토큰이 설정에 없다. 사용자에게 설정 › 연동에서 넣어 달라고 해."))
}

/// 토큰과 함께 둔 사이트 주소
fn site() -> Result<String, AppError> {
    base_url(&crate::secrets::news_site()?)
}

/// 사이트 주소 → 끝 `/` 를 뗀 https 주소. 토큰이 실려 나가므로 https·공개 주소만 받는다.
pub(crate) fn base_url(site: &str) -> Result<String, AppError> {
    let site = site.trim().trim_end_matches('/');
    if site.is_empty() {
        return Err(AppError::msg("뉴스 사이트 주소가 설정에 없다."));
    }
    validate_public_url(site)?;
    if !site.starts_with("https://") {
        return Err(AppError::msg("뉴스 사이트 주소는 https 여야 한다."));
    }
    Ok(site.to_owned())
}

fn publish_url(base: &str, dry: bool) -> String {
    format!("{base}/api/news{}", if dry { "?dry=1" } else { "" })
}

fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 100 && id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

async fn fetch(req: reqwest::RequestBuilder) -> Result<Reply, AppError> {
    // 연결 오류 글엔 주소가 붙는다 — 사용자의 사이트 주소를 도구 결과에 싣지 않게 뗀다
    let mut res = req.send().await.map_err(|e| AppError::Http(e.without_url()))?;
    let status = res.status().as_u16();
    let mut bytes = Vec::new();
    while let Some(chunk) = res.chunk().await.map_err(|e| AppError::Http(e.without_url()))? {
        bytes.extend_from_slice(&chunk);
        if bytes.len() > MAX_BODY {
            bytes.clear();
            break;
        }
    }
    Ok(Reply { status, body: serde_json::from_slice(&bytes).unwrap_or(Value::Null) })
}

/// 5xx·연결 실패면 `wait` 뒤 한 번만 다시 보낸다. 그 밖(401·422·429 등)은 그대로 돌려준다.
async fn with_retry<F, Fut>(mut send: F, wait: Duration) -> Result<Reply, AppError>
where
    F: FnMut() -> Fut,
    Fut: Future<Output = Result<Reply, AppError>>,
{
    match send().await {
        Ok(r) if r.status < 500 => Ok(r),
        _ => {
            if !wait.is_zero() {
                let _ = tauri::async_runtime::spawn_blocking(move || std::thread::sleep(wait)).await;
            }
            send().await
        }
    }
}

/// 실패 응답 → 모델이 다음에 할 일이 보이는 오류 글(docs/neko-news.md §2 표)
fn status_error(status: u16, body: &Value, token: &str) -> AppError {
    let msg = match status {
        422 => {
            let errors = body.get("errors").unwrap_or(body);
            format!("서버 검사에서 걸렸다(422). 고쳐서 다시 올려: {errors}")
        }
        // 409 는 둘 중 하나: 같은 slug 의 글이 이미 있거나, 같은 멱등 키의 앞 요청을 서버가 아직 처리 중이다(§2)
        409 => "같은 주소의 글이 이미 있거나, 앞서 보낸 같은 요청을 서버가 아직 처리 중이다(409). news.list 로 이미 올라갔는지 먼저 확인하고, 없을 때만 다른 slug 로 다시 올려.".to_owned(),
        413 => "글이 너무 크다(413). 본문을 줄여 다시 올려.".to_owned(),
        429 => "오늘 올릴 수 있는 만큼 다 올렸다(429). 다시 시도하지 마.".to_owned(),
        401 => "서버가 뉴스 토큰을 받지 않았다(401). 다시 시도하지 말고, 사용자에게 설정의 뉴스 토큰을 확인해 달라고 해.".to_owned(),
        404 => "그런 글이 없다(404). news.list 로 id 를 확인해.".to_owned(),
        s if s >= 500 => format!("사이트 서버에 문제가 있어 한 번 더 보냈지만 또 실패했다({s}). 나중에 다시 해."),
        s => format!("사이트가 예상 밖의 답을 했다({s}): {body}"),
    };
    AppError::msg(hide(&msg, token))
}

/// 서버 본문 안의 문자열에서 토큰을 지운다
fn scrub(v: Value, token: &str) -> Value {
    match v {
        Value::String(s) => Value::String(hide(&s, token)),
        Value::Array(a) => Value::Array(a.into_iter().map(|x| scrub(x, token)).collect()),
        Value::Object(o) => Value::Object(o.into_iter().map(|(k, x)| (k, scrub(x, token))).collect()),
        x => x,
    }
}

fn hide(s: &str, token: &str) -> String {
    if token.is_empty() { s.to_owned() } else { s.replace(token, "<비밀>") }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::cell::RefCell;

    const SECRET: &str = "tok-not-real-123";

    /// 가짜 응답을 차례로 내주고 몇 번 불렸는지 센다(실제 요청 없음)
    fn run(replies: Vec<Result<Reply, AppError>>) -> (Result<Reply, AppError>, usize) {
        let queue = RefCell::new(replies.into_iter());
        let calls = RefCell::new(0);
        let out = tauri::async_runtime::block_on(with_retry(
            || {
                *calls.borrow_mut() += 1;
                let next = queue.borrow_mut().next().expect("더 보낼 응답이 없다");
                async move { next }
            },
            Duration::ZERO,
        ));
        (out, calls.into_inner())
    }

    fn reply(status: u16, body: Value) -> Result<Reply, AppError> {
        Ok(Reply { status, body })
    }

    #[test]
    fn dry_run_adds_query() {
        assert_eq!(publish_url("https://example.com", true), "https://example.com/api/news?dry=1");
        assert_eq!(publish_url("https://example.com", false), "https://example.com/api/news");
    }

    #[test]
    fn site_must_be_public_https() {
        assert_eq!(base_url(" https://example.com/ ").unwrap(), "https://example.com");
        assert!(base_url("").is_err());
        assert!(base_url("http://example.com").is_err());
        assert!(base_url("https://127.0.0.1").is_err());
        assert!(base_url("https://localhost").is_err());
        assert!(base_url("ftp://example.com").is_err());
    }

    /// 멱등 키: 초안대로 따옴표 친 UUID v4 를 헤더에 싣는다. 키는 부를 때마다 새로
    #[test]
    fn publish_sends_quoted_uuid_idempotency_key() {
        assert_eq!(uuid_v4([0xff; 16]), "ffffffff-ffff-4fff-bfff-ffffffffffff");
        assert_eq!(uuid_v4([0; 16]), "00000000-0000-4000-8000-000000000000");
        let req = publish_request("https://example.com/api/news", SECRET, "k-1", &json!({ "title": "t" })).build().unwrap();
        assert_eq!(req.headers()["Idempotency-Key"], "\"k-1\"");
        assert_eq!(req.headers()["authorization"], format!("Bearer {SECRET}").as_str());
        #[cfg(any(target_os = "macos", target_os = "ios"))]
        {
            let (a, b) = (idempotency_key().unwrap(), idempotency_key().unwrap());
            assert_ne!(a, b);
            assert_eq!((a.len(), &a[14..15], a.matches('-').count()), (36, "4", 4));
        }
        // 서버 오류로 끝나면 올라갔는지 모른다고, 다시 올리기 전에 목록부터 보라고 한다
        assert!(unsure("x").to_string().contains("news.list"));
        assert!(status_error(409, &Value::Null, SECRET).to_string().contains("news.list"));
    }

    #[test]
    fn delete_id_is_slug_only() {
        assert!(valid_id("2026-11-29-some-topic"));
        for bad in ["", "../x", "a/b", "Abc", "a b", "a?b=1", "가나", &"a".repeat(101)] {
            assert!(!valid_id(bad), "{bad}");
        }
        // 허용 밖 글자면 요청을 보내기 전에 거절한다(토큰·주소를 보기도 전에)
        let err = tauri::async_runtime::block_on(delete("../admin")).unwrap_err();
        assert!(err.to_string().contains("id"));
    }

    #[test]
    fn retries_server_errors_once() {
        let (r, n) = run(vec![reply(503, Value::Null), reply(502, Value::Null)]);
        assert_eq!((r.unwrap().status, n), (502, 2));
        let (r, n) = run(vec![reply(500, Value::Null), reply(201, json!({ "id": "x" }))]);
        assert_eq!((r.unwrap().status, n), (201, 2));
        let (r, n) = run(vec![Err(AppError::msg("연결 실패")), reply(200, Value::Null)]);
        assert_eq!((r.unwrap().status, n), (200, 2));
        let (r, n) = run(vec![Err(AppError::msg("연결 실패")), Err(AppError::msg("또 실패"))]);
        assert!(r.is_err() && n == 2);
    }

    #[test]
    fn never_retries_client_errors() {
        for s in [401, 409, 413, 422, 429, 201, 200] {
            let (r, n) = run(vec![reply(s, Value::Null)]);
            assert_eq!((r.unwrap().status, n), (s, 1), "{s}");
        }
    }

    #[test]
    fn errors_tell_what_to_do_and_hide_token() {
        let body = json!({ "errors": ["title: 5~80자", format!("echo {SECRET}")] });
        let e = status_error(422, &body, SECRET).to_string();
        assert!(e.contains("title: 5~80자") && e.contains("422"));
        assert!(!e.contains(SECRET));
        assert!(status_error(429, &Value::Null, SECRET).to_string().contains("다시 시도하지 마"));
        assert!(status_error(401, &Value::Null, SECRET).to_string().contains("토큰을 확인"));
        assert!(status_error(409, &Value::Null, SECRET).to_string().contains("slug"));
        assert!(status_error(413, &Value::Null, SECRET).to_string().contains("줄여"));
        assert!(status_error(500, &json!({ "detail": SECRET }), SECRET).to_string().contains("나중에"));
        let odd = status_error(418, &json!({ "auth": format!("Bearer {SECRET}") }), SECRET).to_string();
        assert!(!odd.contains(SECRET));
        let ok = scrub(json!({ "id": "x", "echo": [format!("Bearer {SECRET}")] }), SECRET);
        assert!(!ok.to_string().contains(SECRET));
    }
}
