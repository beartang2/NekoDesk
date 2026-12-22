//! 마크다운 조각: 표

/// 줄 묶음을 마크다운 표로. 첫 줄이 머리다. 칸 수는 가장 긴 줄에 맞추고, 칸 안의 `|`·줄바꿈은 표를 깨지 않게 바꾼다.
/// 다 빈 줄·다 빈 칸(끝 열)은 뺀다. 머리 말고는 모자란 끝 칸을 채우지 않는다 — 마크다운은 없는 칸을 빈칸으로 그리고, 채우면
/// 넓은 줄 하나로 표가 줄 수 × 칸 수만큼 부푼다(받은 문서는 남이 만든 것이다)
pub fn table(rows: &[Vec<String>]) -> String {
    let rows: Vec<Vec<String>> = rows
        .iter()
        .map(|r| r.iter().map(|c| c.replace('|', "\\|").replace(['\n', '\r'], " ").trim().to_string()).collect::<Vec<_>>())
        .filter(|r| r.iter().any(|c| !c.is_empty()))
        .collect();
    let width = (0..rows.iter().map(Vec::len).max().unwrap_or(0))
        .rev()
        .find(|&i| rows.iter().any(|r| r.get(i).is_some_and(|c| !c.is_empty())))
        .map_or(0, |i| i + 1);
    if rows.is_empty() || width == 0 {
        return String::new();
    }
    let line = |r: &Vec<String>| {
        let n = r.iter().rposition(|c| !c.is_empty()).map_or(0, |i| i + 1);
        format!("| {} |", r[..n].join(" | "))
    };
    let mut head = rows[0].clone();
    head.resize(width.max(head.len()), String::new());
    let mut out = vec![format!("| {} |", head[..width].join(" | ")), format!("|{}", " --- |".repeat(width))];
    out.extend(rows[1..].iter().map(line));
    out.join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn table_pads_and_escapes() {
        let rows = vec![vec!["a".into(), "b|c".into()], vec!["1".into()], vec!["".into(), "".into()], vec!["x\ny".into(), "2".into(), "".into()]];
        assert_eq!(table(&rows), "| a | b\\|c |\n| --- | --- |\n| 1 |\n| x y | 2 |");
        assert_eq!(table(&[]), "");
    }
}
