//! 마크다운 조각: 표

/// 줄 묶음을 마크다운 표로. 첫 줄이 머리다. 칸 수는 가장 긴 줄에 맞추고, 칸 안의 `|`·줄바꿈은 표를 깨지 않게 바꾼다.
/// 다 빈 줄·다 빈 칸(끝 열)은 뺀다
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
        let cells: Vec<&str> = (0..width).map(|i| r.get(i).map_or("", String::as_str)).collect();
        format!("| {} |", cells.join(" | "))
    };
    let mut out = vec![line(&rows[0]), format!("|{}", " --- |".repeat(width))];
    out.extend(rows[1..].iter().map(line));
    out.join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn table_pads_and_escapes() {
        let rows = vec![vec!["a".into(), "b|c".into()], vec!["1".into()], vec!["".into(), "".into()], vec!["x\ny".into(), "2".into(), "".into()]];
        assert_eq!(table(&rows), "| a | b\\|c |\n| --- | --- |\n| 1 |  |\n| x y | 2 |");
        assert_eq!(table(&[]), "");
    }
}
