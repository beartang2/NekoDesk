//! 애플 캘린더 읽기(docs/neko-apple-calendar.md 1단계). EventKit 을 맥·폰 같은 코드로 부른다(폰 명령 등록은 3단계).
//! 고른 캘린더만 읽고, 일정 내용은 로그·동기화 서버로 보내지 않는다. 권한은 화면에서 '연결'을 켤 때만 묻는다
//! (`apple_cal_request`) — 앱을 켤 때·네코가 도구를 부를 때는 묻지 않는다.
// 폰은 3단계에서 명령을 연다 — 그때까지 폰 빌드에선 쓰는 곳이 없다
#![cfg_attr(not(target_os = "macos"), allow(dead_code, unused_imports))]

use serde::Serialize;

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

/// EventKit 이 하는 일. 시험은 가짜로 갈아 끼운다
pub trait Store {
    fn access(&self) -> Access;
    fn calendars(&self) -> Vec<Calendar>;
    /// 그 캘린더들의 [from, to) 일정. EventKit 은 반복 일정을 회차마다 따로 준다
    fn events(&self, from: i64, to: i64, cals: &[String]) -> Vec<Event>;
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
    use super::{Access, Calendar, Event, Store};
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
                each(found, |e| {
                    let cal: *mut AnyObject = msg_send![e, calendar];
                    let all_day: Bool = msg_send![e, isAllDay];
                    let recurring: Bool = msg_send![e, hasRecurrenceRules];
                    let organizer: *mut AnyObject = msg_send![e, organizer];
                    let mine: Bool = if organizer.is_null() { Bool::YES } else { msg_send![organizer, isCurrentUser] };
                    out.push(Event {
                        id: text(msg_send![e, eventIdentifier]),
                        cal: if cal.is_null() { String::new() } else { text(msg_send![cal, calendarIdentifier]) },
                        title: text(msg_send![e, title]),
                        start: ms(msg_send![e, startDate]),
                        end: ms(msg_send![e, endDate]),
                        all_day: all_day.as_bool(),
                        notes: text(msg_send![e, notes]),
                        recurring: recurring.as_bool(),
                        invited: !mine.as_bool(),
                    });
                });
                out
            })
        }
    }
}

// ── 명령(맥. 폰은 3단계에 Info.ios.plist 문구와 함께 연다) ─────────────────────────────────────────────

#[cfg(target_os = "macos")]
#[tauri::command(async)]
pub fn apple_cal_status() -> Access {
    EventKit.access()
}

/// 사용자가 설정에서 '연결'을 켰을 때만 부른다. 시스템 창에 답할 때까지 기다린다
#[cfg(target_os = "macos")]
#[tauri::command(async)]
pub fn apple_cal_request(app: tauri::AppHandle) -> Access {
    let got = EventKit.request();
    if got == Access::Full {
        watch(app);
    }
    got
}

#[cfg(target_os = "macos")]
#[tauri::command(async)]
pub fn apple_cal_calendars(app: tauri::AppHandle) -> Vec<Calendar> {
    if EventKit.access() != Access::Full {
        return Vec::new();
    }
    watch(app);
    EventKit.calendars()
}

/// 고른 캘린더(`ids`)의 [from, to) 일정(ms). 권한이 없거나 고른 것이 없으면 빈 목록
#[cfg(target_os = "macos")]
#[tauri::command(async)]
pub fn apple_cal_events(app: tauri::AppHandle, from: i64, to: i64, ids: Vec<String>) -> Vec<Event> {
    let got = read(&EventKit, from, to, &ids);
    if EventKit.access() == Access::Full {
        watch(app);
    }
    got
}

/// 캘린더가 바뀌면 화면에 `apple-cal-changed`(내용 없이) — 일정 카드가 다시 읽는다
#[cfg(target_os = "macos")]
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
        }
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
