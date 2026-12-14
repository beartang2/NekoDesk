//! 애플 캘린더·미리 알림 읽기·쓰기(docs/neko-apple-calendar.md 1~4단계). EventKit 을 맥·폰 같은 코드로 부른다.
//! 미리 알림(4단계)은 같은 배관: 고른 목록만, 추가·완료·되돌리기는 확인 없이, 고치기·지우기는 확인 뒤에만.
//! 쓰기: 추가는 확인 없이, 고치기·지우기는 화면 쪽 확인 창을 거친 뒤에만 불린다(agent-loop). 여기서는 초대받은 일정·읽기 전용
//! 캘린더를 거절하고, 반복 일정은 기본 그 회차만 바꾼다.
//! 고른 캘린더만 읽고, 일정 내용은 로그·동기화 서버로 보내지 않는다. 권한은 화면에서 '연결'을 켤 때만 묻는다
//! (`apple_cal_request`) — 앱을 켤 때·네코가 도구를 부를 때는 묻지 않는다.
// 맥·폰 밖(시험 빌드 등)에선 명령이 없어 쓰는 곳이 없다
#![cfg_attr(not(any(target_os = "macos", target_os = "ios")), allow(dead_code, unused_imports))]

use serde::{Deserialize, Serialize};

/// 네코(모델)에게 가는 메모 길이(사용자 결정 2026-12-05)
pub const NOTES_MAX: usize = 300;
/// 한 번에 돌려주는 일정 수(몇 년치 반복 일정이 쏟아지지 않게)
pub const EVENTS_MAX: usize = 200;

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Calendar {
    pub id: String,
    pub title: String,
    /// `#rrggbb`. 못 읽으면 빈 글
    pub color: String,
    /// 계정(iCloud·구글 …) 이름. 설정에서 묶어 보인다
    pub account: String,
    /// 쓸 수 있는가(공휴일·구독 캘린더는 아니다)
    pub writable: bool,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Event {
    /// EventKit 의 일정 id(반복 일정은 회차끼리 같다)
    pub id: String,
    /// 캘린더 id
    pub cal: String,
    pub title: String,
    /// 시작·끝(ms). 종일이면 그날 0시부터 다음 날 0시 바로 전까지(EventKit 그대로)
    pub start: i64,
    pub end: i64,
    pub all_day: bool,
    /// 앞 `NOTES_MAX` 자
    pub notes: String,
    pub recurring: bool,
    /// 주최자가 내가 아닌 초대받은 일정(고치거나 지우지 않는다 — 2단계)
    pub invited: bool,
    /// 장소. 네코에게는 안 보낸다 — 옮긴 일정을 되돌릴 때 사용자가 고쳤는지 견주는 데만 쓴다(5단계)
    pub location: String,
}

#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Access {
    NotDetermined,
    Restricted,
    Denied,
    Full,
    /// 쓰기 전용(이 앱은 묻지 않는다 — 다른 길로 그렇게 됐으면 못 읽는다)
    WriteOnly,
}

impl Access {
    fn of(status: isize) -> Access {
        match status {
            0 => Access::NotDetermined,
            1 => Access::Restricted,
            3 => Access::Full,
            4 => Access::WriteOnly,
            _ => Access::Denied,
        }
    }
}

/// 새 일정(추가)·바꿀 칸(고치기, 비운 칸은 그대로)
#[derive(Deserialize, Clone, Debug, Default, PartialEq)]
pub struct Fields {
    pub title: Option<String>,
    pub start: Option<i64>,
    pub end: Option<i64>,
    pub all_day: Option<bool>,
    pub notes: Option<String>,
}

/// 반복 일정에서 어디까지: 그 회차만(기본) / 그 회차부터 뒤로 모두. 지난 회차까지 통째로는 두지 않는다
#[derive(Deserialize, Clone, Copy, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum Span {
    #[default]
    This,
    Future,
}

/// 찾은 회차와 그 캘린더에 쓸 수 있는지
pub struct Found {
    pub event: Event,
    pub writable: bool,
}

/// EventKit 이 하는 일. 시험은 가짜로 갈아 끼운다
pub trait Store {
    fn access(&self) -> Access;
    fn calendars(&self) -> Vec<Calendar>;
    /// 그 캘린더들의 [from, to) 일정. EventKit 은 반복 일정을 회차마다 따로 준다
    fn events(&self, from: i64, to: i64, cals: &[String]) -> Vec<Event>;
    /// 일정 id 와 그 회차의 시작(ms)으로 찾는다(반복 일정은 회차끼리 id 가 같다)
    fn find(&self, id: &str, start: i64) -> Option<Found>;
    /// `cal` 이 없으면 시스템의 '새 일정' 캘린더에
    fn add(&self, cal: Option<&str>, f: &Fields) -> Result<Event, String>;
    fn update(&self, id: &str, start: i64, span: Span, f: &Fields) -> Result<Event, String>;
    fn remove(&self, id: &str, start: i64, span: Span) -> Result<(), String>;
}

/// 옮기기(5단계)가 쓸 '네코' 캘린더·목록: 같은 이름의 쓸 수 있는 것이 있으면 그것, 없으면 iCloud(없으면 이 기기)에 만든다
#[cfg(any(target_os = "macos", target_os = "ios"))]
pub fn ensure_calendar(title: &str, reminders: bool) -> Result<String, String> {
    EventKit.ensure(title, reminders)
}

/// '네코' 캘린더·목록을 만들 수 있는 원본(계정) 하나의 모습 — 고르는 규칙(pick_source)만 떼어 시험한다
pub(crate) struct SourceInfo {
    /// EKSourceType(2 = CalDAV)
    pub ty: isize,
    pub title: String,
    /// 그 종류(일정·미리 알림)의 캘린더를 이미 가졌다
    pub has_kind: bool,
}

/// 그 종류의 캘린더를 이미 가진 iCloud(CalDAV) 원본. 이름이 iCloud 인 원본이 여럿일 수 있고 그중 그 종류를 못 담는 것을 고르면
/// 만들기가 "That account does not support reminders." 로 실패했다(0.1.55). 없으면 None — 부르는 쪽이 기본 캘린더의 원본으로
pub(crate) fn pick_source(srcs: &[SourceInfo]) -> Option<usize> {
    srcs.iter().position(|s| s.ty == 2 && s.title == "iCloud" && s.has_kind)
}

const TITLE_MAX: usize = 200;

fn need_full(store: &impl Store) -> Result<(), String> {
    if store.access() == Access::Full { Ok(()) } else { Err("애플 캘린더 권한이 없어. 설정 › 연동 › 애플 캘린더에서 연결해 줘.".into()) }
}

fn check_fields(f: &Fields, adding: bool) -> Result<(), String> {
    if let Some(t) = &f.title {
        if t.trim().is_empty() || t.chars().count() > TITLE_MAX {
            return Err(format!("제목은 1~{TITLE_MAX}자여야 해."));
        }
    } else if adding {
        return Err("제목이 없어.".into());
    }
    if adding && f.start.is_none() {
        return Err("시작이 없어.".into());
    }
    if let (Some(s), Some(e)) = (f.start, f.end) {
        if e < s {
            return Err("끝이 시작보다 앞이야.".into());
        }
    }
    Ok(())
}

/// 일정 넣기. `cal` 은 설정의 '새 일정은' 캘린더(없으면 시스템 기본) — 쓸 수 없는 캘린더면 거절. 메모는 300자까지
pub fn add_event(store: &impl Store, cal: Option<&str>, f: &Fields) -> Result<Event, String> {
    need_full(store)?;
    check_fields(f, true)?;
    if let Some(id) = cal {
        if !store.calendars().iter().any(|c| c.id == id && c.writable) {
            return Err("그 캘린더엔 일정을 넣을 수 없어(읽기 전용이거나 없어졌어).".into());
        }
    }
    let mut f = f.clone();
    f.notes = f.notes.map(|n| n.trim().chars().take(NOTES_MAX).collect());
    store.add(cal, &f)
}

/// 고치기·지우기 앞의 검사: 그 회차가 있고, 내가 주최한 일정이고, 쓸 수 있는 캘린더인가
fn writable_event(store: &impl Store, id: &str, start: i64) -> Result<Event, String> {
    need_full(store)?;
    let found = store.find(id, start).ok_or("그 일정을 못 찾았어 — 지워졌거나 옮겨졌을 수 있어. 일정을 다시 읽어 줘.")?;
    if found.event.invited {
        return Err("초대받은 일정은 고치거나 지울 수 없어. 캘린더 앱에서 답해 줘.".into());
    }
    if !found.writable {
        return Err("읽기 전용 캘린더의 일정이라 고치거나 지울 수 없어.".into());
    }
    Ok(found.event)
}

pub fn update_event(store: &impl Store, id: &str, start: i64, span: Span, f: &Fields) -> Result<Event, String> {
    let ev = writable_event(store, id, start)?;
    check_fields(f, false)?;
    let mut f = f.clone();
    // 한쪽만 바꿔도 시작 ≤ 끝(지금 값과 견준다)
    if f.start.unwrap_or(ev.start) > f.end.unwrap_or(ev.end) {
        return Err("끝이 시작보다 앞이 돼.".into());
    }
    f.notes = f.notes.map(|n| n.trim().chars().take(NOTES_MAX).collect());
    store.update(id, start, if ev.recurring { span } else { Span::This }, &f)
}

pub fn remove_event(store: &impl Store, id: &str, start: i64, span: Span) -> Result<(), String> {
    let ev = writable_event(store, id, start)?;
    store.remove(id, start, if ev.recurring { span } else { Span::This })
}

// ── 미리 알림(4단계) ──────────────────────────────────────────────────────────────────────

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Reminder {
    /// 이 기기의 id(calendarItemIdentifier — 기기마다 다를 수 있다)
    pub id: String,
    /// 기기 사이에 같은 id(calendarItemExternalIdentifier). 모르면 빈 글 — 네코가 붙인 묶음을 이걸로 맞춘다(docs/neko-todo.md §5)
    pub ext: String,
    /// 목록 id
    pub list: String,
    pub title: String,
    pub notes: String,
    /// 마감(ms). 없으면 None
    pub due: Option<i64>,
    /// 마감이 날짜만(시각 없음)
    pub due_all_day: bool,
    pub done: bool,
    pub done_at: Option<i64>,
}

/// 바꿀 칸(비운 칸은 그대로). `clear_due` 면 마감을 지운다
#[derive(Deserialize, Clone, Debug, Default, PartialEq)]
pub struct RemFields {
    pub title: Option<String>,
    pub notes: Option<String>,
    pub due: Option<i64>,
    pub due_all_day: Option<bool>,
    #[serde(default)]
    pub clear_due: bool,
    pub done: Option<bool>,
}

pub trait Reminders {
    fn access(&self) -> Access;
    fn lists(&self) -> Vec<Calendar>;
    /// 그 목록들의 열린 미리 알림과, `done_since` 가 있으면 그 뒤에 끝낸 것
    fn reminders(&self, lists: &[String], done_since: Option<i64>) -> Vec<Reminder>;
    fn find(&self, id: &str) -> Option<(Reminder, bool)>;
    fn add(&self, list: Option<&str>, f: &RemFields) -> Result<Reminder, String>;
    fn update(&self, id: &str, f: &RemFields) -> Result<Reminder, String>;
    fn remove(&self, id: &str) -> Result<(), String>;
}

fn need_rem(store: &impl Reminders) -> Result<(), String> {
    if store.access() == Access::Full { Ok(()) } else { Err("미리 알림 권한이 없어. 설정 › 연동 › 미리 알림에서 연결해 줘.".into()) }
}

fn clip_rem(mut f: RemFields) -> Result<RemFields, String> {
    if let Some(t) = &f.title {
        if t.trim().is_empty() || t.chars().count() > TITLE_MAX {
            return Err(format!("내용은 1~{TITLE_MAX}자여야 해."));
        }
    }
    f.notes = f.notes.map(|n| n.trim().chars().take(NOTES_MAX).collect());
    Ok(f)
}

/// 고른 목록의 미리 알림: 고른 것이 없으면 없음, 메모 300자, 열린 것은 마감 순(없는 것은 뒤), 끝낸 것은 최근 순, 200개까지
pub fn read_reminders(store: &impl Reminders, picked: &[String], done_since: Option<i64>) -> Vec<Reminder> {
    if picked.is_empty() || store.access() != Access::Full {
        return Vec::new();
    }
    let lists: Vec<String> = store.lists().into_iter().map(|c| c.id).filter(|id| picked.contains(id)).collect();
    if lists.is_empty() {
        return Vec::new();
    }
    let mut out = store.reminders(&lists, done_since);
    out.retain(|r| lists.contains(&r.list) && (!r.done || done_since.is_some_and(|s| r.done_at.unwrap_or(0) >= s)));
    for r in &mut out {
        r.notes = r.notes.trim().chars().take(NOTES_MAX).collect();
    }
    out.sort_by_key(|r| (r.done, if r.done { -r.done_at.unwrap_or(0) } else { r.due.unwrap_or(i64::MAX) }));
    out.truncate(EVENTS_MAX);
    out
}

pub fn add_reminder(store: &impl Reminders, list: Option<&str>, f: &RemFields) -> Result<Reminder, String> {
    need_rem(store)?;
    if f.title.as_deref().map_or(true, |t| t.trim().is_empty()) {
        return Err("내용이 없어.".into());
    }
    if let Some(id) = list {
        if !store.lists().iter().any(|c| c.id == id && c.writable) {
            return Err("그 목록엔 넣을 수 없어(읽기 전용이거나 없어졌어).".into());
        }
    }
    store.add(list, &clip_rem(f.clone())?)
}

/// 고치기·완료·되돌리기·지우기 앞: 있고 쓸 수 있는 목록인가
fn writable_reminder(store: &impl Reminders, id: &str) -> Result<Reminder, String> {
    need_rem(store)?;
    let (r, writable) = store.find(id).ok_or("그 미리 알림을 못 찾았어 — 지워졌을 수 있어. 할 일을 다시 읽어 줘.")?;
    if !writable {
        return Err("읽기 전용 목록이라 바꿀 수 없어.".into());
    }
    Ok(r)
}

pub fn update_reminder(store: &impl Reminders, id: &str, f: &RemFields) -> Result<Reminder, String> {
    writable_reminder(store, id)?;
    store.update(id, &clip_rem(f.clone())?)
}

pub fn remove_reminder(store: &impl Reminders, id: &str) -> Result<(), String> {
    writable_reminder(store, id)?;
    store.remove(id)
}

/// 고른 캘린더의 일정. 고른 것이 없으면 빈 목록(전부가 아니다), 이제 없는 캘린더 id 는 건너뛴다. 메모는 앞 300자,
/// 시작 순, 200건까지
pub fn read(store: &impl Store, from: i64, to: i64, picked: &[String]) -> Vec<Event> {
    if picked.is_empty() || from >= to || store.access() != Access::Full {
        return Vec::new();
    }
    let cals: Vec<String> = store.calendars().into_iter().map(|c| c.id).filter(|id| picked.contains(id)).collect();
    if cals.is_empty() {
        return Vec::new();
    }
    let mut out = store.events(from, to, &cals);
    out.retain(|e| cals.contains(&e.cal));
    for e in &mut out {
        e.notes = e.notes.trim().chars().take(NOTES_MAX).collect();
    }
    out.sort_by_key(|e| (e.start, e.end));
    out.truncate(EVENTS_MAX);
    out
}

#[cfg(any(target_os = "macos", target_os = "ios"))]
pub use ek::EventKit;

#[cfg(any(target_os = "macos", target_os = "ios"))]
mod ek {
    use super::{Access, Calendar, Event, Fields, Found, RemFields, Reminder, Reminders, Span, Store};
    use block2::RcBlock;
    use objc2::encode::{Encode, Encoding, RefEncode};
    use objc2::msg_send;
    use objc2::rc::autoreleasepool;
    use objc2::runtime::{AnyClass, AnyObject, Bool};
    use objc2::sel;
    use std::ffi::{c_char, c_void, CStr};
    use std::sync::{mpsc, Mutex, OnceLock};
    use std::time::Duration;

    #[link(name = "EventKit", kind = "framework")]
    extern "C" {}

    /// CGColorRef. objc2 가 보내는 메시지의 반환 꼴을 맞춰 보니 꼴을 적어 둔다
    #[repr(transparent)]
    #[derive(Clone, Copy)]
    struct CgColor(*const c_void);
    unsafe impl Encode for CgColor {
        const ENCODING: Encoding = Encoding::Pointer(&Encoding::Struct("CGColor", &[]));
    }
    unsafe impl RefEncode for CgColor {
        const ENCODING_REF: Encoding = Encoding::Pointer(&Self::ENCODING);
    }

    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        fn CGColorGetNumberOfComponents(c: CgColor) -> usize;
        fn CGColorGetComponents(c: CgColor) -> *const f64;
    }

    /// EKEntityTypeEvent·EKEntityTypeReminder
    const EVENT: usize = 0;
    const REMINDER: usize = 1;

    /// 앱이 끝날 때까지 쓰는 EventKit 저장소 하나(변경 알림도 이걸로 받는다). 부르는 쪽은 `LOCK` 을 잡고 쓴다
    static STORE: OnceLock<usize> = OnceLock::new();
    static LOCK: Mutex<()> = Mutex::new(());

    unsafe fn store() -> Option<*mut AnyObject> {
        let p = *STORE.get_or_init(|| {
            let Some(cls) = AnyClass::get(c"EKEventStore") else { return 0 };
            let s: *mut AnyObject = msg_send![cls, new];
            s as usize
        });
        (p != 0).then_some(p as *mut AnyObject)
    }

    unsafe fn text(obj: *mut AnyObject) -> String {
        if obj.is_null() {
            return String::new();
        }
        let p: *const c_char = msg_send![obj, UTF8String];
        if p.is_null() { String::new() } else { CStr::from_ptr(p).to_string_lossy().into_owned() }
    }

    unsafe fn ms(date: *mut AnyObject) -> i64 {
        if date.is_null() {
            return 0;
        }
        let secs: f64 = msg_send![date, timeIntervalSince1970];
        (secs * 1000.0).round() as i64
    }

    unsafe fn date(ms: i64) -> *mut AnyObject {
        let Some(cls) = AnyClass::get(c"NSDate") else { return std::ptr::null_mut() };
        msg_send![cls, dateWithTimeIntervalSince1970: ms as f64 / 1000.0]
    }

    unsafe fn ns(s: &str) -> *mut AnyObject {
        let Some(cls) = AnyClass::get(c"NSString") else { return std::ptr::null_mut() };
        let c = std::ffi::CString::new(s.replace('\0', "")).unwrap_or_default();
        msg_send![cls, stringWithUTF8String: c.as_ptr()]
    }

    /// EventKit 오류(NSError) 글. 없으면 기본 글
    unsafe fn err_text(err: *mut AnyObject, or: &str) -> String {
        if err.is_null() {
            return or.to_owned();
        }
        let d = text(msg_send![err, localizedDescription]);
        if d.is_empty() { or.to_owned() } else { d }
    }

    unsafe fn each(arr: *mut AnyObject, mut f: impl FnMut(*mut AnyObject)) {
        if arr.is_null() {
            return;
        }
        let n: usize = msg_send![arr, count];
        for i in 0..n {
            let o: *mut AnyObject = msg_send![arr, objectAtIndex: i];
            if !o.is_null() {
                f(o);
            }
        }
    }

    unsafe fn hex(c: CgColor) -> String {
        if c.0.is_null() {
            return String::new();
        }
        let n = CGColorGetNumberOfComponents(c);
        let p = CGColorGetComponents(c);
        if p.is_null() || n < 2 {
            return String::new();
        }
        let v = std::slice::from_raw_parts(p, n);
        let (r, g, b) = if n >= 4 { (v[0], v[1], v[2]) } else { (v[0], v[0], v[0]) }; // 회색은 [흰 정도, 알파]
        let byte = |x: f64| (x.clamp(0.0, 1.0) * 255.0).round() as u8;
        format!("#{:02x}{:02x}{:02x}", byte(r), byte(g), byte(b))
    }

    /// EKEvent → Event
    unsafe fn event_of(e: *mut AnyObject) -> Event {
        let cal: *mut AnyObject = msg_send![e, calendar];
        let all_day: Bool = msg_send![e, isAllDay];
        let recurring: Bool = msg_send![e, hasRecurrenceRules];
        let organizer: *mut AnyObject = msg_send![e, organizer];
        let mine: Bool = if organizer.is_null() { Bool::YES } else { msg_send![organizer, isCurrentUser] };
        Event {
            id: text(msg_send![e, eventIdentifier]),
            cal: if cal.is_null() { String::new() } else { text(msg_send![cal, calendarIdentifier]) },
            title: text(msg_send![e, title]),
            start: ms(msg_send![e, startDate]),
            end: ms(msg_send![e, endDate]),
            all_day: all_day.as_bool(),
            notes: text(msg_send![e, notes]),
            recurring: recurring.as_bool(),
            invited: !mine.as_bool(),
            location: text(msg_send![e, location]),
        }
    }

    /// 그 회차(EKEvent). 반복 일정은 `eventWithIdentifier:` 가 첫 회차를 주니, 그날 앞뒤를 찾아 시작이 같은 것을 고른다
    unsafe fn occurrence(s: *mut AnyObject, id: &str, start: i64) -> *mut AnyObject {
        const DAY: i64 = 86_400_000;
        let pred: *mut AnyObject = msg_send![s, predicateForEventsWithStartDate: date(start - DAY), endDate: date(start + DAY),
            calendars: std::ptr::null_mut::<AnyObject>()];
        if pred.is_null() {
            return std::ptr::null_mut();
        }
        let found: *mut AnyObject = msg_send![s, eventsMatchingPredicate: pred];
        let mut hit: *mut AnyObject = std::ptr::null_mut();
        each(found, |e| {
            if hit.is_null() && text(msg_send![e, eventIdentifier]) == id && (ms(msg_send![e, startDate]) - start).abs() < 1000 {
                hit = e;
            }
        });
        hit
    }

    /// 비운 칸은 두고 바꿀 칸만 적는다
    unsafe fn apply(e: *mut AnyObject, f: &Fields) {
        if let Some(t) = &f.title {
            let _: () = msg_send![e, setTitle: ns(t)];
        }
        if let Some(v) = f.all_day {
            let _: () = msg_send![e, setAllDay: Bool::new(v)];
        }
        if let Some(v) = f.start {
            let _: () = msg_send![e, setStartDate: date(v)];
        }
        if let Some(v) = f.end {
            let _: () = msg_send![e, setEndDate: date(v)];
        }
        if let Some(n) = &f.notes {
            let _: () = msg_send![e, setNotes: if n.is_empty() { std::ptr::null_mut::<AnyObject>() } else { ns(n) }];
        }
    }

    const fn span_code(span: Span) -> isize {
        match span {
            Span::This => 0,   // EKSpanThisEvent
            Span::Future => 1, // EKSpanFutureEvents
        }
    }

    pub struct EventKit;

    unsafe fn list_of(arr: *mut AnyObject) -> Vec<Calendar> {
        let mut out = Vec::new();
        each(arr, |c| {
            let source: *mut AnyObject = msg_send![c, source];
            let writable: Bool = msg_send![c, allowsContentModifications];
            let color: CgColor = msg_send![c, CGColor];
            out.push(Calendar {
                id: text(msg_send![c, calendarIdentifier]),
                title: text(msg_send![c, title]),
                color: hex(color),
                account: if source.is_null() { String::new() } else { text(msg_send![source, title]) },
                writable: writable.as_bool(),
            });
        });
        out
    }

    /// NSDateComponents → ms(이 기기 달력). 시각 칸이 없으면 날짜만
    unsafe fn comps_ms(comps: *mut AnyObject) -> (Option<i64>, bool) {
        if comps.is_null() {
            return (None, false);
        }
        let Some(cal_cls) = AnyClass::get(c"NSCalendar") else { return (None, false) };
        let cal: *mut AnyObject = msg_send![cal_cls, currentCalendar];
        let d: *mut AnyObject = msg_send![cal, dateFromComponents: comps];
        let hour: isize = msg_send![comps, hour];
        if d.is_null() { (None, false) } else { (Some(ms(d)), hour == isize::MAX) } // NSDateComponentUndefined
    }

    /// ms → NSDateComponents(날짜만이면 년·월·일, 아니면 시·분까지)
    unsafe fn ms_comps(v: i64, all_day: bool) -> *mut AnyObject {
        let Some(cal_cls) = AnyClass::get(c"NSCalendar") else { return std::ptr::null_mut() };
        let cal: *mut AnyObject = msg_send![cal_cls, currentCalendar];
        // NSCalendarUnitYear 4 · Month 8 · Day 16 · Hour 32 · Minute 64
        let units: usize = if all_day { 4 | 8 | 16 } else { 4 | 8 | 16 | 32 | 64 };
        msg_send![cal, components: units, fromDate: date(v)]
    }

    unsafe fn reminder_of(r: *mut AnyObject) -> Reminder {
        let cal: *mut AnyObject = msg_send![r, calendar];
        let done: Bool = msg_send![r, isCompleted];
        let (due, due_all_day) = comps_ms(msg_send![r, dueDateComponents]);
        let done_at: *mut AnyObject = msg_send![r, completionDate];
        Reminder {
            id: text(msg_send![r, calendarItemIdentifier]),
            ext: text(msg_send![r, calendarItemExternalIdentifier]),
            list: if cal.is_null() { String::new() } else { text(msg_send![cal, calendarIdentifier]) },
            title: text(msg_send![r, title]),
            notes: text(msg_send![r, notes]),
            due,
            due_all_day,
            done: done.as_bool(),
            done_at: if done_at.is_null() { None } else { Some(ms(done_at)) },
        }
    }

    unsafe fn apply_rem(r: *mut AnyObject, f: &RemFields) {
        if let Some(t) = &f.title {
            let _: () = msg_send![r, setTitle: ns(t)];
        }
        if let Some(n) = &f.notes {
            let _: () = msg_send![r, setNotes: if n.is_empty() { std::ptr::null_mut::<AnyObject>() } else { ns(n) }];
        }
        if f.clear_due {
            let _: () = msg_send![r, setDueDateComponents: std::ptr::null_mut::<AnyObject>()];
        } else if let Some(v) = f.due {
            let _: () = msg_send![r, setDueDateComponents: ms_comps(v, f.due_all_day.unwrap_or(false))];
        }
        if let Some(d) = f.done {
            let _: () = msg_send![r, setCompleted: Bool::new(d)];
        }
    }

    /// fetchRemindersMatchingPredicate 는 결과를 블록으로 준다 — 받을 때까지 기다린다
    unsafe fn fetch(s: *mut AnyObject, pred: *mut AnyObject) -> Vec<Reminder> {
        if pred.is_null() {
            return Vec::new();
        }
        let (tx, rx) = mpsc::channel::<Vec<Reminder>>();
        let block = RcBlock::new(move |arr: *mut AnyObject| {
            let mut out = Vec::new();
            each(arr, |r| out.push(reminder_of(r)));
            let _ = tx.send(out);
        });
        let _: *mut AnyObject = msg_send![s, fetchRemindersMatchingPredicate: pred, completion: &*block];
        rx.recv_timeout(Duration::from_secs(20)).unwrap_or_default()
    }

    unsafe fn rem_lists(s: *mut AnyObject, ids: &[String]) -> *mut AnyObject {
        let Some(list_cls) = AnyClass::get(c"NSMutableArray") else { return std::ptr::null_mut() };
        let picked: *mut AnyObject = msg_send![list_cls, array];
        let all: *mut AnyObject = msg_send![s, calendarsForEntityType: REMINDER];
        each(all, |c| {
            if ids.contains(&text(msg_send![c, calendarIdentifier])) {
                let _: () = msg_send![picked, addObject: c];
            }
        });
        picked
    }

    impl EventKit {
        /// 그 이름의 쓸 수 있는 캘린더(reminders 면 목록) id. 없으면 iCloud 원본(없으면 기본 캘린더의 원본)에 만든다
        pub fn ensure(&self, title: &str, reminders: bool) -> Result<String, String> {
            let kind = if reminders { REMINDER } else { EVENT };
            let _g = LOCK.lock();
            autoreleasepool(|_| unsafe {
                let s = store().ok_or("EventKit 을 못 열었어.")?;
                let mut found = String::new();
                each(msg_send![s, calendarsForEntityType: kind], |c| {
                    let writable: Bool = msg_send![c, allowsContentModifications];
                    if found.is_empty() && writable.as_bool() && text(msg_send![c, title]) == title {
                        found = text(msg_send![c, calendarIdentifier]);
                    }
                });
                if !found.is_empty() {
                    return Ok(found);
                }
                // 원본: 그 종류의 캘린더를 이미 가진 iCloud(CalDAV) → 기본 캘린더(새 일정·새 미리 알림)의 원본(super::pick_source)
                let mut ptrs: Vec<*mut AnyObject> = Vec::new();
                let mut info: Vec<super::SourceInfo> = Vec::new();
                each(msg_send![s, sources], |src| {
                    let cals: *mut AnyObject = msg_send![src, calendarsForEntityType: kind];
                    let n: usize = if cals.is_null() { 0 } else { msg_send![cals, count] };
                    info.push(super::SourceInfo { ty: msg_send![src, sourceType], title: text(msg_send![src, title]), has_kind: n > 0 });
                    ptrs.push(src);
                });
                let mut source = super::pick_source(&info).map_or(std::ptr::null_mut(), |i| ptrs[i]);
                if source.is_null() {
                    let def: *mut AnyObject = if reminders { msg_send![s, defaultCalendarForNewReminders] } else { msg_send![s, defaultCalendarForNewEvents] };
                    if !def.is_null() {
                        source = msg_send![def, source];
                    }
                }
                if source.is_null() {
                    return Err("캘린더를 만들 곳(계정)이 없어.".into());
                }
                let cal: *mut AnyObject = msg_send![AnyClass::get(c"EKCalendar").ok_or("EventKit 이 없어.")?, calendarForEntityType: kind, eventStore: s];
                let _: () = msg_send![cal, setTitle: ns(title)];
                let _: () = msg_send![cal, setSource: source];
                let mut err: *mut AnyObject = std::ptr::null_mut();
                let ok: Bool = msg_send![s, saveCalendar: cal, commit: Bool::YES, error: &mut err];
                if ok.as_bool() { Ok(text(msg_send![cal, calendarIdentifier])) } else { Err(err_text(err, "캘린더를 만들지 못했어.")) }
            })
        }

        /// 미리 알림 전체 접근을 묻는다(일정과 따로)
        pub fn request_reminders(&self) -> Access {
            let (tx, rx) = mpsc::channel::<()>();
            {
                let _g = LOCK.lock();
                unsafe {
                    let Some(s) = store() else { return Access::Denied };
                    let block = RcBlock::new(move |_granted: Bool, _err: *mut AnyObject| {
                        let _ = tx.send(());
                    });
                    let full: Bool = msg_send![s, respondsToSelector: sel!(requestFullAccessToRemindersWithCompletion:)];
                    if full.as_bool() {
                        let _: () = msg_send![s, requestFullAccessToRemindersWithCompletion: &*block];
                    } else {
                        let _: () = msg_send![s, requestAccessToEntityType: REMINDER, completion: &*block];
                    }
                }
            }
            let _ = rx.recv_timeout(Duration::from_secs(600));
            Reminders::access(self)
        }
    }

    impl Reminders for EventKit {
        fn access(&self) -> Access {
            let Some(cls) = AnyClass::get(c"EKEventStore") else { return Access::Denied };
            let status: isize = unsafe { msg_send![cls, authorizationStatusForEntityType: REMINDER] };
            Access::of(status)
        }

        fn lists(&self) -> Vec<Calendar> {
            let _g = LOCK.lock();
            autoreleasepool(|_| unsafe {
                let Some(s) = store() else { return Vec::new() };
                list_of(msg_send![s, calendarsForEntityType: REMINDER])
            })
        }

        fn reminders(&self, lists: &[String], done_since: Option<i64>) -> Vec<Reminder> {
            let _g = LOCK.lock();
            autoreleasepool(|_| unsafe {
                let Some(s) = store() else { return Vec::new() };
                let cals = rem_lists(s, lists);
                let n: usize = if cals.is_null() { 0 } else { msg_send![cals, count] };
                if n == 0 {
                    return Vec::new();
                }
                let none = std::ptr::null_mut::<AnyObject>();
                let mut out = fetch(s, msg_send![s, predicateForIncompleteRemindersWithDueDateStarting: none, ending: none, calendars: cals]);
                if let Some(since) = done_since {
                    out.extend(fetch(s, msg_send![s, predicateForCompletedRemindersWithCompletionDateStarting: date(since), ending: none, calendars: cals]));
                }
                out
            })
        }

        fn find(&self, id: &str) -> Option<(Reminder, bool)> {
            let _g = LOCK.lock();
            autoreleasepool(|_| unsafe {
                let s = store()?;
                let r: *mut AnyObject = msg_send![s, calendarItemWithIdentifier: ns(id)];
                if r.is_null() {
                    return None;
                }
                let cal: *mut AnyObject = msg_send![r, calendar];
                let writable: Bool = if cal.is_null() { Bool::NO } else { msg_send![cal, allowsContentModifications] };
                Some((reminder_of(r), writable.as_bool()))
            })
        }

        fn add(&self, list: Option<&str>, f: &RemFields) -> Result<Reminder, String> {
            let _g = LOCK.lock();
            autoreleasepool(|_| unsafe {
                let s = store().ok_or("EventKit 을 못 열었어.")?;
                let target: *mut AnyObject = match list {
                    Some(id) => msg_send![s, calendarWithIdentifier: ns(id)],
                    None => msg_send![s, defaultCalendarForNewReminders],
                };
                if target.is_null() {
                    return Err("미리 알림을 넣을 목록이 없어.".into());
                }
                let r: *mut AnyObject = msg_send![AnyClass::get(c"EKReminder").ok_or("EventKit 이 없어.")?, reminderWithEventStore: s];
                let _: () = msg_send![r, setCalendar: target];
                apply_rem(r, f);
                let mut err: *mut AnyObject = std::ptr::null_mut();
                let ok: Bool = msg_send![s, saveReminder: r, commit: Bool::YES, error: &mut err];
                if ok.as_bool() { Ok(reminder_of(r)) } else { Err(err_text(err, "미리 알림을 넣지 못했어.")) }
            })
        }

        fn update(&self, id: &str, f: &RemFields) -> Result<Reminder, String> {
            let _g = LOCK.lock();
            autoreleasepool(|_| unsafe {
                let s = store().ok_or("EventKit 을 못 열었어.")?;
                let r: *mut AnyObject = msg_send![s, calendarItemWithIdentifier: ns(id)];
                if r.is_null() {
                    return Err("그 미리 알림을 못 찾았어.".into());
                }
                apply_rem(r, f);
                let mut err: *mut AnyObject = std::ptr::null_mut();
                let ok: Bool = msg_send![s, saveReminder: r, commit: Bool::YES, error: &mut err];
                if ok.as_bool() { Ok(reminder_of(r)) } else { Err(err_text(err, "미리 알림을 고치지 못했어.")) }
            })
        }

        fn remove(&self, id: &str) -> Result<(), String> {
            let _g = LOCK.lock();
            autoreleasepool(|_| unsafe {
                let s = store().ok_or("EventKit 을 못 열었어.")?;
                let r: *mut AnyObject = msg_send![s, calendarItemWithIdentifier: ns(id)];
                if r.is_null() {
                    return Err("그 미리 알림을 못 찾았어.".into());
                }
                let mut err: *mut AnyObject = std::ptr::null_mut();
                let ok: Bool = msg_send![s, removeReminder: r, commit: Bool::YES, error: &mut err];
                if ok.as_bool() { Ok(()) } else { Err(err_text(err, "미리 알림을 지우지 못했어.")) }
            })
        }
    }

    impl EventKit {
        /// 전체 접근을 묻는다(시스템 창이 뜬다 — 이미 정해졌으면 바로 돌아온다). 사용자가 답할 때까지 기다린다
        pub fn request(&self) -> Access {
            let (tx, rx) = mpsc::channel::<()>();
            let asked = {
                let _g = LOCK.lock();
                unsafe {
                    let Some(s) = store() else { return Access::Denied };
                    let block = RcBlock::new(move |_granted: Bool, _err: *mut AnyObject| {
                        let _ = tx.send(());
                    });
                    // macOS 14·iOS 17 부터 전체 접근을 따로 묻는다. 그 아래는 옛 함수(같은 뜻)
                    let full: Bool = msg_send![s, respondsToSelector: sel!(requestFullAccessToEventsWithCompletion:)];
                    if full.as_bool() {
                        let _: () = msg_send![s, requestFullAccessToEventsWithCompletion: &*block];
                    } else {
                        let _: () = msg_send![s, requestAccessToEntityType: EVENT, completion: &*block];
                    }
                    true
                }
            };
            if asked {
                let _ = rx.recv_timeout(Duration::from_secs(600));
            }
            Store::access(self)
        }

        /// 캘린더 내용이 바뀌면(캘린더 앱·다른 기기가 iCloud 로) `on_change` 를 부른다. 한 번만 건다
        pub fn watch(&self, on_change: impl Fn() + Send + Sync + 'static) {
            static WATCHING: OnceLock<()> = OnceLock::new();
            if WATCHING.set(()).is_err() {
                return;
            }
            unsafe {
                let (Some(s), Some(center_cls), Some(str_cls)) = (store(), AnyClass::get(c"NSNotificationCenter"), AnyClass::get(c"NSString")) else { return };
                let center: *mut AnyObject = msg_send![center_cls, defaultCenter];
                let name: *mut AnyObject = msg_send![str_cls, stringWithUTF8String: c"EKEventStoreChangedNotification".as_ptr()];
                if center.is_null() || name.is_null() {
                    return;
                }
                let block = RcBlock::new(move |_note: *mut AnyObject| on_change());
                // 알림 센터가 블록을 복사해 들고 있다(앱이 끝날 때까지 지우지 않는다)
                let _: *mut AnyObject = msg_send![center, addObserverForName: name, object: s,
                    queue: std::ptr::null_mut::<AnyObject>(), usingBlock: &*block];
            }
        }
    }

    impl Store for EventKit {
        fn access(&self) -> Access {
            let Some(cls) = AnyClass::get(c"EKEventStore") else { return Access::Denied };
            let status: isize = unsafe { msg_send![cls, authorizationStatusForEntityType: EVENT] };
            Access::of(status)
        }

        fn calendars(&self) -> Vec<Calendar> {
            let _g = LOCK.lock();
            autoreleasepool(|_| unsafe {
                let Some(s) = store() else { return Vec::new() };
                list_of(msg_send![s, calendarsForEntityType: EVENT])
            })
        }

        fn events(&self, from: i64, to: i64, cals: &[String]) -> Vec<Event> {
            let _g = LOCK.lock();
            autoreleasepool(|_| unsafe {
                let mut out = Vec::new();
                let (Some(s), Some(list_cls)) = (store(), AnyClass::get(c"NSMutableArray")) else { return out };
                let picked: *mut AnyObject = msg_send![list_cls, array];
                let all: *mut AnyObject = msg_send![s, calendarsForEntityType: EVENT];
                each(all, |c| {
                    if cals.contains(&text(msg_send![c, calendarIdentifier])) {
                        let _: () = msg_send![picked, addObject: c];
                    }
                });
                let n: usize = msg_send![picked, count];
                if n == 0 {
                    return out;
                }
                let pred: *mut AnyObject = msg_send![s, predicateForEventsWithStartDate: date(from), endDate: date(to), calendars: picked];
                if pred.is_null() {
                    return out;
                }
                let found: *mut AnyObject = msg_send![s, eventsMatchingPredicate: pred];
                each(found, |e| out.push(event_of(e)));
                out
            })
        }

        fn find(&self, id: &str, start: i64) -> Option<Found> {
            let _g = LOCK.lock();
            autoreleasepool(|_| unsafe {
                let e = occurrence(store()?, id, start);
                if e.is_null() {
                    return None;
                }
                let cal: *mut AnyObject = msg_send![e, calendar];
                let writable: Bool = if cal.is_null() { Bool::NO } else { msg_send![cal, allowsContentModifications] };
                Some(Found { event: event_of(e), writable: writable.as_bool() })
            })
        }

        fn add(&self, cal: Option<&str>, f: &Fields) -> Result<Event, String> {
            let _g = LOCK.lock();
            autoreleasepool(|_| unsafe {
                let s = store().ok_or("EventKit 을 못 열었어.")?;
                let target: *mut AnyObject = match cal {
                    Some(id) => msg_send![s, calendarWithIdentifier: ns(id)],
                    None => msg_send![s, defaultCalendarForNewEvents],
                };
                if target.is_null() {
                    return Err("일정을 넣을 캘린더가 없어.".into());
                }
                let e: *mut AnyObject = msg_send![AnyClass::get(c"EKEvent").ok_or("EventKit 이 없어.")?, eventWithEventStore: s];
                let _: () = msg_send![e, setCalendar: target];
                let mut f = f.clone();
                // 끝이 없으면 시각 일정은 1시간, 종일은 그날
                if f.end.is_none() {
                    f.end = f.start.map(|v| v + if f.all_day == Some(true) { 0 } else { 3_600_000 });
                }
                apply(e, &f);
                let mut err: *mut AnyObject = std::ptr::null_mut();
                let ok: Bool = msg_send![s, saveEvent: e, span: 0isize, commit: Bool::YES, error: &mut err];
                if ok.as_bool() { Ok(event_of(e)) } else { Err(err_text(err, "일정을 넣지 못했어.")) }
            })
        }

        fn update(&self, id: &str, start: i64, span: Span, f: &Fields) -> Result<Event, String> {
            let _g = LOCK.lock();
            autoreleasepool(|_| unsafe {
                let s = store().ok_or("EventKit 을 못 열었어.")?;
                let e = occurrence(s, id, start);
                if e.is_null() {
                    return Err("그 일정을 못 찾았어.".into());
                }
                apply(e, f);
                let mut err: *mut AnyObject = std::ptr::null_mut();
                let ok: Bool = msg_send![s, saveEvent: e, span: span_code(span), commit: Bool::YES, error: &mut err];
                if ok.as_bool() { Ok(event_of(e)) } else { Err(err_text(err, "일정을 고치지 못했어.")) }
            })
        }

        fn remove(&self, id: &str, start: i64, span: Span) -> Result<(), String> {
            let _g = LOCK.lock();
            autoreleasepool(|_| unsafe {
                let s = store().ok_or("EventKit 을 못 열었어.")?;
                let e = occurrence(s, id, start);
                if e.is_null() {
                    return Err("그 일정을 못 찾았어.".into());
                }
                let mut err: *mut AnyObject = std::ptr::null_mut();
                let ok: Bool = msg_send![s, removeEvent: e, span: span_code(span), commit: Bool::YES, error: &mut err];
                if ok.as_bool() { Ok(()) } else { Err(err_text(err, "일정을 지우지 못했어.")) }
            })
        }
    }
}

// ── 명령(맥·폰 — 폰은 Info.ios.plist 의 캘린더 문구와 함께, 3단계) ─────────────────────────────────────────────

#[cfg(any(target_os = "macos", target_os = "ios"))]
#[tauri::command(async)]
pub fn apple_cal_status(reminders: Option<bool>) -> Access {
    if reminders == Some(true) { Reminders::access(&EventKit) } else { Store::access(&EventKit) }
}

/// 사용자가 설정에서 '연결'을 켰을 때만 부른다. 시스템 창에 답할 때까지 기다린다
#[cfg(any(target_os = "macos", target_os = "ios"))]
#[tauri::command(async)]
pub fn apple_cal_request(app: tauri::AppHandle, reminders: Option<bool>) -> Access {
    let got = if reminders == Some(true) { EventKit.request_reminders() } else { EventKit.request() };
    if got == Access::Full {
        watch(app);
    }
    got
}

#[cfg(any(target_os = "macos", target_os = "ios"))]
#[tauri::command(async)]
pub fn apple_cal_calendars(app: tauri::AppHandle, reminders: Option<bool>) -> Vec<Calendar> {
    if reminders == Some(true) {
        if Reminders::access(&EventKit) != Access::Full {
            return Vec::new();
        }
        watch(app);
        return EventKit.lists();
    }
    if Store::access(&EventKit) != Access::Full {
        return Vec::new();
    }
    watch(app);
    EventKit.calendars()
}

/// 고른 캘린더(`ids`)의 [from, to) 일정(ms). 권한이 없거나 고른 것이 없으면 빈 목록
#[cfg(any(target_os = "macos", target_os = "ios"))]
#[tauri::command(async)]
pub fn apple_cal_events(app: tauri::AppHandle, from: i64, to: i64, ids: Vec<String>) -> Vec<Event> {
    let got = read(&EventKit, from, to, &ids);
    if Store::access(&EventKit) == Access::Full {
        watch(app);
    }
    got
}

/// 옮기기(5단계 — 버튼은 맥에만): '네코' 캘린더(reminders 면 목록) id — 없으면 만든다
#[cfg(any(target_os = "macos", target_os = "ios"))]
#[tauri::command(async)]
pub fn apple_cal_ensure(title: String, reminders: Option<bool>) -> Result<String, crate::error::AppError> {
    ensure_calendar(&title, reminders == Some(true)).map_err(crate::error::AppError::msg)
}

/// 옮긴 줄 적기(kind: event·todo, to: 애플 쪽 id). 이미 옮긴 줄이면 false
#[tauri::command(async)]
pub fn apple_move_mark(db: tauri::State<'_, crate::DbState>, kind: String, id: i64, to: String) -> Result<bool, crate::error::AppError> {
    let kind = crate::db::moved::Kind::parse(&kind).ok_or("kind 는 event·todo")?;
    let at = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0);
    crate::db::moved::mark(&*db.0.lock()?, kind, id, &to, at)
}

/// 되돌리기: 옮긴 표시를 지운다
#[tauri::command(async)]
pub fn apple_move_unmark(db: tauri::State<'_, crate::DbState>, kind: String, id: i64) -> Result<bool, crate::error::AppError> {
    let kind = crate::db::moved::Kind::parse(&kind).ok_or("kind 는 event·todo")?;
    crate::db::moved::unmark(&*db.0.lock()?, kind, id)
}

/// 옮긴 줄(되돌릴 수 있는 30일 안). 30일이 지난 줄은 여기서 지운다
#[tauri::command(async)]
pub fn apple_moved(db: tauri::State<'_, crate::DbState>, kind: String) -> Result<Vec<crate::db::moved::Moved>, crate::error::AppError> {
    let kind = crate::db::moved::Kind::parse(&kind).ok_or("kind 는 event·todo")?;
    let conn = db.0.lock()?;
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0);
    crate::db::moved::prune(&conn, now - 30 * 86_400_000)?;
    crate::db::moved::list(&conn, kind)
}

/// 고른 목록(`ids`)의 열린 미리 알림과, `done_since`(ms)가 있으면 그 뒤에 끝낸 것
#[cfg(any(target_os = "macos", target_os = "ios"))]
#[tauri::command(async)]
pub fn apple_rem_list(app: tauri::AppHandle, ids: Vec<String>, done_since: Option<i64>) -> Vec<Reminder> {
    let got = read_reminders(&EventKit, &ids, done_since);
    if Reminders::access(&EventKit) == Access::Full {
        watch(app);
    }
    got
}

/// 미리 알림 넣기(네코의 todo.add — 확인 없이). `list` 는 설정의 '새 할 일은' 목록(없으면 시스템 기본)
#[cfg(any(target_os = "macos", target_os = "ios"))]
#[tauri::command(async)]
pub fn apple_rem_add(list: Option<String>, fields: RemFields) -> Result<Reminder, crate::error::AppError> {
    add_reminder(&EventKit, list.as_deref().filter(|c| !c.is_empty()), &fields).map_err(crate::error::AppError::msg)
}

/// 완료·되돌리기(확인 없이)와 고치기(확인 뒤에만 — 화면 쪽 게이트). 읽기 전용 목록은 거절
#[cfg(any(target_os = "macos", target_os = "ios"))]
#[tauri::command(async)]
pub fn apple_rem_update(id: String, fields: RemFields) -> Result<Reminder, crate::error::AppError> {
    update_reminder(&EventKit, &id, &fields).map_err(crate::error::AppError::msg)
}

/// 지우기(확인 뒤에만)
#[cfg(any(target_os = "macos", target_os = "ios"))]
#[tauri::command(async)]
pub fn apple_rem_remove(id: String) -> Result<(), crate::error::AppError> {
    remove_reminder(&EventKit, &id).map_err(crate::error::AppError::msg)
}

/// 일정 넣기(네코의 schedule.add — 확인 없이). `cal` 은 설정의 '새 일정은' 캘린더(없으면 시스템 기본)
#[cfg(any(target_os = "macos", target_os = "ios"))]
#[tauri::command(async)]
pub fn apple_cal_add(cal: Option<String>, fields: Fields) -> Result<Event, crate::error::AppError> {
    add_event(&EventKit, cal.as_deref().filter(|c| !c.is_empty()), &fields).map_err(crate::error::AppError::msg)
}

/// 고치기(확인 창을 거친 뒤에만 — 화면 쪽 agent-loop 게이트). 초대받은 일정·읽기 전용은 거절
#[cfg(any(target_os = "macos", target_os = "ios"))]
#[tauri::command(async)]
pub fn apple_cal_update(id: String, start: i64, span: Option<Span>, fields: Fields) -> Result<Event, crate::error::AppError> {
    update_event(&EventKit, &id, start, span.unwrap_or_default(), &fields).map_err(crate::error::AppError::msg)
}

/// 지우기(확인 창을 거친 뒤에만). 캘린더 앱에서도 사라진다
#[cfg(any(target_os = "macos", target_os = "ios"))]
#[tauri::command(async)]
pub fn apple_cal_remove(id: String, start: i64, span: Option<Span>) -> Result<(), crate::error::AppError> {
    remove_event(&EventKit, &id, start, span.unwrap_or_default()).map_err(crate::error::AppError::msg)
}

/// 캘린더가 바뀌면 화면에 `apple-cal-changed`(내용 없이) — 일정 카드가 다시 읽는다
#[cfg(any(target_os = "macos", target_os = "ios"))]
fn watch(app: tauri::AppHandle) {
    use tauri::Emitter;
    EventKit.watch(move || {
        let _ = app.emit("apple-cal-changed", ());
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn neko_list_goes_to_the_icloud_source_that_holds_that_kind() {
        let src = |ty, title: &str, has_kind| SourceInfo { ty, title: title.into(), has_kind };
        // 이름이 iCloud 인 원본이 둘 — 앞의 것은 그 종류(미리 알림)를 못 담는다
        let list = [src(0, "이 Mac", true), src(2, "iCloud", false), src(2, "iCloud", true)];
        assert_eq!(pick_source(&list), Some(2));
        // iCloud 이름이어도 CalDAV 가 아니면, 그 종류를 가진 iCloud 가 없으면 None(기본 캘린더의 원본으로)
        assert_eq!(pick_source(&[src(0, "iCloud", true), src(2, "Google", true)]), None);
        assert_eq!(pick_source(&[src(2, "iCloud", false)]), None);
    }

    struct Fake {
        access: Access,
        cals: Vec<Calendar>,
        events: Vec<Event>,
        /// 바뀐 것(무엇을 어떻게 불렀나)
        log: std::cell::RefCell<Vec<String>>,
    }

    impl Store for Fake {
        fn access(&self) -> Access {
            self.access
        }
        fn calendars(&self) -> Vec<Calendar> {
            self.cals.clone()
        }
        fn events(&self, from: i64, to: i64, cals: &[String]) -> Vec<Event> {
            self.events.iter().filter(|e| cals.contains(&e.cal) && e.start < to && e.end > from).cloned().collect()
        }
        fn find(&self, id: &str, start: i64) -> Option<Found> {
            let e = self.events.iter().find(|e| e.id == id && e.start == start)?.clone();
            let writable = self.cals.iter().any(|c| c.id == e.cal && c.writable);
            Some(Found { event: e, writable })
        }
        fn add(&self, cal: Option<&str>, f: &Fields) -> Result<Event, String> {
            self.log.borrow_mut().push(format!("add {} {:?}", cal.unwrap_or("기본"), f.notes.as_deref().map(|n| n.chars().count())));
            Ok(ev(cal.unwrap_or("기본"), f.title.as_deref().unwrap_or(""), f.start.unwrap_or(0), ""))
        }
        fn update(&self, id: &str, _start: i64, span: Span, _f: &Fields) -> Result<Event, String> {
            self.log.borrow_mut().push(format!("update {id} {span:?}"));
            Ok(self.events[0].clone())
        }
        fn remove(&self, id: &str, _start: i64, span: Span) -> Result<(), String> {
            self.log.borrow_mut().push(format!("remove {id} {span:?}"));
            Ok(())
        }
    }

    fn cal(id: &str) -> Calendar {
        Calendar { id: id.into(), title: id.into(), color: "#ff0000".into(), account: "iCloud".into(), writable: true }
    }

    fn ev(cal: &str, title: &str, start: i64, notes: &str) -> Event {
        Event { id: format!("{cal}-{title}"), cal: cal.into(), title: title.into(), start, end: start + 3_600_000, all_day: false, notes: notes.into(), recurring: false, invited: false, location: String::new() }
    }

    fn fake() -> Fake {
        Fake {
            access: Access::Full,
            cals: vec![cal("home"), cal("work")],
            events: vec![ev("work", "b", 2_000, ""), ev("home", "a", 1_000, &"메".repeat(400)), ev("other", "x", 1_500, "")],
            log: Default::default(),
        }
    }

    fn with(events: Vec<Event>) -> Fake {
        Fake { cals: vec![cal("home"), Calendar { writable: false, ..cal("holidays") }], events, ..fake() }
    }

    #[test]
    fn adds_only_to_writable_calendars_with_notes_clipped() {
        let f = fake();
        let new = Fields { title: Some("치과".into()), start: Some(1_000), notes: Some("메".repeat(400)), ..Default::default() };
        assert!(add_event(&f, Some("home"), &new).is_ok());
        assert!(add_event(&f, None, &new).is_ok()); // 시스템 기본
        assert_eq!(*f.log.borrow(), ["add home Some(300)", "add 기본 Some(300)"]);
        let ro = with(vec![]);
        assert!(add_event(&ro, Some("holidays"), &new).unwrap_err().contains("읽기 전용"));
        assert!(add_event(&ro, Some("gone"), &new).is_err());
        assert!(add_event(&f, None, &Fields { title: Some(" ".into()), ..new.clone() }).is_err());
        assert!(add_event(&f, None, &Fields { title: None, ..new.clone() }).is_err());
        assert!(add_event(&f, None, &Fields { start: Some(10), end: Some(5), ..new.clone() }).is_err());
        assert!(add_event(&Fake { access: Access::Denied, ..fake() }, None, &new).unwrap_err().contains("권한"));
    }

    #[test]
    fn edits_and_removes_refuse_invited_read_only_and_unknown() {
        let invited = Event { invited: true, ..ev("home", "초대", 1_000, "") };
        let holiday = ev("holidays", "공휴일", 2_000, "");
        let mine = Event { recurring: true, ..ev("home", "반복", 3_000, "") };
        let once = ev("home", "한 번", 4_000, "");
        let f = with(vec![invited.clone(), holiday.clone(), mine.clone(), once.clone()]);
        let t = Fields { title: Some("새 이름".into()), ..Default::default() };
        assert!(update_event(&f, &invited.id, 1_000, Span::This, &t).unwrap_err().contains("초대"));
        assert!(remove_event(&f, &holiday.id, 2_000, Span::This).unwrap_err().contains("읽기 전용"));
        assert!(remove_event(&f, "없는 id", 9, Span::This).unwrap_err().contains("못 찾았"));
        assert!(remove_event(&f, &mine.id, 2_999, Span::This).is_err()); // 회차 시작이 다르면 다른 회차
        // 반복 일정은 고른 대로(기본 그 회차), 반복 아닌 일정에 '이후 모두'를 줘도 그 회차만
        update_event(&f, &mine.id, 3_000, Span::Future, &t).unwrap();
        remove_event(&f, &mine.id, 3_000, Span::This).unwrap();
        remove_event(&f, &once.id, 4_000, Span::Future).unwrap();
        assert_eq!(*f.log.borrow(), [format!("update {} Future", mine.id), format!("remove {} This", mine.id), format!("remove {} This", once.id)]);
        // 한쪽만 바꿔 끝이 시작보다 앞이 되면 거절
        assert!(update_event(&f, &once.id, 4_000, Span::This, &Fields { start: Some(4_000 + 7_200_000), ..Default::default() }).is_err());
        assert_eq!(serde_json::from_str::<Span>("\"future\"").unwrap(), Span::Future);
    }

    #[test]
    fn reads_only_picked_calendars_with_notes_clipped() {
        let got = read(&fake(), 0, 10_000_000, &["home".into()]);
        assert_eq!(got.iter().map(|e| e.title.as_str()).collect::<Vec<_>>(), ["a"]);
        assert_eq!(got[0].notes.chars().count(), NOTES_MAX);
        // 둘 다 고르면 시작 순, 이제 없는 캘린더 id 는 건너뛴다
        let both = read(&fake(), 0, 10_000_000, &["work".into(), "home".into(), "gone".into()]);
        assert_eq!(both.iter().map(|e| e.title.as_str()).collect::<Vec<_>>(), ["a", "b"]);
    }

    #[test]
    fn nothing_without_full_access_or_picks() {
        assert!(read(&fake(), 0, 10_000_000, &[]).is_empty()); // 안 고르면 전부가 아니라 없음
        for access in [Access::NotDetermined, Access::Denied, Access::Restricted, Access::WriteOnly] {
            assert!(read(&Fake { access, ..fake() }, 0, 10_000_000, &["home".into()]).is_empty());
        }
        assert!(read(&fake(), 5, 5, &["home".into()]).is_empty());
    }

    #[test]
    fn caps_the_count() {
        let many = Fake { events: (0..(EVENTS_MAX as i64 + 50)).map(|i| ev("home", &format!("{i}"), i * 10, "")).collect(), ..fake() };
        let got = read(&many, 0, i64::MAX / 2, &["home".into()]);
        assert_eq!(got.len(), EVENTS_MAX);
        assert_eq!(got[0].title, "0");
    }

    struct FakeRem {
        access: Access,
        lists: Vec<Calendar>,
        items: Vec<Reminder>,
        log: std::cell::RefCell<Vec<String>>,
    }

    impl Reminders for FakeRem {
        fn access(&self) -> Access {
            self.access
        }
        fn lists(&self) -> Vec<Calendar> {
            self.lists.clone()
        }
        fn reminders(&self, lists: &[String], done_since: Option<i64>) -> Vec<Reminder> {
            self.items.iter().filter(|r| lists.contains(&r.list) && (!r.done || done_since.is_some())).cloned().collect()
        }
        fn find(&self, id: &str) -> Option<(Reminder, bool)> {
            let r = self.items.iter().find(|r| r.id == id)?.clone();
            let w = self.lists.iter().any(|c| c.id == r.list && c.writable);
            Some((r, w))
        }
        fn add(&self, list: Option<&str>, f: &RemFields) -> Result<Reminder, String> {
            self.log.borrow_mut().push(format!("add {} {:?}", list.unwrap_or("기본"), f.notes.as_deref().map(|n| n.chars().count())));
            Ok(rem("new", list.unwrap_or("기본"), None, false))
        }
        fn update(&self, id: &str, f: &RemFields) -> Result<Reminder, String> {
            self.log.borrow_mut().push(format!("update {id} done={:?}", f.done));
            Ok(self.items[0].clone())
        }
        fn remove(&self, id: &str) -> Result<(), String> {
            self.log.borrow_mut().push(format!("remove {id}"));
            Ok(())
        }
    }

    fn rem(id: &str, list: &str, due: Option<i64>, done: bool) -> Reminder {
        Reminder { id: id.into(), ext: String::new(), list: list.into(), title: id.into(), notes: String::new(), due, due_all_day: false, done, done_at: done.then_some(500) }
    }

    fn rems() -> FakeRem {
        FakeRem {
            access: Access::Full,
            lists: vec![cal("todo"), cal("shop"), Calendar { writable: false, ..cal("shared") }],
            items: vec![rem("late", "todo", Some(9), false), rem("none", "todo", None, false), rem("soon", "todo", Some(1), false), rem("bought", "shop", None, false), rem("did", "todo", None, true), rem("ro", "shared", None, false)],
            log: Default::default(),
        }
    }

    #[test]
    fn reminders_only_from_picked_lists_due_first() {
        let r = rems();
        let open = read_reminders(&r, &["todo".into()], None);
        assert_eq!(open.iter().map(|x| x.id.as_str()).collect::<Vec<_>>(), ["soon", "late", "none"]);
        // 끝낸 것은 done_since 를 줄 때만, 열린 것 뒤에
        let with_done = read_reminders(&r, &["todo".into()], Some(0));
        assert_eq!(with_done.last().unwrap().id, "did");
        assert!(read_reminders(&r, &[], None).is_empty());
        assert!(read_reminders(&FakeRem { access: Access::Denied, ..rems() }, &["todo".into()], None).is_empty());
    }

    #[test]
    fn reminder_writes_check_list_and_content() {
        let r = rems();
        let f = RemFields { title: Some("우유".into()), notes: Some("메".repeat(400)), ..Default::default() };
        add_reminder(&r, Some("shop"), &f).unwrap();
        assert!(add_reminder(&r, Some("shared"), &f).unwrap_err().contains("읽기 전용"));
        assert!(add_reminder(&r, None, &RemFields { title: Some(" ".into()), ..Default::default() }).is_err());
        update_reminder(&r, "late", &RemFields { done: Some(true), ..Default::default() }).unwrap();
        assert!(update_reminder(&r, "ro", &RemFields { done: Some(true), ..Default::default() }).unwrap_err().contains("읽기 전용"));
        assert!(remove_reminder(&r, "없음").unwrap_err().contains("못 찾았"));
        remove_reminder(&r, "none").unwrap();
        assert_eq!(*r.log.borrow(), ["add shop Some(300)", "update late done=Some(true)", "remove none"]);
    }

    #[test]
    fn access_codes() {
        assert_eq!([0, 1, 2, 3, 4, 9].map(Access::of), [Access::NotDetermined, Access::Restricted, Access::Denied, Access::Full, Access::WriteOnly, Access::Denied]);
        assert_eq!(serde_json::to_string(&Access::NotDetermined).unwrap(), "\"not_determined\"");
    }
}
