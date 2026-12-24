import type { NekoGiftPlay, NekoGiftSize } from "./engine/neko-engine";
import type { NekoPlacement } from "./nekoStore";
import type { GiftShape } from "./engine/gift-shape";
import type { Wear } from "./look/wearSlots";
import { IS_PHONE } from "../lib/platform";
import { BOX, BOX_K, BOX_OPEN, BOX_POP, BOX_UNTIE, HAT, TREE, TREE_ORNAMENTS, still, treeUpTo } from "./xmasShapes";

/**
 * 크리스마스 꾸미기의 때와 자리(사용자 결정 2026-12-17): 12/20~25 산타 모자·작은 트리, 12/24 선물 상자. 날짜는 앱 시간대(lib/time nowInZone).
 * 아무것도 저장하지 않는다 — 트리·상자는 선물 목록에 없는 '가상 물건'이라 decorItems 가 때에 맞춰 얹고(방·거실·마당·빈 방 그림이 다 같은 길),
 * 모자는 입은 것(wearOf)에 머리 칸을 덮어 엔진에 넘긴다. 26일이 되면 목록에서 빠질 뿐 치울 것이 없다. 이 파일은 순수(스토어·API 없음)
 */
export const TREE_ID = "xmas:tree", BOX_ID = "xmas:box", HAT_ID = "xmas:hat";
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

let season: Season = OFF, openStage: 0 | 1 | 2 | 3 = 0;
const subs = new Set<() => void>();
const same = (a: Season, b: Season) => a.hat === b.hat && a.tree === b.tree && a.box === b.box && a.year === b.year && !!a.dev === !!b.dev;
export const getSeason = () => season;
/** 바뀜 표(React useSyncExternalStore 용): 꾸밈·여는 중이 바뀌면 달라진다 */
export const seasonKey = () => `${season.hat ? 1 : 0}${season.tree ? 1 : 0}${season.box ? 1 : 0}${season.year}${season.dev ? 1 : 0}${openStage}${spotsRev}${made.size}${treeK === Infinity ? "x" : treeK}`;
export const isOpening = () => openStage > 0;
export function setSeason(next: Season): void {
  if (same(season, next)) return;
  season = next;
  subs.forEach((f) => f());
}
/** 상자를 여는 중: 1 = 리본이 풀린다, 2 = 뚜껑이 솟는다, 3 = 뚜껑이 비스듬히 열려 선물을 고르는 동안, 0 = 닫힘 */
export function setOpenStage(n: 0 | 1 | 2 | 3): void {
  if (openStage === n) return;
  openStage = n;
  subs.forEach((f) => f());
}
export const setOpening = (on: boolean) => setOpenStage(on ? 3 : 0);
/** 방금 상자에서 나온 선물 번호: 그 물건은 위로 튀어 올랐다 떨어지며 나온다(엔진 hop). 잠깐만 */
let hopId: string | null = null;
export function hopGift(id: string): void { hopId = id; setTimeout(() => { if (hopId === id) hopId = null; }, 3000); }
export const isHop = (id: string) => hopId === id;
/** 바뀌면 알린다(꾸밈·여는 중). 부른 쪽이 목록을 다시 넘긴다 */
export function onSeason(fn: () => void): () => void {
  subs.add(fn);
  return () => { subs.delete(fn); };
}

/**
 * 장소별 처음 가로 자리(바닥 비율). 방·거실 오른쪽 구석은 장난감 바구니와 거기서 안쪽으로 기운 낚싯대 자리(폭 80·S — 엔진 basketAt·restTip)라 비워 둔다:
 * 방은 좁아 트리를 왼쪽 벽 쪽에, 거실은 바구니 왼쪽에 — 가장 좁은 폭(방 160, 폰 거실 375)에서도 트리·상자·바구니가 안 겹친다. 마당은 바구니가 없어 오른쪽 끝 가까이. 사용자가 끌어 옮기면(moveXmas) 그 자리를 이 기기에 기억한다 —
 * 선물함에 없는 물건이라 선물의 place() 가 아니라 여기에 적는다. 그해 것만(26일이 지나 내년엔 처음 자리부터)
 */
const DEFAULT_U: Record<string, Record<NekoPlacement, number>> = {
  [TREE_ID]: { sidebar: 0.1, dock: 0.72, screen: 0.92 },
  [BOX_ID]: { sidebar: 0.52, dock: 0.5, screen: 0.86 },
};
const SPOTS_KEY = "neko_xmas_spots", HOME_KEY = "neko_xmas_home";
const readMap = <T,>(key: string): Record<string, T> => {
  try { const v = JSON.parse(localStorage.getItem(key) ?? "{}"); return v && typeof v === "object" ? v : {}; } catch { return {}; }
};
let spots = readMap<number>(SPOTS_KEY), homes = readMap<string>(HOME_KEY), spotsRev = 0;
const spotKey = (id: string, at: string, year: number) => `${year}:${id}@${at}`;
/**
 * 마당의 모니터(사용자 2026-12-21: 트리·눈사람도 선물처럼 모니터에 붙고 끌어서 옮긴다): 모니터마다 자리를 따로 기억하고(`…@screen:<모니터 id>`),
 * 어느 모니터에 놓였나(homes)도 적는다. 한 번도 안 옮겼으면 주 모니터. 예전 저장값(`…@screen`, 모니터를 안 가리던 때)은 주 모니터 자리로 읽어 이어 쓴다
 */
export interface XmasScreen { id: string; main: string; known?: readonly string[] }
const homeKey = (id: string, year: number) => `${year}:${id}`;
/** 마당에서 그 물건이 놓인 모니터: 적은 곳(꽂혀 있을 때만), 아니면 주 모니터 */
export function xmasScreen(id: string, screen: Pick<XmasScreen, "main" | "known">): string {
  const h = homes[homeKey(id, season.year)];
  return typeof h === "string" && (!screen.known || screen.known.includes(h)) ? h : screen.main;
}
/** 적어 둔 모니터(꽂혀 있는지는 안 본다 — 선물의 placed.screen 처럼 쓰면 빠진 모니터는 주 모니터에 보인다). 안 옮겼으면 undefined */
export const xmasHome = (id: string): string | undefined => (typeof homes[homeKey(id, season.year)] === "string" ? homes[homeKey(id, season.year)] : undefined);
const clampU = (u: unknown): number | undefined => (typeof u === "number" && Number.isFinite(u) ? Math.min(1, Math.max(0, u)) : undefined);
/** 그 물건의 지금 가로 자리(바닥 비율). 마당이면 screen(그 모니터 + 주 모니터)을 줘서 그 모니터의 자리를 읽는다 */
export function xmasU(id: string, at: NekoPlacement, screen?: Pick<XmasScreen, "id" | "main">): number {
  const u = at === "screen" && screen
    ? clampU(spots[spotKey(id, `screen:${screen.id}`, season.year)]) ?? (screen.id === screen.main ? clampU(spots[spotKey(id, at, season.year)]) : undefined)
    : clampU(spots[spotKey(id, at, season.year)]);
  return u ?? DEFAULT_U[id]?.[at] ?? 0.5;
}
/** 끌어 옮겼다: 바닥 위 그 자리로(면이 벽이든 어디든 u 만 쓴다). 마당이면 screen = 놓인 모니터 — 그 모니터로 옮겨 가고 거기서 보인다 */
export function moveXmas(id: string, at: NekoPlacement, u: number, screen?: string): void {
  if (!isXmasId(id) || !Number.isFinite(u)) return;
  const c = Math.min(1, Math.max(0, u));
  if (at === "screen" && screen) {
    spots = { ...spots, [spotKey(id, `screen:${screen}`, season.year)]: c };
    homes = { ...homes, [homeKey(id, season.year)]: screen };
    try { localStorage.setItem(HOME_KEY, JSON.stringify(homes)); } catch { /* 저장 못 해도 이번엔 옮겨진다 */ }
  } else spots = { ...spots, [spotKey(id, at, season.year)]: c };
  spotsRev++;
  try { localStorage.setItem(SPOTS_KEY, JSON.stringify(spots)); } catch { /* 저장 못 해도 이번엔 옮겨진다 */ }
  subs.forEach((f) => f());
}
/** 시험 전용 */
export function __resetXmasSpots(): void { spots = {}; homes = {}; spotsRev = 0; try { localStorage.removeItem(SPOTS_KEY); localStorage.removeItem(HOME_KEY); } catch { /* */ } }

export interface XmasDecor {
  id: string; shape: GiftShape; play: NekoGiftPlay; size: NekoGiftSize; at: NekoPlacement; surface: "floor"; u: number;
  lastPlayed?: number; scale?: number; frame?: true; rot?: number; t?: number; v?: number; bring?: true;
}

/**
 * 생기는 연출(사용자 지시 2026-12-17): 처음 생길 땐 네코가 물어 와 내려놓고(엔진 aim bring), 트리는 장식을 하나씩 단다. 이 기기에서 그해 그 물건이 '만들어졌다'(made)고
 * 적히기 전까지는 엔진에만 bring 물건으로 넘기고(안 보인다 — 네코가 물고 들어와 내려놓을 때까지) 선물 창·빈 방엔 안 보인다. 꺼 두면(기본 — 시험·연출 없는 곳)
 * 처음부터 보인다. 켜는 곳은 startXmas(xmasClock). 못 시작하면(고양이가 없다·바쁘다) 호스트가 일정 시간 뒤 그냥 보이게 한다(xmasPlay)
 */
const MADE_KEY = "neko_xmas_made";
const readMade = (): Set<string> => { try { const v = JSON.parse(localStorage.getItem(MADE_KEY) ?? "[]"); return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []); } catch { return new Set(); } };
let made = readMade(), arrival = false, treeK = Infinity;
const madeKey = (id: string) => `${season.dev ? "dev:" : ""}${season.year}:${id}`; // 개발자 칸이 본 것은 따로(진짜 연출을 쓰지 않게)
const saveMade = () => { try { localStorage.setItem(MADE_KEY, JSON.stringify([...made])); } catch { /* 못 적어도 이번 실행에선 만들어진 것 */ } };
export const setArrival = (on: boolean) => { arrival = on; };
export const arrivalOn = () => arrival;
const isMade = (id: string) => !arrival || made.has(madeKey(id));
export function markMade(id: string): void { made = new Set(made).add(madeKey(id)); saveMade(); subs.forEach((f) => f()); }
/** 개발자 칸 '생기는 연출 다시': 그해 것을 안 만든 것으로 되돌린다 */
export function clearMade(): void { const pre = `${season.dev ? "dev:" : ""}${season.year}:`; made = new Set([...made].filter((k) => !k.startsWith(pre))); saveMade(); treeK = Infinity; subs.forEach((f) => f()); }
/** 트리에 장식을 k 개까지 달았다(Infinity = 다 단 모습). 장식 수 + 1 이면 별까지 */
export function setTreeK(k: number): void { if (treeK === k) return; treeK = k; subs.forEach((f) => f()); }
export const TREE_STEPS = TREE_ORNAMENTS.length + 1;
/**
 * 그 장소에 놓일 가상 물건(decorItems 가 선물 뒤에 붙인다). 마당은 물건이 놓인 모니터에만(안 옮겼으면 주 모니터). 상자는 그해 선물이 나왔으면 없다.
 * 트리는 '톡'(bat) — 네코가 곁에서 장식을 친다. 새 규칙은 없다(고르는 건 평소 놀이 그대로)
 */
function seasonItems(gifts: { id: string }[], at: NekoPlacement, screen?: XmasScreen): XmasDecor[] {
  const s = season;
  if (!s.tree && !s.box) return [];
  // 마당: 물건마다 놓인 모니터(선물처럼)에서만 보인다 — 한 번도 안 옮겼으면 주 모니터(예전처럼)
  const here = (id: string) => at !== "screen" || !screen || xmasScreen(id, screen) === screen.id;
  const spot = (id: string) => xmasU(id, at, at === "screen" ? screen : undefined);
  const out: XmasDecor[] = [];
  const lite = (x: GiftShape) => (IS_PHONE ? still(x) : x); // 폰은 가볍게: 반짝·살랑 없이
  if (s.tree && here(TREE_ID)) out.push({ id: TREE_ID, shape: lite(treeK === Infinity ? TREE : treeUpTo(treeK)), play: "bat", size: "medium", at, surface: "floor", u: spot(TREE_ID) });
  if (s.box && !gifts.some((g) => g.id === boxIdOf(s)) && here(BOX_ID)) out.push({ id: BOX_ID, shape: lite(openStage === 1 ? BOX_UNTIE : openStage === 2 ? BOX_POP : openStage === 3 ? BOX_OPEN : BOX), play: "sniff", size: "small", scale: BOX_K, at, surface: "floor", u: spot(BOX_ID) }); // scale: 칸 맞춤(fit)으로 넓어진 칸만큼 키워 닫힌 상자는 예전 크기 그대로
  return out;
}
/** 이 장소에 놓인(이미 만들어진) 물건 — decorItems 가 선물 뒤에 붙인다 */
export const xmasDecor = (gifts: { id: string }[], at: NekoPlacement, screen?: XmasScreen): XmasDecor[] => seasonItems(gifts, at, screen).filter((d) => isMade(d.id));
/** 아직 안 만들어진 물건(엔진에만 — 네코가 물고 들어와 내려놓는다). 맨 트리 모양으로 */
export const xmasBringing = (gifts: { id: string }[], at: NekoPlacement, screen?: XmasScreen): XmasDecor[] =>
  seasonItems(gifts, at, screen).filter((d) => !isMade(d.id)).map((d) => ({ ...d, bring: true as const, ...(d.id === TREE_ID ? { shape: IS_PHONE ? still(treeUpTo(0)) : treeUpTo(0) } : {}) }));
/** 아직 안 만들어진 물건 번호(그릴 차례대로: 트리 → 상자) */
export const pendingIds = (gifts: { id: string }[]): string[] => [...(season.hat && !isMade(HAT_ID) ? [HAT_ID] : []), ...seasonItems(gifts, "dock").filter((d) => !isMade(d.id)).map((d) => d.id)];

/** 입은 것에 산타 모자를 덮는다(그 기간엔 쓰던 머리 물건도 모자로 바뀐다 — 선물함의 것은 그대로, 26일에 돌아온다) */
export function xmasWear(w: Wear): Wear {
  return season.hat && isMade(HAT_ID) ? { ...w, head: { shape: HAT, fx: true } } : w; // fx: 쓸 때 툭 얹히고 걸음 따라 달랑·벗으면 쏙(엔진)
}

/** 놓인 물건을 눌렀다(엔진 decorTap·마당 선물 창·빈 방): 상자면 연다. 선물을 고르는 쪽(모델·그림)은 눌렀을 때만 불러온다 */
export function xmasTap(id: string): void {
  if (id === BOX_ID) void import("./xmasBox").then((m) => m.openXmasBox());
}
