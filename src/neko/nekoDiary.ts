import { diaryApi, settingsApi } from "../api/tauri";
import { appEvents } from "../lib/events";
import { DEFAULT_SHAPE, validateShape, type GiftShape } from "./engine/gift-shape";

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
  /** 네코가 그리고 싶을 때만 그린 낙서(선물·가구와 같은 도형 꼴 — 화면이 drawShape 로). 검사를 거친 것만 온다 */
  doodle?: GiftShape;
}

const KEY = "diary:";
const str = (v: unknown) => (typeof v === "string" ? v : "");

export function parseDiary(raw: string): DiaryPage | null {
  try {
    const v = JSON.parse(raw) as Partial<DiaryPage> | null;
    if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(str(v.day)) || !str(v.text).trim()) return null;
    // 망가진 낙서는 버린다(검사가 쓸 만한 도형이 없을 때 주는 기본 조약돌은 낙서가 아니다)
    const doodle = v.doodle ? validateShape(v.doodle) : DEFAULT_SHAPE;
    return { day: str(v.day), title: str(v.title), text: str(v.text), at: str(v.at), ...(doodle !== DEFAULT_SHAPE ? { doodle } : {}) };
  } catch {
    return null;
  }
}

/** 모든 쪽, 최근 날부터 */
export async function listDiary(): Promise<DiaryPage[]> {
  const raw = await diaryApi.list().catch((): string[] => []);
  return raw.map(parseDiary).filter((p): p is DiaryPage => p !== null).sort((a, b) => b.day.localeCompare(a.day));
}

/** 그날 쪽을 적는다(같은 날이면 덮는다) */
export async function saveDiary(p: DiaryPage): Promise<void> {
  await settingsApi.set(`${KEY}${p.day}`, JSON.stringify(p));
  appEvents.emit("diaryChanged");
}
