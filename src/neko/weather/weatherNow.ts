import { useEffect, useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useSettingsStore } from "../../stores/settingsStore";
import { setTimeZone } from "../../lib/time";
import { hereNow, useHere } from "../../lib/walk/here";
import type { LatLon } from "../../lib/walk/walk";
import { weatherKind } from "./weatherWindowDraw";
import type { NekoWeather } from "../engine/weather-play";

/** 지금 날씨(Rust weather_now). 방·거실 창문이 같이 쓴다 */
export interface WeatherNow {
  place: string;
  label: string;
  emoji: string;
  temp: number;
  /** IANA 시간대("Asia/Seoul"). 앱의 시각 표시가 이걸 따른다(lib/time). */
  timezone: string;
  /** WMO 날씨 코드. 모르면 -1 */
  code: number;
  is_day: boolean;
  /** 오늘 해 뜨고 지는 때(유닉스 초). 없으면 null */
  sunrise: number | null;
  sunset: number | null;
  /** 위도(남반구면 가을이 3~5월 — nekoWeather). 옛 Rust 는 안 줄 수도 있다 */
  lat?: number;
  /** 지금 바람(km/h). 옛 Rust 는 안 준다 */
  wind?: number;
}

/** 바람이 이만큼(km/h, 보퍼트 4 '건들바람') 넘으면 낙엽 날 */
export const WINDY_KMH = 20;
/**
 * 엔진에 넘기는 날씨(날씨 놀이 — engine/weather-play.js): 창밖 그림 6가지와 낙엽 날(가을이거나 바람이 셀 때).
 * 날씨를 모르면(위치 없음·못 받음·코드 없음) null — 날씨 놀이는 안 나온다
 */
export function nekoWeather(w: WeatherNow | null, now = new Date()): NekoWeather | null {
  if (!w || !(w.code >= 0)) return null;
  const m = now.getMonth(), autumn = (w.lat ?? 0) < 0 ? m >= 2 && m <= 4 : m >= 8 && m <= 10;
  return { kind: weatherKind(w.code), leaves: autumn || (w.wind ?? 0) >= WINDY_KMH };
}

const WEATHER_STALE_MS = 30 * 60 * 1000;
/** 받은 날씨가 이만큼 오래되도록 새로 못 받으면 커튼을 닫는다 */
const GIVE_UP_MS = 2 * 60 * 60 * 1000;

// 창문이 둘(방·거실)이어도 한 번만 받는다: 쓰는 곳이 하나라도 있으면 돌고, 다 빠지면 멈춘다
let now: WeatherNow | null = null;
let users = 0;
let stop: (() => void) | null = null;
let running = "";
const subs = new Set<() => void>();
const set = (w: WeatherNow | null) => { now = w; subs.forEach((f) => f()); };

function start(location: string) {
  if (running === location && stop) return;
  stop?.();
  running = location;
  set(null);
  if (!location) { setTimeZone(undefined); stop = () => {}; return; }
  let alive = true;
  let fetchedAt = 0;
  let okAt = 0;
  const load = () => {
    fetchedAt = Date.now();
    invoke<WeatherNow>("weather_now", { location })
      .then((w) => { if (alive) { okAt = Date.now(); set(w); setTimeZone(w.timezone); } })
      // 못 받으면 커튼을 닫는다. 다시 보다 한 번 놓친 건 넘긴다 — 받은 지 오래됐을 때만(인터넷이 오래 끊김)
      .catch(() => { if (alive && Date.now() - okAt > GIVE_UP_MS) set(null); });
  };
  load();
  // 30분짜리 타이머는 잠자는 동안 멈춰서, 밤새 자고 깨도 30분을 더 기다린다.
  // 1분마다 벽시계로 오래됐는지만 본다 — 깨고 1분 안에 새로 받는다.
  const t = setInterval(() => { if (Date.now() - fetchedAt > WEATHER_STALE_MS) load(); }, 60 * 1000);
  stop = () => { alive = false; clearInterval(t); };
}

/** 지금 받은 날씨(창문이 하나라도 떠 있을 때만 받는다)와 바뀔 때 알림. 엔진이 커튼이 열렸는지 볼 때(nekoHost) */
export const weatherNowSnapshot = (): WeatherNow | null => now;
export function onWeatherNow(f: () => void): () => void {
  subs.add(f);
  return () => { subs.delete(f); };
}

/** 날씨를 받을 위치: 동네(소수 둘째 자리, 약 1km — 조금 움직일 때마다 새로 받지 않게), 없으면 날씨 칸에 적은 위치 */
const locationOf = (here: LatLon | null, typed: string) => (here ? `(${here.lat.toFixed(2)},${here.lon.toFixed(2)})` : typed);

/** 날씨를 볼 곳(없으면 빈 글): 창밖·날씨 도구·아침 브리핑이 같은 곳을 본다 */
export const weatherPlace = (): string => locationOf(hereNow(), useSettingsStore.getState().weatherLocation.trim());

/**
 * 받은 날씨가 있으면 그것, 없으면(창문이 하나도 안 떠 있다 — 폰에서 방을 안 열었을 때) 지금 한 번 받아 본다. 못 받으면 null.
 * 네코 둘러보기(neko/nekoLook)의 창밖 줄
 */
export async function weatherOnce(): Promise<WeatherNow | null> {
  if (now) return now;
  const location = weatherPlace();
  return location ? invoke<WeatherNow>("weather_now", { location }).catch(() => null) : null;
}

/** 지금 날씨. 가장 최근에 앱을 연 기기의 동네(lib/here), 없으면 날씨 칸에 적은 위치. 둘 다 없거나 못 가져오면 null. 30분 지나면 다시 본다 */
export function useWeatherNow(): WeatherNow | null {
  const typed = useSettingsStore((s) => s.weatherLocation.trim());
  const here = useHere();
  const location = locationOf(here, typed);
  useEffect(() => {
    users++;
    start(location);
    return () => {
      if (--users === 0) { stop?.(); stop = null; running = ""; }
    };
  }, [location]);
  return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => now);
}
