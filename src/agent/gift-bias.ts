import { settingsApi, type MapPlace } from "../api/tauri";
import { CONFIDENCE, nudgeConfidence } from "../neko/confidence";
import type { GiftKind } from "./walk";

/**
 * 산책 선물 고르기의 무게(docs/neko-gifts.md §0, 사용자 OK 2026-12-01): 무게는 코드, 마지막 선택은 네코.
 *
 * - 종류·크기마다 '안 나온 만큼 쌓이는 몫'(debt)을 둔다. 산책마다 목표 몫만큼 쌓이고 나오면 1 줄어, 뽑기 무게가 debt + 몫이라
 *   오래 안 나온 것일수록 무거워진다 — 횟수 제한 없이 평균 비율이 목표로 모인다. 가구의 '일주일에 한 번' 제한은 없앴다.
 * - 목표 몫 = 출발점(KIND_BASE·SIZE_BASE) × 선호(0.5~2배). 선호는 사용자가 그 선물을 무대에 놓거나 네코가 갖고 놀면 오르고
 *   지우면 내린다(giftFeedback) — 학습에 가깝게, 한쪽으로 영영 쏠리지 않게 범위를 막는다.
 * - 속 게이지·자신감은 이번 뽑기 무게만 조금 기울인다(목표는 안 바꾼다). 코드가 후보 2~3개를 뽑고 네코가 그중 하나를 고른다.
 * - 값은 맞추는 설정 키 neko_gift_bias(마이그레이션 19). 옛 버전은 모르는 키라 받으면 버리고 다시 쓰지 않는다. 화면엔 안 보인다
 */

export type GiftSize = "small" | "medium" | "large";
export const GIFT_SIZE_LIST: GiftSize[] = ["small", "medium", "large"];
export const BIAS_KEY = "neko_gift_bias";

/**
 * 종류별 목표 몫의 출발점(모두 줄 수 있을 때 비율). 가구는 산책 10번에 1번쯤. 만든 프로그램은 5(사용자 2026-12-02 — 모두 줄 수 있으면
 * 22.5%, 하루 상한 1개라 맥이면 거의 매일 하나, docs/neko-program-gift.md §2)
 */
export const KIND_BASE: Record<GiftKind, number> = { trinket: 5, place: 3, weather: 2, link: 2, memory: 2, drawing: 0.5, game: 1, furniture: 1.7, program: 5 };
/** 크기 비율 4:4:2 */
export const SIZE_BASE: Record<GiftSize, number> = { small: 4, medium: 4, large: 2 };
export const PREF = { min: 0.5, max: 2, step: 1.15 } as const;
/** 쌓인 몫의 끝(네코가 오래 안 고르는 종류가 끝없이 무거워지지 않게) */
const DEBT_MAX = 5;
const ORIGIN_MAX = 120;
const PLACES_MAX = 20;
/** 후보 수 */
export const CANDIDATES = 3;

type Num<K extends string> = Partial<Record<K, number>>;
export interface GiftBias {
  debt: Num<GiftKind>;
  sizeDebt: Num<GiftSize>;
  pref: Num<GiftKind>;
  sizePref: Num<GiftSize>;
  /** 지금까지 가져간 수(자신감이 높을 때 '안 해 본 쪽'을 가린다) */
  given: Num<GiftKind>;
  /** 선물·가구 id → 종류·크기(사용자 반응을 어느 쪽 선호에 셀지) */
  origin: Record<string, { kind: GiftKind; size?: GiftSize }>;
  /** 기념품을 가져온 곳 이름(최근 것이 뒤) */
  places: string[];
}
export const emptyBias = (): GiftBias => ({ debt: {}, sizeDebt: {}, pref: {}, sizePref: {}, given: {}, origin: {}, places: [] });

const KINDS = Object.keys(KIND_BASE) as GiftKind[];
const isKind = (k: unknown): k is GiftKind => typeof k === "string" && k in KIND_BASE;
const isSize = (k: unknown): k is GiftSize => typeof k === "string" && k in SIZE_BASE;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** 저장된 값 → 이 앱이 아는 칸만(모르는 종류·망가진 수는 버린다) */
export function parseBias(raw: string | null): GiftBias {
  let p: unknown;
  try { p = raw ? JSON.parse(raw) : null; } catch { p = null; }
  const o = (p && typeof p === "object" ? p : {}) as Record<string, unknown>;
  const nums = <K extends string>(v: unknown, ok: (k: unknown) => k is K, lo: number, hi: number): Num<K> => {
    const out: Num<K> = {};
    for (const [k, n] of Object.entries(v && typeof v === "object" ? v : {})) if (ok(k) && typeof n === "number" && Number.isFinite(n)) out[k] = clamp(n, lo, hi);
    return out;
  };
  const origin: GiftBias["origin"] = {};
  for (const [id, r] of Object.entries(o.origin && typeof o.origin === "object" ? o.origin : {}).slice(-ORIGIN_MAX)) {
    const x = (r ?? {}) as Record<string, unknown>;
    if (isKind(x.kind)) origin[id] = { kind: x.kind, ...(isSize(x.size) ? { size: x.size } : {}) };
  }
  return {
    debt: nums(o.debt, isKind, -DEBT_MAX, DEBT_MAX),
    sizeDebt: nums(o.sizeDebt, isSize, -DEBT_MAX, DEBT_MAX),
    pref: nums(o.pref, isKind, PREF.min, PREF.max),
    sizePref: nums(o.sizePref, isSize, PREF.min, PREF.max),
    given: nums(o.given, isKind, 0, 1e9),
    origin,
    places: (Array.isArray(o.places) ? o.places : []).filter((x): x is string => typeof x === "string").slice(-PLACES_MAX),
  };
}

export const loadBias = async (): Promise<GiftBias> => parseBias(await settingsApi.get(BIAS_KEY).catch(() => null));

/** 지금 저장된 값(다른 기기에서 받은 것 포함)을 읽어 고친 뒤 쓴다. fn 이 null 이면 안 쓴다 */
let chain: Promise<unknown> = Promise.resolve();
export function updateBias(fn: (b: GiftBias) => GiftBias | null): Promise<void> {
  const run = chain.then(async () => {
    const next = fn(await loadBias());
    if (next) await settingsApi.set(BIAS_KEY, JSON.stringify(next));
  });
  chain = run.catch(() => {});
  return run;
}

// ── 무게(순수 함수) ──────────────────────────────────────────────────────────

/** 목표 몫: 출발점 × 선호, 줄 수 있는 것끼리 합 1 */
export function shares<K extends string>(base: Record<K, number>, pref: Num<K>, ok: (k: K) => boolean): Num<K> {
  const keys = (Object.keys(base) as K[]).filter(ok);
  const raw = keys.map((k) => base[k] * (pref[k] ?? 1));
  const sum = raw.reduce((s, x) => s + x, 0) || 1;
  return Object.fromEntries(keys.map((k, i) => [k, raw[i] / sum])) as Num<K>;
}

/** 뽑기 무게 = (쌓인 몫 + 목표 몫, 0 아래는 0) × 기울기. 다 0 이면 목표 몫 그대로 */
export function weights<K extends string>(share: Num<K>, debt: Num<K>, tilt: Num<K> = {}): Num<K> {
  const keys = Object.keys(share) as K[];
  const w = Object.fromEntries(keys.map((k) => [k, Math.max(0, (debt[k] ?? 0) + share[k]!) * (tilt[k] ?? 1)])) as Num<K>;
  return keys.some((k) => w[k]! > 0) ? w : share;
}

/** 무게대로 서로 다른 것 n 개(앞의 것이 먼저 뽑힌 것) */
export function drawDistinct<K extends string>(w: Num<K>, n: number, rand: () => number = Math.random): K[] {
  const left = (Object.entries(w) as [K, number][]).filter(([, x]) => x > 0);
  const out: K[] = [];
  while (out.length < n && left.length) {
    let r = rand() * left.reduce((s, [, x]) => s + x, 0);
    const hit = left.findIndex(([, x]) => (r -= x) < 0);
    const i = hit < 0 ? left.length - 1 : hit;
    out.push(left[i][0]);
    left.splice(i, 1);
  }
  return out;
}

/** 산책 한 번 뒤: 줄 수 있던 것마다 목표 몫만큼 쌓고, 나온 것은 1 뺀다(합은 그대로) */
export function settle<K extends string>(debt: Num<K>, share: Num<K>, chosen: K): Num<K> {
  const out: Num<K> = { ...debt };
  for (const k of Object.keys(share) as K[]) out[k] = clamp((out[k] ?? 0) + share[k]! - (k === chosen ? 1 : 0), -DEBT_MAX, DEBT_MAX);
  return out;
}

/** 네코의 지금 상태(0~100). 자신감은 neko/confidence */
export interface Mood { energy: number; curiosity: number; affection: number; confidence: number }
const up = (v: number) => clamp((v - 50) / 50, 0, 1);
const down = (v: number) => clamp((50 - v) / 50, 0, 1);
/** 게이지 기울기는 조금만(최대 1.25배) */
const LEAN = 0.25;

/**
 * 이번 뽑기의 기울기. 호기심 높음 → 가 본 곳·읽을거리·만든 프로그램, 애정 낮음 → 떠오른 기억·놀이, 기운 많음 → 가구. 자신감이 높으면 안 해 본 쪽
 * (한 번도 안 가져갔거나 쌓인 몫이 큰 것), 낮으면 반응 좋았던 쪽(선호가 큰 것)으로
 */
export function kindTilt(m: Mood, b: GiftBias): Num<GiftKind> {
  const t = clamp((m.confidence - 50) / 50, -1, 1);
  const out: Num<GiftKind> = {};
  for (const k of KINDS) {
    let x = 1;
    if (k === "place" || k === "link" || k === "program") x *= 1 + LEAN * up(m.curiosity);
    if (k === "memory" || k === "game") x *= 1 + LEAN * down(m.affection);
    if (k === "furniture") x *= 1 + LEAN * up(m.energy);
    const novel = b.given[k] ? clamp(b.debt[k] ?? 0, 0, 1) : 1;
    x *= t > 0 ? 1 + 0.5 * t * novel : (b.pref[k] ?? 1) ** (-t * 0.5);
    out[k] = x;
  }
  return out;
}
/** 크기 기울기: 기운이 많으면 큰 것. 자신감은 종류와 같은 식(크기는 '가져간 수' 대신 쌓인 몫으로) */
export function sizeTilt(m: Mood, b: GiftBias): Num<GiftSize> {
  const t = clamp((m.confidence - 50) / 50, -1, 1);
  const out: Num<GiftSize> = {};
  for (const s of GIFT_SIZE_LIST) {
    let x = s === "large" ? 1 + LEAN * up(m.energy) : 1;
    x *= t > 0 ? 1 + 0.5 * t * clamp(b.sizeDebt[s] ?? 0, 0, 1) : (b.sizePref[s] ?? 1) ** (-t * 0.5);
    out[s] = x;
  }
  return out;
}

/** 이번 산책의 후보 종류(2~3개, 서로 다르게)와 크기 */
export function planGift(b: GiftBias, available: Record<GiftKind, boolean>, m: Mood, rand: () => number = Math.random): { candidates: GiftKind[]; size: GiftSize } {
  const kindShare = shares(KIND_BASE, b.pref, (k) => available[k]);
  const candidates = drawDistinct(weights(kindShare, b.debt, kindTilt(m, b)), CANDIDATES, rand);
  // 무게가 남은 게 하나뿐이면(다른 건 요즘 넉넉히 나왔다) 그다음으로 덜 나온 것을 하나 더 — 네코가 고를 게 있게
  const next = (Object.keys(kindShare) as GiftKind[]).filter((k) => !candidates.includes(k))
    .sort((a, c) => (b.debt[c] ?? 0) + kindShare[c]! - ((b.debt[a] ?? 0) + kindShare[a]!))[0];
  if (candidates.length < 2 && next) candidates.push(next);
  const sizeShare = shares(SIZE_BASE, b.sizePref, () => true);
  const [size] = drawDistinct(weights(sizeShare, b.sizeDebt, sizeTilt(m, b)), 1, rand);
  return { candidates: candidates.length ? candidates : ["trinket"], size: size ?? "small" };
}

/** 가져간 뒤의 무게. size 는 물건이 되는 선물(주운 것·기념품)일 때만 센다. id 를 주면 사용자 반응을 셀 수 있게 적어 둔다 */
export function afterGift(b: GiftBias, available: Record<GiftKind, boolean>, kind: GiftKind, o: { size?: GiftSize; id?: string; place?: string } = {}): GiftBias {
  const kindShare = shares(KIND_BASE, b.pref, (k) => available[k]);
  const origin = o.id ? Object.fromEntries([...Object.entries(b.origin), [o.id, { kind, ...(o.size ? { size: o.size } : {}) }]].slice(-ORIGIN_MAX)) : b.origin;
  return {
    ...b,
    debt: settle(b.debt, kindShare, kind),
    sizeDebt: o.size ? settle(b.sizeDebt, shares(SIZE_BASE, b.sizePref, () => true), o.size) : b.sizeDebt,
    given: { ...b.given, [kind]: (b.given[kind] ?? 0) + 1 },
    origin,
    places: o.place ? [...b.places.filter((p) => p !== o.place), o.place].slice(-PLACES_MAX) : b.places,
  };
}

/** 사용자 반응 하나(+1 놓음·놀았음, −1 지움)를 그 선물의 종류·크기 선호에. 모르는 선물이면 null */
export function applyFeedback(b: GiftBias, id: string, delta: 1 | -1): GiftBias | null {
  const o = b.origin[id];
  if (!o) return null;
  const f = PREF.step ** delta;
  return {
    ...b,
    pref: { ...b.pref, [o.kind]: clamp((b.pref[o.kind] ?? 1) * f, PREF.min, PREF.max) },
    ...(o.size ? { sizePref: { ...b.sizePref, [o.size]: clamp((b.sizePref[o.size] ?? 1) * f, PREF.min, PREF.max) } } : {}),
  };
}

/**
 * 선물·가구에 일어난 일(사용자가 무대에 처음 놓음·네코가 갖고 놂 +1, 지움 −1). 자신감은 어느 선물이든, 선호는 산책에서 온 것만.
 * 앱에서 일어난 일만 센다(이 기기의 동작 — 다른 기기에서 받은 변경은 거기서 이미 셌다)
 */
export function giftFeedback(id: string, delta: 1 | -1): void {
  void nudgeConfidence(delta > 0 ? CONFIDENCE.giftUp : CONFIDENCE.giftDown);
  void updateBias((b) => applyFeedback(b, id, delta)).catch(() => {});
}

/** 기념품 장소: 자신감이 높으면 아직 기념품을 안 가져온 곳 쪽으로, 아니면 고르게 */
export function pickPlace(places: MapPlace[], b: GiftBias, confidence: number, rand: () => number = Math.random): MapPlace {
  const t = clamp((confidence - 50) / 50, 0, 1);
  const w = Object.fromEntries(places.map((p, i) => [String(i), b.places.includes(p.name) ? 1 : 1 + 2 * t]));
  return places[Number(drawDistinct(w, 1, rand)[0] ?? 0)];
}
