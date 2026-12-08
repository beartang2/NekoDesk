//! 뉴스 쓰기(docs/neko-news.md §2·§4): 사용자 사이트 뉴스 탭의 글을 읽고, 올리고, 내린다.
//!
//! 토큰은 키체인 묶음(`news_token`, secrets)에서 여기서만 꺼내 헤더에 붙인다. 반환값·오류 글·로그에는 넣지 않는다 —
//! 서버가 토큰을 되돌려 적어 보내도 지우고 넘긴다. 사이트 주소도 같은 묶음에서 꺼낸다(secrets::set_news_site — 주소가
//! 바뀌면 토큰이 지워진다). 화면이 주소를 넘기지 않으니 화면 쪽 코드가 토큰을 다른 곳으로 실어 보낼 수 없다.

use crate::error::AppError;
use crate::http::{client, validate_public_url};
use base64::Engine as _;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::future::Future;
use std::time::Duration;

const TOKEN: &str = "news_token";
/// 응답 본문 상한. 넘으면 읽기를 멈추고 본문 없음으로 본다
const MAX_BODY: usize = 1024 * 1024;
/// 서버 문제(5xx·연결 실패)면 이만큼 기다렸다 한 번만 다시 보낸다
const RETRY_AFTER: Duration = Duration::from_secs(30);
/// 멱등 키 헤더(IETF draft-ietf-httpapi-idempotency-key-header). 값은 Structured Field 문자열(RFC 8941)이라 따옴표로 감싼다
const IDEMPOTENCY_KEY: &str = "Idempotency-Key";

/// 같은 멱등 키로 다시 보내 서버가 첫 응답을 되돌려 줄 때 붙이는 응답 헤더
const REPLAYED: &str = "Idempotent-Replayed";

/// 그림 한 장의 바이트 상한(사이트 규칙: 1.5MB)
const FIGURE_MAX: usize = 1_500_000;
/// 한 요청의 그림 바이트 합 상한. 사이트는 요청 32MB 까지 받는다 — 앱은 썸네일 1 + 본문 2 라 한참 아래다
const FIGURES_MAX: usize = 8_000_000;
/// 본문 그림 수(사이트 규칙: 12장)
const IMAGES_MAX: usize = 12;
/// 그림을 실은 요청의 시간 제한. 공용 클라이언트의 15초는 수 MB 를 올리기에 모자란다
const UPLOAD_TIMEOUT: Duration = Duration::from_secs(60);

/// 서버가 준 상태와 본문(JSON 이 아니거나 너무 크면 Null). `replayed`: 같은 키의 첫 응답을 되돌려 받았다
#[derive(Debug)]
struct Reply {
    status: u16,
    body: Value,
    replayed: bool,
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

/// 글 한 편을 올린다. 늘 실제로 공개된다(시험 모드는 없앴다, 2026-11-29) — 화면 쪽 루프가 검증·사용자 확인을 먼저 거친다.
///
/// 올리기 한 번에 멱등 키 하나. 다시 보낼 때도 같은 키로 간다 — 서버가 첫 요청을 이미 처리했는데 응답만 늦거나
/// 끊겼으면, 서버는 그 키의 첫 응답을 다시 돌려주고(`Idempotent-Replayed: true`) 글을 또 만들지 않는다(docs/neko-news.md §2).
///
/// `figures` 가 있으면 본문의 그림 번호를 이름으로 바꾸고 그림을 싣는다 — 미리 확인(check)을 넘은 것과 같은 JSON 이다.
pub async fn publish(article: Value, figures: Option<Figures>) -> Result<Value, AppError> {
    let url = format!("{}/api/news", site()?);
    let token = token()?;
    let (article, upload) = match figures.filter(|f| !f.is_empty()) {
        Some(f) => {
            let baked = decode(&f)?;
            // 미리 확인이 정한 이름을 쓴다(서버가 고쳐 준 이름일 수 있다). 꼴이 어긋나면 받은 바이트로 다시 만든다
            let names = f.names.as_ref().and_then(|n| checked_names(n, &baked)).map_or_else(|| names_of(&baked), Ok)?;
            (with_figures(&article, &baked, &names)?, true)
        }
        None => (article, false),
    };
    let key = idempotency_key()?;
    let request = |k: &str| {
        let req = publish_request(&url, &token, k, &article);
        fetch(if upload { req.timeout(UPLOAD_TIMEOUT) } else { req })
    };
    let reply = send_publish(&key, request, RETRY_AFTER)
        .await
        .map_err(|e| unsure(&e.to_string()))?;
    match reply.status {
        200 | 201 => Ok(mark_replayed(scrub(reply.body, &token), reply.replayed)),
        s if s >= 500 => Err(unsure(&status_error(s, &reply.body, &token).to_string())),
        s => Err(status_error(s, &reply.body, &token)),
    }
}

/// 올리기를 보낸다. 5xx·연결 실패면 같은 키로 한 번 더(with_retry). 같은 키의 앞 요청을 서버가 아직 처리 중이면
/// (`in_progress` — 앞 요청이 늦게 끝나는 중) 기다렸다 같은 키로 한 번 더 — 끝났으면 그 첫 응답이 되돌아온다.
/// 모든 시도가 같은 `key` 로 간다. 새 키로 보내면 서버가 같은 요청으로 못 알아봐 두 편이 생긴다
async fn send_publish<F, Fut>(key: &str, mut send: F, wait: Duration) -> Result<Reply, AppError>
where
    F: FnMut(&str) -> Fut,
    Fut: Future<Output = Result<Reply, AppError>>,
{
    let reply = with_retry(|| send(key), wait).await?;
    if code_of(&reply.body) != "in_progress" {
        return Ok(reply);
    }
    pause(wait).await;
    send(key).await
}

/// 되돌려 받은 첫 응답이면 결과에 표시한다 — 모델이 새로 또 올렸다고 여기지 않게(화면 쪽 summarizePublish)
fn mark_replayed(mut v: Value, replayed: bool) -> Value {
    if let (true, Value::Object(o)) = (replayed, &mut v) {
        o.insert("replayed".into(), Value::Bool(true));
    }
    v
}

/// 화면이 넘긴 그림(docs/neko-news.md §12.5): 바이트(base64)와 본문에서 가리킨 번호뿐이다. 이름은 여기서 받은 바이트로 만든다 —
/// 보내는 바이트로 계산하는 곳과 보내는 곳이 같아야 어긋나지 않는다. 바이트는 오류 글·로그에 싣지 않는다
#[derive(serde::Deserialize, Default)]
pub struct Figures {
    #[serde(default)]
    thumbnail: Option<String>,
    #[serde(default)]
    images: Vec<FigureIn>,
    /// 미리 확인이 돌려준 이름(번호 → 주소). 실제 올리기가 그대로 쓴다
    #[serde(default)]
    names: Option<BTreeMap<String, String>>,
}

#[derive(serde::Deserialize)]
struct FigureIn {
    n: u32,
    data: String,
}

impl Figures {
    fn is_empty(&self) -> bool {
        self.thumbnail.is_none() && self.images.is_empty()
    }
}

/// base64 를 푼 그림들: 썸네일과 (번호, 바이트)
#[derive(Default)]
struct Baked {
    thumbnail: Option<Vec<u8>>,
    images: Vec<(u32, Vec<u8>)>,
}

impl Baked {
    fn is_empty(&self) -> bool {
        self.thumbnail.is_none() && self.images.is_empty()
    }
}

fn decode(f: &Figures) -> Result<Baked, AppError> {
    let bytes = |s: &str| {
        base64::engine::general_purpose::STANDARD.decode(s.trim()).map_err(|_| AppError::msg("그림을 읽지 못했다(앱 쪽 문제). 다시 올리지 말고 사용자에게 알려."))
    };
    let thumbnail = f.thumbnail.as_deref().map(bytes).transpose()?;
    let images = f.images.iter().map(|i| bytes(&i.data).map(|b| (i.n, b))).collect::<Result<Vec<_>, _>>()?;
    if images.len() > IMAGES_MAX {
        return Err(AppError::msg(format!("본문 그림은 {IMAGES_MAX}장까지다.")));
    }
    let all = thumbnail.iter().chain(images.iter().map(|(_, b)| b));
    if all.clone().any(|b| b.len() > FIGURE_MAX) || all.map(Vec::len).sum::<usize>() > FIGURES_MAX {
        return Err(AppError::msg("그림이 너무 크다. 더 단순하게 다시 구워."));
    }
    if let Some(t) = &thumbnail {
        // 사이트 규칙: 가로 600·세로 315 이상, 비율 1.6~2.2:1. 서버는 자르거나 줄이지 않는다
        let (w, h) = png_size(t)?;
        let ratio = f64::from(w) / f64::from(h.max(1));
        if w < 600 || h < 315 || !(1.6..=2.2).contains(&ratio) {
            return Err(AppError::msg(format!("썸네일 크기가 사이트 규칙에 안 맞는다({w}×{h}). 앱 쪽 문제다 — 사용자에게 알려.")));
        }
    }
    Ok(Baked { thumbnail, images })
}

/// PNG 머리(IHDR)에서 픽셀 크기를 읽는다. 앱은 PNG 로만 굽는다
fn png_size(b: &[u8]) -> Result<(u32, u32), AppError> {
    const SIGNATURE: &[u8] = b"\x89PNG\r\n\x1a\n";
    if b.len() < 24 || &b[..8] != SIGNATURE || &b[12..16] != b"IHDR" {
        return Err(AppError::msg("그림이 PNG 가 아니다(앱 쪽 문제). 다시 올리지 말고 사용자에게 알려."));
    }
    let n = |at: usize| u32::from_be_bytes([b[at], b[at + 1], b[at + 2], b[at + 3]]);
    Ok((n(16), n(20)))
}

/// 본문 그림의 주소: `/news-images/img-<SHA-256 16진수 앞 16자>-<가로>x<세로>.png`(사이트 규칙)
fn figure_name(bytes: &[u8]) -> Result<String, AppError> {
    let (w, h) = png_size(bytes)?;
    let hash: String = Sha256::digest(bytes).iter().take(8).map(|x| format!("{x:02x}")).collect();
    Ok(format!("/news-images/img-{hash}-{w}x{h}.png"))
}

fn names_of(baked: &Baked) -> Result<BTreeMap<u32, String>, AppError> {
    baked.images.iter().map(|(n, b)| figure_name(b).map(|name| (*n, name))).collect()
}

fn name_pattern() -> &'static regex::Regex {
    static RE: std::sync::OnceLock<regex::Regex> = std::sync::OnceLock::new();
    RE.get_or_init(|| regex::Regex::new(r"/news-images/img-([0-9a-f]{16})-\d+x\d+\.(?:png|webp|jpe?g)").expect("그림 이름 정규식"))
}

/// 화면이 되돌려 준 이름(미리 확인의 결과)을 그대로 믿지 않는다: 그림마다 하나씩 있고 이름 꼴이어야 쓴다
fn checked_names(given: &BTreeMap<String, String>, baked: &Baked) -> Option<BTreeMap<u32, String>> {
    baked
        .images
        .iter()
        .map(|(n, _)| {
            let name = given.get(&n.to_string())?;
            name_pattern().find(name).filter(|m| m.as_str() == name).map(|_| (*n, name.clone()))
        })
        .collect()
}

/// 글에 그림을 싣는다: 본문의 `](#번호)` 를 이름으로 바꾸고 `images`·`thumbnail` 을 채운다. 본문이 안 가리킨 그림은 싣지 않는다.
/// 바꾼 뒤에도 `](#숫자)` 가 남으면(싣지 않은 번호) 보내지 않는다 — 화면 쪽 검사가 먼저 막는 일이다
fn with_figures(article: &Value, baked: &Baked, names: &BTreeMap<u32, String>) -> Result<Value, AppError> {
    let b64 = |b: &[u8]| base64::engine::general_purpose::STANDARD.encode(b);
    let mut out = article.clone();
    let mut body = article.get("body").and_then(Value::as_str).unwrap_or_default().to_owned();
    let mut images = vec![];
    for (n, bytes) in &baked.images {
        let (mark, name) = (format!("](#{n})"), names.get(n).ok_or_else(|| AppError::msg("그림 이름이 없다(앱 쪽 문제). 사용자에게 알려."))?);
        if body.contains(&mark) {
            body = body.replace(&mark, &format!("]({name})"));
            images.push(json!({ "path": name, "data": b64(bytes) }));
        }
    }
    static LEFT: std::sync::OnceLock<regex::Regex> = std::sync::OnceLock::new();
    if LEFT.get_or_init(|| regex::Regex::new(r"\]\(#\d+\)").expect("그림 자리 정규식")).is_match(&body) {
        return Err(AppError::msg("본문이 싣지 않은 그림을 가리킨다(앱 쪽 문제). 다시 올리지 말고 사용자에게 알려."));
    }
    let Value::Object(o) = &mut out else { return Err(AppError::msg("글이 올바른 모양이 아니다.")) };
    o.insert("body".into(), Value::String(body));
    if !images.is_empty() {
        o.insert("images".into(), Value::Array(images));
    }
    if let Some(t) = &baked.thumbnail {
        o.insert("thumbnail".into(), json!({ "data": b64(t) }));
    }
    Ok(out)
}

/// 서버가 그림을 받지 않았는가(`422 bad_image` — 이름이 내용과 다르거나, 형식·크기·비율이 규칙 밖이거나, 그림이 빠졌다).
/// `code` 칸이든 오류 글이든 본문 어딘가에 `bad_image` 가 적혀 있으면 그렇게 본다 — 놓치면 모델에게 글을 고치라고 하게 된다
fn is_bad_image(status: u16, body: &Value) -> bool {
    status == 422 && body.to_string().contains("bad_image")
}

/// 서버가 알려 준 맞는 이름으로 고친다(사이트 답 2026-12-04). 맞는 이름은 따로 칸이 아니라 `errors` 의 문장 안에만 있다:
/// `images[<보낸 images 의 순서>]: … 이 그림의 이름은 /news-images/… 입니다`. 형식·크기·비율·빠진 그림의 bad_image 에는 이름이 없다.
/// 보낸 순서로 짝을 짓고 이름 꼴일 때만 받는다. 하나도 못 읽으면 None — 고쳐 보내지 않는다.
/// 앱이 이름을 스스로 만들므로 이 길은 안전망이다(문장이 바뀌어 못 읽으면 멈출 뿐이다)
fn fix_names(names: &BTreeMap<u32, String>, sent: &Value, body: &Value) -> Option<BTreeMap<u32, String>> {
    static RE: std::sync::OnceLock<regex::Regex> = std::sync::OnceLock::new();
    let said = RE.get_or_init(|| regex::Regex::new(r"images\[(\d+)\]: .*?이 그림의 이름은 (/news-images/\S+) 입니다").expect("bad_image 정규식"));
    let mut fixed = names.clone();
    for line in body.get("errors").and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_str) {
        let Some(c) = said.captures(line) else { continue };
        let right = &c[2];
        let old = c[1].parse::<usize>().ok().and_then(|i| sent.get("images")?.get(i)?.get("path")?.as_str());
        let n = old.and_then(|o| names.iter().find(|(_, name)| name.as_str() == o).map(|(n, _)| *n));
        if let (Some(n), true) = (n, name_pattern().find(right).is_some_and(|m| m.as_str() == right)) {
            fixed.insert(n, right.to_owned());
        }
    }
    (fixed != *names).then_some(fixed)
}

/// 미리 확인 응답이 맞는가(사이트 답 2026-12-04): `dry` 가 true 이고, 썸네일을 보냈으면 `thumbnail` 이 비어 있지 않다.
/// `images` 는 보지 않는다 — 이번에 새로 올라갈 본문 그림만 들어 있어, 이미 올라가 있는 같은 그림은 빠진다
/// (다시 올리는 글이 멈추면 안 된다. 이름이 틀리면 서버가 bad_image 로 막는다). 어긋나면 멈춘다(올리지 않는다)
fn dry_accepts(reply: &Value, sent: &Value) -> bool {
    let thumb_ok = sent.get("thumbnail").is_none() || reply.get("thumbnail").is_some_and(|t| !t.is_null() && t != &json!(""));
    reply.get("dry") == Some(&Value::Bool(true)) && thumb_ok
}

/// 글을 올리기 전에 서버에 미리 확인한다(`POST /api/news?dry=1`, 사이트 규칙의 순서 — docs/neko-news.md §12.8). 글은 생기지 않는다.
/// 서버는 아무것도 저장하지 않고 하루 한도도 쓰지 않는다(이미 다 올린 날에는 여기서 429 가 온다). 한도 초과·주소 겹침·검사 실패를
/// 사용자가 확인을 누르기 전에 안다. 그래서 멱등 키를 싣지 않고(없어도 된다), 실패해도 "올라갔는지 모른다"를 붙이지 않는다.
/// 응답의 id·url·thumbnail 주소는 키가 없으면 실제 올릴 때와 다르다 — 앱은 그 값을 쓰지 않는다(본문 그림 이름은 그림 내용으로 정해져 늘 같다).
/// 사용자가 켜는 시험 모드가 아니다 — 화면 쪽 루프가 확인 창 앞에서 늘 부르고, 넘어도 올라가지 않는다.
///
/// 그림 든 글: 넘으면 이번 글의 그림 이름(번호 → 주소)을 돌려준다. 실제 올리기가 같은 이름을 쓴다. 못 넘으면 올리지 않는다.
/// 그림 없는 글: 서버가 분명히 거절하면(4xx) 그 까닭을 돌려주고, 서버 문제로 확인을 못 했으면 막지 않는다(`skipped`) —
/// 미리 확인 없이도 잘 올라가던 길이라 확인 창으로 보내고, 실제 올리기가 자기 규칙(§2)으로 다시 본다
pub async fn check(article: Value, figures: Option<Figures>) -> Result<Value, AppError> {
    let url = format!("{}/api/news?dry=1", site()?);
    let token = token()?;
    let baked = figures.filter(|f| !f.is_empty()).map(|f| decode(&f)).transpose()?.unwrap_or_default();
    let upload = !baked.is_empty();
    let send = |body: &Value| {
        let req = dry_request(&url, &token, body);
        fetch(if upload { req.timeout(UPLOAD_TIMEOUT) } else { req })
    };
    match check_with(&article, &baked, send, RETRY_AFTER).await.map_err(|e| AppError::msg(hide(&e.to_string(), &token)))? {
        Some(names) => Ok(json!({ "names": names.into_iter().map(|(n, name)| (n.to_string(), name)).collect::<BTreeMap<_, _>>() })),
        None => {
            log::warn!("뉴스 미리 확인을 못 했다(서버 문제이거나 응답이 미리 확인 꼴이 아니다) — 그림 없는 글이라 확인 창으로 넘어간다");
            Ok(json!({ "skipped": true }))
        }
    }
}

fn dry_request(url: &str, token: &str, body: &Value) -> reqwest::RequestBuilder {
    client().post(url).bearer_auth(token).json(body)
}

/// 미리 확인을 보낸다. 넘으면 그림 이름(그림 없는 글은 빈 목록), 그림 없는 글의 확인을 못 했으면 None.
///
/// 그림 든 글: 5xx·연결 실패면 한 번 더(with_retry). 이름이 틀렸다고 하면(`bad_image`) 서버가 알려 준 이름으로 고쳐
/// 한 번만 더 보낸다 — 모델을 거치지 않는다. 또 틀리거나 이름이 없는 bad_image(형식·크기·비율·빠진 그림)면 앱 쪽 문제로 멈춘다.
/// 그 밖의 422(본문의 규칙 밖 그림 주소 등)는 고쳐 보내지 않고 오류 글을 그대로 돌려준다.
///
/// 그림 없는 글: 실제 올리기와 글자 그대로 같은 JSON 을 한 번만 보낸다. 서버가 거절(4xx)하면 그 오류를 돌려주고, 5xx·연결 실패나
/// 미리 확인 꼴이 아닌 2xx 면 None — 기다렸다 다시 보내지 않는다(확인 창이 30초 넘게 늦어진다)
async fn check_with<F, Fut>(article: &Value, baked: &Baked, mut send: F, wait: Duration) -> Result<Option<BTreeMap<u32, String>>, AppError>
where
    F: FnMut(&Value) -> Fut,
    Fut: Future<Output = Result<Reply, AppError>>,
{
    if baked.is_empty() {
        return match send(article).await {
            Ok(r) if matches!(r.status, 200 | 201) => Ok(dry_accepts(&r.body, article).then(BTreeMap::new)),
            Ok(r) if r.status < 500 => Err(status_error(r.status, &r.body, "")),
            _ => Ok(None),
        };
    }
    let mut names = names_of(baked)?;
    let mut body = with_figures(article, baked, &names)?;
    let mut reply = with_retry(|| send(&body), wait).await?;
    if is_bad_image(reply.status, &reply.body) {
        names = fix_names(&names, &body, &reply.body).ok_or_else(|| status_error(reply.status, &reply.body, ""))?;
        body = with_figures(article, baked, &names)?;
        reply = with_retry(|| send(&body), wait).await?;
    }
    let has = |key: &str| if reply.body.get(key).is_some_and(|v| !v.is_null()) { "있음" } else { "없음" };
    match reply.status {
        200 | 201 if dry_accepts(&reply.body, &body) => Ok(Some(names)),
        200 | 201 => Err(AppError::msg(format!(
            "서버의 미리 확인 응답이 약속한 모양이 아니다(dry: {}, thumbnail: {}). 서버가 그림을 받았는지 알 수 없어 올리지 않았다 — 다시 올리지 말고, 사용자에게 사이트 쪽을 확인해 달라고 해.",
            has("dry"),
            has("thumbnail")
        ))),
        s => Err(status_error(s, &reply.body, "")),
    }
}

/// 올리기·미리 확인이 실패한 까닭을 로그에 남긴다(NekoDesk.log, 배포판도) — 첫 시험에서 어디가 틀렸는지 보게.
/// 토큰·그림 바이트는 오류 글에 처음부터 없다. 까닭의 앞말(우리가 쓴 고정 글)만 남기고 서버가 덧붙인 부분(검사 오류 목록·
/// 답 본문 — 글 조각이 들어 있을 수 있다)은 뺀다. 사이트 주소도 지운다(docs/neko-data-security.md §2.3)
pub fn log_failure(what: &str, e: &AppError) {
    let msg = without_site(&e.to_string(), &site().unwrap_or_default());
    log::warn!("{what}: {:.200}", reason_only(&msg));
}

/// 오류 글에서 서버가 덧붙인 꼬리(첫 ": " 뒤)를 뗀다
fn reason_only(msg: &str) -> &str {
    msg.split_once(": ").map_or(msg, |(head, _)| head)
}

fn without_site(msg: &str, site: &str) -> String {
    let host = site.trim_start_matches("https://");
    if host.is_empty() { msg.to_owned() } else { msg.replace(site, "<사이트>").replace(host, "<사이트>") }
}

/// 실패 본문의 `code`(서버가 멱등 키 실패와 중복을 나누는 값)
fn code_of(body: &Value) -> &str {
    body.get("code").and_then(Value::as_str).unwrap_or("")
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

fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 100 && id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

async fn fetch(req: reqwest::RequestBuilder) -> Result<Reply, AppError> {
    // 연결 오류 글엔 주소가 붙는다 — 사용자의 사이트 주소를 도구 결과에 싣지 않게 뗀다
    let mut res = req.send().await.map_err(|e| AppError::Http(e.without_url()))?;
    let status = res.status().as_u16();
    let replayed = res.headers().get(REPLAYED).and_then(|v| v.to_str().ok()).is_some_and(|v| v.trim().eq_ignore_ascii_case("true"));
    let mut bytes = Vec::new();
    while let Some(chunk) = res.chunk().await.map_err(|e| AppError::Http(e.without_url()))? {
        bytes.extend_from_slice(&chunk);
        if bytes.len() > MAX_BODY {
            bytes.clear();
            break;
        }
    }
    Ok(Reply { status, body: serde_json::from_slice(&bytes).unwrap_or(Value::Null), replayed })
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
            pause(wait).await;
            send().await
        }
    }
}

async fn pause(wait: Duration) {
    if !wait.is_zero() {
        let _ = tauri::async_runtime::spawn_blocking(move || std::thread::sleep(wait)).await;
    }
}

/// 실패 응답 → 모델이 다음에 할 일이 보이는 오류 글(docs/neko-news.md §2 표). 본문의 `code` 가 있으면 상태보다 먼저 본다 —
/// 중복·처리 중은 실패가 아니라 "이미 올라갔거나 올라가는 중"일 수 있어, 고쳐서 다시 올리면 두 편이 된다
fn status_error(status: u16, body: &Value, token: &str) -> AppError {
    if is_bad_image(status, body) {
        // 실제 올리기에서는 고쳐 다시 보내지 않는다 — 같은 키에 다른 본문이 된다. 미리 확인(check_with)은 한 번 고친 뒤나
        // 이름이 없을 때 여기 온다. 그림은 앱이 굽고 이름 짓는다 — 모델이 글을 고쳐서 풀 일이 아니다. 서버가 든 까닭은 사용자가 보게 싣는다
        let errors = body.get("errors").unwrap_or(&Value::Null);
        return AppError::msg(hide(&format!("서버가 그림을 받지 않았다(bad_image): {errors} 앱 쪽 문제다 — 글을 고쳐 다시 올리지 말고 사용자에게 알려."), token));
    }
    let msg = match (code_of(body), status) {
        ("in_progress", _) => "같은 요청을 서버가 아직 처리 중이다(in_progress) — 올라가는 중일 수 있다. 다시 올리지 말고, 1~2분 뒤 news.list 로 올라갔는지 확인해.".to_owned(),
        ("duplicate", _) => "같은 주소의 글이 이미 있다(duplicate) — 이번 글이 이미 올라간 것일 수 있다. news.list 로 먼저 확인하고, 같은 글이면 다시 올리지 마. 다른 글일 때만 slug 를 바꿔 다시 올려.".to_owned(),
        ("key_reused", _) => "서버가 이 요청의 멱등 키를 다른 글에 쓰인 키로 봤다(key_reused). 앱 쪽 문제다 — 글을 고쳐 다시 올리지 말고 사용자에게 알려.".to_owned(),
        ("key_missing", _) => "서버가 멱등 키를 받지 못했다(key_missing). 앱 쪽 문제다 — 다시 올리지 말고 사용자에게 알려.".to_owned(),
        (_, 422) => {
            let errors = body.get("errors").unwrap_or(body);
            format!("서버 검사에서 걸렸다(422). 고쳐서 다시 올려: {errors}")
        }
        // code 없는 409: 같은 slug 의 글이 이미 있거나, 같은 멱등 키의 앞 요청을 서버가 아직 처리 중이다(§2)
        (_, 409) => "같은 주소의 글이 이미 있거나, 앞서 보낸 같은 요청을 서버가 아직 처리 중이다(409). news.list 로 이미 올라갔는지 먼저 확인하고, 없을 때만 다른 slug 로 다시 올려.".to_owned(),
        (_, 413) => "글이 너무 크다(413). 본문을 줄여 다시 올려.".to_owned(),
        // "다 올렸다" 로 적으면 지난 대화에서 이 글을 올린 것으로 읽혔다 — 올리지 않았다는 것을 앞에 둔다
        (_, 429) => "하루에 올릴 수 있는 글 수를 다 써서 이 글은 올리지 않았다(429). 다시 시도하지 말고 사용자에게 그렇게 알려.".to_owned(),
        (_, 401) => "서버가 뉴스 토큰을 받지 않았다(401). 다시 시도하지 말고, 사용자에게 설정의 뉴스 토큰을 확인해 달라고 해.".to_owned(),
        (_, 403) => "서버가 거절했다(403). 내리기는 네가 쓴 글(글쓴이가 네 이름)만 된다. 다시 시도하지 마.".to_owned(),
        (_, 404) => "그런 글이 없다(404). news.list 로 id 를 확인해.".to_owned(),
        (_, s) if s >= 500 => format!("사이트 서버에 문제가 있어 한 번 더 보냈지만 또 실패했다({s}). 나중에 다시 해."),
        (_, s) => format!("사이트가 예상 밖의 답을 했다({s}): {body}"),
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
        Ok(Reply { status, body, replayed: false })
    }

    /// 가짜 응답으로 send_publish 를 돌리고, 시도마다 받은 키를 모은다
    fn run_publish(replies: Vec<Result<Reply, AppError>>) -> (Result<Reply, AppError>, Vec<String>) {
        let queue = RefCell::new(replies.into_iter());
        let keys = RefCell::new(vec![]);
        let out = tauri::async_runtime::block_on(send_publish(
            "k-1",
            |k| {
                keys.borrow_mut().push(k.to_owned());
                let next = queue.borrow_mut().next().expect("더 보낼 응답이 없다");
                async move { next }
            },
            Duration::ZERO,
        ));
        (out, keys.into_inner())
    }

    /// 5xx·연결 실패·처리 중(in_progress) 어느 쪽으로 다시 보내도 같은 키다. 처리 중은 한 번만 더 기다린다
    #[test]
    fn publish_retries_keep_the_same_key() {
        let busy = || reply(409, json!({ "code": "in_progress" }));
        let replayed = Ok(Reply { status: 201, body: json!({ "id": "x" }), replayed: true });
        let (r, keys) = run_publish(vec![reply(503, Value::Null), busy(), replayed]);
        assert_eq!(keys, ["k-1"; 3]);
        assert!(r.unwrap().replayed);
        let (r, keys) = run_publish(vec![busy(), busy()]);
        assert_eq!((r.unwrap().status, keys.len()), (409, 2));
        let (r, keys) = run_publish(vec![reply(409, json!({ "code": "duplicate" }))]);
        assert_eq!((r.unwrap().status, keys.len()), (409, 1), "중복은 다시 보내지 않는다");
        let (_, keys) = run_publish(vec![Err(AppError::msg("연결 실패")), reply(201, Value::Null)]);
        assert_eq!(keys, ["k-1"; 2]);
    }

    #[test]
    fn replayed_result_is_marked() {
        assert_eq!(mark_replayed(json!({ "id": "x" }), true), json!({ "id": "x", "replayed": true }));
        assert_eq!(mark_replayed(json!({ "id": "x" }), false), json!({ "id": "x" }));
    }

    /// code 가 있으면 상태보다 먼저: 중복·처리 중은 다시 올리지 말고 목록부터, 키 문제는 사용자에게
    #[test]
    fn codes_say_whether_to_send_again() {
        let e = |status, code: &str| status_error(status, &json!({ "code": code, "errors": ["x"] }), SECRET).to_string();
        assert!(e(409, "in_progress").contains("다시 올리지 말고") && e(409, "in_progress").contains("news.list"));
        assert!(e(409, "duplicate").contains("news.list"));
        // key_reused 가 422 로 와도 "고쳐서 다시 올려"(검사 실패) 가 되지 않는다
        assert!(e(422, "key_reused").contains("고쳐 다시 올리지 말고"));
        assert!(!e(422, "key_reused").contains("고쳐서 다시 올려"));
        assert!(e(400, "key_missing").contains("사용자에게 알려"));
        assert!(status_error(403, &Value::Null, SECRET).to_string().contains("다시 시도하지 마"));
        // code 가 없는 422 는 예전대로 검사 실패
        assert!(status_error(422, &json!({ "errors": ["x"] }), SECRET).to_string().contains("고쳐서 다시 올려"));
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
        for s in [401, 403, 409, 413, 422, 429, 201, 200] {
            let (r, n) = run(vec![reply(s, Value::Null)]);
            assert_eq!((r.unwrap().status, n), (s, 1), "{s}");
        }
    }

    #[test]
    fn failure_log_keeps_only_our_reason() {
        let e = status_error(422, &json!({ "errors": ["body: 기사 본문 한 조각"] }), SECRET);
        let logged = reason_only(&e.to_string()).to_owned();
        assert!(logged.starts_with("서버 검사에서 걸렸다(422)"));
        assert!(!logged.contains("조각"));
        assert_eq!(reason_only("고정 글"), "고정 글");
    }

    #[test]
    fn errors_tell_what_to_do_and_hide_token() {
        let body = json!({ "errors": ["title: 5~80자", format!("echo {SECRET}")] });
        let e = status_error(422, &body, SECRET).to_string();
        assert!(e.contains("title: 5~80자") && e.contains("422"));
        assert!(!e.contains(SECRET));
        assert!(status_error(429, &Value::Null, SECRET).to_string().contains("다시 시도하지 말고"));
        assert!(status_error(401, &Value::Null, SECRET).to_string().contains("토큰을 확인"));
        assert!(status_error(409, &Value::Null, SECRET).to_string().contains("slug"));
        assert!(status_error(413, &Value::Null, SECRET).to_string().contains("줄여"));
        assert!(status_error(500, &json!({ "detail": SECRET }), SECRET).to_string().contains("나중에"));
        let odd = status_error(418, &json!({ "auth": format!("Bearer {SECRET}") }), SECRET).to_string();
        assert!(!odd.contains(SECRET));
        let ok = scrub(json!({ "id": "x", "echo": [format!("Bearer {SECRET}")] }), SECRET);
        assert!(!ok.to_string().contains(SECRET));
    }

    // ── 그림(docs/neko-news.md §12.11 의 7~9·12·14) ────────────────────────────

    /// 그림 테스트용 PNG 머리. 크기만 읽으므로 나머지는 채우지 않는다. `fill` 로 바이트(→ 해시)를 달리한다
    fn png(w: u32, h: u32, fill: u8) -> Vec<u8> {
        let mut b = b"\x89PNG\r\n\x1a\n".to_vec();
        b.extend_from_slice(&13u32.to_be_bytes());
        b.extend_from_slice(b"IHDR");
        b.extend_from_slice(&w.to_be_bytes());
        b.extend_from_slice(&h.to_be_bytes());
        b.extend_from_slice(&[8, 6, 0, 0, 0, fill]);
        b
    }

    fn b64(b: &[u8]) -> String {
        base64::engine::general_purpose::STANDARD.encode(b)
    }

    fn figures(thumbnail: Option<Vec<u8>>, images: Vec<(u32, Vec<u8>)>) -> Figures {
        Figures {
            thumbnail: thumbnail.map(|b| b64(&b)),
            images: images.into_iter().map(|(n, b)| FigureIn { n, data: b64(&b) }).collect(),
            names: None,
        }
    }

    const NAME: &str = "/news-images/img-f1c2fe5c7ecb1071-1200x600.png";

    /// 가짜 응답으로 check_with 를 돌리고, 시도마다 보낸 JSON 을 모은다
    fn run_check(article: &Value, f: &Figures, replies: Vec<Result<Reply, AppError>>) -> (Result<BTreeMap<u32, String>, AppError>, Vec<Value>) {
        let queue = RefCell::new(replies.into_iter());
        let sent = RefCell::new(vec![]);
        let baked = decode(f).unwrap();
        let out = tauri::async_runtime::block_on(check_with(
            article,
            &baked,
            |body| {
                sent.borrow_mut().push(body.clone());
                let next = queue.borrow_mut().next().expect("더 보낼 응답이 없다");
                async move { next }
            },
            Duration::ZERO,
        ));
        (out.map(|names| names.expect("그림 든 글의 미리 확인은 건너뛰지 않는다")), sent.into_inner())
    }

    /// 로그에 남기는 실패 글에는 사이트 주소가 없다(서버가 답에 적었어도)
    #[test]
    fn logged_failures_have_no_site_address() {
        let e = status_error(418, &json!({ "url": "https://news.example.com/news/x", "see": "news.example.com/help" }), "");
        let logged = without_site(&e.to_string(), "https://news.example.com");
        assert!(!logged.contains("news.example.com") && logged.contains("418") && logged.contains("<사이트>/news/x"), "{logged}");
        assert_eq!(without_site("그대로", ""), "그대로");
    }

    /// 그림 없는 글의 미리 확인: 결과(Some = 넘음, None = 확인 못 함)와 보낸 횟수
    fn run_plain(article: &Value, replies: Vec<Result<Reply, AppError>>) -> (Result<Option<BTreeMap<u32, String>>, AppError>, Vec<Value>) {
        let queue = RefCell::new(replies.into_iter());
        let sent = RefCell::new(vec![]);
        let out = tauri::async_runtime::block_on(check_with(
            article,
            &Baked::default(),
            |body| {
                sent.borrow_mut().push(body.clone());
                let next = queue.borrow_mut().next().expect("더 보낼 응답이 없다");
                async move { next }
            },
            Duration::from_secs(3600), // 기다렸다 다시 보내면 시험이 안 끝난다 — 그림 없는 글은 다시 보내지 않는다
        ));
        (out, sent.into_inner())
    }

    /// 그림 없는 글도 미리 확인한다: 서버가 거절하면 확인 창 전에 까닭을 돌려주고, 서버 문제로 못 했으면 막지 않는다
    #[test]
    fn plain_articles_are_checked_but_never_blocked_by_server_trouble() {
        // 본문의 `](#1)` 은 그림 번호가 아니라 글 안의 링크다 — 그림 없는 글은 건드리지 않고 그대로 보낸다
        let article = draft("글 [위로](#1)");
        let dry = || reply(200, json!({ "ok": true, "dry": true, "id": "x", "url": "/news/x", "images": [], "thumbnail": null }));
        let (r, sent) = run_plain(&article, vec![dry()]);
        assert_eq!(r.unwrap(), Some(BTreeMap::new()));
        assert_eq!(sent, vec![article.clone()], "실제 올리기와 같은 JSON 을 한 번");
        // 분명한 거절(4xx): 한도·주소 겹침·검사 실패·인증 — 다시 보내지 않고 까닭을 돌려준다. "올라갔는지 모른다"는 없다
        for (status, body, hit) in [
            (429, json!({ "code": "daily_limit" }), "이 글은 올리지 않았다"),
            (409, json!({ "code": "duplicate" }), "이미 있다"),
            (422, json!({ "code": "invalid", "errors": ["title: 5~80자"] }), "title: 5~80자"),
            (401, Value::Null, "토큰"),
        ] {
            let (r, sent) = run_plain(&article, vec![reply(status, body)]);
            let e = r.unwrap_err().to_string();
            assert!(e.contains(hit) && !e.contains("올라갔는지") && sent.len() == 1, "{status}: {e}");
        }
        // 서버 문제(5xx·연결 실패)나 미리 확인 꼴이 아닌 2xx: 확인을 못 한 것 — 막지 않고, 기다렸다 다시 보내지도 않는다
        for trouble in [reply(503, Value::Null), reply(500, json!({ "errors": ["x"] })), Err(AppError::msg("연결 실패")), reply(200, json!({ "ok": true })), reply(200, Value::Null)] {
            let (r, sent) = run_plain(&article, vec![trouble]);
            assert_eq!((r.unwrap(), sent.len()), (None, 1));
        }
        // 그림이 비어 있는 Figures 는 그림 없는 글이다
        assert!(Figures::default().is_empty() && Baked::default().is_empty());
    }

    fn draft(body: &str) -> Value {
        json!({ "title": "제목", "summary": "요약", "body": body, "sources": [] })
    }

    /// 이름은 받은 바이트의 SHA-256 앞 16자와 실제 픽셀 크기로 만든다(다른 곳에서 계산한 값과 견준다)
    #[test]
    fn figure_names_come_from_the_bytes() {
        assert_eq!(figure_name(&png(1200, 600, 0)).unwrap(), NAME);
        assert_ne!(figure_name(&png(1200, 600, 1)).unwrap(), NAME, "바이트가 다르면 이름이 다르다");
        assert!(figure_name(&png(1200, 900, 0)).unwrap().ends_with("-1200x900.png"));
        assert!(figure_name(b"GIF89a not a png at all....").is_err());
    }

    /// 본문의 번호가 이름으로 바뀌고 images 의 path 와 글자 그대로 같다. 안 가리킨 그림은 안 실린다
    #[test]
    fn body_numbers_become_names() {
        let f = figures(Some(png(1200, 630, 9)), vec![(2, png(1200, 600, 0)), (12, png(1200, 800, 3)), (3, png(1200, 700, 5))]);
        let baked = decode(&f).unwrap();
        let names = names_of(&baked).unwrap();
        let out = with_figures(&draft("앞 글\n\n![설명](#2)\n\n가운데\n\n![다른 설명](#12)\n\n끝"), &baked, &names).unwrap();
        let body = out["body"].as_str().unwrap();
        assert_eq!(body, format!("앞 글\n\n![설명]({NAME})\n\n가운데\n\n![다른 설명]({})\n\n끝", names[&12]));
        let images = out["images"].as_array().unwrap();
        assert_eq!(images.len(), 2, "본문이 안 가리킨 3번은 싣지 않는다");
        assert_eq!((images[0]["path"].as_str().unwrap(), images[0]["data"].as_str().unwrap()), (NAME, b64(&png(1200, 600, 0)).as_str()));
        assert!(body.contains(images[1]["path"].as_str().unwrap()));
        assert_eq!(out["thumbnail"], json!({ "data": b64(&png(1200, 630, 9)) }));
        assert_eq!(out["title"], "제목");
        // 싣지 않은 번호를 가리키면 보내지 않는다
        assert!(with_figures(&draft("![설명](#9)"), &baked, &names).is_err());
        // 그림이 썸네일뿐이면 images 칸이 없다
        let only = decode(&figures(Some(png(1200, 630, 9)), vec![])).unwrap();
        let out = with_figures(&draft("글"), &only, &BTreeMap::new()).unwrap();
        assert!(out.get("images").is_none() && out.get("thumbnail").is_some());
    }

    /// 사이트 규칙 밖의 그림은 보내지 않는다. 오류 글에 그림 바이트가 없다
    #[test]
    fn figures_outside_the_rules_are_not_sent() {
        let big = { let mut b = png(1200, 600, 0); b.resize(FIGURE_MAX + 1, 0); b };
        for f in [
            figures(None, vec![(1, big)]),
            figures(Some(png(630, 1200, 0)), vec![]), // 세로로 긴 썸네일
            figures(Some(png(500, 260, 0)), vec![]),  // 너무 작은 썸네일
            figures(Some(b"not a png, just some bytes..".to_vec()), vec![]),
            Figures { thumbnail: Some("이건 base64 가 아니다".into()), images: vec![], names: None },
            figures(None, (0..13).map(|n| (n, png(1200, 600, n as u8))).collect()),
        ] {
            let e = decode(&f).err().expect("거절해야 한다").to_string();
            assert!(!e.contains("iVBOR") && e.len() < 200, "{e}");
        }
        assert!(decode(&figures(Some(png(1200, 630, 0)), vec![(1, png(1200, 1500, 0))])).is_ok());
    }

    /// 그림 없는 글은 지금까지와 같은 요청이다(§12.11-14)
    #[test]
    fn no_figures_means_the_same_request_as_before() {
        assert!(Figures::default().is_empty());
        assert!(serde_json::from_value::<Figures>(json!({})).unwrap().is_empty());
        let article = draft("글");
        let req = publish_request("https://example.com/api/news", SECRET, "k-1", &article).build().unwrap();
        assert_eq!(req.body().unwrap().as_bytes().unwrap(), serde_json::to_vec(&article).unwrap().as_slice());
    }

    /// 미리 확인에는 멱등 키가 없고(글이 안 생긴다) 실제 올리기에는 있다. 둘이 보내는 JSON 은 같다
    #[test]
    fn dry_run_has_no_idempotency_key_and_the_same_body() {
        let f = figures(Some(png(1200, 630, 9)), vec![(2, png(1200, 600, 0))]);
        let baked = decode(&f).unwrap();
        let body = with_figures(&draft("![설명](#2)"), &baked, &names_of(&baked).unwrap()).unwrap();
        let dry = dry_request("https://example.com/api/news?dry=1", SECRET, &body).build().unwrap();
        let real = publish_request("https://example.com/api/news", SECRET, "k-1", &body).build().unwrap();
        assert!(dry.headers().get(IDEMPOTENCY_KEY).is_none());
        assert_eq!(dry.url().query(), Some("dry=1"));
        assert_eq!(dry.headers()["authorization"], format!("Bearer {SECRET}").as_str());
        assert_eq!(real.headers()[IDEMPOTENCY_KEY], "\"k-1\"");
        assert_eq!(real.url().query(), None);
        assert_eq!(dry.body().unwrap().as_bytes(), real.body().unwrap().as_bytes());
        // 화면이 되돌려 준 이름은 그림마다 하나씩, 이름 꼴일 때만 쓴다
        let given = |name: &str| BTreeMap::from([("2".to_owned(), name.to_owned())]);
        assert_eq!(checked_names(&given(NAME), &baked).unwrap()[&2], NAME);
        for bad in ["https://evil.example/x.png", "/news-images/img-xyz.png", &format!("{NAME}?x=1"), ""] {
            assert!(checked_names(&given(bad), &baked).is_none(), "{bad}");
        }
        assert!(checked_names(&BTreeMap::new(), &baked).is_none());
    }

    /// 미리 확인: 서버가 미리 확인으로 답해야 넘는다(사이트 답 2026-12-04). 5xx 는 한 번 더, 그 밖의 실패는 그대로 돌려준다
    #[test]
    fn dry_run_passes_when_the_server_answers_as_a_dry_run() {
        let f = figures(Some(png(1200, 630, 9)), vec![(2, png(1600, 800, 0))]);
        let article = draft("![설명](#2)");
        let name = sent_name(&f, 2);
        let answer = |images: Value| json!({ "ok": true, "dry": true, "id": "x", "url": "/news/x", "file": "x.md", "images": images, "thumbnail": "/news-images/thumb-1.png" });
        let ok = || reply(200, answer(json!([name])));
        let (r, sent) = run_check(&article, &f, vec![ok()]);
        assert_eq!(r.unwrap(), BTreeMap::from([(2, name.clone())]));
        assert_eq!(sent.len(), 1);
        assert_eq!(sent[0]["images"][0]["path"], name.as_str());
        // 이미 올라가 있는 그림은 images 에서 빠진다 — 그래도 넘는다(같은 그림을 다시 올리는 글이 멈추면 안 된다)
        let (r, _) = run_check(&article, &f, vec![reply(200, answer(json!([])))]);
        assert_eq!(r.unwrap()[&2], name);
        // 미리 확인으로 답하지 않았거나 썸네일 주소가 없으면 멈춘다
        for body in [json!({ "ok": true }), json!({ "ok": true, "images": [name], "thumbnail": "t" }), json!({ "dry": true, "images": [name] }), json!({ "dry": true, "thumbnail": null }), Value::Null] {
            let (r, sent) = run_check(&article, &f, vec![reply(200, body)]);
            assert!(r.unwrap_err().to_string().contains("미리 확인 응답이 약속한 모양이 아니다(dry: "));
            assert_eq!(sent.len(), 1);
        }
        let (r, _) = run_check(&article, &f, vec![reply(200, json!({ "dry": true, "thumbnail": null }))]);
        assert!(r.unwrap_err().to_string().contains("(dry: 있음, thumbnail: 없음)"), "무엇이 빠졌는지 오류 글에 남는다");
        // 썸네일을 안 보냈으면 thumbnail 이 null 이어도 된다
        let (r, _) = run_check(&article, &figures(None, vec![(2, png(1600, 800, 0))]), vec![reply(200, json!({ "dry": true, "images": [], "thumbnail": null }))]);
        assert!(r.is_ok());
        // 5xx·연결 실패는 한 번 더. 또 실패해도 "올라갔는지 모른다"는 없다(글이 안 생기는 요청)
        let (r, sent) = run_check(&article, &f, vec![reply(503, Value::Null), ok()]);
        assert_eq!((r.is_ok(), sent.len()), (true, 2));
        let (r, sent) = run_check(&article, &f, vec![Err(AppError::msg("연결 실패")), reply(502, Value::Null)]);
        let e = r.unwrap_err().to_string();
        assert!(!e.contains("올라갔는지") && sent.len() == 2, "{e}");
        // 서버 검사(422 invalid — 본문의 규칙 밖 그림 주소 등)는 고쳐 다시 보내지 않고 오류 글을 그대로
        let (r, sent) = run_check(&article, &f, vec![reply(422, json!({ "code": "invalid", "errors": ["body: 그림 주소가 규칙에 안 맞습니다"] }))]);
        assert!(r.unwrap_err().to_string().contains("그림 주소가 규칙에 안 맞습니다") && sent.len() == 1);
        // 하루 한도(429 — 미리 확인도 이미 다 올린 날에는 거절한다: 확인 창 전에 안다)·인증(401)은 다시 보내지 않는다
        for s in [401, 429] {
            let (r, sent) = run_check(&article, &f, vec![reply(s, json!({ "code": "daily_limit" }))]);
            assert!(r.unwrap_err().to_string().contains("다시 시도하지 말고") && sent.len() == 1);
        }
    }

    /// bad_image: 서버가 문장으로 알려 준 이름으로 한 번만 고쳐 다시 보낸다(모델을 안 거친다). 이름이 없거나 또 틀리면 멈춘다
    #[test]
    fn bad_image_is_fixed_once_without_the_model() {
        let f = figures(None, vec![(2, png(1200, 600, 0))]);
        let article = draft("![설명](#2)");
        let right = "/news-images/img-0123456789abcdef-1600x900.webp";
        let says = |at: usize, name: &str| format!("images[{at}]: 이름이 그림 내용과 다릅니다. 이 그림의 이름은 {name} 입니다 (본문의 주소도 같이 바꿔 주십시오)");
        let bad = |errors: Vec<String>| reply(422, json!({ "ok": false, "code": "bad_image", "errors": errors }));
        let passed = || reply(200, json!({ "dry": true, "images": [right], "thumbnail": null }));
        let (r, sent) = run_check(&article, &f, vec![bad(vec![says(0, right)]), passed()]);
        assert_eq!(r.unwrap()[&2], right);
        assert_eq!(sent.len(), 2);
        assert_eq!(sent[1]["images"][0]["path"], right);
        assert_eq!(sent[1]["body"], format!("![설명]({right})"));
        assert_eq!(sent[1]["images"][0]["data"], sent[0]["images"][0]["data"], "그림 바이트는 그대로다");
        // 또 틀리면 멈춘다 — 세 번째는 없다. 서버가 든 까닭이 오류 글에 있고, 모델에게 글을 고치라고 하지 않는다
        let (r, sent) = run_check(&article, &f, vec![bad(vec![says(0, right)]), bad(vec![says(0, NAME)])]);
        let e = r.unwrap_err().to_string();
        assert!(e.contains("bad_image") && e.contains("이름이 그림 내용과 다릅니다") && e.contains("사용자에게 알려") && !e.contains("고쳐서 다시 올려") && sent.len() == 2, "{e}");
        // 이름 없는 bad_image(형식·크기·비율·빠진 그림), 없는 순서, 이름 꼴이 아닌 것은 고쳐 보내지 않는다
        for errors in [vec!["thumbnail: 비율이 맞지 않습니다".to_owned()], vec![says(5, right)], vec![says(0, "/news-images/../x")], vec![says(0, "https://evil.example/news-images/img-0123456789abcdef-1x1.png")], vec![]] {
            let (r, sent) = run_check(&article, &f, vec![bad(errors)]);
            assert!(r.unwrap_err().to_string().contains("사용자에게 알려") && sent.len() == 1);
        }
        // 여러 장이면 서버가 말한 순서(보낸 images 의 순서)의 그림만 고친다
        let two = figures(None, vec![(1, png(1200, 600, 0)), (2, png(1200, 600, 7))]);
        let both = draft("![가](#1)\n\n![나](#2)");
        let (r, sent) = run_check(&both, &two, vec![bad(vec![says(1, right)]), reply(200, json!({ "dry": true }))]);
        let names = r.unwrap();
        assert_eq!((names[&1].as_str(), names[&2].as_str(), sent.len()), (NAME, right, 2));
        assert_eq!(sent[1]["body"], format!("![가]({NAME})\n\n![나]({right})"));
        // 실제 올리기에서 나오면 고쳐 다시 보내지 않고, 모델에게 글을 고치라고 하지도 않는다. 토큰은 가린다
        let e = status_error(422, &json!({ "code": "bad_image", "errors": [format!("x {SECRET}")] }), SECRET).to_string();
        assert!(e.contains("사용자에게 알려") && !e.contains("고쳐서 다시 올려") && !e.contains(SECRET), "{e}");
    }

    fn sent_name(f: &Figures, n: u32) -> String {
        names_of(&decode(f).unwrap()).unwrap()[&n].clone()
    }
}
