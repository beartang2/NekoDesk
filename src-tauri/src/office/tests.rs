//! 작은 문서를 메모리에서 만들어 바꾸기를 본다(사용자 파일은 안 쓴다)

use super::*;
use std::io::Write;

fn zip_of(files: &[(&str, &str)]) -> Vec<u8> {
    let mut w = zip::ZipWriter::new(Cursor::new(Vec::new()));
    let opt = zip::write::SimpleFileOptions::default();
    for (name, body) in files {
        w.start_file(*name, opt).unwrap();
        w.write_all(body.as_bytes()).unwrap();
    }
    w.finish().unwrap().into_inner()
}

const W: &str = r#"xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing""#;

#[test]
fn docx_headings_lists_tables_tracked_changes_images_notes() {
    let doc = format!(
        r#"<w:document {W}><w:body>
<w:p><w:pPr><w:pStyle w:val="1"/></w:pPr><w:r><w:t>제목 &amp; 소개</w:t></w:r></w:p>
<w:p><w:pPr><w:tabs><w:tab w:val="left" w:pos="720"/></w:tabs><w:numPr><w:ilvl w:val="0"/></w:numPr></w:pPr><w:r><w:t>하나</w:t><w:tab/><w:t>둘</w:t></w:r></w:p>
<w:p><w:ins><w:r><w:t>넣은 글</w:t></w:r></w:ins><w:del><w:r><w:delText>지운 글</w:delText></w:r></w:del></w:p>
<w:tbl><w:tr><w:tc><w:p><w:r><w:t>이름</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>값|1</w:t></w:r></w:p></w:tc></w:tr>
<w:tr><w:tc><w:p><w:r><w:t>가</w:t></w:r></w:p><w:p><w:r><w:t>나</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>3</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
<w:p><w:r><w:drawing><wp:inline><wp:docPr id="1" name="p" descr="고양이 사진"/></wp:inline></w:drawing></w:r></w:p>
</w:body></w:document>"#
    );
    let styles = format!(r#"<w:styles {W}><w:style w:styleId="1"><w:name w:val="heading 1"/></w:style></w:styles>"#);
    let notes = format!(r#"<w:comments {W}><w:comment><w:p><w:r><w:t>확인 필요</w:t></w:r></w:p></w:comment></w:comments>"#);
    let bytes = zip_of(&[("word/document.xml", &doc), ("word/styles.xml", &styles), ("word/comments.xml", &notes)]);
    let x = extract(Kind::Docx, &bytes).unwrap();
    assert_eq!(
        x.text,
        "# 제목 & 소개\n\n- 하나\t둘\n\n넣은 글\n\n| 이름 | 값\\|1 |\n| --- | --- |\n| 가 나 | 3 |\n\n[그림: 고양이 사진]\n\n메모:\n확인 필요"
    );
    assert!(!x.truncated && x.warnings.is_empty());
}

#[test]
fn pptx_order_titles_notes_and_charts() {
    let pres = r#"<p:presentation xmlns:p="p" xmlns:r="r"><p:sldIdLst><p:sldId id="257" r:id="rId3"/><p:sldId id="256" r:id="rId2"/></p:sldIdLst></p:presentation>"#;
    let prels = r#"<Relationships><Relationship Id="rId2" Type="x/slide" Target="slides/slide1.xml"/><Relationship Id="rId3" Type="x/slide" Target="slides/slide2.xml"/></Relationships>"#;
    let sp = |ph: &str, text: &str| format!(r#"<p:sp><p:nvSpPr><p:nvPr><p:ph type="{ph}"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>{text}</a:t></a:r></a:p></p:txBody></p:sp>"#);
    let slide = |body: String| format!(r#"<p:sld xmlns:p="p" xmlns:a="a"><p:cSld><p:spTree>{body}</p:spTree></p:cSld></p:sld>"#);
    let s1 = slide(sp("title", "첫 장") + &sp("body", "본문"));
    let s2 = slide(sp("ctrTitle", "표지"));
    let s1rels = r#"<Relationships><Relationship Id="rId1" Type="x/notesSlide" Target="../notesSlides/notesSlide1.xml"/><Relationship Id="rId2" Type="x/chart" Target="../charts/chart1.xml"/></Relationships>"#;
    let notes = slide(sp("sldImg", "") + &sp("body", "발표 메모") + &sp("sldNum", "1"));
    let chart = r#"<c:chartSpace xmlns:c="c" xmlns:a="a"><c:chart><c:title><c:tx><c:rich><a:p><a:r><a:t>매출</a:t></a:r></a:p></c:rich></c:tx></c:title><c:plotArea><c:barChart>
<c:ser><c:tx><c:strRef><c:strCache><c:pt idx="0"><c:v>2025</c:v></c:pt></c:strCache></c:strRef></c:tx>
<c:cat><c:strRef><c:strCache><c:pt idx="0"><c:v>1분기</c:v></c:pt><c:pt idx="1"><c:v>2분기</c:v></c:pt></c:strCache></c:strRef></c:cat>
<c:val><c:numRef><c:numCache><c:pt idx="0"><c:v>10</c:v></c:pt><c:pt idx="1"><c:v>12.5</c:v></c:pt></c:numCache></c:numRef></c:val></c:ser>
</c:barChart></c:plotArea></c:chart></c:chartSpace>"#;
    let bytes = zip_of(&[
        ("ppt/presentation.xml", pres),
        ("ppt/_rels/presentation.xml.rels", prels),
        ("ppt/slides/slide1.xml", &s1),
        ("ppt/slides/slide2.xml", &s2),
        ("ppt/slides/_rels/slide1.xml.rels", s1rels),
        ("ppt/notesSlides/notesSlide1.xml", &notes),
        ("ppt/charts/chart1.xml", chart),
    ]);
    let x = extract(Kind::Pptx, &bytes).unwrap();
    assert_eq!(x.parts, 2);
    assert_eq!(
        x.text,
        "## 슬라이드 1\n### 표지\n\n## 슬라이드 2\n### 첫 장\n본문\n노트: 발표 메모\n\n차트: 매출\n| 항목 | 2025 |\n| --- | --- |\n| 1분기 | 10 |\n| 2분기 | 12.5 |"
    );
}

#[test]
fn hwpx_sections_tables_inside_paragraphs_and_footnotes() {
    let sec = |body: &str| format!(r#"<hs:sec xmlns:hs="hs" xmlns:hp="hp">{body}</hs:sec>"#);
    let s0 = sec(
        r#"<hp:p><hp:run><hp:t>앞 글</hp:t><hp:tbl><hp:tr><hp:tc><hp:subList><hp:p><hp:run><hp:t>칸1</hp:t></hp:run></hp:p></hp:subList></hp:tc><hp:tc><hp:subList><hp:p><hp:run><hp:t>칸2</hp:t></hp:run></hp:p></hp:subList></hp:tc></hp:tr></hp:tbl><hp:t>뒤 글</hp:t></hp:run></hp:p>
<hp:p><hp:run><hp:t>본문</hp:t><hp:footNote><hp:subList><hp:p><hp:run><hp:t>각주 글</hp:t></hp:run></hp:p></hp:subList></hp:footNote></hp:run></hp:p>"#,
    );
    let s1 = sec(r#"<hp:p><hp:run><hp:t>둘째 구역</hp:t></hp:run></hp:p>"#);
    let bytes = zip_of(&[("Contents/section1.xml", &s1), ("Contents/section0.xml", &s0), ("mimetype", "application/hwp+zip")]);
    let x = extract(Kind::Hwpx, &bytes).unwrap();
    assert_eq!(x.parts, 2);
    assert_eq!(x.text, "앞 글\n\n| 칸1 | 칸2 |\n| --- | --- |\n\n뒤 글\n\n본문 (각주 글)\n\n둘째 구역");
}

#[test]
fn xlsx_sheets_values_dates_and_hidden() {
    let ct = r#"<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/></Types>"#;
    let rels = r#"<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>"#;
    let wb = r#"<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="가계" sheetId="1" r:id="rId1"/><sheet name="숨김" sheetId="2" state="hidden" r:id="rId2"/></sheets></workbook>"#;
    let wbrels = r#"<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/></Relationships>"#;
    let sheet = r#"<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>
<row r="1"><c r="A1" t="inlineStr"><is><t>항목</t></is></c><c r="B1" t="inlineStr"><is><t>금액</t></is></c></row>
<row r="2"><c r="A2" t="inlineStr"><is><t>커피</t></is></c><c r="B2"><v>4500</v></c></row>
<row r="3"><c r="A3" t="inlineStr"><is><t>합계</t></is></c><c r="B3"><f>SUM(B2:B2)</f><v>4500.5</v></c></row>
</sheetData></worksheet>"#;
    let bytes = zip_of(&[
        ("[Content_Types].xml", ct),
        ("_rels/.rels", rels),
        ("xl/workbook.xml", wb),
        ("xl/_rels/workbook.xml.rels", wbrels),
        ("xl/worksheets/sheet1.xml", sheet),
        ("xl/worksheets/sheet2.xml", sheet),
    ]);
    let x = extract(Kind::Xlsx, &bytes).unwrap();
    assert_eq!(x.parts, 2);
    assert_eq!(x.text, "## 시트: 가계\n| 항목 | 금액 |\n| --- | --- |\n| 커피 | 4500 |\n| 합계 | 4500.5 |\n\n## 시트: 숨김 (숨김)");
}

/// 시트 여럿이 같은 파일을 가리키는 엑셀(작은 파일로 큰 글을 만들려는 꼴)
fn many_sheets(n: usize, rows: &str, shared: &str) -> Vec<u8> {
    let ns = "http://schemas.openxmlformats.org";
    let sheets: String = (1..=n).map(|i| format!(r#"<sheet name="s{i}" sheetId="{i}" r:id="rId{i}"/>"#)).collect();
    let rels: String = (1..=n).map(|i| format!(r#"<Relationship Id="rId{i}" Type="{ns}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>"#)).collect();
    zip_of(&[
        ("_rels/.rels", &format!(r#"<Relationships xmlns="{ns}/package/2006/relationships"><Relationship Id="rId1" Type="{ns}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>"#)),
        ("xl/workbook.xml", &format!(r#"<workbook xmlns="{ns}/spreadsheetml/2006/main" xmlns:r="{ns}/officeDocument/2006/relationships"><sheets>{sheets}</sheets></workbook>"#)),
        ("xl/_rels/workbook.xml.rels", &format!(r#"<Relationships xmlns="{ns}/package/2006/relationships">{rels}</Relationships>"#)),
        ("xl/sharedStrings.xml", &format!(r#"<sst xmlns="{ns}/spreadsheetml/2006/main"><si><t>{shared}</t></si></sst>"#)),
        ("xl/worksheets/sheet1.xml", &format!(r#"<worksheet xmlns="{ns}/spreadsheetml/2006/main"><sheetData>{rows}</sheetData></worksheet>"#)),
    ])
}

#[test]
fn xlsx_built_to_swell_stops_at_the_cap() {
    let cap = MAX_TEXT_CHARS * 4;
    // 긴 공유 글 하나를 많은 칸이 가리킨다
    let rows: String = (1..=2000).map(|r| format!(r#"<row r="{r}"><c r="A{r}" t="s"><v>0</v></c></row>"#)).collect();
    let (t, _) = xlsx::read(&many_sheets(1, &rows, &"x".repeat(100_000))).unwrap();
    assert!(t.len() > cap / 2 && t.len() < cap + 100_000, "{}", t.len());
    // 줄마다 60번째 칸에 한 글자: 빈칸 구분자가 글보다 훨씬 많다
    let rows: String = (1..=3000).map(|r| format!(r#"<row r="{r}"><c r="A{r}"><v>1</v></c><c r="BH{r}"><v>1</v></c></row>"#)).collect();
    let (t, _) = xlsx::read(&many_sheets(40, &rows, "")).unwrap();
    assert!(t.len() > cap / 2 && t.len() < cap * 5 / 4, "{}", t.len());
}

#[test]
fn broken_and_oversized_files_say_why() {
    assert!(extract(Kind::Docx, b"not a zip").unwrap_err().contains("워드"));
    assert!(extract(Kind::Xlsx, b"not a zip").unwrap_err().contains("엑셀"));
    assert!(extract(Kind::Hwpx, &zip_of(&[("mimetype", "x")])).unwrap_err().contains("한글"));
    assert!(extract(Kind::Pptx, &vec![0u8; (20 << 20) + 1]).unwrap_err().contains("20MB"));
    assert_eq!(Kind::of("보고서.DOCX"), Some(Kind::Docx));
    assert_eq!(Kind::of("a.doc"), None);
}

#[test]
fn caps_text_at_char_boundary() {
    let (t, cut) = cap("가나다라".into(), 2);
    assert_eq!((t.as_str(), cut), ("가나", true));
    assert_eq!(cap("가".into(), 2), ("가".to_string(), false));
}

#[cfg(any(target_os = "macos", target_os = "ios"))]
#[test]
fn pdf_garbage_is_refused() {
    assert!(extract(Kind::Pdf, b"%PDF-nope").is_err());
}

#[test]
fn zip_bombs_are_counted_not_trusted() {
    // 실제로 풀어 센다: 65MB 짜리 0 바이트(압축하면 수십 KB)는 거절, 작은 것은 통과
    let mut w = zip::ZipWriter::new(Cursor::new(Vec::new()));
    let opt = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    w.start_file("word/document.xml", opt).unwrap();
    let chunk = vec![b' '; 1 << 20];
    for _ in 0..65 {
        w.write_all(&chunk).unwrap();
    }
    let bomb = w.finish().unwrap().into_inner();
    assert!(bomb.len() < 1 << 20);
    assert!(unpacked_ok(&bomb).is_none());
    assert!(extract(Kind::Docx, &bomb).is_err());
    assert!(unpacked_ok(&zip_of(&[("a.xml", "x")])).is_some());
}

/// 시험용 PDF(쪽마다 "Page n" 한 줄, 목차 둘). 크기를 키우려면 pad 바이트만큼 쪽마다 주석 줄을 넣는다
fn tiny_pdf(n: usize, pad: usize) -> Vec<u8> {
    let mut objs: Vec<String> = Vec::new();
    let page = |k: usize| 5 + 2 * k; // 쪽 k(0부터)의 객체 번호
    let kids = (0..n).map(|k| format!("{} 0 R", page(k))).collect::<Vec<_>>().join(" ");
    objs.push("<< /Type /Catalog /Pages 2 0 R /Outlines 4 0 R >>".into());
    objs.push(format!("<< /Type /Pages /Kids [{kids}] /Count {n} >>"));
    objs.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>".into());
    let (a, b) = (5 + 2 * n, 6 + 2 * n);
    objs.push(format!("<< /Type /Outlines /First {a} 0 R /Last {b} 0 R /Count 2 >>"));
    for k in 0..n {
        objs.push(format!("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /Font << /F1 3 0 R >> >> /Contents {} 0 R >>", page(k) + 1));
        let body = format!("% {}\nBT /F1 12 Tf 20 100 Td (Page {}) Tj ET", "x".repeat(pad), k + 1);
        objs.push(format!("<< /Length {} >>\nstream\n{body}\nendstream", body.len()));
    }
    objs.push(format!("<< /Title (Intro) /Parent 4 0 R /Next {b} 0 R /Dest [{} 0 R /Fit] >>", page(0)));
    objs.push(format!("<< /Title (Chapter Two) /Parent 4 0 R /Prev {a} 0 R /Dest [{} 0 R /Fit] >>", page(n.min(3) - 1)));
    let mut out = b"%PDF-1.4\n".to_vec();
    let mut at = Vec::new();
    for (i, o) in objs.iter().enumerate() {
        at.push(out.len());
        out.extend(format!("{} 0 obj\n{o}\nendobj\n", i + 1).bytes());
    }
    let xref = out.len();
    out.extend(format!("xref\n0 {}\n0000000000 65535 f \n", objs.len() + 1).bytes());
    for p in at {
        out.extend(format!("{p:010} 00000 n \n").bytes());
    }
    out.extend(format!("trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n", objs.len() + 1).bytes());
    out
}

#[cfg(any(target_os = "macos", target_os = "ios"))]
#[test]
fn pdf_pages_and_outline() {
    let x = extract(Kind::Pdf, &tiny_pdf(4, 0)).unwrap();
    assert_eq!(x.parts, 4);
    assert!(x.text.starts_with("## 목차\n- Intro (쪽 1)\n- Chapter Two (쪽 3)\n\n## 쪽 1\nPage 1"), "{}", x.text);
    assert!(x.text.contains("## 쪽 4\nPage 4"));
}

#[cfg(any(target_os = "macos", target_os = "ios"))]
#[test]
fn big_pdf_is_split_into_page_chunks() {
    // 예전 상한(32MB)을 넘어도 크기로는 안 막는다 — 깨진 것으로만 거절
    let e = extract(Kind::Pdf, &vec![0u8; 33 << 20]).unwrap_err();
    assert!(!e.contains("너무 커"), "{e}");
    assert!(extract(Kind::Pdf, &vec![0u8; PDF_MAX_BYTES + 1]).unwrap_err().contains("너무 커"));

    let pdf = tiny_pdf(10, 4000);
    let src = pdf::Src::Bytes(&pdf);
    // 쪽 범위: 끝은 문서 끝으로 줄이고, 떼어 낸 PDF 는 그 쪽들만 든다
    let (a, b, part) = pdf::subset_fit(src, 3, 99, usize::MAX).unwrap();
    assert_eq!((a, b), (3, 10));
    let r = pdf::read(pdf::Src::Bytes(&part), u32::MAX, &mut |_, _| {}).unwrap();
    assert_eq!(r.count, 8);
    assert!(r.pages[0].contains("Page 3") && r.pages[7].contains("Page 10"));
    // 바이트 상한: 넘으면 뒤쪽을 반씩 줄여 맞춘다
    let (_, _, one) = pdf::subset_fit(src, 1, 1, usize::MAX).unwrap();
    let (_, _, all) = pdf::subset_fit(src, 1, 10, usize::MAX).unwrap();
    let max = one.len() + (all.len() - one.len()) / 3;
    let (a, b, fit) = pdf::subset_fit(src, 1, 10, max).unwrap();
    assert!(a == 1 && b < 10 && b >= 2, "{a}-{b}");
    assert!(fit.len() <= max);
    assert_eq!(pdf::read(pdf::Src::Bytes(&fit), u32::MAX, &mut |_, _| {}).unwrap().count, b);
    // 한 쪽도 안 들어가면·범위가 문서 밖이면 까닭
    assert!(pdf::subset_fit(src, 1, 10, 10).unwrap_err().contains("너무 커"));
    assert!(pdf::subset_fit(src, 11, 12, usize::MAX).unwrap_err().contains("1–10쪽"));
}

/// 폰처럼 앞쪽만 읽기·저장한 파일을 매핑해 열기·나머지 쪽을 범위로 읽기(doc_pdf_text 의 길)
#[cfg(any(target_os = "macos", target_os = "ios"))]
#[test]
fn pdf_reads_front_pages_from_a_file_and_the_rest_by_range() {
    let pdf = tiny_pdf(10, 0);
    let path = std::env::temp_dir().join(format!("nekodesk-pdf-range-{}.pdf", std::process::id()));
    std::fs::write(&path, &pdf).unwrap();
    // 앞 4쪽만: 전체 쪽 수와 목차는 그대로, 진행은 읽을 4쪽 기준
    let mut seen = Vec::new();
    let r = pdf::read(pdf::Src::File(&path), 4, &mut |d, t| seen.push((d, t))).unwrap();
    assert_eq!((r.count, r.pages.len()), (10, 4));
    assert!(r.pages[3].contains("Page 4"));
    assert!(!r.outline.is_empty());
    assert_eq!(seen.last(), Some(&(4, 4)));
    // 나머지 쪽: 범위로, 끝은 문서 끝으로 줄인다. 문서 밖이면 까닭
    let (count, pages) = pdf::pages_text(pdf::Src::File(&path), 8, 99).unwrap();
    assert_eq!(count, 10);
    assert_eq!(pages.iter().map(|p| p.0).collect::<Vec<_>>(), vec![8, 9, 10]);
    assert!(pages[0].1.contains("Page 8"));
    assert!(pdf::pages_text(pdf::Src::File(&path), 11, 12).unwrap_err().contains("1–10쪽"));
    // 붙일 때 길: 파일에서 읽어도 바이트에서 읽은 것과 같은 글(맥은 다 읽는다)
    let x = extract_pdf_file(&path, pdf.len(), &mut |_, _| {}).unwrap();
    assert_eq!(x.text, extract(Kind::Pdf, &pdf).unwrap().text);
    assert!(extract_pdf_file(&path, PDF_MAX_BYTES + 1, &mut |_, _| {}).unwrap_err().contains("너무 커"));
    let _ = std::fs::remove_file(&path);
}

/// 앞쪽만 읽었으면 목차 뒤·첫 쪽 앞에 안내 한 줄(모델이 없는 쪽을 없는 줄 알지 않게). 다 읽었으면 없다
#[test]
fn pdf_text_notes_when_only_front_pages_were_read() {
    let r = |pages: usize, count: u32| pdf::Read {
        pages: (1..=pages).map(|i| format!("Page {i}")).collect(),
        count,
        outline: vec![(0, "Intro".into(), 1)],
    };
    let mut w = Vec::new();
    let (text, parts) = pdf_text(r(2, 300), &mut w);
    assert_eq!(parts, 300);
    assert_eq!(text, "## 목차\n- Intro (쪽 1)\n\n(붙일 때 앞 2쪽만 글로 읽어 뒀다 — 전체 300쪽. 다른 쪽은 doc.read 에 쪽 범위로)\n\n## 쪽 1\nPage 1\n\n## 쪽 2\nPage 2");
    let (all, _) = pdf_text(r(2, 2), &mut w);
    assert!(!all.contains("붙일 때 앞"));
    assert!(w.is_empty());
    // 폰 쪽 수: 맥(시험 기기)은 다 읽는다
    if !cfg!(target_os = "ios") {
        assert_eq!(attach_pages(100 << 20), u32::MAX);
    }
}

/// 시험용 HWP 5.0(메모리에서 만든 OLE 복합 파일). props: 0 압축, 1 암호, 2 배포용
fn hwp_of(props: u32, section: &[u8]) -> Vec<u8> {
    use flate2::write::DeflateEncoder;
    let mut cf = cfb::CompoundFile::create(Cursor::new(Vec::new())).unwrap();
    let mut head = vec![0u8; 256];
    head[..17].copy_from_slice(b"HWP Document File");
    head[32..36].copy_from_slice(&0x0500_0300u32.to_le_bytes());
    head[36..40].copy_from_slice(&props.to_le_bytes());
    cf.create_stream("/FileHeader").unwrap().write_all(&head).unwrap();
    cf.create_storage("/BodyText").unwrap();
    let body = if props & 1 != 0 {
        let mut z = DeflateEncoder::new(Vec::new(), flate2::Compression::default());
        z.write_all(section).unwrap();
        z.finish().unwrap()
    } else {
        section.to_vec()
    };
    cf.create_stream("/BodyText/Section0").unwrap().write_all(&body).unwrap();
    cf.flush().unwrap();
    cf.into_inner().into_inner()
}

/// 레코드 하나(태그·깊이·크기 머리 + 몸통)
fn rec(tag: u32, level: u32, data: &[u8]) -> Vec<u8> {
    let mut out = Vec::new();
    if data.len() >= 0xfff {
        out.extend((tag | level << 10 | 0xfff << 20).to_le_bytes());
        out.extend((data.len() as u32).to_le_bytes());
    } else {
        out.extend((tag | level << 10 | (data.len() as u32) << 20).to_le_bytes());
    }
    out.extend(data);
    out
}

fn utf16(s: &str) -> Vec<u8> {
    s.encode_utf16().flat_map(u16::to_le_bytes).collect()
}

fn para(level: u32, text: &[u8]) -> Vec<u8> {
    [rec(0x42, level, &[0; 22]), rec(0x43, level + 1, text)].concat()
}

#[test]
fn hwp_paragraphs_tables_equations_and_skipped_headers() {
    // 문단: 글 + 탭(여덟 칸 컨트롤) + 표 자리(여덟 칸 확장 컨트롤) + 문단 끝
    let mut first = utf16("안녕");
    first.extend([9u8, 0].repeat(8));
    first.extend(utf16("한글"));
    first.extend([11u8, 0].repeat(8));
    first.extend([13u8, 0]);
    let ctrl = |id: &[u8; 4], level| rec(0x47, level, &[id[3], id[2], id[1], id[0], 0, 0, 0, 0]);
    // 표 2×2: TABLE(줄 2, 칸 2, 간격·여백, 줄마다 칸 2)
    let mut table = vec![0u8; 4];
    table.extend(2u16.to_le_bytes());
    table.extend(2u16.to_le_bytes());
    table.extend([0u8; 10]);
    table.extend(2u16.to_le_bytes());
    table.extend(2u16.to_le_bytes());
    let cell = |text: &str| [rec(0x48, 2, &[0; 34]), para(2, &utf16(text))].concat();
    // 수식: 속성(4) + 글자 수(2) + 스크립트
    let script = "x^2 over 2";
    let mut eq = vec![0u8; 4];
    eq.extend((script.chars().count() as u16).to_le_bytes());
    eq.extend(utf16(script));
    let section = [
        para(0, &first),
        ctrl(b"tbl ", 1),
        rec(0x4d, 2, &table),
        cell("이름"),
        cell("값|1"),
        cell("가"),
        cell("3"),
        para(0, &utf16("다음 문단")),
        ctrl(b"eqed", 1),
        rec(0x58, 2, &eq),
        // 머리말 안의 글은 뺀다
        ctrl(b"head", 1),
        rec(0x48, 2, &[0; 8]),
        para(2, &utf16("머리말 글")),
        para(0, &utf16("끝")),
    ]
    .concat();
    for props in [0, 1] {
        let x = extract(Kind::Hwp, &hwp_of(props, &section)).unwrap();
        assert_eq!(x.text, "안녕\t한글\n\n| 이름 | 값\\|1 |\n| --- | --- |\n| 가 | 3 |\n\n다음 문단 [수식: x^2 over 2]\n\n끝", "props {props}");
        assert_eq!(x.parts, 1);
    }
}

#[test]
fn hwp_locked_old_or_broken_is_explained() {
    let body = para(0, &utf16("비밀"));
    assert!(extract(Kind::Hwp, &hwp_of(0b101, &body)).unwrap_err().contains("배포용"));
    assert!(extract(Kind::Hwp, &hwp_of(0b11, &body)).unwrap_err().contains("암호"));
    assert!(extract(Kind::Hwp, b"not an ole file").unwrap_err().contains("HWP"));
    let mut old = hwp_of(1, &body);
    // 판 머리를 3.0 으로 — 복합 파일 안의 FileHeader 를 바꾸기보다 새로 만든다
    let mut cf = cfb::CompoundFile::open(Cursor::new(&mut old)).unwrap();
    let mut head = vec![0u8; 256];
    head[..17].copy_from_slice(b"HWP Document File");
    head[32..36].copy_from_slice(&0x0300_0000u32.to_le_bytes());
    cf.create_stream("/FileHeader").unwrap().write_all(&head).unwrap();
    cf.flush().unwrap();
    drop(cf);
    assert!(extract(Kind::Hwp, &old).unwrap_err().contains("옛"));
    assert_eq!(Kind::of("계획서.HWP"), Some(Kind::Hwp));
}
