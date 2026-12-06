//! 차트(DrawingML chart XML)에 남은 값(c:strCache·c:numCache)으로 제목·계열·값 표를 만든다. pptx·xlsx 같이 쓴다

use quick_xml::events::Event;
use quick_xml::Reader;

#[derive(Default)]
struct Series {
    name: String,
    cats: Vec<(usize, String)>,
    vals: Vec<(usize, String)>,
}

/// 차트 하나 → "차트: 제목" + 마크다운 표. 값이 하나도 없으면 None
pub fn table(xml: &str) -> Option<String> {
    let mut r = Reader::from_str(xml);
    let mut title = String::new();
    let mut series: Vec<Series> = Vec::new();
    // 지금 어디 안인가
    let (mut in_title, mut in_ser, mut in_tx, mut in_cat, mut in_val, mut in_v, mut in_t) = (0, false, false, false, false, false, false);
    let mut pt_idx: Option<usize> = None;
    loop {
        match r.read_event() {
            Ok(Event::Start(e)) => match e.local_name().as_ref() {
                "title" if !in_ser => in_title += 1,
                "ser" => {
                    in_ser = true;
                    series.push(Series::default());
                }
                "tx" if in_ser => in_tx = true,
                "cat" if in_ser => in_cat = true,
                "val" if in_ser => in_val = true,
                "pt" => pt_idx = super::ooxml::attr(&e, "idx").and_then(|v| v.parse().ok()),
                "v" => in_v = true,
                "t" => in_t = true,
                _ => {}
            },
            Ok(Event::Text(e)) => {
                let s = e.xml10_content();
                if in_title > 0 && in_t {
                    title.push_str(&s);
                } else if in_v {
                    if let Some(ser) = series.last_mut() {
                        if in_tx {
                            ser.name.push_str(&s);
                        } else if in_cat {
                            ser.cats.push((pt_idx.unwrap_or(ser.cats.len()), s.into_owned()));
                        } else if in_val {
                            ser.vals.push((pt_idx.unwrap_or(ser.vals.len()), s.into_owned()));
                        }
                    }
                }
            }
            Ok(Event::End(e)) => match e.local_name().as_ref() {
                "title" if !in_ser => in_title -= 1,
                "ser" => in_ser = false,
                "tx" => in_tx = false,
                "cat" => in_cat = false,
                "val" => in_val = false,
                "pt" => pt_idx = None,
                "v" => in_v = false,
                "t" => in_t = false,
                _ => {}
            },
            Ok(Event::Eof) | Err(_) => break,
            _ => {}
        }
    }
    if series.iter().all(|s| s.vals.is_empty()) {
        return None;
    }
    let n = series.iter().flat_map(|s| s.vals.iter().chain(&s.cats)).map(|(i, _)| i + 1).max().unwrap_or(0).min(500);
    let cats = series.iter().find(|s| !s.cats.is_empty()).map(|s| &s.cats);
    let mut rows = vec![std::iter::once("항목".to_string()).chain(series.iter().enumerate().map(|(i, s)| if s.name.is_empty() { format!("계열 {}", i + 1) } else { s.name.clone() })).collect::<Vec<_>>()];
    for i in 0..n {
        let cat = cats.and_then(|c| c.iter().find(|(j, _)| *j == i)).map_or_else(|| (i + 1).to_string(), |(_, v)| v.clone());
        let mut row = vec![cat];
        row.extend(series.iter().map(|s| s.vals.iter().find(|(j, _)| *j == i).map(|(_, v)| v.clone()).unwrap_or_default()));
        rows.push(row);
    }
    let head = if title.trim().is_empty() { "차트".to_string() } else { format!("차트: {}", title.trim()) };
    Some(format!("{head}\n{}", super::md::table(&rows)))
}
