import { MIX, type NekoFills } from "../engine/activity-mix";
import { WEATHER_PLAYS, weatherFits, type NekoWeather } from "../engine/weather-play";
import type { NekoActivity } from "../engine/neko-engine";
import { rhythmTilt } from "./rhythm";

/**
 * 숨은 게이지 넷과 욕구로 혼자 놀 거리 고르기(설계 docs/neko-activity-mix.md 2부). 순수 함수만 — 저장·틱은 needsStore.
 *
 * 기운·호기심·청결·애정, 모두 0~100. 저절로 줄고(§2.2), 활동이 채운다(MIX 의 fills, §2.3). 혼자 놀 때 무엇을 할지는
 * 모자란 욕구를 채우는 활동일수록 점수가 높고, 점수에 비례한 확률로 뽑는다(§2.4). 언제 놀지는 감독 타이머 그대로다.
 */

export type Needs = NekoFills;
export const NEED_KEYS = ["energy", "curiosity", "clean", "affection"] as const;
export type NeedKey = (typeof NEED_KEYS)[number];

export const START: Needs = { energy: 70, curiosity: 70, clean: 70, affection: 70 };
/** 애정이 이보다 낮으면 커서를 따라온다(사용자 확정: 따라오기는 애정이 낮을 때만) */
export const CHASE_BELOW = 40;
/** 대화·쓰다듬기가 이만큼 없으면 애정이 준다 */
export const LONELY_MS = 10 * 60_000;
/** 쓰다듬기 애정은 10분에 이만큼까지 */
export const PET_AFFECTION = 3;
export const PET_CAP = 15;
export const PET_WINDOW_MS = 10 * 60_000;
/** 활동 한 번(약 3분)의 채움을 1분마다 나눠 넣는다 */
export const FILL_MINUTES = 3;

/** awake 깨어 있음 · dozing 식빵 졸기 · sleeping 누워 자기 · off 앱이 꺼져 있었음(잔 것으로 본다) */
export type DecayHow = "awake" | "dozing" | "sleeping" | "off";

/** 시간당 변화(§2.2). 애정은 외로울 때만 준다 */
const PER_HOUR: Record<DecayHow, Needs> = {
  awake: { energy: -4, curiosity: -10, clean: -4, affection: -8 },
  dozing: { energy: 40, curiosity: -10, clean: -4, affection: -8 },
  sleeping: { energy: 80, curiosity: -10, clean: -4, affection: -8 },
  off: { energy: 80, curiosity: -10, clean: -4, affection: -8 },
};
/** 꺼져 있던 동안의 바닥: 오래 꺼 두었다 켜도 너무 굶주린 채 시작하지 않게. 깨어 있을 땐 0까지 */
const OFF_FLOOR: Needs = { energy: 0, curiosity: 30, clean: 40, affection: 30 };

const clamp = (v: number) => Math.max(0, Math.min(100, v));

/** ms 동안 저절로 바뀐 값. lonely 가 아니면 애정은 그대로(꺼져 있던 동안은 늘 외롭다) */
export function decay(s: Needs, ms: number, how: DecayHow, lonely = true): Needs {
  const h = Math.max(0, ms) / 3_600_000, rate = PER_HOUR[how], out = { ...s };
  for (const k of NEED_KEYS) {
    if (k === "affection" && how !== "off" && !lonely) continue;
    const d = rate[k] * h;
    if (how === "off" && d < 0) out[k] = s[k] < OFF_FLOOR[k] ? s[k] : Math.max(OFF_FLOOR[k], s[k] + d);
    else out[k] = clamp(s[k] + d);
  }
  return out;
}

/** 활동의 채움. minutes 동안 했으면 fills × minutes / 3(한 번 = 약 3분) */
export function applyFill(s: Needs, fills: Partial<Needs> | undefined, minutes = FILL_MINUTES): Needs {
  if (!fills) return s;
  const out = { ...s };
  for (const k of NEED_KEYS) out[k] = clamp(s[k] + ((fills[k] ?? 0) * minutes) / FILL_MINUTES);
  return out;
}

/** 사건 하나(쓰다듬기·보내기·밥·산책)의 더하기 */
export function add(s: Needs, d: Partial<Needs>): Needs {
  const out = { ...s };
  for (const k of NEED_KEYS) out[k] = clamp(s[k] + (d[k] ?? 0));
  return out;
}

export const fillsOf = (key: string | null | undefined): Partial<Needs> | undefined =>
  key ? (MIX as Record<string, { fills?: Needs }>)[key]?.fills : undefined;

/**
 * 점수(§2.4): 모자란 욕구를 채우는 활동일수록 가파르게 오른다. 기운은 넘치면 쓰는 놀이, 바닥이면 쉬는 놀이.
 * play = 보이는 놀이 게이지(0–100, 낮을수록 심심함). 기운을 쓰는 놀이(털실·나비·선물…)가 심심함을 채우는 것으로 본다 —
 * 심심하면 뛰노는 놀이, 놀이가 차 있으면 다른 걸(그루밍·창밖·꾹꾹이…) 한다. 같은 '모자란 걸 채운다' 틀이다
 */
export function score(s: Needs, fills: Partial<Needs> | undefined, play?: number): number {
  const u = (v: number) => ((100 - v) / 100) ** 2;
  const e = (50 - s.energy) / 50;
  const f = fills ?? {};
  const fun = Math.max(0, -(f.energy ?? 0)); // 기운을 쓰는 만큼 노는 놀이
  const want = (f.curiosity ?? 0) * u(s.curiosity) + (f.clean ?? 0) * u(s.clean) + (f.affection ?? 0) * u(s.affection)
    + (Number.isFinite(play) ? fun * (u(play!) - 0.25) : 0); // 놀이 50 이면 그대로, 낮으면 더, 차 있으면 덜
  return Math.max(0.1, 1 + 0.15 * want + 0.06 * (f.energy ?? 0) * e);
}

/** 혼자 놀기 후보(MIX 의 solo). 놓인 선물로 노는 giftplay 는 선물이 있을 때만, 창 탐험 tower 는 갈 창이 있을 때만(ctrl.towerOk) */
export const SOLO_KEYS = Object.entries(MIX as Record<string, { solo?: boolean }>).filter(([, d]) => d.solo).map(([k]) => k as NekoActivity);

/**
 * last = 직전 혼자 놀기, recent = 그 앞의 것들(연달아 같은 걸 안 하게), play = 보이는 놀이 게이지.
 * like·tired = 네코가 정한 요즘 기울기(agent/neko-mind restThink): 좋아하는 건 LIKE_K, 질린 건 TIRED_K 배
 */
export interface SoloWhere {
  last: NekoActivity | null; recent?: NekoActivity[]; hasGifts: boolean; towerOk?: boolean; play?: number;
  like?: NekoActivity[]; tired?: NekoActivity[];
  /** 이 장소에 놓인 가구 종류(docs/neko-furniture.md §3). 가구 놀이는 그 가구가 있을 때만, 조명은 lampWant 일 때만 */
  furniture?: string[]; lampWant?: boolean;
  /**
   * 이 장소의 자유 가구가 내주는 쓰임새(엔진이 그 칸·무대에서 다시 보고 켠 것 — 물건 찬 면은 뺀다, docs/neko-furniture-free.md §8·§9).
   * 쓰임새 놀이는 그 쓰임새가 있을 때만. 같은 쓰임새 가구가 여럿이어도 후보는 하나(어느 가구로 할지는 엔진이 고른다)
   */
  furnitureUses?: string[];
  /** 자신감(0~100, neko/confidence — 내부 값). done 과 함께: 높으면 덜 해 본 놀이, 낮으면 늘 하던 놀이 쪽으로 기운다 */
  confidence?: number;
  /** 요즘 고른 셈(habitStep, 오래된 건 옅어진다) */
  done?: Record<string, number>;
  /** 지금 날씨(neko/weatherNow nekoWeather). 날씨 놀이는 그 날씨일 때만(engine/weather-play.js), 모르면(null·없음) 날씨 놀이는 없다 */
  weather?: NekoWeather | null;
  /** 지금 시각의 활발함(director/rhythm). 1 보다 크면 뛰노는 놀이, 작으면 쉬는 놀이 쪽으로 기운다. 없으면 1 */
  lively?: number;
}
/** 자유 가구 쓰임새 놀이 → 있어야 하는 쓰임새 */
const NEEDS_USE: Partial<Record<string, string>> = { fperch: "perch", fhide: "inside", fscratch: "scratch", fbat: "bat" };
/** 놓인 가구가 있어야 하는 혼자 놀기(상자 놀이도 상자 가구로 옮겼다 — 사용자) */
const NEEDS_FURNITURE: Partial<Record<string, string>> = { lamp: "lamp", cattower: "cattower", wheel: "wheel", sofa: "sofa", box: "box", table: "table" };
/**
 * 이 자리에서 그 혼자 놀기를 못 하는 까닭(되면 null). 감독의 후보 고르기(soloOdds)와 네코가 직접 고르는 도구(neko/nekoAct)가 같이 쓴다:
 * 가구 놀이는 그 가구가, 자유 가구 쓰임새 놀이는 그 쓰임새가, 선물 놀이는 놓인 선물이, 창 탐험은 갈 창이 있을 때만. 조명은 lampWant 일 때만. 날씨 놀이는 그 날씨일 때만
 */
export function soloBlock(k: string, o: Pick<SoloWhere, "hasGifts" | "towerOk" | "furniture" | "lampWant" | "furnitureUses" | "weather">): string | null {
  const f = NEEDS_FURNITURE[k], u = NEEDS_USE[k];
  if (o.weather?.standing?.includes(k)) return "이미 만들어 둔 게 있어";
  if (k in WEATHER_PLAYS && !weatherFits(k, o.weather)) return o.weather ? "지금 날씨엔 못 해" : "날씨를 몰라";
  if (u) return o.furnitureUses?.includes(u) ? null : "그 쓰임새를 내주는 가구가 이 자리에 없어";
  if (f && !o.furniture?.includes(f)) return "그 가구가 이 자리에 없어";
  if (k === "lamp" && !o.lampWant) return "조명을 켜고 끌 까닭이 없어";
  if (k === "giftplay" && !o.hasGifts) return "이 자리에 놓아 둔 선물이 없어";
  if (k === "tower" && !o.towerOk) return "갈 창이 없어";
  return null;
}
/** 기울기 손잡이(docs/neko-mind.md §6.3) */
export const LIKE_K = 1.6, TIRED_K = 0.5;
/** 자신감 기울기 손잡이: 자신감 100 이면 덜 해 본 놀이 e^0.6 ≈ 1.8배·늘 하던 놀이 0.55배, 0 이면 거꾸로, 50 이면 그대로 */
export const CONF_K = 1.2;

/** 자신감 기울기(docs/neko-activity-mix.md §2.10). 고른 셈이 없으면 1 */
export function confidenceTilt(key: string, o: Pick<SoloWhere, "confidence" | "done">): number {
  if (!Number.isFinite(o.confidence) || !o.done) return 1;
  const max = Math.max(0, ...Object.values(o.done));
  if (!max) return 1;
  const f = (o.done[key] ?? 0) / max, c = (Math.min(100, Math.max(0, o.confidence!)) - 50) / 50;
  return Math.exp(CONF_K * c * (0.5 - f));
}

/** 혼자 놀기 하나를 골랐다: 있던 셈은 조금씩 옅어지고(한 번에 3%) 고른 것에 1 — 요즘 늘 하는 놀이일수록 크다 */
export function habitStep(done: Record<string, number>, key: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, n] of Object.entries(done)) if (n * 0.97 >= 0.05) out[k] = n * 0.97;
  out[key] = (out[key] ?? 0) + 1;
  return out;
}

/**
 * 후보마다 확률(합 1). 최근에 한 것(직전·그 앞)은 빼고, 선물 놀이는 놓인 선물이 있을 때만, 갈 창이 없으면 tower 는 뺀다
 * (고르면 바로 끝나 깜빡인다). 선물 놀이에 덤(×2)을 주지 않는다 — 덤 때문에 선물만 건드렸다(0.1.19, 사용자)
 */
export function soloOdds(s: Needs, o: SoloWhere): { key: NekoActivity; p: number }[] {
  const recent = new Set([o.last, ...(o.recent ?? [])]);
  const w = SOLO_KEYS
    .filter((k) => !recent.has(k) && !soloBlock(k, o))
    .map((key) => ({ key, w: score(s, fillsOf(key), o.play) * (o.like?.includes(key) ? LIKE_K : o.tired?.includes(key) ? TIRED_K : 1) * confidenceTilt(key, o) * rhythmTilt(fillsOf(key)?.energy, o.lively) }));
  const sum = w.reduce((a, b) => a + b.w, 0) || 1;
  return w.map(({ key, w: x }) => ({ key, p: x / sum }));
}

/** 점수에 비례한 확률로 혼자 놀 거리 하나 */
export function pickByNeeds(s: Needs, o: SoloWhere, r = Math.random()): NekoActivity {
  const odds = soloOdds(s, o);
  let acc = 0;
  for (const { key, p } of odds) {
    acc += p;
    if (r < acc) return key;
  }
  return odds[odds.length - 1].key;
}
