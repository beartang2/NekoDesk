import { diaryApi, settingsApi } from "../../api/tauri";
import { appEvents } from "../../lib/events";
import { DEFAULT_SHAPE, validateShape, type GiftShape } from "../engine/gift-shape";
import { skyAt } from "../weather/weatherWindowDraw";
import type { WeatherNow } from "../weather/weatherNow";

/**
 * 네코 일기(docs/neko-day-close.md): 하루 한 쪽 = 맞추는 설정 키 하나 `diary:YYYY-MM-DD`(마이그레이션 26 — 맥·폰이 같은 일기).
 * 쓰는 것은 agent/day-close, 때는 neko/dayClose. 화면은 listDiary 로 읽고 appEvents 'diaryChanged'(이 기기에서 씀)·'syncChanged'(받음)에 다시 읽는다
 */

export interface DiaryPage {
  /** 그날(새벽 4시 경계) YYYY-MM-DD */
  day: string;
  /** 비면 본문 첫 줄을 제목으로 */
  title: string;
  /** 본문(그냥 글, 줄바꿈) */
  text: string;
  /** 쓴 때(ISO) */
  at: string;
  /** 네코가 그리고 싶을 때만 그린 낙서들(선물·가구와 같은 도형 꼴 — 화면이 drawShape 로). 검사를 거친 것만, DOODLE_MAX 개까지. 없으면 칸이 없다 */
  doodles?: GiftShape[];
  /** 쓴 때의 날씨(쪽 위의 날씨 그림). 모르는 날(날씨를 못 받음·옛 일기)은 칸이 없다 */
  weather?: DiaryWeather;
}

/** 쓴 때의 날씨: WMO 코드와 그때 하늘(weatherWindowDraw skyAt — light 0 밤~1 낮, glow 해 뜨고 질 무렵). 곳·기온은 안 적는다 */
export interface DiaryWeather { code: number; light: number; glow: number }

/**
 * 한 쪽에 붙는 낙서의 위쪽 한도(쪽이 넘치지 않게 — 첫 낙서는 오른쪽 위, 나머지 셋은 폰 320 에서도 아래 한 줄에 든다).
 * 몇 개 그릴지·그릴지 말지는 네코가 고른다. 이 값은 넘치는 것을 자르기만 한다
 */
export const DOODLE_MAX = 4;

const unit = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(Math.min(1, Math.max(0, v)) * 100) / 100 : null);
/** 지금 날씨 → 쪽에 적을 꼴. 날씨가 없거나 코드를 모르면 null */
export function diaryWeather(w: WeatherNow | null, now = new Date()): DiaryWeather | null {
  if (!w || !Number.isInteger(w.code) || w.code < 0) return null;
  const sky = skyAt(now.getTime() / 1000, w.sunrise, w.sunset, w.is_day);
  return { code: w.code, light: unit(sky.light) ?? 0, glow: unit(sky.glow) ?? 0 };
}

const KEY = "diary:";
const str = (v: unknown) => (typeof v === "string" ? v : "");

export function parseDiary(raw: string): DiaryPage | null {
  try {
    const v = JSON.parse(raw) as Partial<DiaryPage> | null;
    if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(str(v.day)) || !str(v.text).trim()) return null;
    // 낙서: 옛 쪽은 doodle 하나. 망가진 낙서는 버린다(검사가 쓸 만한 도형이 없을 때 주는 기본 조약돌은 낙서가 아니다)
    const old = (v as { doodle?: unknown }).doodle;
    const doodles = (Array.isArray(v.doodles) ? v.doodles : old ? [old] : []).map((d) => (d ? validateShape(d) : DEFAULT_SHAPE))
      .filter((d) => d !== DEFAULT_SHAPE).slice(0, DOODLE_MAX);
    const w = v.weather as Partial<DiaryWeather> | undefined, light = unit(w?.light), glow = unit(w?.glow);
    const weather = w && Number.isInteger(w.code) && w.code! >= 0 && light !== null && glow !== null ? { code: w.code!, light, glow } : null;
    return { day: str(v.day), title: str(v.title), text: str(v.text), at: str(v.at), ...(doodles.length ? { doodles } : {}), ...(weather ? { weather } : {}) };
  } catch {
    return null;
  }
}

/** 모든 쪽, 최근 날부터 */
export async function listDiary(): Promise<DiaryPage[]> {
  const raw = await diaryApi.list().catch((): string[] => []);
  return raw.map(parseDiary).filter((p): p is DiaryPage => p !== null).sort((a, b) => b.day.localeCompare(a.day));
}

/** 쪽의 제목: 적은 제목, 없으면 본문의 첫 글 줄(마크다운 표시 없이) */
export function diaryTitle(p: DiaryPage): string {
  const plain = (l: string) => l.replace(/^[\s#>*\-_=`~]+/, "").replace(/[*_`~]/g, "").trim();
  return plain(p.title) || p.text.split("\n").map(plain).find(Boolean) || "";
}

/** 목록에 싣는 최근 쪽 수 */
const LIST_MAX = 30;

/**
 * 네코가 제 일기를 본다(도구 neko.diary, 읽기만 — 사용자 결정 2026-12-09). 날짜가 없으면 최근 쪽들의 날짜·제목, 있으면 그날 글 전부.
 * 날씨는 빼고 낙서는 몇 개인지만(그림은 글로 못 옮긴다). 맥·폰이 같은 일기(맞추는 설정 diary:)
 */
export function diaryText(pages: DiaryPage[], day?: string): string {
  if (!pages.length) return "아직 쓴 일기가 없다";
  if (!day) {
    const shown = pages.slice(0, LIST_MAX);
    return [`일기 ${pages.length}쪽${pages.length > shown.length ? `(최근 ${shown.length}쪽만)` : ""}:`, ...shown.map((p) => `- ${p.day} · ${diaryTitle(p)}`)].join("\n");
  }
  const p = pages.find((x) => x.day === day.trim());
  if (!p) return `${day.trim()} 일기는 없다. 최근 쪽: ${pages.slice(0, 5).map((x) => x.day).join(", ")}`;
  const n = p.doodles?.length ?? 0;
  return [`${p.day} · ${diaryTitle(p)}`, p.text.trim(), ...(n ? [`(낙서 ${n}개)`] : [])].join("\n");
}

/** 그날 쪽을 적는다(같은 날이면 덮는다) */
export async function saveDiary(p: DiaryPage): Promise<void> {
  await settingsApi.set(`${KEY}${p.day}`, JSON.stringify(p));
  appEvents.emit("diaryChanged");
}
