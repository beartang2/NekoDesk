//! 애플 캘린더 읽기·쓰기(docs/neko-apple-calendar.md 1~3단계). EventKit 을 맥·폰 같은 코드로 부른다.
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
    use super::{Access, Calendar, Event, Fields, Found, Span, Store};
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

    /// EKEntityTypeEvent
    const EVENT: usize = 0;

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
            self.access()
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
                let mut out = Vec::new();
                let Some(s) = store() else { return out };
                let arr: *mut AnyObject = msg_send![s, calendarsForEntityType: EVENT];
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
pub fn apple_cal_status() -> Access {
    EventKit.access()
}

/// 사용자가 설정에서 '연결'을 켰을 때만 부른다. 시스템 창에 답할 때까지 기다린다
#[cfg(any(target_os = "macos", target_os = "ios"))]
#[tauri::command(async)]
pub fn apple_cal_request(app: tauri::AppHandle) -> Access {
    let got = EventKit.request();
    if got == Access::Full {
        watch(app);
    }
    got
}

#[cfg(any(target_os = "macos", target_os = "ios"))]
#[tauri::command(async)]
pub fn apple_cal_calendars(app: tauri::AppHandle) -> Vec<Calendar> {
    if EventKit.access() != Access::Full {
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
    if EventKit.access() == Access::Full {
        watch(app);
    }
    got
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
        Event { id: format!("{cal}-{title}"), cal: cal.into(), title: title.into(), start, end: start + 3_600_000, all_day: false, notes: notes.into(), recurring: false, invited: false }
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

    #[test]
    fn access_codes() {
        assert_eq!([0, 1, 2, 3, 4, 9].map(Access::of), [Access::NotDetermined, Access::Restricted, Access::Denied, Access::Full, Access::WriteOnly, Access::Denied]);
        assert_eq!(serde_json::to_string(&Access::NotDetermined).unwrap(), "\"not_determined\"");
    }
}
