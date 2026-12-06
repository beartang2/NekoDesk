import { settingsApi, walkLogApi, type MapPlace } from "../api/tauri";
import { walkEnd, walkStart, type LatLon, type TimedPt, type Walk } from "../lib/walk";

/**
 * 산책 기록(docs/neko-walk-log.md). 산책 한 번 = 맞추는 설정 키 하나(`walk:<id>`) — 맥·폰이 같이 보고, 서버로는 암호문으로 한 건씩 간다.
 * 칸은 산책 기록 페이지(docs/neko-menu.md §5.5)가 쓰는 꼴 그대로. 지도 칸은 lib/walk 의 Walk 와 같은 이름이라 WalkMap 에 그대로 넘긴다.
 * 내부 값(출발 전 상태·게이지)·단기기억 글·조사 원문·기억에서 꺼낸 재료는 싣지 않는다.
 */

export interface WalkRecordGift {
  /** 선물 종류(agent/walk 의 GiftKind) */
  kind: string;
  title: string;
  body: string;
  /** 읽을거리 */
  url?: string;
  /** 들어간 곳: 선물함 선물 id(주운 것·기념품·만든 프로그램) 또는 가구 id. 그림·쪽지·놀이는 없다 */
  ref?: string;
}

export interface WalkRecord {
  /** 출발 시각(ms)으로 만든다 — 같은 산책은 기기가 달라도 같은 id */
  id: string;
  start: number;
  end: number;
  home: LatLon | null;
  onMap: boolean;
  places: MapPlace[];
  /** 걸은 길(솎은 것) */
  path: TimedPt[];
  pin?: MapPlace;
  /** 일지 — 네코가 쓴 글 그대로(선물 줄은 없다) */
  note: string;
  /** 알아온 것 — 한 줄씩 */
  learned: string[];
  /** 출처(http·https 만) */
  sources: { title: string; url: string }[];
  gift: WalkRecordGift | null;
}

/** 산책 보고(agent/walk compose)가 기록에 넘기는 것 */
export interface WalkRecordPart {
  note: string;
  learned: string[];
  sources: { title: string; url: string }[];
  ref?: string;
}

/**
 * 대화 대신 기록에(docs/neko-walk-log.md §3) — 산책 기록 페이지가 들어가는 커밋에서 켠다. 꺼 두면 지금처럼 일지가 대화에 붙고,
 * 기록은 뒤에서 같이 쌓인다(사용자에게 달라지는 것 없음).
 */
export const WALK_LOG_GATE = { chatless: false };

/** 남기는 기록 수(사용자가 고를 것 §8-3 — 추천 100). 넘치면 오래된 것부터 지운다(지움도 다른 기기로 간다) */
export const WALK_LOG_MAX = 100;
/** 저장하는 길의 점 수 */
const PATH_MAX = 120;
const SOURCES_MAX = 5;
export const walkKey = (id: string) => `walk:${id}`;

/** 길을 max 점 안으로 고르게 솎는다(처음·끝은 남긴다) */
export function thinPath(path: TimedPt[], max = PATH_MAX): TimedPt[] {
  if (path.length <= max) return path;
  const step = (path.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => path[Math.round(i * step)]);
}

/** 글 속 http·https 주소(조사 글 원문은 안 남기고 주소만) */
export function findUrls(text: string): { title: string; url: string }[] {
  return httpSources([...(text.match(/https?:\/\/[^\s)\]>"'`]+/g) ?? [])].map((url) => ({ title: "", url })));
}

/** http·https 만, 같은 주소는 한 번, SOURCES_MAX 개. 제목이 없으면 주소의 호스트 */
export function httpSources(list: { title?: string; url: string }[]): { title: string; url: string }[] {
  const out: { title: string; url: string }[] = [];
  for (const s of list) {
    let u: URL;
    try { u = new URL(s.url.replace(/[.,;:!?]+$/, "")); } catch { continue; }
    if ((u.protocol !== "http:" && u.protocol !== "https:") || out.some((x) => x.url === u.href)) continue;
    out.push({ title: s.title?.trim() || u.hostname, url: u.href });
    if (out.length >= SOURCES_MAX) break;
  }
  return out;
}

/** 다녀온 산책(Walk)과 보고에서 기록 한 건 */
export function walkRecord(w: Walk, part: WalkRecordPart, gift: { kind: string; title: string; body: string; url?: string; place?: MapPlace } | null): WalkRecord {
  const start = walkStart(w);
  return {
    id: String(start),
    start,
    end: walkEnd(w),
    home: w.home,
    onMap: w.onMap,
    places: w.places,
    path: thinPath(w.path),
    ...(gift?.place ? { pin: gift.place } : w.pin ? { pin: w.pin } : {}),
    note: part.note,
    learned: part.learned,
    sources: httpSources(part.sources),
    gift: gift ? { kind: gift.kind, title: gift.title, body: gift.body, ...(gift.url ? { url: gift.url } : {}), ...(part.ref ? { ref: part.ref } : {}) } : null,
  };
}

function parse(raw: string): WalkRecord | null {
  try {
    const v = JSON.parse(raw) as WalkRecord;
    return v && typeof v.id === "string" && Number.isFinite(v.start) && Array.isArray(v.path) ? v : null;
  } catch {
    return null;
  }
}

/** 산책 기록 전부, 최신순(산책 기록 페이지·walk.log 도구가 읽는다) */
export async function listWalkLog(): Promise<WalkRecord[]> {
  const raw = await walkLogApi.list().catch((): string[] => []);
  return raw.map(parse).filter((r): r is WalkRecord => r !== null).sort((a, b) => b.start - a.start);
}

/** 기록 한 건을 적고, 상한을 넘으면 오래된 것부터 지운다 */
export async function addWalkRecord(rec: WalkRecord): Promise<void> {
  await settingsApi.set(walkKey(rec.id), JSON.stringify(rec));
  const all = await listWalkLog();
  for (const old of all.slice(WALK_LOG_MAX)) await walkLogApi.remove(walkKey(old.id)).catch(() => {});
}

const hm = (ms: number) => new Date(ms).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false });
const day = (ms: number) => {
  const d = new Date(ms);
  return `${d.getMonth() + 1}/${d.getDate()}(${d.toLocaleDateString("ko-KR", { weekday: "short" })})`;
};

/** 도구 walk.log 의 결과 글: 기록마다 언제·들른 곳·일지·알아온 것·선물과 기록 링크. 지도 좌표·길은 안 준다 */
export function walkLogText(list: WalkRecord[]): string {
  if (!list.length) return "산책 기록이 아직 없어.";
  return list.map((r) => [
    `${day(r.start)} ${hm(r.start)}–${hm(r.end)}${r.places.length ? ` · 들른 곳: ${r.places.map((p) => p.name).join(", ")}` : ""} · 기록: #walk:${r.id}`,
    r.note && `일지: ${r.note}`,
    r.learned.length ? `알아온 것:\n${r.learned.map((l) => `- ${l}`).join("\n")}` : "",
    r.gift ? `선물(${r.gift.kind}): ${r.gift.title}${r.gift.body ? ` — ${r.gift.body}` : ""}` : "",
  ].filter(Boolean).join("\n")).join("\n\n");
}
