//! Word(docx)·PowerPoint(pptx)·한글(HWPX)의 본문 XML 을 마크다운 글·표로 바꾼다.
//!
//! 세 형식 다 "문단(p) 안의 글(t), 표(tbl) > 줄(tr) > 칸(tc)" 꼴이라 이름공간을 뺀 이름(local name)으로 같은 걸음 하나를 쓴다.
//! - docx: `w:p` `w:t` `w:tbl/w:tr/w:tc`, 글 조각은 `w:r` 안. 지운 글(`w:delText`)은 `t` 가 아니라 저절로 빠지고, 넣은 글(`w:ins`)은 남는다.
//! - pptx: `a:p` `a:t` `a:tbl/a:tr/a:tc`.
//! - HWPX(OWPML): `hp:p` `hp:t` `hp:tbl/hp:tr/hp:tc`. 표가 문단 안에 들어 있고, 각주처럼 문단 안에 문단이 들어간다.

use quick_xml::events::{BytesStart, Event};
use quick_xml::Reader;
use std::collections::HashMap;
use std::io::{Read, Seek};

/// 문단 하나를 읽는 동안의 상태
#[derive(Default)]
struct Para {
    buf: String,
    /// 이 문단이 열릴 때 열려 있던 표 수 — 표 칸 안의 문단인지 가른다
    tables_at_start: usize,
    /// 제목 단계(1부터). docx 스타일·개요 수준, pptx 제목 자리
    level: Option<u8>,
    list: bool,
}

#[derive(Default)]
struct Table {
    rows: Vec<Vec<String>>,
    row: Option<Vec<String>>,
    cell: Option<String>,
}

/// 걸음 설정
#[derive(Default)]
pub struct Opts<'a> {
    /// docx 스타일 id → 제목 단계(styles.xml)
    pub heading_styles: Option<&'a HashMap<String, u8>>,
    /// pptx: 이 자리(placeholder type)의 도형만 읽는다(노트 = "body")
    pub only_placeholder: Option<&'a str>,
}

/// XML 하나를 마크다운으로. 줄 묶음을 돌려준다(빈 줄로 이어 붙인다)
pub fn walk(xml: &str, o: &Opts) -> Vec<String> {
    let mut r = Reader::from_str(xml);
    let mut out: Vec<String> = Vec::new();
    let mut paras: Vec<Para> = Vec::new();
    let mut tables: Vec<Table> = Vec::new();
    let mut in_t = 0u32; // 글(t) 안
    let mut in_run = 0u32; // 글 조각(r·run) 안 — 탭은 여기서만 글이다(docx 의 탭 정지 w:tab 은 문단 설정이다)
    // pptx 도형: 제목 자리인가, 읽을 자리인가
    let mut sp_depth = 0u32;
    let mut sp_title = false;
    let mut sp_skip = false;

    loop {
        let ev = match r.read_event() {
            Ok(Event::Eof) | Err(_) => break,
            Ok(ev) => ev,
        };
        match ev {
            Event::Start(e) => {
                let name = e.local_name();
                match name.as_ref() {
                    "p" => paras.push(Para { tables_at_start: tables.len(), ..Default::default() }),
                    "t" => in_t += 1,
                    "r" | "run" => in_run += 1,
                    "tbl" => {
                        // HWPX 처럼 문단 안에 표가 오면 그 문단의 앞 글을 먼저 내보낸다(순서를 지킨다)
                        if tables.is_empty() {
                            if let Some(p) = paras.last_mut() {
                                if !p.buf.trim().is_empty() {
                                    out.push(line_of(p));
                                    p.buf.clear();
                                }
                            }
                        }
                        tables.push(Table::default());
                    }
                    "tr" => {
                        if let Some(t) = tables.last_mut() {
                            t.row = Some(Vec::new());
                        }
                    }
                    "tc" => {
                        if let Some(t) = tables.last_mut() {
                            t.cell = Some(String::new());
                        }
                    }
                    "sp" => {
                        sp_depth += 1;
                        if sp_depth == 1 {
                            sp_title = false;
                            sp_skip = o.only_placeholder.is_some();
                        }
                    }
                    _ => on_empty(&e, &mut paras, o, in_run > 0, &mut sp_title, &mut sp_skip),
                }
            }
            Event::Empty(e) => on_empty(&e, &mut paras, o, in_run > 0, &mut sp_title, &mut sp_skip),
            Event::Text(e) if in_t > 0 && !sp_skip => {
                if let Some(p) = paras.last_mut() {
                    p.buf.push_str(&e.xml10_content());
                }
            }
            Event::CData(e) if in_t > 0 && !sp_skip => {
                if let Some(p) = paras.last_mut() {
                    p.buf.push_str(&e.xml10_content());
                }
            }
            Event::GeneralRef(e) if in_t > 0 && !sp_skip => {
                if let Some(p) = paras.last_mut() {
                    if let Ok(Some(c)) = e.resolve_char_ref() {
                        p.buf.push(c);
                    } else if let Some(s) = quick_xml::escape::resolve_predefined_entity(&e) {
                        p.buf.push_str(s);
                    }
                }
            }
            Event::End(e) => match e.local_name().as_ref() {
                "t" => in_t = in_t.saturating_sub(1),
                "r" | "run" => in_run = in_run.saturating_sub(1),
                "p" => {
                    let Some(mut p) = paras.pop() else { continue };
                    if sp_skip {
                        continue;
                    }
                    if sp_title && p.level.is_none() {
                        p.level = Some(3);
                    }
                    let text = p.buf.trim().to_string();
                    let in_cell = !tables.is_empty() && p.tables_at_start == tables.len() && tables.last().is_some_and(|t| t.cell.is_some());
                    if in_cell {
                        if let Some(c) = tables.last_mut().and_then(|t| t.cell.as_mut()) {
                            if !text.is_empty() {
                                if !c.is_empty() {
                                    c.push(' ');
                                }
                                c.push_str(&text);
                            }
                        }
                    } else if let Some(parent) = paras.last_mut().filter(|q| q.tables_at_start == tables.len()) {
                        // 문단 안의 문단(HWPX 각주 등): 부모 문단에 괄호로 붙인다
                        if !text.is_empty() {
                            parent.buf.push_str(&format!(" ({text})"));
                        }
                    } else if !text.is_empty() {
                        out.push(line_of(&Para { buf: text, ..p }));
                    }
                }
                "tc" => {
                    if let Some(t) = tables.last_mut() {
                        let c = t.cell.take().unwrap_or_default();
                        t.row.get_or_insert_with(Vec::new).push(c);
                    }
                }
                "tr" => {
                    if let Some(t) = tables.last_mut() {
                        if let Some(row) = t.row.take() {
                            t.rows.push(row);
                        }
                    }
                }
                "tbl" => {
                    let Some(t) = tables.pop() else { continue };
                    if sp_skip {
                        continue;
                    }
                    match tables.last_mut().and_then(|p| p.cell.as_mut()) {
                        // 표 안의 표: 칸 글로 편다
                        Some(c) => {
                            let flat = t.rows.iter().map(|r| r.join(" | ")).collect::<Vec<_>>().join("; ");
                            if !flat.is_empty() {
                                if !c.is_empty() {
                                    c.push(' ');
                                }
                                c.push_str(&flat);
                            }
                        }
                        None => {
                            let md = super::md::table(&t.rows);
                            if !md.is_empty() {
                                out.push(md);
                            }
                        }
                    }
                }
                "sp" => {
                    sp_depth = sp_depth.saturating_sub(1);
                    if sp_depth == 0 {
                        sp_title = false;
                        sp_skip = false;
                    }
                }
                _ => {}
            },
            _ => {}
        }
    }
    out
}

/// 빈 요소(줄바꿈·탭·그림·스타일·자리 표시)
fn on_empty(e: &BytesStart, paras: &mut [Para], o: &Opts, in_run: bool, sp_title: &mut bool, sp_skip: &mut bool) {
    let p = paras.last_mut();
    match e.local_name().as_ref() {
        "br" | "cr" | "lineBreak" => {
            if let Some(p) = p {
                p.buf.push('\n');
            }
        }
        "tab" if in_run => {
            if let Some(p) = p {
                p.buf.push('\t');
            }
        }
        // 그림: 대체 글이 있으면 그것
        "docPr" | "cNvPr" => {
            if let Some(p) = p {
                if e.local_name().as_ref() == "cNvPr" {
                    return; // pptx 도형 이름 — 그림 표시는 pic 으로만
                }
                let alt = attr(e, "descr").or_else(|| attr(e, "title")).unwrap_or_default();
                p.buf.push_str(&if alt.trim().is_empty() { " [그림] ".to_string() } else { format!(" [그림: {}] ", alt.trim()) });
            }
        }
        "pStyle" => {
            if let (Some(p), Some(map), Some(v)) = (p, o.heading_styles, attr(e, "val")) {
                if let Some(l) = map.get(&v) {
                    p.level = Some(*l);
                }
            }
        }
        "outlineLvl" => {
            if let (Some(p), Some(v)) = (p, attr(e, "val").and_then(|v| v.parse::<u8>().ok())) {
                if v < 9 {
                    p.level = Some(v + 1);
                }
            }
        }
        "numPr" => {
            if let Some(p) = p {
                p.list = true;
            }
        }
        // pptx 자리 표시: 제목이면 제목으로, 고른 자리만 읽을 땐 그 자리만
        "ph" => {
            let ty = attr(e, "type").unwrap_or_default();
            if ty == "title" || ty == "ctrTitle" {
                *sp_title = true;
            }
            if let Some(want) = o.only_placeholder {
                *sp_skip = ty != want;
            }
        }
        _ => {}
    }
}

fn line_of(p: &Para) -> String {
    let text = p.buf.trim();
    match (p.level, p.list) {
        (Some(l), _) => format!("{} {}", "#".repeat(usize::from(l.clamp(1, 6))), text.replace('\n', " ")),
        (None, true) => format!("- {text}"),
        _ => text.to_string(),
    }
}

/// 속성 값(이름공간을 뺀 이름으로 찾는다). `r:id` 처럼 이름공간이 붙은 것도 맞으면 쓴다
pub fn attr(e: &BytesStart, local: &str) -> Option<String> {
    e.attributes().flatten().find(|a| a.key.local_name().as_ref() == local).and_then(|a| value(&a))
}

fn value(a: &quick_xml::events::attributes::Attribute) -> Option<String> {
    a.normalized_value(quick_xml::XmlVersion::Implicit1_0).ok().map(|v| v.into_owned())
}

/// 이름이 정확히 `key`(이름공간 포함)인 속성
pub fn attr_exact(e: &BytesStart, key: &str) -> Option<String> {
    e.attributes().flatten().find(|a| a.key.as_ref() == key).and_then(|a| value(&a))
}

// ── 묶음(zip) 읽기 ──

pub type Zip<R> = zip::ZipArchive<R>;

/// 슬라이드·구역 수 상한
const MAX_PARTS: usize = 2000;

/// 묶음 안 파일 하나를 글로. 없으면 None. 한 파일 50MB 넘으면 안 읽는다(압축 폭탄)
pub fn entry<R: Read + Seek>(z: &mut Zip<R>, name: &str) -> Option<String> {
    let f = z.by_name(name).ok()?;
    if f.size() > 50 << 20 {
        return None;
    }
    let mut s = String::new();
    f.take(50 << 20).read_to_string(&mut s).ok()?;
    Some(s)
}

/// 관계 파일(.rels): Id → (Type 꼬리, 대상 경로)
pub fn rels(xml: &str) -> HashMap<String, (String, String)> {
    let mut r = Reader::from_str(xml);
    let mut map = HashMap::new();
    loop {
        match r.read_event() {
            Ok(Event::Start(e)) | Ok(Event::Empty(e)) if e.local_name().as_ref() == "Relationship" => {
                if let (Some(id), Some(target)) = (attr(&e, "Id"), attr(&e, "Target")) {
                    let ty = attr(&e, "Type").unwrap_or_default();
                    let tail = ty.rsplit('/').next().unwrap_or_default().to_string();
                    map.insert(id, (tail, target));
                }
            }
            Ok(Event::Eof) | Err(_) => break,
            _ => {}
        }
    }
    map
}

/// `base` 폴더 기준 상대 경로를 묶음 안 경로로("../notesSlides/a.xml" + "ppt/slides" → "ppt/notesSlides/a.xml")
pub fn join(base: &str, target: &str) -> String {
    if let Some(abs) = target.strip_prefix('/') {
        return abs.to_string();
    }
    let mut parts: Vec<&str> = base.split('/').filter(|s| !s.is_empty()).collect();
    for seg in target.split('/') {
        match seg {
            ".." => {
                parts.pop();
            }
            "." | "" => {}
            s => parts.push(s),
        }
    }
    parts.join("/")
}

// ── docx ──

pub fn docx<R: Read + Seek>(z: &mut Zip<R>) -> Option<String> {
    let body = entry(z, "word/document.xml")?;
    let styles = entry(z, "word/styles.xml").map(|s| heading_styles(&s)).unwrap_or_default();
    let o = Opts { heading_styles: Some(&styles), ..Default::default() };
    let mut blocks = walk(&body, &o);
    for (file, title) in [("word/footnotes.xml", "각주"), ("word/endnotes.xml", "미주"), ("word/comments.xml", "메모")] {
        if let Some(x) = entry(z, file) {
            let lines = walk(&x, &Opts::default());
            if !lines.is_empty() {
                blocks.push(format!("{title}:\n{}", lines.join("\n")));
            }
        }
    }
    Some(blocks.join("\n\n"))
}

/// styles.xml: 스타일 id → 제목 단계. 이름이 "heading N"·"title" 이거나 개요 수준이 있는 것
fn heading_styles(xml: &str) -> HashMap<String, u8> {
    let mut r = Reader::from_str(xml);
    let mut map = HashMap::new();
    let mut cur: Option<String> = None;
    loop {
        match r.read_event() {
            Ok(Event::Start(e)) if e.local_name().as_ref() == "style" => cur = attr(&e, "styleId"),
            Ok(Event::Empty(e)) | Ok(Event::Start(e)) => {
                let Some(id) = cur.clone() else { continue };
                match e.local_name().as_ref() {
                    "name" => {
                        let n = attr(&e, "val").unwrap_or_default().to_lowercase();
                        if n == "title" {
                            map.insert(id, 1);
                        } else if let Some(d) = n.strip_prefix("heading ").and_then(|d| d.trim().parse::<u8>().ok()) {
                            map.insert(id, d.clamp(1, 6));
                        }
                    }
                    "outlineLvl" => {
                        if let Some(v) = attr(&e, "val").and_then(|v| v.parse::<u8>().ok()).filter(|v| *v < 9) {
                            map.entry(id).or_insert(v + 1);
                        }
                    }
                    _ => {}
                }
            }
            Ok(Event::End(e)) if e.local_name().as_ref() == "style" => cur = None,
            Ok(Event::Eof) | Err(_) => break,
            _ => {}
        }
    }
    map
}

// ── pptx ──

/// (글, 슬라이드 수)
pub fn pptx<R: Read + Seek>(z: &mut Zip<R>) -> Option<(String, u32)> {
    let pres = entry(z, "ppt/presentation.xml")?;
    let prels = rels(&entry(z, "ppt/_rels/presentation.xml.rels").unwrap_or_default());
    // 보이는 순서: presentation.xml 의 sldId 순서(파일 이름 번호는 순서가 아니다)
    let mut order: Vec<String> = Vec::new();
    let mut r = Reader::from_str(&pres);
    loop {
        match r.read_event() {
            Ok(Event::Empty(e)) | Ok(Event::Start(e)) if e.local_name().as_ref() == "sldId" => {
                if let Some(id) = attr_exact(&e, "r:id").or_else(|| rel_id(&e)) {
                    if let Some((_, t)) = prels.get(&id) {
                        order.push(join("ppt", t));
                    }
                }
            }
            Ok(Event::Eof) | Err(_) => break,
            _ => {}
        }
    }
    // 같은 슬라이드를 두 번 가리키거나 수가 지나치면 거른다. 글이 상한을 넘으면 거기서 멈춘다
    let mut seen = std::collections::HashSet::new();
    order.retain(|p| seen.insert(p.clone()));
    order.truncate(MAX_PARTS);
    let mut blocks = Vec::new();
    let mut size = 0usize;
    for (i, path) in order.iter().enumerate() {
        if size > super::MAX_TEXT_CHARS {
            break;
        }
        let Some(xml) = entry(z, path) else { continue };
        let dir = path.rsplit_once('/').map(|(d, _)| d).unwrap_or("ppt/slides");
        let file = path.rsplit('/').next().unwrap_or_default();
        let srels = rels(&entry(z, &format!("{dir}/_rels/{file}.rels")).unwrap_or_default());
        let body = walk(&xml, &Opts::default());
        let pics = xml.matches("<p:pic>").count();
        let mut s = format!("## 슬라이드 {}", i + 1);
        if !body.is_empty() {
            s.push('\n');
            s.push_str(&body.join("\n"));
        }
        if pics > 0 {
            s.push_str(&format!("\n(그림 {pics}개)"));
        }
        // 노트 먼저(슬라이드 글 바로 밑), 차트는 그 뒤에 이름 순서로
        let mut targets: Vec<&(String, String)> = srels.values().collect();
        targets.sort_by(|a, b| (a.0 != "notesSlide", &a.1).cmp(&(b.0 != "notesSlide", &b.1)));
        for (ty, target) in targets {
            let p = join(dir, target);
            if ty == "chart" {
                if let Some(c) = entry(z, &p).and_then(|x| super::chart::table(&x)) {
                    s.push_str("\n\n");
                    s.push_str(&c);
                }
            } else if ty == "notesSlide" {
                if let Some(x) = entry(z, &p) {
                    let notes = walk(&x, &Opts { only_placeholder: Some("body"), ..Default::default() });
                    if !notes.is_empty() {
                        s.push_str(&format!("\n노트: {}", notes.join(" ")));
                    }
                }
            }
        }
        size += s.len();
        blocks.push(s);
    }
    Some((blocks.join("\n\n"), order.len() as u32))
}

/// 이름공간 접두가 r 이 아닐 때: 이름이 id 인 속성 중 접두가 붙은 것
fn rel_id(e: &BytesStart) -> Option<String> {
    e.attributes()
        .flatten()
        .find(|a| a.key.local_name().as_ref() == "id" && a.key.prefix().is_some())
        .and_then(|a| value(&a))
}

// ── HWPX ──

/// (글, 구역 수). 본문은 Contents/section0.xml, section1.xml … 번호 순서다
pub fn hwpx<R: Read + Seek>(z: &mut Zip<R>) -> Option<(String, u32)> {
    let mut secs: Vec<(u32, String)> = z
        .file_names()
        .filter_map(|n| {
            let n = n.ok()?;
            let num = n.strip_prefix("Contents/section")?.strip_suffix(".xml")?.parse::<u32>().ok()?;
            Some((num, n.to_string()))
        })
        .collect();
    if secs.is_empty() {
        return None;
    }
    secs.sort();
    secs.truncate(MAX_PARTS);
    let mut blocks: Vec<String> = Vec::new();
    for (_, name) in &secs {
        if blocks.iter().map(String::len).sum::<usize>() > super::MAX_TEXT_CHARS {
            break;
        }
        if let Some(x) = entry(z, name) {
            blocks.extend(walk(&x, &Opts::default()));
        }
    }
    Some((blocks.join("\n\n"), secs.len() as u32))
}
