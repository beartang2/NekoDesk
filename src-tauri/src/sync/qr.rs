//! 기기 연결 QR 그림(설정 › 동기화, 맥 — 사용자 결정 2026-12-08). 네코 얼굴 안에 QR 을 앉히고, QR 밖의 얼굴 안쪽(귀까지)은
//! QR 칸과 같은 꾸밈 점으로 채워 네모 경계가 안 보이게 한다. 얼굴은 엔진(src/neko/engine/neko-engine.js)의 머리 외곽
//! `HEAD_SEGS` 와 귀 `EAR_SHAPES` 를 옮긴 것이다 — 볼의 털끝만 둥글렸다. 세 눈(찾기 무늬)은 둥글게, 둘레에 한 칸을 비운다
//! (꾸밈 점이 눈에 붙으면 눈의 1:1:3:1:1 줄이 깨진다). 둘레 빈칸(quiet zone)이 없는 만큼 찍히는지는 qa/qr-read.mjs
//! (WebKit 으로 그려 jsQR 로 읽는다)로 확인한다.

use crate::error::{AppError, AppResult};
use std::fmt::Write;

type P = (f32, f32);

/// 머리 외곽(엔진 HEAD_SEGS, 머리 로컬 — y 는 아래로). (0,-27) 에서 시작하는 3차 곡선 여덟. 볼(±37, 11)은 엔진에선 털끝처럼
/// 꺾이는데 여기선 매끈하게 잇는다(테두리에 각이 없게)
const HEAD: [[P; 3]; 8] = [
    [(20., -27.), (33., -18.), (33., -5.)],
    [(33., 3.), (37., 5.), (37., 11.)],
    [(37., 15.), (31., 17.), (27., 20.)],
    [(19., 26.), (9., 27.), (0., 27.)],
    [(-9., 27.), (-19., 26.), (-27., 20.)],
    [(-31., 17.), (-37., 15.), (-37., 11.)],
    [(-37., 5.), (-33., 3.), (-33., -5.)],
    [(-33., -18.), (-20., -27.), (0., -27.)],
];
const HEAD_START: P = (0., -27.);

/// 오른쪽 귀(엔진 EAR_SHAPES): 밑변 b1, 끝, 밑변 b2, 끝을 둥글리기 시작하는 자리(밑변→끝 비율). 네코 외형의 귀를 따른다
fn ear_shape(kind: &str) -> (P, P, P, f32) {
    match kind {
        "round" => ((9., -24.), (27., -40.), (31., -9.), 0.45),
        "fold" => ((12., -24.), (29., -31.), (30., -14.), 0.5),
        _ => ((10., -24.), (28., -46.), (31., -9.), 0.8),
    }
}

/// 가운데 발바닥(도트 그림). 이 둘레 한 칸까지 QR 칸을 비운다. a~d 는 발가락, # 은 발바닥 — 연결 코드가 사는 10분 동안
/// 화면이 이 차례로 흐리게 한다(조각마다 `--paw0`~`--paw4`, 설정 화면의 `pawFade`). 변수가 없으면(그림 파일로 열면) 다 보인다.
const PAW: [&str; 8] = [
    "..bb...cc..",
    "..bb...cc..",
    "aa.......dd",
    "aa..###..dd",
    "...#####...",
    "..#######..",
    "..#######..",
    "...##.##...",
];

const INK: &str = "#1d2b38";
const LINE: &str = "#75a7ce";

fn lerp(a: P, b: P, t: f32) -> P {
    (a.0 + (b.0 - a.0) * t, a.1 + (b.1 - a.1) * t)
}

fn in_poly(poly: &[P], (x, y): P) -> bool {
    let mut ins = false;
    for (i, &(xi, yi)) in poly.iter().enumerate() {
        let (xj, yj) = poly[(i + poly.len() - 1) % poly.len()];
        if (yi > y) != (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi {
            ins = !ins;
        }
    }
    ins
}

/// 얼굴 조각 하나: SVG 경로(머리 로컬)와 안쪽 판정용 꺾은선
struct Piece {
    d: String,
    poly: Vec<P>,
}

fn head() -> Piece {
    let (mut d, mut poly, mut at) = (format!("M{} {}", HEAD_START.0, HEAD_START.1), vec![], HEAD_START);
    for [a, b, e] in HEAD {
        let _ = write!(d, "C{} {} {} {} {} {}", a.0, a.1, b.0, b.1, e.0, e.1);
        for k in 1..=12 {
            let t = k as f32 / 12.0;
            let (p, q, r) = (lerp(at, a, t), lerp(a, b, t), lerp(b, e, t));
            poly.push(lerp(lerp(p, q, t), lerp(q, r, t), t));
        }
        at = e;
    }
    Piece { d, poly }
}

/// 귀(엔진 addEar, 귀 각도 0): 밑변 → 둥근 끝(2차 곡선) → 밑변 → 머리 안쪽 뿌리 둘. side = 1 오른쪽, -1 왼쪽
fn ear(kind: &str, side: f32) -> Piece {
    let (b1, tip, b2, round) = ear_shape(kind);
    let m = |p: P| (p.0 * side, p.1);
    let (a, b, t, e) = (m(b1), m(lerp(b1, tip, round)), m(tip), m(b2));
    let dd = m(lerp(b2, tip, round));
    let (r2, r1) = (m((24., -6.)), m((9., -15.)));
    let d = format!(
        "M{} {}L{} {}Q{} {} {} {}L{} {}L{} {}L{} {}Z",
        a.0, a.1, b.0, b.1, t.0, t.1, dd.0, dd.1, e.0, e.1, r2.0, r2.1, r1.0, r1.1
    );
    let mut poly = vec![a, b];
    poly.extend((1..=10).map(|k| {
        let s = k as f32 / 10.0;
        lerp(lerp(b, t, s), lerp(t, dd, s), s)
    }));
    poly.extend([e, r2, r1]);
    Piece { d, poly }
}

/// 얼굴 위 QR 자리와 칸들. 칸 하나 = 1, 그림 원점은 칸 격자의 (0,0)
struct Plan {
    n: usize,
    /// QR 첫 칸
    q: (usize, usize),
    /// 칸 격자 크기
    size: (usize, usize),
    /// 머리 로컬 → 칸 좌표: (ox, oy) + 로컬 × g
    o: P,
    g: f32,
    face: Vec<Piece>,
    /// 칠할 칸(진짜 QR 의 어두운 칸 — 세 눈·발바닥 자리 빼고 — 과 꾸밈 점)
    dark: Vec<bool>,
    deco: Vec<bool>,
}

impl Plan {
    fn local(&self, (x, y): P) -> P {
        ((x - self.o.0) / self.g, (y - self.o.1) / self.g)
    }
    fn inside(&self, p: P) -> bool {
        let l = self.local(p);
        self.face.iter().any(|f| in_poly(&f.poly, l))
    }
}

fn plan(text: &str, ear_kind: &str) -> AppResult<Plan> {
    let code = qrcode::QrCode::with_error_correction_level(text, qrcode::EcLevel::M)
        .map_err(|e| AppError::msg(format!("QR 을 만들지 못했습니다: {e}")))?;
    let (n, cells) = (code.width(), code.to_colors());
    let face = vec![head(), ear(ear_kind, -1.0), ear(ear_kind, 1.0)];
    // 머리 안에 드는 가장 큰 정사각(가운데 x = 0, 높이 c 를 골라). 둘레를 따라 점을 찍어 본다(볼 위가 살짝 오목하다)
    let (mut h, mut c) = (0.0f32, 0.0f32);
    for k in -20..=20 {
        let cy = k as f32 * 0.5;
        let fits = |s: f32| (0..=16).all(|i| {
            let u = -s + 2.0 * s * i as f32 / 16.0;
            [(u, cy - s), (u, cy + s), (-s, cy + u), (s, cy + u)].iter().all(|&p| in_poly(&face[0].poly, p))
        });
        let (mut lo, mut hi) = (0.0f32, 40.0f32);
        for _ in 0..24 {
            let mid = (lo + hi) / 2.0;
            if fits(mid) { lo = mid } else { hi = mid }
        }
        if lo > h {
            (h, c) = (lo, cy);
        }
    }
    // QR 이 그 정사각보다 둘레 1.5칸씩 작게 — 가장 좁은 모서리에도 꾸밈 점 한 줄이 든다
    let g = (n as f32 / 2.0 + 1.5) / h;
    let top = face.iter().flat_map(|f| f.poly.iter().map(|p| p.1)).fold(0.0f32, f32::min);
    let mx = (37.0 * g - n as f32 / 2.0).ceil() as usize + 1;
    let my = ((c - top) * g - n as f32 / 2.0).ceil() as usize + 1;
    let o = (mx as f32 + n as f32 / 2.0, my as f32 + n as f32 / 2.0 - c * g);
    let size = (n + 2 * mx, (o.1 + 27.0 * g).ceil() as usize + 1);
    let mut p = Plan { n, q: (mx, my), size, o, g, face, dark: vec![false; size.0 * size.1], deco: vec![false; size.0 * size.1] };

    let (pw, ph) = (PAW[0].len(), PAW.len());
    let (px, py) = ((n - pw) / 2, (n - ph) / 2);
    let hole = |x: usize, y: usize| x + 1 >= px && x <= px + pw && y + 1 >= py && y <= py + ph;
    // 세 눈(7칸)과 그 둘레 한 칸 — 칸 격자 좌표
    let eyes = [(mx, my), (mx + n - 7, my), (mx, my + n - 7)];
    let near_eye = |x: usize, y: usize, ring: usize| eyes.iter().any(|&(ex, ey)| x + ring >= ex && x < ex + 7 + ring && y + ring >= ey && y < ey + 7 + ring);
    let in_qr = |x: usize, y: usize| x >= mx && x < mx + n && y >= my && y < my + n;
    for y in 0..size.1 {
        for x in 0..size.0 {
            let i = y * size.0 + x;
            if in_qr(x, y) {
                let (cx, cy) = (x - mx, y - my);
                p.dark[i] = cells[cy * n + cx] == qrcode::Color::Dark && !hole(cx, cy) && !near_eye(x, y, 0);
            } else if !near_eye(x, y, 1) {
                // 칸이 테두리에 닿지 않게 조금 넓혀 네 모서리가 다 얼굴 안일 때만. 진짜 칸처럼 반쯤 어둡게(칸 자리로 정한 흩뿌림)
                let (x0, y0, x1, y1) = (x as f32 - 0.3, y as f32 - 0.3, x as f32 + 1.3, y as f32 + 1.3);
                let fits = [(x0, y0), (x1, y0), (x0, y1), (x1, y1)].iter().all(|&c| p.inside(c));
                let mut hsh = (x as u32).wrapping_mul(0x9E37_79B1) ^ (y as u32).wrapping_mul(0x85EB_CA77);
                hsh ^= hsh >> 15;
                hsh = hsh.wrapping_mul(0x2C1B_3C6D);
                hsh ^= hsh >> 13;
                p.deco[i] = fits && hsh & 1 == 1;
                p.dark[i] = p.deco[i];
            }
        }
    }
    // 꾸밈 점이 가득 찬 3×3(눈의 가운데 꼴)을 만들면 그 안의 꾸밈 점 하나를 뺀다 — 가짜 눈으로 읽히지 않게
    for y in 0..size.1.saturating_sub(2) {
        for x in 0..size.0.saturating_sub(2) {
            let win = || (0..9).map(|k| (y + k / 3) * size.0 + x + k % 3);
            if win().all(|i| p.dark[i]) {
                if let Some(i) = win().find(|&i| p.deco[i]) {
                    p.dark[i] = false;
                    p.deco[i] = false;
                }
            }
        }
    }
    Ok(p)
}

/// 둥근 네모(경로 조각)
fn rounded(out: &mut String, x: f32, y: f32, s: f32, r: f32) {
    let l = s - 2.0 * r;
    let _ = write!(out, "M{} {y}h{l}a{r} {r} 0 0 1 {r} {r}v{l}a{r} {r} 0 0 1 -{r} {r}h-{l}a{r} {r} 0 0 1 -{r} -{r}v-{l}a{r} {r} 0 0 1 {r} -{r}z", x + r);
}

/// 짝 주소 → SVG 글. `ear` = 네코 외형의 귀(pointy·round·fold)
pub fn svg(text: &str, ear_kind: &str) -> AppResult<String> {
    let p = plan(text, ear_kind)?;
    let (w, h) = p.size;
    let mut dark = String::new();
    for y in 0..h {
        for x in 0..w {
            if p.dark[y * w + x] {
                let _ = write!(dark, "M{x}.06 {y}.06h.88v.88h-.88z");
            }
        }
    }
    let mut eyes = String::new();
    for (ex, ey) in [(0, 0), (p.n - 7, 0), (0, p.n - 7)] {
        let (x, y) = ((p.q.0 + ex) as f32, (p.q.1 + ey) as f32);
        rounded(&mut eyes, x + 0.06, y + 0.06, 6.88, 2.2);
        rounded(&mut eyes, x + 0.94, y + 0.94, 5.12, 1.4);
        rounded(&mut eyes, x + 2.06, y + 2.06, 2.88, 1.0);
    }
    let (pw, ph) = (PAW[0].len(), PAW.len());
    let (px, py) = (p.q.0 + (p.n - pw) / 2, p.q.1 + (p.n - ph) / 2);
    let mut paw = String::new();
    for (i, part) in b"abcd#".iter().enumerate() {
        let mut d = String::new();
        for (y, row) in PAW.iter().enumerate() {
            for (x, c) in row.bytes().enumerate() {
                if c == *part {
                    let _ = write!(d, "M{}.06 {}.06h.88v.88h-.88z", px + x, py + y);
                }
            }
        }
        let _ = write!(paw, r#"<path d="{d}" style="opacity:var(--paw{i},1)"/>"#);
    }
    // 얼굴: 테두리 색으로 조금 굵게 칠한 위에 흰색으로 다시 칠한다 — 조각이 겹친 안쪽 선은 안 보이고 바깥 한 줄만 남는다
    let face: String = p.face.iter().map(|f| format!(r#"<path d="{}"/>"#, f.d)).collect();
    let line = 1.6 / p.g;
    Ok(format!(
        r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="-1 -1 {} {}"><g transform="translate({} {}) scale({})"><g fill="{LINE}" stroke="{LINE}" stroke-width="{line}" stroke-linejoin="round">{face}</g><g fill="#fff">{face}</g></g><path d="{dark}" fill="{INK}"/><path d="{eyes}" fill="{INK}" fill-rule="evenodd"/><g fill="{LINE}">{paw}</g></svg>"##,
        w + 2, h + 2, p.o.0, p.o.1, p.g
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_qr_sits_inside_the_neko_face_without_fake_eyes() {
        let text = format!("nekodesk://pair?d={}", "x".repeat(400));
        for ear in ["pointy", "round", "fold", "모름"] {
            let p = plan(&text, ear).unwrap();
            let (n, (qx, qy), (w, h)) = (p.n, p.q, p.size);
            // QR 네 모서리 바깥 한 칸까지 얼굴 안이다
            for (x, y) in [(qx - 1, qy - 1), (qx + n + 1, qy - 1), (qx - 1, qy + n + 1), (qx + n + 1, qy + n + 1)] {
                assert!(p.inside((x as f32, y as f32)), "{ear}: ({x},{y})");
            }
            // 꾸밈 점이 있고(얼굴이 점으로 찬다), 꾸밈 점이 낀 3×3 가득 찬 칸 묶음은 없다
            assert!(p.deco.iter().filter(|&&d| d).count() > n * 4, "{ear}");
            for y in 0..h - 2 {
                for x in 0..w - 2 {
                    let win: Vec<usize> = (0..9).map(|k| (y + k / 3) * w + x + k % 3).collect();
                    assert!(!(win.iter().all(|&i| p.dark[i]) && win.iter().any(|&i| p.deco[i])), "{ear}: ({x},{y})");
                }
            }
            // 세 눈 둘레 한 칸에는 꾸밈 점이 없다
            for x in qx - 1..qx + 8 {
                assert!(!p.deco[(qy - 1) * w + x], "{ear}: 왼쪽 위 눈 위");
            }
            for y in qy - 1..qy + 8 {
                assert!(!p.deco[y * w + qx - 1], "{ear}: 왼쪽 위 눈 왼쪽");
            }
        }
        let s = svg(&text, "pointy").unwrap();
        assert_eq!((0..5).filter(|i| s.contains(&format!("var(--paw{i},1)"))).count(), 5);
    }
}
