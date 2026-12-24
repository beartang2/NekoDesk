use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::Manager;

mod error;
mod db;
mod http;
// 폰(iOS)에는 파일·코드 실행·로컬 모델·캡처·빠른 질문 같은 데스크탑 도구가 없다 — `cfg(desktop)` 로 가른다(docs/neko-sync.md §6.1).
// 이름을 `fs` 로 두면 이 파일 곳곳의 `std::fs` 와 헷갈린다.
#[cfg(desktop)]
mod files;
#[cfg(desktop)]
mod airdrop;
#[cfg(desktop)]
mod exec;
#[cfg(desktop)]
mod llama;
#[cfg(desktop)]
mod skills;
#[cfg(desktop)]
mod quick;
// 창을 어느 모니터 가운데에 띄울지(마우스·메인 창 모니터). 폰엔 창이 하나라 데스크탑만
#[cfg(desktop)]
mod place;
#[cfg(target_os = "macos")]
mod capture;
#[cfg(any(target_os = "macos", target_os = "ios"))]
mod location;
#[cfg(any(target_os = "macos", target_os = "ios"))]
mod map;
mod apple_cal;
mod secrets;
mod claude;
#[cfg(desktop)]
mod security;
#[cfg(desktop)]
mod procs;
#[cfg(desktop)]
mod glow;
#[cfg(desktop)]
mod window_theme;
#[cfg(target_os = "macos")]
mod neko_screen;
#[cfg(target_os = "macos")]
mod neko_perch;
#[cfg(target_os = "macos")]
mod ambient;
// 음악 듣기·소리가 나오는 곳(이어폰·스피커) 판단 — 맥 ambient·폰이 같이 쓴다
#[cfg_attr(not(target_os = "macos"), allow(dead_code))] // 폰은 분류만 쓴다(듣는 중 셈·맥 전송 방식은 맥 몫)
mod audio_out;
// 폰의 음악 조작(도구 music.control)
#[cfg(target_os = "ios")]
mod music_ios;
// 폰의 화면 밝기·소리 크기(도구 device.level)
#[cfg(target_os = "ios")]
mod device_ios;
// 폰 설정의 권한 칸
#[cfg(target_os = "ios")]
mod perm_ios;
#[cfg(desktop)]
mod shelf;
// 기기 간 동기화(docs/neko-sync.md). 기본은 꺼져 있다
mod sync;
// 오피스 문서 읽기·고치기(docs/neko-office-docs.md). 맥·폰 같은 코드
mod office;
// 네코가 만든 HTML 실험을 격리해 띄우는 주소 체계 nekoexp://(docs/neko-chat-files.md §2.3). 맥·폰 같은 코드
mod exp_view;
// 그 실험의 저장 버튼: 형식·이름·본문 확인
mod exp_save;
// 통합 테스트(tests/mcp_stdio.rs)가 실제 프로세스를 띄워 확인하므로 공개한다.
#[cfg(desktop)]
pub mod mcp;
pub use error::AppError;
// 모델은 db::models 소속. 예전에 lib.rs 에 있던 경로를 유지하려 재노출.
pub use db::models::{ConversationMessage, ExecHistoryItem, ScheduleEvent, Todo};

// ── Database state ────────────────────────────────────────────────────────────

pub struct DbState(pub Mutex<Connection>);

/// llama-server 자식 프로세스와 그 포트를 함께 보관한다.
/// 포트를 같이 들고 있어야, 자식 핸들이 stale/None 이어도(앱이 SIGKILL 로 죽어
/// 자식이 launchd 로 reparent 된 고아, 또는 포트 선점으로 spawn 이 조용히 실패한
/// 경우) 종료 시 포트 기준으로 확실히 죽일 수 있다.
#[cfg(desktop)]
#[derive(Default)]
pub struct LlamaProc {
    pub child: Option<std::process::Child>,
    pub port: Option<i32>,
}
#[cfg(desktop)]
pub struct LlamaServerState(pub Mutex<LlamaProc>);

/// 해당 TCP 포트를 LISTEN 중인 프로세스를 종료한다(고아 llama 청소용).
/// 추적 핸들이 없어도 동작하도록 lsof 로 PID 를 찾아 신호를 보낸다.
#[cfg(desktop)]
pub fn kill_port(port: i32) {
    let _ = std::process::Command::new("sh")
        .arg("-c")
        .arg(format!(
            "pids=$(lsof -ti tcp:{p} -sTCP:LISTEN 2>/dev/null); \
             [ -n \"$pids\" ] && kill $pids 2>/dev/null; \
             sleep 0.3; \
             pids=$(lsof -ti tcp:{p} -sTCP:LISTEN 2>/dev/null); \
             [ -n \"$pids\" ] && kill -9 $pids 2>/dev/null; exit 0",
            p = port
        ))
        .output();
}

/// 지금 창 프레임과, 같은 가운데를 둔 목표 프레임(max_w×max_h, 화면의 90% 이내).
/// 화면 밖으로 나가면 안쪽으로 민다. main thread 전용.
#[cfg(target_os = "macos")]
unsafe fn boot_frames(
    ns_window: *mut objc2::runtime::AnyObject,
    max_w: f64,
    max_h: f64,
) -> Option<(objc2_foundation::NSRect, objc2_foundation::NSRect)> {
    use objc2::msg_send;
    use objc2::runtime::AnyObject;
    use objc2_foundation::{NSPoint, NSRect, NSSize};

    let screen: *mut AnyObject = msg_send![ns_window, screen];
    if screen.is_null() {
        return None;
    }
    let area: NSRect = msg_send![screen, visibleFrame];
    let from: NSRect = msg_send![ns_window, frame];
    let w = max_w.min(area.size.width * 0.9);
    let h = max_h.min(area.size.height * 0.9);
    let cx = from.origin.x + from.size.width / 2.0;
    let cy = from.origin.y + from.size.height / 2.0;
    let x = (cx - w / 2.0).clamp(area.origin.x, area.origin.x + area.size.width - w);
    let y = (cy - h / 2.0).clamp(area.origin.y, area.origin.y + area.size.height - h);
    Some((from, NSRect::new(NSPoint::new(x, y), NSSize::new(w, h))))
}

/// 메인 창 최소 크기. 부팅 창(tauri.conf 360×300)이 작아야 하는 동안만 걸지 않는다.
#[cfg(desktop)]
const MAIN_MIN: (f64, f64) = (720.0, 520.0);
/// 메인 창 페이지가 다 뜬 뒤 고양이 기지개를 이만큼 보이고 창을 키운다(boot_page_load). 화면의 타이머·호출은 안 기다린다 —
/// 업데이트 뒤 첫 실행에 화면의 1.4초 타이머가 4.6초 넘게 안 불려 작은 창으로 오래 기다렸다(2026-12-14 사용자)
#[cfg(desktop)]
const BOOT_SHOW: std::time::Duration = std::time::Duration::from_millis(1500);
/// 페이지가 끝내 안 떠도(다 뜸이 안 옴) setup 끝에서 이만큼 지나면 기본 크기로 키운다(대비 규칙). 페이지는 보통 setup 뒤 0.5초 안에 뜬다
#[cfg(desktop)]
const BOOT_GRACE: std::time::Duration = std::time::Duration::from_secs(5);
#[cfg(desktop)]
const _: () = assert!(BOOT_SHOW.as_millis() + 2000 <= BOOT_GRACE.as_millis(), "대비 규칙이 보통 실행의 키우기를 앞지른다");
/// 부팅이 끝난 메인 창의 기본 크기(그 화면 작업 영역의 90% 까지). 처음엔 1366×768 이었는데 커지고 나면 크게 느껴져 한 단계 줄였다
#[cfg(desktop)]
const BOOT_SIZE: (f64, f64) = (1000.0, 650.0);
/// 창 키우기를 누가 맡았다. 페이지가 뜬 뒤(BOOT_SHOW)와 대비 규칙(BOOT_GRACE) 중 먼저 온 쪽만 키운다
#[cfg(desktop)]
static BOOT_CLAIMED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
/// 창을 다 키우고 최소 크기를 걸었다(못 키웠어도 건다)
#[cfg(desktop)]
static BOOT_SETTLED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
/// setup 을 시작한 때. 부팅 단계 로그의 기준 시각
#[cfg(desktop)]
static BOOT_AT: std::sync::OnceLock<std::time::Instant> = std::sync::OnceLock::new();

/// 처음 부른 쪽만 true
#[cfg(desktop)]
fn claim(flag: &std::sync::atomic::AtomicBool) -> bool {
    !flag.swap(true, std::sync::atomic::Ordering::SeqCst)
}

/// 부팅 단계를 시각과 함께 로그에 남긴다(배포 빌드도 — 로그 플러그인의 level_for "boot"). 화면에는 안 보인다.
/// 창이 기본 크기로 안 커졌을 때 어디서 멈췄는지 여기서 읽는다
#[cfg(desktop)]
fn boot_log(msg: &str) {
    let ms = BOOT_AT.get().map_or(0, |t| t.elapsed().as_millis());
    log::info!(target: "boot", "+{ms}ms {msg}");
}

/// 부팅 창을 기본 크기로 키우고 최소 크기를 건 뒤 화면에 알린다("boot-grown"). 다 끝나야 돌아온다.
/// 페이지가 뜬 뒤와 대비 규칙이 겹쳐도 먼저 온 쪽만 키운다 — 두 번 키우거나 사용자가 바꾼 크기를 되돌리지 않게.
/// 메인 스레드 밖에서 부른다(메인 스레드의 답을 기다린다).
#[cfg(desktop)]
fn boot_finish(window: &tauri::WebviewWindow, who: &'static str) -> Result<(), AppError> {
    use tauri::Emitter;
    if !claim(&BOOT_CLAIMED) {
        boot_log(&format!("{who}: 다른 쪽이 이미 키웠다"));
        return Ok(());
    }
    boot_log(&format!("{who}: 창 키우기 시작"));
    #[cfg(target_os = "macos")]
    log_occlusion(window, who);
    #[cfg(target_os = "macos")]
    let grown = grow_boot_window(window, BOOT_SIZE.0, BOOT_SIZE.1);
    #[cfg(not(target_os = "macos"))]
    let grown = window
        .set_size(tauri::LogicalSize::new(BOOT_SIZE.0, BOOT_SIZE.1))
        .and_then(|_| window.center())
        .map_err(AppError::from);
    if let Err(e) = &grown {
        log::warn!("부팅 창 키우기 실패: {e}");
    }
    // 부팅 창은 작아야 해서 최소 크기는 다 커진 뒤에 건다. 키우다 실패해도 건다(그 화면 가운데로 다시 둔다)
    settle_main_window(window, grown.is_err());
    // 창 틀 바꾸기·최소 크기·이 알림은 메인 스레드에 순서대로 쌓인다 — 화면은 창이 커진 뒤에 알림을 받는다
    let _ = window.emit("boot-grown", ());
    boot_log(&format!("{who}: 창 키우기 끝"));
    grown
}

/// delay 뒤 다른 스레드에서 부팅 창을 키운다(boot_finish — 이미 누가 키웠으면 안 한다)
#[cfg(desktop)]
fn grow_after(win: tauri::WebviewWindow, delay: std::time::Duration, who: &'static str) {
    std::thread::spawn(move || {
        std::thread::sleep(delay);
        let _ = boot_finish(&win, who);
    });
}

/// 메인 창 페이지가 다 떴을 때만 키우기를 잡는다(빠른 질문 창·불러오기 시작은 아니다)
#[cfg(desktop)]
fn grows_on_page(label: &str, event: tauri::webview::PageLoadEvent) -> bool {
    label == "main" && event == tauri::webview::PageLoadEvent::Finished
}

/// 웹뷰 페이지 불러오기. 메인 창 페이지가 다 뜨면 로그에 남기고 BOOT_SHOW 뒤 창을 키운다.
/// 화면의 타이머·호출은 안 기다린다(창이 가려져 타이머가 늦게 불려도 제때 커진다)
#[cfg(desktop)]
fn boot_page_load(webview: &tauri::Webview, page: &tauri::webview::PageLoadPayload<'_>) {
    if !grows_on_page(webview.label(), page.event()) {
        return;
    }
    boot_log("페이지 다 뜸");
    let Some(win) = webview.app_handle().get_webview_window("main") else { return };
    #[cfg(target_os = "macos")]
    log_occlusion(&win, "페이지 다 뜸");
    grow_after(win, BOOT_SHOW, "페이지 뜬 뒤");
}

/// 창이 보이는지(다른 창에 다 가려지지 않았는지 — NSWindow.occlusionState)를 부팅 로그에 남긴다. 가려진 창은 macOS 가
/// 웹뷰 타이머를 늦출 수 있다 — 다음에 늦게 커지면 이것으로 가린다. 메인 스레드에 맡기고 기다리지 않는다
#[cfg(target_os = "macos")]
fn log_occlusion(win: &tauri::WebviewWindow, when: &'static str) {
    let Ok(ns) = win.ns_window() else { return };
    let ns = ns as usize;
    let _ = win.run_on_main_thread(move || {
        use objc2::msg_send;
        // NSWindowOcclusionStateVisible = 1 << 1
        let state: usize = unsafe { msg_send![ns as *mut objc2::runtime::AnyObject, occlusionState] };
        boot_log(&format!("{when}: 창 {}", if state & 2 != 0 { "보임" } else { "가려짐" }));
    });
}

/// 화면이 잰 메인 창 최소 높이(f64 비트): 위쪽 칸(대화 목록·방·채팅·오른쪽 패널)이 안 잘리는 높이 + 제목 막대 + 거실.
/// 0 이면 아직 안 왔다 — MAIN_MIN 만 건다
#[cfg(desktop)]
static MAIN_MIN_H: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

/// 부팅이 끝났다(다 키웠든, 못 키웠든): 메인 창에 최소 크기를 건다(apply_main_min). recenter 면 그 화면
/// 가운데로 다시 둔다(작은 창이 오른쪽 위로만 커져 화면 밖으로 나가지 않게).
/// 창 크기를 읽지 않는다 — 읽기는 메인 스레드를 기다려, 메인이 막혔을 때 여기서도 멈춘다.
#[cfg(desktop)]
fn settle_main_window(win: &tauri::WebviewWindow, recenter: bool) {
    BOOT_SETTLED.store(true, std::sync::atomic::Ordering::SeqCst);
    apply_main_min(win);
    if recenter {
        crate::place::center(win, crate::place::Screen::Of(win), false);
    }
}

/// 메인 창 최소 크기 = MAIN_MIN 과 화면이 잰 높이 중 큰 쪽. 맥은 그 화면 작업 영역 높이까지만 걸고(넘으면 거실이 줄어든다 —
/// src/lib/windowMin.ts), 창이 그보다 작으면 위는 그대로 두고 아래로 키운 뒤 아래가 작업 영역 밖이면 올린다.
/// 메인 스레드에 맡기고 기다리지 않는다.
#[cfg(desktop)]
fn apply_main_min(win: &tauri::WebviewWindow) {
    let want = MAIN_MIN.1.max(f64::from_bits(MAIN_MIN_H.load(std::sync::atomic::Ordering::SeqCst)));
    #[cfg(target_os = "macos")]
    if let Ok(ns) = win.ns_window() {
        let ns = ns as usize;
        let _ = win.run_on_main_thread(move || unsafe { fit_main_window(ns as *mut objc2::runtime::AnyObject, MAIN_MIN.0, want) });
        return;
    }
    if let Err(e) = win.set_min_size(Some(tauri::LogicalSize::new(MAIN_MIN.0, want))) {
        log::warn!("메인 창 최소 크기를 못 걸었어: {e}");
    }
}

/// 최소 크기와 맞춘 창 자리. 모두 AppKit 좌표(왼쪽 아래 원점, x·y·w·h). frame·content: 지금 창 틀과 그 안 내용,
/// visible: 그 화면의 작업 영역(메뉴 막대·Dock 뺌). 반환: (최소 틀 크기 w·h, 새 틀)
#[cfg(desktop)]
fn fit_min_frame(frame: [f64; 4], content: [f64; 4], visible: [f64; 4], min_w: f64, want_h: f64) -> ([f64; 2], [f64; 4]) {
    let (bar_w, bar_h) = (frame[2] - content[2], frame[3] - content[3]);
    let h = want_h.min(visible[3] - bar_h);
    let mut f = frame;
    if content[2] < min_w {
        f[2] += min_w - content[2];
    }
    if content[3] < h {
        // 위는 그대로, 아래로 늘인다
        f[1] -= h - content[3];
        f[3] += h - content[3];
    }
    if f[1] < visible[1] {
        f[1] = visible[1];
    }
    if f[0] + f[2] > visible[0] + visible[2] {
        f[0] = (visible[0] + visible[2] - f[2]).max(visible[0]);
    }
    ([min_w + bar_w, h + bar_h], f)
}

/// 메인 스레드 전용
#[cfg(target_os = "macos")]
unsafe fn fit_main_window(window: *mut objc2::runtime::AnyObject, min_w: f64, want_h: f64) {
    use objc2::msg_send;
    use objc2::runtime::{AnyClass, AnyObject, Bool};
    use objc2_foundation::{NSPoint, NSRect, NSSize};
    let r4 = |r: NSRect| [r.origin.x, r.origin.y, r.size.width, r.size.height];
    let frame: NSRect = msg_send![window, frame];
    let content: NSRect = msg_send![window, contentRectForFrameRect: frame];
    let mut screen: *mut AnyObject = msg_send![window, screen];
    if screen.is_null() {
        if let Some(cls) = AnyClass::get(c"NSScreen") {
            screen = msg_send![cls, mainScreen];
        }
    }
    let visible: NSRect = if screen.is_null() { frame } else { msg_send![screen, visibleFrame] };
    let (min, f) = fit_min_frame(r4(frame), r4(content), r4(visible), min_w, want_h);
    let _: () = msg_send![window, setMinSize: NSSize::new(min[0], min[1])];
    if f != r4(frame) {
        let _: () = msg_send![window, setFrame: NSRect::new(NSPoint::new(f[0], f[1]), NSSize::new(f[2], f[3])), display: Bool::YES];
        let now: NSRect = msg_send![window, frame];
        if let Ok(mut seen) = MAIN_SEEN.lock() {
            if let Some(was) = seen.as_mut() {
                was.size = [now.size.width, now.size.height]; // 우리가 바꾼 것 — 로그에 OS 가 바꾼 것처럼 남지 않게
            }
        }
    }
}

// ── 메인 창이 다른 화면으로 옮겨질 때 ─────────────────────────────────────────────────────────
// 창 크기(포인트)는 화면이 바뀌어도 그대로여야 한다. 옮겨 간 화면이 작으면 그 작업 영역 안으로만 줄이고, 최소 크기는
// 그 화면 기준으로 다시 건다(apply 때의 화면 높이로 걸어 둔 값이 남는다). 바뀐 때와 전후 크기는 로그에 남긴다.
//
// 왜 줄었나(macOS 27 베타, 2026-12-03 찾음): AppKit 은 창이 보인 화면마다 틀을 적어 두고(_saveWindowLayoutForScreenLayout), 끌어서 그
// 화면에 놓으면 적어 둔 크기를 되살린다(_adjustWindowFrame:forMoveFromScreen:). 사용자가 끌어 늘리면 적어 둔 것을 버리지만, 코드가
// 바꾼 크기는 모른다. 360×300(부팅 창)이 적혀 있으면 최소에 걸려 720×722 가 된다 — AppKit 계산을 직접 불러 확인했다.
// 고침은 그 되살리기를 끄는 것이다(keep_size_across_screens, 같은 계산으로 확인). 360×300 이 적힌 까닭은 부팅 창이 다른 화면에 먼저
// 보였다가 마우스가 있는 화면으로 옮겨진 것으로 본다(창 서버 기록이 그렇다). 그래서 메인 창은 숨긴 채 만들어 자리를 잡고 보인다(setup) —
// 이쪽은 시험 창에서만 들었고, 새 앱에서도 다른 화면에 잠깐 먼저 올라간 기록이 있어 실제 효과는 모른다.
// 크기를 되돌리던 것(ef1fa1c)은 뺐다. 위 고침을 넣은 뒤 로그에서 화면이 40번 바뀌고 6번 놓는 동안(개발 빌드 37·4, 0.1.43 3·2) 크기가
// 그대로였다. 다시 접히면 로그에 "옮기는 사이 크기가 바뀌었다"·"놓은 직후 크기가 바뀜"이 남는다.

/// 끌어서 다른 화면에 놓을 때 AppKit 이 그 화면에 적어 둔 크기로 되살리는 것을 끈다(이 앱만, 저장하지 않는다). 공개된 설정이 아니라
/// 없어질 수 있다 — 그러면 아무 일도 안 한다. AppKit 이 처음 읽은 값을 쥐고 있으니 창을 만들기 전에 부른다
#[cfg(target_os = "macos")]
fn keep_size_across_screens() {
    use objc2_foundation::{ns_string, NSDictionary, NSNumber, NSUserDefaults};
    let off = NSDictionary::from_slices(&[ns_string!("NSScreenLayoutAdjustOnWindowMove")], &[&*NSNumber::new_bool(false)]);
    unsafe {
        let _: () = objc2::msg_send![&*NSUserDefaults::standardUserDefaults(), registerDefaults: &*off];
    }
}

/// 화면이 바뀐 뒤의 창 틀(AppKit 좌표: 왼쪽 아래 원점, x·y·w·h). 작업 영역(visible)보다 크면 그 안으로 줄인다.
/// 왼쪽 위는 그대로 두고, 줄인 쪽만 작업 영역에 맞춘다 — 안 줄였으면 사용자가 둔 자리(화면 밖에 걸쳐 둔 것일 수 있다)
#[cfg(desktop)]
fn refit_on_screen(frame: [f64; 4], visible: [f64; 4]) -> [f64; 4] {
    let (w, h) = (frame[2].min(visible[2]), frame[3].min(visible[3]));
    let mut f = [frame[0], frame[1] + frame[3] - h, w, h];
    if frame[2] > visible[2] {
        f[0] = visible[0];
    }
    if frame[3] > visible[3] {
        f[1] = visible[1];
    }
    f
}

/// 크기가 같은가(포인트, 반 픽셀 안)
#[cfg(desktop)]
fn same_size(a: [f64; 2], b: [f64; 2]) -> bool {
    (a[0] - b[0]).abs() < 0.5 && (a[1] - b[1]).abs() < 0.5
}

/// 메인 창이 마지막으로 보인 화면과 그때의 틀 크기
#[cfg(target_os = "macos")]
struct MainSeen {
    /// 화면 틀(AppKit 좌표)과 배율 — 둘 중 하나라도 달라지면 화면이 바뀐 것
    screen: [f64; 4],
    scale: f64,
    /// 마지막으로 본 틀 크기(pt, 우리가 바꾼 것 포함). 로그의 '전'
    size: [f64; 2],
    /// 화면이 바뀌어 마우스를 놓기를 기다리는 중이면, 옮기기 전 틀 크기
    before: Option<[f64; 2]>,
    /// 놓은 뒤 맞춘 때. 그 직후에 크기가 또 바뀌면 로그에 남긴다
    settled: Option<std::time::Instant>,
    /// 놓기를 기다리는 동안 크기가 바뀐 횟수와 마지막 변화(로그 한 줄). 첫 변화는 바로, 둘 이상이면 마지막을 놓은 뒤 남긴다
    drag_resizes: (u32, String),
}

#[cfg(target_os = "macos")]
static MAIN_SEEN: Mutex<Option<MainSeen>> = Mutex::new(None);

#[cfg(target_os = "macos")]
#[link(name = "CoreGraphics", kind = "framework")]
extern "C" {
    /// 마우스 버튼이 눌려 있는가(stateID 0: 지금 세션 전체, button 0: 왼쪽). 어느 스레드에서 불러도 된다
    fn CGEventSourceButtonState(state_id: i32, button: u32) -> bool;
}

/// 메인 창의 (틀, 놓인 화면의 틀, 배율, 작업 영역). 화면을 못 찾으면 None. 메인 스레드 전용
#[cfg(target_os = "macos")]
unsafe fn main_geometry(window: *mut objc2::runtime::AnyObject) -> Option<([f64; 4], [f64; 4], f64, [f64; 4])> {
    use objc2::msg_send;
    use objc2::runtime::AnyObject;
    use objc2_foundation::NSRect;
    let r4 = |r: NSRect| [r.origin.x, r.origin.y, r.size.width, r.size.height];
    let screen: *mut AnyObject = msg_send![window, screen];
    if screen.is_null() {
        return None;
    }
    let frame: NSRect = msg_send![window, frame];
    let on: NSRect = msg_send![screen, frame];
    let visible: NSRect = msg_send![screen, visibleFrame];
    let scale: f64 = msg_send![screen, backingScaleFactor];
    Some((r4(frame), r4(on), scale, r4(visible)))
}

/// 개발 빌드만: 화면을 옮기는 동안 메인 스레드에서 걸린 시간(원인 찾기). 놓은 뒤 [window] 한 줄로 남긴다
#[cfg(all(target_os = "macos", debug_assertions))]
mod move_cost {
    use std::sync::Mutex;
    use std::time::Duration;

    /// 우리 처리(watch_main_screen) 횟수·합·최대, 메인 스레드가 다른 일로 우리 차례를 미룬 최대
    static COST: Mutex<(u32, Duration, Duration, Duration)> = Mutex::new((0, Duration::ZERO, Duration::ZERO, Duration::ZERO));

    pub fn ours(d: Duration) {
        if let Ok(mut c) = COST.lock() {
            *c = (c.0 + 1, c.1 + d, c.2.max(d), c.3);
        }
    }

    pub fn waited(d: Duration) {
        if let Ok(mut c) = COST.lock() {
            c.3 = c.3.max(d);
        }
    }

    pub fn reset() {
        if let Ok(mut c) = COST.lock() {
            *c = Default::default();
        }
    }

    pub fn report(settle: Duration) {
        let ms = |d: Duration| d.as_secs_f64() * 1000.0;
        if let Ok(mut c) = COST.lock() {
            log::info!(
                target: "window",
                "옮기는 동안(ms): 우리 처리 {}번 합 {:.1} 최대 {:.1}, 놓은 뒤 맞추기 {:.1}, 메인 스레드 막힘 최대 {:.0}",
                c.0, ms(c.1), ms(c.2), ms(settle), ms(c.3)
            );
            *c = Default::default();
        }
    }
}

/// 메인 창이 움직이거나 크기·배율이 바뀔 때마다(메인 스레드). 화면이 바뀌었으면 로그에 남기고, 마우스를 놓은 뒤 새 화면에
/// 맞춘다(settle_on_screen) — 끄는 동안 창 틀을 건드리면 끌기와 싸운다.
/// 이벤트는 tao 가 모았다가 나중에 준다. 그래서 창 틀은 지금 것을 읽고, 우리가 바꾼 크기는 바꿀 때 적어 둔다(fit_main_window)
#[cfg(target_os = "macos")]
fn watch_main_screen(window: &tauri::Window) {
    use objc2::msg_send;
    use objc2::runtime::{AnyObject, Bool};
    if !BOOT_SETTLED.load(std::sync::atomic::Ordering::SeqCst) {
        return;
    }
    let Ok(ns) = window.ns_window() else { return };
    let ns = ns as usize;
    let Some((frame, screen, scale, _)) = (unsafe { main_geometry(ns as *mut AnyObject) }) else { return };
    let size = [frame[2], frame[3]];
    let Ok(mut seen) = MAIN_SEEN.lock() else { return };
    let Some(was) = seen.as_mut() else {
        *seen = Some(MainSeen { screen, scale, size, before: None, settled: None, drag_resizes: (0, String::new()) });
        return;
    };
    let last = std::mem::replace(&mut was.size, size);
    if was.screen == screen && was.scale == scale {
        if same_size(last, size) {
            return;
        }
        let live: Bool = unsafe { msg_send![ns as *mut AnyObject, inLiveResize] };
        let how = format!(
            "{:.0}×{:.0} → {:.0}×{:.0}@{scale}배(끌어 늘리는 중: {}, 마우스 눌림: {})",
            last[0], last[1], size[0], size[1], live.as_bool(), unsafe { CGEventSourceButtonState(0, 0) }
        );
        if was.before.is_some() {
            was.drag_resizes.0 += 1;
            if was.drag_resizes.0 == 1 {
                log::info!(target: "window", "끄는 중 크기 바뀜: {how}");
            }
            was.drag_resizes.1 = how;
        } else if was.settled.is_some_and(|t| t.elapsed() < std::time::Duration::from_secs(3)) {
            log::info!(target: "window", "화면을 옮기고 놓은 직후 크기가 바뀜: {how}");
        }
        return;
    }
    log::info!(
        target: "window",
        "화면 바뀜: {:.0}×{:.0}@{}배 → {:.0}×{:.0}@{}배, 창 {:.0}×{:.0} → {:.0}×{:.0}",
        was.screen[2], was.screen[3], was.scale, screen[2], screen[3], scale, last[0], last[1], size[0], size[1]
    );
    (was.screen, was.scale) = (screen, scale);
    let waiting = was.before.is_some();
    was.before.get_or_insert(last);
    drop(seen);
    if waiting {
        return;
    }
    let win = window.clone();
    #[cfg(debug_assertions)]
    move_cost::reset();
    std::thread::spawn(move || {
        let until = std::time::Instant::now() + std::time::Duration::from_secs(60);
        while unsafe { CGEventSourceButtonState(0, 0) } && std::time::Instant::now() < until {
            #[cfg(debug_assertions)]
            {
                let asked = std::time::Instant::now();
                let _ = win.run_on_main_thread(move || move_cost::waited(asked.elapsed()));
            }
            std::thread::sleep(std::time::Duration::from_millis(80));
        }
        let _ = win.run_on_main_thread(move || unsafe { settle_on_screen(ns as *mut AnyObject) });
    });
}

/// 화면을 옮기고 놓았다: 새 화면보다 크면 그 안으로 줄이고 최소 크기를 이 화면 기준으로 다시 건다. 크기 이벤트보다 먼저 올 수
/// 있어(tao 가 이벤트를 모은다) 지금 틀을 본다. 메인 스레드 전용
#[cfg(target_os = "macos")]
unsafe fn settle_on_screen(window: *mut objc2::runtime::AnyObject) {
    use objc2::msg_send;
    use objc2::runtime::Bool;
    use objc2_foundation::{NSPoint, NSRect, NSSize};
    const FULL_SCREEN: usize = 1 << 14;
    #[cfg(debug_assertions)]
    let began = std::time::Instant::now();
    let geometry = main_geometry(window);
    // 잠금은 창 틀을 바꾸기 전에 놓는다
    let (before, n, last) = {
        let Ok(mut seen) = MAIN_SEEN.lock() else { return };
        let Some(was) = seen.as_mut() else { return };
        let Some(before) = was.before.take() else { return };
        let (n, last) = std::mem::take(&mut was.drag_resizes);
        (before, n, last)
    };
    let Some((frame, _, _, visible)) = geometry else { return }; // 놓인 화면이 없다(숨김·최소화)
    if n > 1 {
        log::info!(target: "window", "끄는 중 크기 바뀜 {n}번, 마지막: {last}");
    }
    let style: usize = msg_send![window, styleMask];
    let to = if style & FULL_SCREEN != 0 { frame } else { refit_on_screen(frame, visible) };
    if to != frame {
        let _: () = msg_send![window, setFrame: NSRect::new(NSPoint::new(to[0], to[1]), NSSize::new(to[2], to[3])), display: Bool::YES];
    }
    fit_main_window(window, MAIN_MIN.0, MAIN_MIN.1.max(f64::from_bits(MAIN_MIN_H.load(std::sync::atomic::Ordering::SeqCst))));
    let now: NSRect = msg_send![window, frame];
    let min: NSSize = msg_send![window, minSize];
    log::info!(
        target: "window",
        "놓은 뒤: 옮기기 전 {:.0}×{:.0}, 창 {:.0}×{:.0} → {:.0}×{:.0}(작업 영역 {:.0}×{:.0}), 최소 {:.0}×{:.0}{}",
        before[0], before[1], frame[2], frame[3], now.size.width, now.size.height, visible[2], visible[3], min.width, min.height,
        if same_size(before, [frame[2], frame[3]]) { "" } else { " — 옮기는 사이 크기가 바뀌었다" }
    );
    if let Ok(mut seen) = MAIN_SEEN.lock() {
        if let Some(was) = seen.as_mut() {
            was.size = [now.size.width, now.size.height];
            was.settled = Some(std::time::Instant::now());
        }
    }
    #[cfg(debug_assertions)]
    move_cost::report(began.elapsed());
}

/// 부팅 창을 같은 가운데에서 본 크기로 키운다. 끝날 때까지 돌아오지 않는다. 메인 스레드가 못 따라와 그만두면
/// 본 크기로 한 번에 바꾸는 일을 메인 스레드에 맡겨 두고(기다리지 않는다) 실패를 돌려준다 — 부팅 크기로 남지 않게.
///
/// NSWindow 의 animate:YES 는 시간을 못 고르고, 커지는 동안 웹뷰가 다시 그려지지 않아
/// 가운데 있던 고양이가 한쪽에 붙어 보였다. 프레임마다 직접 옮기면 웹뷰도 매번 다시
/// 깔려서 부팅 화면이 가운데를 지킨다.
#[cfg(target_os = "macos")]
fn grow_boot_window(window: &tauri::WebviewWindow, max_w: f64, max_h: f64) -> Result<(), AppError> {
    use objc2::msg_send;
    use objc2::runtime::AnyObject;
    use objc2_foundation::{NSPoint, NSRect, NSSize};
    use std::sync::mpsc;
    use std::time::{Duration, Instant};

    const DURATION: Duration = Duration::from_millis(600);
    const FRAME: Duration = Duration::from_millis(16);

    // 메인 스레드가 이만큼 답하지 않으면 키우기를 그만둔다. 예전엔 끝없이 기다려, 그동안 최소 크기도 안 걸렸다
    const STALL: Duration = Duration::from_secs(2);

    let ns = window.ns_window()? as usize;
    let animate = || -> Result<(), AppError> {
        let (tx, rx) = mpsc::channel();
        window.run_on_main_thread(move || {
            let _ = tx.send(unsafe { boot_frames(ns as *mut AnyObject, max_w, max_h) });
        })?;
        let frames = rx.recv_timeout(STALL).map_err(|_| AppError::msg("메인 스레드가 답하지 않아 부팅 창을 못 키웠어"))?;
        // 창이 놓인 화면을 못 찾으면(켜자마자 최소화·다른 앱으로 넘어감) 애니메이션 없이 그냥 키운다.
        // 예전엔 여기서 그대로 돌아가, 창이 부팅 크기(360×300)로 남아 최소 크기보다 작았다.
        let Some((from, to)) = frames else {
            log::warn!("부팅 창이 놓인 화면을 못 찾아 애니메이션 없이 키운다");
            window.set_size(tauri::LogicalSize::new(max_w, max_h))?;
            crate::place::center(window, crate::place::Screen::Of(window), false);
            return Ok(());
        };

        let start = Instant::now();
        loop {
            let t = (start.elapsed().as_secs_f64() / DURATION.as_secs_f64()).min(1.0);
            // ease-in-out cubic: 천천히 출발해 가운데서 빨라지고 천천히 멈춘다.
            let e = if t < 0.5 { 4.0 * t * t * t } else { 1.0 - (-2.0 * t + 2.0).powi(3) / 2.0 };
            let lerp = |a: f64, b: f64| a + (b - a) * e;
            let rect = NSRect::new(
                NSPoint::new(lerp(from.origin.x, to.origin.x), lerp(from.origin.y, to.origin.y)),
                NSSize::new(lerp(from.size.width, to.size.width), lerp(from.size.height, to.size.height)),
            );
            let (tx, rx) = mpsc::channel();
            window.run_on_main_thread(move || {
                let _: () = unsafe { msg_send![ns as *mut AnyObject, setFrame: rect, display: true] };
                let _ = tx.send(());
            })?;
            // 이 프레임이 실제로 그려진 뒤 다음으로 간다. 메인이 밀리면 쌓이지 않고 건너뛴다.
            rx.recv_timeout(STALL).map_err(|_| AppError::msg("메인 스레드가 답하지 않아 부팅 창 키우기를 멈췄어"))?;
            if t >= 1.0 {
                return Ok(());
            }
            std::thread::sleep(FRAME);
        }
    };
    let done = animate();
    if done.is_err() {
        let _ = window.run_on_main_thread(move || unsafe {
            if let Some((_, to)) = boot_frames(ns as *mut AnyObject, max_w, max_h) {
                let _: () = msg_send![ns as *mut AnyObject, setFrame: to, display: true];
            }
        });
    }
    done
}

/// NSHapticFeedbackManager.defaultPerformer 에 performFeedbackPattern:performanceTime: 를 보낸다.
/// 타입 래퍼(objc2-app-kit) 없이 런타임 클래스 조회로 호출해 의존성을 최소화한다.
/// 반드시 main thread 에서 호출할 것.
#[cfg(target_os = "macos")]
unsafe fn perform_haptic(pattern: isize) {
    use objc2::msg_send;
    use objc2::runtime::{AnyClass, AnyObject};

    let Some(cls) = AnyClass::get(c"NSHapticFeedbackManager") else { return };
    let performer: *mut AnyObject = msg_send![cls, defaultPerformer];
    if performer.is_null() {
        return;
    }
    // performanceTime: 1 = .now
    let _: () = msg_send![performer, performFeedbackPattern: pattern, performanceTime: 1isize];
}

/// 뷰어 창에 띄울 것. 그림은 data URL, 글 파일은 text.
#[cfg(desktop)]
#[derive(Clone, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ViewerItem {
    name: String,
    data_url: Option<String>,
    text: Option<String>,
}

/// 지금 뷰어 창에 띄울 것. 창은 열릴 때 이걸 가져간다 — 막 만든 창은 이벤트를 듣기 전이라
/// 내용을 이벤트에 실어 보내면 놓친다. 이미 떠 있는 창엔 `viewer-open` 으로 다시 가져가라고 알린다.
#[cfg(desktop)]
#[derive(Default)]
pub struct ViewerState(Mutex<Option<ViewerItem>>);

/// dir 안에서 name 을 쓸 경로. 같은 이름이 있으면 "이름 (2).확장자" 처럼 번호를 붙인다.
/// name 은 화면에서 온 값이라 디렉터리 부분은 버리고 파일 이름만 쓴다.
fn unique_download_path(dir: &std::path::Path, name: &str) -> PathBuf {
    let base = std::path::Path::new(name)
        .file_name()
        .and_then(|n| n.to_str())
        .filter(|n| !n.trim().is_empty() && !n.starts_with('.'))
        .unwrap_or("nekodesk")
        .replace(':', "-");
    let first = dir.join(&base);
    if !first.exists() {
        return first;
    }
    let p = std::path::Path::new(&base);
    let stem = p.file_stem().and_then(|s| s.to_str()).unwrap_or("nekodesk");
    let ext = p.extension().and_then(|e| e.to_str()).map(|e| format!(".{e}")).unwrap_or_default();
    (2..)
        .map(|i| dir.join(format!("{stem} ({i}){ext}")))
        .find(|c| !c.exists())
        .expect("번호는 끝이 없다")
}

/// PNG 바이트를 클립보드에 그림으로 올린다. main thread 전용.
#[cfg(target_os = "macos")]
unsafe fn copy_png_to_pasteboard(png: &[u8]) -> bool {
    use objc2::msg_send;
    use objc2::runtime::{AnyClass, AnyObject, Bool};

    let (Some(data_cls), Some(pb_cls), Some(str_cls)) =
        (AnyClass::get(c"NSData"), AnyClass::get(c"NSPasteboard"), AnyClass::get(c"NSString"))
    else {
        return false;
    };
    let data: *mut AnyObject =
        msg_send![data_cls, dataWithBytes: png.as_ptr().cast::<std::ffi::c_void>(), length: png.len()];
    let kind: *mut AnyObject = msg_send![str_cls, stringWithUTF8String: c"public.png".as_ptr()];
    let pb: *mut AnyObject = msg_send![pb_cls, generalPasteboard];
    if data.is_null() || kind.is_null() || pb.is_null() {
        return false;
    }
    let _: isize = msg_send![pb, clearContents];
    let ok: Bool = msg_send![pb, setData: data, forType: kind];
    ok.as_bool()
}

/// 폰: 웹뷰가 화면 끝까지(상태 막대·홈 막대 밑까지) 그리게 한다. 기본값(자동)이면 iOS 18 의 WKWebView 가 안전 영역만큼
/// 문서를 줄여, 화면 아래 84pt 가 창 바탕색(검정)으로 비었다. 여백은 화면 쪽 CSS 가 env(safe-area-inset-*) 로 둔다.
/// 문서가 화면에 꽉 차니 튕기는 스크롤도 끈다.
#[cfg(target_os = "ios")]
fn ios_full_screen(window: &tauri::WebviewWindow) {
    let _ = window.with_webview(|webview| unsafe {
        use objc2::msg_send;
        use objc2::runtime::AnyObject;
        let scroll: *mut AnyObject = msg_send![webview.inner() as *mut AnyObject, scrollView];
        if scroll.is_null() {
            return;
        }
        // UIScrollViewContentInsetAdjustmentNever = 2
        let _: () = msg_send![scroll, setContentInsetAdjustmentBehavior: 2isize];
        // 첫 그림 전·테마가 바뀌는 사이 웹뷰의 흰 바탕이 비치지 않게: 앱이 칠하기 전까지는 iOS 바탕색(어두우면 검정)
        if let Some(color) = objc2::runtime::AnyClass::get(c"UIColor") {
            let bg: *mut AnyObject = msg_send![color, systemBackgroundColor];
            ios_paint(webview.inner() as *mut AnyObject, scroll, bg);
        }
        let _: () = msg_send![scroll, setBounces: false];
        let _: () = msg_send![scroll, setScrollEnabled: false];
        ios_scroll::lock(scroll);
    });
}

/// 폰: iOS 메모리 경고(UIApplicationDidReceiveMemoryWarningNotification)를 화면에 알린다(`memory-warning`). 곧 화면 그림이
/// 버려질 수 있어 화면은 20초 확인을 기다리지 않고 바로 다시 그린다(neko/nekoHost). main thread 에서 부른다(setup)
#[cfg(target_os = "ios")]
fn ios_memory_warning(app: tauri::AppHandle) {
    use objc2::msg_send;
    use objc2::runtime::{AnyClass, AnyObject};
    use tauri::Emitter;
    unsafe {
        let (Some(center_cls), Some(str_cls)) = (AnyClass::get(c"NSNotificationCenter"), AnyClass::get(c"NSString")) else { return };
        let center: *mut AnyObject = msg_send![center_cls, defaultCenter];
        let name: *mut AnyObject = msg_send![str_cls, stringWithUTF8String: c"UIApplicationDidReceiveMemoryWarningNotification".as_ptr()];
        if center.is_null() || name.is_null() {
            return;
        }
        let block = block2::RcBlock::new(move |_note: *mut AnyObject| {
            log::warn!("iOS 메모리 경고 — 화면을 다시 그린다");
            let _ = app.emit("memory-warning", ());
        });
        // 알림 센터가 블록을 복사해 들고 있다(앱이 끝날 때까지 지우지 않는다)
        let _: *mut AnyObject = msg_send![center, addObserverForName: name, object: std::ptr::null_mut::<AnyObject>(),
            queue: std::ptr::null_mut::<AnyObject>(), usingBlock: &*block];
    }
}

/// 폰: 웹뷰·그 스크롤 뷰·창의 바탕을 칠한다(웹뷰는 불투명을 꺼야 바탕이 보인다). main thread 전용
#[cfg(target_os = "ios")]
unsafe fn ios_paint(view: *mut objc2::runtime::AnyObject, scroll: *mut objc2::runtime::AnyObject, color: *mut objc2::runtime::AnyObject) {
    use objc2::msg_send;
    use objc2::runtime::AnyObject;
    if view.is_null() || color.is_null() {
        return;
    }
    let _: () = msg_send![view, setOpaque: false];
    let _: () = msg_send![view, setBackgroundColor: color];
    if !scroll.is_null() {
        let _: () = msg_send![scroll, setBackgroundColor: color];
    }
    let window: *mut AnyObject = msg_send![view, window];
    if !window.is_null() {
        let _: () = msg_send![window, setBackgroundColor: color];
    }
}

/// 폰: 키보드가 올라올 때 WKWebView 가 입력 칸을 보이려고 문서를 통째로 밀어 올린다. 화면 쪽은 보이는 높이에 맞춰
/// 스스로 줄어드니(main.tsx 의 --vvh) 그 밀림은 쓸모없고, 둘이 겹쳐 화면이 한 번 내려갔다 올라왔다.
/// 스크롤 뷰가 움직일 때마다 처음 자리로 되돌린다(스크롤 끄기만으로는 코드로 미는 것을 못 막는다).
#[cfg(target_os = "ios")]
mod ios_scroll {
    use objc2::runtime::{AnyClass, AnyObject, ClassBuilder, Sel};
    use objc2::{msg_send, sel, Encode, Encoding};

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct Point {
        x: f64,
        y: f64,
    }
    unsafe impl Encode for Point {
        const ENCODING: Encoding = Encoding::Struct("CGPoint", &[f64::ENCODING, f64::ENCODING]);
    }

    extern "C-unwind" fn did_scroll(_this: &AnyObject, _cmd: Sel, scroll: *mut AnyObject) {
        unsafe {
            let at: Point = msg_send![scroll, contentOffset];
            if at.x != 0.0 || at.y != 0.0 {
                let _: () = msg_send![scroll, setContentOffset: Point { x: 0.0, y: 0.0 }];
            }
        }
    }

    /// main thread 전용. 델리게이트는 약한 참조라 만든 객체를 놓지 않는다(앱이 사는 동안 하나).
    pub unsafe fn lock(scroll: *mut AnyObject) {
        let cls = AnyClass::get(c"NekoScrollLock").or_else(|| {
            let mut builder = ClassBuilder::new(c"NekoScrollLock", AnyClass::get(c"NSObject")?)?;
            builder.add_method(sel!(scrollViewDidScroll:), did_scroll as extern "C-unwind" fn(_, _, _));
            Some(builder.register())
        });
        let Some(cls) = cls else { return };
        let delegate: *mut AnyObject = msg_send![cls, new];
        let _: () = msg_send![scroll, setDelegate: delegate];
    }
}

/// 폰: 클립보드의 글. 웹뷰의 붙여넣기(navigator.clipboard·길게 눌러 뜨는 메뉴)가 안 되는 일이 있어 시스템 클립보드를
/// 직접 읽는다 — iOS 가 "붙여넣기 허용"을 묻는다. main thread 전용.
#[cfg(target_os = "ios")]
fn ios_pasteboard_text() -> Option<String> {
    use objc2::msg_send;
    use objc2::runtime::{AnyClass, AnyObject};
    unsafe {
        let pasteboard: *mut AnyObject = msg_send![AnyClass::get(c"UIPasteboard")?, generalPasteboard];
        if pasteboard.is_null() {
            return None;
        }
        let text: *mut AnyObject = msg_send![pasteboard, string];
        if text.is_null() {
            return None;
        }
        let utf8: *const std::ffi::c_char = msg_send![text, UTF8String];
        (!utf8.is_null()).then(|| std::ffi::CStr::from_ptr(utf8).to_string_lossy().into_owned())
    }
}

// AVAudioSession 이 든 프레임워크
#[cfg(target_os = "ios")]
#[link(name = "AVFoundation", kind = "framework")]
extern "C" {}

/// 폰의 '따라 하기': 다른 앱이 음악·영상을 틀고 있나. 어느 앱·무슨 곡인지는 모른다 — iOS 가 안 알려 준다.
/// isOtherAudioPlaying 만 보면 소리 없이 오디오 세션만 잡고 있는 앱(뒤에서 살아 있으려는 앱 등)도 true 라, 아무것도 안 트는데
/// 헤드폰을 썼다. 섞이지 않는 세션(음악·영상 앱)이 실제로 재생 중일 때만 true 인 secondaryAudioShouldBeSilencedHint 도 같이 본다.
#[cfg(target_os = "ios")]
fn ios_other_audio_playing() -> bool {
    use objc2::msg_send;
    use objc2::runtime::{AnyClass, AnyObject, Bool};
    unsafe {
        let Some(cls) = AnyClass::get(c"AVAudioSession") else { return false };
        let session: *mut AnyObject = msg_send![cls, sharedInstance];
        if session.is_null() {
            return false;
        }
        let playing: Bool = msg_send![session, isOtherAudioPlaying];
        let primary: Bool = msg_send![session, secondaryAudioShouldBeSilencedHint];
        playing.as_bool() && primary.as_bool()
    }
}

/// 폰: 소리가 나오는 곳(AVAudioSession currentRoute 의 첫 출력 포트 종류·이름) → 이어폰·스피커(audio_out — 애매하면 스피커).
/// 권한이 필요 없다
#[cfg(target_os = "ios")]
fn ios_audio_out() -> crate::audio_out::Out {
    use crate::audio_out::{ios_via, out_of, Out};
    use objc2::msg_send;
    use objc2::runtime::{AnyClass, AnyObject};
    unsafe fn text(s: *mut AnyObject) -> String {
        if s.is_null() {
            return String::new();
        }
        let utf8: *const std::ffi::c_char = msg_send![s, UTF8String];
        if utf8.is_null() { String::new() } else { std::ffi::CStr::from_ptr(utf8).to_string_lossy().into_owned() }
    }
    unsafe {
        let Some(cls) = AnyClass::get(c"AVAudioSession") else { return Out::Speaker };
        let session: *mut AnyObject = msg_send![cls, sharedInstance];
        if session.is_null() {
            return Out::Speaker;
        }
        let route: *mut AnyObject = msg_send![session, currentRoute];
        let outputs: *mut AnyObject = if route.is_null() { std::ptr::null_mut() } else { msg_send![route, outputs] };
        let port: *mut AnyObject = if outputs.is_null() { std::ptr::null_mut() } else { msg_send![outputs, firstObject] };
        if port.is_null() {
            return Out::Speaker;
        }
        let kind: *mut AnyObject = msg_send![port, portType];
        let name: *mut AnyObject = msg_send![port, portName];
        let name = text(name);
        out_of(ios_via(&text(kind)), &name)
    }
}

/// 켤 때 단계 하나의 걸린 시간(ms) — 부팅 로그 한 줄로 모은다(boot_stages)
type Stage = (&'static str, u128);

/// "키체인 3890ms · DB 열기 12ms" 꼴
#[cfg(desktop)]
fn boot_stages(stages: &[Stage]) -> String {
    stages.iter().map(|(name, ms)| format!("{name} {ms}ms")).collect::<Vec<_>>().join(" · ")
}

/// 대화 DB 를 연다. 단계별 시간도 돌려준다: 키체인(열쇠 꺼내기 — 업데이트 뒤 첫 실행은 macOS 의 '항상 허용' 창에 사용자가 답할
/// 때까지가 든다, 자체 서명이라 업데이트마다 한 번), DB 열기(SQLCipher·WAL). 열쇠는 `db_key` 로 받는다(시험은 키체인 대신 가짜)
fn open_db(data_dir: PathBuf, db_key: impl FnOnce() -> Result<String, crate::error::AppError>) -> Result<(Connection, [Stage; 2]), String> {
    // dev 빌드는 별도 디렉토리로 분리
    let dir = if cfg!(debug_assertions) {
        data_dir.parent()
            .unwrap_or(&data_dir)
            .join("nekodesk-dev")
    } else {
        data_dir
    };
    let path = dir.join("nekodesk.sqlite");
    std::fs::create_dir_all(&dir).ok();
    // 대화는 암호화해 둔다(db::cipher). 열쇠를 못 꺼내면 평문으로 열지 않고 멈춘다 —
    // 몰래 평문으로 돌아가면 암호화한 의미가 없고, 새 열쇠를 만들면 기존 DB 를 못 연다.
    // 실패 문구는 그대로 사용자에게 보인다(fatal_alert).
    let t = std::time::Instant::now();
    let key = db_key().map_err(|e| {
        format!("키체인에서 대화 DB 열쇠를 못 꺼냈어. 다시 켜고 키체인 창이 뜨면 \"항상 허용\"을 눌러줘.\n\n({e})")
    })?;
    let key_ms = t.elapsed().as_millis();
    let t = std::time::Instant::now();
    let conn = db::cipher::open(&path, &key).map_err(|e| {
        format!("대화 DB 를 열지 못했어. 디스크 공간이 부족하면 비우고 다시 켜줘. 대화 파일은 그대로 있어.\n\n({e})")
    })?;
    conn.execute_batch("PRAGMA journal_mode=WAL;").map_err(|e| e.to_string())?;
    Ok((conn, [("키체인", key_ms), ("DB 열기", t.elapsed().as_millis())]))
}

/// 창이 뜨기 전에 멈출 때 이유를 보여 준다. 그냥 죽으면 사용자는 앱이 왜 안 뜨는지 모른다.
fn fatal_alert(message: &str) {
    let quoted = message.replace('\\', "\\\\").replace('"', "\\\"");
    let _ = std::process::Command::new("/usr/bin/osascript")
        .args(["-e", &format!("display alert \"NekoDesk 를 열 수 없어\" message \"{quoted}\" as critical")])
        .status();
}

// init_schema 는 db::init_schema 로 이동했다(DB 계층 소속).

// ── Shared types ──────────────────────────────────────────────────────────────
// Todo/ScheduleEvent/ConversationMessage/ExecHistoryItem 는 db::models 로 이동
// (상단에서 pub use 로 재노출). 아래는 아직 DB 계층이 아닌 순수 IPC 타입들.

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct SearchResult {
    pub title: String,
    pub url: String,
    pub snippet: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ScrapResult {
    pub url: String,
    pub title: String,
    pub content: String,
    /// 페이지 대표 이미지 주소(최대 3개). 모델이 보고 싶을 때 web_image 로 받는다.
    #[serde(default)]
    pub images: Vec<String>,
    /// 본문 속 링크(다른 사이트·첨부 문서 먼저). 소식을 전한 글에서 원문으로 따라갈 때 쓴다.
    #[serde(default)]
    pub links: Vec<PageLink>,
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
pub struct PageLink {
    pub text: String,
    pub url: String,
}

#[cfg(desktop)]
#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct CodeExecResult {
    pub stdout: String,
    pub stderr: String,
    pub exit_code: i32,
    pub truncated: bool,
    pub image_data_url: Option<String>,
    /// 이번 실행이 새로 만든(고친) 그림 아닌 파일 — 답 밑 카드가 된다(exec::collect_made_files)
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub files: Vec<crate::exec::MadeFile>,
}




// ── Commands module ───────────────────────────────────────────────────────────
// Tauri 2 requires commands to be in their own module when using generate_handler!
// with multiple commands to avoid macro namespace collisions.

mod commands;


#[allow(dead_code)]
fn percent_decode(s: &str) -> String {
    let mut result = String::with_capacity(s.len());
    let mut chars = s.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '%' {
            let h1 = chars.next().unwrap_or('0');
            let h2 = chars.next().unwrap_or('0');
            if let Ok(byte) = u8::from_str_radix(&format!("{}{}", h1, h2), 16) {
                result.push(byte as char);
            }
        } else if c == '+' {
            result.push(' ');
        } else {
            result.push(c);
        }
    }
    result
}

// ── App entry point ───────────────────────────────────────────────────────────

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(target_os = "macos")]
    keep_size_across_screens();
    // 창 크기·위치를 기억하던 window-state 플러그인은 뺐다. 메인 창은 부팅 화면 크기로
    // 작게 떴다가 페이지가 뜬 뒤 본 크기로 커지고(boot_page_load), 빠른 질문 창은 늘 가운데다.
    // 지난 크기(어쩌다 줄여 둔 889×593)를 되살리면 켤 때마다 작게 떴다.
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        // 네코가 만든 HTML 실험: 앱과 다른 출처에서 제 CSP 와 함께(exp_view). 화면은 sandbox 틀로만 띄운다
        .register_uri_scheme_protocol(exp_view::SCHEME, |_ctx, req| exp_view::respond(&req))
        // 웹뷰 이동 문지기: 맨 위 문서·틀 모두 앱 안 주소만(실험 틀이 바깥으로 옮겨 가지 못하게 — exp_view::nav_allowed)
        .plugin(exp_view::nav_guard());
    // 자동 업데이트와, 보관함에서 파일을 끌어내 다른 앱에 놓기(macOS 드래그 세션)는 데스크탑만.
    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_drag::init())
        .on_page_load(boot_page_load);
    // 폰: iOS 가 웹 프로세스(WebContent)를 메모리 때문에 끝내면 웹뷰가 흰 채로 남는다. 다시 불러온다 — 대화·네코 상태는 DB 에
    // 있어 이어진다. tauri 의 기본 처리도 다시 불러오지만 창 표를 빌리지 못하면(try_borrow) 조용히 건너뛰어 직접 건다
    #[cfg(target_os = "ios")]
    let builder = builder.on_web_content_process_terminate(|webview| {
        log::warn!("웹 프로세스가 끝났다 — 다시 불러온다");
        if let Err(e) = webview.reload() {
            log::error!("다시 불러오지 못함: {e}");
        }
    });
    builder
        .on_window_event(|window, event| {
            // 앱이 앞으로 오면 곧 맞춘다(다른 기기에서 쓴 것을 바로 보게)
            if let ("main", tauri::WindowEvent::Focused(true)) = (window.label(), event) {
                crate::sync::run::kick_front();
            }
            // 폰: 앱으로 돌아왔다(applicationWillEnterForeground). 창 포커스는 켤 때 한 번만 온다 — 다음 15초 차례를 기다리지 않게
            #[cfg(target_os = "ios")]
            if let tauri::WindowEvent::Resumed = event {
                crate::sync::run::kick_front();
            }
            // 메인 창이 다른 화면으로 옮겨지면 로그에 남기고 그 화면에 맞춘다
            #[cfg(target_os = "macos")]
            if let ("main", tauri::WindowEvent::Moved(_) | tauri::WindowEvent::Resized(_) | tauri::WindowEvent::ScaleFactorChanged { .. }) = (window.label(), event) {
                #[cfg(debug_assertions)]
                let began = std::time::Instant::now();
                watch_main_screen(window);
                #[cfg(debug_assertions)]
                move_cost::ours(began.elapsed());
            }
            match (window.label(), event) {
            // 메인 창을 닫아도 앱은 남는다. ⌃⇧N 으로 물어본 답이 도착할 곳이 있어야
            // 하고, 알림도 이 창의 웹뷰가 보낸다. 완전히 끝내려면 ⌘Q.
            ("main", tauri::WindowEvent::CloseRequested { api, .. }) => {
                api.prevent_close();
                let _ = window.hide();
            }
            // 메인 창이 앞으로 왔다(Dock·⌘Tab·클릭): 고양이 메뉴로 숨긴 마당을 다시 보인다
            // (unhide 는 main thread 일을 기다리니 여기 main thread 에서 바로 부르면 멈춘다 — 따로 돌린다)
            #[cfg(target_os = "macos")]
            ("main", tauri::WindowEvent::Focused(true)) if crate::neko_screen::user_hidden() => {
                let app = window.app_handle().clone();
                std::thread::spawn(move || crate::neko_screen::unhide(&app));
            }
            // 마당 네코 몸·입에 파일을 놓았다(§7) — 입에 문다(보관함과 따로). 경로는 웹뷰가 아니라 macOS 놓기 이벤트에서만 받는다 — 웹뷰가 준
            // 경로를 믿으면 아무 파일이나 입으로 복사할 수 있다. 받는 자리에서만 클릭을 받으니 거기서만 온다.
            // 복사는 오래 걸릴 수 있어 따로 돌린다. 디스크·2GB 넘음·12개 넘음 등 실패면 까닭을 로그에 남기고 화면 창이 토라진다(sulk)
            #[cfg(target_os = "macos")]
            ("neko-screen", tauri::WindowEvent::DragDrop(tauri::DragDropEvent::Drop { paths, .. })) if !paths.is_empty() => {
                let (app, paths) = (window.app_handle().clone(), paths.clone());
                std::thread::spawn(move || {
                    use tauri::Emitter;
                    match crate::shelf::mouth_dir(&app).and_then(|d| crate::shelf::add_paths(&d, &paths, crate::shelf::MOUTH_MAX)) {
                        Ok(_) => commands::stash::mouth_changed(&app),
                        Err(e) => {
                            // 경로는 남기지 않는다(사용자 이름·파일 이름, docs/neko-data-security.md §2.3)
                            log::warn!("마당 네코 입에 못 넣었어({}개): {}", paths.len(), e);
                            let _ = app.emit_to("neko-screen", "neko-screen-drop-refused", e.to_string());
                        }
                    }
                });
            }
            // 빠른 질문 창은 다른 곳을 누르면 사라진다(Spotlight 처럼).
            ("quick", tauri::WindowEvent::Focused(false)) => {
                let _ = window.hide();
            }
            _ => {}
        }})
        .setup(|app| {
            #[cfg(desktop)]
            let _ = BOOT_AT.set(std::time::Instant::now());
            // 앱 데이터 디렉토리 기준으로 DB 경로 결정
            // dev: ~/Library/Application Support/nekodesk
            // 빌드: ~/Library/Application Support/com.nekodesk.desktop
            let data_dir = app.path().app_data_dir()
                .expect("Failed to resolve app data dir");
            // 키체인 창이 뜨면 여기(메인 스레드)서 답을 기다린다. 그동안 창은 아직 화면을 못 그린다
            let (conn, [key_ms, open_ms]) = match open_db(data_dir, secrets::db_key) {
                Ok(opened) => opened,
                Err(message) => {
                    fatal_alert(&message);
                    std::process::exit(1);
                }
            };
            let t = std::time::Instant::now();
            db::init_schema(&conn).expect("Failed to initialize schema");
            let schema_ms = ("표 맞추기", t.elapsed().as_millis());
            // 예전 버전이 표에 적어 둔 API 키를 키체인으로 옮긴다.
            let t = std::time::Instant::now();
            secrets::migrate(&conn);
            #[cfg_attr(not(desktop), allow(unused_variables))]
            let stages = [key_ms, open_ms, schema_ms, ("비밀 옮기기", t.elapsed().as_millis())];
            app.manage(DbState(Mutex::new(conn)));
            // 기기 이름을 main thread 에서 한 번 읽어 둔다(폰은 UIKit)
            let _ = sync::run::device_name();
            sync::run::start(app.handle().clone());
            #[cfg(target_os = "ios")]
            if let Some(main) = app.get_webview_window("main") {
                ios_full_screen(&main);
            }
            #[cfg(target_os = "ios")]
            ios_memory_warning(app.handle().clone());
            #[cfg(desktop)]
            {
                app.manage(LlamaServerState(Mutex::new(LlamaProc::default())));
                app.manage(crate::mcp::McpRegistry::new());
                app.manage(ViewerState::default());
            }
            #[cfg(target_os = "macos")]
            app.manage(crate::capture::CaptureState::default());

            // ⌃⇧N — 어느 앱에서든 빠른 질문 창. 다른 앱이 이미 쓰고 있으면 등록이
            // 실패하는데, 그렇다고 앱이 안 뜨면 안 된다.
            #[cfg(desktop)]
            {
                use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
                app.handle().plugin(
                    tauri_plugin_global_shortcut::Builder::new()
                        .with_handler(|app, shortcut, event| {
                            if event.state() != ShortcutState::Pressed {
                                return;
                            }
                            if shortcut.matches(Modifiers::CONTROL | Modifiers::SHIFT, Code::KeyN) {
                                quick::toggle(app);
                            }
                            // 캡처하는 동안만 등록된다(capture.rs).
                            #[cfg(target_os = "macos")]
                            if shortcut.matches(Modifiers::empty(), Code::Escape) {
                                capture::cancel(app);
                            }
                        })
                        .build(),
                )?;
                if let Some(win) = app.get_webview_window("quick") {
                    quick::install_panel(&win);
                }
                // 메인 창은 숨긴 채 만들어져(tauri.conf.json) 마우스가 있는 모니터 가운데로 간 뒤에 보인다(설정의 center 는 주 모니터).
                // 먼저 보이면 AppKit 이 그 모니터에 부팅 크기를 적어 둘 수 있다(keep_size_across_screens)
                if let Some(win) = app.get_webview_window("main") {
                    place::center(&win, place::Screen::Cursor, false);
                    // 보이기 전에 앱 테마 설정(지난번에 적어 둔 값)으로 칠한다 — 라이트 모드로 켤 때 다크 바탕이 한순간 비치지 않게
                    window_theme::apply_saved(app.handle(), &win);
                    let _ = win.show();
                    // 페이지가 다 뜨면 창을 키운다(boot_page_load). 끝내 안 뜨면 여기서 대신 기본 크기로 키운다 —
                    // 안 그러면 창이 부팅 크기로 남는다. 이미 키웠으면 다시 키우지 않는다(boot_finish)
                    grow_after(win, BOOT_GRACE, "대비 규칙(페이지가 늦다)");
                }
                if let Err(e) = app
                    .global_shortcut()
                    .register(Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::KeyN))
                {
                    log::warn!("⌃⇧N 단축키 등록 실패: {e}");
                }
            }

            // 로그: ~/Library/Logs/<앱 id>/NekoDesk.log(40KB 넘으면 하나만 남기고 갈아 쓴다). 배포 빌드는 경고부터만 —
            // 사용자가 겪은 실패(마당 네코가 못 문 까닭 등)를 남긴다
            app.handle().plugin(
                tauri_plugin_log::Builder::default()
                    .level(if cfg!(debug_assertions) { log::LevelFilter::Info } else { log::LevelFilter::Warn })
                    // 부팅 단계(boot_log)는 배포 빌드도 남긴다 — 켤 때 열 줄 남짓
                    .level_for("boot", log::LevelFilter::Info)
                    // 메인 창이 다른 화면으로 옮겨질 때(watch_main_screen)도 — 옮길 때 한두 줄
                    .level_for("window", log::LevelFilter::Info)
                    // 잡고 다른 모니터로 건너갈 때(neko_screen set_held) 한 줄
                    .level_for("neko", log::LevelFilter::Info)
                    // 산책 길 정하기(map.rs·lib/walkPlan): 장소 검색어별 결과·집 위치의 출처·앱이 앞/뒤 — 산책마다 두세 줄
                    .level_for("walk", log::LevelFilter::Info)
                    .build(),
            )?;
            #[cfg(desktop)]
            boot_log(&format!("setup 끝({})", boot_stages(&stages)));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::todo::todo_list,
            commands::todo::todo_list_done,
            commands::todo::todo_add,
            commands::todo::todo_complete,
            commands::todo::todo_update,
            commands::todo::todo_delete,
            commands::todo::todo_reopen,
            commands::todo::todo_set_group,
            commands::todo::todo_rem_groups,
            commands::todo::todo_rem_group_set,
            commands::todo::schedule_list,
            commands::todo::schedule_add,
            commands::todo::schedule_delete,
            #[cfg(desktop)]
            commands::code::code_exec,
            #[cfg(desktop)]
            window_theme::save_window_theme,
            commands::web::web_search,
            commands::web::web_scrape,
            commands::web::web_image,
            #[cfg(desktop)]
            commands::chat::trace_save,
            commands::web::image_generate,
            commands::settings::settings_set,
            commands::settings::settings_get,
            commands::neko::walk_log_list,
            commands::neko::exp_stage,
            commands::neko::prog_html_remove,
            commands::neko::walk_log_remove,
            commands::neko::knowledge_list,
            commands::neko::knowledge_remove,
            commands::neko::diary_list,
            commands::settings::secret_set,
            commands::settings::secret_has,
            commands::settings::secret_dev_get,
            claude::claude_proxy,
            claude::claude_cancel,
            commands::chat::conversation_save,
            commands::chat::conversation_load,
            commands::chat::conversation_between,
            commands::chat::conversation_replace_user,
            commands::chat::conversation_search,
            commands::chat::conversation_delete,
            commands::chat::conversation_prune,
            sync::run::sync_status,
            sync::run::sync_enable,
            sync::run::sync_now,
            sync::run::sync_reconcile,
            sync::run::sync_setup,
            sync::run::sync_pair_make,
            sync::run::sync_pair_join,
            sync::run::sync_pair_check,
            sync::run::walk_shared,
            sync::run::walk_claim,
            sync::run::walk_end,
            sync::run::pet_shared,
            sync::run::pet_act,
            #[cfg(desktop)]
            sync::run::sync_pair_qr,
            #[cfg(target_os = "macos")]
            sync::run::sync_pair_copy,
            #[cfg(any(target_os = "macos", target_os = "ios"))]
            apple_cal::apple_cal_status,
            #[cfg(any(target_os = "macos", target_os = "ios"))]
            apple_cal::apple_cal_request,
            #[cfg(any(target_os = "macos", target_os = "ios"))]
            apple_cal::apple_cal_calendars,
            #[cfg(any(target_os = "macos", target_os = "ios"))]
            apple_cal::apple_cal_events,
            #[cfg(any(target_os = "macos", target_os = "ios"))]
            apple_cal::apple_cal_add,
            #[cfg(any(target_os = "macos", target_os = "ios"))]
            apple_cal::apple_cal_update,
            #[cfg(any(target_os = "macos", target_os = "ios"))]
            apple_cal::apple_cal_remove,
            #[cfg(any(target_os = "macos", target_os = "ios"))]
            apple_cal::apple_rem_list,
            #[cfg(any(target_os = "macos", target_os = "ios"))]
            apple_cal::apple_rem_add,
            #[cfg(any(target_os = "macos", target_os = "ios"))]
            apple_cal::apple_rem_update,
            #[cfg(any(target_os = "macos", target_os = "ios"))]
            apple_cal::apple_rem_remove,
            #[cfg(any(target_os = "macos", target_os = "ios"))]
            apple_cal::apple_cal_ensure,
            apple_cal::apple_move_mark,
            apple_cal::apple_move_unmark,
            apple_cal::apple_moved,
            db::ledger::cmd::ledger_month,
            db::ledger::cmd::ledger_year,
            db::ledger::cmd::ledger_check,
            db::ledger::cmd::ledger_add,
            db::ledger::cmd::ledger_edit,
            db::ledger::cmd::ledger_get,
            db::ledger::cmd::ledger_delete,
            db::ledger::cmd::ledger_categories,
            db::ledger::cmd::ledger_category_add,
            db::ledger::cmd::ledger_category_rename,
            db::ledger::cmd::ledger_category_delete,
            db::ledger::cmd::ledger_category_merge,
            db::ledger::cmd::ledger_recurring,
            db::ledger::cmd::ledger_recurring_add,
            db::ledger::cmd::ledger_recurring_edit,
            db::ledger::cmd::ledger_recurring_stop,
            db::ledger::cmd::ledger_recurring_delete,
            db::ledger::cmd::ledger_candidates,
            db::ledger::cmd::ledger_dismiss,
            db::ledger::cmd::ledger_dismissed,
            db::ledger::cmd::ledger_assets,
            db::ledger::cmd::ledger_asset_set,
            #[cfg(target_os = "ios")]
            sync::run::sync_pair_linked,
            sync::run::session_list,
            sync::run::session_put,
            sync::run::session_import,
            sync::run::session_read,
            sync::run::session_delete,
            sync::run::session_compact,
            sync::run::sync_devices,
            sync::run::sync_revoke,
            sync::run::sync_rekey,
            sync::run::gift_add,
            sync::run::gift_patch,
            sync::run::gift_remove,
            commands::here::weather_get,
            commands::here::weather_now,
            commands::web::news_list,
            commands::web::news_publish,
            commands::web::news_check,
            commands::web::news_delete,
            commands::web::news_site_get,
            commands::web::news_site_set,
            #[cfg(desktop)]
            commands::window::boot_grown,
            #[cfg(desktop)]
            commands::window::boot_step,
            #[cfg(any(target_os = "macos", target_os = "ios"))]
            commands::here::location_current,
            #[cfg(any(target_os = "macos", target_os = "ios"))]
            commands::here::location_permission,
            #[cfg(any(target_os = "macos", target_os = "ios"))]
            map::map_snapshot,
            #[cfg(any(target_os = "macos", target_os = "ios"))]
            map::map_places,
            #[cfg(any(target_os = "macos", target_os = "ios"))]
            map::map_walk_route,
            #[cfg(any(target_os = "macos", target_os = "ios"))]
            map::walk_log,
            #[cfg(desktop)]
            commands::stash::shelf_list,
            #[cfg(desktop)]
            commands::stash::mouth_list,
            #[cfg(desktop)]
            commands::stash::shelf_from_mouth,
            #[cfg(desktop)]
            commands::stash::shelf_add,
            #[cfg(desktop)]
            commands::stash::shelf_remove,
            #[cfg(target_os = "macos")]
            commands::stash::file_icon,
            commands::phone::haptic_feedback,
            #[cfg(target_os = "macos")]
            commands::window::emoji_picker,
            #[cfg(desktop)]
            commands::viewer::viewer_open,
            #[cfg(desktop)]
            commands::viewer::panel_open,
            #[cfg(desktop)]
            commands::window::main_min_height,
            #[cfg(desktop)]
            commands::viewer::viewer_item,
            #[cfg(desktop)]
            commands::viewer::save_download,
            #[cfg(desktop)]
            commands::viewer::exp_save,
            // 오피스 문서(docs/neko-office-docs.md): 맥·폰
            office::commands::doc_attach,
            office::commands::doc_text,
            office::commands::doc_has,
            office::commands::doc_base64,
            office::commands::doc_pdf_pages,
            office::commands::doc_pdf_text,
            office::commands::doc_preview,
            office::commands::made_preview,
            #[cfg(desktop)]
            office::commands::doc_path,
            #[cfg(desktop)]
            office::commands::doc_save_download,
            office::commands::claude_file_upload,
            office::commands::claude_file_remember,
            office::commands::claude_file_download,
            office::commands::claude_file_delete,
            office::commands::claude_files_cleanup,
            #[cfg(desktop)]
            commands::viewer::reveal_in_finder,
            #[cfg(desktop)]
            commands::viewer::copy_image,
            #[cfg(desktop)]
            commands::snap::quick_capture,
            #[cfg(desktop)]
            commands::snap::quick_fit,
            #[cfg(target_os = "macos")]
            commands::snap::capture_targets,
            #[cfg(target_os = "macos")]
            commands::snap::capture_pick,
            #[cfg(desktop)]
            commands::window::open_url,
            #[cfg(any(desktop, target_os = "ios"))]
            commands::window::open_external_url,
            #[cfg(desktop)]
            commands::share::save_canvas_image,
            commands::code::exec_history_save,
            commands::code::exec_history_list,
            commands::code::exec_history_clear,
            #[cfg(desktop)]
            commands::fsys::fs_read,
            #[cfg(desktop)]
            commands::fsys::fs_write,
            #[cfg(desktop)]
            commands::fsys::fs_edit,
            #[cfg(desktop)]
            commands::fsys::fs_list,
            #[cfg(desktop)]
            commands::fsys::fs_glob,
            #[cfg(desktop)]
            commands::fsys::fs_grep,
            #[cfg(desktop)]
            commands::fsys::fs_check,
            #[cfg(desktop)]
            commands::share::airdrop_send,
            commands::notify::notify_user,
            #[cfg(target_os = "ios")]
            commands::notify::alerts_schedule,
            #[cfg(desktop)]
            commands::updater::update_check,
            #[cfg(desktop)]
            commands::updater::update_install,
            #[cfg(desktop)]
            commands::llama_server::skills_load,
            commands::mem::memory_save,
            commands::mem::memory_search,
            commands::mem::memory_touch,
            commands::mem::memory_forget,
            commands::mem::memory_forget_one,
            commands::mem::memory_list,
            commands::mem::memory_delete,
            #[cfg(desktop)]
            commands::checkup::security_check,
            #[cfg(desktop)]
            commands::checkup::process_list,
            #[cfg(desktop)]
            commands::yard::glow_alert,
            #[cfg(desktop)]
            commands::yard::glow_take,
            #[cfg(target_os = "macos")]
            commands::yard::neko_screen_show,
            #[cfg(target_os = "macos")]
            commands::yard::neko_screen_catch,
            #[cfg(target_os = "macos")]
            commands::yard::neko_screen_drag_out,
            #[cfg(target_os = "macos")]
            commands::yard::neko_gift_drag,
            #[cfg(target_os = "macos")]
            commands::yard::neko_screen_layout,
            #[cfg(target_os = "macos")]
            commands::sound::ambient_probe,
            #[cfg(any(target_os = "macos", target_os = "ios"))]
            commands::sound::ambient_music,
            #[cfg(target_os = "ios")]
            commands::phone::paste_text,
            #[cfg(any(target_os = "macos", target_os = "ios"))]
            commands::sound::ambient_track,
            #[cfg(target_os = "ios")]
            commands::sound::music_control,
            #[cfg(target_os = "ios")]
            commands::phone::device_level,
            #[cfg(target_os = "ios")]
            commands::phone::phone_permissions,
            #[cfg(target_os = "ios")]
            commands::phone::phone_permission_ask,
            #[cfg(target_os = "ios")]
            commands::phone::phone_open_settings,
            #[cfg(target_os = "ios")]
            commands::phone::phone_theme,
            #[cfg(target_os = "ios")]
            commands::phone::phone_edge_guard,
            #[cfg(target_os = "ios")]
            commands::share::share_image,
            #[cfg(target_os = "ios")]
            commands::share::exp_share,
            #[cfg(target_os = "macos")]
            commands::yard::neko_screen_cross,
            #[cfg(target_os = "macos")]
            commands::yard::neko_screen_reveal,
            #[cfg(target_os = "macos")]
            commands::yard::neko_screen_follow,
            #[cfg(target_os = "macos")]
            commands::yard::neko_screen_backdrop,
            #[cfg(target_os = "macos")]
            commands::yard::neko_screen_backdrop_colors,
            #[cfg(target_os = "macos")]
            commands::yard::neko_screen_hide,
            #[cfg(target_os = "macos")]
            commands::yard::neko_screen_screens,
            #[cfg(target_os = "macos")]
            commands::yard::neko_decor_boxes,
            #[cfg(target_os = "macos")]
            commands::yard::neko_wall_lift,
            #[cfg(target_os = "macos")]
            commands::yard::neko_screen_held,
            #[cfg(target_os = "macos")]
            commands::yard::neko_screen_cat,
            #[cfg(target_os = "macos")]
            commands::yard::neko_screen_perches,
            #[cfg(target_os = "macos")]
            commands::yard::neko_screen_perch_debug,
            #[cfg(desktop)]
            commands::mcp_stdio::mcp_stdio_start,
            #[cfg(desktop)]
            commands::mcp_stdio::mcp_stdio_rpc,
            #[cfg(desktop)]
            commands::mcp_stdio::mcp_stdio_stop,
            #[cfg(desktop)]
            commands::mcp_stdio::mcp_stdio_is_running,
            #[cfg(desktop)]
            commands::llama_server::llama_scan_models,
            #[cfg(desktop)]
            commands::llama_server::llama_start,
            #[cfg(desktop)]
            commands::llama_server::llama_stop,
            #[cfg(desktop)]
            commands::llama_server::llama_adopt,
            #[cfg(desktop)]
            commands::llama_server::llama_is_running,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app_handle, event| {
            // 폰에는 다시 열기·끝낼 때 치울 자식 프로세스가 없다
            let _ = (&app_handle, &event);
            // 폰: 맥의 QR 을 카메라로 찍으면 nekodesk://pair?d=… 로 앱이 열린다
            #[cfg(target_os = "ios")]
            if let tauri::RunEvent::Opened { urls } = &event {
                for url in urls {
                    crate::sync::run::link_opened(app_handle, url.as_str());
                }
            }
            // Dock 아이콘을 누르면 숨겨둔 메인 창을 다시 보인다.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = event {
                if let Some(win) = app_handle.get_webview_window("main") {
                    let _ = win.show();
                    let _ = win.set_focus();
                }
            }
            #[cfg(desktop)]
            if let tauri::RunEvent::Exit = event {
                if let Some(state) = app_handle.try_state::<LlamaServerState>() {
                    let mut guard = state.0.lock().unwrap_or_else(|e| e.into_inner());
                    if let Some(ref mut child) = guard.child {
                        child.kill().ok();
                        child.wait().ok();
                    }
                    // 자식 핸들이 stale/None 이어도(spawn 조용히 실패, 고아 재사용 등)
                    // 우리가 띄운 포트를 점유 중이면 확실히 죽인다.
                    if let Some(port) = guard.port {
                        kill_port(port);
                    }
                    *guard = LlamaProc::default();
                }
                // MCP stdio 서버들도 우리가 띄운 자식이다. 안 죽이면 고아로 남는다.
                if let Some(registry) = app_handle.try_state::<crate::mcp::McpRegistry>() {
                    crate::mcp::shutdown_all(&registry);
                }
            }
        });
}

#[cfg(all(test, desktop))]
mod boot_db_tests {
    use super::{boot_stages, open_db};

    #[test]
    fn stage_times_read_as_one_line() {
        assert_eq!(boot_stages(&[("키체인", 3890), ("DB 열기", 12), ("표 맞추기", 4)]), "키체인 3890ms · DB 열기 12ms · 표 맞추기 4ms");
    }

    /// 열쇠를 못 꺼내면 평문으로 열거나 새 열쇠를 만들지 않고 전과 같은 안내로 멈춘다. DB 가 없으면 새로(암호화) 만든다.
    /// 열쇠는 가짜 — 시험은 키체인을 안 건드린다
    #[test]
    fn opens_a_new_db_with_stage_times_and_stops_without_the_key() {
        let base = std::env::temp_dir().join(format!("nekodesk-boot-{}", std::process::id()));
        let data = base.join("app");
        let _ = std::fs::remove_dir_all(&base);
        let err = open_db(data.clone(), || Err(crate::error::AppError::msg("거부"))).err().unwrap();
        assert!(err.starts_with("키체인에서 대화 DB 열쇠를 못 꺼냈어.") && err.contains("(거부)"), "{err}");
        let (conn, [(k, _), (o, _)]) = open_db(data, || Ok("ab".repeat(32))).unwrap();
        assert_eq!((k, o), ("키체인", "DB 열기"));
        let mode: String = conn.query_row("PRAGMA journal_mode", [], |r| r.get(0)).unwrap();
        assert_eq!(mode, "wal");
        drop(conn);
        // 시험은 dev 빌드라 앱 데이터 옆 nekodesk-dev 에 만든다(배포본과 따로)
        assert!(base.join("nekodesk-dev").join("nekodesk.sqlite").exists());
        std::fs::remove_dir_all(&base).unwrap();
    }
}

#[cfg(all(test, desktop))]
mod download_tests {
    use super::unique_download_path;

    #[test]
    fn numbers_duplicates_and_drops_directories() {
        let dir = std::env::temp_dir().join(format!("neko-dl-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        assert_eq!(unique_download_path(&dir, "그림.png"), dir.join("그림.png"));
        std::fs::write(dir.join("그림.png"), b"x").unwrap();
        std::fs::write(dir.join("그림 (2).png"), b"x").unwrap();
        assert_eq!(unique_download_path(&dir, "그림.png"), dir.join("그림 (3).png"));
        // 화면에서 온 이름에 경로가 섞여도 다운로드 폴더 밖으로 나가지 않는다.
        assert_eq!(unique_download_path(&dir, "../../etc/passwd"), dir.join("passwd"));
        assert_eq!(unique_download_path(&dir, ".."), dir.join("nekodesk"));
        std::fs::remove_dir_all(&dir).unwrap();
    }
}

#[cfg(all(test, desktop))]
mod window_min_tests {
    use super::fit_min_frame;

    #[test]
    fn a_short_window_grows_down_and_stays_on_screen() {
        // 작업 영역 1470×870(아래 Dock 62), 제목 막대가 웹뷰 위에 겹쳐 틀 = 내용
        let visible = [0.0, 62.0, 1470.0, 870.0];
        // 높이 520 창을 760 으로: 위(y + h = 800)는 그대로 두고 아래로 늘인다
        let win = [100.0, 280.0, 1100.0, 520.0];
        let (min, f) = fit_min_frame(win, win, visible, 720.0, 760.0);
        assert_eq!(min, [720.0, 760.0]);
        // 아래로 240 늘이면 바닥(y 40)이 Dock 밑이라 작업 영역 바닥(62)까지 올린다
        assert_eq!(f, [100.0, 62.0, 1100.0, 760.0]);
        // 이미 크면 그대로
        let big = [100.0, 62.0, 1100.0, 800.0];
        assert_eq!(fit_min_frame(big, big, visible, 720.0, 760.0).1, big);
        // 화면보다 크게 원하면 작업 영역 높이까지만(그 아래는 거실이 줄어든다)
        let (min, f) = fit_min_frame(win, win, visible, 720.0, 2000.0);
        assert_eq!(min[1], 870.0);
        assert_eq!((f[1], f[3]), (62.0, 870.0));
    }

    /// 다른 화면(배율·크기·자리가 다르다)으로 옮겨도 좌표는 전부 포인트라 그 화면의 작업 영역만 본다
    #[test]
    fn min_size_follows_the_screen_the_window_is_on() {
        use super::{fit_min_frame, refit_on_screen};
        // 맥북(2배, 1512×982) 오른쪽에 외장(1배, 2560×1440)이 붙어 있다. 작업 영역은 메뉴 막대·Dock 을 뺀 것
        let (book, wide) = ([0.0, 70.0, 1512.0, 874.0], [1512.0, -200.0, 2560.0, 1415.0]);
        // 외장에서 높이 1000 을 바랐다 → 그대로 걸린다. 창은 그 화면 안에 있다
        let win = [1700.0, 300.0, 1000.0, 678.0];
        let (min, f) = fit_min_frame(win, [1700.0, 300.0, 1000.0, 650.0], wide, 720.0, 1000.0);
        assert_eq!(min, [720.0, 1028.0]);
        assert_eq!(f, [1700.0, -50.0, 1000.0, 1028.0]);
        // 그 창이 맥북으로 왔다: 크기는 그대로 못 담으니 작업 영역 높이로만 줄이고(너비는 그대로), 최소도 이 화면 기준
        let moved = [200.0, -100.0, 1000.0, 1028.0];
        let fit = refit_on_screen(moved, book);
        assert_eq!(fit, [200.0, 70.0, 1000.0, 874.0]);
        let (min, f) = fit_min_frame(fit, [200.0, 70.0, 1000.0, 846.0], book, 720.0, 1000.0);
        assert_eq!(min, [720.0, 874.0]);
        assert_eq!(f, fit);
    }

    /// 화면을 옮겨도 다 들어가면 크기·자리는 그대로, 새 화면보다 크면 작업 영역에 맞춘다
    #[test]
    fn size_is_kept_across_screens() {
        use super::{refit_on_screen, same_size};
        let wide = [1512.0, -200.0, 2560.0, 1415.0];
        // 화면 밖에 걸쳐 둔 자리도 그대로
        let off = [3900.0, 900.0, 1000.0, 678.0];
        assert_eq!(refit_on_screen(off, wide), off);
        // 새 화면보다 넓고 높으면 작업 영역에 딱 맞춘다
        let small = [0.0, 70.0, 1512.0, 874.0];
        assert_eq!(refit_on_screen([100.0, 0.0, 2000.0, 1200.0], small), small);
        // 높이만 크면 왼쪽은 그대로
        assert_eq!(refit_on_screen([200.0, -100.0, 1000.0, 1028.0], small), [200.0, 70.0, 1000.0, 874.0]);
        assert!(same_size([1000.0, 678.0], [1000.2, 678.0]));
        assert!(!same_size([1000.0, 678.0], [999.0, 678.0]));
    }

    /// 화면별 크기 되살리기를 끈다(접힘의 고침). 부팅 창은 숨긴 채 만들어져 자리를 잡고 보인다 — 먼저 보인 화면에 부팅 크기가 적힐 수 있다
    #[cfg(target_os = "macos")]
    #[test]
    fn appkit_does_not_bring_back_the_boot_size() {
        use objc2_foundation::{ns_string, NSUserDefaults};
        let conf: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let main = conf["app"]["windows"].as_array().unwrap().iter().find(|w| w["label"] == "main").unwrap();
        assert_eq!(main["visible"], false);
        super::keep_size_across_screens();
        let d = NSUserDefaults::standardUserDefaults();
        let key = ns_string!("NSScreenLayoutAdjustOnWindowMove");
        assert!(d.objectForKey(key).is_some() && !d.boolForKey(key));
    }

    /// 페이지가 뜬 뒤와 대비 규칙이 겹쳐도(다시 불러와 다 뜸이 또 와도) 부팅 창은 한 번만 키운다
    #[test]
    fn only_the_first_caller_grows_the_boot_window() {
        let flag = std::sync::atomic::AtomicBool::new(false);
        let won: usize = std::thread::scope(|s| {
            let racers: Vec<_> = (0..8).map(|_| s.spawn(|| super::claim(&flag))).collect();
            racers.into_iter().map(|h| h.join().unwrap() as usize).sum()
        });
        assert_eq!(won, 1);
        assert!(!super::claim(&flag));
    }

    /// 창 키우기는 메인 창 페이지가 다 뜬 때만 잡는다 — 불러오기 시작이나 빠른 질문 창이 뜬 때가 아니다
    #[test]
    fn the_boot_window_grows_after_the_main_page_finishes() {
        use tauri::webview::PageLoadEvent::{Finished, Started};
        assert!(super::grows_on_page("main", Finished));
        assert!(!super::grows_on_page("main", Started));
        assert!(!super::grows_on_page("quick", Finished));
    }
}
