/**
 * 마당에 서 있는 눈사람 하나(사용자 2026-12-17) — 메인 창이 가진다: 다 쌓으면 남기고(엔진 "snowman"), 기온 따라 녹이고, 누르면 치운다.
 * 저장은 이 맥 localStorage(마당은 이 맥에만 있다 — 기기 동기화 안 함). 그리기는 모니터 선물 창(engine/snowman.js).
 */
import { useNekoStore } from "../nekoStore";
import { weatherNowSnapshot } from "./weatherNow";
import type { NekoWeather, SnowProps } from "../engine/weather-play";

export interface YardSnowman {
  id: string;
  /** 모니터 UUID — 선물처럼 모니터에 붙는다(끌어서 다른 모니터로 옮기면 바뀐다) */
  screen: string;
  /** 모니터 폭에서의 자리(0~1) */
  u: number;
  /** 두 단·세 단 */
  levels: number;
  /** 쌓을 때 눈덩이마다 구른 각도(무늬)와 그때 엔진이 쓴 꾸밈 색·앱 포인트 색 — 선물 창이 엔진과 똑같이 이어 그린다(넘겨받을 때 안 튀게) */
  rot?: number[];
  acc?: string;
  base?: string;
  /** 소품(나뭇가지 팔·돌 단추·당근 코·작은 모자·가끔 목도리)의 모양 — 없으면 소품 없이 쌓인 눈사람(이 기능 전에 저장된 것: 그대로 소품 없이 선다). stones 가 없는 것은 예전 꾸밈(포인트 색 단추·목도리) */
  props?: SnowProps;
  /** 남은 눈 1→0 */
  m: number;
  /** 마지막으로 녹인 때(ms)와 그때 안 기온(°C, 모르면 null) */
  at: number;
  temp: number | null;
}

const KEY = "nekodesk:yard-snowman";
/** 엔진이 알려 준(저장돼 있던) 소품 모양이 쓸 만하면 그대로, 아니면 없는 것으로 */
function okProps(p: unknown): SnowProps | undefined {
  const v = p as Partial<SnowProps> | null | undefined;
  if (!v || (v.nose !== 1 && v.nose !== -1) || !Number.isFinite(v.tilt) || !Array.isArray(v.arm) || v.arm.length !== 2 || !v.arm.every((a) => Number.isFinite(a))) return undefined;
  // 돌 단추(2~3개, 돌마다 정한 수 0~1)와 목도리 여부는 나중에 더해진 것 — 없으면(그 전 저장분) 예전 꾸밈 그대로, 있는데 깨졌으면 소품 전부 버린다
  if (v.stones !== undefined && (!Array.isArray(v.stones) || v.stones.length < 2 || v.stones.length > 3 || !v.stones.every((x) => Number.isFinite(x)))) return undefined;
  if (v.scarf !== undefined && typeof v.scarf !== "boolean") return undefined;
  return { nose: v.nose, tilt: v.tilt as number, arm: [v.arm[0], v.arm[1]], ...(v.stones ? { stones: v.stones.map((x) => Math.min(1, Math.max(0, x))) } : {}), ...(v.scarf !== undefined ? { scarf: v.scarf } : {}) };
}
function load(): YardSnowman | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null") as YardSnowman | null;
    if (!v || typeof v.screen !== "string" || !Number.isFinite(v.u) || !(v.m > 0)) return null;
    const props = okProps(v.props);
    const { props: _drop, ...rest } = v; // 모양이 깨진 소품은 버리고 소품 없는 눈사람으로
    return props ? { ...rest, props } : rest;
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
/** 개발자 칸 '만들기'가 켠다: 눈 안 오는 날에도 쌓는 동안 날씨가 맞게(다 쌓거나 3분 지나면 꺼진다) */
let forceBuild = false;
/** 다 쌓았다(엔진 "snowman"). 서 있는 게 있으면 안 바꾼다(한 번에 하나) */
export function buildSnowman(screen: string | null | undefined, { u, levels, rot, accent, base, props }: { u: number; levels: number; rot?: number[]; accent?: string; base?: string; props?: SnowProps }, now = Date.now()): void {
  forceBuild = false;
  if (cur || !screen || !Number.isFinite(u)) return;
  set({
    id: `s${now}.${seq++}`, screen, u: Math.min(1, Math.max(0, u)), levels: levels >= 3 ? 3 : 2, m: 1, at: now, temp: tempNow(),
    ...(Array.isArray(rot) ? { rot: rot.filter((r) => Number.isFinite(r)).slice(0, 3) } : {}), ...(accent ? { acc: accent } : {}), ...(base ? { base } : {}), ...(okProps(props) ? { props: okProps(props) } : {}),
  });
}
/** 눌러서 부쉈다 */
export function breakSnowman(id: string): void {
  if (cur?.id === id) set(null);
}
/**
 * 끌어서 옮겼다(사용자 2026-12-21: 선물처럼 모니터에 붙고 끌어서 옮긴다): 그 모니터 안의 자리(u)나 다른 모니터로. screen 을 안 주면 지금 모니터.
 * 폭 안(0~1)으로 묶는다. 바뀐 게 없으면 다시 안 알린다
 */
export function moveSnowman(id: string, u: number, screen?: string): void {
  if (!cur || cur.id !== id || !Number.isFinite(u)) return;
  const next = { ...cur, u: Math.min(1, Math.max(0, u)), screen: screen || cur.screen };
  if (next.u !== cur.u || next.screen !== cur.screen) set(next);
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
/**
 * 개발자 칸 '만들기': 서 있는 눈사람은 치우고(부서진다), 이번엔 네코가 눈덩이를 굴려 쌓게 날씨를 맞춘다 — 부른 쪽이 마당 엔진에
 * 날씨(yardWeather)를 다시 넘기고 놀이를 시킨다. 다 쌓으면 마당에 남는다(엔진 "snowman")
 */
export function devBuildSnowman(): void {
  set(null);
  forceBuild = true;
  setTimeout(() => { forceBuild = false; }, 180_000);
}
/** 개발자 칸 '만들기': 소품(가지 팔·돌 단추·당근·목도리·모자)을 다 단 눈사람을 지금 네코가 있는 모니터에 바로 세운다(서 있던 것은 치우고). 연출 없이 모습만 본다 */
export function devMakeSnowman(now = Date.now()): void {
  if (!catScreen) return;
  forceBuild = false;
  set(null);
  buildSnowman(catScreen, { u: 0.5, levels: 3, rot: [0.5, 1.7, 2.6], props: { nose: 1, tilt: 0.06, arm: [0.5, 0.36], scarf: true, stones: [0.2, 0.55, 0.83] } }, now);
}
/** 개발자 칸: 4분의 1 녹인다(물방울이 보이게 기온은 영상으로) */
export function devMeltSnowman(): void {
  if (cur) set(cur.m > 0.25 + GONE ? { ...cur, m: cur.m - 0.25, at: Date.now(), temp: Math.max(cur.temp ?? 0, 3) } : null);
}

/** 마당에서 고를 때의 날씨: 12/20~25 는 눈이 안 와도 눈사람을 만들 수 있고, 서 있는 동안엔 새로 안 만든다 */
export function yardWeather(w: NekoWeather | null, now = new Date()): NekoWeather | null {
  const xmas = forceBuild || (now.getMonth() === 11 && now.getDate() >= 20 && now.getDate() <= 25);
  const out: NekoWeather | null = xmas ? { ...(w ?? { kind: "clear", leaves: false }), xmas: true } : w;
  return out && cur ? { ...out, standing: ["snowman"] } : out;
}
/** 지금 네코가 노는 곳의 날씨 — 마당이면 yardWeather */
export const playWeather = (w: NekoWeather | null): NekoWeather | null => (useNekoStore.getState().stage.placement === "screen" ? yardWeather(w) : w);
