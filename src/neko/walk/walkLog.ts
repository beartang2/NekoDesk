import { settingsApi, walkLogApi, type MapPlace } from "../../api/tauri";
import { walkEnd, walkStart, type LatLon, type TimedPt, type Walk } from "../../lib/walk/walk";
import { roParticle } from "../../lib/hangul";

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
  /** 놀이 선물(끝말잇기)의 첫 낱말 — 대화에 안 붙일 때 사용자가 돌아와 처음 보내는 말로 이어진다(takeWalkOffer) */
  offer?: { game: "wordchain"; word: string; at: number };
}

/** 산책 보고(agent/walk compose)가 기록에 넘기는 것 */
export interface WalkRecordPart {
  note: string;
  learned: string[];
  sources: { title: string; url: string }[];
  ref?: string;
}

/**
 * 대화 대신 기록에(docs/neko-walk-log.md §3). 산책 기록 페이지(neko/WalkLogPage)가 들어가며 켰다(2026-12-06) — 일지는 대화에 안 붙고
 * 산책 기록에서 본다. 끄면 예전처럼 일지가 대화에 붙는다(기록은 어느 쪽이든 쌓인다).
 */
export const WALK_LOG_GATE = { chatless: true };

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
export function walkRecord(
  w: Walk, part: WalkRecordPart, gift: { kind: string; title: string; body: string; url?: string; place?: MapPlace } | null,
  offer?: { game: "wordchain"; word: string; at: number },
): WalkRecord {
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
    ...(offer ? { offer } : {}),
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

/**
 * 돌아왔을 때 대화에 붙일 것(docs/neko-walk-log.md §3). 스위치가 꺼져 있으면 지금처럼 일지 전부(+ 단기기억). 켜면 아무것도 안 붙인다
 * (사용자 2026-12-06: 대화에 뭐 남기지 말고 말풍선으로) — 그때는 walkBubble 을 말풍선으로 띄운다
 */
export function walkChat(r: { content: string; prompt: string }, chatless = WALK_LOG_GATE.chatless): { content: string; prompt?: string } | null {
  return chatless ? null : { content: r.content, ...(r.prompt ? { prompt: r.prompt } : {}) };
}

/** 네코가 한 마디를 못 썼을 때 말풍선 */
export const BACK_LINE = "다녀왔어!";

/** 끝말잇기 선물을 말풍선에 보일 한 줄(대화에 붙던 줄과 같은 꼴) */
export const offerLine = (word: string) => {
  const last = word[word.length - 1];
  return `끝말잇기: "${word}" — "${last}"${roParticle(last)} 시작하는 낱말로 이어 줘`;
};

/** 스위치를 켰을 때 돌아와서 띄우는 말풍선: 네코의 한 마디 + 놀이 선물이 있으면 그 줄 */
export function walkBubble(r: { back: string; offer?: { word: string } }): string {
  return [r.back.trim() || BACK_LINE, r.offer ? offerLine(r.offer.word) : ""].filter(Boolean).join("\n");
}

/** 기록의 끝말잇기 첫 낱말을 받은 기기(이 기기만 — 한 번 받으면 끝) */
const OFFER_USED_KEY = "nekodesk_walk_offer_used";

/**
 * 대화에 메시지가 없을 때의 대기 낱말(스위치를 켰을 때): 가장 최근 산책 기록의 끝말잇기 첫 낱말이 시간 안이고 이 기기에서 아직 안 받았으면
 * 돌려주고 받았다고 적는다 — 돌아와서 처음 보내는 말 한 번에만 이어진다(대화 메시지에 달려 있을 때 "그 뒤에 사용자 말이 없으면"과 같다)
 */
export async function takeWalkOffer(now: number, ttl: number): Promise<{ game: "wordchain"; word: string; at: number } | null> {
  const r = (await listWalkLog())[0];
  const o = r?.offer;
  if (!r || !o || now - o.at >= ttl) return null;
  try {
    if (localStorage.getItem(OFFER_USED_KEY) === r.id) return null;
    localStorage.setItem(OFFER_USED_KEY, r.id);
  } catch { /* 못 적으면 이번에만 */ }
  return o;
}
