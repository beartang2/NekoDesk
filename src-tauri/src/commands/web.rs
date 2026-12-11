//! 웹·그림 만들기·뉴스

use super::*;

#[tauri::command]
pub async fn web_search(query: String) -> Result<Vec<SearchResult>, AppError> {
    // brave 키는 키체인에 있다. 없거나 못 꺼내면 DuckDuckGo 만 쓴다.
    let brave_key = crate::secrets::get("brave_search_key").ok().flatten();
    crate::http::search::run(&query, brave_key).await
}

/// 설명대로 그림을 그려 data URL 로 돌려준다. 토큰·키는 키체인에서, 계정 ID 는 DB 에서 꺼낸다.
#[tauri::command]
pub async fn image_generate(
    db: State<'_, DbState>,
    provider: String,
    model: String,
    prompt: String,
) -> Result<String, AppError> {
    let cf_account = {
        let conn = db.0.lock()?;
        crate::db::settings::get(&conn, "cf_account_id")?.unwrap_or_default()
    };
    let secret = |k: &str| crate::secrets::get(k).map(Option::unwrap_or_default);
    let (cf_token, google_key) = (secret("cf_api_token")?, secret("google_api_key")?);
    match provider.as_str() {
        "cloudflare" => crate::http::image::cloudflare(&cf_account, &cf_token, &model, &prompt).await,
        "google" => crate::http::image::google(&google_key, &model, &prompt).await,
        _ => Err(AppError::msg("이미지 생성이 꺼져 있어. 설정 > 연동에서 켜줘.")),
    }
}

#[tauri::command]
pub async fn web_scrape(url: String) -> Result<ScrapResult, AppError> {
    crate::http::scrape::run(&url).await
}

#[tauri::command]
pub async fn web_image(url: String) -> Result<String, AppError> {
    crate::http::scrape::image(&url).await
}

// 뉴스 쓰기(docs/neko-news.md): 맥·폰 둘 다. 토큰·사이트 주소는 http::news 안에서만 꺼낸다(화면이 주소를 넘기지 않는다)
#[tauri::command]
pub async fn news_list() -> Result<serde_json::Value, AppError> {
    crate::http::news::list().await
}

/// `figures`: 검증을 넘은 글이 가리킨 그림(없으면 글만). 그림 이름은 http::news 가 받은 바이트로 만든다
#[tauri::command]
pub async fn news_publish(article: serde_json::Value, figures: Option<crate::http::news::Figures>) -> Result<serde_json::Value, AppError> {
    // 실패는 까닭을 로그에도 남긴다(NekoDesk.log, 배포판도 — 토큰·사이트 주소·그림 바이트 없이, http::news::log_failure)
    crate::http::news::publish(article, figures).await.inspect_err(|e| crate::http::news::log_failure("뉴스 올리기 실패", e))
}

/// 글을 올리기 전에 서버에 미리 확인한다(확인 창 앞, 글은 안 생긴다 — docs/neko-news.md §12.8). 그림 없는 글도 보낸다
#[tauri::command]
pub async fn news_check(article: serde_json::Value, figures: Option<crate::http::news::Figures>) -> Result<serde_json::Value, AppError> {
    crate::http::news::check(article, figures).await.inspect_err(|e| crate::http::news::log_failure("뉴스 미리 확인 실패", e))
}

#[tauri::command]
pub async fn news_delete(id: String) -> Result<serde_json::Value, AppError> {
    crate::http::news::delete(&id).await
}

/// 뉴스 사이트 주소(비밀은 아니라 화면에 보인다).
#[tauri::command(async)]
pub fn news_site_get() -> Result<String, AppError> {
    crate::secrets::news_site()
}

/// 뉴스 사이트 주소를 바꾼다. 바뀌면 토큰이 지워진다(secrets::set_news_site). 맞춘 주소를 돌려준다
#[tauri::command(async)]
pub fn news_site_set(site: String) -> Result<String, AppError> {
    let site = if site.trim().is_empty() { String::new() } else { crate::http::news::base_url(&site)? };
    crate::secrets::set_news_site(&site)?;
    Ok(site)
}
