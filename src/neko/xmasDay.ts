import type { NekoGiftPlay, NekoGiftSize } from "./engine/neko-engine";
import type { NekoPlacement } from "./nekoStore";
import type { GiftShape } from "./engine/gift-shape";
import type { Wear } from "./wearSlots";
import { BOX, BOX_OPEN, HAT, TREE } from "./xmasShapes";

/**
 * 크리스마스 꾸미기의 때와 자리(사용자 결정 2026-12-17): 12/20~25 산타 모자·작은 트리, 12/24 선물 상자. 날짜는 앱 시간대(lib/time nowInZone).
 * 아무것도 저장하지 않는다 — 트리·상자는 선물 목록에 없는 '가상 물건'이라 decorItems 가 때에 맞춰 얹고(방·거실·마당·빈 방 그림이 다 같은 길),
 * 모자는 입은 것(wearOf)에 머리 칸을 덮어 엔진에 넘긴다. 26일이 되면 목록에서 빠질 뿐 치울 것이 없다. 이 파일은 순수(스토어·API 없음)
 */
export const TREE_ID = "xmas:tree", BOX_ID = "xmas:box";
/** 크리스마스 꾸밈의 물건 번호("xmas:…"): 선물함에 없는 물건이라 옮기지도 '정리'하지도 않는다 */
export const isXmasId = (id: string) => id.startsWith("xmas:");
/** 그해 상자에서 나온 선물의 번호 — 이 선물이 있으면 상자는 이미 열린 것이다(선물은 동기화되니 맥·폰이 한 번만). 개발자 칸이 연 것은 따로(진짜 24일 상자를 쓰지 않게) */
export const boxGiftId = (year: number, dev = false) => (dev ? "xmas-box-dev" : `xmas-box-${year}`);

export interface Season { hat: boolean; tree: boolean; box: boolean; year: number; dev?: boolean }
const OFF: Season = { hat: false, tree: false, box: false, year: 0 };

/** 그날(YYYY-MM-DD)의 꾸밈 */
export function seasonOf(ymd: string): Season {
  const [year, m, d] = ymd.split("-").map(Number);
  const on = m === 12 && d >= 20 && d <= 25;
  return { hat: on, tree: on, box: m === 12 && d === 24, year };
}
/** 개발자 칸이 정한 보기: 날짜와 상관없이 모자·트리 / 상자까지 */
export type SeasonDev = "tree" | "box";
export const devSeason = (dev: SeasonDev, year: number): Season => ({ hat: true, tree: true, box: dev === "box", year, dev: true });
/** 지금 꾸밈의 상자 선물 번호 */
export const boxIdOf = (s: Season) => boxGiftId(s.year, s.dev);

let season: Season = OFF, opening = false;
const subs = new Set<() => void>();
const same = (a: Season, b: Season) => a.hat === b.hat && a.tree === b.tree && a.box === b.box && a.year === b.year && !!a.dev === !!b.dev;
export const getSeason = () => season;
/** 바뀜 표(React useSyncExternalStore 용): 꾸밈·여는 중이 바뀌면 달라진다 */
export const seasonKey = () => `${season.hat ? 1 : 0}${season.tree ? 1 : 0}${season.box ? 1 : 0}${season.year}${season.dev ? 1 : 0}${opening ? 1 : 0}`;
export const isOpening = () => opening;
export function setSeason(next: Season): void {
  if (same(season, next)) return;
  season = next;
  subs.forEach((f) => f());
}
/** 상자를 여는 중(선물을 고르는 동안): 뚜껑이 열린 모습으로 */
export function setOpening(on: boolean): void {
  if (opening === on) return;
  opening = on;
  subs.forEach((f) => f());
}
/** 바뀌면 알린다(꾸밈·여는 중). 부른 쪽이 목록을 다시 넘긴다 */
export function onSeason(fn: () => void): () => void {
  subs.add(fn);
  return () => { subs.delete(fn); };
}

/** 장소별 가로 자리(바닥 비율): 방은 좁아 가운데 쪽, 마당은 오른쪽 끝 가까이 */
const TREE_U: Record<NekoPlacement, number> = { sidebar: 0.96, dock: 0.97, screen: 0.92 };
export const BOX_U: Record<NekoPlacement, number> = { sidebar: 0.52, dock: 0.8, screen: 0.86 };

export interface XmasDecor {
  id: string; shape: GiftShape; play: NekoGiftPlay; size: NekoGiftSize; at: NekoPlacement; surface: "floor"; u: number;
  lastPlayed?: number; scale?: number; frame?: true; rot?: number; t?: number; v?: number;
}
/**
 * 그 장소에 놓일 가상 물건(decorItems 가 선물 뒤에 붙인다). 마당은 주 모니터에만. 상자는 그해 선물이 나왔으면 없다.
 * 트리는 '톡'(bat) — 네코가 곁에서 장식을 친다. 새 규칙은 없다(고르는 건 평소 놀이 그대로)
 */
export function xmasDecor(gifts: { id: string }[], at: NekoPlacement, screen?: { id: string; main: string }): XmasDecor[] {
  const s = season;
  if ((!s.tree && !s.box) || (at === "screen" && screen && screen.id !== screen.main)) return [];
  const out: XmasDecor[] = [];
  if (s.tree) out.push({ id: TREE_ID, shape: TREE, play: "bat", size: "medium", at, surface: "floor", u: TREE_U[at] });
  if (s.box && !gifts.some((g) => g.id === boxIdOf(s))) out.push({ id: BOX_ID, shape: opening ? BOX_OPEN : BOX, play: "sniff", size: "small", at, surface: "floor", u: BOX_U[at] });
  return out;
}

/** 입은 것에 산타 모자를 덮는다(그 기간엔 쓰던 머리 물건도 모자로 바뀐다 — 선물함의 것은 그대로, 26일에 돌아온다) */
export function xmasWear(w: Wear): Wear {
  return season.hat ? { ...w, head: HAT } : w;
}

/** 놓인 물건을 눌렀다(엔진 decorTap·마당 선물 창·빈 방): 상자면 연다. 선물을 고르는 쪽(모델·그림)은 눌렀을 때만 불러온다 */
export function xmasTap(id: string): void {
  if (id === BOX_ID) void import("./xmasBox").then((m) => m.openXmasBox());
}
