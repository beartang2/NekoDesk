//! 음악을 듣는 중인가, 소리가 어디로 나오나(스피커·이어폰) — 사용자 결정 2026-12-16.
//! 맥(ambient — Core Audio)과 폰(lib.rs — AVAudioSession)이 값만 읽어 넘기고, 판단은 여기 순수 함수가 한다.
//!
//! - 이어폰: 확실한 것만 — 유선 이어폰 잭, 이름으로 귀에 거는 것임이 드러나는 블루투스 기기(이어폰·헤드폰).
//!   블루투스 기기가 이어폰인지 스피커인지는 공개 API 로 종류를 얻을 수 없어(맥 IOBluetooth 는 블루투스 권한 창이 뜬다) 이름만 본다.
//! - 스피커: 나머지 전부 — 내장 스피커·모니터(HDMI·DP)·AirPlay·USB 오디오·이름이 애매한 블루투스 기기. 애매하면 스피커.
//! - 듣는 중(맥 Core Audio 프로세스 객체 — 권한 창 없이 '출력을 돌리는 중'만 안다, 소리 크기는 모른다): 이 앱 말고 어떤 앱이
//!   조용하다가 소리를 내기 시작해 MIN_RUN 넘게 이어서 내고 있다 — 짧은 알림음·효과음은 빠진다. 소리 없이 출력을 늘 켜 두는 앱
//!   (사용자 맥의 Tether 가 그랬다)은 켜는 걸 못 봤으니 안 센다. 지켜보는 중에 새로 켠 그런 앱은 MAX_RUN 이 지나면 뺀다.
//!   시스템 데몬(systemsoundserverd 등 — 번들 ID 가 아니다)도 뺀다.

use serde::Serialize;
use std::time::{Duration, Instant};

/// 소리가 나오는 곳(네코 모습: 이어폰이면 헤드폰을 끼고, 스피커면 몸을 흔든다)
#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Out {
    Earbuds,
    Speaker,
}

/// 화면이 받는 음악 상태(ambient_music)
#[derive(Serialize, Debug, PartialEq)]
pub struct Music {
    pub playing: bool,
    pub out: Out,
}

/// 출력 기기가 어떤 길로 붙었나(맥 전송 방식·폰 포트 종류를 줄인 것)
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Via {
    /// 유선 이어폰 잭(맥 내장 기기의 헤드폰 쪽, 폰 Headphones)
    Jack,
    Bluetooth,
    /// 내장 스피커·HDMI·DisplayPort·AirPlay·USB·가상 기기 등
    Other,
}

/// 이름에 이런 말이 있으면 귀에 거는 블루투스 기기다. 스피커 이름(Beats Pill·SoundLink 등)과 겹치지 않는 말만
const EARBUD_WORDS: [&str; 16] = [
    "airpods", "earpods", "buds", "earbud", "earphone", "headphone", "headset", "powerbeats",
    "beats solo", "beats studio", "beats flex", "beats fit", "quietcomfort", "이어폰", "헤드폰", "헤드셋",
];
/// 소니 헤드폰·이어폰 모델 이름 앞부분(WH-1000XM5 · WF-1000XM5 — 블루투스 LE 면 "LE_WH-…")
const EARBUD_MODELS: [&str; 2] = ["wh-", "wf-"];

pub fn earbud_name(name: &str) -> bool {
    let n = name.to_lowercase();
    EARBUD_WORDS.iter().any(|w| n.contains(w)) || EARBUD_MODELS.iter().any(|m| n.contains(m))
}

/// 출력 기기 → 이어폰·스피커. 블루투스는 이름이 이어폰·헤드폰일 때만 이어폰, 애매하면 스피커
pub fn out_of(via: Via, name: &str) -> Out {
    match via {
        Via::Jack => Out::Earbuds,
        Via::Bluetooth if earbud_name(name) => Out::Earbuds,
        _ => Out::Speaker,
    }
}

const fn fourcc(s: &[u8; 4]) -> u32 {
    u32::from_be_bytes(*s)
}
/// Core Audio kAudioDevicePropertyTransportType 값
pub const TRANSPORT_BUILT_IN: u32 = fourcc(b"bltn");
pub const TRANSPORT_BLUETOOTH: u32 = fourcc(b"blue");
pub const TRANSPORT_BLUETOOTH_LE: u32 = fourcc(b"blea");
/// 내장 기기 출력의 데이터 소스: 헤드폰 잭(내장 스피커는 'ispk')
pub const SOURCE_HEADPHONES: u32 = fourcc(b"hdpn");

/// 맥 기본 출력 기기(전송 방식·내장이면 데이터 소스·이름) → 길. 애플 실리콘 맥의 이어폰 잭은 이름이 "외장 헤드폰"인 내장 기기로도 나온다
pub fn mac_via(transport: u32, source: Option<u32>, name: &str) -> Via {
    match transport {
        TRANSPORT_BUILT_IN if source == Some(SOURCE_HEADPHONES) || earbud_name(name) => Via::Jack,
        TRANSPORT_BLUETOOTH | TRANSPORT_BLUETOOTH_LE => Via::Bluetooth,
        _ => Via::Other,
    }
}

/// 폰 AVAudioSession 출력 포트 종류(AVAudioSessionPort… 문자열) → 길
pub fn ios_via(port_type: &str) -> Via {
    match port_type {
        "Headphones" => Via::Jack,
        "BluetoothA2DPOutput" | "BluetoothLE" | "BluetoothHFP" => Via::Bluetooth,
        _ => Via::Other,
    }
}

/// 이만큼 넘게 이어서 소리를 낸 앱이 있어야 듣는 중이다(짧은 알림음·효과음은 빠진다)
pub const MIN_RUN: Duration = Duration::from_secs(5);
/// 한 번에 이만큼 넘게 쉬지 않고 출력을 돌리면 소리 없이 늘 켜 두는 앱으로 보고 뺀다.
/// ponytail: 음악을 세 시간 넘게 쉬지 않고 들으면 그 뒤로 헤드폰을 벗는다 — 소리 크기(프로세스 탭)는 녹음 권한 창이 떠서 못 쓴다
pub const MAX_RUN: Duration = Duration::from_secs(3 * 3600);

/// 소리를 낼 수 있는 앱(Core Audio 프로세스 객체) 하나: pid, 번들 ID, 지금 출력을 돌리나
pub struct Proc<'a> {
    pub pid: i32,
    pub bundle: &'a str,
    pub running: bool,
}

/// 세는 앱인가: 이 앱(네코 효과음 등)과 시스템 데몬(번들 ID 가 없거나 'systemsoundserverd' 처럼 점 없는 이름)은 뺀다
fn counts(p: &Proc, own: i32) -> bool {
    p.pid != own && p.bundle.contains('.')
}

/// 앱마다 언제부터 이어서 소리를 냈나(폴링마다 본 것 — 한 번이라도 조용하면 처음부터)
#[derive(Default)]
pub struct Runs {
    started: bool,
    /// 지난 폴링에 있던 앱
    seen: Vec<i32>,
    /// 조용한 걸 본 적이 있는 앱(이 앱이 소리를 내기 시작하는 걸 볼 수 있다)
    quiet: Vec<i32>,
    since: Vec<(i32, Instant)>,
}

impl Runs {
    pub const fn new() -> Self {
        Runs { started: false, seen: Vec::new(), quiet: Vec::new(), since: Vec::new() }
    }

    /// 이번 폴링의 앱들을 넣고, 듣는 중인지(조용하다가 — 또는 지켜보는 중에 새로 나타나 — 소리를 낸 지 MIN_RUN~MAX_RUN 인 앱이 있나)
    pub fn update(&mut self, now: Instant, procs: &[Proc], own: i32) -> bool {
        let first = !self.started;
        self.started = true;
        let live: Vec<&Proc> = procs.iter().filter(|p| counts(p, own)).collect();
        let present = |pid: i32| live.iter().any(|p| p.pid == pid);
        let running = |pid: i32| live.iter().any(|p| p.pid == pid && p.running);
        self.quiet.retain(|&p| present(p));
        self.since.retain(|&(p, _)| running(p));
        for p in &live {
            if !p.running {
                if !self.quiet.contains(&p.pid) {
                    self.quiet.push(p.pid);
                }
            } else if !self.since.iter().any(|(q, _)| *q == p.pid) && (self.quiet.contains(&p.pid) || (!first && !self.seen.contains(&p.pid))) {
                self.since.push((p.pid, now));
            }
        }
        self.seen = live.iter().map(|p| p.pid).collect();
        self.since.iter().any(|(_, t)| (MIN_RUN..MAX_RUN).contains(&now.duration_since(*t)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn earbuds_only_when_certain() {
        // 유선 잭은 이어폰
        assert_eq!(out_of(mac_via(TRANSPORT_BUILT_IN, Some(SOURCE_HEADPHONES), "MacBook Pro"), ""), Out::Earbuds);
        assert_eq!(out_of(mac_via(TRANSPORT_BUILT_IN, None, "External Headphones"), ""), Out::Earbuds);
        assert_eq!(out_of(mac_via(TRANSPORT_BUILT_IN, None, "외장 헤드폰"), ""), Out::Earbuds);
        assert_eq!(out_of(ios_via("Headphones"), "Headphones"), Out::Earbuds);
        // 이름이 이어폰·헤드폰인 블루투스
        for name in ["김철수의 AirPods Pro", "Galaxy Buds2 Pro", "WH-1000XM5", "LE_WF-1000XM5", "Beats Studio Pro", "Bose QuietComfort 45", "Powerbeats Pro"] {
            assert_eq!(out_of(mac_via(TRANSPORT_BLUETOOTH, None, name), name), Out::Earbuds, "{name}");
            assert_eq!(out_of(ios_via("BluetoothA2DPOutput"), name), Out::Earbuds, "{name}");
        }
        assert_eq!(out_of(mac_via(TRANSPORT_BLUETOOTH_LE, None, "AirPods"), "AirPods"), Out::Earbuds);
    }

    #[test]
    fn everything_else_is_speaker() {
        assert_eq!(out_of(mac_via(TRANSPORT_BUILT_IN, Some(fourcc(b"ispk")), "MacBook Pro Speakers"), "MacBook Pro Speakers"), Out::Speaker);
        assert_eq!(out_of(mac_via(TRANSPORT_BUILT_IN, None, "MacBook Air Speakers"), "MacBook Air Speakers"), Out::Speaker);
        for t in [b"hdmi", b"dprt", b"airp", b"usb ", b"virt", b"grup", b"thun"] {
            assert_eq!(out_of(mac_via(fourcc(t), None, "LG UltraFine"), "LG UltraFine"), Out::Speaker);
        }
        // USB 헤드셋도 애매한 USB 오디오라 스피커(사용자: 확실한 이어폰만)
        assert_eq!(out_of(mac_via(fourcc(b"usb "), None, "USB Headset"), "USB Headset"), Out::Speaker);
        // 이름이 애매한 블루투스(스피커 이름 포함)는 스피커
        for name in ["Beats Pill", "JBL Flip 6", "SoundLink Flex", "Marshall Emberton", "My Device"] {
            assert_eq!(out_of(mac_via(TRANSPORT_BLUETOOTH, None, name), name), Out::Speaker, "{name}");
            assert_eq!(out_of(ios_via("BluetoothLE"), name), Out::Speaker, "{name}");
        }
        for port in ["Speaker", "Receiver", "AirPlay", "HDMIOutput", "USBAudio", "CarAudio", ""] {
            assert_eq!(out_of(ios_via(port), "AirPods"), Out::Speaker, "{port}");
        }
    }

    #[test]
    fn listening_needs_a_few_seconds_of_sound_from_another_app() {
        let t0 = Instant::now();
        let mut r = Runs::new();
        let at = |s: u64| t0 + Duration::from_secs(s);
        let p = |pid: i32, running: bool| Proc { pid, bundle: "com.example.player", running };
        assert!(!r.update(at(0), &[p(42, false)], 99));
        // 짧은 알림음: 한 번 나고 조용해진다
        assert!(!r.update(at(2), &[p(42, true)], 99));
        assert!(!r.update(at(4), &[p(42, false)], 99));
        // 다시 났다: 처음부터 세어 MIN_RUN 넘게 이어지면 듣는 중
        assert!(!r.update(at(6), &[p(42, true)], 99));
        assert!(!r.update(at(8), &[p(42, true)], 99));
        assert!(r.update(at(12), &[p(42, true)], 99));
        // 멈추면 바로 아니다
        assert!(!r.update(at(14), &[p(42, false)], 99));
    }

    #[test]
    fn own_sound_daemons_and_always_on_apps_do_not_count() {
        let t0 = Instant::now();
        let at = |s: u64| t0 + Duration::from_secs(s);
        // 이 앱·시스템 데몬은 조용하다 소리를 내도 안 센다
        let mut r = Runs::new();
        let own = |running| Proc { pid: 99, bundle: "com.nekodesk.desktop", running };
        let daemon = |running| Proc { pid: 7, bundle: "systemsoundserverd", running };
        assert!(!r.update(at(0), &[own(false), daemon(false)], 99));
        assert!(!r.update(at(1), &[own(true), daemon(true)], 99));
        assert!(!r.update(at(20), &[own(true), daemon(true)], 99));
        // 지켜보기 전부터 소리 없이 출력을 켜 둔 앱(Tether): 켜는 걸 못 봤으니 안 센다 — 한 번 조용해졌다 다시 내면 센다
        let mut r = Runs::new();
        let tether = |running| Proc { pid: 319, bundle: "com.p2pchat.p2pChat", running };
        assert!(!r.update(at(0), &[tether(true)], 99));
        assert!(!r.update(at(60), &[tether(true)], 99));
        assert!(!r.update(at(61), &[tether(false)], 99));
        assert!(!r.update(at(62), &[tether(true)], 99));
        assert!(r.update(at(70), &[tether(true)], 99));
        // 지켜보는 중에 새로 나타나 바로 소리를 낸 앱(브라우저가 처음 영상을 틀 때)은 센다. 다만 MAX_RUN 넘게 쉬지 않으면 늘 켜 두는 앱으로 보고 뺀다
        let mut r = Runs::new();
        let gpu = |running| Proc { pid: 500, bundle: "com.apple.WebKit.GPU", running };
        assert!(!r.update(at(0), &[], 99));
        assert!(!r.update(at(2), &[gpu(true)], 99));
        assert!(r.update(at(8), &[gpu(true)], 99));
        assert!(!r.update(t0 + MAX_RUN + Duration::from_secs(10), &[gpu(true)], 99));
    }
}
