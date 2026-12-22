//! 페이지 스크래핑. github.com 은 API 로 특수 처리, PDF·워드·한글 같은 문서는 글로 풀고(office), 나머지는 일반 HTML 추출.
//! URL 을 LLM 이 고르므로 요청 전에 SSRF 가드를 통과시킨다.

use crate::error::AppError;
use crate::http::{client, urlencode, validate_public_url};
use crate::office::{self, Kind};
use crate::{PageLink, ScrapResult};

const SCRAPE_UA: &str = "Mozilla/5.0 (Macintosh; Apple Silicon Mac OS X 15_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.4 Safari/605.1.15";

pub async fn run(url: &str) -> Result<ScrapResult, AppError> {
    // github.com 은 공개 API 로 더 깔끔하게 가져온다.
    if let Some(result) = github(url).await {
        return Ok(result);
    }

    validate_public_url(url)?; // 내부/사설 주소·비 http 스킴 차단

    let mut res = client()
        .get(url)
        .timeout(std::time::Duration::from_secs(30)) // 보고서 PDF 는 공용 15초로 모자란다
        .header("User-Agent", SCRAPE_UA)
        .header(
            "Accept",
            "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        )
        .header("Accept-Language", "en-US,en;q=0.9,ko;q=0.8")
        .send()
        .await?;
    let status = res.status();
    let header = |k| res.headers().get(k).map(|v| String::from_utf8_lossy(v.as_bytes()).into_owned()).unwrap_or_default();
    let mime = header(reqwest::header::CONTENT_TYPE).to_ascii_lowercase();
    let disposition = header(reqwest::header::CONTENT_DISPOSITION);
    // 링크는 옮겨 간 뒤의 주소를 기준으로 푼다
    let at = res.url().clone();
    // 길이 머리는 거짓일 수 있다 — 받는 동안 세다가 넘으면 끊는다
    let mut bytes = Vec::new();
    while let Some(chunk) = res.chunk().await? {
        bytes.extend_from_slice(&chunk);
        if bytes.len() > MAX_PAGE_BYTES {
            return Err(AppError::msg("페이지·문서가 너무 커서 못 읽어. 다른 출처를 찾아."));
        }
    }
    if status.is_success() {
        if let Some(kind) = doc_kind(&bytes, &mime, &disposition, at.path()) {
            let url = url.to_string();
            // 글로 푸는 일은 오래 걸릴 수 있다 — 비동기 스레드를 막지 않는다
            return tauri::async_runtime::spawn_blocking(move || read_doc(&url, kind, &bytes))
                .await
                .map_err(|e| AppError::msg(e.to_string()))?;
        }
    }
    bytes.truncate(MAX_HTML_BYTES);
    let html = decode(&bytes, &mime);
    // 봇 차단·오류 페이지를 본문인 양 넘기면 모델이 "Just a moment…" 를 읽고 헤맨다.
    // 뚫으려 하지 않고, 다른 출처로 가라고 알린다.
    if is_bot_wall(status.as_u16(), &html) {
        return Err(AppError::msg("이 사이트는 자동 접근을 막아 뒀어(봇 차단). 다른 출처(공식 사이트·위키백과 등)를 찾아."));
    }
    if !status.is_success() {
        return Err(AppError::msg(format!("페이지를 못 가져왔어({}).", status.as_u16())));
    }

    if too_deep(&html) {
        return Err(AppError::msg("페이지 구조가 너무 복잡해서 못 읽어. 다른 출처를 찾아."));
    }
    let from = url.to_string();
    let page = tauri::async_runtime::spawn_blocking(move || extract_readable(&from, &at, &html))
        .await
        .map_err(|e| AppError::msg(e.to_string()))?;
    // 스크립트로만 그리는 페이지: 빈 본문을 읽은 것으로 넘기지 않는다
    if page.content.trim().is_empty() && page.links.is_empty() && page.images.is_empty() {
        return Err(AppError::msg("페이지에 읽을 글이 없어(스크립트로 그리는 페이지 같아). 같은 내용의 다른 주소나 첨부 문서를 찾아."));
    }
    Ok(page)
}

/// 태그가 비정상으로 깊게 겹쳤나. HTML 파서는 여는 태그마다 열린 태그를 거슬러 봐서, 수만 겹이면 몇 분씩 멈춘다(보통 페이지는 100겹 안팎).
/// 파싱 전에 여닫는 태그 수만 센다 — 닫는 태그를 생략해도 되는 것·혼자 쓰는 것과 script·style·주석 속 글은 세지 않는다
fn too_deep(html: &str) -> bool {
    const MAX_DEPTH: usize = 1500;
    const LONE: [&str; 24] = [
        "p", "li", "dt", "dd", "td", "th", "tr", "tbody", "thead", "tfoot", "option", "br", "hr", "img", "input", "meta", "link", "source", "area", "base",
        "col", "embed", "wbr", "track",
    ];
    let low = html.to_ascii_lowercase();
    let (mut at, mut depth) = (0, 0usize);
    while let Some(i) = low[at..].find('<') {
        at += i + 1;
        let rest = &low[at..];
        let past = |end: &str| rest.find(end).map_or(rest.len(), |j| j + end.len());
        if rest.starts_with("!--") {
            at += past("-->");
        } else if let Some(name) = rest.strip_prefix('/') {
            let name = name.split(|c: char| !c.is_ascii_alphanumeric()).next().unwrap_or_default();
            depth = depth.saturating_sub(usize::from(!name.is_empty() && !LONE.contains(&name)));
        } else if rest.starts_with(|c: char| c.is_ascii_lowercase()) {
            let name = rest.split(|c: char| !c.is_ascii_alphanumeric()).next().unwrap_or_default();
            if name == "script" || name == "style" {
                at += past(if name == "script" { "</script" } else { "</style" });
            } else if !LONE.contains(&name) {
                depth += 1;
                if depth > MAX_DEPTH {
                    return true;
                }
            }
        }
    }
    false
}

/// 받는 페이지·문서 크기 상한
const MAX_PAGE_BYTES: usize = 20 << 20;
/// HTML 은 앞 이만큼만 훑는다(문서와 달리 이보다 큰 페이지는 글이 아니라 스크립트·데이터다)
const MAX_HTML_BYTES: usize = 5 << 20;

/// 문서 파일이면 그 종류. PDF 는 앞머리로 알아본다(내려받기 주소는 확장자가 없는 일이 많다). HTML 이라고 온 것은 문서로 안 본다.
fn doc_kind(bytes: &[u8], mime: &str, disposition: &str, path: &str) -> Option<Kind> {
    if bytes.starts_with(b"%PDF-") {
        return Some(Kind::Pdf);
    }
    if mime.starts_with("text/") || mime.contains("html") {
        return None;
    }
    // filename="a.hwp"; filename*=UTF-8''… — 확장자는 어느 쪽이든 글자 그대로 있다
    let named = disposition.split(';').find_map(|p| {
        let p = p.trim();
        p.to_ascii_lowercase().starts_with("filename").then(|| Kind::of(p.trim_end_matches(['"', '\'', ' ']))).flatten()
    });
    named.or_else(|| Kind::of(path)).or_else(|| {
        [Kind::Docx, Kind::Xlsx, Kind::Pptx, Kind::Hwpx, Kind::Hwp].into_iter().find(|k| mime.starts_with(k.mime()))
    })
}

fn read_doc(url: &str, kind: Kind, bytes: &[u8]) -> Result<ScrapResult, AppError> {
    let Some(text) = office::extract_web(kind, bytes).map_err(AppError::msg)? else {
        return Err(AppError::msg("문서에 읽을 글이 없어(스캔한 그림 같아). 다른 출처를 찾아."));
    };
    let name = url.split(['?', '#']).next().unwrap_or(url).rsplit('/').next().unwrap_or_default();
    Ok(ScrapResult {
        url: url.to_string(),
        title: format!("{name} ({} 문서)", kind.ext()),
        content: text.chars().take(MAX_CHARS).collect(),
        images: Vec::new(),
        links: Vec::new(),
    })
}

/// 글자 인코딩: 응답 머리 → 페이지 앞부분의 meta charset → UTF-8. 국내 사이트에 EUC-KR 이 남아 있다.
fn decode(bytes: &[u8], mime: &str) -> String {
    let label = |s: &str| -> Option<&'static encoding_rs::Encoding> {
        let rest = s[s.find("charset")? + 7..].trim_start().strip_prefix('=')?.trim_start().trim_start_matches(['"', '\'']);
        let name = rest.split(|c: char| !(c.is_ascii_alphanumeric() || c == '-' || c == '_')).next()?;
        encoding_rs::Encoding::for_label(name.as_bytes())
    };
    let head = String::from_utf8_lossy(&bytes[..bytes.len().min(2048)]).to_ascii_lowercase();
    let enc = label(mime).or_else(|| label(&head)).unwrap_or(encoding_rs::UTF_8);
    enc.decode(bytes).0.into_owned()
}

/// Cloudflare 등 사람 확인 화면인가.
fn is_bot_wall(status: u16, html: &str) -> bool {
    let head: String = html.chars().take(4000).collect::<String>().to_ascii_lowercase();
    matches!(status, 403 | 429 | 503)
        && ["just a moment", "cf-chl", "challenge-platform", "attention required", "verify you are human", "captcha"]
            .iter()
            .any(|m| head.contains(m))
}

/// 본문 글자 상한. 모델별로 얼마나 넘길지는 화면 쪽(web.scrape summarize)이 정한다.
const MAX_CHARS: usize = 20_000;
/// 페이지 대표 이미지 주소 몇 개까지 돌려줄지.
const MAX_IMAGES: usize = 3;

/// scraper::Html 은 여기 동기 함수 안에서만 산다(await 없음) → 미래가 Send 유지.
fn extract_readable(url: &str, base: &reqwest::Url, html: &str) -> ScrapResult {
    let document = scraper::Html::parse_document(html);

    let title_sel = scraper::Selector::parse("title").unwrap();
    let title = document
        .select(&title_sel)
        .next()
        .map(|n| n.text().collect::<String>().trim().to_string())
        .unwrap_or_default();

    let (blocks, anchors) = walk(&document);
    let content: String = blocks
        .iter()
        .map(|b| b.trim())
        .filter(|b| b.len() > 15)
        .flat_map(|b| b.chars().chain(std::iter::once('\n')))
        .take(MAX_CHARS)
        .collect::<String>()
        .trim_end()
        .to_string();

    let images = page_images(base, &document);
    let links = page_links(base, &blocks, &anchors, html);
    ScrapResult { url: url.to_string(), title, content, images, links }
}

/// 글이 아닌 자리: 이 안의 글·링크는 본문으로 안 친다
const SKIP: [&str; 8] = ["script", "style", "noscript", "template", "nav", "footer", "button", "select"];

/// 글을 담는 자리. 게시판·공공기관 글은 div 에 바로 쓰기도 한다
const BLOCKS: [&str; 19] = [
    "article", "main", "section", "div", "p", "h1", "h2", "h3", "h4", "h5", "h6", "li", "dt", "dd", "td", "th", "blockquote", "pre", "figcaption",
];

struct Anchor {
    href: String,
    onclick: String,
    text: String,
    /// 품은 글 자리(walk 의 blocks 번호)
    block: Option<usize>,
    /// article·main 안인가
    inside: bool,
}

/// 페이지를 한 번만 훑어 글 자리마다의 글과 링크를 모은다. 글은 가장 가까운 자리에 한 번만 담긴다(article 이 통째로, 그 안의 p 가 또
/// 담아 두 번 들어가지 않게). 남이 만든 페이지라 태그마다 위아래를 다시 훑지 않는다 — 깊게 겹친 태그·수많은 링크로 일이 불어난다
fn walk(doc: &scraper::Html) -> (Vec<String>, Vec<Anchor>) {
    use ego_tree::iter::Edge;
    use scraper::Node;
    let (mut blocks, mut anchors): (Vec<String>, Vec<Anchor>) = (Vec::new(), Vec::new());
    let (mut at, mut open_a, mut skip, mut inside) = (Vec::<usize>::new(), None::<usize>, 0usize, 0usize);
    let is_main = |e: &scraper::node::Element| matches!(e.name(), "article" | "main") || e.attr("role") == Some("main");
    for edge in doc.tree.root().traverse() {
        match edge {
            Edge::Open(n) => match n.value() {
                Node::Element(e) => {
                    skip += usize::from(SKIP.contains(&e.name()));
                    inside += usize::from(is_main(e));
                    if BLOCKS.contains(&e.name()) {
                        at.push(blocks.len());
                        blocks.push(String::new());
                    } else if e.name() == "br" && skip == 0 {
                        if let Some(&b) = at.last() {
                            blocks[b].push('\n');
                        }
                    } else if e.name() == "a" && skip == 0 && anchors.len() < MAX_ANCHORS {
                        if let Some(href) = e.attr("href") {
                            open_a = Some(anchors.len());
                            let onclick = e.attr("onclick").unwrap_or_default().to_string();
                            anchors.push(Anchor { href: href.trim().to_string(), onclick, text: String::new(), block: at.last().copied(), inside: inside > 0 });
                        }
                    }
                }
                Node::Text(t) if skip == 0 => {
                    if let Some(&b) = at.last() {
                        blocks[b].push_str(t);
                    }
                    if let Some(a) = open_a {
                        anchors[a].text.push_str(t);
                    }
                }
                _ => {}
            },
            Edge::Close(n) => {
                if let Node::Element(e) = n.value() {
                    skip -= usize::from(SKIP.contains(&e.name()));
                    inside -= usize::from(is_main(e));
                    if BLOCKS.contains(&e.name()) {
                        at.pop();
                    } else if e.name() == "a" {
                        open_a = None;
                    }
                }
            }
        }
    }
    (blocks, anchors)
}

/// 살펴볼 링크 수·스크립트 첨부 수 상한(첨부 하나마다 페이지에서 함수를 찾는다)
const MAX_ANCHORS: usize = 2000;
const MAX_SCRIPT_FILES: usize = 10;

/// 첨부를 스크립트로만 거는 게시판(국내 기관에 흔하다): `fileDown('a','1')` 과 페이지 안 `function fileDown(id,sn){ … "/x?id="+id+"&sn="+sn … }`
/// 를 맞춰 내려받기 주소를 만든다. 이 사이트 안 주소(`/` 로 시작)만. 스크립트를 돌리지 않는다 — 이 꼴이 아니면 None.
fn script_file(html: &str, call: &str) -> Option<String> {
    let re = |p: &str| regex::Regex::new(p).unwrap();
    let c = re(r"([A-Za-z_]\w*)\(([^()]*)\)").captures(call)?;
    let args: Vec<&str> = c[2].split(',').map(|a| a.trim().trim_matches(['\'', '"'])).collect();
    let def = re(&format!(r"function\s+{}\s*\(([^)]*)\)\s*\{{", &c[1])).captures(html)?;
    let names: Vec<&str> = def[1].split(',').map(str::trim).collect();
    let body: String = html[def.get(0)?.end()..].chars().take(2000).collect();
    let built = re(r#"["'](/[^/"'][^"'?]*\?[^"']*)["']((?:\s*\+\s*(?:\w+|["'][^"']*["']))+)"#).captures(&body)?;
    let mut url = built[1].to_string();
    for part in built[2].split('+').map(str::trim).filter(|p| !p.is_empty()) {
        match part.strip_prefix(['"', '\'']) {
            Some(lit) => url.push_str(lit.trim_end_matches(['"', '\''])),
            None => url.push_str(&urlencode(args.get(names.iter().position(|n| *n == part)?)?)),
        }
    }
    Some(url)
}

/// 링크를 몇 개까지 돌려줄지
const MAX_LINKS: usize = 15;

/// 본문 속 링크: article·main 이 있으면 그 안에서만. 원문은 대개 다른 사이트나 첨부 문서라 그것을 앞에 둔다.
/// 이름만 짧게 늘어선 메뉴 링크는 맨 뒤로 — 문장 속 링크·첨부·글 제목이 먼저다(메뉴를 태그로 가리지 않은 사이트가 많다).
fn page_links(base: &reqwest::Url, blocks: &[String], anchors: &[Anchor], html: &str) -> Vec<PageLink> {
    let letters = |s: &str| s.chars().filter(|c| !c.is_whitespace()).count();
    let sizes: Vec<usize> = blocks.iter().map(|b| letters(b)).collect();
    let any_inside = anchors.iter().any(|a| a.inside);
    let (mut seen, mut scripts) = (std::collections::HashSet::new(), 0);
    let host = |u: &reqwest::Url| u.host_str().unwrap_or_default().trim_start_matches("www.").to_string();
    let home = host(base);
    let mut out: Vec<(u8, PageLink)> = Vec::new();
    for a in anchors.iter().filter(|a| a.inside || !any_inside) {
        let text = a.text.split_whitespace().collect::<Vec<_>>().join(" ");
        let named = Kind::of(&text).is_some();
        let mut script = None;
        if named && scripts < MAX_SCRIPT_FILES && (!a.onclick.is_empty() || a.href.starts_with("javascript:")) {
            scripts += 1;
            script = script_file(html, if a.onclick.is_empty() { &a.href } else { &a.onclick });
        }
        let Ok(mut u) = base.join(script.as_deref().unwrap_or(&a.href)) else { continue };
        u.set_fragment(None);
        let away = host(&u) != home;
        if text.chars().count() < 2
            || !matches!(u.scheme(), "http" | "https")
            || u.as_str().len() > 300
            || u.path() == "/" && !away
            || u == *base
            || away && !home.is_empty() && u.query().is_some_and(|q| q.contains(&home)) // 이 페이지 주소를 실어 나르는 공유 단추
            || !seen.insert(u.to_string())
        {
            continue;
        }
        let file = Kind::of(u.path()).is_some() || named;
        // 링크를 감싼 덩이에 링크 말고도 글이 있으면 문장 속이다
        let prose = a.block.is_some_and(|b| sizes[b] > text.chars().count() * 3 / 2 + 10);
        let menu = !file && !prose && text.chars().count() < 12;
        let rank = if menu { 2 } else { u8::from(!(away || file)) };
        out.push((rank, PageLink { text: text.chars().take(80).collect(), url: u.to_string() }));
    }
    out.sort_by_key(|(rank, _)| *rank); // 같은 순위끼리는 페이지에 나온 차례 그대로
    out.into_iter().take(MAX_LINKS).map(|(_, l)| l).collect()
}

/// 대표 이미지 주소: og:image·twitter:image 먼저, 그다음 본문 img. 아이콘·로고·SVG·작은 그림은 뺀다.
fn page_images(base: &reqwest::Url, doc: &scraper::Html) -> Vec<String> {
    let meta = scraper::Selector::parse(
        r#"meta[property="og:image"], meta[property="og:image:url"], meta[name="twitter:image"]"#,
    )
    .unwrap();
    let img = scraper::Selector::parse("img").unwrap();
    let small = |e: &scraper::ElementRef| {
        ["width", "height"]
            .iter()
            .any(|k| e.value().attr(k).and_then(|v| v.trim_end_matches("px").parse::<u32>().ok()).is_some_and(|v| v < 120))
    };
    let metas = doc.select(&meta).filter_map(|m| m.value().attr("content"));
    let imgs = doc
        .select(&img)
        .filter(|e| !small(e))
        .filter_map(|e| e.value().attr("src").or_else(|| e.value().attr("data-src")));
    let mut out: Vec<String> = Vec::new();
    for raw in metas.chain(imgs) {
        let Ok(u) = base.join(raw.trim()) else { continue };
        let path = u.path().to_ascii_lowercase();
        if !matches!(u.scheme(), "http" | "https")
            || path.ends_with(".svg")
            || ["logo", "icon", "avatar", "sprite", "pixel", "badge", "emoji"].iter().any(|w| path.contains(w))
        {
            continue;
        }
        let s = u.to_string();
        if !out.contains(&s) {
            out.push(s);
        }
        if out.len() == MAX_IMAGES {
            break;
        }
    }
    out
}

/// 이미지 한 장을 data URL 로 받는다 — 모델이 페이지 대표 이미지를 직접 볼 때.
/// 주소는 모델이 고르므로 SSRF 가드를 거치고, 래스터 이미지만·4MB 까지만 받는다.
pub async fn image(url: &str) -> Result<String, AppError> {
    use base64::Engine;
    const MAX_BYTES: usize = 4 * 1024 * 1024;
    validate_public_url(url)?;
    let res = client().get(url).header("User-Agent", SCRAPE_UA).send().await?;
    if !res.status().is_success() {
        return Err(AppError::msg(format!("이미지를 못 받았어({}).", res.status().as_u16())));
    }
    let mime = res
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .split(';')
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    if !matches!(mime.as_str(), "image/png" | "image/jpeg" | "image/webp" | "image/gif") {
        return Err(AppError::msg("사진 이미지(png·jpeg·webp·gif)가 아니야."));
    }
    // 길이 머리는 거짓일 수 있다 — 받는 동안 세다가 넘으면 바로 끊는다.
    let mut res = res;
    let mut bytes = Vec::new();
    while let Some(chunk) = res.chunk().await? {
        bytes.extend_from_slice(&chunk);
        if bytes.len() > MAX_BYTES {
            return Err(AppError::msg("이미지가 너무 커."));
        }
    }
    Ok(format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(&bytes)))
}

/// github.com URL 이면 API 로 가져온다. github 가 아니거나 실패하면 None →
/// 일반 스크랩 경로로 넘어간다. (api.github.com 은 공개라 SSRF 무관)
async fn github(url: &str) -> Option<ScrapResult> {
    let stripped = url
        .trim_start_matches("https://")
        .trim_start_matches("http://")
        .trim_end_matches('/');
    if !stripped.starts_with("github.com/") {
        return None;
    }
    let path = stripped.trim_start_matches("github.com/");
    let parts: Vec<&str> = path.splitn(3, '/').collect();
    if parts.is_empty() || parts[0].is_empty() {
        return None;
    }

    if parts.len() == 1 {
        github_user(url, parts[0]).await
    } else {
        github_repo(url, parts[0], parts[1]).await
    }
}

async fn github_user(url: &str, username: &str) -> Option<ScrapResult> {
    let api = format!(
        "https://api.github.com/users/{}/repos?sort=updated&per_page=30",
        urlencode(username)
    );
    let json: serde_json::Value = client()
        .get(&api)
        .header("User-Agent", "NekoDesk/1.0")
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .ok()?
        .json()
        .await
        .ok()?;
    let repos = json.as_array()?;

    let mut lines = vec![format!("GitHub user: {}", username), String::new()];
    for repo in repos.iter().take(20) {
        if repo["fork"].as_bool().unwrap_or(false) {
            continue;
        }
        let name = repo["name"].as_str().unwrap_or("");
        let desc = repo["description"].as_str().unwrap_or("").trim();
        let stars = repo["stargazers_count"].as_u64().unwrap_or(0);
        let lang = repo["language"].as_str().unwrap_or("");
        let desc_part = if desc.is_empty() { String::new() } else { format!(" — {desc}") };
        let meta = if !lang.is_empty() || stars > 0 {
            format!(" [{}{}]", lang, if stars > 0 { format!(", ★{stars}") } else { String::new() })
        } else {
            String::new()
        };
        lines.push(format!("• {name}{desc_part}{meta}"));
    }

    Some(ScrapResult {
        url: url.to_string(),
        title: format!("{username}'s GitHub repositories"),
        content: lines.join("\n"),
        images: Vec::new(),
        links: Vec::new(),
    })
}

async fn github_repo(url: &str, username: &str, repo_name: &str) -> Option<ScrapResult> {
    let api = format!("https://api.github.com/repos/{username}/{repo_name}");
    let repo: serde_json::Value = client()
        .get(&api)
        .header("User-Agent", "NekoDesk/1.0")
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .ok()?
        .json()
        .await
        .ok()?;

    let desc = repo["description"].as_str().unwrap_or("").trim().to_string();
    let stars = repo["stargazers_count"].as_u64().unwrap_or(0);
    let forks = repo["forks_count"].as_u64().unwrap_or(0);
    let lang = repo["language"].as_str().unwrap_or("");
    let topics: Vec<String> = repo["topics"]
        .as_array()
        .map(|a| a.iter().filter_map(|v| v.as_str().map(String::from)).collect())
        .unwrap_or_default();

    let mut lines = vec![
        format!("{username}/{repo_name}"),
        if desc.is_empty() { String::new() } else { desc },
        format!("Language: {lang}  ★{stars}  Forks: {forks}"),
    ];
    if !topics.is_empty() {
        lines.push(format!("Topics: {}", topics.join(", ")));
    }
    lines.push(String::new());

    // README (실패해도 무시)
    let readme_api = format!("https://api.github.com/repos/{username}/{repo_name}/readme");
    if let Ok(resp) = client()
        .get(&readme_api)
        .header("User-Agent", "NekoDesk/1.0")
        .header("Accept", "application/vnd.github.raw+json")
        .send()
        .await
    {
        if let Ok(text) = resp.text().await {
            lines.push("README:".to_string());
            lines.push(text.chars().take(3000).collect());
        }
    }

    Some(ScrapResult {
        url: url.to_string(),
        title: format!("{username}/{repo_name}"),
        content: lines.join("\n"),
        images: Vec::new(),
        links: Vec::new(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn page(url: &str, html: &str) -> ScrapResult {
        extract_readable(url, &reqwest::Url::parse(url).unwrap(), html)
    }

    #[test]
    fn board_text_in_a_div_is_read_and_menus_and_scripts_are_not() {
        let r = page(
            "https://board.example/view",
            "<nav><ul><li>Menu item that is long enough</li></ul></nav><div class=view>First line of the notice<br>Second line of the notice<script>var hidden_script_text = 1;</script></div><footer><p>Footer address of the office</p></footer>",
        );
        assert_eq!(r.content, "First line of the notice\nSecond line of the notice");
    }

    #[test]
    fn links_come_from_the_article_with_other_sites_and_files_first() {
        let r = page(
            "https://www.news.example/a/1?x=1",
            r##"<a href="/menu">Outside menu</a><article><p>Story text long enough to keep.
              <a href="/a/2">Related story</a> <a href="https://agency.example/notice/9#top">Original notice</a>
              <a href="https://agency.example/notice/9">Same again</a> <a href="/files/report.pdf">Report</a>
              <a href="https://share.example/?u=https://www.news.example/a/1">Share it</a>
              <a href="#c">Comments</a> <a href="javascript:void(0)">Script</a> <a href="mailto:a@b.example">Mail</a></p></article>"##,
        );
        let got: Vec<_> = r.links.iter().map(|l| l.url.as_str()).collect();
        assert_eq!(got, ["https://agency.example/notice/9", "https://www.news.example/files/report.pdf", "https://www.news.example/a/2"]);
        assert_eq!(r.links[0].text, "Original notice");
    }

    #[test]
    fn menu_links_do_not_push_out_the_posts() {
        let menu: String = (0..20).map(|i| format!("<li><a href=/m/{i}>Menu {i}</a></li>")).collect();
        let r = page("https://board.example/list", &format!("<ul>{menu}</ul><table><tr><td><a href=/view/7>Security update advisory for a product</a></td></tr></table>"));
        assert_eq!(r.links.len(), MAX_LINKS);
        assert_eq!(r.links[0].url, "https://board.example/view/7");
    }

    #[test]
    fn attachments_behind_a_script_get_their_address() {
        let html = r#"<script>function fileDown(id,sn,b){ if(b=='x'){ var url = "/cmm/FileDown.do?id="+id+"&sn="+sn; go(url); } }</script>
            <p><a href="javascript:void(0)" onclick="fileDown('aB1/','2','B1')"><span>권고문.pdf</span></a>
            <a href="javascript:void(0)" onclick="other('1')">보고서.hwp</a> <a href="javascript:void(0)" onclick="fileDown('1','1','1')">미리보기</a></p>"#;
        let r = page("https://agency.example/view", html);
        assert_eq!(r.links, [PageLink { text: "권고문.pdf".into(), url: "https://agency.example/cmm/FileDown.do?id=aB1%2F&sn=2".into() }]);
    }

    #[test]
    fn a_hostile_page_does_not_blow_up_the_work() {
        assert!(too_deep(&"<div>".repeat(5000)));
        assert!(!too_deep(&"<div><p>a<li>b</div><br><script>for(;i<n;){}</script><!-- <div> -->".repeat(5000)));
        // 수많은 링크·스크립트 첨부, 허용하는 만큼 깊은 겹침. 태그마다 위아래를 다시 훑으면 분 단위가 된다
        let deep = format!("{}<p>Deep text long enough to keep</p>", "<div>".repeat(1400));
        let many: String = (0..5000).map(|i| format!("<a href='/view/{i}' onclick=\"f('{i}')\">report {i}.pdf</a> ")).collect();
        let t = std::time::Instant::now();
        assert!(page("https://a.example/", &deep).content.contains("Deep text"));
        assert_eq!(page("https://a.example/", &format!("<div>{many}</div>")).links.len(), MAX_LINKS);
        assert!(t.elapsed().as_secs() < 20, "{:?}", t.elapsed());
    }

    #[test]
    fn documents_are_told_apart_from_pages() {
        let kind = |b: &[u8], m: &str, d: &str, p: &str| doc_kind(b, m, d, p).map(Kind::ext);
        assert_eq!(kind(b"%PDF-1.7", "application/octet-stream", "", "/fileDown.do"), Some("pdf"));
        assert_eq!(kind(b"PK", "application/octet-stream", "attachment; filename=\"a.hwpx\"; size=3", "/down"), Some("hwpx"));
        assert_eq!(kind(b"PK", Kind::Docx.mime(), "", "/down"), Some("docx"));
        assert_eq!(kind(b"<html>", "text/html; charset=utf-8", "", "/viewer/report.pdf"), None);
        assert_eq!(kind(b"{}", "application/json", "", "/api"), None);
    }

    #[test]
    fn old_korean_pages_are_decoded() {
        let (raw, _, _) = encoding_rs::EUC_KR.encode("<meta charset=\"euc-kr\"><p>보안 권고문</p>");
        assert!(decode(&raw, "text/html").contains("보안 권고문"));
        assert!(decode(&raw, "text/html; charset=euc-kr").contains("보안 권고문"));
        assert!(decode("보안 권고문".as_bytes(), "text/html").contains("보안 권고문"));
    }

    #[test]
    fn bot_wall_is_detected_only_on_blocked_status() {
        let wall = "<html><head><title>Just a moment...</title></head><body><div id=cf-chl-widget></div></body></html>";
        assert!(is_bot_wall(403, wall));
        assert!(!is_bot_wall(200, wall), "정상 응답의 글에 같은 말이 있어도 막지 않는다");
        assert!(!is_bot_wall(404, wall));
        assert!(!is_bot_wall(403, "<html><body>Forbidden</body></html>"));
    }

    #[test]
    fn article_text_is_not_doubled_and_images_are_picked() {
        let html = r#"<html><head><title>T</title>
            <meta property="og:image" content="/hero.jpg"></head><body>
            <article>Article intro text that sits outside paragraphs.
              <p>First paragraph with enough words.</p><p>Second paragraph with enough words.</p></article>
            <img src="/site-logo.png"><img src="https://cdn.example/a.svg"><img src="/tiny.jpg" width="16">
            <img src="photo.webp"><img data-src="/lazy.jpg"><img src="/more.jpg">
            </body></html>"#;
        let r = page("https://example.com/post/1", html);
        assert_eq!(r.content.matches("First paragraph").count(), 1, "{}", r.content);
        assert!(r.content.contains("Article intro text"), "{}", r.content);
        assert_eq!(
            r.images,
            ["https://example.com/hero.jpg", "https://example.com/post/photo.webp", "https://example.com/lazy.jpg"]
        );
    }
}
