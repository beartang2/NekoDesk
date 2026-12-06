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

#[test]
fn broken_and_oversized_files_say_why() {
    assert!(extract(Kind::Docx, b"not a zip").unwrap_err().contains("워드"));
    assert!(extract(Kind::Xlsx, b"not a zip").unwrap_err().contains("엑셀"));
    assert!(extract(Kind::Hwpx, &zip_of(&[("mimetype", "x")])).unwrap_err().contains("한글"));
    assert!(extract(Kind::Pptx, &vec![0u8; (20 << 20) + 1]).unwrap_err().contains("20MB"));
    assert_eq!(Kind::of("보고서.DOCX"), Some(Kind::Docx));
    assert_eq!(Kind::of("a.hwp"), None);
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
