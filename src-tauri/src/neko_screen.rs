//! 네코 '모니터 화면' 자리(docs/neko-screen-mode.md). 고양이가 있는 모니터 전체를 덮는 투명 창 하나에
//! 네코가 산다. 평소엔 클릭이 뒤로 지나가고, 고양이 위에서만 받는다.
//!
//! - 창: 키 창이 못 되는 패널이다 — 고양이를 눌러도 치던 앱의 키보드를 뺏지 않는다. 패널로 바꾼
//!   창은 닫으면 앱이 죽어서(capture.rs 머리말) 숨기기만 한다.
//! - 커서: 폴러가 33ms 마다 읽어 화면 창에 보낸다(`neko-screen-cursor`). 고양이 위인지는 화면 창이
//!   엔진 hit 로 보고 `neko_screen_catch` 로 알린다. 클릭 통과는 여기서만 바꾼다(`wants_clicks`).
//! - 2초마다: 모니터 목록과 바닥(Dock 위), 잠금·잠자기·화면 보호기, 전체화면 영상.
//! - 여러 모니터(§8 3단계): 창은 하나다. 고양이를 잡고 다른 모니터로 끌거나, 커서가 다른 모니터에
//!   한동안 있어 고양이가 걸어 나가면 창을 그 모니터로 옮기고 세계를 옮기라고 알린다(`neko-screen-moved`).
//!
//! - 마당 선물(§8-1): 모니터마다(고양이가 있는 모니터도) 선물 창 하나가 그 모니터의 선물을 그리고 직접 받는다
//!   (끌기·'정리'). 선물 창은 그린 선물 칸을 알려 두고(`neko_decor_boxes`), 커서가 그 안일 때만 클릭을 받는다.
//!   고양이 창이 같은 모니터의 선물 창보다 한 층 위다.
//! - 액자 창(0.1.32, 사용자: 액자는 다른 창 뒤로): 모니터마다 벽에 건 것(액자)만 그리는 창이 하나 더 있다. 바탕화면 아이콘 바로
//!   위·보통 앱 창 아래 층이라 앱 창을 그 위로 끌면 가려진다(바탕화면에 붙은 그림처럼). 아이콘보다 아래면 Finder 바탕화면 창이 클릭을
//!   다 가져가 못 끈다. 클릭은 선물 창과 같은 길(칸을 알리고 그 안일 때만 받는다 — 앱 창이 덮고 있으면 창 서버가 앱 창에 준다).
//!   끄는 동안만 선물 창 층으로 올린다(`neko_wall_lift`).
//!
//! 전역 좌표는 포인트, 주 모니터 왼쪽 위가 0,0(capture.rs 와 같다). 화면 창에 보내는 좌표는 창(=고양이가
//! 있는 모니터) 왼쪽 위 기준이다.

use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicU8, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

use crate::capture::on_main;
use crate::error::AppError;
use crate::neko_perch::{explain, perches, Perches, Ride, Win};

const LABEL: &str = "neko-screen";
/// 커서를 읽는 간격(초당 30번). capture.rs 의 FOLLOW_EVERY 와 같다.
const TICK: Duration = Duration::from_millis(33);
/// 이만큼(TICK 의 배수, 2초)마다 화면 크기·멈춤·전체화면 영상을 본다.
const SLOW_TICKS: u32 = 60;
/// 커서가 고양이·선물에서 멀면 이 간격으로만 읽고 화면 창엔 커서를 안 보낸다(CPU, docs/neko-perf.md §3 #4).
const FAR_TICK: Duration = Duration::from_millis(100);
/// 커서가 고양이(화면 창이 알린 자리)에서 이만큼(pt) 안이면 근처 — 30Hz 로 읽어 화면 창이 hit·쓰다듬기를 본다.
const NEAR_CAT: f64 = 300.0;
/// 선물 칸에서 이만큼 안이면 근처(올리자마자 눌러도 받게).
const NEAR_GIFT: f64 = 120.0;
/// 멈췄거나 숨긴 동안은 커서를 안 읽고 이 간격으로 멈춤 조건만 본다.
const SLOW: Duration = Duration::from_secs(2);
/// 화면 창이 '고양이 위'라고 마지막으로 알린 뒤 이만큼 지나면 클릭을 다시 흘린다. 화면 창이
/// 굳거나 죽어도 0.25초 안에 다른 앱 클릭이 돌아온다. 화면 창은 고양이 위에 있는 동안 0.1초마다 알린다.
const CATCH_TTL: Duration = Duration::from_millis(250);
/// 커서가 다른 모니터에 이만큼 있으면 고양이를 그쪽으로 걸어 보낸다(잠깐 다녀오는 건 따라가지 않게).
const AWAY_AFTER: Duration = Duration::from_secs(3);
/// 창을 옮기며 숨긴 뒤 화면 창이 다시 보이라고 하지 않아도 이만큼 지나면 보인다.
const REVEAL_AFTER: Duration = Duration::from_millis(500);
/// 고양이를 잡고 있는 동안 폴러 간격 — 목덜미가 경계를 넘은 뒤 창이 따라오는 틈을 줄인다. 올라탄 창을 타고 가는 동안도(화면
/// 주사율 가까이 그 창 하나만 읽는다).
const GRAB_TICK: Duration = Duration::from_millis(16);
/// 잡은 목덜미가 이만큼(pt) 다른 모니터로 들어가야 창을 옮긴다. 잡힌 몸은 목덜미 앞뒤로 31~48pt(배율 1.05)라 16 이면 건너기
/// 직전에도 몸이 15pt 넘게 보인다 — 더 크게 두면 건너기 전에 고양이가 다 사라진다.
const CROSS_IN: f64 = 16.0;
/// 이번에 잡고 막 떠난 모니터로 되돌아갈 땐 더 깊이(경계 둘레 44pt 안에서는 안 오간다) — 경계에서 손을 1초에 한 번 ±20pt
/// 흔들어도(목덜미 ±17pt) 한 번만 건넌다.
const CROSS_BACK: f64 = 28.0;
/// 잡고 건넌 뒤 모니터 목록·선물 창을 다시 맞추기까지. 잇달아 건너면 한 번만 한다.
const RESYNC_AFTER: Duration = Duration::from_millis(300);
/// 캣타워(neko_perch.rs): 고양이가 창 근처면 이 간격으로 창 목록을 다시 읽는다(한 번 ≈ 2ms). 멀면 PERCH_FAR.
const PERCH_NEAR: Duration = Duration::from_millis(500);
const PERCH_FAR: Duration = Duration::from_secs(2);
/// 고양이(화면 창이 알린 자리)가 창에서 이만큼(pt) 안이면 '근처'
const NEAR_PT: f64 = 300.0;
/// 올라탄 창이 움직였는지 이 간격으로 본다. 움직이기 시작하면 고양이가 같이 타고 가도록 그 창만 GRAB_TICK(16ms)마다 읽고
/// (사용자 결정 2026-12-09 — 예전엔 움직이면 떨어뜨렸다), RIDE_QUIET 동안 안 움직이면 이 간격으로 돌아온다
const PERCH_WATCH: Duration = Duration::from_millis(100);
const RIDE_QUIET: Duration = Duration::from_millis(300);
/// 고양이 창을 지금 데스크탑으로 옮길 때 모든 데스크탑에 두었다 빼기까지(같은 차례에 빼면 옛 데스크탑에 남았다)
const SPACE_SETTLE: Duration = Duration::from_millis(150);
/// 올라탄 창 윗변이 없어지거나 다른 창 때문에 바뀐 뒤, 그리고 주인이 고양이 데스크탑으로 돌아온 뒤 이만큼은 떨어뜨리지 않고 다시
/// 읽는다 — 데스크탑이 미끄러지는 동안 창 목록이 섞인다(사용자 2026-12-14·15 '창 위 네코가 데스크탑을 넘겼다 오면 떨어진다')
const PERCH_HOLD: Duration = Duration::from_secs(1);

/// 화면 창이 처음과 바뀔 때 받는 판 크기와 바닥(엔진 세계 좌표).
#[derive(Serialize, Clone, Copy, Debug, PartialEq)]
pub struct Layout {
    pub w: f64,
    pub h: f64,
    /// 고양이가 서는 높이. visibleFrame 의 바닥, 곧 Dock 바로 위.
    pub ground: f64,
}

/// 모니터 하나. `rect` 는 전역 좌표(x, y, w, h), `cocoa` 는 AppKit 좌표(왼쪽 아래 원점, 창 옮길 때).
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Screen {
    /// 모니터 UUID(CGDisplayCreateUUIDFromDisplayID). 재부팅·포트를 바꿔도 같다 — 마당 선물이 놓인 모니터를 이걸로 적는다.
    pub id: [u8; 16],
    pub rect: [f64; 4],
    pub cocoa: [f64; 4],
    pub layout: Layout,
}

/// 모니터 UUID 를 글자로(8-4-4-4-12).
fn uuid_str(b: &[u8; 16]) -> String {
    let h: String = b.iter().map(|x| format!("{x:02X}")).collect();
    format!("{}-{}-{}-{}-{}", &h[0..8], &h[8..12], &h[12..16], &h[16..20], &h[20..])
}

/// 마당 선물 창 라벨 앞말. 모니터마다 하나, 뒤는 그 모니터 UUID — 고양이가 건너가도 창은 제 모니터에 그대로다.
const DECOR: &str = "neko-decor-";
const WALL: &str = "neko-wall-";

fn decor_label(id: &[u8; 16]) -> String {
    format!("{DECOR}{}", uuid_str(id))
}

/// 모니터의 액자 창 라벨(벽에 건 선물만 — 앱 창 아래 층)
fn wall_label(id: &[u8; 16]) -> String {
    format!("{WALL}{}", uuid_str(id))
}

/// 마당 그림 창(선물 창·액자 창)인가 — 선물 칸·누름 밖·보이기는 둘 다 같다
fn is_gift_win(label: &str) -> bool {
    label.starts_with(DECOR) || label.starts_with(WALL)
}

/// 메인 창에 알리는 모니터 목록(`neko-screens`). 메인 창이 모니터마다 선물을 골라 엔진과 선물 창에 넘긴다.
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Screens {
    screens: Vec<ScreenInfo>,
    /// 주 모니터. 놓인 모니터가 빠진 선물은 여기 보인다
    main: String,
    /// 고양이(화면 창)가 있는 모니터
    cat: Option<String>,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
struct ScreenInfo {
    id: String,
    /// 전역 자리(x, y, w, h). 화면 창이 맞닿은 모니터를 안다(잡힌 고양이가 끝에 묶이지 않게)
    rect: [f64; 4],
    layout: Layout,
    /// 이 모니터를 맡은 선물 창 라벨
    decor: String,
    /// 이 모니터의 액자 창 라벨(벽에 건 것만, 앱 창 아래)
    wall: String,
}

fn screens_info(screens: &[Screen], cat: Option<&Screen>) -> Screens {
    let list = screens.iter().map(|s| ScreenInfo { id: uuid_str(&s.id), rect: s.rect, layout: s.layout, decor: decor_label(&s.id), wall: wall_label(&s.id) }).collect();
    Screens { screens: list, main: screens.first().map(|s| uuid_str(&s.id)).unwrap_or_default(), cat: cat.map(|c| uuid_str(&c.id)) }
}

/// 끌던 마당 선물이 다른 모니터 위에 있다(`neko-screen-elsewhere`). x, y 는 그 모니터 왼쪽 위 기준.
#[derive(Serialize, Clone, Debug, PartialEq)]
struct Elsewhere {
    screen: String,
    x: f64,
    y: f64,
}

/// 고양이가 걸어 나가는 쪽.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Side {
    Left,
    Right,
}

/// 창을 다른 모니터로 옮겼다. 화면 창은 엔진 세계를 shift 만큼 옮기고 새 바닥을 준 뒤 `neko_screen_reveal`.
#[derive(Serialize, Clone, Debug, PartialEq)]
struct Moved {
    layout: Layout,
    shift: [f64; 2],
    /// 모니터들(x, y, w, h, 바닥) — 새 창 왼쪽 위 기준
    monitors: Vec<[f64; 5]>,
}

/// 모니터들을 `at` 모니터 왼쪽 위 기준으로.
fn monitors_from(screens: &[Screen], at: [f64; 4]) -> Vec<[f64; 5]> {
    screens.iter().map(|s| [s.rect[0] - at[0], s.rect[1] - at[1], s.rect[2], s.rect[3], s.rect[1] - at[1] + s.layout.ground]).collect()
}

/// 잡고 건넌 한 번(로그용). 건넌 뒤 첫 목덜미 알림이 오면 적고 지운다.
struct Crossed {
    /// 옮기기 직전 목덜미의 전역 자리와 그 알림이 온 때
    at: [f64; 2],
    told: Instant,
    /// 그때 손(커서) 자리
    hand: [f64; 2],
    /// 목덜미가 옛 모니터 밖으로 나간 깊이
    depth: f64,
    /// 숨긴 때
    hid: Instant,
    /// 숨긴 뒤: 창을 옮김·화면 창이 다 그렸다고 알림·보임(ms)
    moved: Option<u128>,
    asked: Option<u128>,
    shown: Option<u128>,
    /// 화면 창이 안 알려 스스로 보였다
    forced: bool,
    /// 이번에 잡고 지난번 건너기에서 지난 ms 와, 떠났던 모니터로 되돌아온 건지
    last: Option<(u128, bool)>,
}

struct State {
    /// 설정이 화면 자리고 산책 중이 아니다(메인 창이 정한다).
    on: bool,
    on_top: bool,
    /// 네코 캡처 중이라 숨김.
    capture: bool,
    /// 전체화면 영상·발표라 숨김.
    video: bool,
    /// 사용자가 고양이 메뉴로 숨겼다. 이 앱이 맨 앞으로 오면 다시 보인다(`unhide`). 껐다 켜면 풀린다.
    user_hidden: bool,
    /// 숨긴 뒤 마지막으로 본 '맨 앞 앱이 이 앱'. 다른 앱 → 이 앱으로 바뀌는 순간에만 다시 보인다.
    front_own: Option<bool>,
    /// 잠금·사용자 전환·디스플레이 잠자기·화면 보호기.
    asleep: bool,
    /// 마지막으로 화면 창에 알린 '움직여도 된다'.
    active: Option<bool>,
    layout: Option<Layout>,
    /// 마지막으로 읽은 모니터 목록. 0번이 주 모니터.
    screens: Vec<Screen>,
    /// 창이 붙은 모니터(`Screen::rect`). 그 모니터가 없어지면 주 모니터로.
    at: Option<[f64; 4]>,
    /// 커서가 있는 다른 모니터와 거기 간 때.
    away: Option<(Screen, Instant)>,
    /// 창을 옮기며 숨긴 때(alpha 0). 화면 창이 세계를 옮기고 다시 그리면 보인다.
    hidden_at: Option<Instant>,
    catch_at: Option<Instant>,
    /// 지금 클릭을 받는 중(ignoresMouseEvents = NO).
    catching: bool,
    /// 받는 중에 눌렀다 — 놓을 때까지 화면 어디서든 받는다(목덜미 잡고 끌기).
    grabbing: bool,
    /// 화면 창이 마지막으로 알린 게 고양이 위였다(아니면 마당 선물·메뉴).
    catch_cat: bool,
    /// 잡은 게 고양이다. 고양이를 잡고 끌 때만 창이 다른 모니터로 따라간다.
    grab_cat: bool,
    /// 잡힌 고양이 목덜미(창 좌표)와 알린 때(`neko_screen_held`). 빠르게 끌면 고양이가 커서보다 한참 뒤라, 창은 커서가
    /// 아니라 이게 다른 모니터에 들어갈 때 옮긴다.
    held: Option<([f64; 2], Instant)>,
    /// 잡고 막 건너갔다(로그용).
    crossed: Option<Crossed>,
    /// 이번에 잡고 마지막으로 건넌 때와 떠난 모니터. 놓으면 지운다.
    last_cross: Option<(Instant, [f64; 4])>,
    /// 창을 옮긴 뒤 다시 맞추기(`sync`)를 할 때. 다시 보이기 전에 하면 main thread 일이 밀려 숨은 시간이 는다.
    resync_at: Option<Instant>,
    /// 마지막으로 본 왼쪽 버튼. 누르는 순간 그 누름을 안 받은 창은 띄운 메뉴를 닫는다(`neko-screen-press-out`).
    was_down: bool,
    /// 선물 창마다 그린 선물 칸(창 좌표 x, y, w, h — '정리' 버튼 포함). 커서가 이 안이면 그 창이 클릭을 받는다.
    boxes: Vec<(String, Vec<[f64; 4]>)>,
    /// 클릭을 받는 선물 창.
    decor_catching: Option<String>,
    /// 버튼이 떨어져 있는 동안 본 끌기 페이스트보드 번호(`changeCount`). 눌린 채 바뀌면 파일 등을 끄는 중이다(§7).
    drag_base: isize,
    /// 마지막으로 화면 창에 보낸 파일 끌기 커서(`neko-screen-file-drag`).
    file_drag_sent: Option<[f64; 2]>,
    /// 파일을 끌기 시작한 때(끄는 중에만).
    file_drag_at: Option<Instant>,
    /// 우리가 연 끌기(아치에서 파일 끌어내기·선물함에서 선물 끌기) 중. 놓을 때까지 클릭을 흘린다 — 받으면 아래 Finder·
    /// 바탕화면에 못 놓는다. 끌기 페이스트보드가 바뀌어도 들어오는 파일로 치지 않는다.
    drag_out: bool,
    /// 선물을 잡고 끄는 선물 창. 놓을 때까지 받는다.
    decor_grab: Option<String>,
    /// 액자를 끄느라 선물 창 층으로 올린 액자 창(`wall_lift`). 다시 맞출 때도 그 층에 둔다.
    wall_lift: Option<String>,
    /// 마지막으로 알린 끌던 선물의 다른 모니터 자리.
    elsewhere: Option<Elsewhere>,
    /// 마지막으로 메인 창에 알린 모니터 목록.
    screens_sent: Option<Screens>,
    /// 캣타워: 마지막으로 읽은 보통 창들(앞에서부터)과 그때.
    wins: Vec<Win>,
    perch_at: Option<Instant>,
    /// 마지막으로 화면 창에 보낸 발판·벽(올라탄 창 갱신을 합친 것).
    perches_sent: Option<Perches>,
    /// 화면 창이 알린 고양이 자리(창 좌표)와 올라탄 창 번호. 올라탄 창은 PERCH_WATCH 마다(타고 가는 중엔 16ms) 따라 읽는다.
    cat_at: Option<[f64; 2]>,
    perch_win: Option<u32>,
    /// 올라탄 창을 마지막으로 본 자리·때(창 번호, 전역 x·y·w·h).
    perch_seen: Option<(u32, [f64; 4], Instant)>,
    /// 타고 가는 중: 올라탄 창이 마지막으로 움직인 때와 빠르기(pt/초).
    ride: Option<(Instant, f64)>,
    /// 개발 빌드 '개발자' 칸의 캣타워 표시(기본 꺼짐). 꺼져 있으면 까닭을 계산·전송하지 않는다.
    perch_debug_on: bool,
    /// 마지막으로 보낸 캣타워 표시.
    perch_debug: Option<PerchDebugFrame>,
    /// 고양이 창이 지금 데스크탑(Spaces)에 있다 — 주인이 고양이 곁에 있다. 넘겨서 떠나면 false: 고양이는 옛 데스크탑에 남고
    /// 알아채면 찾으러 온다(`follow_owner`). 그동안 커서·발판은 안 읽는다(옛 데스크탑의 창은 화면 목록에 없다).
    owner_here: bool,
    /// 주인이 고양이 데스크탑으로 돌아온 때(PERCH_HOLD 동안 올라탄 창을 붙든다 — `lost_perch`)
    back_at: Option<Instant>,
    /// 올라탄 창 윗변이 없어지거나 바뀌어 붙들기 시작한 때(PERCH_HOLD 를 여기서 센다 — 다시 보이거나 놓으면 지운다)
    perch_held: Option<Instant>,
    /// 고양이 창(그 NSWindow 포인터)의 창 서버 번호 — 다시 켜 창이 바뀌면 다시 읽는다(`cat_window_id`)
    cat_cg: Option<(usize, u32)>,
    /// 고양이 데스크탑이 미끄러지기 시작한 때(발판을 멈춘다, SLIDE_MAX 까지 — `hold_for_slide`)
    sliding: Option<Instant>,
    /// 주인이 곁에 있을 때 마지막으로 본 고양이 데스크탑 미끄럼 쪽·때(`watch_slide` — 틱마다)
    slid: Option<(Side, Instant)>,
    /// 주인이 떠날 때 고양이 데스크탑이 미끄러진 쪽 — 주인은 그 반대쪽 데스크탑에 있다. 찾아올 땐 이쪽 끝에서 들어온다(`follow_owner`)
    left_by: Option<Side>,
    poller: bool,
}

static STATE: Mutex<State> = Mutex::new(State::NEW);

impl State {
    const NEW: State = State {
        on: false,
        on_top: true,
        capture: false,
        video: false,
        user_hidden: false,
        front_own: None,
        asleep: false,
        active: None,
        layout: None,
        screens: Vec::new(),
        at: None,
        away: None,
        hidden_at: None,
        catch_at: None,
        catching: false,
        grabbing: false,
        catch_cat: false,
        grab_cat: false,
        held: None,
        crossed: None,
        last_cross: None,
        resync_at: None,
        was_down: false,
        boxes: Vec::new(),
        decor_catching: None,
        drag_base: 0,
        file_drag_sent: None,
        file_drag_at: None,
        drag_out: false,
        decor_grab: None,
        wall_lift: None,
        elsewhere: None,
        screens_sent: None,
        wins: Vec::new(),
        perch_at: None,
        perches_sent: None,
        cat_at: None,
        perch_win: None,
        perch_seen: None,
        ride: None,
        perch_debug_on: false,
        perch_debug: None,
        owner_here: true,
        back_at: None,
        perch_held: None,
        cat_cg: None,
        sliding: None,
        slid: None,
        left_by: None,
        poller: false,
    };
}

/// 클릭을 받을지. 잡고 끄는 중이면 무조건 받는다. 아니면 화면 창이 방금(CATCH_TTL 안에) '고양이
/// 위'라고 했고, 커서가 이 화면에 있고, ⌥ 를 안 눌렀고, 버튼을 누른 채 들어온 게 아닐 때만 —
/// 다른 앱에서 창이나 글을 끌다가 고양이 위를 지나가도 끊기지 않게. 예외는 파일 끌기(§7): 받는 자리(화면 창이
/// 알림)에선 받아야 놓을 수 있다.
fn wants_clicks(grabbing: bool, fresh: bool, on_screen: bool, option: bool, down: bool, file_drag: bool) -> bool {
    grabbing || (fresh && on_screen && !option && (!down || file_drag))
}

/// 파일 끌기 알기: 버튼이 떨어져 있는 동안 본 끌기 페이스트보드 번호(base)에서 눌린 채 바뀌었으면 무언가를 끄는 중.
/// 창 끌기·글 고르기는 번호가 그대로다. 우리가 아치에서 내보내는 끌기(out)는 치지 않는다. 반환: (끄는 중, 새 base)
fn file_drag_step(down: bool, count: isize, base: isize, out: bool) -> (bool, isize) {
    if down {
        (count != base && !out, base)
    } else {
        (false, count)
    }
}

/// 끄는 파일 자리를 화면 창에 보낼까(보내면 고양이가 하던 것을 멈추고 온다). 고양이 모니터 위(here)면 바로, 다른
/// 모니터면 커서가 거기 AWAY_AFTER 머물렀고(away) 든 지도 그만큼 됐을 때 — 거기서 잠깐 끄는 것까지 부르지 않게.
fn file_calls(here: bool, away: bool, held: Option<Duration>) -> bool {
    held.is_some_and(|t| here || (away && t >= AWAY_AFTER))
}

/// 클릭을 받을 선물 창. 끄는 중이면 그 창, 아니면 커서 밑에 선물이 있는 창 — 고양이 창이 받는 중이 아니고
/// ⌥ 를 안 눌렀고 버튼을 누른 채 들어온 게 아닐 때(`wants_clicks` 와 같은 안전장치).
fn decor_target(grab: Option<String>, hover: Option<String>, cat_catching: bool, option: bool, down: bool) -> Option<String> {
    grab.or(hover.filter(|_| !cat_catching && !option && !down))
}

/// 커서(그 모니터 좌표)가 든 선물 칸의 창. 앞 창(선물 창)부터 본다.
fn hover_label(boxes: &[(String, Vec<[f64; 4]>)], labels: [String; 2], pt: [f64; 2]) -> Option<String> {
    labels.into_iter().find(|label| boxes.iter().any(|(l, b)| l == label && b.iter().any(|r| inside(*r, pt))))
}

/// 선물 창 잡기: 누른 순간 받던 창이 잡고, 놓으면 끝.
fn decor_grab_step(down: bool, grab: Option<String>, catching: Option<String>) -> Option<String> {
    if down {
        grab.or(catching)
    } else {
        None
    }
}

/// 선물 창이 그린 선물 칸을 알린다(그릴 때마다).
pub fn set_boxes(label: &str, boxes: Vec<[f64; 4]>) -> Result<(), AppError> {
    if !is_gift_win(label) {
        return Ok(());
    }
    let mut st = STATE.lock()?;
    st.boxes.retain(|(l, _)| l != label);
    st.boxes.push((label.to_string(), boxes));
    Ok(())
}

/// 주 모니터 frame·visibleFrame(AppKit 좌표, 왼쪽 아래 원점)으로 판과 바닥을 낸다.
fn layout_of(frame: [f64; 4], visible: [f64; 4]) -> Layout {
    let [_, fy, _, fh] = frame;
    let [_, vy, _, _] = visible;
    Layout { w: frame[2], h: fh, ground: fh - (vy - fy) }
}

/// 맨 앞 창이 그 모니터 전체를 덮는가(전체화면 앱). 둘 다 전역 좌표.
fn covers(win: &crate::capture::Rect, s: [f64; 4]) -> bool {
    win.x <= s[0] + 0.5 && win.y <= s[1] + 0.5 && win.x + win.w >= s[0] + s[2] - 0.5 && win.y + win.h >= s[1] + s[3] - 0.5
}

/// AppKit 좌표(왼쪽 아래 원점, 위로 +)를 전역 좌표(주 모니터 왼쪽 위 원점, 아래로 +)로.
fn flip(cocoa: [f64; 4], main_top: f64) -> [f64; 4] {
    [cocoa[0], main_top - (cocoa[1] + cocoa[3]), cocoa[2], cocoa[3]]
}

fn inside(r: [f64; 4], p: [f64; 2]) -> bool {
    p[0] >= r[0] && p[1] >= r[1] && p[0] < r[0] + r[2] && p[1] < r[1] + r[3]
}

/// `to` 가 `from` 의 어느 쪽인가. 위아래로 놓였으면(가운데가 같으면) 오른쪽으로 나간다.
fn side_of(from: [f64; 4], to: [f64; 4]) -> Side {
    if to[0] + to[2] / 2.0 < from[0] + from[2] / 2.0 {
        Side::Left
    } else {
        Side::Right
    }
}

/// 걸어서 건너갈 때 세계를 옮길 양. 오른쪽으로 나가면 새 모니터 왼쪽 끝에서, 왼쪽으로 나가면 오른쪽
/// 끝에서 들어온다. 모니터가 실제로 맞닿았는지는 보지 않는다 — 위아래로 놓여도 옆으로 걸어 들어온다.
fn walk_shift(side: Side, from: Layout, to: Layout) -> [f64; 2] {
    let dx = match side {
        Side::Right => -from.w,
        Side::Left => to.w,
    };
    [dx, to.ground - from.ground]
}

/// 잡고 끌어 건너갈 때 세계를 옮길 양: 옛 창 원점 − 새 창 원점. 고양이가 커서 밑에 그대로 있다.
fn drag_shift(from: [f64; 4], to: [f64; 4]) -> [f64; 2] {
    [from[0] - to[0], from[1] - to[1]]
}

/// 창이 붙을 모니터. 붙어 있던 모니터가 없어졌으면 주 모니터.
fn pick(screens: &[Screen], at: Option<[f64; 4]>) -> Option<Screen> {
    at.and_then(|r| screens.iter().find(|s| s.rect == r)).or(screens.first()).copied()
}

/// 메인 창이 자리·산책·'항상 위'가 바뀔 때 부른다. 처음 켤 때 창을 만든다.
pub fn show(app: &AppHandle, on: bool, on_top: bool) -> Result<(), AppError> {
    {
        let mut st = STATE.lock()?;
        st.on = on;
        if st.on_top != on_top {
            st.perch_at = None; // '항상 위'를 끄면 발판을 비우고, 켜면 바로 다시 읽는다
        }
        st.on_top = on_top;
    }
    if !on {
        unhide(app); // 다른 자리로 가면 숨김도 푼다
    }
    if !on && app.get_webview_window(LABEL).is_none() {
        return Ok(()); // 한 번도 안 띄웠으면 만들 것도 없다
    }
    if app.get_webview_window(LABEL).is_none() {
        create(app)?;
    }
    sync(app)?;
    if on {
        start_poller(app)?;
    }
    Ok(())
}

/// 화면 창이 커서가 고양이·마당 선물 위인지 알린다. `cat` 은 고양이 위일 때.
pub fn set_catch(on: bool, cat: bool) -> Result<(), AppError> {
    let mut st = STATE.lock()?;
    st.catch_at = on.then(Instant::now);
    st.catch_cat = on && cat;
    Ok(())
}

/// 아치에서 입의 파일을 끌어낸다(§7). 웹뷰는 이름만 준다 — 경로는 입 안에서만 찾는다.
/// 버튼을 놓을 때까지 클릭을 흘리고(폴러가 놓으면 푼다, 아래 Finder 에 놓이게), 놓았으면 입에서 꺼낸다(사용자 — 한 번 쓰고 끝).
/// 앱 보관함에 놓으면 보관함이 `shelf::from_mouth` 로 이 끌기를 찾아 옮겨 받는다.
/// 끌기는 여기서 바로 연다 — 플러그인 명령은 마당 창 권한에 없어 조용히 막혔고, 실패를 웹뷰가 삼켰다.
pub fn drag_out(app: &AppHandle, name: String) -> Result<(), AppError> {
    let win = app.get_webview_window(LABEL).ok_or("마당 창이 없어.")?;
    let dir = crate::shelf::mouth_dir(app)?;
    let path = crate::shelf::path_of(&dir, &name)?;
    let app2 = app.clone();
    on_main(app, move || -> Result<(), AppError> {
        let png = unsafe { crate::shelf::macos::icon_png(&path.to_string_lossy()) }.ok_or("아이콘을 못 만들었어.")?;
        // 끌기 페이스트보드가 바뀌기 전에 — 폴러가 이 끌기를 들어오는 파일로 보지 않게
        STATE.lock()?.drag_out = true;
        crate::shelf::leaving(Some(path.clone()));
        let done = move |r: drag::DragResult, _: drag::CursorPosition| {
            if matches!(r, drag::DragResult::Dropped) {
                match crate::shelf::take(&dir, &name) {
                    Ok(()) => crate::commands::stash::mouth_changed(&app2),
                    Err(e) => log::warn!("아치에서 꺼낸 파일을 입에서 못 뺐어: {e}"), // 이름은 안 남긴다(docs/neko-data-security.md §2.3)
                }
            }
            crate::shelf::leaving(None);
        };
        drag::start_drag(&win, drag::DragItem::Files(vec![path]), drag::Image::Raw(png), done, drag::Options::default()).map_err(|e| {
            crate::shelf::leaving(None);
            AppError::msg(format!("끌기를 못 열었어: {e}"))
        })
    })?
}

/// 선물함 창 라벨(lib.rs panel_open).
const GIFTS: &str = "neko-gifts";
/// 선물 끌기 내용의 종류. 이 앱만 아는 종류라 Finder·다른 앱은 받지 않는다(파일·글이면 바탕화면에 파일이 생긴다).
const GIFT_TYPE: &str = "com.nekodesk.gift";
/// 선물을 끄는 동안 커서 밑 자리를 보는 간격.
const GIFT_HOVER_TICK: Duration = Duration::from_millis(40);

/// 선물함에서 끈 선물을 놓을 자리. 메인 창 위면 그 웹뷰 왼쪽 위 기준 자리 — 방·거실 중 어느 무대인지(아니면 취소)는 메인
/// 창이 그 점의 요소로 정한다. 앱 창 밖이면 마당: 그 모니터와 모니터 왼쪽 위 기준 자리, 판 폭·바닥(마당 창이 없어도 셀 수 있게).
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(tag = "to", rename_all = "lowercase")]
enum GiftDrop {
    Main { x: f64, y: f64 },
    Yard { screen: String, x: f64, y: f64, w: f64, ground: f64 },
}

#[derive(Serialize, Clone, Debug)]
struct GiftDropped {
    id: String,
    #[serde(flatten)]
    to: GiftDrop,
}

/// 커서 p(전역 pt)에 놓으면 어디로 가나. 선물함 창 위면 None(취소), 메인 창 위면 Main, 아니면 그 모니터의 마당.
fn gift_drop(p: [f64; 2], panel: Option<[f64; 4]>, main: Option<[f64; 4]>, screens: &[Screen]) -> Option<GiftDrop> {
    if panel.is_some_and(|r| inside(r, p)) {
        return None;
    }
    if let Some(m) = main.filter(|&r| inside(r, p)) {
        return Some(GiftDrop::Main { x: p[0] - m[0], y: p[1] - m[1] });
    }
    let s = screens.iter().find(|s| inside(s.rect, p))?;
    Some(GiftDrop::Yard { screen: uuid_str(&s.id), x: p[0] - s.rect[0], y: p[1] - s.rect[1], w: s.layout.w, ground: s.layout.ground })
}

/// 보이는 창의 자리(전역 pt). outer 면 제목 막대까지(선물함 창), 아니면 웹뷰만(메인 창은 제목 막대가 웹뷰 위에 겹쳐 같다).
/// 숨겼거나 내린 창은 None.
fn view_rect(win: Option<tauri::WebviewWindow>, outer: bool) -> Option<[f64; 4]> {
    let win = win?;
    if !win.is_visible().ok()? || win.is_minimized().ok()? {
        return None;
    }
    let k = win.scale_factor().ok()?;
    let (p, s) = if outer { (win.outer_position().ok()?, win.outer_size().ok()?) } else { (win.inner_position().ok()?, win.inner_size().ok()?) };
    let (p, s) = (p.to_logical::<f64>(k), s.to_logical::<f64>(k));
    Some([p.x, p.y, s.width, s.height])
}

/// 선물함에서 선물(id)을 끌기 시작했다(사용자, 0.1.26). 선물 그림(png data URL)을 단 끌기를 열어 커서를 따라 어디서나 보이게
/// 하고, 끄는 동안 커서 밑 자리를 메인 창에 알린다(`neko-gift-hover`, 무대 테두리). 놓으면 그 자리를 보낸다(`neko-gift-drop`).
/// 받는 쪽이 없어도(바탕화면) 놓은 커서 자리로 정한다. 시작·끝은 모든 창에 `neko-gift-drag`.
/// 창 자리·모니터는 시작할 때 한 번 잰다 — 끄는 동안 창은 안 움직인다.
pub fn gift_drag(app: &AppHandle, id: String, png: String) -> Result<(), AppError> {
    use base64::Engine;
    let b64 = png.strip_prefix("data:image/png;base64,").ok_or("선물 그림이 PNG 가 아니야.")?;
    let png = base64::engine::general_purpose::STANDARD.decode(b64).map_err(|e| AppError::msg(format!("선물 그림을 못 읽었어: {e}")))?;
    // 그림을 못 읽으면 drag 크레이트가 main thread 에서 panic 한다
    if !png.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Err("선물 그림이 PNG 가 아니야.".into());
    }
    let win = app.get_webview_window(GIFTS).ok_or("선물함 창이 없어.")?;
    let panel = view_rect(Some(win.clone()), true);
    let main = view_rect(app.get_webview_window("main"), false);
    let app2 = app.clone();
    let screens = on_main(app, move || -> Result<Vec<Screen>, AppError> {
        let screens = unsafe { macos::screens() };
        // 끌기 페이스트보드가 바뀌기 전에 — 마당 고양이가 이 끌기를 들어오는 파일로 보지 않게
        STATE.lock()?.drag_out = true;
        let at = screens.clone();
        let done = move |_: drag::DragResult, _: drag::CursorPosition| {
            let Some(p) = (unsafe { crate::capture::macos::mouse_global() }) else { return };
            if let Some(to) = gift_drop(p, panel, main, &at) {
                let _ = app2.emit_to("main", "neko-gift-drop", GiftDropped { id: id.clone(), to });
            }
        };
        let item = drag::DragItem::Data { provider: Box::new(|_| None), types: vec![GIFT_TYPE.into()] };
        // 받는 쪽이 없으면(바탕화면 = 마당) 제자리로 날아가는 그림을 빼고 바로 놓인다
        let opts = drag::Options { skip_animatation_on_cancel_or_failure: true, ..Default::default() };
        drag::start_drag(&win, item, drag::Image::Raw(png), done, opts).map_err(|e| AppError::msg(format!("끌기를 못 열었어: {e}")))?;
        Ok(screens)
    })??;
    let _ = app.emit("neko-gift-drag", true);
    let app = app.clone();
    std::thread::spawn(move || {
        let mut sent = None;
        while macos::left_down() {
            let to = macos::mouse_now().and_then(|p| gift_drop(p, panel, main, &screens));
            if sent.as_ref() != Some(&to) {
                let _ = app.emit_to("main", "neko-gift-hover", &to);
                sent = Some(to);
            }
            std::thread::sleep(GIFT_HOVER_TICK);
        }
        let _ = app.emit("neko-gift-drag", false);
    });
    Ok(())
}

/// `at`(화면 창 좌표 x·y·w·h) 뒤를 읽을 전역 자리 — 모니터 밖은 자른다. 읽지 않으면 None: 화면 녹화 권한이 없거나(`allowed`,
/// 묻지 않는다), 마당이 안 보이거나(숨김·네코 캡처·전체화면 영상), 주인이 다른 데스크탑이거나, 잠자거나, 창을 옮기는 중
fn backdrop_rect(st: &State, allowed: bool, at: [f64; 4]) -> Option<[f64; 4]> {
    if !allowed || !visible(st) || !st.owner_here || st.asleep || st.hidden_at.is_some() {
        return None;
    }
    let [mx, my, mw, mh] = pick(&st.screens, st.at)?.rect;
    let (x0, y0) = ((mx + at[0]).max(mx), (my + at[1]).max(my));
    let (x1, y1) = ((mx + at[0] + at[2]).min(mx + mw), (my + at[1] + at[3]).min(my + mh));
    (x1 - x0 >= 1.0 && y1 - y0 >= 1.0).then_some([x0, y0, x1 - x0, y1 - y0])
}

/// 마당: 네코 뒤(마당 창 아래) 화면의 평균 밝기 0~1. 못 읽으면 None. 그림은 저장·전송·로그하지 않는다.
/// 로그는 권한 없음·읽음·못 읽음만, 바뀔 때 한 번(개발 앱은 권한이 따로라 실제로 읽는지 로그로 가린다)
pub fn backdrop(app: &AppHandle, at: [f64; 4]) -> Option<f64> {
    static SAID: AtomicU8 = AtomicU8::new(0);
    let say = |n: u8, what: &str| {
        if SAID.swap(n, Ordering::Relaxed) != n {
            log::info!(target: "neko", "마당 뒤 밝기: {what}");
        }
    };
    let allowed = unsafe { crate::capture::macos::may_record() };
    if !allowed {
        say(1, "화면 녹화 권한 없음 — 안 읽는다");
    }
    let [x, y, w, h] = backdrop_rect(&*STATE.lock().ok()?, allowed, at)?;
    let below = cat_window_id(app)?;
    let v = unsafe { crate::capture::macos::brightness_below(crate::capture::Rect { x, y, w, h }, below) };
    say(if v.is_some() { 2 } else { 3 }, if v.is_some() { "읽는다(값은 안 남긴다)" } else { "권한은 있는데 못 읽었다" });
    v
}

/// 뒤 화면 색 격자(사진 배경, 사용자 결정 2026-12-17): 칸별 평균 R·G·B(첫 칸이 왼쪽 위)와, 요청한 자리 `at` 가운데 실제로 읽은 몫
/// `frac`(왼쪽·위·오른쪽·아래, 0~1 — 모니터 밖은 잘려 있다). 화면 그림은 어디에도 안 남는다.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct BackdropColors {
    cols: usize,
    rows: usize,
    rgb: Vec<u8>,
    frac: [f64; 4],
}

/// `at`(화면 창 좌표) 뒤를 읽을 전역 자리와, `at` 에서 읽은 몫(0~1). backdrop_rect 가 None 인 까닭은 그대로(권한 없음·안 보임·다른 데스크탑·
/// 수면·창 옮기는 중·모니터 밖) + 빈 자리
fn backdrop_cells(st: &State, allowed: bool, at: [f64; 4]) -> Option<([f64; 4], [f64; 4])> {
    let read = backdrop_rect(st, allowed, at)?;
    let [mx, my, _, _] = pick(&st.screens, st.at)?.rect;
    if at[2] < 1.0 || at[3] < 1.0 {
        return None;
    }
    let frac = [
        (read[0] - mx - at[0]) / at[2],
        (read[1] - my - at[1]) / at[3],
        (read[0] - mx + read[2] - at[0]) / at[2],
        (read[1] - my + read[3] - at[1]) / at[3],
    ];
    Some((read, frac))
}

/// 마당: 사진을 찍는 순간 한 번만 부른다 — 네코 뒤(마당 창 아래) 화면을 8×5 칸 평균 색으로. 못 읽으면 None(권한 없음 포함 — 묻지 않는다).
/// 읽는 API 는 `backdrop` 과 같은 CGWindowListCreateImage(이 창 아래만, 공개 API). 그림은 저장·전송·로그하지 않는다.
/// 로그는 권한 없음·읽음·못 읽음이 바뀔 때만 한 번
pub fn backdrop_colors(app: &AppHandle, at: [f64; 4]) -> Option<BackdropColors> {
    static SAID: AtomicU8 = AtomicU8::new(0);
    let say = |n: u8, what: &str| {
        if SAID.swap(n, Ordering::Relaxed) != n {
            log::info!(target: "neko", "마당 사진 배경 색: {what}");
        }
    };
    let allowed = unsafe { crate::capture::macos::may_record() };
    if !allowed {
        say(1, "화면 녹화 권한 없음 — 안 읽는다");
    }
    let (read, frac) = backdrop_cells(&*STATE.lock().ok()?, allowed, at)?;
    let below = cat_window_id(app)?;
    let rgb = unsafe { crate::capture::macos::colors_below(crate::capture::Rect { x: read[0], y: read[1], w: read[2], h: read[3] }, below) };
    say(if rgb.is_some() { 2 } else { 3 }, if rgb.is_some() { "읽는다(색 칸만 쓰고 안 남긴다)" } else { "권한은 있는데 못 읽었다" });
    rgb.map(|rgb| BackdropColors { cols: crate::capture::BACKDROP_COLS, rows: crate::capture::BACKDROP_ROWS, rgb, frac })
}

/// 화면 창: 고양이 자리(창 좌표, 크게 움직였을 때만)와 올라탄 창 번호(엔진 perch 의 창). 엔진이 떨어뜨려 창에서 내려왔으면
/// 그 까닭(`why`)을 로그에 남긴다(배포 빌드에도 — 넘겼다 오면 떨어지는 길을 가린다, 2026-12-15).
pub fn set_cat(at: Option<[f64; 2]>, perch: Option<u32>, why: Option<&str>) -> Result<(), AppError> {
    let mut st = STATE.lock()?;
    if let (None, Some(why)) = (perch, why) {
        let why: String = why.chars().filter(|c| !c.is_control()).take(40).collect();
        let win = st.perch_win.map(|w| format!("({w})")).unwrap_or_default(); // 붙들기를 놓을 때 Rust 가 먼저 지웠으면 없다
        log::info!(target: "neko", "고양이가 창{win}에서 떨어졌다: {why}");
    }
    if at.is_some() {
        st.cat_at = at;
    }
    if st.perch_win != perch {
        st.ride = None;
    }
    st.perch_win = perch;
    Ok(())
}

/// 개발 빌드 '개발자' 칸: 캣타워 표시 켜기·끄기. 켜면 바로 다시 읽어 보내고, 끄면 화면 창 표시를 지운다(null).
pub fn set_perch_debug(app: &AppHandle, on: bool) -> Result<(), AppError> {
    {
        let mut st = STATE.lock()?;
        st.perch_debug_on = on && cfg!(debug_assertions);
        st.perch_debug = None;
        st.perch_at = None;
    }
    if !on {
        let _ = app.emit_to(LABEL, "neko-screen-perch-debug", None::<()>);
    }
    Ok(())
}

/// 화면 창이 처음 뜰 때 지금 발판·벽을 가져간다.
pub fn perches_now() -> Option<Perches> {
    STATE.lock().ok()?.perches_sent.clone()
}

/// 화면 창: 잡힌 고양이 목덜미 자리(창 좌표, 바뀔 때만). 놓으면 None. 창을 옮기는 중(다시 보이기 전)에 온 자리는 옛 창
/// 좌표일 수 있어 버린다. `late` 는 옮긴 뒤 엔진이 새 좌표로 바꿔 읽은 옛 창 좌표 포인터 알림 수(로그용).
pub fn set_held(at: Option<[f64; 2]>, late: u32) -> Result<(), AppError> {
    let mut st = STATE.lock()?;
    if at.is_some() && st.hidden_at.is_some() {
        return Ok(());
    }
    st.held = at.map(|p| (p, Instant::now()));
    if let (Some(c), Some(p), Some(r)) = (st.crossed.take(), at, st.at) {
        log::info!(target: "neko", "{}", crossed_line(&c, r, p, late));
    }
    Ok(())
}

/// 로그 한 줄. 튀면 여기서 안다: 두 자리 차이가 그사이 손이 간 만큼이어야 하고, '되돌아옴'이 찍히면 오간 것이다. 숨김은
/// 고양이가 화면에 없던 시간이고(옮김·그림·보임은 숨긴 때부터), 알림 ms 는 판단에 쓴 목덜미가 얼마나 오래된 것인가다.
fn crossed_line(c: &Crossed, r: [f64; 4], p: [f64; 2], late: u32) -> String {
    let ms = |v: Option<u128>| v.map_or("?".into(), |v| v.to_string());
    let last = match c.last {
        Some((t, back)) => format!(", 지난 건너기 {t}ms 전{}", if back { "(되돌아옴)" } else { "" }),
        None => String::new(),
    };
    format!(
        "잡고 건너기: {:.0}×{:.0} 화면, 목덜미 ({:.0}, {:.0}) → ({:.0}, {:.0}) {}ms, 옛 좌표 알림 {late}개, 손 ({:.0}, {:.0}), 경계에서 {:.0}, 알림 {}ms 전, 숨김 {}ms(옮김 {} 그림 {}{}){last}",
        r[2], r[3], c.at[0], c.at[1], r[0] + p[0], r[1] + p[1], c.told.elapsed().as_millis(), c.hand[0], c.hand[1], c.depth,
        c.hid.saturating_duration_since(c.told).as_millis(), ms(c.shown), ms(c.moved), ms(c.asked), if c.forced { " 스스로 보임" } else { "" }
    )
}

/// 잡고 건너갈 때 알고 있던 목덜미를 새 창 좌표로 — 다음 알림이 올 때까지 같은 전역 자리다.
fn carry_held(held: Option<([f64; 2], Instant)>, shift: [f64; 2]) -> Option<([f64; 2], Instant)> {
    held.map(|(h, t)| ([h[0] + shift[0], h[1] + shift[1]], t))
}

/// `p` 가 `r` 밖으로 나간 깊이(안이면 0).
fn beyond(r: [f64; 4], p: [f64; 2]) -> f64 {
    (r[0] - p[0]).max(p[0] - r[0] - r[2]).max(r[1] - p[1]).max(p[1] - r[1] - r[3]).max(0.0)
}

/// 고양이를 끄는 중에 창을 옮길 모니터: 목덜미(전역)가 지금 모니터를 CROSS_IN 넘게 벗어나 들어간 모니터. 커서는 안 본다 —
/// 알림은 목덜미가 움직일 때만 오니 낡은 알림은 '가만히 있다'는 뜻인데, 예전엔 0.25초 지나면 커서로 대신 봐서 고양이가 경계
/// 63px 앞에 있는데 창이 넘어갔다가 되돌아왔다.
/// `left` 는 이번에 잡고 마지막으로 떠난 모니터.
fn drag_to(screens: &[Screen], cur: [f64; 4], held: [f64; 2], left: Option<[f64; 4]>) -> Option<Screen> {
    let to = screens.iter().find(|s| s.rect != cur && inside(s.rect, held)).copied()?;
    (beyond(cur, held) >= if left == Some(to.rect) { CROSS_BACK } else { CROSS_IN }).then_some(to)
}

/// 버튼 상태로 잡기를 고친다: (잡는 중, 잡은 게 고양이). 누른 순간 받는 중이었으면 잡기 시작이고, 무엇을
/// 잡았는지는 그때 정한다 — 선물을 끌다 고양이 위를 지나가도 선물 끌기다.
fn grab_step(down: bool, catching: bool, grabbing: bool, grab_cat: bool, catch_cat: bool) -> (bool, bool) {
    match (down, grabbing) {
        (false, _) => (false, false),
        (true, true) => (true, grab_cat),
        (true, false) => (catching, catching && catch_cat),
    }
}

/// 화면 창이 처음 뜰 때 판 크기와 바닥을 가져간다. 아직 모르면 None(곧 `neko-screen-layout` 이 온다).
pub fn layout() -> Option<Layout> {
    STATE.lock().ok()?.layout
}

/// 네코 캡처 동안 숨긴다. 숨긴 게 있으면 true(사라질 때까지 기다리라고).
pub fn set_capture(app: &AppHandle, on: bool) -> bool {
    let was_visible = match STATE.lock() {
        Ok(mut st) => {
            let v = visible(&st);
            st.capture = on;
            v
        }
        Err(_) => return false,
    };
    if app.get_webview_window(LABEL).is_some() {
        let _ = sync(app);
    }
    on && was_visible
}

fn visible(st: &State) -> bool {
    st.on && !st.capture && !st.video && !st.user_hidden
}

/// 고양이 메뉴 '숨기기': 마당(고양이·선물)을 숨기고 엔진을 멈춘다. 메인 창 감독에도 알린다(`neko-screen-hidden`).
pub fn hide(app: &AppHandle) -> Result<(), AppError> {
    {
        let mut st = STATE.lock()?;
        if st.user_hidden {
            return Ok(());
        }
        st.user_hidden = true;
        st.front_own = None;
    }
    let _ = app.emit("neko-screen-hidden", true);
    sync(app)
}

/// 고양이 메뉴로 숨겨 둔 중인가.
pub fn user_hidden() -> bool {
    STATE.lock().is_ok_and(|st| st.user_hidden)
}

/// 이 앱이 맨 앞으로 왔다(메인 창 활성화·Dock·⌘Tab): 숨긴 마당을 다시 보인다. main thread 에서 부르지 말 것(sync 가 main thread 를 기다린다).
pub fn unhide(app: &AppHandle) {
    match STATE.lock() {
        Ok(mut st) if st.user_hidden => st.user_hidden = false,
        _ => return,
    }
    let _ = app.emit("neko-screen-hidden", false);
    let _ = sync(app);
}

/// 숨긴 동안 폴러가 2초마다: 맨 앞 앱이 다른 앱에서 이 앱으로 바뀌었으면 다시 보인다. 메인 창이 닫힌 채
/// ⌘Tab 으로 왔을 때처럼 창 포커스가 안 오는 경우를 잡는다.
fn watch_front(app: &AppHandle) {
    if !STATE.lock().is_ok_and(|st| st.user_hidden) {
        return;
    }
    let Ok((_, own, _)) = on_main(app, || unsafe { crate::ambient::macos::frontmost() }) else { return };
    let was = STATE.lock().ok().and_then(|mut st| st.front_own.replace(own));
    if own && was == Some(false) {
        unhide(app);
    }
}

fn create(app: &AppHandle) -> Result<(), AppError> {
    let win = tauri::WebviewWindowBuilder::new(app, LABEL, tauri::WebviewUrl::App("index.html".into()))
        .transparent(true)
        .decorations(false)
        .shadow(false)
        .resizable(false)
        .skip_taskbar(true)
        .visible(false)
        .focused(false)
        // 키 창이 아닌 패널이라, 끄면 첫 클릭을 창 활성화에 써 버린다.
        .accept_first_mouse(true)
        // 파일 물려주기(§7): Tauri 끌어다 놓기(경로가 온다). 받는 자리에서만 클릭 통과를 꺼서 거기서만 받는다
        // 주인이 다른 데스크탑으로 가도 고양이는 제 할 일을 하고 알아채야 한다 — 안 보이는 동안도 스크립트를 멈추지 않는다
        .background_throttling(tauri::utils::config::BackgroundThrottlingPolicy::Disabled)
        .build()?;
    let ns = win.ns_window()? as usize;
    if !on_main(app, move || unsafe { macos::setup(ns as *mut objc2::runtime::AnyObject, false) })? {
        log::warn!("화면 네코 창을 패널로 못 바꿨어 — 눌렀을 때 키보드를 뺏을 수 있다");
    }
    // 첫 화면을 그리면 화면 창이 `neko_screen_reveal` 을 부른다. 안 오면 폴러가 REVEAL_AFTER 뒤에 보인다
    STATE.lock()?.hidden_at = Some(Instant::now());
    Ok(())
}

/// 지금 상태대로 창을 올리거나 숨기고, 레벨·자리를 맞춘다. 화면 창에 바뀐 판·멈춤을 알린다.
fn sync(app: &AppHandle) -> Result<(), AppError> {
    let Some(win) = app.get_webview_window(LABEL) else { return Ok(()) };
    let (show, on_top, at) = {
        let st = STATE.lock()?;
        (visible(&st), st.on_top, st.at)
    };
    let ns = win.ns_window()? as usize;
    let (screens, to) = on_main(app, move || unsafe {
        let screens = macos::screens();
        let to = pick(&screens, at);
        macos::place(ns as *mut objc2::runtime::AnyObject, show, on_top, to.map(|s| s.cocoa), macos::Layer::Cat);
        (screens, to)
    })?;
    let info = screens_info(&screens, to.as_ref());
    sync_decor(app, &screens, show, on_top);
    let mut st = STATE.lock()?;
    if st.screens_sent.as_ref() != Some(&info) {
        st.screens_sent = Some(info.clone());
        let _ = app.emit("neko-screens", info);
    }
    st.screens = screens;
    if let Some(s) = to {
        // 붙어 있던 모니터가 빠졌으면 주 모니터로 왔다. 세계는 옮기지 않는다 — 밖에 남은 고양이는 엔진이 걸어 들인다
        st.at = Some(s.rect);
        if st.layout != Some(s.layout) {
            st.layout = Some(s.layout);
            let _ = app.emit_to(LABEL, "neko-screen-layout", s.layout);
        }
    }
    if !show && st.catching {
        st.catching = false;
        st.grabbing = false;
        let _ = win.set_ignore_cursor_events(true);
    }
    if !show {
        st.decor_grab = None;
        if let Some(w) = st.decor_catching.take().and_then(|l| app.get_webview_window(&l)) {
            let _ = w.set_ignore_cursor_events(true);
        }
    }
    let active = show && !st.asleep;
    if st.active != Some(active) {
        st.active = Some(active);
        let _ = app.emit_to(LABEL, "neko-screen-active", active);
    }
    Ok(())
}

/// 모니터마다 선물 창을 띄우고(없으면 만든다) 그 모니터를 덮는다. 빠진 모니터의 창은 숨긴다. 고양이 창보다 한 층
/// 아래다. 그림은 메인 창이 `neko-decor-items` 로 넘긴다(바뀔 때만 그린다).
fn sync_decor(app: &AppHandle, screens: &[Screen], show: bool, on_top: bool) {
    let mut used = Vec::new();
    for s in screens {
        // 액자 창(앱 창 아래 층)과 선물 창(고양이 창 한 층 아래). 끄는 중인 액자 창은 올린 층 그대로 둔다(놓을 때 내린다)
        for (label, layer) in [(wall_label(&s.id), macos::Layer::Wall), (decor_label(&s.id), macos::Layer::Gift)] {
            let win = match app.get_webview_window(&label) {
                Some(w) => w,
                None if show => match create_decor(app, &label) {
                    Ok(w) => w,
                    Err(e) => {
                        log::warn!("마당 선물 창을 못 만들었어: {e}");
                        continue;
                    }
                },
                None => continue,
            };
            let lifted = layer == macos::Layer::Wall && STATE.lock().is_ok_and(|st| st.wall_lift.as_deref() == Some(label.as_str()));
            used.push(label);
            let Ok(ns) = win.ns_window() else { continue };
            let (ns, cocoa) = (ns as usize, s.cocoa);
            let layer = if lifted { macos::Layer::Gift } else { layer };
            let _ = on_main(app, move || unsafe { macos::place(ns as *mut objc2::runtime::AnyObject, show, on_top, Some(cocoa), layer) });
        }
    }
    for (label, win) in app.webview_windows() {
        if is_gift_win(&label) && !used.contains(&label) {
            if let Ok(ns) = win.ns_window() {
                let ns = ns as usize;
                let _ = on_main(app, move || unsafe { macos::place(ns as *mut objc2::runtime::AnyObject, false, false, None, macos::Layer::Gift) });
            }
        }
    }
}

/// 액자 창에서 액자를 끄는 동안 선물 창 층으로 올린다(앱 창 위에 보이게), 놓으면 다시 앱 창 아래로(사용자: 끄는 동안은 맨 위여도 된다).
pub fn wall_lift(app: &AppHandle, label: &str, on: bool) -> Result<(), AppError> {
    if !label.starts_with(WALL) {
        return Ok(());
    }
    let Some(win) = app.get_webview_window(label) else { return Ok(()) };
    let (show, on_top) = {
        let mut st = STATE.lock()?;
        st.wall_lift = on.then(|| label.to_string());
        (visible(&st), st.on_top)
    };
    let ns = win.ns_window()? as usize;
    let layer = if on { macos::Layer::Gift } else { macos::Layer::Wall };
    on_main(app, move || unsafe { macos::place(ns as *mut objc2::runtime::AnyObject, show, on_top, None, layer) })
}

fn create_decor(app: &AppHandle, label: &str) -> Result<tauri::WebviewWindow, AppError> {
    let win = tauri::WebviewWindowBuilder::new(app, label, tauri::WebviewUrl::App("index.html".into()))
        .transparent(true)
        .decorations(false)
        .shadow(false)
        .resizable(false)
        .skip_taskbar(true)
        .visible(false)
        .focused(false)
        // 키 창이 아닌 패널이라, 끄면 첫 클릭(선물 잡기)을 창 활성화에 써 버린다.
        .accept_first_mouse(true)
        // 숨겼다 다시 보일 때 그새 받은 그림부터 바로 그리게. 받을 때만 그리니 깨어 있어도 드는 게 없다
        .background_throttling(tauri::utils::config::BackgroundThrottlingPolicy::Disabled)
        .disable_drag_drop_handler()
        .build()?;
    let ns = win.ns_window()? as usize;
    on_main(app, move || unsafe { macos::setup(ns as *mut objc2::runtime::AnyObject, true) })?;
    // 첫 화면을 그리면 선물 창이 `neko_screen_reveal` 을 부른다. 안 오면 REVEAL_AFTER 뒤에 보인다
    let (app, label) = (app.clone(), label.to_string());
    std::thread::spawn(move || {
        std::thread::sleep(REVEAL_AFTER);
        let _ = reveal(&app, &label);
    });
    Ok(win)
}

/// 메인 창이 켤 때 모니터 목록을 가져간다(이벤트를 놓쳤을 때). 화면 창이 없으면 None.
pub fn screens() -> Option<Screens> {
    STATE.lock().ok()?.screens_sent.clone()
}

fn start_poller(app: &AppHandle) -> Result<(), AppError> {
    {
        let mut st = STATE.lock()?;
        if st.poller {
            return Ok(());
        }
        st.poller = true;
    }
    // 데스크탑(Spaces) 넘김 알림은 앱이 끝날 때까지 한 번만 건다(main thread 에서 — 기다리지 않는다, 여기가 main thread 일 수 있다).
    // 화면 창이 없을 때(방·거실) 오는 알림은 버린다
    static SPACES: std::sync::Once = std::sync::Once::new();
    SPACES.call_once(|| {
        let app2 = app.clone();
        let _ = app.run_on_main_thread(move || unsafe { macos::watch_spaces(move || space_changed(&app2)) });
    });
    let app = app.clone();
    std::thread::spawn(move || poll(app));
    Ok(())
}

/// 데스크탑(Spaces)을 넘겼다(NSWorkspace 알림, main thread). 넘긴 방향은 모른다(공식 알림만 쓴다 — 사용자 결정 2026-12-09). 고양이 창은
/// 한 데스크탑에만 있어(사용자 결정 2026-12-09 — 0.1.60 은 모든 데스크탑에 띄워 제자리에 떠 있다 사라졌다) 넘기면 옛 데스크탑과 함께
/// 밀려 나간다. 고양이 창이 지금 데스크탑에 있는지(`isOnActiveSpace`)가 바뀔 때만 화면 창에 `neko-screen-space`(있음 true·없음 false) —
/// 엔진이 고양이 상태대로 알아채면 찾으러 온다(`follow_owner`). 잡고 있으면 손에 든 채 바로 따라온다.
fn space_changed(app: &AppHandle) {
    let Some(win) = app.get_webview_window(LABEL) else { return };
    let Ok(ns) = win.ns_window() else { return };
    let here = unsafe { macos::on_active_space(ns as *mut objc2::runtime::AnyObject) };
    let (held, perched) = STATE.lock().map_or((false, false), |st| (st.on && st.grabbing && st.grab_cat, st.perch_win.is_some()));
    let msg = format!("데스크탑 넘김: 고양이 창이 지금 데스크탑에 {}{}", if here { "있다" } else { "없다" }, if held && !here { "(잡고 있어 옮긴다)" } else { "" });
    // 창 위에 있을 때만 배포 빌드 로그에도(target neko) — 넘겼다 오면 떨어지던 것(2026-12-14)을 lost_perch 로그와 시각으로 가린다
    if perched {
        log::info!(target: "neko", "{msg}(창 위)");
    } else {
        log::info!(target: "space", "{msg}");
    }
    if !here && held {
        // 잡고 넘겼다: 손에 든 채 바로 따라온다(옮기는 동안 기다려야 해 main thread 밖에서). 숨기지 않는다 — 창 자리·그림이 그대로라
        // 숨길 까닭이 없는데, 숨겼다 REVEAL_AFTER 뒤에 보여 넘긴 뒤 0.65초쯤 사라졌다 튀어나왔다(사용자 2026-12-09 '순간이동')
        let (app, ns) = (app.clone(), ns as usize);
        std::thread::spawn(move || {
            let r = move_to_active_space(&app, ns, false);
            log::info!(target: "space", "잡은 채 옮기기: {r:?}");
            // 못 옮겼으면 고양이는 옛 데스크탑에 남았다 — 손을 떠난 셈, 알아채면 찾으러 온다
            if matches!(r, Ok("away")) {
                if let Ok(mut st) = STATE.lock() {
                    owner_moved(&mut st, false);
                }
                let _ = app.emit_to(LABEL, "neko-screen-space", false);
            }
        });
        return;
    }
    let Ok(mut st) = STATE.lock() else { return };
    if !st.on || st.owner_here == here {
        return;
    }
    owner_moved(&mut st, here);
    drop(st);
    let _ = app.emit_to(LABEL, "neko-screen-space", here);
}

/// 주인이 고양이 데스크탑에 있고 없음이 바뀌었다. 돌아오거나 고양이가 찾아오면 새 데스크탑의 창으로 발판을 다시 읽는다
/// (옛 창 위에 있던 고양이는 내려와 따라온다 — 그 창은 옛 데스크탑에, `follow_owner`). 떠날 때는 발판·올라탄 창을 그대로
/// 둔다 — 고양이는 옛 데스크탑에서 그 창 위에 있고, 돌아오면 그 창을 PERCH_HOLD 동안 붙든 채 다시 읽는다(`lost_perch`).
fn owner_moved(st: &mut State, here: bool) {
    st.owner_here = here;
    st.back_at = here.then(Instant::now);
    st.perch_held = None;
    st.perch_at = None;
    st.ride = None;
    st.perch_seen = None;
    st.sliding = None;
    // 떠날 땐 방금(SLIDE_MAX 안) 본 미끄럼 쪽을 남긴다 — 넘김 알림은 미끄럼이 끝난 뒤에 온다. 못 봤거나 오래됐으면 모른다
    st.left_by = if here { None } else { st.slid.filter(|s| s.1.elapsed() < SLIDE_MAX).map(|s| s.0) };
    st.slid = None;
}

/// 다 읽은 창으로 낸 발판(`tops`)에서 올라탄 창(`perch`)의 윗변이 없어졌거나, 그 창은 그대로인데(`old` — 지난번 읽은 자리와
/// 같다) 다른 창 때문에 윗변이 지난번 보낸 것(`sent`)과 달라졌다(`changed` — 가려 줄거나 쪼개짐·드러나 합쳐짐). 그대로 보내면
/// 엔진이 떨어뜨린다(윗변 없음, 조각 번호가 바뀌면 창이 옮겨짐, 줄면 발 밑이 빔). 넘기는 동안 목록엔 옛 데스크탑과 새 데스크탑
/// 창이 섞여, 옛 창이 빠지거나 새 데스크탑 창이 앞에 들어와 올라탄 창을 가린다(2026-12-15 — 전체 화면 앱으로 넘겼다 오면 떨어짐.
/// f3a9077 뒤 로그: 넘김 알림 직전에 엔진이 '발 밑이 빔'·'창이 옮겨짐'으로, Rust 가 '목록에 있음·가림'으로 떨어뜨렸다).
/// 그 창 자리가 타고 갈 수 없게(`ride` 없음 — 너무 빠름) 바뀌어도 잡는다(`Moved` — 지난번 읽은 자리 → 지금): 떠나는 미끄럼 중
/// 그 창이 옮겨진 것처럼 읽혀 엔진이 '창이 옮겨짐'으로 떨어뜨렸다(787cad8 뒤 로그 — 떠날 때마다, 붙듦 기록 없이).
/// listed: 그 창이 목록엔 있다. full_front: 모니터 전체를 덮는 창이 목록에 있다 — 전체 화면 앱 데스크탑이 미끄러져 들어오는
/// 중이거나 그 데스크탑에 있다(노치 있는 화면에선 전체 화면 창이 노치 아래부터일 수 있어 여기 안 걸린다 — 시간으로도 붙든다, `lost_perch`).
#[derive(Debug, PartialEq)]
struct Lost {
    win: u32,
    listed: bool,
    full_front: bool,
    change: Change,
}

/// 올라탄 창 윗변이 어떻게 됐나: 없어짐(목록에서 빠짐·다 가림), 다른 창 때문에 바뀜, 타지 못하게 옮겨짐(전 자리, 지금 자리)
#[derive(Debug, PartialEq)]
enum Change {
    Missing,
    Covered,
    Moved([f64; 4], [f64; 4]),
}

fn perch_lost(wins: &[Win], tops: &[crate::neko_perch::Top], perch: Option<u32>, mon: [f64; 4], old: &[Win], sent: Option<&[crate::neko_perch::Top]>, ride: bool) -> Option<Lost> {
    let win = perch?;
    let rect = |ws: &[Win]| ws.iter().find(|o| o.id == win).map(|o| o.rect);
    let mine = |ts: &[crate::neko_perch::Top]| ts.iter().filter(|t| t.win == win).cloned().collect::<Vec<_>>();
    let now = mine(tops);
    let change = match (rect(old), rect(wins)) {
        _ if now.is_empty() => Change::Missing,
        (Some(a), Some(b)) if a != b => {
            if ride {
                return None;
            }
            Change::Moved(a, b)
        }
        (a, b) if a == b && sent.is_some_and(|s| mine(s) != now) => Change::Covered,
        _ => return None,
    };
    Some(Lost {
        win,
        listed: rect(wins).is_some(),
        full_front: wins.iter().any(|o| o.id != win && crate::neko_perch::full(o.rect, mon)),
        change,
    })
}

/// 올라탄 창 윗변이 다 읽은 발판에 없거나 바뀌었다(`perch_lost`). 붙들면(true) 이번엔 발판을 안 보내고 다음 틱에 다시 읽는다 —
/// 엔진은 지난 발판을 그대로 둔다. 안 붙들면 그대로 보낸다(없으면 엔진이 떨어뜨린다). 두 번째는 로그에 남길 까닭.
/// - 주인이 고양이 곁에 없으면(`cat_here` 거짓 — 고양이 창이 지금 데스크탑에 없거나 전체 화면 창이 덮었다) 붙든다: 넘겨 떠나는
///   중이다(알림은 넘김이 끝난 뒤에 와, 그 전에 옛 데스크탑 창이 목록에서 빠지거나 새 데스크탑 창에 가린다). 떠난 동안 그 창은 닫힌
///   게 아니다 — 닫혔어도 돌아와서 다시 본다.
/// - 주인이 돌아온 지 PERCH_HOLD 안이면 붙든다: 데스크탑이 미끄러져 들어오는 동안 그 창이 아직 없거나 가렸다고 나올 수 있다.
///   닫혔다고 나와도 한 번 더 본다.
/// - 붙든 지(`held` — 처음 없어진 때) PERCH_HOLD 안이면 붙든다: 넘김 알림은 미끄럼이 끝난 뒤에 오고, 돌아올 땐 고양이 창이
///   미끄럼 중에 벌써 지금 데스크탑에 있다고 나온다 — 알림 전까지는 넘기는 중인지 알 길이 없다.
/// - 그 밖엔 떨어뜨린다: 닫힘, 최소화·가림·그 창만 다른 데스크탑으로(PERCH_HOLD 늦게).
fn lost_perch(gone: bool, cat_here: bool, back_at: Option<Instant>, held: Option<Instant>, now: Instant) -> (bool, &'static str) {
    let fresh = |t: Option<Instant>| t.is_some_and(|t| now.saturating_duration_since(t) < PERCH_HOLD);
    if !cat_here {
        (true, "주인이 떠나는 중")
    } else if fresh(back_at) {
        (true, "막 돌아옴")
    } else if held.is_none() || fresh(held) {
        (true, "넘기는 중일 수 있음")
    } else if gone {
        (false, "닫힘")
    } else {
        (false, "최소화·가림·다른 데스크탑")
    }
}

/// 화면 창: 고양이가 주인이 없어진 걸 알아채고 두리번거린 뒤 찾으러 간다 — 고양이 창을 지금 데스크탑으로 옮긴다(숨긴 채. 화면 창이
/// 가장자리 밖에 세우고 그린 뒤 `neko_screen_reveal`). 반환: "left"·"right" 옮겼다 — 그쪽 끝에서 들어온다(떠날 때 본 미끄럼,
/// 사용자 2026-12-16 '오른쪽 데스크탑으로 갔는데 오른쪽에서 걸어 들어옴'), "moved" 옮겼다 — 쪽은 모른다(가까운 끝),
/// "here" 그새 주인이 돌아와 이미 같은 데스크탑(옮기지 않는다), "away" 못 옮겼다.
pub fn follow_owner(app: &AppHandle) -> Result<&'static str, AppError> {
    let win = app.get_webview_window(LABEL).ok_or("화면 창이 없어.")?;
    let ns = win.ns_window()? as usize;
    let r = move_to_active_space(app, ns, true)?;
    log::info!(target: "space", "주인 찾으러 가기: {r}");
    let mut st = STATE.lock()?;
    let r = came_in(r, st.left_by);
    if r != "here" && r != "away" {
        st.hidden_at = Some(Instant::now()); // 안 그려도 REVEAL_AFTER 뒤엔 보인다
        st.perch_win = None; // 창에서 내려와 왔다(엔진 arrive) — 옛 데스크탑의 그 창은 붙들지 않는다
        log::info!(target: "neko", "찾아와 {}", match st.left_by {
            Some(Side::Left) => "왼쪽 끝에서 들어온다 — 떠날 때 고양이 데스크탑이 왼쪽으로 미끄러졌다(주인은 오른쪽 데스크탑에)",
            Some(Side::Right) => "오른쪽 끝에서 들어온다 — 떠날 때 고양이 데스크탑이 오른쪽으로 미끄러졌다(주인은 왼쪽 데스크탑에)",
            None => "가까운 끝에서 들어온다 — 떠날 때 미끄럼을 못 봤다",
        });
    }
    if r != "away" {
        owner_moved(&mut st, true);
    }
    Ok(r)
}

/// 옮겼으면(`moved`) 떠날 때 본 미끄럼 쪽(`left_by`)을 들어올 끝으로 돌려준다("left"·"right" — 모르면 "moved": 엔진이 가까운 끝).
/// "here"·"away" 는 그대로
fn came_in(r: &'static str, left_by: Option<Side>) -> &'static str {
    match (r, left_by) {
        ("moved", Some(Side::Left)) => "left",
        ("moved", Some(Side::Right)) => "right",
        _ => r,
    }
}

/// 고양이 창을 지금 데스크탑으로(공식 기능 두 단계 — `macos::join_active_space` 뒤 SPACE_SETTLE 지나 `settle_space`). `hide` 면 숨긴 채(찾아와
/// 끝 밖에서 들어오기 — 화면 창이 그린 뒤 보인다), 아니면 보이는 채(잡고 넘김). main thread 가 아닌 데서 부른다(그사이 기다린다).
/// 반환: "moved"·"here"(이미 지금 데스크탑)·"away"(못 옮김 — 다시 보인다)
fn move_to_active_space(app: &AppHandle, ns: usize, hide: bool) -> Result<&'static str, AppError> {
    let here = on_main(app, move || unsafe {
        let ns = ns as *mut objc2::runtime::AnyObject;
        if macos::on_active_space(ns) {
            return true;
        }
        if hide {
            macos::hide(ns);
        }
        macos::join_active_space(ns);
        false
    })?;
    if here {
        return Ok("here");
    }
    std::thread::sleep(SPACE_SETTLE);
    let moved = on_main(app, move || unsafe {
        let ns = ns as *mut objc2::runtime::AnyObject;
        let moved = macos::settle_space(ns);
        if !moved {
            macos::reveal(ns);
        }
        moved
    })?;
    Ok(if moved { "moved" } else { "away" })
}

/// 빠른 질문 창을 열었다(⌃⇧N — 주인이 네코를 불렀다). 고양이가 다른 데스크탑에 남아 있으면 들린다: 한가하면 기다리지 않고 바로
/// 찾으러 온다(자는 중·활동 중·토라짐이면 그대로 — 엔진 `call`).
pub fn call(app: &AppHandle) {
    if STATE.lock().is_ok_and(|st| st.on && !st.owner_here) {
        let _ = app.emit_to(LABEL, "neko-screen-call", ());
    }
}

/// 화면 자리가 켜져 있는 동안 돈다. 꺼지면 다음 깸에서 끝난다(다시 켜면 새로 뜬다).
fn poll(app: AppHandle) {
    let mut tick: u32 = 0;
    let mut sent: Option<[f64; 2]> = None;
    let mut away_sent: Option<Side> = None;
    loop {
        let active = match STATE.lock() {
            Ok(st) if st.on => st.active == Some(true),
            Ok(mut st) => {
                st.poller = false;
                return;
            }
            Err(_) => return,
        };
        if !active || tick % SLOW_TICKS == 0 {
            survey(&app);
            watch_front(&app);
        }
        // 주인이 다른 데스크탑에 가 있으면 커서·발판은 안 읽는다(고양이는 옛 데스크탑에서 제 할 일을 한다 — 옛 창은 화면 목록에 없어
        // 읽으면 발판이 다 사라져 떨어진다)
        let here = STATE.lock().is_ok_and(|st| st.owner_here);
        let near = active && here && follow(&app, &mut sent, &mut away_sent);
        if active && here {
            perch_tick(&app);
            watch_slide(&app);
        } else {
            sent = None;
        }
        let (mut late, mut resync, mut grab) = (false, false, false);
        if let Ok(mut st) = STATE.lock() {
            late = st.hidden_at.is_some_and(|t| t.elapsed() > REVEAL_AFTER);
            if late {
                note_cross(&mut st, |c, _| c.forced = true);
            }
            resync = st.hidden_at.is_none() && st.resync_at.is_some_and(|t| t <= Instant::now());
            if resync {
                st.resync_at = None;
            }
            grab = (st.grabbing && st.grab_cat) || riding(&st);
        }
        if late {
            let _ = reveal(&app, LABEL);
        }
        if resync {
            // 메인 창이 neko-screens 로 선물을 다시 나눈다
            let _ = sync(&app);
        }
        tick = tick.wrapping_add(1);
        std::thread::sleep(if !active { SLOW } else if grab { GRAB_TICK } else if near { TICK } else { FAR_TICK });
    }
}

/// 커서를 화면 창에 보내고 클릭 통과를 맞춘다(고양이 창·선물 창). 커서가 다른 모니터면 고양이를 잡고 끄는
/// 중엔 창을 그리로 옮기고, 아니면 한동안 머문 뒤 그쪽을 알린다(`neko-screen-away`).
/// 커서가 고양이나 선물 근처인가(이때만 30Hz). `cat`·`gifts` 는 전역 좌표. 고양이 자리를 아직 모르면 근처로 본다.
fn cursor_near(mouse: [f64; 2], cat: Option<[f64; 2]>, mut gifts: impl Iterator<Item = [f64; 4]>) -> bool {
    cat.map_or(true, |c| (c[0] - mouse[0]).hypot(c[1] - mouse[1]) < NEAR_CAT)
        || gifts.any(|r| inside([r[0] - NEAR_GIFT, r[1] - NEAR_GIFT, r[2] + 2.0 * NEAR_GIFT, r[3] + 2.0 * NEAR_GIFT], mouse))
}

/// 반환: 다음에도 30Hz 로 읽을까(커서가 고양이·선물 근처거나 누르는·잡는 중).
fn follow(app: &AppHandle, sent: &mut Option<[f64; 2]>, away_sent: &mut Option<Side>) -> bool {
    let Some(win) = app.get_webview_window(LABEL) else { return true };
    let Ok(Some(p)) = on_main(app, || unsafe { macos::probe() }) else { return true };
    let Ok(mut st) = STATE.lock() else { return true };
    let Some(cur) = pick(&st.screens, st.at) else { return true };
    // 누른 순간: 그 누름을 받지 않은 창(다른 데 누름)은 띄운 메뉴를 닫는다
    if p.down && !st.was_down {
        let took = if st.catching { Some(LABEL.to_string()) } else { st.decor_catching.clone() };
        press_out(app, took.as_deref());
    }
    st.was_down = p.down;
    let file_drag;
    (file_drag, st.drag_base) = file_drag_step(p.down, p.drag, st.drag_base, st.drag_out);
    st.file_drag_at = file_drag.then(|| st.file_drag_at.unwrap_or_else(Instant::now));
    if !p.down {
        st.drag_out = false;
        st.held = None;
        st.last_cross = None;
    }
    // 파일을 끄는 중엔 잡기를 시작하지 않는다 — 잡으면 놓을 때까지 화면 전체가 받아 Finder 에 못 놓는다
    (st.grabbing, st.grab_cat) = grab_step(p.down, st.catching && !file_drag, st.grabbing, st.grab_cat, st.catch_cat);
    if st.drag_out {
        (st.grabbing, st.grab_cat) = (false, false);
    }
    st.decor_grab = decor_grab_step(p.down, st.decor_grab.take(), st.decor_catching.clone());
    let [ox, oy, ..] = cur.rect;
    let under = st.screens.iter().find(|s| inside(s.rect, p.mouse)).copied();
    // 고양이·선물에서 멀면 화면 창엔 커서를 안 보내고(hit·쓰다듬기 없음) 10Hz 로만 읽는다. 누르거나 잡는 중이면 늘 근처
    let busy = p.down || st.grabbing || st.catching || st.decor_grab.is_some() || st.decor_catching.is_some();
    let gifts = under.into_iter().flat_map(|s| {
        let labels = [decor_label(&s.id), wall_label(&s.id)];
        st.boxes.iter().filter(move |(l, _)| labels.contains(l)).flat_map(move |(_, b)| b.iter().map(move |r| [s.rect[0] + r[0], s.rect[1] + r[1], r[2], r[3]]))
    });
    let near = busy || cursor_near(p.mouse, st.cat_at.map(|c| [ox + c[0], oy + c[1]]), gifts);
    // 선물 창에서 선물을 끄는 동안 고양이 창은 커서를 못 본다 — 끌던 선물로 고양이를 비벼도 쓰다듬기가 아니다
    let cursor = (near && st.decor_grab.is_none() && inside(cur.rect, p.mouse)).then(|| [p.mouse[0] - ox, p.mouse[1] - oy]);
    if cursor != *sent {
        *sent = cursor;
        let _ = app.emit_to(LABEL, "neko-screen-cursor", cursor);
    }
    let mut other = if inside(cur.rect, p.mouse) { None } else { under };
    // 고양이를 끄는 중: 고양이(목덜미)가 다른 모니터에 들어가면 창을 옮긴다 — 경계에서 건너가 튀지 않는다
    if let (true, None, Some((h, told))) = (st.grabbing && st.grab_cat, st.hidden_at, st.held) {
        let at = [ox + h[0], oy + h[1]];
        let now = Instant::now();
        if let Some(to) = drag_to(&st.screens, cur.rect, at, st.last_cross.map(|(_, r)| r)) {
            let last = st.last_cross.map(|(t, left)| (now.saturating_duration_since(t).as_millis(), left == to.rect));
            st.last_cross = Some((now, cur.rect));
            let c = Crossed { at, told, hand: p.mouse, depth: beyond(cur.rect, at), hid: now, moved: None, asked: None, shown: None, forced: false, last };
            drop(st);
            move_to(app, &win, to, drag_shift(cur.rect, to.rect), Some(c));
            return true;
        }
    }
    // 마당 선물을 끄는 중(고양이 창 = 엔진이 잡은 선물, 아니면 선물 창): 선물은 그 창의 모니터 끝에서 멈추고, 고양이도
    // 커서를 따라 건너가지 않는다. 커서가 다른 모니터면 그 자리를 끄는 창에 알린다 — 놓으면 그 모니터로 옮긴다
    // (remoteNeko). 놓는 순간엔 지우지 않는다(pointerup 이 늦게 닿아도 창이 자리를 알게). 창이 다음에 누를 때 지운다
    let drag = if st.grabbing && !st.grab_cat {
        Some((LABEL.to_string(), cur.rect))
    } else {
        st.decor_grab.as_ref().and_then(|l| st.screens.iter().find(|s| decor_label(&s.id) == *l || wall_label(&s.id) == *l).map(|s| (l.clone(), s.rect)))
    };
    if let Some((label, home)) = drag {
        let e = under
            .filter(|o| o.rect != home)
            .map(|o| Elsewhere { screen: uuid_str(&o.id), x: p.mouse[0] - o.rect[0], y: p.mouse[1] - o.rect[1] });
        if e != st.elsewhere {
            st.elsewhere = e.clone();
            let _ = app.emit_to(&label, "neko-screen-elsewhere", e);
        }
        other = None;
    } else if !p.down {
        st.elsewhere = None;
    }
    st.away = match (other, st.away) {
        (Some(to), Some((t, since))) if t.rect == to.rect => Some((t, since)),
        (Some(to), _) => Some((to, Instant::now())),
        (None, _) => None,
    };
    let away = st.away.filter(|(_, since)| since.elapsed() >= AWAY_AFTER).map(|(t, _)| side_of(cur.rect, t.rect));
    // 파일을 끄는 중이면 그 자리를(§7) — 고양이가 커서 쪽으로 오고 입을 벌린다. 다른 모니터에서 들고 있으면 하던 것을 멈추고
    // 건너온다: away 보다 먼저 보내야 화면 창이 걸어 나가라고 할 때 활동이 끝나 있다
    let calls = file_calls(inside(cur.rect, p.mouse), away.is_some(), st.file_drag_at.map(|t| t.elapsed()));
    let fd = calls.then(|| [p.mouse[0] - ox, p.mouse[1] - oy]);
    if fd != st.file_drag_sent {
        st.file_drag_sent = fd;
        let _ = app.emit_to(LABEL, "neko-screen-file-drag", fd);
    }
    if away != *away_sent {
        *away_sent = away;
        let _ = app.emit_to(LABEL, "neko-screen-away", away);
    }
    let fresh = st.catch_at.is_some_and(|t| t.elapsed() < CATCH_TTL);
    let want = !st.drag_out && wants_clicks(st.grabbing, fresh, cursor.is_some(), p.option, p.down, file_drag);
    if want != st.catching {
        st.catching = want;
        let _ = win.set_ignore_cursor_events(!want);
    }
    // 선물 창·액자 창: 커서 밑 모니터의 선물 칸 안인가(바닥 선물이 액자 앞이라 선물 창부터)
    let hover = under.and_then(|s| {
        let pt = [p.mouse[0] - s.rect[0], p.mouse[1] - s.rect[1]];
        hover_label(&st.boxes, [decor_label(&s.id), wall_label(&s.id)], pt)
    });
    let target = decor_target(st.decor_grab.clone(), hover, st.catching, p.option, p.down);
    if target != st.decor_catching {
        for (label, on) in [(&st.decor_catching, false), (&target, true)] {
            if let Some(w) = label.as_ref().and_then(|l| app.get_webview_window(l)) {
                let _ = w.set_ignore_cursor_events(!on);
            }
        }
        st.decor_catching = target;
    }
    near
}

/// 누름을 받지 않은 마당 창들(고양이 창·선물 창)에 다른 데를 눌렀다고 알린다.
fn press_out(app: &AppHandle, took: Option<&str>) {
    for label in app.webview_windows().into_keys() {
        if (label == LABEL || is_gift_win(&label)) && Some(label.as_str()) != took {
            let _ = app.emit_to(&label, "neko-screen-press-out", ());
        }
    }
}

/// 개발 빌드 캣타워 표시(`neko-screen-perch-debug`): 창마다 표시와 그때의 발판·벽 전체. 끄면 null.
#[derive(Serialize, Clone, Debug, PartialEq)]
struct PerchDebugFrame {
    wins: Vec<PerchDebug>,
    perches: Perches,
}

/// 창 하나: 자리(화면 창 좌표)·앱 이름·층·발판이 없는 까닭.
#[derive(Serialize, Clone, Debug, PartialEq)]
struct PerchDebug {
    win: u32,
    owner: String,
    layer: i32,
    rect: [f64; 4],
    why: Option<&'static str>,
}

/// 고양이 데스크탑이 미끄러지는 중인가: 고양이 창은 모니터 전체 크기로 놓이는데(`place`·`move_to`), 창 서버가 같은 크기로 다른
/// 자리에 있다고 한다(`cat` — 고양이 창의 창 서버 자리). 데스크탑을 넘기는 동안 그 데스크탑 창들은 미끄러지는 자리로 읽힌다
/// (523f22f 뒤 로그: 올라탄 창이 [1729, 209, …] → [2850, 209, …], 돌아올 땐 [484, …] 에서) — 그 사이 읽은 발판으로 타고 가거나
/// 떨어지면 안 된다. 데스크탑은 옆으로만 미끄러진다 — 크기·높이가 다르거나 못 읽으면 아니라고 본다(모르면 지금처럼).
/// 반환은 미끄러지는 쪽: 왼쪽(창이 모니터보다 왼쪽)이면 주인은 오른쪽 데스크탑으로 가는 중이다.
fn slide_side(cat: Option<[f64; 4]>, mon: [f64; 4]) -> Option<Side> {
    let near = |a: f64, b: f64| (a - b).abs() < 0.5;
    cat.filter(|r| near(r[1], mon[1]) && near(r[2], mon[2]) && near(r[3], mon[3]) && !near(r[0], mon[0]))
        .map(|r| if r[0] < mon[0] { Side::Left } else { Side::Right })
}

/// 고양이 창의 창 서버 자리(못 읽으면·화면에 없으면 None)
fn cat_seen(app: &AppHandle) -> Option<[f64; 4]> {
    cat_window_id(app).and_then(|id| match unsafe { crate::neko_perch::macos::window_seen(id) } {
        crate::neko_perch::macos::Seen::At(r) => Some(r),
        _ => None,
    })
}

/// 주인이 곁에 있는 동안 틱마다: 고양이 데스크탑이 미끄러지면 그 쪽을 적어 둔다(바닥에 있어도 — 발판은 띄엄띄엄 읽어 짧은 미끄럼을
/// 놓친다). 넘겨 떠나면 `owner_moved` 가 남겨, 찾아올 때 그쪽 끝에서 들어온다
fn watch_slide(app: &AppHandle) {
    let cat = cat_seen(app);
    let Ok(mut st) = STATE.lock() else { return };
    let Some(mon) = pick(&st.screens, st.at).map(|s| s.rect) else { return };
    if let Some(side) = slide_side(cat, mon) {
        st.slid = Some((side, Instant::now()));
    }
}

/// 미끄럼으로 발판을 이보다 오래 멈추지는 않는다 — 고양이 창이 늘 옆으로 비켜 읽히는 설정이 있어도 발판이 영영 멈추지 않게
const SLIDE_MAX: Duration = Duration::from_secs(3);

/// 고양이 창의 창 서버 번호(NSWindow windowNumber, 공식). 창마다 한 번 읽어 둔다
fn cat_window_id(app: &AppHandle) -> Option<u32> {
    let ns = app.get_webview_window(LABEL)?.ns_window().ok()? as usize;
    if let Some((_, id)) = STATE.lock().ok()?.cat_cg.filter(|c| c.0 == ns) {
        return Some(id);
    }
    let n = on_main(app, move || unsafe { macos::window_number(ns as *mut objc2::runtime::AnyObject) }).ok()?;
    let id = u32::try_from(n).ok().filter(|&i| i > 0)?;
    STATE.lock().ok()?.cat_cg = Some((ns, id));
    Some(id)
}

/// 창을 읽은 뒤(같은 틱에 — 읽기 전에 미끄럼이 시작됐으면 고양이 창도 이미 옮겨져 보인다) 고양이 데스크탑이 미끄러지는 중이면
/// 이번 발판은 버리고 멈춘다(true): 보내지 않고, 읽은 창 자리(`wins`)도 안 고친다 — 끝나면 미끄럼 전 자리와 견준다. 엔진의
/// 고양이는 그 창 위 그대로, 화면에선 고양이 창과 그 창이 함께 미끄러진다.
fn hold_for_slide(app: &AppHandle, mon: [f64; 4]) -> bool {
    let cat = cat_seen(app);
    let Ok(mut st) = STATE.lock() else { return false };
    if slide_side(cat, mon).is_none() {
        st.sliding = None;
        return false;
    }
    let since = *st.sliding.get_or_insert_with(|| {
        let at = cat.map(|r| format!("{r:.0?}")).unwrap_or_default();
        log::info!(target: "neko", "고양이 데스크탑이 미끄러지는 중 — 발판을 멈춘다(고양이 창 {at}, 모니터 {mon:.0?})");
        Instant::now()
    });
    if since.elapsed() > SLIDE_MAX {
        return false; // 너무 길다 — 지금처럼 읽는다
    }
    st.perch_at = None;
    st.perch_seen = None;
    st.ride = None;
    true
}

/// 캣타워: 창 목록을 읽어 발판·벽을 화면 창에 보낸다(바뀔 때만). 고양이가 창 근처면 0.5초, 멀면 2초마다 다 읽고, 그
/// 사이엔 올라탄 창만 0.1초마다(타고 가는 중엔 폴러 틱 16ms 마다) 읽어 움직였으면 그 창 것만(partial) 보낸다. 움직인 만큼
/// (`ride`)을 같이 보내 엔진이 고양이를 옮겨 태우고, 너무 빠르면 안 보내 엔진이 떨어뜨린다. '항상 위'가 꺼져 있으면(고양이가
/// 창 아래) 비운다.
fn perch_tick(app: &AppHandle) {
    let Ok(st) = STATE.lock() else { return };
    let Some(cur) = pick(&st.screens, st.at) else { return };
    let ground = cur.layout.ground;
    if !st.on_top {
        let empty = Perches::default();
        drop(st);
        send_perches(app, empty, true);
        return;
    }
    let near = st.cat_at.map_or(true, |c| {
        let g = [cur.rect[0] + c[0], cur.rect[1] + c[1]];
        st.wins.iter().any(|w| {
            let [x, y, ww, h] = w.rect;
            g[0] > x - NEAR_PT && g[0] < x + ww + NEAR_PT && g[1] > y - NEAR_PT && g[1] < y + h + NEAR_PT
        })
    });
    let every = if near { PERCH_NEAR } else { PERCH_FAR };
    let (due, perch_win) = (st.perch_at.map_or(true, |t| t.elapsed() >= every), st.perch_win);
    drop(st);
    if due {
        let listed = unsafe { crate::neko_perch::macos::windows() };
        if hold_for_slide(app, cur.rect) {
            return;
        }
        let wins: Vec<Win> = listed.iter().map(|l| Win { id: l.id, rect: l.rect, perch: true }).collect();
        let (mut p, why) = explain(&wins, cur.rect, ground, None);
        // 올라탄 창 윗변이 없어지거나 다른 창 때문에 바뀌면 보내기 전에 붙들지 정한다 — 넘기는 동안 섞인 목록으로 떨어뜨리지 않게
        // 다 읽는 사이에 올라탄 창이 움직였어도 타고 간다(목록이 바뀌기 전 자리와 견준다)
        let Ok(mut st) = STATE.lock() else { return };
        let ride = perch_win.and_then(|w| wins.iter().find(|o| o.id == w)).and_then(|o| ride_of(&mut st, o.id, o.rect));
        let sent = st.perches_sent.as_ref().map(|s| s.tops.as_slice());
        let lost = perch_lost(&wins, &p.tops, st.perch_win, cur.rect, &st.wins, sent, ride.is_some());
        drop(st);
        if let Some(lost) = lost {
            if hold_perch(app, &lost) {
                return;
            }
        } else if let Some(t) = STATE.lock().ok().and_then(|mut st| st.perch_held.take()) {
            log::info!(target: "neko", "올라탄 창이 다시 보인다(붙든 지 {}ms)", t.elapsed().as_millis());
        }
        let debug_on = cfg!(debug_assertions) && STATE.lock().is_ok_and(|st| st.perch_debug_on);
        let debug = debug_on.then(|| {
            let [ox, oy, ..] = cur.rect;
            let wins = listed
                .iter()
                .zip(why)
                .map(|(l, why)| PerchDebug { win: l.id, owner: l.owner.clone(), layer: l.layer, rect: [l.rect[0] - ox, l.rect[1] - oy, l.rect[2], l.rect[3]], why })
                .collect();
            PerchDebugFrame { wins, perches: p.clone() }
        });
        let mut debug_new = None;
        if let Ok(mut st) = STATE.lock() {
            p.ride = ride;
            st.wins = wins;
            st.perch_at = Some(Instant::now());
            if debug.is_some() && st.perch_debug != debug {
                st.perch_debug = debug.clone();
                debug_new = debug;
            }
        }
        if let Some(d) = debug_new {
            let _ = app.emit_to(LABEL, "neko-screen-perch-debug", d);
        }
        send_perches(app, p, true);
        return;
    }
    // 올라탄 창: 그 창만 0.1초마다(타고 가는 중엔 매 틱) — 움직였으면 그 창 것과 움직인 만큼을 보낸다. 안 보이면(닫힘·최소화·
    // 다른 Space) 다음 틱에 다 읽는다 — 붙들지(hold_perch) 떨어뜨릴지(그 창 발판 없이 보내 엔진이 떨어뜨린다) 거기서 정한다
    let Some(win) = perch_win else { return };
    if STATE.lock().is_ok_and(|st| !riding(&st) && st.perch_seen.is_some_and(|s| s.0 == win && s.2.elapsed() < PERCH_WATCH)) {
        return;
    }
    let rect = match unsafe { crate::neko_perch::macos::window_seen(win) } {
        crate::neko_perch::macos::Seen::At(r) => Some(r),
        _ => None,
    };
    if hold_for_slide(app, cur.rect) {
        return;
    }
    let Ok(mut st) = STATE.lock() else { return };
    let Some(rect) = rect else {
        st.perch_at = None;
        st.perch_seen = None;
        st.ride = None;
        return;
    };
    let ride = ride_of(&mut st, win, rect);
    let Some(w) = st.wins.iter_mut().find(|w| w.id == win) else { return };
    if w.rect == rect {
        return;
    }
    if ride.is_none() {
        // 타지 못할 만큼 옮겨졌다(너무 빠름·넘기는 미끄럼) — 다음 틱에 다 읽어 붙들지 정한다(`perch_lost` Moved)
        st.perch_at = None;
        return;
    }
    w.rect = rect;
    let mut p = perches(&st.wins, cur.rect, ground, Some(win));
    if let Some(sent) = st.perches_sent.as_mut() {
        sent.tops.retain(|t| t.win != win);
        sent.walls.retain(|t| t.win != win);
        sent.tops.extend(p.tops.iter().cloned());
        sent.walls.extend(p.walls.iter().cloned());
    }
    p.ride = ride;
    drop(st);
    send_perches(app, p, false);
}

/// 올라탄 창 윗변이 없어지거나 바뀌었을 때(`perch_lost`): 붙들면(lost_perch) 다음 틱에 다시 읽게 하고 true. 붙들기 시작·떨어뜨림을 로그에
/// 남긴다(배포 빌드에도 — 목록에 있었나·전체 화면 창·고양이 창이 지금 데스크탑에 있나)
fn hold_perch(app: &AppHandle, lost: &Lost) -> bool {
    let gone = !lost.listed && unsafe { crate::neko_perch::macos::window_seen(lost.win) } == crate::neko_perch::macos::Seen::Gone;
    let on_space = app
        .get_webview_window(LABEL)
        .and_then(|w| w.ns_window().ok())
        .map(|ns| ns as usize)
        .and_then(|ns| on_main(app, move || unsafe { macos::on_active_space(ns as *mut objc2::runtime::AnyObject) }).ok())
        .unwrap_or(true);
    let Ok(mut st) = STATE.lock() else { return false };
    let (hold, why) = lost_perch(gone, on_space && !lost.full_front, st.back_at, st.perch_held, Instant::now());
    let seen = format!(
        "{}{}{}",
        match lost.change {
            Change::Covered => "다른 창 때문에 바뀜".to_string(),
            Change::Moved(a, b) => format!("타지 못하게 옮겨짐 {a:.0?} → {b:.0?}"),
            Change::Missing if lost.listed => "목록에 있음·가림".to_string(),
            Change::Missing => "목록에 없음".to_string(),
        },
        if lost.full_front { "·전체 화면 창" } else { "" },
        if on_space { "" } else { "·고양이 창이 지금 데스크탑에 없음" }
    );
    let (win, what) = (lost.win, match lost.change { Change::Missing => "없어", Change::Covered => "바뀌어", Change::Moved(..) => "옮겨져" });
    if hold {
        st.perch_at = None;
        st.perch_seen = None; // 붙든 동안 그 창 자리는 지난번 읽은 자리(`wins`)와 견준다 — 타고 갈 만큼도 거기서
        st.ride = None;
        if st.perch_held.is_none() {
            st.perch_held = Some(Instant::now());
            log::info!(target: "neko", "올라탄 창({win}) 윗변이 {what} 붙든다({why} — {seen})");
        }
    } else {
        let held = st.perch_held.take().map(|t| format!(", 붙든 지 {}ms", t.elapsed().as_millis())).unwrap_or_default();
        let then = match lost.change { Change::Missing => "없어 떨어뜨린다", Change::Covered => "바뀐 채 보낸다", Change::Moved(..) => "옮겨진 채 보낸다" };
        log::info!(target: "neko", "올라탄 창({win}) 윗변이 {then}({why} — {seen}{held})");
        if lost.change != Change::Covered {
            st.perch_win = None; // 엔진이 떨어뜨린다 — 화면 창이 알리기 전 다음 틱에 다시 붙들지 않게
        }
    }
    hold
}

/// 올라탄 창이 움직이는 중인가(마지막으로 움직인 뒤 RIDE_QUIET 안) — 그동안 폴러는 16ms 마다 돈다.
fn riding(st: &State) -> bool {
    st.ride.is_some_and(|r| r.0.elapsed() < RIDE_QUIET)
}

/// 올라탄 창(`win`)의 새 자리를 지난번 본 자리(처음이면 마지막으로 다 읽은 자리)와 견준다. 움직였으면 고양이가 따라갈 만큼 —
/// 너무 빠르면 None(엔진이 떨어뜨린다). 본 자리·때와 빠르기를 적는다.
fn ride_of(st: &mut State, win: u32, rect: [f64; 4]) -> Option<Ride> {
    let now = Instant::now();
    let base = st.perch_seen.filter(|s| s.0 == win).map(|s| (s.1, s.2)).or_else(|| Some((st.wins.iter().find(|w| w.id == win)?.rect, st.perch_at?)));
    st.perch_seen = Some((win, rect, now));
    let (old, at) = base?;
    if old == rect {
        return None;
    }
    let prev = riding(st).then(|| st.ride.map(|r| r.1)).flatten();
    let (ride, speed) = crate::neko_perch::ride(win, old, rect, now.duration_since(at).as_secs_f64(), prev);
    st.ride = ride.map(|_| (now, speed));
    ride
}

/// 발판·벽을 화면 창에(`neko-screen-perches`). 전체(full)는 지난번과 같으면 안 보낸다(타고 갈 만큼이 있으면 늘 보낸다). 화면 창이
/// 처음 뜰 때 가져가는 값(`perches_sent`)엔 타고 갈 만큼을 안 남긴다.
fn send_perches(app: &AppHandle, p: Perches, full: bool) {
    if full {
        let Ok(mut st) = STATE.lock() else { return };
        let bare = Perches { ride: None, ..p.clone() };
        if p.ride.is_none() && st.perches_sent.as_ref() == Some(&bare) {
            return;
        }
        st.perches_sent = Some(bare);
    }
    let _ = app.emit_to(LABEL, "neko-screen-perches", p);
}

/// 창을 `to` 모니터로 옮기고(숨긴 채) 화면 창에 세계를 옮기라고 알린다. 알림은 같은 main thread 차례에서 창보다 먼저
/// 보낸다 — 옮긴 뒤 폴러 스레드에서 보내면 그 틈에 새 창 좌표 포인터 알림이 앞질러, 엔진이 고양이를 반대쪽으로 끌고 창이
/// 오갔다. 옛 창 좌표 알림이 늦게 오는 건 엔진이 거른다(fromOldWindow).
///
/// 끄는 중이면 `crossed`(로그용)를 준다. 모니터 목록·선물 창 맞추기(`sync`)는 다시 보인 뒤 폴러가 한다(`resync_at`).
fn move_to(app: &AppHandle, win: &tauri::WebviewWindow, to: Screen, shift: [f64; 2], crossed: Option<Crossed>) {
    let Ok(ns) = win.ns_window() else { return };
    let (ns, app2) = (ns as usize, app.clone());
    let _ = on_main(app, move || {
        let ns = ns as *mut objc2::runtime::AnyObject;
        unsafe { macos::hide(ns) };
        let mut monitors = Vec::new();
        if let Ok(mut st) = STATE.lock() {
            let now = Instant::now();
            st.resync_at = Some(if crossed.is_some() { now + RESYNC_AFTER } else { now });
            st.crossed = crossed.map(|c| Crossed { hid: now, ..c });
            st.held = carry_held(st.held, shift);
            monitors = monitors_from(&st.screens, to.rect);
            st.at = Some(to.rect);
            st.layout = Some(to.layout);
            st.away = None;
            st.hidden_at = Some(Instant::now());
            st.perch_at = None; // 새 모니터 좌표로 다시(엔진은 shiftWorld 때 목록을 비운다 — 같아 보여도 꼭 보낸다)
            st.perches_sent = None;
            st.perch_win = None;
            st.perch_seen = None;
            st.ride = None;
            st.cat_at = None;
        }
        let _ = app2.emit_to(LABEL, "neko-screen-moved", Moved { layout: to.layout, shift, monitors });
        unsafe { macos::set_frame(ns, to.cocoa) };
        if let Ok(mut st) = STATE.lock() {
            note_cross(&mut st, |c, ms| c.moved = Some(ms));
        }
    });
}

/// 잡고 건너는 중이면 숨긴 때부터의 ms 를 적는다(로그용).
fn note_cross(st: &mut State, f: impl FnOnce(&mut Crossed, u128)) {
    if let Some(c) = &mut st.crossed {
        let ms = c.hid.elapsed().as_millis();
        f(c, ms);
    }
}

/// 화면 창: 고양이가 `side` 쪽 끝을 넘어갔다. 건너갈 모니터가 있으면 창을 옮기고 true, 없으면 false — 화면 창이 벽을 닫아
/// 고양이를 걸어 들인다.
pub fn cross(app: &AppHandle, side: Side, fly: bool) -> Result<bool, AppError> {
    let Some(win) = app.get_webview_window(LABEL) else { return Ok(false) };
    let (to, shift) = {
        let st = STATE.lock()?;
        let Some(from) = pick(&st.screens, st.at) else { return Ok(false) };
        if fly {
            // 날아 돌아가는 중(세게 던져져 잡혔던 모니터로 — 사용자 2026-12-16: 원래 모니터로 못 넘어가 부딪혀 내려앉았다): 커서와 상관없이
            // 그쪽에 맞닿은 모니터로. 공중이라 바닥 맞추기 없이 끌어 건너기처럼 전역 자리 그대로 옮긴다
            let Some(to) = beside(&st.screens, from, side) else { return Ok(false) };
            (to, drag_shift(from.rect, to.rect))
        } else {
            let Some(to) = walk_to(&st.screens, from, st.away.map(|a| a.0), side, st.owner_here) else { return Ok(false) };
            (to, walk_shift(side, from.layout, to.layout))
        }
    };
    move_to(app, &win, to, shift, None);
    Ok(true)
}

/// 걸어서 `side` 끝을 넘었을 때 건너갈 모니터: 커서가 한동안 머문 모니터(`away`)가 그쪽이면 거기(주인 따라가기), 아니면 그쪽에
/// 맞닿은 모니터(혼자 돌아다니기 — 사용자 2026-12-16 '여러 모니터 맘대로', 커서와 상관없이). 주인이 다른 데스크탑에 있으면
/// (`owner_here` 거짓) 안 건넌다 — 모니터마다 데스크탑이 따로라 엉뚱한 데스크탑으로 간다.
fn walk_to(screens: &[Screen], from: Screen, away: Option<Screen>, side: Side, owner_here: bool) -> Option<Screen> {
    if !owner_here {
        return None;
    }
    away.filter(|to| side_of(from.rect, to.rect) == side).or_else(|| beside(screens, from, side))
}

/// from 의 그쪽 끝에 맞닿은(가로로 2pt 안, 세로로 겹치는) 모니터. 여럿이면 겹치는 높이가 가장 긴 것
fn beside(screens: &[Screen], from: Screen, side: Side) -> Option<Screen> {
    let [fx, fy, fw, fh] = from.rect;
    let overlap = |s: &Screen| (fy + fh).min(s.rect[1] + s.rect[3]) - fy.max(s.rect[1]);
    screens
        .iter()
        .filter(|s| s.rect != from.rect && overlap(s) > 0.0)
        .filter(|s| match side {
            Side::Right => (s.rect[0] - (fx + fw)).abs() < 2.0,
            Side::Left => (s.rect[0] + s.rect[2] - fx).abs() < 2.0,
        })
        .max_by(|a, b| overlap(a).total_cmp(&overlap(b)))
        .copied()
}

/// 마당 창(고양이 창·선물 창)이 첫 화면을 그렸다, 또는 고양이 창이 세계를 옮기고 새 자리에 그렸다 — 보인다.
/// 새로 만든 창은 투명도 0 으로 시작한다(`macos::setup`): 페이지가 그리기 전 한 프레임이 앱 바탕색으로 모니터를 덮어
/// 마당을 켤 때·모니터를 꽂을 때 깜빡였다.
pub fn reveal(app: &AppHandle, label: &str) -> Result<(), AppError> {
    if label != LABEL && !is_gift_win(label) {
        return Ok(());
    }
    let Some(win) = app.get_webview_window(label) else { return Ok(()) };
    let cat = label == LABEL;
    if cat {
        let mut st = STATE.lock()?;
        note_cross(&mut st, |c, ms| c.asked = c.asked.or(Some(ms)));
        st.hidden_at = None;
    }
    let ns = win.ns_window()? as usize;
    on_main(app, move || {
        unsafe { macos::reveal(ns as *mut objc2::runtime::AnyObject) };
        if let (true, Ok(mut st)) = (cat, STATE.lock()) {
            note_cross(&mut st, |c, ms| c.shown = c.shown.or(Some(ms)));
        }
    })
}

/// 모니터 목록·바닥, 멈춤 조건, 전체화면 영상.
fn survey(app: &AppHandle) {
    if app.get_webview_window(LABEL).is_none() {
        return;
    }
    let Ok(at) = STATE.lock().map(|st| st.at) else { return };
    let Ok(s) = on_main(app, move || unsafe { macos::survey(at) }) else { return };
    let changed = match STATE.lock() {
        Ok(mut st) => {
            let changed = st.asleep != s.asleep || st.video != s.video || st.screens != s.screens;
            st.asleep = s.asleep;
            st.video = s.video;
            changed
        }
        Err(_) => return,
    };
    if changed {
        let _ = sync(app);
    }
}

pub(crate) mod macos {
    use super::Screen;
    use crate::quick::macos::{make_panel, ns_string, to_rust};
    use objc2::msg_send;
    use objc2::runtime::{AnyClass, AnyObject, Bool};
    use objc2_foundation::NSRect;
    use std::ffi::c_void;

    /// make_panel 이 주는 것(모든 Space·전체화면 앱 위)에 더해: Mission Control 에서 옮겨지지
    /// 않고(Stationary), ⌘` 순환에 안 끼고(IgnoresCycle). 고양이 창만 모든 Space 를 뺀다(`setup` all_spaces) — 한 데스크탑에 있다.
    const CAN_JOIN_ALL_SPACES: usize = 1 << 0;
    const STATIONARY: usize = 1 << 4;
    const IGNORES_CYCLE: usize = 1 << 6;
    const FULL_SCREEN_AUXILIARY: usize = 1 << 8;
    /// NSStatusWindowLevel. 메뉴 막대(24)·Dock(20)·전체화면 앱 위.
    const STATUS_WINDOW_LEVEL: isize = 25;
    /// kCGDesktopIconWindowLevelKey. 액자 창은 늘 그 +1, '항상 위' 를 끄면 선물 창 +2·고양이 창 +3(모든 앱 창 아래).
    const DESKTOP_ICON_LEVEL_KEY: i32 = 18;
    const OPTION_KEY: usize = 1 << 19;

    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        fn CGWindowLevelForKey(key: i32) -> i32;
        fn CGSessionCopyCurrentDictionary() -> *const c_void;
        fn CGMainDisplayID() -> u32;
        fn CGDisplayIsAsleep(display: u32) -> u32;
        fn CGEventCreate(source: *const c_void) -> *const c_void;
        fn CGEventGetLocation(event: *const c_void) -> objc2_foundation::NSPoint;
        fn CGEventSourceButtonState(state: i32, button: u32) -> bool;
    }

    /// 커서(주 모니터 왼쪽 위 기준 pt, mouse_global 과 같은 좌표). 아무 스레드에서나 — 끌기 중엔 main thread 가 끌기에 묶인다.
    pub fn mouse_now() -> Option<[f64; 2]> {
        unsafe {
            let e = CGEventCreate(std::ptr::null());
            if e.is_null() {
                return None;
            }
            let p = CGEventGetLocation(e);
            CFRelease(e);
            Some([p.x, p.y])
        }
    }

    /// 왼쪽 버튼이 눌려 있나(kCGEventSourceStateCombinedSessionState, kCGMouseButtonLeft). 아무 스레드에서나.
    pub fn left_down() -> bool {
        unsafe { CGEventSourceButtonState(0, 0) }
    }
    #[link(name = "IOKit", kind = "framework")]
    extern "C" {
        fn IOPMCopyAssertionsByProcess(out: *mut *const c_void) -> i32;
    }
    #[link(name = "CoreFoundation", kind = "framework")]
    extern "C" {
        fn CFRelease(cf: *const c_void);
        fn CFUUIDGetUUIDBytes(uuid: *const c_void) -> UuidBytes;
    }
    /// CFUUIDBytes(바이트 16개짜리 구조체)
    #[repr(C)]
    struct UuidBytes([u8; 16]);
    #[link(name = "ColorSync", kind = "framework")]
    extern "C" {
        fn CGDisplayCreateUUIDFromDisplayID(display: u32) -> *const c_void;
    }

    /// NSScreen 의 모니터 UUID. 모르면 0 으로 채운 값에 displayID 를 넣는다(그 세션 안에서만 같다).
    unsafe fn display_uuid(screen: *mut AnyObject) -> [u8; 16] {
        let desc: *mut AnyObject = msg_send![screen, deviceDescription];
        let num: *mut AnyObject = msg_send![desc, objectForKey: ns_string(c"NSScreenNumber")];
        if num.is_null() {
            return [0; 16];
        }
        let display: u32 = msg_send![num, unsignedIntValue];
        let uuid = CGDisplayCreateUUIDFromDisplayID(display);
        if uuid.is_null() {
            let mut b = [0; 16];
            b[12..].copy_from_slice(&display.to_be_bytes());
            return b;
        }
        let b = CFUUIDGetUUIDBytes(uuid).0;
        CFRelease(uuid);
        b
    }

    pub struct Probe {
        pub mouse: [f64; 2],
        pub down: bool,
        pub option: bool,
        /// 끌기 페이스트보드의 changeCount(내용은 읽지 않는다)
        pub drag: isize,
    }

    pub struct Survey {
        pub screens: Vec<Screen>,
        pub asleep: bool,
        pub video: bool,
    }

    /// 패널로 바꾸고 클릭을 흘린다. ⌘H 로 앱을 숨겨도 마당(고양이·선물)은 남는다. 선물 창은 모든 데스크탑에(`all_spaces`), 고양이 창은
    /// 한 데스크탑에만 — 넘기면 옛 데스크탑과 함께 밀려 나가고, 찾으러 올 때 `join_active_space`·`settle_space` 로 옮긴다(사용자 결정 2026-12-09). main thread 전용.
    pub unsafe fn setup(window: *mut AnyObject, all_spaces: bool) -> bool {
        let ok = make_panel(window, false, false);
        let _: () = msg_send![window, setCollectionBehavior: behavior(all_spaces)];
        let _: () = msg_send![window, setIgnoresMouseEvents: Bool::YES];
        let _: () = msg_send![window, setCanHide: Bool::NO];
        // 페이지가 첫 화면을 그릴 때까지 안 보인다(`reveal`) — 그 전 한 프레임이 모니터를 덮지 않게
        let _: () = msg_send![window, setAlphaValue: 0.0f64];
        ok
    }

    /// 모니터 목록. 0번이 주 모니터(메뉴 막대가 있는 화면). main thread 전용.
    pub unsafe fn screens() -> Vec<Screen> {
        let Some(cls) = AnyClass::get(c"NSScreen") else { return vec![] };
        let list: *mut AnyObject = msg_send![cls, screens];
        let count: usize = msg_send![list, count];
        let mut out = Vec::with_capacity(count);
        let mut main_top = 0.0;
        for i in 0..count {
            let screen: *mut AnyObject = msg_send![list, objectAtIndex: i];
            let frame = rect4(msg_send![screen, frame]);
            let visible = rect4(msg_send![screen, visibleFrame]);
            if i == 0 {
                main_top = frame[1] + frame[3];
            }
            out.push(Screen { id: display_uuid(screen), rect: super::flip(frame, main_top), cocoa: frame, layout: super::layout_of(frame, visible) });
        }
        out
    }

    fn rect4(r: NSRect) -> [f64; 4] {
        [r.origin.x, r.origin.y, r.size.width, r.size.height]
    }

    fn ns_rect([x, y, w, h]: [f64; 4]) -> NSRect {
        NSRect::new(objc2_foundation::NSPoint::new(x, y), objc2_foundation::NSSize::new(w, h))
    }

    /// 마당 창의 층. 고양이(맨 위) > 선물(한 층 아래 — 고양이가 선물 앞) > 액자(바탕화면 아이콘 바로 위, 보통 앱 창 아래).
    #[derive(Clone, Copy, PartialEq, Eq, Debug)]
    pub enum Layer {
        Cat,
        Gift,
        Wall,
    }

    /// 그 층의 창 레벨. '항상 위'면 고양이는 상태 막대 층, 끄면 바탕화면 아이콘 위(액자 +1, 선물 +2, 고양이 +3 — 모든 앱 창 아래).
    /// 액자는 늘 아이콘 바로 위다(아이콘보다 아래면 Finder 바탕화면 창이 클릭을 다 가져가 못 끈다).
    pub fn level(layer: Layer, on_top: bool, icon: isize) -> isize {
        let top = if on_top { STATUS_WINDOW_LEVEL } else { icon + 3 };
        match layer {
            Layer::Cat => top,
            Layer::Gift => top - 1,
            Layer::Wall => icon + 1,
        }
    }

    /// 레벨을 맞추고 `frame`(AppKit 좌표) 모니터 전체를 덮은 뒤 올리거나 숨긴다(층은 `Layer`). main thread 전용.
    pub unsafe fn place(window: *mut AnyObject, show: bool, on_top: bool, frame: Option<[f64; 4]>, layer: Layer) {
        let level = level(layer, on_top, CGWindowLevelForKey(DESKTOP_ICON_LEVEL_KEY) as isize);
        let _: () = msg_send![window, setLevel: level];
        if let Some(frame) = frame {
            let now: NSRect = msg_send![window, frame];
            if rect4(now) != frame {
                let _: () = msg_send![window, setFrame: ns_rect(frame), display: false];
            }
        }
        if show {
            // 다른 데스크탑에 남아 있는 고양이 창은 그대로 둔다(앞으로 올리면 지금 데스크탑으로 끌려올 수 있다 — 찾으러 오는 건 고양이가 정한다)
            let shown: Bool = msg_send![window, isVisible];
            if !shown.as_bool() || on_active_space(window) {
                let _: () = msg_send![window, orderFrontRegardless];
            }
        } else {
            let _: () = msg_send![window, orderOut: std::ptr::null_mut::<AnyObject>()];
        }
    }

    /// 다른 모니터로 옮기기 전에 숨긴다. 옮긴 자리에 옛 그림이 한 프레임 비치지 않게 — 화면 창이 세계를
    /// 옮겨 다시 그린 뒤 `reveal`. main thread 전용.
    pub unsafe fn hide(window: *mut AnyObject) {
        let _: () = msg_send![window, setAlphaValue: 0.0f64];
    }

    /// main thread 전용.
    pub unsafe fn set_frame(window: *mut AnyObject, frame: [f64; 4]) {
        let _: () = msg_send![window, setFrame: ns_rect(frame), display: false];
    }

    /// main thread 전용.
    pub unsafe fn reveal(window: *mut AnyObject) {
        let _: () = msg_send![window, setAlphaValue: 1.0f64];
    }

    /// 커서(주 모니터 왼쪽 위 기준)·왼쪽 버튼·⌥. main thread 전용.
    pub unsafe fn probe() -> Option<Probe> {
        let event = AnyClass::get(c"NSEvent")?;
        let mouse = crate::capture::macos::mouse_global()?;
        let buttons: usize = msg_send![event, pressedMouseButtons];
        let flags: usize = msg_send![event, modifierFlags];
        // NSPasteboardNameDrag. 번호만 본다 — 다른 앱 페이스트보드 내용을 읽으면 개인정보 알림이 뜰 수 있다
        let board: *mut AnyObject = match AnyClass::get(c"NSPasteboard") {
            Some(cls) => msg_send![cls, pasteboardWithName: ns_string(c"Apple CFPasteboard drag")],
            None => std::ptr::null_mut(),
        };
        let drag: isize = if board.is_null() { 0 } else { msg_send![board, changeCount] };
        Some(Probe { mouse, down: buttons & 1 != 0, option: flags & OPTION_KEY != 0, drag })
    }

    /// 모니터 목록, 멈춤 조건, 고양이가 있는 모니터(`at`)의 전체화면 영상. main thread 전용.
    pub unsafe fn survey(at: Option<[f64; 4]>) -> Survey {
        let screens = screens();
        // ponytail: 잠자기는 주 디스플레이만 본다. 모니터마다 따로 자는 일이 잦으면 NSScreenNumber 로
        let asleep = locked() || CGDisplayIsAsleep(CGMainDisplayID()) != 0 || screen_saver();
        let video = super::pick(&screens, at).is_some_and(|s| video(s.rect));
        Survey { screens, asleep, video }
    }

    unsafe fn bool_of(dict: *mut AnyObject, key: &std::ffi::CStr) -> Option<bool> {
        let v: *mut AnyObject = msg_send![dict, objectForKey: ns_string(key)];
        (!v.is_null()).then(|| {
            let b: Bool = msg_send![v, boolValue];
            b.as_bool()
        })
    }

    fn behavior(all_spaces: bool) -> usize {
        (if all_spaces { CAN_JOIN_ALL_SPACES } else { 0 }) | FULL_SCREEN_AUXILIARY | STATIONARY | IGNORES_CYCLE
    }

    /// 창의 창 서버 번호(CGWindowID 와 같다). main thread 전용.
    pub unsafe fn window_number(window: *mut AnyObject) -> isize {
        msg_send![window, windowNumber]
    }

    /// 창이 지금 데스크탑(모니터마다 Spaces 를 따로 쓰면 그 모니터의 지금 데스크탑)에 있다. main thread 전용.
    pub unsafe fn on_active_space(window: *mut AnyObject) -> bool {
        let b: Bool = msg_send![window, isOnActiveSpace];
        b.as_bool()
    }

    /// 한 데스크탑에만 있는 창을 지금 데스크탑으로 옮기기 1단계 — 공식 기능만: 내렸다가(orderOut) 모든 데스크탑에 두고 앞으로 올린다.
    /// 같은 차례에 바로 빼면 창 서버가 안 받아 옛 데스크탑에 남았다(실기 2026-12-09) — 조금 뒤 `settle_space` 로 뺀다. main thread 전용.
    pub unsafe fn join_active_space(window: *mut AnyObject) {
        let _: () = msg_send![window, orderOut: std::ptr::null_mut::<AnyObject>()];
        let _: () = msg_send![window, setCollectionBehavior: behavior(true)];
        let _: () = msg_send![window, orderFrontRegardless];
    }

    /// 2단계: 다시 한 데스크탑에만 — 지금 데스크탑에 남는다. 반환: 지금 데스크탑에 있다. main thread 전용.
    pub unsafe fn settle_space(window: *mut AnyObject) -> bool {
        let _: () = msg_send![window, setCollectionBehavior: behavior(false)];
        on_active_space(window)
    }

    /// 데스크탑(Spaces)이 바뀔 때마다 `f`(NSWorkspace activeSpaceDidChange — 공식 알림만, 비공개 CGS 는 안 쓴다). 알림 센터가 블록을
    /// 들고 있다(앱이 끝날 때까지 지우지 않는다). main thread 에서 부른다 — 알림도 main thread 로 온다.
    pub unsafe fn watch_spaces(f: impl Fn() + 'static) {
        let Some(ws) = AnyClass::get(c"NSWorkspace") else { return };
        let ws: *mut AnyObject = msg_send![ws, sharedWorkspace];
        let center: *mut AnyObject = msg_send![ws, notificationCenter];
        if center.is_null() {
            return;
        }
        let block = block2::RcBlock::new(move |_note: *mut AnyObject| f());
        let _: *mut AnyObject = msg_send![center, addObserverForName: ns_string(c"NSWorkspaceActiveSpaceDidChangeNotification"),
            object: std::ptr::null_mut::<AnyObject>(), queue: std::ptr::null_mut::<AnyObject>(), usingBlock: &*block];
    }

    /// 화면이 잠겼거나 다른 사용자로 넘어갔다. 세션 정보를 못 읽으면(로그인 창) 잠긴 것으로 본다.
    /// `CGSSessionScreenIsLocked` 는 문서에 없는 키다 — 없어지면 디스플레이 잠자기 검사가 대부분 같이 잡는다.
    unsafe fn locked() -> bool {
        let dict = CGSessionCopyCurrentDictionary();
        if dict.is_null() {
            return true;
        }
        let d = dict as *mut AnyObject;
        let locked = bool_of(d, c"CGSSessionScreenIsLocked").unwrap_or(false);
        let on_console = bool_of(d, c"kCGSSessionOnConsoleKey").unwrap_or(true);
        CFRelease(dict);
        locked || !on_console
    }

    unsafe fn screen_saver() -> bool {
        let Some(ws) = AnyClass::get(c"NSWorkspace") else { return false };
        let ws: *mut AnyObject = msg_send![ws, sharedWorkspace];
        let front: *mut AnyObject = msg_send![ws, frontmostApplication];
        if front.is_null() {
            return false;
        }
        let id: *mut AnyObject = msg_send![front, bundleIdentifier];
        to_rust(id).as_deref() == Some("com.apple.ScreenSaver.Engine")
    }

    /// 그 모니터(전역 좌표)의 맨 앞 창이 모니터 전체를 덮고(전체화면), 그 앱이 화면 꺼짐을 막고 있다(영상·발표).
    unsafe fn video(s: [f64; 4]) -> bool {
        let windows = crate::capture::macos::windows();
        let [x, y, w, h] = s;
        let Some(front) =
            windows.iter().find(|t| t.rect.x < x + w && t.rect.y < y + h && t.rect.x + t.rect.w > x && t.rect.y + t.rect.h > y)
        else {
            return false;
        };
        super::covers(&front.rect, s) && keeps_display_awake(front.pid)
    }

    unsafe fn keeps_display_awake(pid: i32) -> bool {
        let mut dict: *const c_void = std::ptr::null();
        if pid <= 0 || IOPMCopyAssertionsByProcess(&mut dict) != 0 || dict.is_null() {
            return false;
        }
        let found = (|| {
            let num: *mut AnyObject = msg_send![AnyClass::get(c"NSNumber")?, numberWithInt: pid];
            let list: *mut AnyObject = msg_send![dict as *mut AnyObject, objectForKey: num];
            if list.is_null() {
                return Some(false);
            }
            let count: usize = msg_send![list, count];
            for i in 0..count {
                let a: *mut AnyObject = msg_send![list, objectAtIndex: i];
                let kind: *mut AnyObject = msg_send![a, objectForKey: ns_string(c"AssertType")];
                if matches!(to_rust(kind).as_deref(), Some("PreventUserIdleDisplaySleep" | "NoDisplaySleepAssertion")) {
                    return Some(true);
                }
            }
            Some(false)
        })()
        .unwrap_or(false);
        CFRelease(dict);
        found
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn yard_layers_put_frames_under_app_windows() {
        use super::macos::{level, Layer};
        // 바탕화면 아이콘 층(음수 큰 값) 기준
        let icon = -2147483603;
        // '항상 위': 고양이 > 선물 > (보통 앱 창 0) > 액자 > 아이콘
        assert!(level(Layer::Cat, true, icon) > level(Layer::Gift, true, icon));
        assert!(level(Layer::Gift, true, icon) > 0 && level(Layer::Wall, true, icon) < 0);
        assert_eq!(level(Layer::Wall, true, icon), icon + 1);
        // '항상 위' 끔: 모두 앱 창 아래, 그래도 고양이 > 선물 > 액자 > 아이콘
        let (c, g, w) = (level(Layer::Cat, false, icon), level(Layer::Gift, false, icon), level(Layer::Wall, false, icon));
        assert!(c > g && g > w && w > icon && c < 0);
    }

    #[test]
    fn hover_prefers_the_gift_window_over_the_frame_window() {
        let boxes = vec![("neko-wall-A".to_string(), vec![[0.0, 0.0, 100.0, 100.0]]), ("neko-decor-A".to_string(), vec![[50.0, 50.0, 20.0, 20.0]])];
        let labels = || ["neko-decor-A".to_string(), "neko-wall-A".to_string()];
        assert_eq!(hover_label(&boxes, labels(), [55.0, 55.0]).as_deref(), Some("neko-decor-A")); // 바닥 선물이 액자 앞
        assert_eq!(hover_label(&boxes, labels(), [10.0, 10.0]).as_deref(), Some("neko-wall-A"));
        assert_eq!(hover_label(&boxes, labels(), [150.0, 10.0]), None);
        assert!(is_gift_win("neko-wall-A") && is_gift_win("neko-decor-A") && !is_gift_win("neko-screen"));
    }

    use super::*;

    #[test]
    fn backdrop_is_read_only_with_permission_while_the_yard_shows() {
        let shown = || {
            let mut st = State::NEW;
            st.on = true;
            st.screens = vec![screen([0.0, 0.0, 1710.0, 1112.0], 1112.0), screen([1710.0, 0.0, 1920.0, 1080.0], 1112.0)];
            st
        };
        let at = [100.0, 900.0, 152.0, 152.0];
        assert_eq!(backdrop_rect(&shown(), true, at), Some(at));
        assert_eq!(backdrop_rect(&shown(), false, at), None, "권한이 없으면 읽지 않는다");
        let off: [fn(&mut State); 7] = [
            |st| st.on = false,
            |st| st.user_hidden = true,
            |st| st.capture = true,
            |st| st.video = true,
            |st| st.owner_here = false,
            |st| st.asleep = true,
            |st| st.hidden_at = Some(Instant::now()),
        ];
        for (i, f) in off.iter().enumerate() {
            let mut st = shown();
            f(&mut st);
            assert_eq!(backdrop_rect(&st, true, at), None, "{i}");
        }
        // 모니터 밖은 자르고, 다 밖이면 안 읽는다. 옆 모니터에선 그 모니터 원점
        assert_eq!(backdrop_rect(&shown(), true, [-100.0, 1050.0, 152.0, 152.0]), Some([0.0, 1050.0, 52.0, 62.0]));
        assert_eq!(backdrop_rect(&shown(), true, [-200.0, 0.0, 152.0, 152.0]), None);
        let mut st = shown();
        st.at = Some(st.screens[1].rect);
        assert_eq!(backdrop_rect(&st, true, at), Some([1810.0, st.screens[1].rect[1] + 900.0, 152.0, 152.0]));
    }

    #[test]
    fn backdrop_cells_report_the_read_share_of_the_photo_spot_and_the_same_none_cases() {
        let shown = || {
            let mut st = State::NEW;
            st.on = true;
            st.screens = vec![screen([0.0, 0.0, 1710.0, 1112.0], 1112.0), screen([1710.0, 0.0, 1920.0, 1080.0], 1112.0)];
            st
        };
        let at = [100.0, 900.0, 180.0, 144.0];
        // 모니터 안: 통째로 읽는다(몫 0~1)
        assert_eq!(backdrop_cells(&shown(), true, at), Some((at, [0.0, 0.0, 1.0, 1.0])));
        // 왼쪽이 모니터 밖으로 삐져나가면 잘리고, 읽은 몫이 그만큼 줄어 그 자리에 맞춘다
        let (read, frac) = backdrop_cells(&shown(), true, [-90.0, 1000.0, 180.0, 144.0]).unwrap();
        assert_eq!(read, [0.0, 1000.0, 90.0, 112.0]);
        assert_eq!(frac, [0.5, 0.0, 1.0, 112.0 / 144.0]);
        // 못 읽는 경우는 backdrop_rect 와 같다: 권한 없음·안 보임·다른 데스크탑·수면·창 옮기는 중·다 밖·빈 자리
        assert_eq!(backdrop_cells(&shown(), false, at), None);
        let off: [fn(&mut State); 7] = [
            |st| st.on = false,
            |st| st.user_hidden = true,
            |st| st.capture = true,
            |st| st.video = true,
            |st| st.owner_here = false,
            |st| st.asleep = true,
            |st| st.hidden_at = Some(Instant::now()),
        ];
        for (i, f) in off.iter().enumerate() {
            let mut st = shown();
            f(&mut st);
            assert_eq!(backdrop_cells(&st, true, at), None, "{i}");
        }
        assert_eq!(backdrop_cells(&shown(), true, [-300.0, 0.0, 180.0, 144.0]), None, "다 밖");
        assert_eq!(backdrop_cells(&shown(), true, [100.0, 100.0, 0.0, 144.0]), None, "빈 자리");
        // 옆 모니터에선 그 모니터 원점 기준 몫
        let mut st = shown();
        st.at = Some(st.screens[1].rect);
        let (read, frac) = backdrop_cells(&st, true, at).unwrap();
        assert_eq!(read, [1810.0, st.screens[1].rect[1] + 900.0, 180.0, 144.0]);
        assert_eq!(frac, [0.0, 0.0, 1.0, 1.0]);
    }

    #[test]
    fn clicks_only_on_a_fresh_hover_unless_grabbing() {
        // 고양이 위(방금 알림), 버튼 안 누름 → 받는다
        assert!(wants_clicks(false, true, true, false, false, false));
        // 알림이 오래됨(화면 창이 굳음) → 흘린다
        assert!(!wants_clicks(false, false, true, false, false, false));
        // ⌥ → 흘린다
        assert!(!wants_clicks(false, true, true, true, false, false));
        // 다른 앱에서 끌던 채로 들어옴 → 흘린다
        assert!(!wants_clicks(false, true, true, false, true, false));
        // 파일을 끌고 받는 자리에 들어옴 → 받는다(놓을 수 있게). 받는 자리 밖(알림 없음)이면 흘린다
        assert!(wants_clicks(false, true, true, false, true, true));
        assert!(!wants_clicks(false, false, true, false, true, true));
        // 다른 모니터 → 흘린다
        assert!(!wants_clicks(false, true, false, false, false, false));
        // 잡고 끄는 중 → 알림이 없고 화면 밖이어도 놓을 때까지 받는다
        assert!(wants_clicks(true, false, false, true, true, false));
    }

    #[test]
    fn a_file_drag_is_a_pasteboard_change_while_the_button_is_down() {
        // 떨어져 있는 동안은 번호를 따라간다
        assert_eq!(file_drag_step(false, 7, 3, false), (false, 7));
        // 누른 채 그대로(창 끌기·글 고르기) → 아니다. 바뀌었으면 끄는 중
        assert_eq!(file_drag_step(true, 7, 7, false), (false, 7));
        assert_eq!(file_drag_step(true, 8, 7, false), (true, 7));
        // 아치에서 우리가 내보내는 끌기는 치지 않는다
        assert_eq!(file_drag_step(true, 8, 7, true), (false, 7));
    }

    #[test]
    fn only_a_grabbed_cat_drags_the_window() {
        // 고양이 위에서 눌렀다: 고양이 잡기
        assert_eq!(grab_step(true, true, false, false, true), (true, true));
        // 선물 위에서 눌렀다: 잡기지만 고양이는 아니다. 끄는 길에 고양이 위를 지나가도 그대로다
        assert_eq!(grab_step(true, true, false, false, false), (true, false));
        assert_eq!(grab_step(true, true, true, false, true), (true, false));
        // 받는 중이 아닐 때 눌렀다(다른 앱 클릭): 잡기 아님
        assert_eq!(grab_step(true, false, false, false, true), (false, false));
        // 놓았다
        assert_eq!(grab_step(false, true, true, true, true), (false, false));
    }

    #[test]
    fn ground_sits_on_top_of_the_dock() {
        // 1512×982 화면, 아래 Dock 70pt, 위 메뉴 막대 33pt(AppKit 좌표는 왼쪽 아래 원점)
        let l = layout_of([0.0, 0.0, 1512.0, 982.0], [0.0, 70.0, 1512.0, 879.0]);
        assert_eq!(l, Layout { w: 1512.0, h: 982.0, ground: 912.0 });
        // Dock 이 옆에 있거나 숨으면 화면 맨 아래
        assert_eq!(layout_of([0.0, 0.0, 1512.0, 982.0], [60.0, 0.0, 1452.0, 949.0]).ground, 982.0);
    }

    #[test]
    fn only_a_window_over_the_whole_screen_is_full_screen() {
        use crate::capture::Rect;
        let main = [0.0, 0.0, 1512.0, 982.0];
        assert!(covers(&Rect { x: 0.0, y: 0.0, w: 1512.0, h: 982.0 }, main));
        // 최대화(메뉴 막대 아래부터)는 전체화면이 아니다
        assert!(!covers(&Rect { x: 0.0, y: 33.0, w: 1512.0, h: 879.0 }, main));
        // 오른쪽 모니터의 전체화면 창
        let right = [1512.0, -100.0, 1920.0, 1080.0];
        assert!(covers(&Rect { x: 1512.0, y: -100.0, w: 1920.0, h: 1080.0 }, right));
        assert!(!covers(&Rect { x: 0.0, y: 0.0, w: 1512.0, h: 982.0 }, right));
    }

    fn screen(cocoa: [f64; 4], main_top: f64) -> Screen {
        Screen { id: [cocoa[0] as u8; 16], rect: flip(cocoa, main_top), cocoa, layout: layout_of(cocoa, cocoa) }
    }

    #[test]
    fn every_monitor_keeps_its_own_decor_window() {
        let a = screen([0.0, 0.0, 1440.0, 900.0], 900.0);
        let b = screen([1440.0, 0.0, 1920.0, 1080.0], 900.0);
        let c = screen([-1280.0, 0.0, 1280.0, 800.0], 900.0);
        let labels = |cat| screens_info(&[a, b, c], cat).screens.into_iter().map(|s| s.decor).collect::<Vec<_>>();
        // 고양이가 건너가도 창은 제 모니터에 그대로(라벨이 모니터 UUID)
        assert_eq!(labels(Some(&b)), labels(Some(&a)));
        assert_eq!(labels(None)[1], format!("neko-decor-{}", uuid_str(&b.id)));
        let info = screens_info(&[a, b, c], Some(&b));
        assert_eq!(info.cat, Some(uuid_str(&b.id)));
        assert_eq!(info.main, uuid_str(&a.id));
        assert_eq!(uuid_str(&[0xAB; 16]), "ABABABAB-ABAB-ABAB-ABAB-ABABABABABAB");
    }

    #[test]
    fn decor_window_takes_clicks_only_over_its_gifts() {
        let a = || Some("neko-decor-A".to_string());
        // 선물 위, 버튼 안 누름 → 그 창이 받는다
        assert_eq!(decor_target(None, a(), false, false, false), a());
        // 고양이 창이 받는 중(고양이가 선물 앞) · ⌥ · 누른 채 들어옴 → 안 받는다
        assert_eq!(decor_target(None, a(), true, false, false), None);
        assert_eq!(decor_target(None, a(), false, true, false), None);
        assert_eq!(decor_target(None, a(), false, false, true), None);
        // 끄는 중이면 선물 밖·다른 모니터여도 놓을 때까지 그 창
        assert_eq!(decor_target(a(), None, false, true, true), a());
        // 받던 창에서 눌렀다 → 잡기, 놓으면 끝. 받는 창이 없을 때 눌렀다(다른 앱) → 잡기 아님
        assert_eq!(decor_grab_step(true, None, a()), a());
        assert_eq!(decor_grab_step(true, a(), None), a());
        assert_eq!(decor_grab_step(false, a(), a()), None);
        assert_eq!(decor_grab_step(true, None, None), None);
    }

    #[test]
    fn other_monitors_in_global_coords() {
        // 주 1512×982, 오른쪽에 1920×1080 을 위쪽 끝이 100pt 더 올라가게
        let main = screen([0.0, 0.0, 1512.0, 982.0], 982.0);
        let right = screen([1512.0, -2.0, 1920.0, 1080.0], 982.0);
        assert_eq!(main.rect, [0.0, 0.0, 1512.0, 982.0]);
        assert_eq!(right.rect, [1512.0, -96.0, 1920.0, 1080.0]);
        assert!(inside(right.rect, [1600.0, -50.0]));
        assert!(!inside(main.rect, [1512.0, 10.0]));
        assert_eq!(side_of(main.rect, right.rect), Side::Right);
        assert_eq!(side_of(right.rect, main.rect), Side::Left);
        // 위에 얹은 모니터는 오른쪽으로 나간다
        let above = screen([0.0, 982.0, 1512.0, 982.0], 982.0);
        assert_eq!(side_of(main.rect, above.rect), Side::Right);
        // 붙어 있던 모니터가 빠지면 주 모니터로
        assert_eq!(pick(&[main, right], Some(right.rect)), Some(right));
        assert_eq!(pick(&[main], Some(right.rect)), Some(main));
        assert_eq!(pick(&[], None), None);
    }

    #[test]
    fn a_gift_from_the_gift_box_lands_where_it_was_dropped() {
        let main = screen([0.0, 0.0, 1512.0, 982.0], 982.0);
        let right = screen([1512.0, -2.0, 1920.0, 1080.0], 982.0);
        let screens = [main, right];
        let app = Some([100.0, 50.0, 900.0, 700.0]);
        let gifts = Some([700.0, 100.0, 600.0, 640.0]);
        // 선물함 창 위(메인 창과 겹쳐도) → 취소
        assert_eq!(gift_drop([750.0, 300.0], gifts, app, &screens), None);
        // 메인 창 위 → 그 웹뷰 기준 자리(무대는 메인 창이 고른다)
        assert_eq!(gift_drop([300.0, 650.0], gifts, app, &screens), Some(GiftDrop::Main { x: 200.0, y: 600.0 }));
        // 앱 창 밖 → 커서가 있는 모니터의 마당, 그 모니터 기준 자리와 판
        assert_eq!(
            gift_drop([1600.0, -50.0], gifts, app, &screens),
            Some(GiftDrop::Yard { screen: uuid_str(&right.id), x: 88.0, y: 46.0, w: 1920.0, ground: 1080.0 })
        );
        // 메인 창을 숨겼으면 그 자리도 마당
        assert!(matches!(gift_drop([300.0, 650.0], gifts, None, &screens), Some(GiftDrop::Yard { .. })));
        // 어느 모니터에도 없는 점 → 취소
        assert_eq!(gift_drop([-500.0, -500.0], None, None, &screens), None);
        // 메인 창이 받는 모양: { id, to, x, y }
        let v = serde_json::to_value(GiftDropped { id: "g".into(), to: GiftDrop::Main { x: 1.0, y: 2.0 } }).unwrap();
        assert_eq!(v, serde_json::json!({ "id": "g", "to": "main", "x": 1.0, "y": 2.0 }));
    }

    #[test]
    fn a_dragged_cat_crosses_only_well_past_the_edge() {
        let all = users_monitors();
        let [a, b, c] = all;
        // 0.1.44 로그(12:16:31): 목덜미가 경계 63pt 앞(1647)인데 커서로 대신 봐 건너갔다가, 35pt 앞(1675)이라 되돌아왔다
        assert_eq!(drag_to(&all, a.rect, [1647.0, 819.0], None), None);
        assert_eq!(drag_to(&all, a.rect, [1675.0, 819.0], None), None);
        assert_eq!(drag_to(&all, a.rect, [1725.0, 819.0], None), None); // 15pt
        assert_eq!(drag_to(&all, a.rect, [1726.0, 819.0], None), Some(b));
        // 막 떠난 모니터로는 더 깊이. 로그에서 되돌아간 자리(1708·1707·1695)는 다 그대로 있다
        for x in [1708.0, 1707.0, 1695.0, 1683.0] {
            assert_eq!(drag_to(&all, b.rect, [x, 900.0], Some(a.rect)), None);
        }
        assert_eq!(drag_to(&all, b.rect, [1681.0, 900.0], Some(a.rect)), Some(a));
        assert_eq!(drag_to(&all, b.rect, [1694.0, 900.0], Some(c.rect)), Some(a)); // 다른 모니터에서 왔으면 16
        // 세로와 세 모니터가 만나는 모서리(1710, 1112). 로그 12:16:24 의 자리들
        assert_eq!(drag_to(&all, a.rect, [1586.0, 1118.0], None), None);
        assert_eq!(drag_to(&all, a.rect, [1537.0, 1196.0], None), Some(c));
        assert_eq!(drag_to(&all, c.rect, [1669.0, 1083.0], Some(a.rect)), Some(a));
        assert_eq!(drag_to(&all, a.rect, [1736.0, 1014.0], Some(c.rect)), Some(b));
        assert_eq!(drag_to(&all, a.rect, [1718.0, 1120.0], None), None); // 모서리에서 조금
        // 모니터가 없는 자리(오른쪽 모니터 위 32pt 띠)로는 안 간다
        assert_eq!(drag_to(&all, a.rect, [1760.0, 10.0], None), None);
        assert_eq!((beyond(a.rect, [1000.0, 500.0]), beyond(a.rect, [1730.0, 1150.0]), beyond(b.rect, [1700.0, 20.0])), (0.0, 38.0, 12.0));
    }

    #[test]
    fn the_yard_window_knows_the_adjoining_monitors() {
        let all = users_monitors();
        assert_eq!(
            monitors_from(&all, all[1].rect),
            vec![[-1710.0, -32.0, 1710.0, 1112.0, 1080.0], [0.0, 0.0, 1920.0, 1080.0, 1080.0], [-1054.0, 1080.0, 1373.0, 954.0, 2034.0]]
        );
        assert_eq!(serde_json::to_value(screens_info(&all, Some(&all[1]))).unwrap()["screens"][2]["rect"], serde_json::json!([656.0, 1112.0, 1373.0, 954.0]));
    }

    #[test]
    fn the_crossing_log_tells_bounces_and_hidden_time() {
        let t = Instant::now();
        let c = Crossed { at: [1726.0, 819.0], told: t, hand: [1730.0, 819.0], depth: 16.4, hid: t, moved: Some(6), asked: Some(31), shown: Some(33), forced: false, last: Some((420, true)) };
        let l = crossed_line(&c, [1710.0, 32.0, 1920.0, 1080.0], [20.0, 787.0], 1);
        assert!(l.starts_with("잡고 건너기: 1920×1080 화면, 목덜미 (1726, 819) → (1730, 819) "), "{l}");
        assert!(l.ends_with("ms, 옛 좌표 알림 1개, 손 (1730, 819), 경계에서 16, 알림 0ms 전, 숨김 33ms(옮김 6 그림 31), 지난 건너기 420ms 전(되돌아옴)"), "{l}");
        let l = crossed_line(&Crossed { shown: None, forced: true, last: None, ..c }, [0.0; 4], [0.0; 2], 0);
        assert!(l.ends_with("숨김 ?ms(옮김 6 그림 31 스스로 보임)"), "{l}");
    }

    /// 사용자 배치(0.1.43): 내장 1710×1112 @2배, 오른쪽 1920×1080 (1710, 32), 아래 1373×954 (656, 1112)
    fn users_monitors() -> [Screen; 3] {
        let a = screen([0.0, 0.0, 1710.0, 1112.0], 1112.0);
        let b = screen([1710.0, 0.0, 1920.0, 1080.0], 1112.0);
        let c = screen([656.0, -954.0, 1373.0, 954.0], 1112.0);
        assert_eq!((b.rect, c.rect), ([1710.0, 32.0, 1920.0, 1080.0], [656.0, 1112.0, 1373.0, 954.0]));
        [a, b, c]
    }

    #[test]
    fn a_dragged_cat_stays_put_on_the_users_three_monitors() {
        let all = users_monitors();
        let [a, b, c] = all;
        // (떠나는 모니터, 들어간 모니터, 넘어간 순간 목덜미의 전역 자리)
        for (from, to, g) in [
            (a, b, [1726.0, 500.0]),
            (b, a, [1694.0, 500.0]),
            (a, c, [1000.0, 1128.0]),
            (c, a, [1000.0, 1096.0]),
            (c, b, [1900.0, 1096.0]), // 아래 모니터 오른쪽 끝은 오른쪽 모니터와 맞닿는다
            (b, c, [1900.0, 1128.0]),
        ] {
            let held = Some(([g[0] - from.rect[0], g[1] - from.rect[1]], Instant::now()));
            assert_eq!(drag_to(&all, from.rect, g, None), Some(to));
            // 옮긴 뒤에도 전역 자리 그대로고, 다음 알림이 없어도(손이 멈춤) 도로 옮기지 않는다
            let (h, _) = carry_held(held, drag_shift(from.rect, to.rect)).unwrap();
            assert_eq!([to.rect[0] + h[0], to.rect[1] + h[1]], g);
            assert_eq!(drag_to(&all, to.rect, g, Some(from.rect)), None);
        }
    }

    #[test]
    fn a_file_held_on_another_monitor_calls_the_cat() {
        let s = Duration::from_secs;
        assert!(!file_calls(true, false, None)); // 끄는 중이 아니다
        assert!(file_calls(true, false, Some(s(0)))); // 고양이 모니터면 바로
        assert!(!file_calls(false, false, Some(s(10)))); // 다른 모니터에 막 갔다
        assert!(!file_calls(false, true, Some(s(1)))); // 거기 오래 있었어도 막 끌기 시작했다
        assert!(file_calls(false, true, Some(AWAY_AFTER)));
        // 사용자 배치: 나갈 쪽. 내장에선 오른쪽·아래 모니터 둘 다 오른쪽으로 나가고, 어디로 들어갈지는 커서가 있는 모니터다(cross)
        let a = [0.0, 0.0, 1710.0, 1112.0];
        let b = [1710.0, 32.0, 1920.0, 1080.0];
        let c = [656.0, 1112.0, 1373.0, 954.0];
        for (from, to, side) in [(a, b, Side::Right), (b, a, Side::Left), (a, c, Side::Right), (c, a, Side::Left), (c, b, Side::Right), (b, c, Side::Left)] {
            assert_eq!(side_of(from, to), side);
        }
    }

    #[test]
    fn reads_fast_only_near_the_cat_or_a_gift() {
        let gift = [[1000.0, 800.0, 40.0, 40.0]];
        assert!(cursor_near([500.0, 500.0], Some([600.0, 600.0]), gift.into_iter())); // 고양이 141pt
        assert!(!cursor_near([100.0, 100.0], Some([600.0, 600.0]), gift.into_iter()));
        assert!(cursor_near([1100.0, 900.0], Some([100.0, 100.0]), gift.into_iter())); // 선물 120pt 안
        assert!(cursor_near([0.0, 0.0], None, std::iter::empty())); // 고양이 자리를 모르면 근처로
    }

    #[test]
    fn flying_back_crosses_to_the_touching_monitor() {
        let a = screen([0.0, 0.0, 1440.0, 900.0], 900.0);
        let b = screen([1440.0, 0.0, 1920.0, 1080.0], 900.0); // 오른쪽에 맞닿음(높이 다름)
        let c = screen([-1280.0, 0.0, 1280.0, 800.0], 900.0); // 왼쪽에 맞닿음
        let d = screen([200.0, -1080.0, 1920.0, 1080.0], 900.0); // 위(옆으로는 안 맞닿음)
        let all = [a, b, c, d];
        assert_eq!(beside(&all, a, Side::Right).map(|s| s.rect), Some(b.rect));
        assert_eq!(beside(&all, a, Side::Left).map(|s| s.rect), Some(c.rect));
        assert_eq!(beside(&[a, d], a, Side::Right), None); // 위 모니터로는 옆으로 못 넘는다
        assert_eq!(beside(&[a, b], b, Side::Right), None); // 오른쪽 끝 모니터의 바깥 벽
        assert_eq!(beside(&[a, b], b, Side::Left).map(|s| s.rect), Some(a.rect));
    }

    /// 혼자 걷다 끝을 넘으면 커서와 상관없이 맞닿은 옆 모니터로 건넌다(사용자 2026-12-16 '여러 모니터 맘대로'). 커서가 한동안 머문
    /// 모니터가 그쪽이면 거기로(주인 따라가기 그대로). 주인이 다른 데스크탑이면 안 건넌다 — 모니터마다 데스크탑이 따로다
    #[test]
    fn walking_out_crosses_to_the_touching_monitor_without_the_cursor() {
        let a = screen([0.0, 0.0, 1710.0, 1112.0], 1112.0);
        let b = screen([1710.0, 32.0, 1920.0, 1080.0], 1080.0); // 오른쪽에 맞닿음
        let c = screen([656.0, 1112.0, 1373.0, 954.0], 954.0); // 아래
        let all = [a, b, c];
        assert_eq!(walk_to(&all, a, None, Side::Right, true).map(|s| s.rect), Some(b.rect));
        assert_eq!(walk_to(&all, b, None, Side::Left, true).map(|s| s.rect), Some(a.rect));
        assert_eq!(walk_to(&all, a, None, Side::Left, true), None); // 왼쪽엔 맞닿은 모니터가 없다
        assert_eq!(walk_to(&all, a, Some(c), Side::Right, true).map(|s| s.rect), Some(c.rect)); // 커서가 머문 모니터가 그쪽이면 거기로
        assert_eq!(walk_to(&all, a, Some(c), Side::Left, true), None);
        assert_eq!(walk_to(&all, a, None, Side::Right, false), None); // 주인이 다른 데스크탑
        assert_eq!(walk_to(&all, a, Some(b), Side::Right, false), None);
    }

    #[test]
    fn crossing_keeps_the_cat_in_place() {
        let a = Layout { w: 1512.0, h: 982.0, ground: 912.0 };
        let b = Layout { w: 1920.0, h: 1080.0, ground: 1080.0 };
        // 오른쪽 끝(x = 1512 + 10)을 넘어 나가면 새 모니터 왼쪽 끝 밖(x = 10)에, 새 바닥 위로
        let [dx, dy] = walk_shift(Side::Right, a, b);
        assert_eq!((1522.0 + dx, 912.0 + dy), (10.0, 1080.0));
        // 왼쪽 끝(x = -10)을 넘어 나가면 새 모니터 오른쪽 끝 밖에
        assert_eq!(-10.0 + walk_shift(Side::Left, b, a)[0], 1502.0);
        // 끌어 넘기면 커서 밑 그대로: 전역 (1600, -50) 은 옛 창에서 (1600, -50), 새 창에서 (88, 46)
        let [dx, dy] = drag_shift([0.0, 0.0, 1512.0, 982.0], [1512.0, -96.0, 1920.0, 1080.0]);
        assert_eq!((1600.0 + dx, -50.0 + dy), (88.0, 46.0));
    }

    /// 데스크탑을 넘겼다 돌아온 직후 올라탄 창 윗변이 잠깐 없어도(닫혔다고 나와도) 붙들고, PERCH_HOLD 가 지나도 없으면 떨어뜨린다.
    /// 주인이 떠나는 중엔 그 창을 닫힘으로 치지 않는다. 주인이 곁에 있어도 처음 없어진 뒤 PERCH_HOLD 는 붙든다 — 돌아오는 미끄럼
    /// 중엔 고양이 창이 벌써 지금 데스크탑에 있다고 나오고 알림은 아직이다(f3a9077 뒤 로그). 그 뒤 닫힘·최소화·가림이면 떨어진다
    #[test]
    fn a_perch_hidden_by_a_desktop_switch_is_held_briefly() {
        let now = Instant::now();
        let (back, held) = (Some(now), Some(now));
        let (half, after) = (now + PERCH_HOLD / 2, now + PERCH_HOLD);
        assert_eq!(lost_perch(false, true, back, held, half), (true, "막 돌아옴"));
        assert_eq!(lost_perch(true, true, back, held, half), (true, "막 돌아옴"));
        assert_eq!(lost_perch(false, true, back, held, after), (false, "최소화·가림·다른 데스크탑"));
        assert_eq!(lost_perch(true, true, back, held, after), (false, "닫힘"));
        assert_eq!(lost_perch(false, false, None, held, after), (true, "주인이 떠나는 중"));
        assert_eq!(lost_perch(true, false, None, held, after), (true, "주인이 떠나는 중"));
        // 알림 전(돌아온 때 없음): 처음 없어진 때부터 PERCH_HOLD 는 붙든다
        assert_eq!(lost_perch(false, true, None, None, now), (true, "넘기는 중일 수 있음"));
        assert_eq!(lost_perch(true, true, None, held, half), (true, "넘기는 중일 수 있음"));
        assert_eq!(lost_perch(false, true, None, held, after), (false, "최소화·가림·다른 데스크탑"));
        assert_eq!(lost_perch(true, true, None, held, after), (false, "닫힘"));
    }

    /// 전체 화면 앱 데스크탑으로 넘기는 동안 그 앱 창이 목록 앞에 들어와 올라탄 창 윗변을 가린다 — 목록엔 있어도 윗변이 없으니
    /// 붙들기를 탄다(f2dc440 은 목록에 있는지만 봐 그대로 보내 떨어졌다, 2026-12-15)
    #[test]
    fn a_full_screen_window_sliding_over_the_perch_is_caught() {
        let mon = [0.0, 0.0, 1512.0, 982.0];
        let w = Win { id: 7, rect: [100.0, 300.0, 600.0, 400.0], perch: true };
        let full = Win { id: 9, rect: mon, perch: true };
        let front = Win { id: 8, rect: [0.0, 200.0, 1000.0, 600.0], perch: true };
        let lost = |wins: &[Win], perch| perch_lost(wins, &perches(wins, mon, 912.0, None).tops, perch, mon, &[w], None, false);
        let gone = |listed, full_front| Some(Lost { win: 7, listed, full_front, change: Change::Missing });
        assert_eq!(lost(&[w], Some(7)), None);
        assert_eq!(lost(&[full, w], Some(7)), gone(true, true));
        assert_eq!(lost(&[front, w], Some(7)), gone(true, false));
        assert_eq!(lost(&[front], Some(7)), gone(false, false));
        assert_eq!(lost(&[full, w], None), None);
    }

    /// 넘기는 동안 새 데스크탑 창이 올라탄 창 윗변 일부만 가리면 윗변이 줄거나 쪼개져, 엔진이 '발 밑이 빔'·'창이 옮겨짐'으로
    /// 떨어뜨렸다(f3a9077 뒤 로그 — 윗변이 하나라도 남아 붙들기를 안 탔다). 그 창은 그대로인데 윗변이 지난번 보낸 것과 다르면 잡는다.
    /// 그 창이 움직였으면(타고 가기) 안 잡는다, 처음 보내기 전(보낸 것 없음)도
    #[test]
    fn a_window_sliding_over_part_of_the_perch_is_caught() {
        let mon = [0.0, 0.0, 1512.0, 982.0];
        let w = Win { id: 7, rect: [100.0, 300.0, 600.0, 400.0], perch: true };
        let part = Win { id: 8, rect: [300.0, 200.0, 200.0, 600.0], perch: true };
        let other = Win { id: 9, rect: [900.0, 100.0, 300.0, 300.0], perch: true };
        let tops = |wins: &[Win]| perches(wins, mon, 912.0, None).tops;
        let sent = tops(&[w, other]);
        let lost = |wins: &[Win], old: &[Win], ride| perch_lost(wins, &tops(wins), Some(7), mon, old, Some(&sent), ride);
        let was = |change| Some(Lost { win: 7, listed: true, full_front: false, change });
        assert_eq!(lost(&[w, other], &[w, other], false), None);
        assert_eq!(lost(&[w], &[w, other], false), None); // 다른 창만 바뀜
        assert_eq!(lost(&[part, w, other], &[w, other], false), was(Change::Covered));
        let cover = Win { id: 10, rect: [0.0, 200.0, 1000.0, 600.0], perch: true }; // 다 가리면 없어진 것(바뀜 아님)
        assert_eq!(lost(&[cover, w, other], &[w, other], false), was(Change::Missing));
        // 그 창이 옮겨졌다: 타고 가면(ride) 그대로 보내고, 못 타면(너무 빠름·넘기는 미끄럼) 잡는다
        let moved = Win { rect: [150.0, 300.0, 600.0, 400.0], ..w };
        assert_eq!(lost(&[part, moved, other], &[w, other], true), None);
        assert_eq!(lost(&[moved, other], &[w, other], false), was(Change::Moved(w.rect, moved.rect)));
        assert_eq!(lost(&[moved, other], &[other], false), None); // 지난번 목록에 없던 창
        assert_eq!(perch_lost(&[part, w], &tops(&[part, w]), Some(7), mon, &[w], None, false), None);
    }

    /// 고양이 창(모니터 전체 크기)이 같은 크기로 다른 자리에 읽히면 고양이 데스크탑이 미끄러지는 중이다. 제자리·크기 다름·못 읽음은 아니다
    #[test]
    fn the_cat_window_read_off_its_monitor_means_a_slide() {
        let mon = [1710.0, 0.0, 1920.0, 1080.0];
        assert_eq!(slide_side(Some(mon), mon), None);
        assert_eq!(slide_side(Some([2831.0, 0.0, 1920.0, 1080.0]), mon), Some(Side::Right)); // 주인은 왼쪽 데스크탑으로
        assert_eq!(slide_side(Some([600.0, -40.0, 1920.0, 1080.0]), mon), None); // 위아래로는 안 미끄러진다
        assert_eq!(slide_side(Some([600.0, 0.0, 1920.0, 1000.0]), mon), None); // 크기가 다르다
        assert_eq!(slide_side(Some([600.0, 0.0, 1920.0, 1080.0]), mon), Some(Side::Left)); // 주인은 오른쪽 데스크탑으로
        assert_eq!(slide_side(Some([0.0, 0.0, 1710.0, 1112.0]), mon), None); // 다른 모니터로 옮기는 중(크기 다름)
        assert_eq!(slide_side(None, mon), None);
    }

    /// 사용자 2026-12-16 '가운데 데스크탑 창 위에 있었는데 오른쪽 전체화면 앱으로 갔더니 오른쪽에서 걸어 들어옴': 떠날 때 본 미끄럼
    /// 쪽 끝에서 들어온다(왼쪽으로 미끄러졌으면 주인은 오른쪽 — 왼쪽 끝에서). 못 봤거나 오래됐으면 가까운 끝
    #[test]
    fn coming_to_find_the_owner_enters_from_the_side_the_desktop_slid() {
        let leave = |slid: Option<(Side, Instant)>| {
            let mut st = State::NEW;
            st.slid = slid;
            owner_moved(&mut st, false);
            assert_eq!(st.slid, None);
            st.left_by
        };
        let now = Instant::now();
        assert_eq!(leave(Some((Side::Left, now))), Some(Side::Left));
        assert_eq!(leave(Some((Side::Right, now))), Some(Side::Right));
        assert_eq!(leave(None), None); // 못 봤다(너무 빠름·줄인 움직임)
        assert_eq!(leave(now.checked_sub(SLIDE_MAX * 2).map(|t| (Side::Left, t))), None); // 오래전 미끄럼
        assert_eq!(came_in("moved", Some(Side::Left)), "left");
        assert_eq!(came_in("moved", Some(Side::Right)), "right");
        assert_eq!(came_in("moved", None), "moved"); // 가까운 끝
        assert_eq!(came_in("here", Some(Side::Left)), "here");
        assert_eq!(came_in("away", Some(Side::Left)), "away");
        // 돌아오면 지운다 — 다시 떠날 땐 그때 본 미끄럼으로
        let mut st = State::NEW;
        st.left_by = Some(Side::Left);
        st.slid = Some((Side::Right, now));
        owner_moved(&mut st, true);
        assert_eq!((st.left_by, st.slid), (None, None));
    }

    /// 떠날 때는 올라탄 창·읽은 창·보낸 발판을 지우지 않고, 돌아오면 그때부터 붙든다
    #[test]
    fn leaving_keeps_the_perch_and_coming_back_starts_the_hold() {
        let mut st = State::NEW;
        st.perch_win = Some(7);
        st.wins = vec![Win { id: 7, rect: [100.0, 300.0, 600.0, 400.0], perch: true }];
        st.perches_sent = Some(Perches::default());
        st.perch_held = Some(Instant::now());
        owner_moved(&mut st, false);
        assert!(!st.owner_here && st.back_at.is_none() && st.perch_held.is_none());
        assert_eq!((st.perch_win, st.wins.len(), st.perches_sent.is_some()), (Some(7), 1, true));
        let before = Instant::now();
        owner_moved(&mut st, true);
        assert!(st.owner_here && st.back_at.is_some_and(|t| t >= before));
        assert_eq!(st.perch_win, Some(7));
        let long_ago = Instant::now().checked_sub(PERCH_HOLD * 2);
        assert!(lost_perch(false, true, st.back_at, long_ago, Instant::now()).0);
    }
}
