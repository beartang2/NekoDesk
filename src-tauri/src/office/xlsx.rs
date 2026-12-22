//! Excel(xlsx) → 시트마다 마크다운 표. 값은 calamine 이 읽는다(공유 문자열·날짜·서식). 수식은 계산해 둔 값이다.
//! 차트는 묶음의 xl/charts/ 에 남은 값으로 끝에 붙인다.

use calamine::{Data, Reader, SheetVisible, Xlsx};
use std::io::Cursor;

/// 시트마다 이만큼 줄까지만 싣는다. 넘으면 몇 줄 더 있는지 적는다(doc.read 는 저장 글에서 자르므로 전체가 저장된다 — 여기 상한은 저장 글 크기)
pub const MAX_ROWS: usize = 5000;
const MAX_COLS: usize = 60;

/// (글, 시트 수)
pub fn read(bytes: &[u8]) -> Result<(String, u32), String> {
    let mut wb: Xlsx<_> = Xlsx::new(Cursor::new(bytes)).map_err(|e| why(&e.to_string()))?;
    let sheets = wb.sheets_metadata().to_vec();
    let mut blocks = Vec::new();
    let mut size = 0;
    for s in &sheets {
        // 저장 글 상한을 이미 넘었으면 더 읽어도 잘린다(글자마다 많아야 4바이트)
        if size > super::MAX_TEXT_CHARS * 4 {
            break;
        }
        if s.visible != SheetVisible::Visible {
            blocks.push(format!("## 시트: {} (숨김)", s.name));
            continue;
        }
        // 칸을 하나씩 흘려 읽으며 상한 안의 것만 담는다(시트 전체를 메모리에 펼치지 않는다 — 큰 시트로 앱이 멈추지 않게)
        let Ok(mut cells) = wb.worksheet_cells_reader(&s.name) else {
            blocks.push(format!("## 시트: {}\n(읽지 못했어)", s.name));
            continue;
        };
        let dims = cells.dimensions();
        let (r0, c0) = if dims.len() > 0 { dims.start } else { (0, 0) };
        let mut shown: Vec<Vec<String>> = Vec::new();
        let mut total = 0usize;
        while let Ok(Some(c)) = cells.next_cell() {
            let (row, col) = c.get_position();
            let (Some(r), Some(k)) = (row.checked_sub(r0).map(|v| v as usize), col.checked_sub(c0).map(|v| v as usize)) else { continue };
            total = total.max(r + 1);
            if r >= MAX_ROWS || k >= MAX_COLS {
                continue;
            }
            let v = cell(&Data::from(c.get_value().clone()));
            if v.is_empty() {
                continue;
            }
            if shown.len() <= r {
                shown.resize(r + 1, Vec::new());
            }
            let line = &mut shown[r];
            if line.len() <= k {
                line.resize(k + 1, String::new());
            }
            line[k] = v;
        }
        let mut b = format!("## 시트: {}", s.name);
        let t = super::md::table(&shown);
        if t.is_empty() {
            b.push_str("\n(빈 시트)");
        } else {
            b.push('\n');
            b.push_str(&t);
        }
        if total > MAX_ROWS {
            b.push_str(&format!("\n…{}행 더", total - MAX_ROWS));
        }
        size += b.len();
        blocks.push(b);
    }
    // 차트: 시트와의 연결(그림 층)은 따라가지 않고 묶음 안 차트를 순서대로
    if let Ok(mut z) = zip::ZipArchive::new(Cursor::new(bytes)) {
        let mut charts: Vec<String> = z.file_names().filter_map(|n| n.ok()).filter(|n| n.starts_with("xl/charts/chart") && n.ends_with(".xml")).map(|n| n.into_owned()).collect();
        charts.sort_by_key(|n| n.trim_start_matches("xl/charts/chart").trim_end_matches(".xml").parse::<u32>().unwrap_or(u32::MAX));
        for c in charts {
            if let Some(t) = super::ooxml::entry(&mut z, &c).and_then(|x| super::chart::table(&x)) {
                blocks.push(t);
            }
        }
    }
    Ok((blocks.join("\n\n"), sheets.len() as u32))
}

fn why(e: &str) -> String {
    if e.to_lowercase().contains("password") || e.to_lowercase().contains("encrypt") {
        "암호가 걸린 엑셀이라 못 읽었어.".into()
    } else {
        "엑셀 파일을 읽지 못했어(깨졌거나 xlsx 가 아니야).".into()
    }
}

fn cell(d: &Data) -> String {
    match d {
        Data::Empty => String::new(),
        Data::String(s) => s.clone(),
        Data::Int(i) => i.to_string(),
        Data::Float(f) => num(*f),
        Data::Bool(b) => if *b { "TRUE" } else { "FALSE" }.into(),
        Data::DateTime(dt) => serial_date(dt.as_f64(), dt.is_datetime()),
        Data::DateTimeIso(s) | Data::DurationIso(s) => s.clone(),
        Data::Error(e) => format!("#{e:?}"),
    }
}

/// 소수는 끝의 0 을 떼고, 정수 값이면 소수점 없이
fn num(f: f64) -> String {
    if f.fract() == 0.0 && f.abs() < 1e15 {
        format!("{}", f as i64)
    } else {
        let s = format!("{f:.10}");
        s.trim_end_matches('0').trim_end_matches('.').to_string()
    }
}

/// 엑셀 날짜 번호(1900 체계, 1899-12-30 기준) → "YYYY-MM-DD" 또는 "YYYY-MM-DD HH:MM". 시간만(1 미만)이면 "HH:MM"
fn serial_date(v: f64, is_date: bool) -> String {
    if !is_date || !v.is_finite() || !(0.0..3_000_000.0).contains(&v) {
        return num(v);
    }
    let days = v.floor() as i64;
    let secs = ((v - v.floor()) * 86400.0).round() as i64;
    let (h, m) = (secs / 3600, (secs % 3600) / 60);
    if days == 0 {
        return format!("{h:02}:{m:02}");
    }
    // 1899-12-30 부터 days 일 뒤(그레고리력, Howard Hinnant 의 civil_from_days)
    let z = days - 25569 + 719468; // 1970-01-01 이 엑셀 25569
    let era = z.div_euclid(146097);
    let doe = z.rem_euclid(146097);
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let mo = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(mo <= 2);
    if secs == 0 {
        format!("{y:04}-{mo:02}-{d:02}")
    } else {
        format!("{y:04}-{mo:02}-{d:02} {h:02}:{m:02}")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dates_and_numbers() {
        assert_eq!(serial_date(45658.0, true), "2025-01-01");
        assert_eq!(serial_date(45658.5, true), "2025-01-01 12:00");
        assert_eq!(serial_date(0.25, true), "06:00");
        assert_eq!(serial_date(45658.0, false), "45658");
        assert_eq!(num(3.0), "3");
        assert_eq!(num(0.125), "0.125");
    }
}
