//! 마당 캣타워(docs/neko-screen-mode.md §8 2단계 '창 위에 올라앉기'): 다른 앱의 보통 창 윗변을 발판(tops), 옆면을
//! 벽(walls), 아래쪽 면을 매달릴 곳(bottoms — 털실 줄을 거는 면)으로 만들어 화면 창 엔진에 넘긴다(`setPerches`). 창 위치·크기만 쓴다 —
//! 이름·내용은 안 읽어 새 권한이 없다.
//!
//! - 창 목록은 앞에서부터(CGWindowListCopyWindowInfo, 화면에 있는 보통 창 layer 0 과 떠 있는 창 layer 3). 최소화·다른
//!   Space 창은 목록에 없다. 이 앱의 투명 창(화면 창·선물 창·빠른 질문·글로우·캡처 막 — 모두 layer 0 이 아니다)은 빼고,
//!   이 앱 메인 창·설정 창은 발판이다(사용자).
//! - 발판·벽·아래쪽 면은 앞 창에 가리지 않은 구간만. 전체화면 창·아주 작은 창은 발판이 아니다(앞 창으로 가리기는 한다).
//! - 좌표는 고양이가 있는 모니터(화면 창) 왼쪽 위 기준 포인트 = 엔진 세계 좌표.
//!
//! 순수 계산(`perches`·`ride`)만 여기 있고, 언제 읽고 보낼지는 neko_screen.rs 폴러가 정한다. 올라탄 창이 움직이면 고양이도 같이
//! 옮겨 타고 가고, 너무 빠르면 떨어진다(사용자 결정 2026-12-09 — 예전엔 움직이면 늘 떨어뜨렸다).

use serde::Serialize;

/// 창 하나(전역 좌표 x, y, w, h). `perch`: 발판·벽이 될 수 있는 창(아니면 가리기만 한다).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Win {
    pub id: u32,
    pub rect: [f64; 4],
    pub perch: bool,
}

/// 창 윗변 중 보이는 구간. id = "<창 번호>:t<k>"
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Top {
    pub id: String,
    pub win: u32,
    pub x0: f64,
    pub x1: f64,
    pub y: f64,
}

/// 창 옆면 중 보이는 구간. face: 고양이가 타는 쪽(창 왼쪽 옆면은 "left" — 왼쪽 밖에서 붙는다)
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Wall {
    pub id: String,
    pub win: u32,
    pub x: f64,
    pub y0: f64,
    pub y1: f64,
    pub face: &'static str,
}

/// 창 아래쪽 면 중 보이는 구간. id = "<창 번호>:b<k>"(윗변 ':t'·옆면 ':l'·':r' 과 안 겹친다). y = 창 아래 끝 높이(모니터 위 끝이 0).
/// 바닥까지 닿은 창(아래 끝이 바닥 이상)은 없다 — 엔진이 이걸 받으면(`bottoms` 키) 옆면에서 어림하던 것을 완전히 버리고 이것만 쓴다
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Bottom {
    pub id: String,
    pub win: u32,
    pub x0: f64,
    pub x1: f64,
    pub y: f64,
}

/// 엔진 `setPerches` 에 그대로. partial: 그 창(번호) 항목만 갈아 끼운다(올라탄 창이 움직일 때). 없으면 전체 교체.
/// bottoms 는 빈 배열이어도 늘 보낸다(키가 있어야 엔진이 어림을 버린다 — 어떤 때는 보내고 어떤 때는 안 보내면 어림과 진짜가 번갈아 나온다).
/// ride: 올라탄 창이 움직였고 고양이가 버틸 만하면 그 창이 옮겨 간 만큼 — 엔진이 고양이를 같이 옮긴다. 없는데 움직였으면 떨어진다
#[derive(Serialize, Clone, Debug, PartialEq, Default)]
pub struct Perches {
    pub tops: Vec<Top>,
    pub walls: Vec<Wall>,
    pub bottoms: Vec<Bottom>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub partial: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ride: Option<Ride>,
}

impl Perches {
    /// 올라탄 창(win)이 움직였다: 지난번 보낸 값에서 그 창 것(윗변·옆면·아래쪽 면)만 새 값으로 갈아 끼운다(엔진 `partial` 과 같은 규칙) —
    /// 지난번 값이 바뀐 걸 알아채는 비교(`perches_sent`)가 엔진이 가진 값과 같게 남도록
    pub fn replace_win(&mut self, win: u32, new: &Perches) {
        self.tops.retain(|t| t.win != win);
        self.walls.retain(|t| t.win != win);
        self.bottoms.retain(|t| t.win != win);
        self.tops.extend(new.tops.iter().cloned());
        self.walls.extend(new.walls.iter().cloned());
        self.bottoms.extend(new.bottoms.iter().cloned());
    }
}

/// 올라탄 창(win)이 옮겨 간 만큼(pt). 고양이도 그만큼 옮겨 타고 간다
#[derive(Serialize, Clone, Copy, Debug, PartialEq)]
pub struct Ride {
    pub win: u32,
    pub dx: f64,
    pub dy: f64,
}

/// 올라탄 창이 이보다 빨리(pt/초) 움직이면 고양이가 못 버티고 떨어진다(사용자 결정 2026-12-09). 실기에서 고칠 값 — 1512pt 화면을
/// 0.75초에 가로지르는 빠르기다. 보통 끌기(초당 수백 pt)는 타고 간다
pub const RIDE_MAX: f64 = 2000.0;

/// 올라탄 창이 `old` → `new`(전역 x, y, w, h)로 `dt` 초 만에 바뀌었다. 고양이를 옮길 만큼과 빠르기(pt/초 — 지난 빠르기 `prev` 와
/// 반씩 섞는다: 읽는 틈에 창이 두 번 옮겨져 한 번 튄 값으로 떨어뜨리지 않게. 막 움직이기 시작했으면 None).
/// 크기가 그대로면 창을 옮긴 것 — x·y 둘 다. 크기가 바뀌었으면(창 크기 바꾸기) 윗변 높이만 따라간다 — 왼쪽 끝을 끌어도 윗변 위
/// 고양이 자리는 그대로다. 빠르기가 RIDE_MAX 를 넘으면 ride 없음(엔진이 떨어뜨린다)
pub fn ride(win: u32, old: [f64; 4], new: [f64; 4], dt: f64, prev: Option<f64>) -> (Option<Ride>, f64) {
    let same = (old[2] - new[2]).abs() < 0.5 && (old[3] - new[3]).abs() < 0.5;
    let (dx, dy) = (if same { new[0] - old[0] } else { 0.0 }, new[1] - old[1]);
    let now = dx.hypot(dy) / dt.max(0.008);
    let speed = prev.map_or(now, |p| (p + now) / 2.0);
    ((speed <= RIDE_MAX).then_some(Ride { win, dx, dy }), speed)
}

/// 이보다 짧은 발판·벽 조각은 버린다. 엔진은 폭 44(S)부터 올라선다(배율 0.35 면 15px) — 그보다 넉넉히 낮게 두고 엔진이 거른다.
/// 아래쪽 면도 같은 값(엔진이 줄을 거는 자리를 구간을 따라 고르니, 짧은 조각은 걸 자리가 없어 엔진이 거른다)
const MIN_TOP: f64 = 15.0;
const MIN_WALL: f64 = 40.0;
/// 이보다 작은 창은 발판이 아니다(툴팁 따위). 설 수 있는지는 엔진이 몸 크기로 본다 — 작은 스티커 메모도 넘긴다
const MIN_W: f64 = 15.0;
const MIN_H: f64 = 30.0;

/// 구간 [a, b] 에서 가리는 구간들을 뺀 나머지(차례대로)
fn visible(a: f64, b: f64, covers: impl Iterator<Item = (f64, f64)>) -> Vec<(f64, f64)> {
    let mut out = vec![(a, b)];
    for (c0, c1) in covers {
        out = out
            .into_iter()
            .flat_map(|(s, e)| {
                if c1 <= s || c0 >= e {
                    vec![(s, e)]
                } else {
                    [(s, c0.min(e)), (c1.max(s), e)].into_iter().filter(|(p, q)| q > p).collect()
                }
            })
            .collect();
    }
    out
}

/// 창이 그 모니터 전체를 덮는가(전체화면)
pub fn full(r: [f64; 4], m: [f64; 4]) -> bool {
    r[0] <= m[0] + 0.5 && r[1] <= m[1] + 0.5 && r[0] + r[2] >= m[0] + m[2] - 0.5 && r[1] + r[3] >= m[1] + m[3] - 0.5
}

/// 앞에서부터 놓인 창들(`wins`)로 모니터 `mon`(전역 x, y, w, h)의 발판·벽. `ground` 는 화면 창 좌표의 바닥(이보다 아래는
/// 안 쓴다). `only`: 그 창 것만(올라탄 창이 움직였을 때, 가리기는 다른 창 그대로)
pub fn perches(wins: &[Win], mon: [f64; 4], ground: f64, only: Option<u32>) -> Perches {
    explain(wins, mon, ground, only).0
}

/// `perches` 와 함께 창마다 발판·벽·아래쪽 면이 하나도 없는 까닭(있으면 None). 개발 빌드 표시용
pub fn explain(wins: &[Win], mon: [f64; 4], ground: f64, only: Option<u32>) -> (Perches, Vec<Option<&'static str>>) {
    let [mx, my, mw, mh] = mon;
    let mut p = Perches { partial: only, ..Default::default() };
    let mut why = Vec::with_capacity(wins.len());
    for (i, w) in wins.iter().enumerate() {
        let [x, y, ww, h] = w.rect;
        let skip = if !w.perch {
            Some("발판 아님")
        } else if ww < MIN_W || h < MIN_H {
            Some("너무 작음")
        } else if full(w.rect, mon) {
            Some("전체화면")
        } else if x + ww <= mx || x >= mx + mw || y + h <= my || y >= my + mh {
            Some("다른 모니터")
        } else {
            None
        };
        if skip.is_some() || only.is_some_and(|o| o != w.id) {
            why.push(skip);
            continue;
        }
        let n = (p.tops.len(), p.walls.len(), p.bottoms.len());
        let front = &wins[..i];
        // 윗변: 그 높이를 앞 창이 덮는 구간을 빼고, 모니터 폭 안으로
        let (top, bottom) = (y - my, ground);
        if top > 0.0 && top < bottom {
            let covers = front.iter().filter(|o| o.rect[1] <= y && o.rect[1] + o.rect[3] > y).map(|o| (o.rect[0], o.rect[0] + o.rect[2]));
            for (k, (a, b)) in visible(x.max(mx), (x + ww).min(mx + mw), covers).into_iter().filter(|(a, b)| b - a >= MIN_TOP).enumerate() {
                p.tops.push(Top { id: format!("{}:t{k}", w.id), win: w.id, x0: a - mx, x1: b - mx, y: top });
            }
        }
        // 아래쪽 면: 아래 끝 높이를 앞 창이 덮는 구간을 빼고, 모니터 폭 안으로. 아래 끝이 모니터 위 끝 위이거나 바닥 이상이면(바닥까지 닿은 창) 없다
        let (edge_y, bot) = (y + h, y + h - my);
        if bot > 0.0 && bot < ground {
            let covers = front.iter().filter(|o| o.rect[1] <= edge_y && o.rect[1] + o.rect[3] > edge_y).map(|o| (o.rect[0], o.rect[0] + o.rect[2]));
            for (k, (a, b)) in visible(x.max(mx), (x + ww).min(mx + mw), covers).into_iter().filter(|(a, b)| b - a >= MIN_TOP).enumerate() {
                p.bottoms.push(Bottom { id: format!("{}:b{k}", w.id), win: w.id, x0: a - mx, x1: b - mx, y: bot });
            }
        }
        // 옆면: 그 x 를 앞 창이 덮는 높이를 빼고, 모니터 위 끝 ~ 바닥 사이로
        for (face, ex) in [("left", x), ("right", x + ww)] {
            if ex <= mx || ex >= mx + mw {
                continue;
            }
            let covers = front.iter().filter(|o| o.rect[0] <= ex && o.rect[0] + o.rect[2] >= ex).map(|o| (o.rect[1], o.rect[1] + o.rect[3]));
            let (a, b) = (y.max(my), (y + h).min(my + ground));
            for (k, (s, e)) in visible(a, b, covers).into_iter().filter(|(s, e)| e - s >= MIN_WALL).enumerate() {
                let tag = if face == "left" { 'l' } else { 'r' };
                p.walls.push(Wall { id: format!("{}:{tag}{k}", w.id), win: w.id, x: ex - mx, y0: s - my, y1: e - my, face });
            }
        }
        let none = (p.tops.len(), p.walls.len(), p.bottoms.len()) == n;
        why.push(none.then_some(if y - my >= ground { "바닥 아래" } else { "앞 창에 가림" }));
    }
    (p, why)
}

pub(crate) mod macos {
    use crate::quick::macos::ns_string;
    use objc2::msg_send;
    use objc2::runtime::AnyObject;
    use std::ffi::{c_void, CStr};

    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        fn CGWindowListCopyWindowInfo(option: u32, relative_to: u32) -> *const c_void;
    }
    #[link(name = "CoreFoundation", kind = "framework")]
    extern "C" {
        fn CFRelease(cf: *const c_void);
    }
    /// kCGWindowListOptionIncludingWindow: 그 창 하나만
    const INCLUDING_WINDOW: u32 = 1 << 3;
    const ON_SCREEN_ONLY: u32 = 1 << 0;
    const EXCLUDE_DESKTOP: u32 = 1 << 4;
    /// 보통 창(0)과 떠 있는 창(3, NSFloatingWindowLevel — '항상 위' 스티커 메모 등)
    const LAYERS: [f64; 2] = [0.0, 3.0];

    /// 목록의 창 하나. owner 는 개발 빌드 표시에만 쓴다(앱 이름 — 창 제목은 안 읽는다)
    pub struct Listed {
        pub id: u32,
        pub layer: i32,
        pub owner: String,
        pub rect: [f64; 4],
    }

    /// 화면에 있는 보통·떠 있는 창, 앞에서부터. 이 앱 창 중 보통 창(layer 0: 메인·설정 창)만 남긴다 — 투명 창(화면 창·
    /// 선물 창·빠른 질문·글로우·캡처 막)은 모두 layer 0 이 아니어서 빠진다. 아무 스레드에서나.
    pub unsafe fn windows() -> Vec<Listed> {
        let list = CGWindowListCopyWindowInfo(ON_SCREEN_ONLY | EXCLUDE_DESKTOP, 0);
        if list.is_null() {
            return vec![];
        }
        let me = std::process::id() as f64;
        let array = list as *mut AnyObject;
        let count: usize = msg_send![array, count];
        let mut out = Vec::new();
        for i in 0..count {
            let info: *mut AnyObject = msg_send![array, objectAtIndex: i];
            let (Some(layer), Some(id)) = (num(info, c"kCGWindowLayer"), num(info, c"kCGWindowNumber")) else { continue };
            let own = num(info, c"kCGWindowOwnerPID") == Some(me);
            if !LAYERS.contains(&layer) || (own && layer != 0.0) || num(info, c"kCGWindowAlpha").unwrap_or(1.0) <= 0.0 {
                continue;
            }
            let bounds: *mut AnyObject = msg_send![info, objectForKey: ns_string(c"kCGWindowBounds")];
            if bounds.is_null() {
                continue;
            }
            let (Some(x), Some(y), Some(w), Some(h)) = (num(bounds, c"X"), num(bounds, c"Y"), num(bounds, c"Width"), num(bounds, c"Height")) else {
                continue;
            };
            let owner = if cfg!(debug_assertions) {
                let o: *mut AnyObject = msg_send![info, objectForKey: ns_string(c"kCGWindowOwnerName")];
                crate::quick::macos::to_rust(o).unwrap_or_default()
            } else {
                String::new()
            };
            out.push(Listed { id: id as u32, layer: layer as i32, owner, rect: [x, y, w, h] });
        }
        CFRelease(list);
        out
    }

    unsafe fn num(dict: *mut AnyObject, key: &CStr) -> Option<f64> {
        let v: *mut AnyObject = msg_send![dict, objectForKey: ns_string(key)];
        (!v.is_null()).then(|| msg_send![v, doubleValue])
    }

    /// 창 하나를 따로 읽은 것
    #[derive(Clone, Copy, Debug, PartialEq)]
    pub enum Seen {
        /// 화면에 있다(전역 x, y, w, h)
        At([f64; 4]),
        /// 있지만 화면에 없다(최소화·다른 Space — CGWindowList 로는 둘을 못 가른다)
        Off,
        /// 닫혔다(목록에 아예 없다)
        Gone,
    }

    /// 창 하나가 어디 있나. 아무 스레드에서나.
    pub unsafe fn window_seen(id: u32) -> Seen {
        let list = CGWindowListCopyWindowInfo(INCLUDING_WINDOW, id);
        if list.is_null() {
            return Seen::Off; // 못 읽었다 — 닫혔다고 하지 않는다
        }
        let array = list as *mut AnyObject;
        let count: usize = msg_send![array, count];
        let out = if count == 0 {
            Seen::Gone
        } else {
            let info: *mut AnyObject = msg_send![array, objectAtIndex: 0usize];
            let bounds: *mut AnyObject = msg_send![info, objectForKey: ns_string(c"kCGWindowBounds")];
            let rect = (num(info, c"kCGWindowIsOnscreen").unwrap_or(1.0) != 0.0 && !bounds.is_null())
                .then(|| Some([num(bounds, c"X")?, num(bounds, c"Y")?, num(bounds, c"Width")?, num(bounds, c"Height")?]))
                .flatten();
            rect.map_or(Seen::Off, Seen::At)
        };
        CFRelease(list);
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const MON: [f64; 4] = [0.0, 0.0, 1512.0, 982.0];
    const W: fn(u32, [f64; 4]) -> Win = |id, rect| Win { id, rect, perch: true };

    #[test]
    fn a_lone_window_gives_its_top_and_both_sides() {
        let p = perches(&[W(7, [100.0, 300.0, 600.0, 400.0])], MON, 912.0, None);
        assert_eq!(p.tops, [Top { id: "7:t0".into(), win: 7, x0: 100.0, x1: 700.0, y: 300.0 }]);
        assert_eq!(p.walls.iter().map(|w| (w.face, w.x, w.y0, w.y1)).collect::<Vec<_>>(), [("left", 100.0, 300.0, 700.0), ("right", 700.0, 300.0, 700.0)]);
        assert_eq!(p.partial, None);
    }

    #[test]
    fn front_windows_cut_tops_and_sides() {
        // 앞 창(9)이 뒤 창(7) 윗변 가운데와 오른쪽 옆면 위쪽을 덮는다
        let front = W(9, [300.0, 200.0, 500.0, 300.0]);
        let back = W(7, [100.0, 300.0, 600.0, 400.0]);
        let p = perches(&[front, back], MON, 912.0, None);
        let tops: Vec<_> = p.tops.iter().filter(|t| t.win == 7).map(|t| (t.id.as_str(), t.x0, t.x1)).collect();
        assert_eq!(tops, [("7:t0", 100.0, 300.0)]); // 300~700 은 가렸다(700 끝은 앞 창 오른쪽 800 안)
        let right: Vec<_> = p.walls.iter().filter(|w| w.win == 7 && w.face == "right").map(|w| (w.y0, w.y1)).collect();
        assert_eq!(right, [(500.0, 700.0)]); // 300~500 은 앞 창 안
        // 앞 창은 다 보인다
        assert_eq!(p.tops.iter().filter(|t| t.win == 9).count(), 1);
    }

    #[test]
    fn skips_own_full_tiny_and_offscreen_parts() {
        let own = Win { id: 1, rect: [100.0, 300.0, 600.0, 400.0], perch: false };
        let full = W(2, MON);
        let tiny = W(3, [10.0, 10.0, 30.0, 20.0]);
        // 다른 모니터에 걸친 창: 이 모니터 안 부분만, 좌표는 모니터 기준
        let wide = W(4, [1300.0, 500.0, 800.0, 300.0]);
        let p = perches(&[own, tiny, wide], MON, 912.0, None);
        assert!(p.tops.iter().all(|t| t.win == 4) && p.walls.iter().all(|w| w.win == 4));
        assert_eq!((p.tops[0].x0, p.tops[0].x1), (1300.0, 1512.0));
        assert_eq!(p.walls.iter().map(|w| w.face).collect::<Vec<_>>(), ["left"]); // 오른쪽 옆면은 모니터 밖
        assert!(perches(&[full], MON, 912.0, None).tops.is_empty());
        // 이 앱 창은 발판은 아니어도 뒤 창을 가린다
        let back = W(5, [50.0, 300.0, 800.0, 400.0]);
        assert_eq!(perches(&[own, back], MON, 912.0, None).tops.iter().map(|t| (t.x0, t.x1)).collect::<Vec<_>>(), [(50.0, 100.0), (700.0, 850.0)]);
    }

    #[test]
    fn explains_why_a_window_gives_nothing() {
        let front = W(9, [0.0, 100.0, 1000.0, 800.0]);
        let hidden = W(7, [100.0, 300.0, 600.0, 400.0]); // 앞 창 안에 쏙
        let tiny = W(3, [10.0, 10.0, 30.0, 20.0]);
        let sticky = W(4, [1100.0, 400.0, 53.0, 48.0]); // 작은 스티커 메모도 발판
        let (p, why) = explain(&[front, hidden, tiny, sticky], MON, 912.0, None);
        assert_eq!(why, [None, Some("앞 창에 가림"), Some("너무 작음"), None]);
        assert!(p.tops.iter().any(|t| t.win == 4));
    }

    #[test]
    fn walls_stop_at_the_floor_and_tops_below_it_are_dropped() {
        let p = perches(&[W(7, [100.0, 700.0, 300.0, 400.0])], MON, 912.0, None);
        assert_eq!(p.walls[0].y1, 912.0);
        assert!(perches(&[W(8, [100.0, 950.0, 300.0, 200.0])], MON, 912.0, None).tops.is_empty());
    }

    /// 아래쪽 면(털실 줄을 거는 면): (창 번호, 구간 x0~x1, 높이 y) 목록
    fn bots(p: &Perches) -> Vec<(u32, f64, f64, f64)> {
        p.bottoms.iter().map(|b| (b.win, b.x0, b.x1, b.y)).collect()
    }

    #[test]
    fn a_lone_window_gives_its_whole_bottom_face() {
        let p = perches(&[W(7, [100.0, 300.0, 600.0, 400.0])], MON, 912.0, None);
        assert_eq!(p.bottoms, [Bottom { id: "7:b0".into(), win: 7, x0: 100.0, x1: 700.0, y: 700.0 }]);
        // 윗변·옆면과 번호가 안 겹친다
        let ids: Vec<&str> = p.tops.iter().map(|t| t.id.as_str()).chain(p.walls.iter().map(|w| w.id.as_str())).chain(p.bottoms.iter().map(|b| b.id.as_str())).collect();
        assert_eq!(ids.len(), ids.iter().collect::<std::collections::HashSet<_>>().len());
    }

    #[test]
    fn a_front_window_cuts_the_bottom_face_where_it_covers_that_height() {
        // 앞 창(9)이 뒤 창(7) 아래 끝(700) 높이의 300~800 을 덮는다 → 100~300 만 보인다
        let front = W(9, [300.0, 500.0, 500.0, 300.0]);
        let back = W(7, [100.0, 300.0, 600.0, 400.0]);
        let p = perches(&[front, back], MON, 912.0, None);
        assert_eq!(bots(&p).into_iter().filter(|b| b.0 == 7).collect::<Vec<_>>(), [(7, 100.0, 300.0, 700.0)]);
        // 앞 창 자신의 아래쪽 면(800)은 다 보인다
        assert_eq!(bots(&p).into_iter().filter(|b| b.0 == 9).collect::<Vec<_>>(), [(9, 300.0, 800.0, 800.0)]);
        // 가운데를 덮으면 양쪽 두 조각(id 번호가 이어진다)
        let mid = W(9, [300.0, 500.0, 200.0, 300.0]);
        let p = perches(&[mid, back], MON, 912.0, None);
        let ids: Vec<_> = p.bottoms.iter().filter(|b| b.win == 7).map(|b| (b.id.as_str(), b.x0, b.x1)).collect();
        assert_eq!(ids, [("7:b0", 100.0, 300.0), ("7:b1", 500.0, 700.0)]);
    }

    #[test]
    fn a_front_window_covering_it_all_hides_the_bottom_face() {
        let front = W(9, [0.0, 100.0, 1000.0, 800.0]);
        let hidden = W(7, [100.0, 300.0, 600.0, 400.0]);
        assert!(bots(&perches(&[front, hidden], MON, 912.0, None)).iter().all(|b| b.0 == 9));
        // 앞 창이 그 높이를 지나지 않으면(아래 끝 높이에서 끝나거나 그 아래에서 시작) 안 가린다
        let ends_at = W(9, [300.0, 400.0, 400.0, 300.0]); // 400~700: 아래 끝 700 은 안 덮는다(끝점 제외)
        let starts_below = W(8, [300.0, 710.0, 400.0, 100.0]);
        let p = perches(&[ends_at, starts_below, hidden], MON, 912.0, None);
        assert_eq!(bots(&p).into_iter().filter(|b| b.0 == 7).collect::<Vec<_>>(), [(7, 100.0, 700.0, 700.0)]);
    }

    #[test]
    fn a_window_reaching_the_floor_has_no_bottom_face() {
        assert!(perches(&[W(7, [100.0, 700.0, 300.0, 400.0])], MON, 912.0, None).bottoms.is_empty()); // 아래 끝 1100: 바닥 밑
        assert!(perches(&[W(7, [100.0, 512.0, 300.0, 400.0])], MON, 912.0, None).bottoms.is_empty()); // 아래 끝이 바닥과 같다
        assert_eq!(perches(&[W(7, [100.0, 511.0, 300.0, 400.0])], MON, 912.0, None).bottoms.len(), 1); // 바닥 위 1pt
    }

    #[test]
    fn own_full_tiny_and_other_monitor_windows_give_no_bottom_face() {
        let own = Win { id: 1, rect: [100.0, 300.0, 600.0, 400.0], perch: false };
        let full = W(2, MON);
        let tiny = W(3, [10.0, 10.0, 30.0, 20.0]);
        let elsewhere = W(4, [1600.0, 300.0, 600.0, 400.0]); // 모니터 오른쪽 밖
        assert!(perches(&[own, full, tiny, elsewhere], MON, 912.0, None).bottoms.is_empty());
        // 이 앱 창(발판 아님)은 뒤 창의 아래쪽 면을 가리기는 한다(그 높이를 지나는 창)
        let cover = Win { id: 1, rect: [100.0, 500.0, 600.0, 400.0], perch: false };
        let back = W(5, [50.0, 300.0, 800.0, 400.0]);
        assert_eq!(bots(&perches(&[cover, back], MON, 912.0, None)), [(5, 50.0, 100.0, 700.0), (5, 700.0, 850.0, 700.0)]);
        // 다른 모니터에 걸친 창은 이 모니터 안 부분만, 좌표는 모니터 기준
        let wide = W(6, [1300.0, 300.0, 800.0, 400.0]);
        assert_eq!(bots(&perches(&[wide], MON, 912.0, None)), [(6, 1300.0, 1512.0, 700.0)]);
        // 너무 짧은 조각(MIN_TOP 미만)은 버린다
        let sliver = W(7, [1500.0, 300.0, 600.0, 400.0]);
        assert!(perches(&[sliver], MON, 912.0, None).bottoms.is_empty());
    }

    #[test]
    fn a_window_poking_above_the_monitor_still_gives_its_bottom_face() {
        let p = perches(&[W(7, [100.0, -100.0, 400.0, 500.0])], MON, 912.0, None);
        assert!(p.tops.is_empty());
        assert_eq!(bots(&p), [(7, 100.0, 500.0, 400.0)]);
        // 아래 끝도 모니터 위 끝 위면 없다
        assert!(perches(&[W(8, [100.0, -600.0, 400.0, 500.0])], MON, 912.0, None).bottoms.is_empty());
    }

    #[test]
    fn partial_gives_only_that_windows_bottom_face_but_others_still_cover() {
        let a = W(7, [100.0, 300.0, 600.0, 400.0]);
        let b = W(8, [300.0, 500.0, 500.0, 300.0]); // 7 의 아래 끝 높이를 덮는다
        let p = perches(&[b, a], MON, 912.0, Some(7));
        assert_eq!(p.partial, Some(7));
        assert_eq!(bots(&p), [(7, 100.0, 300.0, 700.0)]);
        let p = perches(&[b, a], MON, 912.0, Some(8));
        assert_eq!(bots(&p), [(8, 300.0, 800.0, 800.0)]);
        // 없는 창 번호면 빈 목록(그래도 키는 보낸다)
        assert!(perches(&[b, a], MON, 912.0, Some(99)).bottoms.is_empty());
    }

    #[test]
    fn the_bottoms_key_is_always_sent_even_when_empty_and_a_window_with_only_a_bottom_is_not_hidden() {
        // 키가 있어야 엔진이 옆면 어림을 버린다 — 빈 값도 늘 보낸다(윗변·옆면과 달리 건너뛰지 않는다)
        let v = serde_json::to_value(Perches::default()).unwrap();
        assert_eq!(v["bottoms"], serde_json::json!([]));
        assert!(v.get("partial").is_none() && v.get("ride").is_none());
        let p = perches(&[W(7, [100.0, 300.0, 600.0, 400.0])], MON, 912.0, None);
        let v = serde_json::to_value(&p).unwrap();
        assert_eq!(v["bottoms"][0], serde_json::json!({ "id": "7:b0", "win": 7, "x0": 100.0, "x1": 700.0, "y": 700.0 }));
        // 윗변·옆면이 다 가려도 아래쪽 면이 보이면 "앞 창에 가림" 이 아니다
        let front = W(9, [0.0, 250.0, 1000.0, 300.0]); // 250~550: 7 의 윗변(300)·옆면 위쪽을 덮는다
        let back = W(7, [100.0, 300.0, 600.0, 250.0]); // 아래 끝 550 — 앞 창 아래 끝과 같아 안 덮인다
        let (p, why) = explain(&[front, back], MON, 912.0, None);
        assert!(p.bottoms.iter().any(|b| b.win == 7));
        assert_eq!(why[1], None);
    }

    #[test]
    fn a_change_only_in_the_bottom_face_is_still_a_change_and_replace_win_keeps_the_sent_copy_like_the_engine() {
        // 앞 창이 뒤 창 아래 끝 높이의 한가운데만 덮는다(윗변·옆면은 그대로) — 아래쪽 면만 달라져도 다시 보내야 한다
        let back = W(7, [100.0, 300.0, 600.0, 400.0]);
        let (alone, covered) = (perches(&[back], MON, 912.0, None), perches(&[W(9, [350.0, 650.0, 100.0, 100.0]), back], MON, 912.0, None));
        let seven = |p: &Perches| Perches { tops: p.tops.iter().filter(|t| t.win == 7).cloned().collect(), walls: p.walls.iter().filter(|t| t.win == 7).cloned().collect(), ..Default::default() };
        assert_eq!(seven(&alone), seven(&covered)); // 7 의 윗변·옆면은 같다
        assert_ne!(alone.bottoms, covered.bottoms);
        assert_ne!(alone, covered);
        // 올라탄 창(7)이 움직이면 지난번 값에서 7 것만 갈아 끼운다(다른 창 것은 그대로)
        let other = W(8, [800.0, 200.0, 300.0, 200.0]);
        let mut sent = perches(&[other, back], MON, 912.0, None);
        let moved = W(7, [120.0, 340.0, 600.0, 400.0]);
        let part = perches(&[other, moved], MON, 912.0, Some(7));
        sent.replace_win(7, &part);
        assert_eq!(bots(&sent).into_iter().filter(|b| b.0 == 8).count(), 1);
        assert_eq!(bots(&sent).into_iter().filter(|b| b.0 == 7).collect::<Vec<_>>(), [(7, 120.0, 720.0, 740.0)]);
        assert_eq!(sent.tops.iter().filter(|t| t.win == 7).map(|t| (t.x0, t.y)).collect::<Vec<_>>(), [(120.0, 340.0)]);
        // 전체를 다시 읽은 값과 같다(보낸 값 비교가 어긋나지 않는다)
        let full = perches(&[other, moved], MON, 912.0, None);
        let key = |p: &Perches| (p.tops.iter().map(|t| t.id.clone()).collect::<std::collections::BTreeSet<_>>(), p.walls.iter().map(|t| t.id.clone()).collect::<std::collections::BTreeSet<_>>(), p.bottoms.iter().map(|t| (t.id.clone(), t.x0 as i64, t.x1 as i64, t.y as i64)).collect::<std::collections::BTreeSet<_>>());
        assert_eq!(key(&sent), key(&full));
    }

    #[test]
    fn a_moved_window_carries_the_cat_and_a_resized_one_only_lifts_it() {
        let old = [100.0, 300.0, 600.0, 400.0];
        let (r, v) = ride(7, old, [130.0, 260.0, 600.0, 400.0], 0.05, None);
        assert_eq!(r, Some(Ride { win: 7, dx: 30.0, dy: -40.0 }));
        assert!((v - 1000.0).abs() < 1e-9);
        // 위 가장자리·왼쪽 끝을 끌어 크기를 바꿈: 윗변 높이만
        assert_eq!(ride(7, old, [80.0, 280.0, 620.0, 420.0], 0.05, None).0, Some(Ride { win: 7, dx: 0.0, dy: -20.0 }));
        // 오른쪽 끝만: 옮길 것 없음(엔진은 발 밑만 본다)
        assert_eq!(ride(7, old, [100.0, 300.0, 700.0, 400.0], 0.05, None).0, Some(Ride { win: 7, dx: 0.0, dy: 0.0 }));
    }

    #[test]
    fn too_fast_drops_but_one_spike_does_not() {
        let old = [100.0, 300.0, 600.0, 400.0];
        let to = |dx: f64| [100.0 + dx, 300.0, 600.0, 400.0];
        // 16ms 에 40pt = 2500pt/초: 처음부터 그 빠르기면 떨어진다
        assert_eq!(ride(7, old, to(40.0), 0.016, None).0, None);
        // 1000pt/초로 끌다 한 번만 두 배로 튀면(창이 두 번 옮겨짐) 섞어서 1500 — 버틴다
        let (r, v) = ride(7, old, to(32.0), 0.016, Some(1000.0));
        assert!(r.is_some() && (v - 1500.0).abs() < 1e-9);
        // 계속 빠르면 떨어진다
        assert_eq!(ride(7, old, to(48.0), 0.016, Some(v)).0, None);
        // 한도는 실기에서 고칠 값 하나
        let at = RIDE_MAX * 0.016;
        assert!(ride(7, old, to(at - 1.0), 0.016, None).0.is_some() && ride(7, old, to(at + 1.0), 0.016, None).0.is_none());
    }

    #[test]
    fn a_monitor_off_the_origin_uses_its_own_coords_and_partial_keeps_one_window() {
        let right = [1512.0, -96.0, 1920.0, 1080.0];
        let a = W(7, [1612.0, 104.0, 400.0, 300.0]);
        let b = W(8, [2000.0, 404.0, 400.0, 300.0]);
        let p = perches(&[a, b], right, 1000.0, Some(8));
        assert_eq!(p.partial, Some(8));
        assert_eq!(p.tops.iter().map(|t| (t.win, t.x0, t.y)).collect::<Vec<_>>(), [(8, 488.0, 500.0)]);
        assert!(p.walls.iter().all(|w| w.win == 8));
    }
}


