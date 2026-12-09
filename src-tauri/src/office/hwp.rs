//! 옛 한글(HWP 5.x) → 마크다운 글(docs/neko-office-docs.md §4). OLE 복합 파일(cfb)의 `FileHeader` 로 판·잠금을 보고,
//! `BodyText/SectionN` 을 풀어(raw deflate) 레코드를 읽는다 — 문단 글(PARA_TEXT), 표(TABLE + 칸마다 LIST_HEADER), 수식(EQEDIT 의 스크립트).
//! 구조는 한컴이 공개한 "한글 문서 파일 형식 5.0". HWPX 처럼 머리말·꼬리말·각주·미주는 뺀다.
//! 배포용·암호·DRM 문서는 본문이 암호화돼 못 읽는다(그렇다고 알린다).

use super::md;
use std::io::{Cursor, Read};

const BEGIN: u32 = 0x10;
const PARA_TEXT: u32 = BEGIN + 51;
const CTRL_HEADER: u32 = BEGIN + 55;
const LIST_HEADER: u32 = BEGIN + 56;
const TABLE: u32 = BEGIN + 61;
const EQEDIT: u32 = BEGIN + 72;

/// 컨트롤 id(문서의 MAKE_4CHID — 큰 바이트가 첫 글자)
const fn id(s: &[u8; 4]) -> u32 {
    (s[0] as u32) << 24 | (s[1] as u32) << 16 | (s[2] as u32) << 8 | s[3] as u32
}
const TBL: u32 = id(b"tbl ");
/// 머리말·꼬리말·각주·미주 — 안의 글은 뺀다
const SKIP: [u32; 4] = [id(b"head"), id(b"foot"), id(b"fn  "), id(b"en  ")];

/// 구역 하나를 풀었을 때 상한과 합 상한(압축 폭탄으로 메모리가 차지 않게 — zip 과 같은 값)
const ONE: u64 = 64 << 20;
const ALL: u64 = 256 << 20;
const BROKEN: &str = "한글(HWP) 파일을 읽지 못했어(깨졌거나 HWP 가 아니야).";

/// (글, 구역 수). 못 읽으면 사용자에게 보일 까닭
pub fn read(bytes: &[u8]) -> Result<(String, u32), String> {
    let mut cf = cfb::CompoundFile::open(Cursor::new(bytes)).map_err(|_| BROKEN.to_string())?;
    let mut head = Vec::new();
    cf.open_stream("/FileHeader").and_then(|mut s| s.read_to_end(&mut head)).map_err(|_| BROKEN.to_string())?;
    if head.len() < 40 || !head.starts_with(b"HWP Document File") {
        return Err(BROKEN.into());
    }
    let le = |at: usize| u32::from_le_bytes([head[at], head[at + 1], head[at + 2], head[at + 3]]);
    if le(32) >> 24 != 5 {
        return Err("HWP 3.0 같은 아주 옛 한글 파일은 못 읽어(한글에서 HWPX 로 저장하면 읽어).".into());
    }
    let props = le(36);
    // 속성: 0 압축, 1 암호, 2 배포용, 4 DRM
    if props & 0b100 != 0 {
        return Err("배포용 한글 문서라 못 읽었어(본문이 잠겨 있어).".into());
    }
    if props & 0b1_0010 != 0 {
        return Err("암호가 걸린 한글 파일이라 못 읽었어.".into());
    }
    let compressed = props & 1 != 0;
    let mut blocks = Vec::new();
    let (mut n, mut total) = (0u32, 0u64);
    while let Ok(mut s) = cf.open_stream(format!("/BodyText/Section{n}")) {
        let mut raw = Vec::new();
        s.read_to_end(&mut raw).map_err(|_| BROKEN.to_string())?;
        let mut body = Vec::new();
        let limit = ONE.min(ALL - total) + 1;
        let got = if compressed {
            flate2::read::DeflateDecoder::new(&raw[..]).take(limit).read_to_end(&mut body)
        } else {
            (&raw[..]).take(limit).read_to_end(&mut body)
        };
        got.map_err(|_| BROKEN.to_string())?;
        total += body.len() as u64;
        if body.len() as u64 > ONE || total > ALL {
            return Err("한글(HWP) 파일을 풀면 너무 커서 못 읽었어.".into());
        }
        blocks.extend(section(&body));
        n += 1;
        if blocks.iter().map(String::len).sum::<usize>() > super::MAX_TEXT_CHARS {
            break;
        }
    }
    if n == 0 {
        return Err(BROKEN.into());
    }
    Ok((blocks.join("\n\n"), n))
}

struct Rec<'a> {
    tag: u32,
    level: u32,
    data: &'a [u8],
}

/// 레코드 머리(32비트): 태그 10비트, 깊이 10비트, 크기 12비트(0xFFF 면 다음 32비트가 크기)
fn records(b: &[u8]) -> Vec<Rec<'_>> {
    let u32_at = |i: usize| b.get(i..i + 4).map(|x| u32::from_le_bytes([x[0], x[1], x[2], x[3]]));
    let mut out = Vec::new();
    let mut i = 0;
    while let Some(h) = u32_at(i) {
        i += 4;
        let mut size = (h >> 20) as usize;
        if size == 0xfff {
            let Some(s) = u32_at(i) else { break };
            size = s as usize;
            i += 4;
        }
        let Some(data) = b.get(i..i + size) else { break };
        out.push(Rec { tag: h & 0x3ff, level: (h >> 10) & 0x3ff, data });
        i += size;
    }
    out
}

/// 문단 글(UTF-16LE). 0–31 은 컨트롤: 글자 하나짜리(0·10 줄바꿈·13 문단 끝·24–31)와 여덟 칸짜리(그 밖 — 표·그림·필드 자리)
fn para_text(d: &[u8]) -> String {
    let u: Vec<u16> = d.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
    let mut keep = Vec::with_capacity(u.len());
    let mut i = 0;
    while i < u.len() {
        let c = u[i];
        i += match c {
            9 => {
                keep.push(u16::from(b'\t'));
                8
            }
            10 => {
                keep.push(u16::from(b'\n'));
                1
            }
            24 => {
                keep.push(u16::from(b'-'));
                1
            }
            30 | 31 => {
                keep.push(u16::from(b' '));
                1
            }
            0 | 13 | 25..=29 => 1,
            1..=31 => 8,
            _ => {
                keep.push(c);
                1
            }
        };
    }
    String::from_utf16_lossy(&keep)
}

/// 수식 레코드: 속성(4) + 글자 수(2) + 스크립트(UTF-16LE)
fn equation(d: &[u8]) -> Option<String> {
    let n = u16::from_le_bytes([*d.get(4)?, *d.get(5)?]) as usize;
    let s = d.get(6..6 + n * 2)?;
    let text = String::from_utf16_lossy(&s.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect::<Vec<_>>());
    let text = text.trim();
    (!text.is_empty()).then(|| format!("[수식: {text}]"))
}

struct Tbl {
    /// 표 컨트롤의 깊이. 칸·표 레코드는 한 단계 아래
    level: u32,
    /// 줄마다 칸 수(TABLE 레코드)
    rows: Vec<usize>,
    cols: usize,
    cells: Vec<String>,
}

impl Tbl {
    fn markdown(self) -> String {
        let mut it = self.cells.into_iter();
        let sizes: Vec<usize> = if self.rows.iter().sum::<usize>() == it.len() {
            self.rows
        } else {
            let w = self.cols.max(1);
            vec![w; it.len().div_ceil(w)]
        };
        let rows: Vec<Vec<String>> = sizes.iter().map(|&k| it.by_ref().take(k).collect()).collect();
        md::table(&rows)
    }
}

/// 구역 하나의 블록들(문단 글, 마크다운 표)
fn section(body: &[u8]) -> Vec<String> {
    let mut blocks: Vec<String> = Vec::new();
    let mut tables: Vec<Tbl> = Vec::new();
    let mut skip: Option<u32> = None;
    // 글 한 조각을 지금 자리(가장 안쪽 표의 마지막 칸, 아니면 새 블록)에 넣는다. inline 이면 마지막 블록 뒤에 잇는다(수식)
    fn put(blocks: &mut Vec<String>, tables: &mut [Tbl], s: String, inline: bool) {
        if let Some(cell) = tables.last_mut().and_then(|t| t.cells.last_mut()) {
            if !cell.is_empty() {
                cell.push(' ');
            }
            cell.push_str(&s);
        } else if let (true, Some(last)) = (inline, blocks.last_mut()) {
            last.push(' ');
            last.push_str(&s);
        } else {
            blocks.push(s);
        }
    }
    for r in records(body) {
        if let Some(l) = skip {
            if r.level > l {
                continue;
            }
            skip = None;
        }
        // 표 컨트롤보다 얕은 레코드가 오면 그 표는 끝났다. 표 안의 표는 바깥 칸에 글로 넣는다
        while tables.last().is_some_and(|t| r.level <= t.level) {
            let t = tables.pop().unwrap();
            let md = t.markdown();
            if md.is_empty() {
                continue;
            }
            if tables.last().is_some_and(|o| !o.cells.is_empty()) {
                put(&mut blocks, &mut tables, md.replace('\n', " "), false);
            } else {
                blocks.push(md);
            }
        }
        let inner = tables.last_mut().filter(|t| r.level == t.level + 1);
        match r.tag {
            CTRL_HEADER if r.data.len() >= 4 => {
                let ctrl = u32::from_le_bytes([r.data[0], r.data[1], r.data[2], r.data[3]]);
                if ctrl == TBL {
                    tables.push(Tbl { level: r.level, rows: Vec::new(), cols: 0, cells: Vec::new() });
                } else if SKIP.contains(&ctrl) {
                    skip = Some(r.level);
                }
            }
            // 줄 수(4)·칸 수(6) 뒤 간격·여백(18 까지), 그다음 줄마다 칸 수
            TABLE if inner.is_some() => {
                let t = inner.unwrap();
                let u16_at = |i: usize| r.data.get(i..i + 2).map(|x| u16::from_le_bytes([x[0], x[1]]) as usize);
                let n = u16_at(4).unwrap_or(0);
                t.cols = u16_at(6).unwrap_or(0);
                t.rows = (0..n).map_while(|k| u16_at(18 + k * 2)).collect();
            }
            // 칸 하나(표 레코드 뒤에 오는 것만 — 앞의 것은 캡션)
            LIST_HEADER if inner.as_ref().is_some_and(|t| !t.rows.is_empty() || t.cols > 0) => inner.unwrap().cells.push(String::new()),
            PARA_TEXT => {
                let s = para_text(r.data);
                let s = s.trim_end();
                if !s.trim().is_empty() {
                    put(&mut blocks, &mut tables, s.to_string(), false);
                }
            }
            EQEDIT => {
                if let Some(s) = equation(r.data) {
                    put(&mut blocks, &mut tables, s, true);
                }
            }
            _ => {}
        }
    }
    while let Some(t) = tables.pop() {
        let md = t.markdown();
        if !md.is_empty() {
            blocks.push(md);
        }
    }
    blocks
}
