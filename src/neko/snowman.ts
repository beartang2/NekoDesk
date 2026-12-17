/**
 * 마당에 서 있는 눈사람 하나(사용자 2026-12-17) — 메인 창이 가진다: 다 쌓으면 남기고(엔진 "snowman"), 기온 따라 녹이고, 누르면 치운다.
 * 저장은 이 맥 localStorage(마당은 이 맥에만 있다 — 기기 동기화 안 함). 그리기는 모니터 선물 창(engine/snowman.js).
 */
import { useNekoStore } from "./nekoStore";
import { weatherNowSnapshot } from "./weatherNow";
import type { NekoWeather } from "./engine/weather-play";

export interface YardSnowman {
  id: string;
  /** 모니터 UUID */
  screen: string;
  /** 모니터 폭에서의 자리(0~1) */
  u: number;
  /** 두 단·세 단 */
  levels: number;
  /** 남은 눈 1→0 */
  m: number;
  /** 마지막으로 녹인 때(ms)와 그때 안 기온(°C, 모르면 null) */
  at: number;
  temp: number | null;
}

const KEY = "nekodesk:yard-snowman";
function load(): YardSnowman | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null") as YardSnowman | null;
    return v && typeof v.screen === "string" && Number.isFinite(v.u) && v.m > 0 ? v : null;
  } catch { return null; }
}
let cur = load();
const subs = new Set<() => void>();
function set(v: YardSnowman | null): void {
  cur = v;
  try { if (v) localStorage.setItem(KEY, JSON.stringify(v)); else localStorage.removeItem(KEY); } catch { /* 이번 실행 동안만 */ }
  subs.forEach((f) => f());
}
export const yardSnowman = (): YardSnowman | null => cur;
export function onSnowman(f: () => void): () => void {
  subs.add(f);
  return () => { subs.delete(f); };
}

const tempNow = () => weatherNowSnapshot()?.temp ?? null;

let seq = 0;
/** 다 쌓았다. 서 있는 게 있으면 안 바꾼다(한 번에 하나) */
export function buildSnowman(screen: string | null | undefined, { u, levels }: { u: number; levels: number }, now = Date.now()): void {
  if (cur || !screen || !Number.isFinite(u)) return;
  set({ id: `s${now}.${seq++}`, screen, u: Math.min(1, Math.max(0, u)), levels: levels >= 3 ? 3 : 2, m: 1, at: now, temp: tempNow() });
}
/** 눌러서 부쉈다 */
export function breakSnowman(id: string): void {
  if (cur?.id === id) set(null);
}

/** 다 녹는 데 걸리는 시간(h): 영하·0° 는 사흘, 영상은 따뜻할수록 빨리(1° 16h · 5° 7h · 10° 4h, 적어도 2h) */
export const meltHours = (temp: number): number => (temp <= 0 ? 72 : Math.max(2, 24 / (1 + temp / 2)));
/** 이만큼 남으면 다 녹은 것 */
const GONE = 0.02;
/**
 * 지난 시간만큼 녹인다. 앱이 꺼져 있던 동안도 한 번에 — 지금 기온으로. 지금 기온을 모르면 마지막으로 안 기온, 그것도 없으면 안 녹는다
 */
export function meltSnowman(now = Date.now(), temp = tempNow()): void {
  if (!cur) return;
  const t = temp ?? cur.temp;
  const m = t == null ? cur.m : cur.m - Math.max(0, now - cur.at) / 3_600_000 / meltHours(t);
  set(m > GONE ? { ...cur, m, at: now, temp: t } : null);
}

/** 지금 네코가 있는 모니터(remoteNeko 가 알린다) — 개발자 칸 '만들기'가 거기 세운다 */
let catScreen = "";
export const noteCatScreen = (id: string): void => { catScreen = id; };
/** 개발자 칸: 바로 세 단짜리를 세운다(있던 건 부서진다) */
export function devMakeSnowman(): void {
  set(null);
  buildSnowman(catScreen, { u: 0.7, levels: 3 });
}
/** 개발자 칸: 4분의 1 녹인다 */
export function devMeltSnowman(): void {
  if (cur) set(cur.m > 0.25 + GONE ? { ...cur, m: cur.m - 0.25, at: Date.now() } : null);
}

/** 마당에서 고를 때의 날씨: 12/20~25 는 눈이 안 와도 눈사람을 만들 수 있고, 서 있는 동안엔 새로 안 만든다 */
export function yardWeather(w: NekoWeather | null, now = new Date()): NekoWeather | null {
  const xmas = now.getMonth() === 11 && now.getDate() >= 20 && now.getDate() <= 25;
  const out: NekoWeather | null = xmas ? { ...(w ?? { kind: "clear", leaves: false }), xmas: true } : w;
  return out && cur ? { ...out, standing: ["snowman"] } : out;
}
/** 지금 네코가 노는 곳의 날씨 — 마당이면 yardWeather */
export const playWeather = (w: NekoWeather | null): NekoWeather | null => (useNekoStore.getState().stage.placement === "screen" ? yardWeather(w) : w);
