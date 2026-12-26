import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";
import { giftsApi, settingsApi } from "../api/tauri";
import { validateShape, type GiftShape } from "./engine/gift-shape";
import type { NekoDecorSpot, NekoGiftPlay, NekoGiftSize } from "./engine/neko-engine";
import { clampScale, decorDims, decorK, hungSpot, normRot, spotOf, type DecorGeom } from "./engine/decor-draw";
import { stageS } from "./engine/stage-scale";
import { cleanShownText } from "../lib/replyTags";
import { useNekoStore, type NekoPlacement } from "./nekoStore";
import { giftFeedback } from "./confidence";
import { GARMENT_SLOTS, WEAR_CUT_SLOTS, isWearCut, type WearCut } from "./look/wearSlots";
import { isHop, isXmasId, moveXmas, xmasDecor } from "./xmasDay";

/**
 * 선물함: 네코가 산책에서 주워 온 물건(설계 docs/neko-gifts.md §3·§4).
 *
 * settings DB 키 하나에 JSON 배열로 둔다 — 많아야 100개라 테이블을 따로 만들 일이 아니다. 저장은 선물 하나씩
 * (giftsApi)이고 백엔드가 배열에 합친다 — 다른 기기에서 막 온 선물을 이 창이 못 본 채 덮지 않게(docs/neko-sync.md). 놓인 자리는 장소
 * (방·거실·마당 = 네코 자리) + 그 무대 안의 면과 비율(u: 무대 폭 비율)이다. 장소마다 놓을 수 있는 크기가 다르다.
 */

const KEY = "neko_gifts";
const PLAY_FEEDBACK_MS = 6 * 3_600_000;
export const MAX_GIFTS = 100;
/**
 * 액자를 걸 높이(벽 v 비율). 마당은 벽이 없고 화면 전체 높이라 0.6 이면 화면 한가운데 손톱만 하게 떠 다른 창에
 * 가려 안 보였다 — 고양이 머리 조금 위(바닥에서 화면 높이의 13%쯤, 1080 모니터면 120px 남짓)에 건다
 */
const FRAME_V: Record<NekoPlacement, number> = { sidebar: 0.6, dock: 0.6, screen: 0.13 };
/** 큰 물건 전용(scratch·lean·hide)도 넣는다 — 엔진이 크기에 안 맞는 놀이는 바꿔 논다 */
export const PLAYS: NekoGiftPlay[] = ["roll", "bat", "sniff", "sit_on", "carry", "scratch", "lean", "hide"];
export const GIFT_SIZES: NekoGiftSize[] = ["small", "medium", "large"];

/** 장소 = 네코 자리. 사이드바는 방, 채팅 바 아래는 거실, 모니터 화면은 마당 */
export const PLACE_NAME: Record<NekoPlacement, string> = { sidebar: "방", dock: "거실", screen: "마당" };
/** 산책 나가 있는 동안 '있는 곳' 글 — 자리 설정(방·거실·마당)은 산책 중에 지금 있는 곳이 아니다(neko.self·neko.look) */
export const AWAY_PLACE = "산책 나가 있어서 방·거실·마당 어디에도 없음";
/** 크기로 자리를 막지 않는다(사용자 확정, 0.1.16) — 어디든 놓고, 너무 크면 그 자리 상한(decor-draw capPx)으로 그린다 */
/** 장소가 생기기 전에 놓인 것(예전 데이터): 그때 규칙대로 그 크기가 들어가던 가장 작은 장소로 */
const legacyPlace = (size?: NekoGiftSize): NekoPlacement => (size === "small" ? "sidebar" : size === "large" ? "screen" : "dock");

/**
 * 사용자 배율이 이 장소에서 상한에 걸리나(선물함 안내 '이 자리에선 최대 크기로 보여요'). 상한은 실제 무대 크기에 달려 있어
 * 무대 설정(높이·마당 고양이 크기)으로 어림한다 — 엔진과 몇 % 다를 수 있다
 */
export function scaleCapped(g: NekoGift, at: NekoPlacement): boolean {
  const st = useNekoStore.getState().stage;
  const floorY = (at === "sidebar" ? st.sidebarH : at === "dock" ? st.dockH : 1000) - 6;
  const S = at === "screen" ? st.screenScale : stageS(Infinity, floorY, at); // 폭은 모른다 — 높이로만(방 82%, 폰 거실 70%, 맥 거실은 기본 높이에서 멈춤)
  return decorK(validateShape(g.shape), g.size, g.scale, at, { floorY, S }).capped;
}

/**
 * 무대의 한 점(x, y: 무대 px, 커서 = 물건 가운데쯤)에 떨어뜨린 선물의 자리. 선물함에서 끌어 놓을 때(giftDrop)와 마당 다른 모니터로
 * 끌어 옮길 때(remoteNeko). 바닥 가까이면 바닥, 높이면 벽(spotOf). 이 두 길은 걸기 링(무대 안에서 들고 가만히 있기)을 못 쓴다 — 그래서
 * 물건이 흔히 있는 면으로 둔다: 액자는 벽(바닥 가까이 놓아도 벽 맨 아래), 그 밖의 것은 벽 자리가 와도 place 가 같은 가로 자리 바닥으로 내린다
 * (place 의 hang 을 안 준다). 벽에 거는 건 무대에서 끌어서 한다
 */
export function dropSpot(g: NekoGift, at: NekoPlacement, x: number, y: number, geom: DecorGeom): NekoDecorSpot {
  const shape = validateShape(g.shape), { w, h } = decorDims(shape, decorK(shape, g.size, g.scale, at, geom).k, geom.S);
  const s = spotOf(x, y + h / 2, h, geom);
  return hungSpot(g.frame && s.surface === "floor" ? { surface: "wall", u: s.u, v: 0 } : s, h, geom, w, at); // 벽이면 창을 비킨 자리
}

/** 마당 판(모니터 폭·바닥 px)의 자리 계산 값. 배율은 마당 고양이 크기(엔진처럼 0.35~1.4) */
export const yardGeom = (W: number, floorY: number): DecorGeom =>
  ({ W, floorY, S: Math.min(1.4, Math.max(0.35, useNekoStore.getState().stage.screenScale)) });

/**
 * 놓인 자리: 장소(at) + 그 무대 안 자리. 바닥: u = 무대 폭(양끝 여백 제외) 비율. 벽: u 와 v = 바닥 위 쓸 수 있는 높이 비율. 모두 0~1.
 * screen: 마당(at "screen")에서 놓인 모니터(CGDisplay UUID). 없으면 주 모니터다(예전에 놓은 것). 그 모니터가 빠져 있으면
 * 값은 그대로 두고 주 모니터에 보여 준다 — 다시 꽂으면 제자리로 돌아간다
 */
/**
 * t = 놓은 때(ms, 액자만): 겹치면 나중에 놓은 액자가 위(engine/decor-draw byPlaced).
 * r = 복셀 방에서 45도씩 돌린 수 1~7(방·거실의 바닥·가구 윗면만, 액자 빼고. 안 돌렸으면 칸이 없다). 2D 기울기 rot 과 다른 칸이다
 */
export type GiftPlacement = NekoDecorSpot & { at: NekoPlacement; screen?: string; t?: number; r?: number };

/** 마당 모니터: 지금 모니터(id), 주 모니터(main), 꽂혀 있는 모니터들(known) */
export interface ScreenPick { id: string; main: string; known: readonly string[] }
/** 놓인 모니터가 빠져 있거나 정해지지 않았으면 주 모니터 */
export const shownScreen = (p: GiftPlacement, s: Pick<ScreenPick, "main" | "known">): string =>
  p.screen && s.known.includes(p.screen) ? p.screen : s.main;

export interface NekoGift {
  id: string;
  /** ISO 시각 */
  at: string;
  title: string;
  body: string;
  shape: GiftShape;
  /** 네코가 이걸로 노는 방식(산책 머리가 고름). 없으면 엔진이 모양으로 짐작 */
  play?: NekoGiftPlay;
  /** 실제 물건 크기(무대·입에서 그리는 크기). 없으면 medium. 선물함 칸에선 칸에 맞춘다 */
  size?: NekoGiftSize;
  placed?: GiftPlacement;
  /** 네코가 그린 그림 액자(agent/neko-drawing.ts). '놓기'(auto)는 바닥 대신 벽에 건다 */
  frame?: true;
  /** 네코가 마지막으로 갖고 논 때(epoch ms, 엔진 decorPlayed). 오래 안 논 것부터 논다 */
  lastPlayed?: number;
  /** 사용자가 고른 배율(0.5~3, 없으면 1 = 기본 크기). 크기(소·중·대) 위에 곱한다. 자리 상한은 그릴 때 건다(옮기면 다시 커지게) */
  scale?: number;
  /**
   * 네코가 공부해 만든 프로그램(docs/neko-program-gift.md §7). 있으면 무대 물건이 아니다 — 선물함 '실험' 탭에만 보이고(선물 탭은 거른다),
   * 놓을 수 없고(읽을 때 placed 를 버린다), 물건 100개 상한과 따로 센다(PROGRAM_MAX). 실행은 맥에서만(lib/progBox)
   */
  program?: GiftProgram;
  /**
   * 입을 것(docs/neko-wear.md, 사용자 결정 2026-12-11): 산책에서 물어 온 옷·소품. 모양(shape)은 그 자리의 좌표계로 그린 것이다 — 무대
   * 물건이 아니라 놓을 수 없다(읽을 때 placed 를 버린다). 입은 것은 자리마다 wornAt 이 가장 늦은 하나(neko/wear.ts)
   */
  wear?: GiftWear;
}

/** 입을 것의 칸. slot 은 자리 이름(neko/wearSlots). 모르는 자리(새 버전이 더한 자리)는 그대로 두되 입히지 않는다 */
export interface GiftWear {
  slot: string;
  /**
   * 옷 본(윗옷·아랫옷 자리만, 사용자 결정 2026-12-11 — wearSlots WEAR_CUTS). 본이 차지하는 자리(WEAR_CUT_SLOTS)의 첫 자리가 slot 이다 —
   * 전신·치마 달린 옷·특별한 옷은 윗옷 자리에 놓이고 아랫옷 자리도 차지한다. 없으면 그 자리의 기본 본
   */
  cut?: WearCut;
  /** 입은 때(epoch ms). 없으면 안 입었다. 같은 자리에 여럿이면 가장 늦은 것만 입은 것 — 두 기기가 따로 입혀도 하나로 모인다 */
  wornAt?: number;
}

/**
 * 받은 값 → 입을 것 칸. 자리 이름이 없으면 null. 옛 몸(body) 자리는 윗옷 자리의 전신 옷으로 읽는다. 본은 윗옷·아랫옷 자리에서만, 모르는
 * 본은 버리고(그 자리의 기본 본), 본이 놓이는 자리와 slot 이 다르면 본을 따른다
 */
export function parseWear(v: unknown): GiftWear | null {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  let slot = typeof o.slot === "string" ? o.slot.trim().slice(0, 24) : "";
  if (!slot) return null;
  let cut: WearCut | undefined = isWearCut(o.cut) ? o.cut : undefined;
  if (slot === "body") { slot = "top"; cut ??= "full"; }
  if (!(GARMENT_SLOTS as readonly string[]).includes(slot)) cut = undefined;
  if (cut) slot = WEAR_CUT_SLOTS[cut][0];
  const t = o.wornAt;
  return { slot, ...(cut ? { cut } : {}), ...(typeof t === "number" && Number.isFinite(t) && t > 0 ? { wornAt: t } : {}) };
}

/** 프로그램 선물의 칸. 글은 모두 글자로만 보인다(마크다운·HTML 로 그리지 않는다) */
export interface GiftProgram {
  v: 1;
  /** 워커에서 도는 JS(화면에 안 보인다). HTML 실험이면 빈 글 */
  code: string;
  /**
   * 채팅에서 만든 HTML 실험(docs/neko-chat-files.md §2.2, 사용자 결정 2026-12-10): 본문은 맞추는 설정 `proghtml:<선물 id>` 에 따로 있고
   * 격리 보기(lib/expView)로 맥·폰 둘 다 연다. 상자용 JS 실험(code)은 맥에서만 돈다
   */
  html?: true;
  /** WebGL 을 쓰나 */
  gl: boolean;
  /** 공부한 주제 한 줄 */
  topic: string;
  /** 무엇인지 */
  about: string;
  /** 조작 한 줄 */
  how: string;
  /** 무엇을 공부했는지 — 네코가 만들며 적은 글(줄바꿈 있음) */
  study: string;
  /** 실제로 읽은 출처(http·https). title 은 빌 수 있다 */
  sources: { url: string; title: string }[];
  /** 만든 때(ISO) */
  made: string;
}

/** 프로그램 선물 상한 — 물건과 따로 센다. 넘쳐도 지우지 않고, 닿으면 새로 만들지 않는다(§7) */
export const PROGRAM_MAX = 30;
export const PROGRAM_LIMIT = { code: 40_000, topic: 60, about: 300, how: 120, study: 1_200, sources: 8, sourceTitle: 120, url: 2_000 } as const;
/**
 * HTML 실험 본문 상한(UTF-8 바이트). 맞추는 설정 한 건(암호문 base64)이 서버 한 건 1MB 에 들게 — 채팅 파일 카드(하나 1MB)는 메시지
 * 동기화에서 700KB 넘으면 본문이 빠지지만, 실험 본문은 빠지지 않고 폰까지 가야 한다
 */
export const PROG_HTML_MAX = 600_000;
/** HTML 실험 본문 키(Rust db::PROG_HTML_PREFIX) */
export const progHtmlKey = (id: string): string => `proghtml:${id}`;

/** 받은 값(모델·다른 기기·DB) → 프로그램 칸. 코드가 없으면 null. 글은 상한으로 자르고 출처는 http(s) 만 */
export function parseProgram(v: unknown): GiftProgram | null {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const s = (x: unknown, max: number) => (typeof x === "string" ? x.trim().slice(0, max) : "");
  const html = o.html === true;
  const code = !html && typeof o.code === "string" ? o.code : "";
  if (!html && (!code.trim() || code.length > PROGRAM_LIMIT.code)) return null;
  const sources = (Array.isArray(o.sources) ? o.sources : []).flatMap((x) => {
    const r = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    const url = s(r.url, PROGRAM_LIMIT.url);
    return /^https?:\/\/[^\s]+$/i.test(url) ? [{ url, title: s(r.title, PROGRAM_LIMIT.sourceTitle) }] : [];
  }).slice(0, PROGRAM_LIMIT.sources);
  const made = s(o.made, 40);
  return {
    v: 1, code, gl: !html && o.gl === true, ...(html ? { html: true as const } : {}),
    topic: s(o.topic, PROGRAM_LIMIT.topic), about: s(o.about, PROGRAM_LIMIT.about), how: s(o.how, PROGRAM_LIMIT.how), study: s(o.study, PROGRAM_LIMIT.study),
    sources, made: Number.isNaN(Date.parse(made)) ? "" : made,
  };
}

/** 실험 탭 목록: 프로그램 선물만, 최신순. 새 배열이라 selector 안이 아니라 useMemo 로 부른다 */
export const programGifts = (gifts: NekoGift[]): NekoGift[] =>
  gifts.filter((g) => g.program).sort((a, b) => b.at.localeCompare(a.at));

/** 그 장소에 놓인 것을 엔진 setDecor 모양으로. 마당은 screen 을 주면 그 모니터에 보이는 것만(없으면 모니터를 안 가린다) */
export function decorItems(gifts: NekoGift[], at: NekoPlacement, screen?: ScreenPick) {
  const own = gifts.flatMap((g) => {
    if (g.placed?.at !== at) return [];
    if (at === "screen" && screen && shownScreen(g.placed, screen) !== screen.id) return [];
    const { at: _at, screen: _scr, ...spot } = g.placed;
    return [{ id: g.id, shape: g.shape, play: g.play, size: g.size, lastPlayed: g.lastPlayed, scale: g.scale, at, ...(g.frame ? { frame: true } : {}), ...(isHop(g.id) ? { hop: true } : {}), ...spot }];
  });
  return [...own, ...xmasDecor(gifts, at, screen)]; // 크리스마스 트리·상자(때가 아니면 없다 — xmasDay)
}

/**
 * 넘치면 놓이지 않은 것 중 오래된 것부터 뺀다. 놓인 것·입은 것은 사용자(네코)가 고른 것이라 남긴다. 프로그램은 세지도 빼지도 않는다(따로 센다)
 */
export function capGifts(list: NekoGift[], max = MAX_GIFTS): NekoGift[] {
  const out = list.slice();
  for (let n = out.filter((g) => !g.program).length; n > max; n--) {
    const i = out.findIndex((g) => !g.program && !g.placed && !g.wear?.wornAt);
    out.splice(i >= 0 ? i : out.findIndex((g) => !g.program), 1);
  }
  return out;
}

/** 이미 놓인 것들과 가장 멀리 떨어진 자리(0~1). 처음이면 가운데 조금 옆. */
export function freeSpot(placed: number[]): number {
  if (!placed.length) return 0.35;
  const xs = [...placed].sort((a, b) => a - b), cands = [0, 1, ...xs.slice(1).map((x, i) => (x + xs[i]) / 2)];
  const gap = (u: number) => Math.min(...xs.map((x) => Math.abs(x - u)));
  return cands.reduce((best, u) => (gap(u) > gap(best) ? u : best), cands[0]);
}

interface GiftStore {
  gifts: NekoGift[];
  loaded: boolean;
  load: () => Promise<void>;
  /** DB 를 다시 읽어 바꾼다(다른 기기에서 선물이 오거나 빠졌을 때, sync-changed). 이 창에서 방금 바꾼 칸·끄는 중인 크기는 지금 값(mergeLoaded) */
  reload: () => Promise<void>;
  /** 모양은 받은 그대로 넘겨도 된다(여기서 검사한다) */
  /** program 을 주면 프로그램 선물(검사해서 안 맞으면 넣지 않는다). 모양·놀이·크기·자리는 버린다 */
  /** wear 를 주면 입을 것(검사해서 안 맞으면 보통 선물). 놀이·크기·자리는 버린다 */
  add: (g: Omit<NekoGift, "id" | "at" | "shape" | "play" | "size" | "program" | "wear"> & Partial<Pick<NekoGift, "id" | "at">> & { shape: unknown; play?: unknown; size?: unknown; program?: unknown; wear?: unknown }) => void;
  /**
   * 장소 at 의 그 자리에 놓는다("auto" 면 그 장소 바닥의 빈 곳). at 을 안 주면 놓여 있던 장소 그대로(무대 안에서
   * 끌어 옮길 때). 다른 장소를 주면 그리로 옮긴다. 그 장소에 안 맞는 크기면 아무것도 안 한다. null 이면 치운다(선물함으로)
   * screen: 마당의 모니터. 안 주면 놓여 있던 모니터 그대로(처음 놓는 거면 주 모니터 = 없음). 마당이 아니면 버린다
   * hang: 벽 자리를 그대로 건다 — 무대에서 들고 가만히 있어 걸기 링이 다 찼을 때(엔진·빈 방·마당 선물 창). 안 주면 액자만 벽에 걸고
   *       그 밖의 것은 같은 가로 자리의 바닥에 놓는다(선물함에서 끌어 놓기·다른 모니터로 옮기기 — 링을 못 쓰는 길)
   */
  place: (id: string, spot: (NekoDecorSpot & { r?: number }) | "auto" | null, at?: NekoPlacement, screen?: string, hang?: boolean) => void;
  remove: (id: string) => void;
  /** 입을 것의 입은 때를 적는다(null 이면 벗김). 자리마다 하나는 neko/wear.ts 가 맞춘다. 입을 것이 아니면 아무것도 안 한다 */
  setWorn: (id: string, wornAt: number | null) => void;
  /** 네코가 갖고 놀았다(엔진 decorPlayed) */
  played: (id: string, at: number) => void;
  /**
   * 배율을 바꾼다(0.5~3 으로 묶고 1 이면 칸을 뺀다). save=false 면 메모리만(선물함 슬라이더를 끄는 동안 — 창 동기화로 무대가
   * 바로 바뀐다), true 면 저장(놓을 때 한 번)
   */
  resize: (id: string, scale: number, save: boolean) => void;
}

/**
 * 저장할 자리(옛 버전 호환). 액자 아닌 것을 벽에 건 자리는 바닥 자리 + 걸린 높이(hang = v)로 적는다: 0.1.24~0.1.39 는 "액자만 벽에 건다"
 * 여서 액자 아닌 것의 벽 자리를 읽으면 바닥으로 내려 다시 저장했다 — 그대로 적으면 그 버전 기기가 켜질 때마다 걸어 둔 것이 내려온다.
 * 그 버전들은 바닥 자리(u)만 읽고 모르는 칸(hang)은 건드리지 않아서, 거기선 바닥에 놓인 것으로 보이고 값은 남는다(그 기기에서 옮기면
 * 그 자리가 된다). 액자의 벽 자리는 예전 그대로다(옛 버전도 액자는 벽에 건다)
 */
type StoredPlacement = GiftPlacement | ({ surface: "floor"; u: number; hang: number } & Pick<GiftPlacement, "at" | "screen">);
const storedPlaced = (g: Pick<NekoGift, "frame">, p: GiftPlacement | null): StoredPlacement | null =>
  p && p.surface === "wall" && !g.frame ? { surface: "floor", u: p.u, hang: p.v, at: p.at, ...(p.screen ? { screen: p.screen } : {}) } : p;
/** 앞뒤 자리(복셀 방): 새 자리가 안 정했으면(2D 에서 옮겼거나 네코가 굴렸다) 있던 앞뒤를 그대로 */
const deep = (s: NekoDecorSpot, was?: GiftPlacement): { z?: number } => { const z = "z" in s && s.z != null ? s.z : was && "z" in was ? was.z : undefined; return typeof z === "number" && Number.isFinite(z) ? { z: Math.round(Math.min(1, Math.max(0, z)) * 1000) / 1000 } : {}; };
/** 돌린 수(복셀 방): 새 자리가 안 정했으면 있던 그대로, 0 이면 칸을 안 둔다 */
const isTurn = (r: unknown): r is number => Number.isInteger(r) && (r as number) >= 0 && (r as number) <= 7;
const turned = (s: { r?: number }, was?: GiftPlacement): { r?: number } => { const r = isTurn(s.r) ? s.r : was?.r; return isTurn(r) && r ? { r } : {}; };
/** 읽은 자리: 바닥 자리에 걸린 높이(hang)가 있으면 벽 자리다 */
function readPlaced(raw: GiftPlacement): GiftPlacement {
  let p = raw;
  if ("r" in raw && !(isTurn(raw.r) && raw.r)) { const { r: _r, ...rest } = raw; p = rest; }
  const h = (p as { hang?: unknown }).hang;
  if (p.surface !== "floor" || typeof h !== "number" || !Number.isFinite(h)) return p;
  return { surface: "wall", u: p.u, v: Math.min(1, Math.max(0, h)), at: p.at, ...(p.screen ? { screen: p.screen } : {}) };
}

/**
 * 이름·설명에 섞여 온 모델 태그(감정 [[PET_STATE:…]]·생각 <think>)를 뗀다(lib/replyTags — 채팅과 같은 함수). 네코가 고른 그림 선물의
 * 설명 끝에 감정 태그가 그대로 남아 선물함에 보였다(사용자). 넣을 때(add)와 불러올 때 한 번 — 옛 선물은 고친 것만 다시 저장해
 * 동기화로 다른 기기에도 깨끗한 글이 간다
 */
export function cleanGiftTexts(gifts: NekoGift[]): { gifts: NekoGift[]; fixed: NekoGift[] } {
  const fixed: NekoGift[] = [];
  const out = gifts.map((g) => {
    const title = cleanShownText(g.title ?? ""), body = cleanShownText(g.body ?? "");
    if (title === g.title && body === g.body) return g;
    const next = { ...g, title, body };
    fixed.push(next);
    return next;
  });
  return { gifts: out, fixed };
}
function saveFixed(fixed: NekoGift[]) {
  for (const g of fixed) quiet(giftsApi.patch(g.id, { title: g.title, body: g.body }));
}
/** 불러온 값: 글 태그 떼기 — 고친 것은 저장. 벽에 걸린 것은 그대로 둔다(예전엔 액자가 아니면 바닥으로 내렸다 — 이제 무엇이든 건다) */
function settle(raw: string | null): NekoGift[] {
  const c = cleanGiftTexts(parseGifts(raw));
  saveFixed(c.fixed);
  return c.gifts;
}

/** 저장된 JSON 을 선물 목록으로. 모양도 한 번 더 검사한다 — 손으로 고친 DB, 예전 꼴, 다른 기기에서 온 것이 엔진까지 가지 않게 */
function parseGifts(raw: string | null): NekoGift[] {
  try {
    const parsed = raw ? (JSON.parse(raw) as NekoGift[]) : [];
    return Array.isArray(parsed)
      ? parsed.filter((g) => g && g.id).map((g) => {
        // 프로그램: 무대에 안 놓인다 — 옛 버전이 놓은 자리는 메모리에서만 버린다(DB 값은 그대로). 칸이 망가졌으면 보통 선물로
        const { program: rawProgram, wear: rawWear, ...rest } = g;
        const program = rawProgram !== undefined ? parseProgram(rawProgram) : null;
        if (program) { const { placed: _p, ...plain } = rest; return { ...plain, shape: validateShape(g.shape), program }; }
        // 입을 것: 무대에 안 놓인다(프로그램과 같이). 칸이 망가졌으면 보통 선물로
        const wear = rawWear !== undefined ? parseWear(rawWear) : null;
        if (wear) { const { placed: _p, ...plain } = rest; return { ...plain, shape: validateShape(g.shape), wear }; }
        return {
          ...rest,
          shape: validateShape(g.shape),
          ...(g.scale != null ? { scale: clampScale(g.scale) } : {}),
          // 장소가 생기기 전에 놓인 것(장소가 없거나 모르는 장소)은 그 크기가 들어가는 가장 작은 장소로. 걸린 높이(hang)가 있으면 벽 자리로 읽는다
          ...(g.placed ? { placed: readPlaced(Object.prototype.hasOwnProperty.call(PLACE_NAME, g.placed.at) ? g.placed : { ...g.placed, at: legacyPlace(g.size) }) } : {}),
        };
      })
      : [];
  } catch {
    return [];
  }
}

const quiet = (p: Promise<unknown>) => void p.catch(() => {});

/**
 * 이 창에서 바꾼 칸(사용자 2026-12-22: 놓은 뒤 바꾼 크기가 종종 되돌아갔다). reload 가 저장보다 먼저 읽은 옛 목록으로 덮지 않게 칸마다(id + 칸
 * 이름 — 넣기·빼기는 id 만) 바꾼 때와 저장이 끝난 때를 적는다. 읽기를 시작한 뒤에 바꿨거나, 읽기를 시작할 때 저장이 아직 안 끝났으면 지금 값.
 * 크기 슬라이더를 끄는 중(저장 전)인 칸은 held 로 놓을 때까지. 다른 창에서 받은 칸(windowSync — 저장은 그 창이 한다)은 저장이 언제 끝나는지
 * 모르니 받은 뒤 FRESH_MS 동안. 그 밖엔 DB 값(다른 기기에서 온 진짜 변경)을 따른다
 */
const FRESH_MS = 3000;
/** 일의 차례(바꿈·저장 끝·읽기 시작). 같은 ms 안에서도 앞뒤가 갈린다 */
let seq = 0;
const tick = () => ++seq;
type Touch = { n: number; t: number; saved: number | null; remote: boolean };
const touched = new Map<string, Touch>();
const held = new Set<string>();
const fieldKey = (id: string, k: string) => `${id}\n${k}`;
/** 바꾼 칸. keys 가 없으면 선물을 넣거나 뺀 것. save = 그 저장(끝나면 적는다). 없으면 다른 창에서 받은 것 */
export function touchGift(id: string, keys?: string[], save?: Promise<unknown>) {
  const e: Touch = { n: tick(), t: Date.now(), saved: null, remote: !save };
  for (const k of keys ? keys.map((k) => fieldKey(id, k)) : [id]) touched.set(k, e);
  void save?.then(() => { e.saved = tick(); }, () => { e.saved = tick(); });
}
/** 읽기 시작: 차례와 시각 */
export type ReadStart = { n: number; t: number };
const readStart = (): ReadStart => ({ n: tick(), t: Date.now() });
const fresh = (k: string, start: ReadStart) => {
  if (held.has(k)) return true;
  const e = touched.get(k);
  if (!e) return false;
  if (e.n > start.n) return true;
  return e.remote ? e.t >= start.t - FRESH_MS : e.saved === null || e.saved > start.n;
};
/** 저장하면서 그 칸을 바꾼 칸으로 적는다 */
const saving = <T>(id: string, keys: string[] | undefined, p: Promise<T>): Promise<T> => { touchGift(id, keys, p); return p; };
const sameGift = (a: NekoGift, b: NekoGift) => a === b || JSON.stringify(a) === JSON.stringify(b);
/**
 * DB 에서 읽은 목록(loaded, start 에 읽기 시작)에 이 창에서 방금 바꾼 것을 얹는다: 방금 바꾼 칸은 지금 값, 방금 뺀 것은 빼고, 방금 넣었는데
 * 아직 DB 에 없는 것은 뒤에 붙인다. 내용이 같은 선물은 지금 객체 그대로(창 사이에 바뀐 것만 오가게 — windowSync)
 */
export function mergeLoaded(local: NekoGift[], loaded: NekoGift[], start: ReadStart): NekoGift[] {
  const mine = new Map(local.map((g) => [g.id, g])), seen = new Set<string>(), out: NekoGift[] = [];
  for (const g of loaded) {
    seen.add(g.id);
    const l = mine.get(g.id);
    if (!l) { if (!fresh(g.id, start)) out.push(g); continue; } // 없으면: 방금 뺀 것이 아니면 다른 기기에서 온 것
    const m: Record<string, unknown> = { ...g }, lr = l as unknown as Record<string, unknown>;
    for (const k of new Set([...Object.keys(g), ...Object.keys(l)])) {
      if (!fresh(fieldKey(g.id, k), start)) continue;
      if (k in lr) m[k] = lr[k]; else delete m[k];
    }
    const merged = m as unknown as NekoGift;
    out.push(sameGift(merged, l) ? l : merged);
  }
  for (const l of local) if (!seen.has(l.id) && fresh(l.id, start)) out.push(l);
  return out;
}

export const useNekoGifts = create<GiftStore>((set, get) => ({
  gifts: [],
  loaded: false,
  async load() {
    if (get().loaded) return;
    const list = settle(await settingsApi.get(KEY).catch(() => null));
    // 불러오는 사이 들어온 선물(산책에서 막 돌아옴)은 뒤에 붙인다
    set((s) => ({ gifts: capGifts([...list, ...s.gifts.filter((g) => !list.some((o) => o.id === g.id))]), loaded: true }));
  },
  async reload() {
    const start = readStart(); // 이 뒤에 바꿨거나 이때 저장이 안 끝난 칸은 읽은 값이 덮지 않는다(읽기가 저장보다 늦게 도착할 수 있다)
    const raw = await settingsApi.get(KEY).catch(() => undefined);
    if (raw === undefined) return;
    set((s) => ({ gifts: capGifts(mergeLoaded(s.gifts, settle(raw), start)), loaded: true }));
  },
  add(g) {
    if (g.program !== undefined) {
      const program = parseProgram(g.program);
      if (!program) return;
      const gift: NekoGift = {
        id: g.id ?? crypto.randomUUID(), at: g.at ?? new Date().toISOString(), title: cleanShownText(g.title ?? ""), body: cleanShownText(g.body ?? ""),
        shape: validateShape(undefined), program,
      };
      set({ gifts: [...get().gifts, gift] });
      const { shape: _s, ...stored } = gift; // 모양은 저장하지 않는다(읽을 때 기본 모양이 채워진다)
      quiet(saving(gift.id, undefined, giftsApi.add(stored)));
      return;
    }
    const wear = g.wear !== undefined ? parseWear(g.wear) : null;
    if (wear) {
      const gift: NekoGift = {
        id: g.id ?? crypto.randomUUID(), at: g.at ?? new Date().toISOString(), title: cleanShownText(g.title ?? ""), body: cleanShownText(g.body ?? ""),
        shape: validateShape(g.shape), wear,
      };
      const all = [...get().gifts, gift], gifts = capGifts(all);
      set({ gifts });
      quiet(saving(gift.id, undefined, giftsApi.add(gift)));
      const dropped = all.filter((x) => !gifts.includes(x)).map((x) => x.id);
      if (dropped.length) quiet(giftsApi.remove(dropped));
      return;
    }
    const play = PLAYS.includes(g.play as NekoGiftPlay) ? (g.play as NekoGiftPlay) : undefined;
    const size = GIFT_SIZES.includes(g.size as NekoGiftSize) ? (g.size as NekoGiftSize) : undefined;
    const gift: NekoGift = {
      id: g.id ?? crypto.randomUUID(), at: g.at ?? new Date().toISOString(), title: cleanShownText(g.title ?? ""), body: cleanShownText(g.body ?? ""), shape: validateShape(g.shape),
      ...(play ? { play } : {}), ...(size ? { size } : {}), ...(g.placed ? { placed: g.placed } : {}), ...(g.frame ? { frame: true as const } : {}),
    };
    const all = [...get().gifts, gift];
    const gifts = capGifts(all);
    set({ gifts });
    quiet(saving(gift.id, undefined, giftsApi.add(gift.placed ? { ...gift, placed: storedPlaced(gift, gift.placed) as GiftPlacement } : gift)));
    // 넘쳐서 빠진 것(놓이지 않은 오래된 것)
    const dropped = all.filter((g) => !gifts.includes(g)).map((g) => g.id);
    if (dropped.length) quiet(giftsApi.remove(dropped));
  },
  place(id, spot, at, screen, hang = false) {
    // 크리스마스 트리·상자는 선물함에 없다: 끌어 옮긴 자리를 따로 기억한다(바닥 위 가로 자리만, '정리'(null)는 없다)
    if (isXmasId(id)) { if (spot && spot !== "auto") moveXmas(id, at ?? useNekoStore.getState().stage.placement, spot.u, screen); return; }
    const gift = get().gifts.find((g) => g.id === id);
    if (!gift || gift.program || gift.wear) return;
    let placed: GiftPlacement | null = null;
    if (spot !== null) {
      const where = at ?? gift.placed?.at;
      if (!where) return;
      // 마당의 모니터: 준 것, 아니면 같은 마당에 있던 모니터(없으면 주 모니터)
      const scr = where !== "screen" ? undefined : screen ?? (gift.placed?.at === "screen" ? gift.placed.screen : undefined);
      // '놓기'(auto)는 그 물건이 흔히 있는 면에: 액자는 벽, 나머지는 바닥(고르는 창에는 들고 가만히 있을 손이 없다 — 벽에 거는 건 무대에서
      // 끌어서 한다). 빈 자리는 같은 장소(마당은 같은 모니터) 같은 면끼리 센다
      const face = gift.frame ? "wall" : "floor";
      const us = get().gifts.filter((g) => g.id !== id && g.placed?.at === where && g.placed.surface === face && g.placed.screen === scr).map((g) => g.placed!.u);
      const s: NekoDecorSpot & { r?: number } = spot !== "auto" ? spot : gift.frame ? { surface: "wall", u: freeSpot(us), v: FRAME_V[where] } : { surface: "floor", u: freeSpot(us) };
      // 벽 자리: 걸기 링으로 건 것(hang)은 무엇이든, 아니면 액자만. 그 밖엔 같은 가로 자리의 바닥으로(떨어지는 그림은 놓은 쪽이 보인다).
      // 가구 윗면(탁자) 위는 방·거실만
      const onWall = s.surface === "wall" && (hang || !!gift.frame);
      // 놀다 멈춘 각도(던지기·굴리기, 누운 액자): 바닥·가구 윗면만, 0 이면 칸을 안 둔다(옛 선물과 같은 꼴 — 안 바뀐 건 다시 안 올라간다)
      const r = s.surface === "wall" ? 0 : normRot(s.rot), rot = r ? { rot: r } : {};
      const turn = where !== "screen" && !gift.frame ? turned(s, gift.placed) : {};
      placed = s.surface === "furniture" && where !== "screen" ? { surface: "furniture", u: s.u, fid: s.fid, i: s.i, fu: s.fu, ...rot, ...turn, at: where }
        : onWall && s.surface === "wall" ? { surface: "wall", u: s.u, v: s.v, at: where } : { surface: "floor", u: s.u, ...(where !== "screen" ? deep(s, gift.placed) : {}), ...rot, ...turn, at: where };
      if (scr) placed.screen = scr;
      if (gift.frame) placed.t = Date.now(); // 겹치면 나중에 놓은 액자가 위 — 다시 옮기면 그것이 나중
    }
    const gifts = get().gifts.map((g) => {
      if (g.id !== id) return g;
      if (!placed) { const { placed: _drop, ...rest } = g; return rest; }
      return { ...g, placed };
    });
    set({ gifts });
    quiet(saving(id, ["placed"], giftsApi.patch(id, { placed: storedPlaced(gift, placed) })));
    // 선물함에서 처음 꺼내 놓으면 반응 하나(옮기기는 안 센다 — docs/neko-gifts.md §0)
    if (placed && !gift.placed) giftFeedback(1);
  },
  remove(id) {
    // HTML 실험이면 따로 둔 본문도(맞추는 설정 — 지움이 다른 기기로도 간다)
    if (get().gifts.some((g) => g.id === id && g.program?.html)) quiet(invoke("prog_html_remove", { id }));
    const gifts = get().gifts.filter((g) => g.id !== id);
    if (gifts.length < get().gifts.length) giftFeedback(-1);
    set({ gifts });
    quiet(saving(id, undefined, giftsApi.remove([id])));
  },
  resize(id, scale, save) {
    const k = clampScale(scale);
    if (!get().gifts.some((g) => g.id === id)) return;
    const gifts = get().gifts.map((g) => {
      if (g.id !== id) return g;
      if (k === 1) { const { scale: _drop, ...rest } = g; return rest; }
      return { ...g, scale: k };
    });
    // 끄는 동안(save false)은 놓을 때까지 읽은 목록이 덮지 않게 붙들고, 놓으면 적은 때부터 FRESH_MS
    if (save) held.delete(fieldKey(id, "scale")); else held.add(fieldKey(id, "scale"));
    set({ gifts });
    // 놓을 때 한 번만 올린다(끄는 동안 기록이 쏟아지지 않게). 1 배면 칸을 뺀다
    if (save) quiet(saving(id, ["scale"], giftsApi.patch(id, { scale: k === 1 ? null : k })));
  },
  setWorn(id, wornAt) {
    const was = get().gifts.find((g) => g.id === id);
    if (!was?.wear) return;
    const wear: GiftWear = { slot: was.wear.slot, ...(was.wear.cut ? { cut: was.wear.cut } : {}), ...(wornAt ? { wornAt } : {}) };
    set({ gifts: get().gifts.map((g) => (g.id === id ? { ...g, wear } : g)) });
    quiet(saving(id, ["wear"], giftsApi.patch(id, { wear })));
  },
  played(id, at) {
    const was = get().gifts.find((g) => g.id === id);
    if (!was) return;
    // 갖고 논 것도 반응 하나 — 같은 선물은 6시간에 한 번만 센다(놀 때마다 쏟아지지 않게)
    if (!was.lastPlayed || at - was.lastPlayed > PLAY_FEEDBACK_MS) giftFeedback(1);
    const gifts = get().gifts.map((g) => (g.id === id ? { ...g, lastPlayed: at } : g));
    set({ gifts });
    quiet(saving(id, ["lastPlayed"], giftsApi.patch(id, { lastPlayed: at })));
  },
}));
