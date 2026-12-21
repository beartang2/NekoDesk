//! 마당 네코 창(neko_screen)·빛 테두리

use super::*;

/// 일정 알림 때 커서가 있는 화면 테두리를 빛낸다.
#[cfg(desktop)]
#[tauri::command(async)]
pub fn glow_alert(app: tauri::AppHandle) -> Result<(), AppError> {
    crate::glow::alert(&app)
}

/// 빛 창이 띄울 자리를 가져간다. 한 번 가져가면 비운다.
#[cfg(desktop)]
#[tauri::command]
pub fn glow_take() -> Option<crate::glow::GlowAt> {
    crate::glow::take()
}

/// 네코 '모니터 화면' 자리 켜고 끄기. 메인 창이 자리·산책·'항상 위에 두기'가 바뀔 때 부른다.
#[cfg(target_os = "macos")]
#[tauri::command(async)]
pub fn neko_screen_show(app: tauri::AppHandle, on: bool, on_top: bool) -> Result<(), AppError> {
    crate::neko_screen::show(&app, on, on_top)
}

/// 화면 창: 커서가 고양이·마당 선물 위다(위에 있는 동안 계속 알린다). `cat` 은 고양이 위일 때.
#[cfg(target_os = "macos")]
#[tauri::command]
pub fn neko_screen_catch(on: bool, cat: Option<bool>) -> Result<(), AppError> {
    crate::neko_screen::set_catch(on, cat.unwrap_or(false))
}

/// 화면 창: 아치에서 보관함 파일(이름)을 끌어내기 시작했다 — 끌기를 열고, 놓았으면 보관함에서 꺼낸다.
#[cfg(target_os = "macos")]
#[tauri::command(async)]
pub fn neko_screen_drag_out(app: tauri::AppHandle, name: String) -> Result<(), AppError> {
    crate::neko_screen::drag_out(&app, name).inspect_err(|e| log::warn!("마당 아치에서 끌어내기 실패: {e}"))
}

/// 선물함 창: 선물(id)을 끌기 시작했다 — 선물 그림(png data URL)을 단 끌기를 열고, 놓은 자리를 메인 창에 알린다.
#[cfg(target_os = "macos")]
#[tauri::command(async)]
pub fn neko_gift_drag(app: tauri::AppHandle, id: String, png: String) -> Result<(), AppError> {
    crate::neko_screen::gift_drag(&app, id, png).inspect_err(|e| log::warn!("선물함에서 선물 끌기 실패: {e}"))
}

/// 마당 선물 창: 그린 선물 칸(창 좌표 x, y, w, h). 커서가 이 안일 때만 그 창이 클릭을 받는다.
#[cfg(target_os = "macos")]
#[tauri::command]
pub fn neko_decor_boxes(window: tauri::Window, boxes: Vec<[f64; 4]>) -> Result<(), AppError> {
    crate::neko_screen::set_boxes(window.label(), boxes)
}

/// 마당 액자 창: 액자를 끄는 동안 앱 창 위로 올리고(on), 놓으면 다시 앱 창 아래로.
#[cfg(target_os = "macos")]
#[tauri::command]
pub fn neko_wall_lift(app: tauri::AppHandle, window: tauri::Window, on: bool) -> Result<(), AppError> {
    crate::neko_screen::wall_lift(&app, window.label(), on)
}

/// 화면 창: 고양이 자리(창 좌표, 크게 움직였을 때만)와 올라탄 창 번호(캣타워 — 그 창만 30Hz 로 따라 읽는다). why: 엔진이 떨어뜨려
/// 창에서 내려왔으면 그 까닭(로그에만).
#[cfg(target_os = "macos")]
#[tauri::command]
pub fn neko_screen_cat(at: Option<[f64; 2]>, perch: Option<u32>, why: Option<String>) -> Result<(), AppError> {
    crate::neko_screen::set_cat(at, perch, why.as_deref())
}

/// 개발 빌드 '개발자' 칸: 캣타워 표시 켜기·끄기(배포 빌드에선 늘 꺼짐).
#[cfg(target_os = "macos")]
#[tauri::command]
pub fn neko_screen_perch_debug(app: tauri::AppHandle, on: bool) -> Result<(), AppError> {
    crate::neko_screen::set_perch_debug(&app, on)
}

/// 화면 창이 처음 뜰 때: 지금 발판·벽(캣타워). 아직 없으면 null.
#[cfg(target_os = "macos")]
#[tauri::command]
pub fn neko_screen_perches() -> Option<crate::neko_perch::Perches> {
    crate::neko_screen::perches_now()
}

/// 화면 창: 잡힌 고양이 목덜미 자리(창 좌표, 놓으면 null). 끌어 건너갈 때 창은 고양이가 다른 모니터에 들어갈 때 옮긴다.
#[cfg(target_os = "macos")]
#[tauri::command]
pub fn neko_screen_held(at: Option<[f64; 2]>, late: u32) -> Result<(), AppError> {
    crate::neko_screen::set_held(at, late)
}

/// 화면 창 고양이 메뉴 '숨기기': 마당을 숨긴다. 이 앱이 맨 앞으로 오면 다시 보인다.
#[cfg(target_os = "macos")]
#[tauri::command(async)]
pub fn neko_screen_hide(app: tauri::AppHandle) -> Result<(), AppError> {
    crate::neko_screen::hide(&app)
}

/// 메인 창: 모니터 목록·고양이가 있는 모니터·선물 창 라벨(마당 선물을 모니터마다 나눈다). 화면 창이 없으면 null.
#[cfg(target_os = "macos")]
#[tauri::command]
pub fn neko_screen_screens() -> Option<crate::neko_screen::Screens> {
    crate::neko_screen::screens()
}

/// 화면 창: 판 크기와 바닥. 아직 모르면 null.
#[cfg(target_os = "macos")]
#[tauri::command]
pub fn neko_screen_layout() -> Option<crate::neko_screen::Layout> {
    crate::neko_screen::layout()
}

/// 화면 창: 고양이가 그쪽 끝을 넘어갔다 — 커서가 있는 모니터로 창을 옮긴다. fly 면(날아 잡혔던 모니터로 돌아가는 중) 커서와 상관없이
/// 그쪽에 맞닿은 모니터로. 안 옮겼으면 false.
#[cfg(target_os = "macos")]
#[tauri::command(async)]
pub fn neko_screen_cross(app: tauri::AppHandle, side: crate::neko_screen::Side, fly: Option<bool>) -> Result<bool, AppError> {
    crate::neko_screen::cross(&app, side, fly.unwrap_or(false))
}

/// 화면 창: 고양이가 주인이 다른 데스크탑으로 간 걸 알아채 찾으러 간다 — 고양이 창을 지금 데스크탑으로(숨긴 채). 반환: "moved"·"here"(그새 돌아옴)·"away"(못 옮김).
#[cfg(target_os = "macos")]
#[tauri::command(async)]
pub fn neko_screen_follow(app: tauri::AppHandle) -> Result<&'static str, AppError> {
    crate::neko_screen::follow_owner(&app)
}

/// 마당 창: 네코 둘레(창 좌표 x·y·w·h) 뒤 화면의 평균 밝기 0~1. 못 읽으면(권한 없음·안 보임) null. 그림은 나가지 않는다.
#[cfg(target_os = "macos")]
#[tauri::command(async)]
pub fn neko_screen_backdrop(app: tauri::AppHandle, at: [f64; 4]) -> Option<f64> {
    crate::neko_screen::backdrop(&app, at)
}

/// 마당 창: 사진을 찍는 순간 한 번 — 네코 둘레(창 좌표 x·y·w·h) 뒤 화면을 8×5 칸 평균 색으로(사진 배경). 못 읽으면(권한 없음·안 보임) null — 그림은 나가지 않는다.
#[cfg(target_os = "macos")]
#[tauri::command(async)]
pub fn neko_screen_backdrop_colors(app: tauri::AppHandle, at: [f64; 4]) -> Option<crate::neko_screen::BackdropColors> {
    crate::neko_screen::backdrop_colors(&app, at)
}

/// 마당 창(고양이 창·선물 창): 첫 화면을 그렸다, 또는 옮긴 모니터에서 다시 그렸다 — 숨겼던(투명도 0) 창을 보인다.
#[cfg(target_os = "macos")]
#[tauri::command(async)]
pub fn neko_screen_reveal(app: tauri::AppHandle, window: tauri::Window) -> Result<(), AppError> {
    crate::neko_screen::reveal(&app, window.label())
}
